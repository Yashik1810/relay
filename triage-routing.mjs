import { all, one, run, transaction } from './db.mjs';
import { canSeeTeam, nextIssueTimestamp, recordActivity, teamReviewer } from './workspace.mjs';
import { notifyAssignment } from './notifications.mjs';
import { assert, string } from './validation.mjs';
import { duringBusinessHours } from './service-calendar.mjs';
import { normalizeCoverage, scheduledReviewer } from './triage-schedule.mjs';

const sources = ['any', 'issue', 'workspace_form', 'shared_link'];
const scheduleOptions = ['any', 'open', 'closed'];
const ruleKey = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const priority = value => value === null || Number.isInteger(value) && value >= 0 && value <= 4;

function savedRouting(teamId) {
  const row = one(`SELECT routing.*, deadline.business_schedule FROM teams AS team
    LEFT JOIN team_triage_routing AS routing ON routing.team_id = team.id
    LEFT JOIN team_response_rules AS deadline ON deadline.team_id = team.id WHERE team.id = ?`, teamId);
  return {
    version: row.version ?? 0, rules: JSON.parse(row.rules_json ?? '[]'),
    cursors: JSON.parse(row.cursors_json ?? '{}'), schedule: JSON.parse(row.business_schedule ?? 'null'),
  };
}

function eligibleReviewers(teamId, excluding = null) {
  return all(`SELECT person.id, person.name FROM active_workspace_members AS member
    JOIN people AS person ON person.id = member.person_id JOIN teams AS team ON team.id = ?
    LEFT JOIN team_members AS access ON access.team_id = team.id AND access.person_id = person.id
    WHERE member.role <> 'guest' AND (access.person_id IS NOT NULL OR member.role = 'owner' AND team.visibility = 'workspace')
      AND person.id IS NOT ? ORDER BY person.name COLLATE NOCASE, person.id`, teamId, excluding);
}

function routingChoices(teamId, schedule) {
  return {
    reviewers: eligibleReviewers(teamId),
    labels: all(`SELECT id, name FROM labels WHERE archived_at IS NULL AND (team_id IS NULL OR team_id = ?)
      ORDER BY name COLLATE NOCASE, id`, teamId),
    forms: all(`SELECT id, json_extract(COALESCE(published_json, draft_json), '$.name') AS name FROM intake_forms
      WHERE team_id = ? AND archived_at IS NULL ORDER BY name COLLATE NOCASE, id`, teamId),
    business_schedule: schedule,
  };
}

function requireRoutingAccess(actor, teamId) {
  assert(actor.role === 'owner', 'Only the workspace owner can manage triage routing.', 403);
  assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
}

export function triageRouting(actor, teamId) {
  requireRoutingAccess(actor, teamId);
  const { version, rules, schedule } = savedRouting(teamId);
  return { version, rules, ...routingChoices(teamId, schedule) };
}

export function triageCoverageOverview(actor, teamId, time = Date.now()) {
  assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
  assert(actor.role !== 'guest' && teamReviewer(actor, teamId), 'Only team reviewers can view scheduled coverage.', 403);
  if (!one('SELECT 1 FROM team_triage WHERE team_id = ?', teamId)) return [];
  const { rules } = savedRouting(teamId);
  const reviewers = new Map(eligibleReviewers(teamId).map(person => [person.id, person.name]));
  const eligible = new Set(reviewers.keys());
  return rules.filter(rule => rule.enabled && rule.coverage).map(rule => {
    const current = scheduledReviewer(rule.coverage, rule.reviewer_ids, eligible, time);
    const next = scheduledReviewer(rule.coverage, rule.reviewer_ids, eligible, current.next_handoff_at);
    return { name: rule.name, current: reviewers.get(current.assignee) ?? null, next: reviewers.get(next.assignee) ?? null,
      next_handoff_at: current.next_handoff_at, timezone: rule.coverage.timezone };
  });
}

