import { randomUUID } from 'node:crypto';
import { all, one, run, transaction } from './db.mjs';
import { canEditProject } from './workspace.mjs';
import { assert } from './validation.mjs';
import { deliverInboxNotice } from './inbox-delivery.mjs';
import { normalizeProjectCadence, projectCadenceWindow } from './project-cadence.mjs';

const reminderActor = 'issue-rules';
function cadence(projectId) {
  const row = one('SELECT schedule_json, enabled_at, next_at, version FROM project_update_cadences WHERE project_id = ?', projectId);
  return { schedule: JSON.parse(row?.schedule_json ?? 'null'), enabled_at: row?.enabled_at ?? null,
    next_at: row?.next_at ?? null, version: row?.version ?? 0 };
}

function eligibleRecipients(projectId) {
  const project = one('SELECT lead_id FROM projects WHERE id = ?', projectId);
  const hasUpdates = one('SELECT 1 FROM project_updates WHERE project_id = ? LIMIT 1', projectId);
  return all(`SELECT person.id, person.name, member.role FROM active_workspace_members AS member JOIN people AS person ON person.id = member.person_id
    ORDER BY person.name COLLATE NOCASE, person.id`).filter(person => (hasUpdates || person.role === 'owner' || project.lead_id === person.id)
    && canEditProject(person, projectId));
}

function recipientFor(projectId, schedule, eligible = eligibleRecipients(projectId)) {
  if (schedule.recipient_id) return eligible.find(person => person.id === schedule.recipient_id);
  const project = one('SELECT lead_id FROM projects WHERE id = ?', projectId);
  return eligible.find(person => person.id === project.lead_id) || eligible.find(person => person.role === 'owner');
}

function requireEditor(actor, projectId) {
  assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
}

export function readProjectCadence(actor, projectId) {
  requireEditor(actor, projectId);
  const current = cadence(projectId);
  const eligible = eligibleRecipients(projectId);
  return { ...current, recipients: eligible.map(({ id, name }) => ({ id, name })),
    recipient: current.schedule ? recipientFor(projectId, current.schedule, eligible)?.name ?? null : null };
}

export function previewProjectCadence(actor, projectId, input, time = Date.now()) {
  requireEditor(actor, projectId);
  const schedule = normalizeProjectCadence(input.schedule);
  assert(schedule, 'Enable reminders to preview their schedule.');
  const recipient = recipientFor(projectId, schedule);
  assert(recipient, 'Choose a recipient who can post a project update.');
  const dates = [];
  let cursor = time;
  for (let index = 0; index < 3; index++) {
    cursor = projectCadenceWindow(schedule, cursor).next;
    dates.push(cursor);
  }
  return { dates, recipient: recipient.name, timezone: schedule.timezone };
}

export function saveProjectCadence(actor, projectId, input, time = Date.now()) {
  return transaction(() => {
    requireEditor(actor, projectId);
    const current = cadence(projectId);
    assert(current.version === input.version, 'This reminder schedule changed. Reopen it before saving.', 409);
    const schedule = normalizeProjectCadence(input.schedule);
    if (schedule) assert(recipientFor(projectId, schedule), 'Choose a recipient who can post a project update.');
    if (JSON.stringify(schedule) === JSON.stringify(current.schedule)) return current;
    const next = schedule ? projectCadenceWindow(schedule, time).next : null;
    run(`INSERT INTO project_update_cadences(project_id, schedule_json, enabled_at, next_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET schedule_json = excluded.schedule_json, enabled_at = excluded.enabled_at,
        next_at = excluded.next_at, version = version + 1`, projectId, schedule && JSON.stringify(schedule), schedule ? time : null, next);
    clearProjectReminder(projectId);
    return cadence(projectId);
  });
}

export function clearProjectReminder(projectId) {
  run('DELETE FROM project_update_reminders WHERE project_id = ?', projectId);
}

export function restartProjectCadence(projectId, time = Date.now()) {
  const current = cadence(projectId);
  if (current.schedule) run('UPDATE project_update_cadences SET enabled_at = ?, next_at = ? WHERE project_id = ?',
    time, projectCadenceWindow(current.schedule, time).next, projectId);
}

export function canReceiveProjectReminder(actor, notice) {
  if (actor.id !== notice.person_id || !canEditProject(actor, notice.project_id)) return false;
  const { schedule } = cadence(notice.project_id);
  return Boolean(schedule && recipientFor(notice.project_id, schedule)?.id === actor.id);
}

export function projectReminderNotifications(actor, id = null) {
  return all(`SELECT reminder.*, 'project_update_reminder' AS kind, id AS project_reminder_id, ? AS actor_id
    FROM project_update_reminders AS reminder WHERE person_id = ? AND updated_at IS NOT NULL AND (? IS NULL OR id = ?)`, reminderActor, actor.id, id, id)
    .filter(notice => canReceiveProjectReminder(actor, notice)).map(({ person_id, ...notice }) => notice);
}

export function applyProjectUpdateReminders(time = Date.now()) {
  const due = `FROM project_update_cadences AS cadence JOIN projects AS project ON project.id = cadence.project_id
    WHERE cadence.next_at <= ? AND project.archived_at IS NULL AND project.deleted_at IS NULL`;
  if (!one('SELECT 1 ' + due + ' LIMIT 1', time)) return [];
  return transaction(() => {
    const people = new Set();
    for (const row of all('SELECT cadence.* ' + due, time)) {
      const schedule = JSON.parse(row.schedule_json);
      const { previous, current, next } = projectCadenceWindow(schedule, time);
      const windowStart = previous === null ? row.enabled_at : Math.max(row.enabled_at, previous + 1);
      const update = one('SELECT 1 FROM project_updates WHERE project_id = ? AND created_at >= ? AND created_at <= ? LIMIT 1',
        row.project_id, new Date(windowStart).toISOString(), new Date(time).toISOString());
      const old = one('SELECT person_id, updated_at FROM project_update_reminders WHERE project_id = ?', row.project_id);
      if (old?.updated_at != null) people.add(old.person_id);
      clearProjectReminder(row.project_id);
      run('UPDATE project_update_cadences SET next_at = ? WHERE project_id = ?', next, row.project_id);
      const recipient = update ? null : recipientFor(row.project_id, schedule);
      if (!recipient) continue;
      const id = 'project-reminder-' + randomUUID();
      run('INSERT INTO project_update_reminders(id, project_id, person_id, due_at) VALUES (?, ?, ?, ?)', id, row.project_id, recipient.id, current);
      const result = deliverInboxNotice(recipient.id, { id, kind: 'project_update_reminder', project_reminder_id: id }, time);
      if (result === 'sent') people.add(recipient.id);
      if (!result) clearProjectReminder(row.project_id);
    }
    return [...people];
  });
}
