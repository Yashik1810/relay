import { all, one, run, transaction } from './db.mjs';
import { notifyIssueCreator, notifySubscribers } from './notifications.mjs';
import { pauseSourceRecurrence } from './recurrences.mjs';
import { issuesWithOpenResolutionTargets } from './request-sla.mjs';
import { clearProjectReminder } from './project-update-reminders.mjs';
import { assert } from './validation.mjs';
import { cycleClosingTime, teamCycleTimezone } from './cycle-calendar.mjs';
import { canSeeTeam, nextIssueTimestamp, projectTeamIds, recordActivity } from './workspace.mjs';

const day = 86_400_000;
const systemActor = { id: 'issue-rules' };

export function issueRules(actor, teamId) {
  assert(actor.role === 'owner', 'Only the workspace owner can manage issue rules.', 403);
  assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
  return one('SELECT * FROM team_issue_rules WHERE team_id = ?', teamId)
    || { team_id: teamId, close_days: null, close_status_id: null, archive_days: null, complete_parent: 0, complete_children: 0, completion_status_id: null,
      pr_merge: 1, pr_merge_status_id: null, pr_open_status_id: null, version: 0 };
}

function ruleValues(teamId, input, existing = {}) {
  const { close_days: closing = null, archive_days: archiving = null, close_status_id: status = null,
    complete_parent: parent = Boolean(existing.complete_parent), complete_children: children = Boolean(existing.complete_children),
    completion_status_id: completion = existing.completion_status_id ?? null, pr_merge: merging = existing.pr_merge !== 0,
    pr_merge_status_id: merged = existing.pr_merge_status_id ?? null, pr_open_status_id: opened = existing.pr_open_status_id ?? null } = input;
  assert([closing, archiving].every(value => value === null || Number.isInteger(value) && value >= 1 && value <= 3650),
    'Choose an inactivity period between 1 and 3,650 days.');
  assert(closing === null || typeof status === 'string' && one(`SELECT 1 FROM statuses
    WHERE id = ? AND team_id = ? AND category = 'canceled'`, status, teamId), 'Choose a canceled status from this team.');
  assert(typeof parent === 'boolean' && typeof children === 'boolean', 'Choose the sub-issue completion rules.');
  assert(!parent && !children || typeof completion === 'string' && one(`SELECT 1 FROM statuses
    WHERE id = ? AND team_id = ? AND category = 'completed'`, completion, teamId), 'Choose a completed status from this team.');
  assert(typeof merging === 'boolean', 'Choose the pull request rules.');
  for (const [id, categories] of [[merged, ['started', 'completed']], [opened, ['started']]]) {
    assert(id === null || typeof id === 'string' && categories.includes(one('SELECT category FROM statuses WHERE id = ? AND team_id = ?', id, teamId)?.category),
      'Choose an in-progress or completed status from this team.');
  }
  return { pr_merge: Number(merging), pr_merge_status_id: merged, pr_open_status_id: opened, team_id: teamId, close_days: closing, close_status_id: closing === null ? null : status, archive_days: archiving,
    complete_parent: Number(parent), complete_children: Number(children), completion_status_id: parent || children ? completion : null };
}

export function saveIssueRules(actor, teamId, input) {
  return transaction(() => {
    const existing = issueRules(actor, teamId);
    const config = ruleValues(teamId, input, existing);
    assert(input.version === existing.version, 'These rules changed. Reopen them before saving.', 409);
    run(`INSERT INTO team_issue_rules(team_id, close_days, close_status_id, archive_days, complete_parent, complete_children, completion_status_id,
      pr_merge, pr_merge_status_id, pr_open_status_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(team_id) DO UPDATE SET close_days = excluded.close_days,
      close_status_id = excluded.close_status_id, archive_days = excluded.archive_days, complete_parent = excluded.complete_parent,
      complete_children = excluded.complete_children, completion_status_id = excluded.completion_status_id, pr_merge = excluded.pr_merge,
      pr_merge_status_id = excluded.pr_merge_status_id, pr_open_status_id = excluded.pr_open_status_id, version = version + 1`,
    teamId, config.close_days, config.close_status_id, config.archive_days, config.complete_parent, config.complete_children, config.completion_status_id,
    config.pr_merge, config.pr_merge_status_id, config.pr_open_status_id);
    return issueRules(actor, teamId);
  });
}