function normalizeRules(rules, choices, previous) {
  assert(Array.isArray(rules) && rules.length <= 20, 'Use at most 20 routing rules.');
  const ids = new Set();
  const reviewers = new Set(choices.reviewers.map(item => item.id));
  const forms = new Set(choices.forms.map(item => item.id));
  const labels = new Set(choices.labels.map(item => item.id));
  const prior = new Map(previous.map(rule => [rule.id, rule]));
  return rules.map(rule => {
    assert(rule && typeof rule === 'object' && typeof rule.id === 'string' && ruleKey.test(rule.id) && !ids.has(rule.id),
      'Each routing rule needs a unique identifier.');
    ids.add(rule.id);
    const { id, enabled, source, form_id = null, match_priority = null, set_priority = null, label_id = null,
      reviewer_ids = [], business_hours = 'any' } = rule;
    const old = prior.get(id);
    const name = string(rule.name, 80, 'Rule name');
    const title_contains = string(rule.title_contains ?? '', 120, 'Title text', false);
    assert(typeof enabled === 'boolean' && sources.includes(source), 'Choose the rule state and request source.');
    assert(form_id === null || source !== 'issue' && (forms.has(form_id) || old?.form_id === form_id),
      'Choose a request form from this team.');
    assert(priority(match_priority) && priority(set_priority) && set_priority !== 0, 'Choose a valid rule priority.');
    assert(label_id === null || labels.has(label_id) || old?.label_id === label_id, 'Choose an active label available to this team.');
    assert(Array.isArray(reviewer_ids) && reviewer_ids.length <= 50 && new Set(reviewer_ids).size === reviewer_ids.length
      && reviewer_ids.every(id => reviewers.has(id) || old?.reviewer_ids.includes(id)), 'Choose eligible team reviewers.');
    assert(scheduleOptions.includes(business_hours) && (business_hours === 'any' || choices.business_schedule || old?.business_hours === business_hours),
      'Configure team business hours before using a business-hours condition.');
    assert(label_id || set_priority || reviewer_ids.length, 'Choose at least one routing action.');
    const coverage = normalizeCoverage(rule.coverage, reviewer_ids);
    return { id, name, enabled, source, form_id, title_contains, match_priority, set_priority, label_id, reviewer_ids, business_hours, coverage };
  });
}

function retainedCursors(current, rules) {
  const previous = new Map(current.rules.map(rule => [rule.id, rule]));
  return Object.fromEntries(rules.filter(rule => current.cursors[rule.id]
    && JSON.stringify(rule.reviewer_ids) === JSON.stringify(previous.get(rule.id)?.reviewer_ids))
    .map(rule => [rule.id, current.cursors[rule.id]]));
}

export function saveTriageRouting(actor, teamId, input) {
  requireRoutingAccess(actor, teamId);
  return transaction(() => {
    const current = savedRouting(teamId);
    assert(input.version === current.version, 'Routing rules changed. Reopen them before saving.', 409);
    const rules = normalizeRules(input.rules, routingChoices(teamId, current.schedule), current.rules);
    const cursors = retainedCursors(current, rules);
    run(`INSERT INTO team_triage_routing(team_id, rules_json, cursors_json) VALUES (?, ?, ?)
      ON CONFLICT(team_id) DO UPDATE SET rules_json = excluded.rules_json, cursors_json = excluded.cursors_json, version = version + 1`,
    teamId, JSON.stringify(rules), JSON.stringify(cursors));
    run(`DELETE FROM triage_coverage_assignments WHERE team_id = ? AND rule_id NOT IN (SELECT value FROM json_each(?))`,
      teamId, JSON.stringify(rules.filter(rule => rule.enabled && rule.coverage?.handoff_pending).map(rule => rule.id)));
    return { version: current.version + 1 };
  });
}

function evaluate(teamId, routing, request, time) {
  const { rules, cursors, schedule } = routing;
  const title = request.title.toLowerCase();
  const matched = rules.filter(rule => rule.enabled
    && (rule.source === 'any' || rule.source === request.source)
    && (!rule.form_id || rule.form_id === request.form_id)
    && (rule.match_priority === null || rule.match_priority === request.priority)
    && title.includes(rule.title_contains.toLowerCase())
    && (rule.business_hours === 'any' || schedule && duringBusinessHours(time, schedule) === (rule.business_hours === 'open')));
  if (!matched.length) return null;
  const available = request.assignee_id ? new Set() : new Set(eligibleReviewers(teamId, request.submitter_id ?? null).map(person => person.id));
  for (const rule of matched) {
    const pool = rule.reviewer_ids;
    const start = pool.indexOf(cursors[rule.id]) + 1;
    const coverage = rule.coverage && scheduledReviewer(rule.coverage, pool, available, time);
    const assignee = coverage ? coverage.assignee : [...pool.slice(start), ...pool.slice(0, start)].find(id => available.has(id)) ?? null;
    const label = rule.label_id && !request.label_ids.includes(rule.label_id) && one(`SELECT id FROM labels
      WHERE id = ? AND archived_at IS NULL AND (team_id IS NULL OR team_id = ?)`, rule.label_id, teamId);
    const setPriority = request.priority === 0 ? rule.set_priority : null;
    if (assignee || label || setPriority) return { rule_id: rule.id, rule_name: rule.name,
      assignee_id: assignee, label_id: label?.id ?? null, priority: setPriority,
      ...(coverage ? { next_handoff_at: coverage.next_handoff_at, handoff_pending: rule.coverage.handoff_pending } : {}) };
  }
  return null;
}

