import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { all, one, run, now, transaction } from './db.mjs';
import { acceptInvitation, allowAuthentication, createInvitation, endSession, needsSetup, revokeInvitation, sessionActor, setupOwner, signIn, startSession, workspace } from './auth.mjs';
import { canAssign, canEditProject, canSeeProject, canSeeTeam, canSeeViewScope, nextIssueTimestamp, projectTeamIds, recordActivity, snapshot, updateTeamAccess, visibleIssue, workspaceSettings } from './workspace.mjs';
import { markInboxRead, notifyAssignment, notifySubscribers, setSubscription, subscribeAutomatically, updateNotification } from './notifications.mjs';
import { configureTriage, intakeStatus, reviewTriage, triageStatus } from './triage.mjs';
import { activeCycleStatus, configureRollover, generateCycles, hasRolledOver, removeMilestone, rollOverCycles, saveMilestone, saveProjectUpdate } from './planning.mjs';
import { assert, date, string } from './validation.mjs';
import { defaultIssueStatus, removeWorkflowStatus, reorderWorkflowStatus, saveWorkflowStatus, setWorkflowDefault } from './workflow.mjs';
import { moveTeamLabels, saveLabel, validateIssueLabels } from './labels.mjs';
import { configureEstimates, estimateSettings, supportsEstimate } from './estimates.mjs';
import { issueTemplateInput, saveIssueTemplate, setIssueTemplateDefaults } from './templates.mjs';
import { canSeeInitiative, postInitiativeUpdate, saveInitiative, setInitiativeProjects } from './initiatives.mjs';
import { setProjectDependency, setProjectSchedule } from './project-schedule.mjs';

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/accounts.js': ['accounts.js', 'text/javascript; charset=utf-8'],
  '/estimation.js': ['estimation.js', 'text/javascript; charset=utf-8'],
  '/initiatives.js': ['initiatives.js', 'text/javascript; charset=utf-8'],
  '/queues.js': ['queues.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
const issueFields = ['title', 'description', 'status_id', 'priority', 'assignee_id', 'project_id', 'cycle_id', 'parent_id', 'due_date', 'milestone_id', 'estimate'];
const fieldNames = ['title', 'description', 'status', 'priority', 'assignee', 'project', 'cycle', 'parent issue', 'due date', 'milestone', 'estimate'];

function findAccessibleIssue(actor, id) {
  const alias = one('SELECT * FROM issue_aliases WHERE identifier = ? COLLATE NOCASE', id);
  const issue = alias ? canSeeTeam(actor, alias.team_id) && one('SELECT * FROM issues WHERE id = ?', alias.issue_id)
    : one('SELECT * FROM issues WHERE id = ? OR identifier = ? COLLATE NOCASE', id, id);
  return issue && canSeeTeam(actor, issue.team_id) ? issue : undefined;
}

function findIssue(actor, id) {
  const issue = findAccessibleIssue(actor, id);
  assert(issue, 'Issue not found.', 404);
  return issue;
}

function activeIssue(actor, id) {
  const issue = findIssue(actor, id);
  assert(!issue.archived_at, 'Restore the issue before making changes.', 409);
  return issue;
}

function addIssueRelation(actor, id, { kind, target_id: targetId }) {
  assert(['blocks', 'blocked-by', 'related'].includes(kind) && typeof targetId === 'string', 'Choose a relationship and an issue.');
  return transaction(() => {
    const issue = activeIssue(actor, id);
    const target = activeIssue(actor, targetId);
    assert(issue.id !== target.id, 'Choose another issue.');
    const [sourceId, destinationId] = kind === 'blocked-by' ? [target.id, issue.id] : [issue.id, target.id];
    const storedKind = kind === 'blocked-by' ? 'blocks' : kind;
    const existing = one(`SELECT id, kind, source_id FROM issue_relations
      WHERE min(source_id, target_id) = min(?, ?) AND max(source_id, target_id) = max(?, ?)`, issue.id, target.id, issue.id, target.id);
    const teams = [issue.team_id, target.team_id];
    if (existing) {
      assert(existing.kind === storedKind && (storedKind === 'related' || existing.source_id === sourceId),
        'These issues already have a relationship. Remove it before choosing another.', 409);
      return { id: existing.id, teams, changed: false };
    }
    const relationId = randomUUID();
    run('INSERT INTO issue_relations(id, source_id, target_id, kind) VALUES (?, ?, ?, ?)', relationId, sourceId, destinationId, storedKind);
    return { id: relationId, teams, changed: true };
  });
}

function removeIssueRelation(actor, id, relationId) {
  return transaction(() => {
    const issue = activeIssue(actor, id);
    const relation = one('SELECT * FROM issue_relations WHERE id = ? AND (source_id = ? OR target_id = ?)', relationId, issue.id, issue.id);
    if (!relation) return [];
    const otherId = relation.source_id === issue.id ? relation.target_id : relation.source_id;
    const other = one('SELECT team_id FROM issues WHERE id = ?', otherId);
    if (!canSeeTeam(actor, other.team_id)) return [];
    run('DELETE FROM issue_relations WHERE id = ?', relationId);
    return [issue.team_id, other.team_id];
  });
}

function linkIssueReferences(actor, issueId, text, previousText = '') {
  const identifiers = value => new Set(value.toUpperCase().match(/\b[A-Z][A-Z0-9]*-\d+\b/g));
  const previous = identifiers(previousText);
  for (const identifier of identifiers(text)) {
    if (previous.has(identifier)) continue;
    const target = findAccessibleIssue(actor, identifier);
    if (!target || target.id === issueId || target.archived_at) continue;
    run(`INSERT INTO issue_relations(id, source_id, target_id, kind) VALUES (?, ?, ?, 'related')
      ON CONFLICT DO NOTHING`, randomUUID(), issueId, target.id);
  }
}

function writeLabels(issueId, labels) {
  run('DELETE FROM issue_labels WHERE issue_id = ?', issueId);
  for (const label of labels) run('INSERT INTO issue_labels VALUES (?, ?)', issueId, label);
}

function issueValues(actor, input, current) {
  const team = one('SELECT * FROM teams WHERE id = ?', current?.team_id || String(input.team_id ?? ''));
  assert(team && canSeeTeam(actor, team.id), 'Choose an accessible team.');
  const chosen = field => Object.hasOwn(input, field) ? input[field] : current?.[field];
  const title = string(chosen('title'), 200, 'Title');
  const description = string(chosen('description') ?? '', 20_000, 'Description', false);
  const defaultStatus = !current && defaultIssueStatus(team.id);
  const intake = !current && intakeStatus(actor, team.id, input.intake);
  const status = intake || String(chosen('status_id') ?? defaultStatus.id);
  const priority = chosen('priority') ?? 0;
  const assignee = chosen('assignee_id') || null;
  const project = chosen('project_id') || null;
  let cycle = chosen('cycle_id') || null;
  const milestone = (Object.hasOwn(input, 'milestone_id') || project === current?.project_id ? chosen('milestone_id') : null) || null;
  let parent = chosen('parent_id') || null;
  if (!parent && current?.parent_id && !visibleIssue(actor, current).parent_id) parent = current.parent_id;
  const due = date(chosen('due_date') ?? null, 'Due date');
  const estimate = chosen('estimate') ?? null;
  if (estimate !== null && estimate !== current?.estimate) {
    assert(supportsEstimate(estimateSettings(team.id), estimate), 'Choose an estimate from this team’s scale.');
  }
  const destination = one('SELECT category FROM statuses WHERE id = ? AND team_id = ?', status, team.id);
  assert(destination && (destination.category !== 'triage' || intake || current?.status_id === status), 'Choose a status from this team.');
  if (current && current.status_id !== status) {
    assert(one('SELECT category FROM statuses WHERE id = ?', current.status_id).category !== 'triage', 'Accept or decline this issue from triage to change its status.', 409);
  }
  assert(Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid priority.');
  assert(!assignee || assignee === current?.assignee_id || typeof assignee === 'string' && canAssign(actor, team, assignee), 'Choose an assignee with access to this team.');
  assert(!project || typeof project === 'string' && one('SELECT project_id FROM project_teams WHERE project_id = ? AND team_id = ?', project, team.id), 'Choose a project that includes this team.');
  assert(!milestone || typeof milestone === 'string' && one('SELECT id FROM milestones WHERE id = ? AND project_id = ?', milestone, project), 'Choose a milestone in this issue’s project.');
  assert(!cycle || typeof cycle === 'string' && one('SELECT id FROM cycles WHERE id = ? AND team_id = ?', cycle, team.id), 'Choose a cycle from this team.');
  if (activeCycleStatus(destination.category) && hasRolledOver(cycle)) {
    assert(cycle === current?.cycle_id, 'Active issues can’t be added to a cycle that has rolled over.');
    cycle = null;
  }
  if (parent && parent !== current?.parent_id) {
    assert(typeof parent === 'string' && one('SELECT id FROM issues WHERE id = ? AND team_id = ? AND archived_at IS NULL', parent, team.id), 'Choose an active parent issue from this team.');
    const ancestors = all(`WITH RECURSIVE ancestors(id, parent_id) AS (
      SELECT id, parent_id FROM issues WHERE id = ?
      UNION SELECT issues.id, issues.parent_id FROM issues JOIN ancestors ON issues.id = ancestors.parent_id
    ) SELECT id FROM ancestors`, parent);
    assert(!ancestors.some(ancestor => ancestor.id === current?.id), 'An issue can’t be its own ancestor.');
  }
  return { team, fields: [title, description, status, priority, assignee, project, cycle, parent, due, milestone, estimate] };
}

function createIssue(actor, input) {
  return transaction(() => {
    const draft = issueTemplateInput(actor, input);
    const { team, fields } = issueValues(actor, draft);
    const labels = validateIssueLabels(draft.label_ids ?? [], team.id);
    const { sequence } = one('UPDATE teams SET sequence = sequence + 1 WHERE id = ? RETURNING sequence', team.id);
    const id = randomUUID();
    const timestamp = now();
    run(`INSERT INTO issues(id, identifier, team_id, ${issueFields.join(', ')}, creator_id, created_at, updated_at, template_id)
      VALUES (${Array(7 + issueFields.length).fill('?').join(', ')})`, id, `${team.code}-${sequence}`, team.id, ...fields, actor.id, timestamp, timestamp, draft.template_id ?? null);
    writeLabels(id, labels);
    recordActivity(id, actor.id, 'created this issue');
    const issue = findIssue(actor, id);
    linkIssueReferences(actor, id, issue.description);
    subscribeAutomatically(id, actor.id);
    notifyAssignment(actor, issue);
    return issue;
  });
}

function editIssue(actor, id, input) {
  return transaction(() => {
    const issue = activeIssue(actor, id);
    assert(!Object.hasOwn(input, 'if_updated_at') || input.if_updated_at === issue.updated_at,
      'This issue changed while you were editing. Copy your changes, then reopen the issue to review the latest version.', 409);
    return applyIssueEdit(actor, issue, input);
  });
}

function applyIssueEdit(actor, issue, input) {
  assert(!Object.hasOwn(input, 'team_id') || input.team_id === issue.team_id, 'Issue team changes are not supported.');
  const { fields } = issueValues(actor, input, issue);
  const changed = issueFields.filter((field, index) => issue[field] !== fields[index]);
  const previousLabels = Object.hasOwn(input, 'label_ids') ? all('SELECT label_id FROM issue_labels WHERE issue_id = ? ORDER BY label_id', issue.id).map(row => row.label_id) : [];
  const labels = Object.hasOwn(input, 'label_ids') ? validateIssueLabels(input.label_ids, issue.team_id, previousLabels) : null;
  const labelsChanged = labels && JSON.stringify(previousLabels) !== JSON.stringify(labels);
  if (!changed.length && !labelsChanged) return issue;
  run(`UPDATE issues SET ${issueFields.map(field => `${field} = ?`).join(', ')}, triage_snoozed_until = NULL, updated_at = ? WHERE id = ?`, ...fields, nextIssueTimestamp(issue), issue.id);
  if (labelsChanged) writeLabels(issue.id, labels);
  const updated = findIssue(actor, issue.id);
  if (changed.includes('description')) linkIssueReferences(actor, issue.id, updated.description, issue.description);
  const reassigned = changed.includes('assignee_id');
  if (reassigned) subscribeAutomatically(issue.id, updated.assignee_id);
  if (changed.includes('status_id')) {
    const next = one('SELECT name, category FROM statuses WHERE id = ?', updated.status_id);
    recordActivity(issue.id, actor.id, `moved this issue to ${next.name}`);
    if (['completed', 'canceled'].includes(next.category) && next.category !== one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category) {
      notifySubscribers(actor, updated, next.category);
    }
  }
  const properties = changed.filter(field => field !== 'status_id').map(field => fieldNames[issueFields.indexOf(field)]);
  if (labelsChanged) properties.push('labels');
  if (properties.length) recordActivity(issue.id, actor.id, `updated ${new Intl.ListFormat('en').format(properties)}`);
  if (reassigned) notifyAssignment(actor, updated);
  return updated;
}

function moveIssue(actor, id, { team_id: teamId, if_updated_at: expected }) {
  return transaction(() => {
    assert(actor.role !== 'guest', 'Only workspace members can move issues across teams.', 403);
    const issue = activeIssue(actor, id);
    assert(expected === undefined || expected === issue.updated_at, 'The issue changed. Reopen it before moving.', 409);
    const team = typeof teamId === 'string' && one('SELECT id, code, visibility FROM teams WHERE id = ?', teamId);
    assert(team && canSeeTeam(actor, team.id) && team.id !== issue.team_id, 'Choose another accessible team.');
    const current = one('SELECT name, category FROM statuses WHERE id = ?', issue.status_id);
    const stage = current.category === 'triage' ? triageStatus(team.id)?.id
      : ['completed', 'canceled'].includes(current.category) ? null : intakeStatus(actor, team.id, false);
    const mapped = one(`SELECT id, category FROM statuses WHERE team_id = ? AND category = ? AND category <> 'triage'
      ORDER BY (name = ?) DESC, position LIMIT 1`, team.id, current.category, current.name)
      || defaultIssueStatus(team.id);
    const status = stage || mapped.id;
    const project = issue.project_id && one('SELECT project_id FROM project_teams WHERE project_id = ? AND team_id = ?', issue.project_id, team.id) ? issue.project_id : null;
    const assignee = issue.assignee_id && canAssign(actor, team, issue.assignee_id) ? issue.assignee_id : null;
    const cycle = issue.cycle_id && one(`SELECT destination.id FROM cycles AS source JOIN cycles AS destination
      ON source.start_date = destination.start_date AND source.end_date = destination.end_date
      WHERE source.id = ? AND destination.team_id = ?`, issue.cycle_id, team.id);
    const cycleId = cycle && (!activeCycleStatus(mapped.category) || stage || !hasRolledOver(cycle.id)) ? cycle.id : null;
    const estimate = supportsEstimate(estimateSettings(team.id), issue.estimate) ? issue.estimate : null;
    const { sequence } = one('UPDATE teams SET sequence = sequence + 1 WHERE id = ? RETURNING sequence', team.id);
    const issueId = issue.id === issue.identifier ? assignInternalId(issue) : issue.id;
    run('INSERT INTO issue_aliases VALUES (?, ?, ?)', issue.identifier, issueId, issue.team_id);
    run(`UPDATE issues SET identifier = ?, team_id = ?, status_id = ?, project_id = ?, milestone_id = ?,
      assignee_id = ?, cycle_id = ?, estimate = ?, triage_snoozed_until = NULL, updated_at = ? WHERE id = ?`,
    `${team.code}-${sequence}`, team.id, status, project, project ? issue.milestone_id : null, assignee, cycleId, estimate, nextIssueTimestamp(issue), issueId);
    moveTeamLabels(issueId, team.id);
    recordActivity(issueId, actor.id, 'moved this issue to another team');
    if (issue.estimate !== estimate) recordActivity(issueId, actor.id, 'cleared the estimate after a team move');
    return { issue: findIssue(actor, issueId), source: issue.team_id };
  });
}

function assignInternalId(issue) {
  // Sample issues use their original human-readable identifier as the primary key.
  // A move needs an opaque key so the former team's identifier is kept in its access scope.
  run('PRAGMA defer_foreign_keys = ON');
  const id = randomUUID();
  const references = [
    ['issues', 'id'], ['issues', 'parent_id'], ['issues', 'duplicate_of_id'], ['issue_labels', 'issue_id'],
    ['activity', 'issue_id'], ['issue_subscriptions', 'issue_id'], ['inbox_notifications', 'issue_id'], ['issue_aliases', 'issue_id'],
  ];
  for (const [table, column] of references) run(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, id, issue.id);
  run("UPDATE favorites SET resource_id = ? WHERE kind = 'issue' AND resource_id = ?", id, issue.id);
  return id;
}

function archiveIssue(actor, id, input) {
  assert(typeof input.archived === 'boolean', 'Specify whether to archive or restore the issue.');
  return transaction(() => setArchived(actor, findIssue(actor, id), input.archived));
}

function setArchived(actor, issue, archived) {
  if (Boolean(issue.archived_at) === archived) return issue;
  const reopen = !archived && hasRolledOver(issue.cycle_id) && activeCycleStatus(one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category);
  run('UPDATE issues SET archived_at = ?, cycle_id = ?, updated_at = ? WHERE id = ?', archived ? now() : null, reopen ? null : issue.cycle_id, nextIssueTimestamp(issue), issue.id);
  recordActivity(issue.id, actor.id, archived ? 'archived this issue' : 'restored this issue');
  return findIssue(actor, issue.id);
}

function updateIssues(actor, { ids, property, value }) {
  assert(Array.isArray(ids) && ids.length > 0 && ids.length <= 500 && ids.every(id => typeof id === 'string'), 'Select up to 500 issues.');
  assert(['status', 'priority', 'assignee_id', 'archived'].includes(property), 'Choose a supported issue property.');
  return transaction(() => {
    const resolved = ids.map(id => (property === 'archived' ? findIssue : activeIssue)(actor, id));
    const issues = [...new Map(resolved.map(issue => [issue.id, issue])).values()];
    if (property === 'archived') assert(typeof value === 'boolean', 'Choose to archive or restore the selection.');
    for (const issue of issues) {
      if (property === 'archived') {
        setArchived(actor, issue, value);
      } else if (property === 'status') {
        const status = typeof value === 'string' && one('SELECT id FROM statuses WHERE team_id = ? AND name = ?', issue.team_id, value);
        assert(status, `${issue.identifier} does not have that status.`);
        applyIssueEdit(actor, issue, { status_id: status.id });
      } else {
        applyIssueEdit(actor, issue, { [property]: value });
      }
    }
    return { count: issues.length, teamIds: [...new Set(issues.map(issue => issue.team_id))] };
  });
}

function comment(actor, id, input) {
  const body = string(input.body, 5_000, 'Comment');
  return transaction(() => {
    const issue = activeIssue(actor, id);
    recordActivity(issue.id, actor.id, body, 'comment');
    linkIssueReferences(actor, issue.id, body);
    run('UPDATE issues SET triage_snoozed_until = NULL, updated_at = ? WHERE id = ?', nextIssueTimestamp(issue), issue.id);
    notifySubscribers(actor, issue, 'comment');
    return findIssue(actor, issue.id);
  });
}

function saveProject(actor, input, id) {
  assert(actor.role !== 'guest', 'Project administration is available to members.', 403);
  const name = string(input.name, 100, 'Name');
  const description = string(input.description ?? '', 5_000, 'Description', false);
  const teamIds = input.team_ids;
  const lead = input.lead_id || null;
  const status = input.status || 'Planned';
  const target = date(input.target_date ?? null, 'Target date');
  assert(Array.isArray(teamIds) && teamIds.length && teamIds.every(id => typeof id === 'string' && canSeeTeam(actor, id)), 'Choose at least one accessible team.');
  assert(!lead || typeof lead === 'string' && teamIds.some(id => canAssign(actor, one('SELECT id, visibility FROM teams WHERE id = ?', id), lead)), 'Choose a lead who can access a project team.');
  assert(['Planned', 'In progress', 'Done'].includes(status), 'Choose a valid project status.');
  return transaction(() => {
    const projectId = id || randomUUID();
    const current = id ? one('SELECT start_date, priority FROM projects WHERE id = ?', id) : null;
    if (id) assert(canEditProject(actor, id), 'Project not found or access is limited.', 404);
    let start = Object.hasOwn(input, 'start_date') ? date(input.start_date, 'Start date') : current?.start_date ?? null;
    const today = now().slice(0, 10);
    if (!start && status === 'In progress' && (!target || today <= target)) start = today;
    const priority = input.priority ?? current?.priority ?? 0;
    assert(!start || !target || start <= target, 'The target date must be on or after the start date.');
    assert(Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid project priority.');
    if (id) {
      for (const { team_id: team } of all('SELECT team_id FROM project_teams WHERE project_id = ?', id)) {
        if (teamIds.includes(team)) continue;
        const linked = one('SELECT identifier FROM issues WHERE project_id = ? AND team_id = ? LIMIT 1', id, team);
        assert(!linked, linked && `Remove this project from ${linked.identifier} and the team’s other linked issues before removing the team.`, 409);
        run('DELETE FROM project_teams WHERE project_id = ? AND team_id = ?', id, team);
      }
      run('UPDATE projects SET name = ?, description = ?, status = ?, lead_id = ?, target_date = ?, start_date = ?, priority = ? WHERE id = ?', name, description, status, lead, target, start, priority, id);
    } else {
      run('INSERT INTO projects(id, name, description, status, lead_id, target_date, color, start_date, priority) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', projectId, name, description, status, lead, target, 'green', start, priority);
    }
    for (const team of new Set(teamIds)) run('INSERT OR IGNORE INTO project_teams VALUES (?, ?)', projectId, team);
    return { id: projectId };
  });
}

function saveCycle(actor, input, id) {
  assert(actor.role !== 'guest', 'Cycle administration is available to members.', 403);
  const name = string(input.name, 100, 'Name');
  const team = String(input.team_id ?? '');
  const start = date(input.start_date ?? null, 'Start date');
  const end = date(input.end_date ?? null, 'End date');
  assert(canSeeTeam(actor, team), 'Choose an accessible team.');
  assert(start && end && start <= end, 'Choose a valid date range.');
  return transaction(() => {
    if (id) {
      const cycle = one('SELECT team_id, start_date, end_date FROM cycles WHERE id = ?', id);
      assert(cycle && canSeeTeam(actor, cycle.team_id), 'Cycle not found.', 404);
      assert(cycle.team_id === team, 'Choose the existing team for this cycle.');
      assert(!hasRolledOver(id) || cycle.start_date === start && cycle.end_date === end, 'Dates are fixed after a cycle rolls over.', 409);
    }
    const cycleId = id || randomUUID();
    assert(!one('SELECT id FROM cycles WHERE id <> ? AND team_id = ? AND start_date <= ? AND end_date >= ?', cycleId, team, end, start), 'This cycle overlaps an existing cycle for the team.', 409);
    if (id) run('UPDATE cycles SET name = ?, start_date = ?, end_date = ? WHERE id = ?', name, start, end, id);
    else run('INSERT INTO cycles VALUES (?, ?, ?, ?, ?)', cycleId, team, name, start, end);
    return { id: cycleId };
  });
}

function saveView(actor, input, id = randomUUID()) {
  const name = string(input.name, 60, 'Name');
  const { scope, layout, tab, filters } = input.config ?? {};
  assert(canSeeViewScope(actor, scope) && ['list', 'board'].includes(layout) && ['all', 'active', 'backlog', 'assigned', 'created', 'subscribed'].includes(tab), 'Invalid view settings.');
  assert(filters && typeof filters === 'object' && !Array.isArray(filters), 'Invalid filters.');
  const allowed = ['query', 'status', 'priority', 'assignee', 'label', 'project', 'milestone', 'cycle', 'due', 'dependency', 'estimate', 'template', 'sort', 'group'];
  assert(Object.entries(filters).every(([key, value]) => allowed.includes(key) && typeof value === 'string' && value.length <= 160), 'Invalid filter values.');
  assert(!filters.group || ['status', 'assignee', 'priority', 'team', 'none'].includes(filters.group), 'Choose a valid grouping.');
  assert(!filters.dependency || ['blocked', 'blocking'].includes(filters.dependency), 'Choose a valid dependency filter.');
  assert(!filters.estimate || /^(?:none|[0-9]|[1-5][0-9]|6[0-4])$/.test(filters.estimate), 'Choose a valid estimate filter.');
  run(`INSERT INTO views(id, name, config, owner_id) VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, config = excluded.config WHERE views.owner_id = excluded.owner_id`, id, name, JSON.stringify({ scope, layout, tab, filters }), actor.id);
  return { id };
}

function setFavorite(actor, { kind, resource_id: resourceId, favorite }) {
  assert(['issue', 'team', 'project', 'cycle', 'view', 'initiative'].includes(kind) && typeof favorite === 'boolean', 'Choose what to favorite.');
  const id = string(resourceId, 128, 'Item');
  return transaction(() => {
    let resolved = id;
    if (kind === 'issue') resolved = findIssue(actor, id).id;
    if (kind === 'team') assert(canSeeTeam(actor, id), 'Item not found.', 404);
    if (kind === 'project') assert(canSeeProject(actor, id), 'Item not found.', 404);
    if (kind === 'initiative') assert(canSeeInitiative(actor, one('SELECT team_id FROM initiatives WHERE id = ?', id)), 'Item not found.', 404);
    if (kind === 'cycle') assert(canSeeViewScope(actor, `cycles/${id}`), 'Item not found.', 404);
    if (kind === 'view') {
      const view = one('SELECT config FROM views WHERE id = ? AND owner_id = ?', id, actor.id);
      assert(view && canSeeViewScope(actor, JSON.parse(view.config).scope), 'Item not found.', 404);
    }
    const result = favorite
      ? run('INSERT INTO favorites VALUES (?, ?, ?) ON CONFLICT DO NOTHING', actor.id, kind, resolved)
      : run('DELETE FROM favorites WHERE person_id = ? AND kind = ? AND resource_id = ?', actor.id, kind, resolved);
    return { changed: Boolean(result.changes), id: resolved };
  });
}

async function jsonBody(req) {
  assert(req.headers['content-type']?.split(';')[0] === 'application/json', 'Use an application/json request.', 415);
  assert(!req.headers.origin || req.headers.origin === `http://${req.headers.host}`, 'Origin is not allowed.', 403);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    assert(bytes <= 128 * 1024, 'Request is too large.', 413);
    chunks.push(chunk);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString()); } catch { assert(false, 'Invalid JSON.'); }
  assert(value && typeof value === 'object' && !Array.isArray(value), 'Expected an object.');
  return value;
}

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

const listeners = new Set();

function publish({ teams = [], people = [], requireAllTeams = false }) {
  for (const listener of listeners) {
    const actor = sessionActor(listener.req);
    if (!actor) {
      listener.res.end('event: signed-out\ndata: {}\n\n');
    } else if (people.includes(actor.id) || teams.length && (requireAllTeams ? teams.every(team => canSeeTeam(actor, team)) : teams.some(team => canSeeTeam(actor, team)))) {
      listener.res.write('event: workspace\ndata: {}\n\n');
    }
  }
}

function publishInitiative(teamId, projectIds) {
  const recipients = all("SELECT person_id AS id, role FROM workspace_members WHERE role <> 'guest'")
    .filter(actor => (!teamId || canSeeTeam(actor, teamId)) && (!projectIds || projectIds.some(id => canSeeProject(actor, id))));
  publish({ people: recipients.map(actor => actor.id) });
}

function stream(req, res) {
  assert(!req.headers.origin || req.headers.origin === `http://${req.headers.host}`, 'Origin is not allowed.', 403);
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  res.write('event: ready\ndata: {}\n\n');
  const listener = { req, res };
  listeners.add(listener);
  const heartbeat = setInterval(() => {
    if (!sessionActor(req)) res.end('event: signed-out\ndata: {}\n\n');
    else res.write(': heartbeat\n\n');
  }, 15_000);
  heartbeat.unref();
  res.once('close', () => {
    listeners.delete(listener);
    clearInterval(heartbeat);
  });
}

const server = createServer(async (req, res) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const host = req.headers.host || '';
    assert(/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host), 'Use localhost to access this workspace.', 403);
    const path = new URL(req.url, 'http://localhost').pathname;
    const method = req.method;
    const asset = Object.hasOwn(assets, path) && assets[path];
    if (asset && ['GET', 'HEAD'].includes(method)) {
      const [file, type] = asset;
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      return res.end(method === 'HEAD' ? undefined : await readFile(new URL(`./public/${file}`, import.meta.url)));
    }
    if (method === 'GET' && path === '/api/session') {
      const actor = sessionActor(req);
      return json(res, 200, actor ? { signedIn: true } : { signedIn: false, needsSetup: needsSetup(), workspace: workspace().name });
    }
    const input = ['POST', 'PATCH', 'DELETE'].includes(method) ? await jsonBody(req) : null;
    if (method === 'POST' && ['/api/setup', '/api/sign-in', '/api/invitations/accept'].includes(path)) {
      allowAuthentication(req.socket.remoteAddress);
      const authorize = path === '/api/setup' ? setupOwner : path === '/api/sign-in' ? signIn : acceptInvitation;
      const person = await authorize(input);
      startSession(req, res, person);
      if (path === '/api/invitations/accept') {
        const owner = one("SELECT person_id FROM workspace_members WHERE role = 'owner'");
        publish({ people: [owner.person_id] });
      }
      return json(res, 200, { signedIn: true });
    }
    if (method === 'POST' && path === '/api/sign-out') {
      endSession(req, res);
      publish({});
      return json(res, 200, { signedIn: false });
    }
    const actor = sessionActor(req);
    assert(actor, 'Sign in to access this workspace.', 401);
    if (method === 'GET' && path === '/api/workspace') return json(res, 200, snapshot(actor));
    if (method === 'GET' && path === '/api/events') return stream(req, res);
    if (method === 'PATCH' && path === '/api/favorites') {
      const favorite = setFavorite(actor, input);
      if (favorite.changed) publish({ people: [actor.id] });
      return json(res, 200, { favorite: input.favorite, resource_id: favorite.id });
    }
    if (path.startsWith('/api/settings')) {
      assert(actor.role === 'owner', 'Workspace settings are available to the owner.', 403);
      if (method === 'GET' && path === '/api/settings') return json(res, 200, workspaceSettings());
      if (method === 'POST' && path === '/api/settings/invitations') {
        const invite = createInvitation(input);
        publish({ people: [actor.id] });
        return json(res, 201, invite);
      }
      const invitation = path.match(/^\/api\/settings\/invitations\/([a-z0-9-]+)$/i);
      const team = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)$/i);
      const triage = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/triage$/i);
      const rollover = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/rollover$/i);
      const workflow = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/workflow$/i);
      const estimates = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/estimates$/i);
      const status = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/statuses(?:\/([a-z0-9-]+))?$/i);
      const label = path.match(/^\/api\/settings\/labels(?:\/([a-z0-9-]+))?$/i);
      const template = path.match(/^\/api\/settings\/templates(?:\/([a-z0-9-]+))?$/i);
      const templateDefaults = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/template-defaults$/i);
      if (method === 'DELETE' && invitation) {
        revokeInvitation(invitation[1]);
        publish({ people: [actor.id] });
        return json(res, 200, { revoked: true });
      }
      if (method === 'PATCH' && team) {
        const people = updateTeamAccess(actor, team[1], input);
        publish({ people });
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && triage) {
        configureTriage(actor, triage[1], input);
        publish({ teams: [triage[1]] });
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && rollover) {
        configureRollover(rollover[1], input);
        maintainCycles();
        publish({ teams: [rollover[1]] });
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && workflow) {
        setWorkflowDefault(workflow[1], input.default_status_id);
        publish({ teams: [workflow[1]] });
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && estimates) {
        configureEstimates(actor, estimates[1], input);
        publish({ teams: [estimates[1]] });
        return json(res, 200, { updated: true });
      }
      if (label && (method === 'POST' && !label[1] || method === 'PATCH' && label[1])) {
        const result = saveLabel(actor, input, label[1]);
        if (result.teamId) publish({ teams: [result.teamId] });
        else publish({ people: all('SELECT person_id FROM workspace_members').map(row => row.person_id) });
        return json(res, label[1] ? 200 : 201, { id: result.id });
      }
      if (template && (method === 'POST' && !template[1] || method === 'PATCH' && template[1])) {
        const result = saveIssueTemplate(actor, input, template[1]);
        if (result.teamId) publish({ teams: [result.teamId] });
        else publish({ people: all('SELECT person_id FROM workspace_members').map(row => row.person_id) });
        return json(res, template[1] ? 200 : 201, { id: result.id });
      }
      if (method === 'PATCH' && templateDefaults) {
        setIssueTemplateDefaults(actor, templateDefaults[1], input);
        publish({ teams: [templateDefaults[1]] });
        return json(res, 200, { updated: true });
      }
      if (status) {
        const [, teamId, id] = status;
        if (method === 'POST' && !id || method === 'PATCH' && id) {
          if (id && Object.hasOwn(input, 'direction')) {
            if (reorderWorkflowStatus(teamId, id, input.direction)) publish({ teams: [teamId] });
            return json(res, 200, { id });
          }
          const statusId = saveWorkflowStatus(teamId, input, id);
          publish({ teams: [teamId] });
          return json(res, id ? 200 : 201, { id: statusId });
        }
        if (method === 'DELETE' && id) {
          removeWorkflowStatus(actor, teamId, id, input.replacement_id);
          publish({ teams: [teamId] });
          return json(res, 200, { removed: true });
        }
      }
    }
    const issueRoute = path.match(/^\/api\/issues\/([a-z0-9-]+)(?:\/(activity|archive|triage|subscription|move))?$/i);
    const relationRoute = path.match(/^\/api\/issues\/([a-z0-9-]+)\/relations(?:\/([a-z0-9-]+))?$/i);
    const viewRoute = path.match(/^\/api\/views\/([a-z0-9-]+)$/i);
    const planningRoute = path.match(/^\/api\/(projects|cycles)\/([a-z0-9-]+)$/i);
    const initiativeRoute = path.match(/^\/api\/initiatives(?:\/([a-z0-9-]+)(?:\/(projects|updates))?)?$/i);
    const milestone = path.match(/^\/api\/projects\/([a-z0-9-]+)\/milestones(?:\/([a-z0-9-]+))?$/i);
    const projectUpdate = path.match(/^\/api\/projects\/([a-z0-9-]+)\/updates(?:\/([a-z0-9-]+))?$/i);
    const projectSchedule = path.match(/^\/api\/projects\/([a-z0-9-]+)\/schedule$/i);
    const projectDependency = path.match(/^\/api\/projects\/([a-z0-9-]+)\/dependencies\/([a-z0-9-]+)$/i);
    const inboxRoute = path.match(/^\/api\/inbox\/([a-z0-9-]+)$/i);
    if (projectSchedule && method === 'PATCH') {
      const id = projectSchedule[1];
      const updated = setProjectSchedule(actor, id, input);
      if (updated) publish({ teams: projectTeamIds(id) });
      return json(res, 200, { updated });
    }
    if (projectDependency && (method === 'PATCH' || method === 'DELETE')) {
      const [, blocking, blocked] = projectDependency;
      const updated = setProjectDependency(actor, blocking, blocked, method === 'PATCH');
      if (updated) {
        const people = all('SELECT person_id AS id, role FROM workspace_members')
          .filter(member => canSeeProject(member, blocking) && canSeeProject(member, blocked)).map(member => member.id);
        publish({ people });
      }
      return json(res, 200, { updated });
    }
    if (projectUpdate) {
      const [, projectId, id] = projectUpdate;
      if (!id && method === 'POST' || id && method === 'PATCH') {
        const result = saveProjectUpdate(actor, projectId, input, id);
        publish({ teams: result.teams });
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (milestone) {
      const [, projectId, id] = milestone;
      if (id && method === 'DELETE') {
        publish({ teams: removeMilestone(actor, projectId, id) });
        return json(res, 200, { removed: true });
      }
      if (!id && method === 'POST' || id && method === 'PATCH') {
        const result = saveMilestone(actor, projectId, input, id);
        publish({ teams: result.teams });
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (method === 'PATCH' && inboxRoute) {
      if (inboxRoute[1] === 'read-all') markInboxRead(actor);
      else updateNotification(actor, inboxRoute[1], input);
      publish({ people: [actor.id] });
      return json(res, 200, { updated: true });
    }
    if (method === 'PATCH' && path === '/api/issues/bulk') {
      const { count, teamIds } = updateIssues(actor, input);
      publish({ teams: teamIds });
      return json(res, 200, { count });
    }
    if (method === 'POST' && path === '/api/issues') {
      const issue = createIssue(actor, input);
      publish({ teams: [issue.team_id] });
      return json(res, 201, visibleIssue(actor, issue));
    }
    if (relationRoute) {
      const [, issueId, relationId] = relationRoute;
      if (!relationId && method === 'POST') {
        const { id, teams, changed } = addIssueRelation(actor, issueId, input);
        if (changed) publish({ teams, requireAllTeams: true });
        return json(res, changed ? 201 : 200, { id });
      }
      if (relationId && method === 'DELETE') {
        const teams = removeIssueRelation(actor, issueId, relationId);
        if (teams.length) publish({ teams, requireAllTeams: true });
        return json(res, 200, { removed: Boolean(teams.length) });
      }
    }
    if (method === 'PATCH' && issueRoute && (!issueRoute[2] || issueRoute[2] === 'archive')) {
      const edit = issueRoute[2] === 'archive' ? archiveIssue : editIssue;
      const issue = edit(actor, issueRoute[1], input);
      publish({ teams: [issue.team_id] });
      return json(res, 200, visibleIssue(actor, issue));
    }
    if (method === 'POST' && issueRoute?.[2] === 'activity') {
      const issue = comment(actor, issueRoute[1], input);
      publish({ teams: [issue.team_id] });
      return json(res, 201, visibleIssue(actor, issue));
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'triage') {
      const team = reviewTriage(actor, issueRoute[1], input);
      publish({ teams: [team] });
      return json(res, 200, { updated: true });
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'move') {
      const result = moveIssue(actor, issueRoute[1], input);
      publish({ teams: [result.source, result.issue.team_id] });
      return json(res, 200, visibleIssue(actor, result.issue));
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'subscription') {
      setSubscription(actor, findIssue(actor, issueRoute[1]), input.subscribed);
      publish({ people: [actor.id] });
      return json(res, 200, { subscribed: input.subscribed });
    }
    if (method === 'POST' && path === '/api/projects') {
      const project = saveProject(actor, input);
      publish({ teams: input.team_ids });
      return json(res, 201, project);
    }
    if (initiativeRoute) {
      const [, id, section] = initiativeRoute;
      if (!section && (!id && method === 'POST' || id && method === 'PATCH')) {
        const result = saveInitiative(actor, input, id);
        publishInitiative(result.teamId);
        return json(res, id ? 200 : 201, { id: result.id });
      }
      if (section === 'projects' && method === 'PATCH') {
        const result = setInitiativeProjects(actor, id, input);
        if (result.changed.length) publishInitiative(result.teamId, result.changed);
        return json(res, 200, { updated: Boolean(result.changed.length) });
      }
      if (section === 'updates' && method === 'POST') {
        const result = postInitiativeUpdate(actor, id, input);
        publishInitiative(result.teamId);
        return json(res, 201, { id });
      }
    }
    if (method === 'POST' && path === '/api/cycles') {
      const cycle = saveCycle(actor, input);
      publish({ teams: [input.team_id] });
      return json(res, 201, cycle);
    }
    if (method === 'PATCH' && planningRoute) {
      const [, kind, id] = planningRoute;
      const project = kind === 'projects';
      const previous = project ? projectTeamIds(id) : [];
      const save = project ? saveProject : saveCycle;
      const result = save(actor, input, id);
      publish({ teams: project ? [...new Set([...previous, ...input.team_ids])] : [input.team_id] });
      return json(res, 200, result);
    }
    if (method === 'POST' && path === '/api/views') {
      const view = saveView(actor, input);
      publish({ people: [actor.id] });
      return json(res, 201, view);
    }
    if (method === 'PATCH' && viewRoute) {
      assert(one('SELECT id FROM views WHERE id = ? AND owner_id = ?', viewRoute[1], actor.id), 'View not found.', 404);
      const view = saveView(actor, input, viewRoute[1]);
      publish({ people: [actor.id] });
      return json(res, 200, view);
    }
    if (method === 'DELETE' && viewRoute) {
      const removed = transaction(() => {
        if (!run('DELETE FROM views WHERE id = ? AND owner_id = ?', viewRoute[1], actor.id).changes) return false;
        run("DELETE FROM favorites WHERE person_id = ? AND kind = 'view' AND resource_id = ?", actor.id, viewRoute[1]);
        return true;
      });
      if (removed) publish({ people: [actor.id] });
      return json(res, 200, { removed });
    }
    json(res, 404, { error: 'Not found.' });
  } catch (error) {
    if (!error.status) console.error(error);
    if (res.headersSent) return res.destroy();
    json(res, error.status || 500, { error: error.status ? error.message : 'The workspace couldn’t complete the request.' });
  }
});

server.listen(Number(process.env.PORT || 4173), '127.0.0.1', () => {
  console.log(`Relay is running at http://127.0.0.1:${server.address().port}`);
});

function maintainCycles() {
  try {
    const teams = [...new Set([...generateCycles(), ...rollOverCycles()])];
    if (teams.length) publish({ teams });
  } catch (error) {
    console.error('Cycle maintenance failed', error);
  }
}

maintainCycles();
setInterval(maintainCycles, 60_000).unref();