export function applyHierarchyCompletion(transitions, complete) {
  const queue = transitions.filter(({ before, after }) => before?.status_id !== after.status_id
    && one("SELECT 1 FROM statuses WHERE id = ? AND category = 'completed'", after.status_id)
    && !one("SELECT 1 FROM statuses WHERE id = ? AND category = 'completed'", before?.status_id ?? '')).map(({ after }) => after);
  if (!queue.length) return;
  const teamRules = new Map();
  let pendingResolution;
  const withCategory = `SELECT issue.*, status.category FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id`;
  const siblingRows = id => all(`${withCategory} WHERE issue.parent_id = ? AND issue.archived_at IS NULL AND issue.deleted_at IS NULL`, id);
  for (const issue of queue) {
    if (!teamRules.has(issue.team_id)) teamRules.set(issue.team_id, one(`SELECT rules.* FROM team_issue_rules AS rules
      JOIN statuses AS status ON status.id = rules.completion_status_id AND status.team_id = rules.team_id AND status.category = 'completed'
      WHERE rules.team_id = ? AND (rules.complete_parent OR rules.complete_children)`, issue.team_id));
    const rule = teamRules.get(issue.team_id);
    if (!rule) continue;
    const candidates = rule.complete_children ? siblingRows(issue.id) : [];
    if (rule.complete_parent && issue.parent_id) {
      const parent = one(`${withCategory} WHERE issue.id = ? AND issue.team_id = ? AND issue.archived_at IS NULL AND issue.deleted_at IS NULL`, issue.parent_id, issue.team_id);
      if (parent && siblingRows(parent.id).every(sibling => sibling.team_id === issue.team_id && ['completed', 'canceled'].includes(sibling.category))) candidates.push(parent);
    }
    for (const candidate of candidates) {
      if (candidate.team_id !== issue.team_id || !['backlog', 'unstarted', 'started'].includes(candidate.category)
        || candidate.duplicate_of_id
        || one('SELECT 1 FROM request_response_targets WHERE issue_id = ? AND responded_at IS NULL', candidate.id)) continue;
      pendingResolution ??= issuesWithOpenResolutionTargets();
      if (pendingResolution.has(candidate.id)) continue;
      queue.push(complete(candidate, rule.completion_status_id));
    }
  }
}

const closed = issue => !issue || issue.archived_at || ['completed', 'canceled'].includes(issue.category);

function eligibleIssues(config, time) {
  const today = new Date(time).toISOString().slice(0, 10);
  const cycleTimezone = teamCycleTimezone(config.team_id);
  const issues = all(`WITH local AS (SELECT id, parent_id FROM issues WHERE team_id = ? AND deleted_at IS NULL)
    SELECT issue.*, status.category, cycle.end_date AS cycle_end, cycle.timezone AS cycle_timezone, project_status.category AS project_category,
      response.issue_id IS NOT NULL AND (status.category <> 'canceled' OR issue.duplicate_of_id IS NOT NULL) AS pending_response
    FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id
    LEFT JOIN request_response_targets AS response ON response.issue_id = issue.id AND response.responded_at IS NULL
    LEFT JOIN cycles AS cycle ON cycle.id = issue.cycle_id LEFT JOIN projects AS project
      ON project.id = issue.project_id AND project.deleted_at IS NULL AND project.archived_at IS NULL
    LEFT JOIN project_status_catalog AS project_status ON project_status.id = project.status
    WHERE issue.deleted_at IS NULL AND (issue.team_id = ? OR issue.parent_id IN (SELECT id FROM local)
      OR issue.id IN (SELECT parent_id FROM local)) ORDER BY issue.updated_at, issue.id`, config.team_id, config.team_id);
  const byId = new Map(issues.map(issue => [issue.id, issue]));
  const children = Map.groupBy(issues, issue => issue.parent_id);
  const awaitingResolution = issuesWithOpenResolutionTargets();
  const local = issues.filter(issue => issue.team_id === config.team_id && !issue.archived_at && !issue.pending_response
    && !awaitingResolution.has(issue.id));
  const cycleEndedBy = (issue, instant) => !issue.cycle_end || cycleClosingTime(issue.cycle_end, issue.cycle_timezone || cycleTimezone) <= instant;
  const archive = config.archive_days === null ? [] : local.filter(issue =>
    closed(issue) && Date.parse(issue.updated_at) <= time - config.archive_days * day
    && cycleEndedBy(issue, time - config.archive_days * day)
    && closed(byId.get(issue.parent_id)) && (children.get(issue.id) || []).every(closed));
  const close = [];
  if (config.close_days !== null && config.close_status_id) {
    const candidates = local.filter(issue => ['backlog', 'unstarted', 'started'].includes(issue.category)
      && !issue.duplicate_of_id && Date.parse(issue.updated_at) <= time - config.close_days * day
      && (!issue.due_date || issue.due_date <= today) && cycleEndedBy(issue, time)
      && (issue.project_category == null || issue.project_category === 'completed'));
    const pending = new Map(candidates.map(issue => [issue.id, (children.get(issue.id) || []).filter(child => !closed(child)).length]));
    close.push(...candidates.filter(issue => pending.get(issue.id) === 0));
    for (const issue of close) {
      if (!pending.has(issue.parent_id)) continue;
      const count = pending.get(issue.parent_id) - 1;
      pending.set(issue.parent_id, count);
      if (count === 0) close.push(byId.get(issue.parent_id));
    }
  }
  return { close, archive };
}

