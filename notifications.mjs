import { all, one, run, transaction } from './db.mjs';
import { assert, snoozeUntil } from './validation.mjs';
import { canSeeTeam } from './workspace.mjs';

export function subscribeAutomatically(issueId, personId) {
  if (personId) run('INSERT OR IGNORE INTO issue_subscriptions VALUES (?, ?, 1)', issueId, personId);
}

export function setSubscription(actor, issue, subscribed) {
  assert(typeof subscribed === 'boolean', 'Choose whether to subscribe.');
  run(`INSERT INTO issue_subscriptions VALUES (?, ?, ?)
    ON CONFLICT(issue_id, person_id) DO UPDATE SET subscribed = excluded.subscribed`, issue.id, actor.id, Number(subscribed));
}

function notify(actor, issue, recipient, kind) {
  if (actor.id === recipient.id || !canSeeTeam(recipient, issue.team_id)) return;
  run(`INSERT INTO inbox_notifications(issue_id, person_id, actor_id, kind, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(issue_id, person_id) DO UPDATE SET actor_id = excluded.actor_id, kind = excluded.kind,
      updated_at = MAX(excluded.updated_at, inbox_notifications.updated_at + 1), read_at = NULL`,
    issue.id, recipient.id, actor.id, kind, Date.now());
}

export function notifyAssignment(actor, issue) {
  if (!issue.assignee_id) return;
  subscribeAutomatically(issue.id, issue.assignee_id);
  const member = one('SELECT person_id AS id, role FROM workspace_members WHERE person_id = ?', issue.assignee_id);
  if (member) notify(actor, issue, member, 'assigned');
}

export function notifySubscribers(actor, issue, kind) {
  const audience = all(`SELECT member.person_id AS id, member.role FROM issue_subscriptions AS subscription
    JOIN workspace_members AS member ON member.person_id = subscription.person_id
    WHERE subscription.issue_id = ? AND subscription.subscribed = 1`, issue.id);
  for (const member of audience) notify(actor, issue, member, kind);
}

export function updateNotification(actor, issueId, input) {
  return transaction(() => {
    const notice = one(`SELECT notification.*, issues.team_id FROM inbox_notifications AS notification
      JOIN issues ON issues.id = notification.issue_id WHERE notification.issue_id = ? AND notification.person_id = ?`, issueId, actor.id);
    assert(notice && canSeeTeam(actor, notice.team_id), 'Notification not found.', 404);
    const read = Object.hasOwn(input, 'read');
    const snooze = Object.hasOwn(input, 'snooze_hours');
    assert(read || snooze, 'Choose a notification action.');
    assert(!read || typeof input.read === 'boolean', 'Choose whether to mark this notification as read.');
    const readAt = read ? input.read ? Date.now() : null : notice.read_at;
    const snoozedUntil = snooze ? input.snooze_hours === null ? null : snoozeUntil(input.snooze_hours) : notice.snoozed_until;
    run('UPDATE inbox_notifications SET read_at = ?, snoozed_until = ? WHERE issue_id = ? AND person_id = ?',
      readAt, snoozedUntil, issueId, actor.id);
  });
}

export function markInboxRead(actor) {
  return transaction(() => {
    const timestamp = Date.now();
    const unread = all(`SELECT notification.issue_id, issues.team_id FROM inbox_notifications AS notification
      JOIN issues ON issues.id = notification.issue_id WHERE notification.person_id = ? AND notification.read_at IS NULL
      AND (notification.snoozed_until IS NULL OR notification.snoozed_until <= ?)`, actor.id, timestamp);
    for (const notice of unread) {
      if (canSeeTeam(actor, notice.team_id)) {
        run('UPDATE inbox_notifications SET read_at = ? WHERE issue_id = ? AND person_id = ?', timestamp, notice.issue_id, actor.id);
      }
    }
  });
}
