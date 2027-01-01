import MarkdownIt from 'markdown-it';
import { all, one, run, transaction } from './db.mjs';
import { assert, snoozeDeadline, snoozeUntil } from './validation.mjs';
import { canSeeProject, canSeeTeam } from './workspace.mjs';
import { canReadDocument } from './documents.mjs';
import { canDeliverRequestAlert, requestResponseAlerts } from './request-sla.mjs';
import { deliverInboxNotice, storeInboxNotice } from './inbox-delivery.mjs';
import { deliverInboxAt, notificationPreferences } from './notification-preferences.mjs';
import { canReceiveProjectReminder, projectReminderNotifications } from './project-update-reminders.mjs';
import { canDeliverInitiativeUpdate, initiativeNotifications } from './initiative-notifications.mjs';
import { canDeliverSavedViewNotice, savedViewNotifications } from './saved-view-notifications.mjs';
import { markdownEngine, mentionPersonId } from './public/markdown-config.js';

const markdown = markdownEngine(MarkdownIt);

export function subscribeAutomatically(issueId, personId) {
  if (personId) run('INSERT OR IGNORE INTO issue_subscriptions VALUES (?, ?, 1)', issueId, personId);
}

export function setSubscription(actor, issue, subscribed) {
  assert(typeof subscribed === 'boolean', 'Choose whether to subscribe.');
  run(`INSERT INTO issue_subscriptions VALUES (?, ?, ?)
    ON CONFLICT(issue_id, person_id) DO UPDATE SET subscribed = excluded.subscribed`, issue.id, actor.id, Number(subscribed));
}

export function issueSubscribers(actor, issue) {
  return all(`SELECT member.person_id AS id, member.role, person.name, COALESCE(subscription.subscribed, 0) AS subscribed
    FROM active_workspace_members AS member JOIN people AS person ON person.id = member.person_id
    LEFT JOIN issue_subscriptions AS subscription ON subscription.person_id = member.person_id AND subscription.issue_id = ?`, issue.id)
    .filter(person => canSeeTeam(person, issue.team_id) && (actor.role !== 'guest' || person.subscribed))
    .map(({ role, ...person }) => person);
}

export function manageIssueSubscription(actor, issue, personId, subscribed) {
  if (personId === actor.id) return setSubscription(actor, issue, subscribed);
  assert(actor.role !== 'guest', 'Workspace membership is required to manage subscribers.', 403);
  const recipient = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', personId);
  assert(recipient && canSeeTeam(recipient, issue.team_id), 'Choose a person with access to this issue.');
  setSubscription(recipient, issue, subscribed);
}

function notify(actor, issue, recipient, kind, activityId = null) {
  if (actor.id === recipient.id || !canSeeTeam(recipient, issue.team_id)) return false;
  return Boolean(deliverInboxNotice(recipient.id, { id: issue.id, issue_id: issue.id, actor_id: actor.id, kind, activity_id: activityId }));
}

export function notifyAssignment(actor, issue) {
  if (!issue.assignee_id) return;
  subscribeAutomatically(issue.id, issue.assignee_id);
  const member = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', issue.assignee_id);
  if (member) notify(actor, issue, member, 'assigned');
}

export function notifySubscribers(actor, issue, kind, exclude = new Set()) {
  const audience = all(`SELECT member.person_id AS id, member.role FROM issue_subscriptions AS subscription
    JOIN active_workspace_members AS member ON member.person_id = subscription.person_id
    WHERE subscription.issue_id = ? AND subscription.subscribed = 1`, issue.id);
  for (const member of audience) if (!exclude.has(member.id)) notify(actor, issue, member, kind);
}

export function notifyIssueCreator(actor, issue, kind) {
  const creator = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', issue.creator_id);
  if (creator) notify(actor, issue, creator, kind);
}

export function notifyThreadParticipants(actor, issue, root, activityId, notified) {
  const audience = all(`SELECT DISTINCT member.person_id AS id, member.role FROM activity AS comment
    JOIN active_workspace_members AS member ON member.person_id = comment.actor_id
    WHERE (comment.id = ? OR comment.reply_to_id = ?) AND comment.deleted_at IS NULL`, root.id, root.id);
  for (const member of audience) {
    if (!notified.has(member.id) && notify(actor, issue, member, 'reply', activityId)) notified.add(member.id);
  }
}

