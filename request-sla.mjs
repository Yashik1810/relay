import { randomUUID } from 'node:crypto';
import { all, one, run, transaction } from './db.mjs';
import { assert } from './validation.mjs';
import { canSeeTeam, teamReviewer } from './workspace.mjs';
import { deadlineInHours, normalizeBusinessSchedule } from './service-calendar.mjs';
import { deliverInboxNotice } from './inbox-delivery.mjs';

export function teamResponseRule(actor, teamId) {
  assert(actor.role === 'owner', 'Only the workspace owner can manage response targets.', 403);
  assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
  const rule = one('SELECT * FROM team_response_rules WHERE team_id = ?', teamId)
    || { team_id: teamId, response_hours: null, reminder_hours: null, resolution_hours: null,
      resolution_reminder_hours: null, business_schedule: null, version: 0 };
  return { ...rule, business_schedule: rule.business_schedule ? JSON.parse(rule.business_schedule) : null };
}

function targetHours(kind, target, notice) {
  assert(target === null || Number.isInteger(target) && target >= 1 && target <= 720, `Choose a ${kind} target from 1 to 720 hours.`);
  assert(notice === null || target !== null && Number.isInteger(notice) && notice > 0 && notice < target,
    `The ${kind} reminder must be at least one hour before the deadline and shorter than the target.`);
}

export function saveTeamResponseRule(actor, teamId, input) {
  return transaction(() => {
    const current = teamResponseRule(actor, teamId);
    assert(current.version === input.version, 'This rule changed. Reopen it before saving.', 409);
    const { response_hours: target = null, reminder_hours: notice = null,
      resolution_hours: resolution = current.resolution_hours, resolution_reminder_hours: resolutionNotice = current.resolution_reminder_hours,
      business_schedule: calendar = current.business_schedule } = input;
    targetHours('response', target, notice);
    targetHours('resolution', resolution, resolutionNotice);
    const schedule = normalizeBusinessSchedule(calendar);
    run(`INSERT INTO team_response_rules(team_id, response_hours, reminder_hours, resolution_hours, resolution_reminder_hours, business_schedule)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(team_id) DO UPDATE SET response_hours = excluded.response_hours, reminder_hours = excluded.reminder_hours,
        resolution_hours = excluded.resolution_hours, resolution_reminder_hours = excluded.resolution_reminder_hours,
        business_schedule = excluded.business_schedule, version = version + 1`,
    teamId, target, notice, resolution, resolutionNotice, schedule && JSON.stringify(schedule));
    return teamResponseRule(actor, teamId);
  });
}

export function addRequestDeadlines(issueId, teamId, submittedAt) {
  const rule = one('SELECT * FROM team_response_rules WHERE team_id = ?', teamId);
  if (!rule) return;
  const start = Date.parse(submittedAt);
  const schedule = rule.business_schedule ? JSON.parse(rule.business_schedule) : null;
  const deadline = (hours, reminder) => [deadlineInHours(start, hours, schedule), reminder ? deadlineInHours(start, hours - reminder, schedule) : null];
  if (rule.response_hours) run('INSERT INTO request_response_targets(issue_id, due_at, remind_at) VALUES (?, ?, ?)',
    issueId, ...deadline(rule.response_hours, rule.reminder_hours));
  if (rule.resolution_hours) run('INSERT INTO request_resolution_targets(issue_id, due_at, remind_at, started_at) VALUES (?, ?, ?, ?)',
    issueId, ...deadline(rule.resolution_hours, rule.resolution_reminder_hours), start);
}

export function recordRequestResponse(issueId, timestamp) {
  run('UPDATE request_response_targets SET responded_at = ? WHERE issue_id = ? AND responded_at IS NULL', Date.parse(timestamp), issueId);
}

