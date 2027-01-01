import { all, one, run, transaction } from './db.mjs';
import { deliverInboxNotice } from './inbox-delivery.mjs';
import { assert } from './validation.mjs';
import { canReadSavedView } from './workspace.mjs';

export function followSavedView(actor, id, subscribed) {
  assert(typeof subscribed === 'boolean', 'Choose whether to follow this view.');
  return transaction(() => {
    const view = one('SELECT * FROM views WHERE id = ?', id);
    assert(view && canReadSavedView(actor, view), 'View not found.', 404);
    assert(!subscribed || view.owner_id !== actor.id, 'You already own this view.', 409);
    if (subscribed) run('INSERT OR IGNORE INTO saved_view_subscriptions VALUES (?, ?)', id, actor.id);
    else {
      run('DELETE FROM saved_view_subscriptions WHERE view_id = ? AND person_id = ?', id, actor.id);
      run('DELETE FROM pending_inbox_notices WHERE view_id = ? AND person_id = ?', id, actor.id);
    }
    return { subscribed };
  });
}

export function notifySavedViewChange(before, after, reason) {
  const followers = all(`SELECT member.person_id AS id, member.role FROM saved_view_subscriptions AS follow
    JOIN active_workspace_members AS member ON member.person_id = follow.person_id WHERE follow.view_id = ?`, after.id);
  for (const person of followers) {
    if (canReadSavedView(person, before) && canReadSavedView(person, after)) deliverInboxNotice(person.id, {
      id: `view-change-${after.id}-${after.version}`, view_id: after.id, kind: 'saved_view_change',
      view_change_reason: reason,
    });
  }
}

export function canDeliverSavedViewNotice(actor, id) {
  const view = one(`SELECT view.* FROM views AS view JOIN saved_view_subscriptions AS follow ON follow.view_id = view.id
    WHERE view.id = ? AND follow.person_id = ?`, id, actor.id);
  return Boolean(view && canReadSavedView(actor, view));
}

export function savedViewNotifications(actor, id = null) {
  return all(`SELECT notice.id, notice.view_id, notice.view_change_reason, notice.updated_at, notice.read_at, notice.snoozed_until, notice.digest_at, notice.dismissed_at,
      view.owner_id AS actor_id, view.owner_id, view.visibility, view.share_team_id, view.config
    FROM saved_view_notifications AS notice JOIN views AS view ON view.id = notice.view_id
    WHERE notice.person_id = ? AND (? IS NULL OR notice.id = ?) ORDER BY notice.updated_at DESC, notice.rowid DESC`, actor.id, id, id)
    .filter(notice => canReadSavedView(actor, notice))
    .map(({ owner_id, visibility, share_team_id, config, ...notice }) => ({ ...notice, kind: 'saved_view_change' }));
}