function mentionedPeople(text) {
  const people = new Set();
  if (!text.includes('#person/')) return people;
  for (const { children } of markdown.parse(text, {})) {
    for (const token of children || []) {
      if (token.type !== 'link_open') continue;
      const id = mentionPersonId(token.attrGet('href'));
      if (id) people.add(id);
    }
  }
  return people;
}

export function notifyMentions(actor, issue, text, previousText = '', activityId = null) {
  const delivered = new Set();
  const current = mentionedPeople(text);
  if (!current.size) return delivered;
  const previous = mentionedPeople(previousText);
  for (const id of current) {
    if (previous.has(id)) continue;
    const member = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', id);
    if (member && notify(actor, issue, member, 'mention', activityId)) delivered.add(id);
  }
  return delivered;
}

export function notifyDocumentMentions(actor, documentId, text, previousText, commentId = null) {
  const current = mentionedPeople(text);
  const previous = mentionedPeople(previousText);
  const id = commentId ? `doc-comment-${commentId}` : `doc-body-${documentId}`;
  for (const person of previous) {
    if (current.has(person)) continue;
    run('DELETE FROM document_notifications WHERE id = ? AND person_id = ?', id, person);
    run('DELETE FROM pending_inbox_notices WHERE notice_key = ? AND person_id = ?', id, person);
  }
  for (const person of current) {
    if (actor.id === person || previous.has(person)) continue;
    const recipient = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', person);
    if (!recipient || !canReadDocument(recipient, documentId)) continue;
    const kind = commentId ? 'document_comment_mention' : 'document_mention';
    deliverInboxNotice(recipient.id, { id, document_id: documentId, comment_id: commentId, actor_id: actor.id, kind });
  }
}

// People mentioned in the reply already get a mention, so they aren't told twice.
export function notifyDocumentThread(actor, documentId, root, commentId, text) {
  const mentioned = mentionedPeople(text);
  const audience = all(`SELECT DISTINCT member.person_id AS id, member.role FROM document_comments AS comment
    JOIN active_workspace_members AS member ON member.person_id = comment.author_id
    WHERE (comment.id = ? OR comment.reply_to_id = ?) AND comment.deleted_at IS NULL AND member.person_id <> ?`, root.id, root.id, actor.id);
  for (const member of audience) {
    if (mentioned.has(member.id) || !canReadDocument(member, documentId)) continue;
    deliverInboxNotice(member.id, { id: `doc-reply-${commentId}`, document_id: documentId, comment_id: commentId, actor_id: actor.id, kind: 'document_reply' });
  }
}

// One notice per person: a mention comes before a reply in their thread, which comes before a comment on a project they follow.
export function notifyProjectComment(actor, projectId, { commentId, body, previous, root }) {
  const id = `project-comment-${commentId}`;
  const mentioned = mentionedPeople(body);
  const before = mentionedPeople(previous || '');
  for (const person of before) {
    if (mentioned.has(person)) continue;
    run("DELETE FROM project_comment_notifications WHERE id = ? AND person_id = ? AND kind = 'project_comment_mention'", id, person);
    run("DELETE FROM pending_inbox_notices WHERE notice_key = ? AND person_id = ? AND kind = 'project_comment_mention'", id, person);
  }
  const considered = new Set([actor.id, ...before]);
  const send = (people, kind) => {
    for (const person of people) {
      if (considered.has(person)) continue;
      considered.add(person);
      const member = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', person);
      if (member && canSeeProject(member, projectId)) deliverInboxNotice(person, { id, project_comment_id: commentId, kind });
    }
  };
  send(mentioned, 'project_comment_mention');
  if (previous !== undefined) return;
  if (root) send(all('SELECT DISTINCT author_id FROM project_comments WHERE (id = ? OR reply_to_id = ?) AND deleted_at IS NULL', root.id, root.id)
    .map(comment => comment.author_id), 'project_comment_reply');
  send(all('SELECT person_id FROM project_subscriptions WHERE project_id = ?', projectId).map(follow => follow.person_id), 'project_comment');
}

