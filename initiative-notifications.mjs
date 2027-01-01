import { all, one, run, transaction } from './db.mjs';
import { canSeeInitiative } from './initiatives.mjs';
import { deliverInboxNotice } from './inbox-delivery.mjs';
import { assert } from './validation.mjs';

export function changeInitiativeSubscription(actor, id, subscribed, personId = actor.id) {
  assert(typeof subscribed === 'boolean', 'Choose whether to follow initiative updates.');
  return transaction(() => {
    const initiative = one('SELECT team_id, deleted_at, creator_id, owner_id FROM initiatives WHERE id = ?', id);
    assert(canSeeInitiative(actor, initiative), 'Initiative not found.', 404);
    if (personId !== actor.id) {
      assert(canManageSubscribers(actor, initiative), 'Only an initiative owner or creator can manage subscribers.', 403);
      const person = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', personId);
      assert(person && canSeeInitiative(person, initiative), 'Choose a person with access to this initiative.');
    }
    if (subscribed) run('INSERT OR IGNORE INTO initiative_subscriptions VALUES (?, ?)', id, personId);
    else {
      run('DELETE FROM initiative_subscriptions WHERE initiative_id = ? AND person_id = ?', id, personId);
      run(`DELETE FROM pending_inbox_notices WHERE person_id = ? AND initiative_update_key IN
        (SELECT update_key FROM initiative_activity WHERE initiative_id = ? AND update_key IS NOT NULL)`, personId, id);
    }
    return { subscribed };
  });
}

function canManageSubscribers(actor, initiative) {
  return actor.role === 'owner' || [initiative.creator_id, initiative.owner_id].includes(actor.id);
}

export function initiativeSubscribers(actor, id) {
  const initiative = one('SELECT * FROM initiatives WHERE id = ?', id);
  assert(canSeeInitiative(actor, initiative), 'Initiative not found.', 404);
  const canManage = canManageSubscribers(actor, initiative);
  const people = all(`SELECT member.person_id AS id, member.role, person.name,
    CASE WHEN follow.person_id IS NULL THEN 0 ELSE 1 END AS subscribed
    FROM active_workspace_members AS member JOIN people AS person ON person.id = member.person_id
    LEFT JOIN initiative_subscriptions AS follow ON follow.person_id = member.person_id AND follow.initiative_id = ?
    ORDER BY person.name COLLATE NOCASE`, id)
    .filter(person => canSeeInitiative(person, initiative) && (canManage || person.subscribed))
    .map(({ role, ...person }) => person);
  return { people, can_manage: canManage };
}

export function notifyInitiativeUpdate(actor, initiative, key) {
  const followers = all(`SELECT follow.person_id AS id, member.role
    FROM initiative_subscriptions AS follow JOIN active_workspace_members AS member ON member.person_id = follow.person_id
    WHERE follow.initiative_id = ? AND follow.person_id <> ?`, initiative.id, actor.id);
  for (const person of followers) {
    if (canSeeInitiative(person, initiative)) deliverInboxNotice(person.id, {
      id: 'initiative-update-' + key, initiative_update_key: key, kind: 'initiative_update',
    });
  }
}

export function canDeliverInitiativeUpdate(actor, key) {
  const initiative = one(`SELECT initiative.team_id, initiative.deleted_at FROM initiative_activity AS activity
    JOIN initiatives AS initiative ON initiative.id = activity.initiative_id
    JOIN initiative_subscriptions AS follow ON follow.initiative_id = initiative.id AND follow.person_id = ?
    WHERE activity.update_key = ?`, actor.id, key);
  return canSeeInitiative(actor, initiative);
}

export function initiativeNotifications(actor, id = null) {
  return all(`SELECT notice.*, activity.initiative_id, activity.author_id AS actor_id, initiative.team_id, initiative.deleted_at, 'initiative_update' AS kind
    FROM initiative_update_notifications AS notice JOIN initiative_activity AS activity ON activity.update_key = notice.initiative_update_key
    JOIN initiatives AS initiative ON initiative.id = activity.initiative_id
    WHERE notice.person_id = ? AND (? IS NULL OR notice.id = ?)`, actor.id, id, id)
    .filter(notice => canSeeInitiative(actor, notice))
    .map(({ person_id, team_id, deleted_at, ...notice }) => notice);
}
