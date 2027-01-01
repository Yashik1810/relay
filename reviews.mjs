import { all, now, one, run } from './db.mjs';
import { assert } from './validation.mjs';

export function reviewSetup(actor) {
  if (actor.role === 'guest') return null;
  return {
    hidden: Boolean(one('SELECT person_id FROM review_navigation WHERE person_id = ?', actor.id)),
    requested: Boolean(one('SELECT person_id FROM review_connection_requests WHERE person_id = ?', actor.id)),
    ...(actor.role === 'owner' ? {
      requests: all(`SELECT person.id, person.name, request.requested_at FROM review_connection_requests AS request
        JOIN active_workspace_members AS member ON member.person_id = request.person_id
        JOIN people AS person ON person.id = request.person_id
        WHERE member.role = 'member' ORDER BY request.requested_at, person.id`),
    } : {}),
  };
}

export function setReviewNavigation(actor, hidden) {
  assert(actor.role !== 'guest', 'Reviews are available to workspace members.', 403);
  assert(typeof hidden === 'boolean', 'Choose whether to hide Reviews.');
  if (hidden) run('INSERT OR IGNORE INTO review_navigation(person_id) VALUES (?)', actor.id);
  else run('DELETE FROM review_navigation WHERE person_id = ?', actor.id);
}

export function requestReviewConnection(actor) {
  assert(actor.role === 'member', 'Only workspace members can request a connection.', 403);
  run('INSERT OR IGNORE INTO review_connection_requests(person_id, requested_at) VALUES (?, ?)', actor.id, now());
}

export function clearReviewConnectionRequest(actor, requester) {
  assert(requester ? actor.role === 'owner' : actor.role === 'member', 'You cannot remove this request.', 403);
  run('DELETE FROM review_connection_requests WHERE person_id = ?', requester || actor.id);
}