export function requestDeadline(issueId) {
  const target = one(`SELECT response.due_at, response.remind_at, response.responded_at, issue.archived_at,
    issue.duplicate_of_id, status.category
    FROM request_response_targets AS response JOIN issues AS issue ON issue.id = response.issue_id
    JOIN statuses AS status ON status.id = issue.status_id WHERE response.issue_id = ?`, issueId);
  if (!target) return null;
  const { due_at, remind_at, responded_at, archived_at, duplicate_of_id, category } = target;
  return { due_at, remind_at, responded_at, paused: Boolean(archived_at || category === 'canceled' && !duplicate_of_id) };
}

function findResolution(issueId, actor) {
  const seen = new Set();
  let id = issueId;
  let began = 0;
  while (id && !seen.has(id)) {
    seen.add(id);
    const issue = one(`SELECT issue.team_id, issue.duplicate_of_id, issue.archived_at, status.category,
      time.completed_at, time.duplicate_linked_at
      FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id
      LEFT JOIN issue_resolution_times AS time ON time.issue_id = issue.id WHERE issue.id = ? AND issue.deleted_at IS NULL`, id);
    if (!issue || actor && !canSeeTeam(actor, issue.team_id)) return null;
    if (!issue.duplicate_of_id) return { ...issue, id, completed_at: issue.completed_at === null ? null : Math.max(began, issue.completed_at) };
    began = Math.max(began, issue.duplicate_linked_at ?? 0);
    id = issue.duplicate_of_id;
  }
  return null;
}

const resolutionTargets = `SELECT resolution.*, issue.archived_at, link.target_issue_id, link.target_linked_at
    FROM request_resolution_targets AS resolution JOIN issues AS issue ON issue.id = resolution.issue_id
    JOIN intake_submissions AS sub ON sub.issue_id = issue.id
    LEFT JOIN customer_request_links AS link ON link.form_id = sub.form_id AND link.request_id = sub.request_id
    WHERE issue.deleted_at IS NULL`;

export function requestResolutionDeadline(issueId, actor = null, supplied = null) {
  const target = supplied || one(resolutionTargets + ' AND resolution.issue_id = ?', issueId);
  if (!target) return null;
  const result = findResolution(target.target_issue_id || issueId, actor);
  const resolved = result?.category === 'completed';
  return { due_at: target.due_at, remind_at: target.remind_at,
    responded_at: resolved ? Math.max(target.started_at, result.completed_at ?? 0, target.target_issue_id ? target.target_linked_at ?? 0 : 0) : null,
    paused: Boolean(target.archived_at || !result || !resolved && (result.archived_at || result.category === 'canceled')) };
}

export function issuesWithOpenResolutionTargets() {
  const ids = new Set();
  for (const target of all(resolutionTargets + ' AND issue.archived_at IS NULL')) {
    const tracking = findResolution(target.target_issue_id || target.issue_id, null);
    if (tracking && !tracking.archived_at && !['completed', 'canceled'].includes(tracking.category)) {
      ids.add(target.issue_id);
      ids.add(tracking.id);
    }
  }
  return ids;
}