export function applyTriageRouting(teamId, request, time = Date.now()) {
  const routing = savedRouting(teamId);
  const result = evaluate(teamId, routing, request, time);
  if (result?.assignee_id && result.next_handoff_at === undefined) {
    routing.cursors[result.rule_id] = result.assignee_id;
    run('UPDATE team_triage_routing SET cursors_json = ? WHERE team_id = ?', JSON.stringify(routing.cursors), teamId);
  }
  return result;
}

export function trackCoverageAssignment(issueId, teamId, ruleId) {
  run('INSERT INTO triage_coverage_assignments(issue_id, team_id, rule_id) VALUES (?, ?, ?)', issueId, teamId, ruleId);
}

export function applyTriageHandoffs(time = Date.now()) {
  if (!one('SELECT 1 FROM triage_coverage_assignments LIMIT 1')) return [];
  return transaction(() => {
    const changes = new Set();
    const rows = all(`SELECT issue.id, issue.assignee_id, issue.creator_id, issue.updated_at, tracking.team_id, tracking.rule_id
      FROM triage_coverage_assignments AS tracking JOIN issues AS issue ON issue.id = tracking.issue_id
      JOIN team_triage AS triage ON triage.team_id = issue.team_id JOIN statuses AS status ON status.id = issue.status_id
      JOIN teams AS team ON team.id = issue.team_id
      WHERE team.retired_at IS NULL AND team.deleted_at IS NULL AND issue.deleted_at IS NULL AND issue.archived_at IS NULL AND status.category = 'triage'`);
    for (const [teamId, issues] of Map.groupBy(rows, issue => issue.team_id)) {
      const { rules } = savedRouting(teamId);
      const byId = new Map(rules.filter(rule => rule.enabled && rule.coverage?.handoff_pending).map(rule => [rule.id, rule]));
      const eligible = eligibleReviewers(teamId);
      for (const issue of issues) {
        const rule = byId.get(issue.rule_id);
        if (!rule) continue;
        const available = new Set(eligible.filter(person => person.id !== issue.creator_id).map(person => person.id));
        const { assignee } = scheduledReviewer(rule.coverage, rule.reviewer_ids, available, time);
        if (issue.assignee_id === assignee) continue;
        run('UPDATE issues SET assignee_id = ?, updated_at = ? WHERE id = ?', assignee, nextIssueTimestamp(issue, time), issue.id);
        trackCoverageAssignment(issue.id, teamId, rule.id);
        recordActivity(issue.id, 'issue-rules', assignee ? 'handed off this issue to the reviewer on coverage' : 'cleared the assignee because no reviewer was on coverage');
        notifyAssignment({ id: 'issue-rules' }, { ...issue, assignee_id: assignee });
        changes.add(teamId);
      }
    }
    return [...changes];
  });
}

export function previewTriageRouting(actor, teamId, input, time = Date.now()) {
  requireRoutingAccess(actor, teamId);
  const current = savedRouting(teamId);
  assert(input.version === current.version, 'Routing rules changed. Reopen them before previewing.', 409);
  const choices = routingChoices(teamId, current.schedule);
  const rules = normalizeRules(input.rules, choices, current.rules);
  const { source, form_id = null, priority: requestPriority } = input.request ?? {};
  assert(source !== 'any' && sources.includes(source) && priority(requestPriority) && requestPriority !== null,
    'Choose the preview source and priority.');
  assert(form_id === null || source !== 'issue' && choices.forms.some(form => form.id === form_id), 'Choose a preview form from this team.');
  const title = string(input.request.title ?? '', 200, 'Preview title');
  if (input.request.at != null) {
    assert(Number.isSafeInteger(input.request.at) && input.request.at >= Date.parse('0001-01-01T00:00:00Z')
      && input.request.at <= Date.parse('9999-12-31T23:59:59.999Z'),
      'Choose a valid preview date and time.');
    time = input.request.at;
  }
  const request = { title, source, form_id, priority: requestPriority, label_ids: [] };
  return { result: evaluate(teamId, { ...current, rules, cursors: retainedCursors(current, rules) }, request, time) };
}
