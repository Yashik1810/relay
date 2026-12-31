import { randomUUID } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import { all, one, run, transaction } from './db.mjs';
import { assert } from './validation.mjs';
import { activeProjectInTeam, canSeeTeam, canAssign } from './workspace.mjs';
import { estimateSettings, supportsEstimate } from './estimates.mjs';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const frequencyUnits = { day: 'days', week: 'weeks', month: 'months', year: 'years' };

export function recurrenceRule(input) {
  assert(input && typeof input === 'object', 'Choose a recurrence schedule.');
  const { frequency, interval, start_date, local_time, time_zone, end_date = null, max_runs = null } = input;
  assert(typeof frequency === 'string' && Object.hasOwn(frequencyUnits, frequency) && Number.isInteger(interval) && interval >= 1 && interval <= 99,
    'Repeat every 1 to 99 days, weeks, months, or years.');
  assert(typeof start_date === 'string' && datePattern.test(start_date) && typeof local_time === 'string' && timePattern.test(local_time),
    'Choose a first date and time.');
  assert(typeof time_zone === 'string' && time_zone.length <= 80 && /^[A-Za-z][A-Za-z0-9_+/-]*$/.test(time_zone),
    'Choose an IANA time zone, such as America/New_York.');
  assert(end_date === null || typeof end_date === 'string' && datePattern.test(end_date) && end_date >= start_date, 'Choose an end date on or after the first date.');
  assert(max_runs === null || Number.isInteger(max_runs) && max_runs >= 1 && max_runs <= 1000, 'Choose 1 to 1,000 issues.');
  assert(end_date === null || max_runs === null, 'Choose an end date or an issue limit.');
  const rule = { frequency, interval, start_date, local_time, time_zone, end_date, max_runs };
  try {
    occurrenceAt(rule, 0);
    if (end_date) Temporal.PlainDate.from(end_date);
  } catch {
    assert(false, 'Choose valid dates and an available time zone.');
  }
  return rule;
}

function occurrenceAt(rule, index) {
  const day = Temporal.PlainDate.from(rule.start_date).add({ [frequencyUnits[rule.frequency]]: index * rule.interval });
  if (rule.end_date && day.toString() > rule.end_date) return null;
  return day.toPlainDateTime(rule.local_time).toZonedDateTime(rule.time_zone, { disambiguation: 'compatible' }).epochMilliseconds;
}

function firstOccurrence(rule, time) {
  const anchor = Temporal.PlainDate.from(rule.start_date);
  const local = Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(rule.time_zone).toPlainDate();
  const months = (local.year - anchor.year) * 12 + local.month - anchor.month;
  const distance = rule.frequency === 'year' ? local.year - anchor.year : rule.frequency === 'month' ? months
    : anchor.until(local).days / (rule.frequency === 'week' ? 7 : 1);
  let index = Math.max(0, Math.floor(distance / rule.interval));
  let at = occurrenceAt(rule, index);
  if (at !== null && at < time) at = occurrenceAt(rule, ++index);
  return { index, at };
}

export function previewRecurrence(input, time = Date.now(), generated = 0) {
  const rule = recurrenceRule(input);
  const first = firstOccurrence(rule, time);
  const dates = [];
  for (let offset = 0; offset < 5 && (rule.max_runs === null || generated + offset < rule.max_runs); offset += 1) {
    const at = occurrenceAt(rule, first.index + offset);
    if (at === null) break;
    dates.push(at);
  }
  return dates;
}

function scheduleView(row) {
  const { rule_json, ...fields } = row;
  return { ...fields, rule: JSON.parse(rule_json) };
}

export function currentRecurrence(sourceId) {
  return one('SELECT * FROM issue_recurrences WHERE source_id = ?', sourceId);
}