export function projectCommentNotifications(actor, id = null) {
  return all(`SELECT notice.*, comment.project_id, comment.author_id AS actor_id,
    person.name AS actor_name, person.initials AS actor_initials, person.color AS actor_color FROM project_comment_notifications AS notice
    JOIN project_comments AS comment ON comment.id = notice.project_comment_id JOIN people AS person ON person.id = comment.author_id
    WHERE notice.person_id = ? AND (? IS NULL OR notice.id = ?) ORDER BY notice.updated_at DESC, notice.rowid DESC`, actor.id, id, id)
    .filter(notice => canSeeProject(actor, notice.project_id)).map(({ person_id, ...notice }) => notice);
}

function pendingNoticeAccessible(actor, notice, time) {
  if (notice.view_id) return canDeliverSavedViewNotice(actor, notice.view_id);
  if (notice.initiative_update_key) return canDeliverInitiativeUpdate(actor, notice.initiative_update_key);
  if (notice.project_reminder_id) {
    const reminder = one('SELECT person_id, project_id FROM project_update_reminders WHERE id = ?', notice.project_reminder_id);
    return Boolean(reminder && canReceiveProjectReminder(actor, reminder));
  }
  if (notice.project_update_id) {
    const update = one(`SELECT update_entry.project_id FROM project_updates AS update_entry JOIN project_subscriptions AS follow
      ON follow.project_id = update_entry.project_id AND follow.person_id = ? WHERE update_entry.id = ?`, actor.id, notice.project_update_id);
    return Boolean(update && canSeeProject(actor, update.project_id));
  }
  if (notice.project_comment_id) return canSeeProject(actor, one('SELECT project_id FROM project_comments WHERE id = ?', notice.project_comment_id)?.project_id ?? '');
  if (notice.document_id) return canReadDocument(actor, notice.document_id);
  const issue = one('SELECT team_id, assignee_id, description FROM issues WHERE id = ? AND deleted_at IS NULL', notice.issue_id);
  if (!issue || !canSeeTeam(actor, issue.team_id)) return false;
  if (notice.id.startsWith('sla-')) return canDeliverRequestAlert(actor, notice, time);
  if (notice.kind === 'assigned') return issue.assignee_id === actor.id;
  const comment = notice.activity_id && one('SELECT body FROM activity WHERE id = ? AND deleted_at IS NULL', notice.activity_id);
  if (notice.activity_id && !comment) return false;
  if (notice.kind === 'mention') return mentionedPeople(comment?.body ?? issue.description).has(actor.id);
  return true;
}

export function changeProjectSubscription(actor, projectId, subscribed) {
  assert(typeof subscribed === 'boolean', 'Choose whether to follow project updates.');
  return transaction(() => {
    assert(canSeeProject(actor, projectId), 'Project not found.', 404);
    if (subscribed) run('INSERT OR IGNORE INTO project_subscriptions VALUES (?, ?)', projectId, actor.id);
    else {
      run('DELETE FROM project_subscriptions WHERE project_id = ? AND person_id = ?', projectId, actor.id);
      run('DELETE FROM pending_inbox_notices WHERE person_id = ? AND project_update_id IN (SELECT id FROM project_updates WHERE project_id = ?)', actor.id, projectId);
      run("DELETE FROM pending_inbox_notices WHERE person_id = ? AND kind = 'project_comment' AND project_comment_id IN (SELECT id FROM project_comments WHERE project_id = ?)", actor.id, projectId);
    }
    return { subscribed };
  });
}

export function notifyProjectUpdate(actor, projectId, updateId) {
  const followers = all(`SELECT follow.person_id AS id, member.role FROM project_subscriptions AS follow
    JOIN active_workspace_members AS member ON member.person_id = follow.person_id WHERE follow.project_id = ? AND follow.person_id <> ?`, projectId, actor.id);
  for (const person of followers) {
    if (canSeeProject(person, projectId)) {
      deliverInboxNotice(person.id, { id: 'project-update-' + updateId, project_update_id: updateId, kind: 'project_update' });
    }
  }
}

export function projectNotifications(actor, id = null) {
  return all(`SELECT notice.*, entry.project_id, entry.author_id AS actor_id, 'project_update' AS kind
    FROM project_update_notifications AS notice JOIN project_updates AS entry ON entry.id = notice.project_update_id
    WHERE notice.person_id = ? AND (? IS NULL OR notice.id = ?) ORDER BY notice.updated_at DESC, notice.rowid DESC`, actor.id, id, id)
    .filter(notice => canSeeProject(actor, notice.project_id)).map(({ person_id, ...notice }) => notice);
}