export function applyRequestResponseAlerts(time = Date.now()) {
  return transaction(() => {
    const responses = all(`SELECT response.*, form.team_id AS source_team, issue.team_id AS issue_team
      FROM request_response_targets AS response JOIN issues AS issue ON issue.id = response.issue_id
      JOIN statuses AS status ON status.id = issue.status_id
      JOIN intake_submissions AS sub ON sub.issue_id = issue.id
      JOIN intake_forms AS form ON form.id = sub.form_id
      WHERE issue.deleted_at IS NULL AND issue.archived_at IS NULL AND (status.category <> 'canceled' OR issue.duplicate_of_id IS NOT NULL)
        AND response.responded_at IS NULL AND ((response.due_at <= ? AND response.breach_sent_at IS NULL)
        OR (response.due_at > ? AND response.remind_at <= ? AND response.reminder_sent_at IS NULL))
      ORDER BY response.due_at, response.issue_id`, time, time, time);
    const resolutions = all(`SELECT resolution.*, form.team_id AS source_team, issue.team_id AS issue_team, issue.archived_at,
      link.target_issue_id, link.target_linked_at
      FROM request_resolution_targets AS resolution JOIN issues AS issue ON issue.id = resolution.issue_id
      JOIN intake_submissions AS sub ON sub.issue_id = issue.id JOIN intake_forms AS form ON form.id = sub.form_id
      LEFT JOIN customer_request_links AS link ON link.form_id = sub.form_id AND link.request_id = sub.request_id
      WHERE issue.deleted_at IS NULL AND issue.archived_at IS NULL
        AND ((resolution.due_at <= ? AND resolution.breach_sent_at IS NULL)
          OR (resolution.due_at > ? AND resolution.remind_at <= ? AND resolution.reminder_sent_at IS NULL))
      ORDER BY resolution.due_at, resolution.issue_id`, time, time, time).filter(target => {
      const deadline = requestResolutionDeadline(target.issue_id, null, target);
      return deadline && !deadline.paused && deadline.responded_at === null;
    });
    const pending = [...responses.map(target => ({ ...target, type: 'response' })), ...resolutions.map(target => ({ ...target, type: 'resolution' }))];
    if (!pending.length) return [];
    const members = all('SELECT person_id AS id, role FROM active_workspace_members');
    const people = new Set();
    const reviewers = new Map();
    for (const target of pending) {
      const overdue = target.due_at <= time;
      const kind = `${target.type}_${overdue ? 'overdue' : 'due_soon'}`;
      const id = 'sla-' + randomUUID();
      if (!reviewers.has(target.source_team)) reviewers.set(target.source_team, members.filter(actor => teamReviewer(actor, target.source_team)));
      const recipients = reviewers.get(target.source_team).filter(actor => canSeeTeam(actor, target.issue_team)
        && (target.type === 'response' || findResolution(target.target_issue_id || target.issue_id, actor)));
      if (!recipients.length) continue;
      for (const actor of recipients) {
        if (deliverInboxNotice(actor.id, { id, issue_id: target.issue_id, kind }, time) === 'sent') people.add(actor.id);
      }
      const table = target.type === 'response' ? 'request_response_targets' : 'request_resolution_targets';
      const column = overdue ? 'breach_sent_at' : 'reminder_sent_at';
      run(`UPDATE ${table} SET ${column} = ? WHERE issue_id = ?`, time, target.issue_id);
    }
    return [...people];
  });
}

export function canDeliverRequestAlert(actor, notice, time) {
  const source = one(`SELECT form.team_id FROM intake_submissions AS sub JOIN intake_forms AS form ON form.id = sub.form_id
    WHERE sub.issue_id = ?`, notice.issue_id);
  if (!source || !teamReviewer(actor, source.team_id)) return false;
  const resolution = notice.kind.startsWith('resolution_');
  const target = resolution ? requestResolutionDeadline(notice.issue_id, actor) : requestDeadline(notice.issue_id);
  if (!target || target.paused || target.responded_at !== null) return false;
  return notice.kind.endsWith('_overdue') ? target.due_at <= time : target.remind_at !== null && target.remind_at <= time && time < target.due_at;
}

export function requestResponseAlerts(actor, id = null) {
  return all(`SELECT alert.id, alert.issue_id, alert.kind, alert.updated_at, alert.read_at, alert.snoozed_until, alert.digest_at, alert.dismissed_at,
    sub.form_id, sub.request_id, form.team_id AS source_team, issue.team_id AS issue_team, link.target_issue_id
    FROM request_response_alerts AS alert JOIN issues AS issue ON issue.id = alert.issue_id
    JOIN intake_submissions AS sub ON sub.issue_id = issue.id JOIN intake_forms AS form ON form.id = sub.form_id
    LEFT JOIN customer_request_links AS link ON link.form_id = sub.form_id AND link.request_id = sub.request_id
    WHERE alert.person_id = ? AND issue.deleted_at IS NULL AND (? IS NULL OR alert.id = ?)`, actor.id, id, id)
    .filter(alert => teamReviewer(actor, alert.source_team) && canSeeTeam(actor, alert.issue_team)
      && (!alert.kind.startsWith('resolution_') || findResolution(alert.target_issue_id || alert.issue_id, actor)))
    .map(({ source_team, issue_team, target_issue_id, ...alert }) => alert);
}