export function saveRecurrence(actor, source, { rule: input, version, paused }, time = Date.now()) {
  const existing = currentRecurrence(source.id);
  assert(actor.role !== 'guest', 'Only workspace members can manage recurring issues.', 403);
  assert(existing ? existing.version === version : version == null, 'This schedule changed. Reopen it before editing.', 409);
  assert(existing || input, 'Choose a recurrence schedule.');
  const rule = input ? recurrenceRule(input) : JSON.parse(existing.rule_json);
  const pause = paused ?? Boolean(existing?.paused);
  assert(typeof pause === 'boolean', 'Choose whether to pause the schedule.');
  assert(!source.archived_at || pause, 'Restore the issue from the archive before starting its recurrence.', 409);
  const generated = existing?.generated_count ?? 0;
  const keep = existing && pause && !input;
  const next = keep ? { index: existing.next_index, at: existing.next_run } : firstOccurrence(rule, time);
  const nextRun = rule.max_runs !== null && generated >= rule.max_runs ? null : next.at;
  if (existing) run(`UPDATE issue_recurrences SET owner_id = ?, rule_json = ?, next_index = ?, next_run = ?, paused = ?,
    pause_reason = NULL, version = version + 1 WHERE id = ?`, actor.id, JSON.stringify(rule), next.index, nextRun, Number(pause), existing.id);
  else run(`INSERT INTO issue_recurrences(id, source_id, owner_id, rule_json, next_index, next_run, paused)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, randomUUID(), source.id, actor.id, JSON.stringify(rule), next.index, nextRun, Number(pause));
  return scheduleView(currentRecurrence(source.id));
}

export function removeRecurrence(actor, source, version) {
  assert(actor.role !== 'guest', 'Only workspace members can manage recurring issues.', 403);
  const existing = currentRecurrence(source.id);
  assert(existing && existing.version === version, 'This schedule changed. Reopen it before removing.', 409);
  run('DELETE FROM issue_recurrences WHERE id = ?', existing.id);
}

export function pauseSourceRecurrence(sourceId, reason) {
  run(`UPDATE issue_recurrences SET paused = 1, pause_reason = ?, version = version + 1
    WHERE source_id = ? AND paused = 0 AND next_run IS NOT NULL`, reason, sourceId);
}

export function recurrenceSnapshot(actor, visibleIssues) {
  if (actor.role === 'guest') return { issueRecurrences: [], issueOccurrences: [] };
  const ids = new Set(visibleIssues.map(issue => issue.id));
  return {
    issueRecurrences: all('SELECT * FROM issue_recurrences').filter(row => ids.has(row.source_id)).map(scheduleView),
    issueOccurrences: all('SELECT issue_id, source_id, scheduled_at FROM issue_occurrences WHERE issue_id IS NOT NULL')
      .filter(row => ids.has(row.issue_id) && ids.has(row.source_id)),
  };
}

function recurringIssueInput(actor, source) {
  const team = one('SELECT * FROM teams WHERE id = ?', source.team_id);
  const labels = all(`SELECT item.label_id FROM issue_labels AS item JOIN labels AS label ON label.id = item.label_id
    WHERE item.issue_id = ? AND label.archived_at IS NULL`, source.id);
  const project = source.project_id && activeProjectInTeam(source.project_id, source.team_id) ? source.project_id : null;
  return {
    team_id: source.team_id, title: source.title, description: source.description, priority: source.priority,
    project_id: project, milestone_id: project ? source.milestone_id : null,
    estimate: supportsEstimate(estimateSettings(team.id), source.estimate) ? source.estimate : null,
    assignee_id: source.assignee_id && canAssign(actor, team, source.assignee_id) ? source.assignee_id : null,
    label_ids: labels.map(label => label.label_id),
    resources: all('SELECT name, url FROM issue_resources WHERE issue_id = ? ORDER BY rowid', source.id),
  };
}

export function generateIssueOccurrences(create, time = Date.now(), limit = 25) {
  const teams = new Set();
  for (let index = 0; index < limit; index += 1) {
    let due;
    try {
      const team = transaction(() => {
        due = one('SELECT recurrence.* FROM issue_recurrences AS recurrence JOIN issues AS issue ON issue.id = recurrence.source_id JOIN teams AS team ON team.id = issue.team_id WHERE team.retired_at IS NULL AND team.deleted_at IS NULL AND recurrence.paused = 0 AND recurrence.next_run <= ? ORDER BY recurrence.next_run, recurrence.id LIMIT 1', time);
        if (!due) return null;
        const source = one('SELECT * FROM issues WHERE id = ?', due.source_id);
        const actor = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', due.owner_id);
        assert(source && !source.archived_at && source.deleted_at == null && actor && actor.role !== 'guest' && canSeeTeam(actor, source.team_id),
          'The schedule owner or source issue is unavailable.', 409);
        const prior = one('SELECT issue_id FROM issue_occurrences WHERE schedule_id = ? AND scheduled_at = ?', due.id, due.next_run);
        if (!prior) {
          const issue = create(actor, recurringIssueInput(actor, source));
          run('INSERT INTO issue_occurrences VALUES (?, ?, ?, ?)', due.id, due.next_run, issue.id, source.id);
        }
        const rule = JSON.parse(due.rule_json);
        const generated = due.generated_count + Number(!prior);
        const next = rule.max_runs !== null && generated >= rule.max_runs ? null : occurrenceAt(rule, due.next_index + 1);
        run('UPDATE issue_recurrences SET next_index = next_index + 1, next_run = ?, generated_count = ?, version = version + 1 WHERE id = ?',
          next, generated, due.id);
        return source.team_id;
      });
      if (!team) break;
      teams.add(team);
    } catch (error) {
      if (!due || !error.status) throw error;
      const source = one('SELECT team_id FROM issues WHERE id = ?', due.source_id);
      run(`UPDATE issue_recurrences SET paused = 1, pause_reason = ?, version = version + 1
        WHERE id = ? AND version = ?`, error.message, due.id, due.version);
      if (source) teams.add(source.team_id);
    }
  }
  return [...teams];
}