export function releaseInboxNotices(time = Date.now()) {
  if (!one('SELECT 1 FROM pending_inbox_notices WHERE available_at <= ? LIMIT 1', time)) return [];
  return transaction(() => {
    const people = new Set();
    const notices = all(`SELECT pending.*, member.role FROM pending_inbox_notices AS pending
      JOIN active_workspace_members AS member ON member.person_id = pending.person_id
      WHERE pending.available_at <= ? ORDER BY pending.available_at, pending.notice_key`, time);
    for (const [id, queue] of Map.groupBy(notices, notice => notice.person_id)) {
      const preferences = notificationPreferences(id);
      for (const notice of queue) {
        const available = deliverInboxAt(preferences, notice.kind, time);
        if (available > time) {
          run('UPDATE pending_inbox_notices SET available_at = ? WHERE person_id = ? AND notice_key = ?', available, id, notice.notice_key);
          continue;
        }
        if (available !== null && pendingNoticeAccessible({ id, role: notice.role }, notice, time)
          && storeInboxNotice(id, notice, time, preferences.digest ? time : null)) people.add(id);
        run('DELETE FROM pending_inbox_notices WHERE person_id = ? AND notice_key = ?', id, notice.notice_key);
      }
    }
    return [...people];
  });
}

export function documentNotifications(actor) {
  return all(`SELECT notice.id, notice.document_id, notice.comment_id, notice.actor_id, notice.updated_at, notice.read_at, notice.snoozed_until, notice.digest_at, notice.dismissed_at,
    person.name AS actor_name, person.initials AS actor_initials, person.color AS actor_color,
    CASE WHEN notice.comment_id IS NULL THEN 'document_mention' WHEN notice.id LIKE 'doc-reply-%' THEN 'document_reply' ELSE 'document_comment_mention' END AS kind
    FROM document_notifications AS notice JOIN people AS person ON person.id = notice.actor_id
    WHERE notice.person_id = ? ORDER BY notice.updated_at DESC, notice.id`, actor.id)
    .filter(notice => canReadDocument(actor, notice.document_id));
}

export function updateNotification(actor, id, input) {
  return updateNotifications(actor, { ...input, ids: [id] });
}