export function previewIssueRules(actor, teamId, input, time = Date.now()) {
  issueRules(actor, teamId);
  const config = ruleValues(teamId, input);
  const eligible = eligibleIssues(config, time);
  const { cycles, projects } = planningArchives(time, config, eligible.archive);
  return Object.fromEntries(Object.entries(eligible).map(([kind, issues]) => [kind, {
    count: issues.length,
    issues: issues.slice(0, 10).map(({ identifier, title }) => ({ identifier, title })),
  }]).concat([
    ['cycles', { count: cycles.length, names: cycles.slice(0, 10).map(item => item.name) }],
    ['projects', { count: projects.length, names: projects.slice(0, 10).map(item => item.name) }],
  ]));
}

function planningArchives(time, proposed, issueArchives = []) {
  const archiveDays = new Map(all('SELECT team_id, archive_days FROM team_issue_rules JOIN teams ON teams.id = team_issue_rules.team_id WHERE teams.retired_at IS NULL AND teams.deleted_at IS NULL').map(rule => [rule.team_id, rule.archive_days]));
  if (proposed) archiveDays.set(proposed.team_id, proposed.archive_days);
  if (![...archiveDays.values()].some(days => days != null)) return { cycles: [], projects: [] };
  const becomingArchived = new Set(issueArchives.map(issue => issue.id));
  const active = all('SELECT id, cycle_id, project_id FROM issues WHERE archived_at IS NULL AND deleted_at IS NULL')
    .filter(issue => !becomingArchived.has(issue.id));
  const activeCycles = new Set(active.map(issue => issue.cycle_id));
  const activeProjects = new Set(active.map(issue => issue.project_id));
  const cycles = all(`SELECT cycle.*, COALESCE(cycle.timezone, team.cycle_timezone) AS boundary_timezone FROM cycles AS cycle
    JOIN teams AS team ON team.id = cycle.team_id WHERE cycle.archived_at IS NULL ORDER BY cycle.end_date, cycle.id`).filter(cycle => {
    if (proposed && cycle.team_id !== proposed.team_id || activeCycles.has(cycle.id)) return false;
    const days = archiveDays.get(cycle.team_id);
    if (days == null) return false;
    const cutoff = time - days * day;
    return cycleClosingTime(cycle.end_date, cycle.boundary_timezone) <= cutoff && (cycle.updated_at == null || Date.parse(cycle.updated_at) <= cutoff);
  });
  const projects = all(`SELECT project.* FROM projects AS project JOIN project_status_catalog AS status ON status.id = project.status
    WHERE status.category = 'completed' AND project.archived_at IS NULL AND project.deleted_at IS NULL ORDER BY project.name, project.id`).flatMap(project => {
    if (activeProjects.has(project.id)) return [];
    const teams = projectTeamIds(project.id);
    if (!teams.length || proposed && !teams.includes(proposed.team_id)) return [];
    if (!teams.every(team => archiveDays.get(team) != null && Date.parse(project.updated_at) <= time - archiveDays.get(team) * day)) return [];
    return [{ ...project, teams }];
  });
  return { cycles, projects };
}

export function applyIssueRules(time = Date.now()) {
  const teams = all('SELECT team_id FROM team_issue_rules JOIN teams ON teams.id = team_issue_rules.team_id WHERE teams.retired_at IS NULL AND teams.deleted_at IS NULL AND (close_days IS NOT NULL OR archive_days IS NOT NULL)');
  if (!teams.length) return [];
  const affected = [];
  for (const { team_id: id } of teams) {
    const changed = transaction(() => {
      const config = one('SELECT * FROM team_issue_rules WHERE team_id = ?', id);
      if (!config) return false;
      const { close, archive } = eligibleIssues(config, time);
      const timestamp = new Date(time).toISOString();
      for (const issue of close) {
        const updatedAt = nextIssueTimestamp(issue, time);
        run('UPDATE issues SET status_id = ?, triage_snoozed_until = NULL, updated_at = ? WHERE id = ?', config.close_status_id, updatedAt, issue.id);
        recordActivity(issue.id, systemActor.id, 'automatically closed this issue');
        notifySubscribers(systemActor, issue, 'auto_closed');
      }
      for (const issue of archive) {
        run('UPDATE issues SET archived_at = ?, updated_at = ? WHERE id = ?', timestamp, nextIssueTimestamp(issue, time), issue.id);
        pauseSourceRecurrence(issue.id, 'The source issue was automatically archived.');
        recordActivity(issue.id, systemActor.id, 'automatically archived this issue');
        notifyIssueCreator(systemActor, issue, 'auto_archived');
      }
      return Boolean(close.length || archive.length);
    });
    if (changed) affected.push(id);
  }
  return transaction(() => {
    const { cycles, projects } = planningArchives(time);
    const timestamp = new Date(time).toISOString();
    const changed = new Set(affected);
    for (const cycle of cycles) {
      run('UPDATE cycles SET archived_at = ?, version = version + 1 WHERE id = ?', timestamp, cycle.id);
      changed.add(cycle.team_id);
    }
    for (const project of projects) {
      run('UPDATE projects SET archived_at = ?, version = version + 1 WHERE id = ?', timestamp, project.id);
      clearProjectReminder(project.id);
      for (const team of project.teams) changed.add(team);
    }
    return [...changed];
  });
}
