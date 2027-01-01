import { run } from './db.mjs';
import { deliverInboxAt, notificationPreferences } from './notification-preferences.mjs';

export function storeInboxNotice(personId, notice, time, digestAt = null) {
  if (notice.view_id) return run(`INSERT OR IGNORE INTO saved_view_notifications(id, person_id, view_id, updated_at, digest_at, view_change_reason)
    VALUES (?, ?, ?, ?, ?, ?)`, notice.id, personId, notice.view_id, time, digestAt, notice.view_change_reason ?? null).changes > 0;
  const { id, kind, issue_id, document_id, actor_id, activity_id, comment_id, project_update_id, project_reminder_id, project_comment_id, initiative_update_key } = notice;
  if (initiative_update_key) {
    return run(`INSERT OR IGNORE INTO initiative_update_notifications(id, person_id, initiative_update_key, updated_at, digest_at)
      VALUES (?, ?, ?, ?, ?)`, id, personId, initiative_update_key, time, digestAt).changes > 0;
  }
  if (project_reminder_id) {
    return run('UPDATE project_update_reminders SET updated_at = ?, digest_at = ? WHERE id = ? AND person_id = ? AND updated_at IS NULL',
      time, digestAt, project_reminder_id, personId).changes > 0;
  }
  if (project_comment_id) {
    run(`INSERT INTO project_comment_notifications(id, person_id, project_comment_id, kind, updated_at, digest_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id, person_id) DO UPDATE SET kind = excluded.kind, digest_at = excluded.digest_at, dismissed_at = NULL,
        updated_at = MAX(excluded.updated_at, project_comment_notifications.updated_at + 1), read_at = NULL`, id, personId, project_comment_id, kind, time, digestAt);
    return true;
  }
  if (project_update_id) {
    return run(`INSERT OR IGNORE INTO project_update_notifications(id, person_id, project_update_id, updated_at, digest_at)
      VALUES (?, ?, ?, ?, ?)`, id, personId, project_update_id, time, digestAt).changes > 0;
  }
  if (id.startsWith('sla-')) {
    return run('INSERT OR IGNORE INTO request_response_alerts(id, issue_id, person_id, kind, updated_at, digest_at) VALUES (?, ?, ?, ?, ?, ?)',
      id, issue_id, personId, kind, time, digestAt).changes > 0;
  }
  if (document_id) {
    run(`INSERT INTO document_notifications(id, person_id, document_id, comment_id, actor_id, updated_at, digest_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id, person_id) DO UPDATE SET actor_id = excluded.actor_id, digest_at = excluded.digest_at, dismissed_at = NULL,
        updated_at = MAX(excluded.updated_at, document_notifications.updated_at + 1), read_at = NULL`,
    id, personId, document_id, comment_id ?? null, actor_id, time, digestAt);
  } else {
    run(`INSERT INTO inbox_notifications(issue_id, person_id, actor_id, kind, updated_at, activity_id, digest_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(issue_id, person_id) DO UPDATE SET actor_id = excluded.actor_id, kind = excluded.kind,
        updated_at = MAX(excluded.updated_at, inbox_notifications.updated_at + 1), read_at = NULL,
        activity_id = excluded.activity_id, digest_at = excluded.digest_at, dismissed_at = NULL`, issue_id, personId, actor_id, kind, time, activity_id ?? null, digestAt);
  }
  return true;
}

export function deliverInboxNotice(personId, notice, time = Date.now()) {
  const { id, kind, issue_id, document_id, actor_id, activity_id, comment_id, project_update_id, project_reminder_id, project_comment_id, initiative_update_key } = notice;
  const key = id.startsWith('sla-') ? issue_id + '/' + kind : id;
  const available = deliverInboxAt(notificationPreferences(personId), kind, time, time);
  if (available === null) return null;
  if (available > time) {
    run(`INSERT INTO pending_inbox_notices(person_id, notice_key, id, kind, issue_id, document_id, actor_id, activity_id, comment_id,
        available_at, queued_at, project_update_id, project_reminder_id, initiative_update_key, view_id, view_change_reason, project_comment_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(person_id, notice_key) DO UPDATE SET
        id = excluded.id, kind = excluded.kind, actor_id = excluded.actor_id, activity_id = excluded.activity_id,
        view_change_reason = excluded.view_change_reason,
        available_at = MIN(pending_inbox_notices.available_at, excluded.available_at),
        queued_at = COALESCE(pending_inbox_notices.queued_at, excluded.queued_at)`,
    personId, key, id, kind, issue_id ?? null, document_id ?? null, actor_id ?? null, activity_id ?? null, comment_id ?? null, available, time,
    project_update_id ?? null, project_reminder_id ?? null, initiative_update_key ?? null, notice.view_id ?? null, notice.view_change_reason ?? null, project_comment_id ?? null);
    return 'pending';
  }
  run('DELETE FROM pending_inbox_notices WHERE person_id = ? AND notice_key = ?', personId, key);
  return storeInboxNotice(personId, notice, time) ? 'sent' : null;
}