export function updateNotifications(actor, input) {
  const { ids } = input;
  assert(Array.isArray(ids) && ids.length > 0 && ids.length <= 500 && ids.every(id => typeof id === 'string'), 'Select up to 500 notifications.');
  const read = Object.hasOwn(input, 'read');
  const duration = Object.hasOwn(input, 'snooze_hours');
  const deadline = Object.hasOwn(input, 'snooze_until');
  const dismiss = Object.hasOwn(input, 'dismissed');
  assert(read || duration || deadline || dismiss, 'Choose a notification action.');
  assert(!read || typeof input.read === 'boolean', 'Choose whether to mark these notifications as read.');
  assert(!dismiss || typeof input.dismissed === 'boolean', 'Choose whether to dismiss or restore these notifications.');
  assert(!duration || !deadline, 'Choose a duration or a snooze date.');
  const time = Date.now();
  const readAt = input.read ? time : null;
  let snoozedUntil = null;
  if (deadline) snoozedUntil = snoozeDeadline(input.snooze_until);
  else if (duration && input.snooze_hours !== null) snoozedUntil = snoozeUntil(input.snooze_hours);
  const persist = (table, column, notice, id) => {
    const dismissedAt = !dismiss ? notice.dismissed_at : input.dismissed ? notice.dismissed_at ?? time : null;
    run(`UPDATE ${table} SET read_at = ?, snoozed_until = ?, dismissed_at = ? WHERE ${column} = ? AND person_id = ?`,
      read ? readAt : notice.read_at, duration || deadline ? snoozedUntil : notice.snoozed_until, dismissedAt, id, actor.id);
  };
  return transaction(() => {
    for (const id of new Set(ids)) {
      if (id.startsWith('view-change-')) {
        const [notice] = savedViewNotifications(actor, id);
        assert(notice, 'Notification not found.', 404);
        persist('saved_view_notifications', 'id', notice, id);
        continue;
      }
      if (id.startsWith('initiative-update-')) {
        const [notice] = initiativeNotifications(actor, id);
        assert(notice, 'Notification not found.', 404);
        persist('initiative_update_notifications', 'id', notice, id);
        continue;
      }
      if (id.startsWith('project-reminder-')) {
        const [notice] = projectReminderNotifications(actor, id);
        assert(notice, 'Notification not found.', 404);
        persist('project_update_reminders', 'id', notice, id);
        continue;
      }
      if (id.startsWith('project-comment-')) {
        const [notice] = projectCommentNotifications(actor, id);
        assert(notice, 'Notification not found.', 404);
        persist('project_comment_notifications', 'id', notice, id);
        continue;
      }
      if (id.startsWith('project-update-')) {
        const [notice] = projectNotifications(actor, id);
        assert(notice, 'Notification not found.', 404);
        persist('project_update_notifications', 'id', notice, id);
        continue;
      }
      if (id.startsWith('sla-')) {
        const [alert] = requestResponseAlerts(actor, id);
        assert(alert, 'Notification not found.', 404);
        persist('request_response_alerts', 'id', alert, id);
        continue;
      }
      if (id.startsWith('doc-')) {
        const notice = one('SELECT * FROM document_notifications WHERE id = ? AND person_id = ?', id, actor.id);
        assert(notice && canReadDocument(actor, notice.document_id), 'Notification not found.', 404);
        persist('document_notifications', 'id', notice, id);
        continue;
      }
      const notice = one(`SELECT notification.*, issues.team_id FROM inbox_notifications AS notification
        JOIN issues ON issues.id = notification.issue_id WHERE notification.issue_id = ? AND notification.person_id = ? AND issues.deleted_at IS NULL`, id, actor.id);
      assert(notice && canSeeTeam(actor, notice.team_id), 'Notification not found.', 404);
      persist('inbox_notifications', 'issue_id', notice, id);
    }
  });
}

export function markInboxRead(actor) {
  return transaction(() => {
    const timestamp = Date.now();
    const unread = all(`SELECT notification.issue_id, issues.team_id FROM inbox_notifications AS notification
      JOIN issues ON issues.id = notification.issue_id WHERE notification.person_id = ? AND notification.read_at IS NULL
      AND notification.dismissed_at IS NULL AND issues.deleted_at IS NULL
      AND (notification.snoozed_until IS NULL OR notification.snoozed_until <= ?)`, actor.id, timestamp);
    for (const notice of unread) {
      if (canSeeTeam(actor, notice.team_id)) {
        run('UPDATE inbox_notifications SET read_at = ? WHERE issue_id = ? AND person_id = ?', timestamp, notice.issue_id, actor.id);
      }
    }
    for (const notice of documentNotifications(actor)) {
      if (!notice.dismissed_at && notice.read_at === null && (!notice.snoozed_until || notice.snoozed_until <= timestamp)) {
        run('UPDATE document_notifications SET read_at = ? WHERE id = ? AND person_id = ?', timestamp, notice.id, actor.id);
      }
    }
    for (const [table, notices] of [
      ['saved_view_notifications', savedViewNotifications(actor)],
      ['initiative_update_notifications', initiativeNotifications(actor)],
      ['project_update_notifications', projectNotifications(actor)],
      ['project_comment_notifications', projectCommentNotifications(actor)],
      ['project_update_reminders', projectReminderNotifications(actor)],
    ]) {
      for (const notice of notices) {
        if (!notice.dismissed_at && notice.read_at === null && (!notice.snoozed_until || notice.snoozed_until <= timestamp)) {
          run(`UPDATE ${table} SET read_at = ? WHERE id = ? AND person_id = ?`, timestamp, notice.id, actor.id);
        }
      }
    }
    for (const notice of requestResponseAlerts(actor)) {
      if (!notice.dismissed_at && notice.read_at === null && (!notice.snoozed_until || notice.snoozed_until <= timestamp)) {
        run('UPDATE request_response_alerts SET read_at = ? WHERE id = ? AND person_id = ?', timestamp, notice.id, actor.id);
      }
    }
  });
}
