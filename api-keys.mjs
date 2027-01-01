import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { assert, string } from './validation.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';

const keyLimit = 20;
const digest = key => createHash('sha256').update(key).digest('hex');

export function listApiKeys(actor, everyone = false) {
  assert(actor.role !== 'guest', 'API keys are available to workspace members.', 403);
  assert(!everyone || actor.role === 'owner', 'Only the workspace owner can review every API key.', 403);
  return all(`SELECT key.id, key.name, key.access, key.hint, key.created_at, key.last_used_at, person.name AS person
    FROM api_keys AS key JOIN people AS person ON person.id = key.person_id WHERE ? OR key.person_id = ? ORDER BY key.created_at DESC`,
  Number(everyone), actor.id);
}

export function createApiKey(actor, input) {
  assert(actor.role !== 'guest', 'API keys are available to workspace members.', 403);
  const name = string(input.name, 60, 'Name');
  assert(['read', 'write'].includes(input.access), 'Choose what the key can do.');
  return transaction(() => {
    assert(one('SELECT count(*) AS total FROM api_keys WHERE person_id = ?', actor.id).total < keyLimit, `Revoke a key first. Each person can have ${keyLimit}.`, 409);
    const id = randomUUID();
    const key = `relay_${randomBytes(32).toString('base64url')}`;
    run('INSERT INTO api_keys(id, person_id, name, access, key_hash, hint, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, actor.id, name, input.access, digest(key), key.slice(-4), now());
    recordWorkspaceAudit(actor, 'api_key_created', { id, name }, input.access === 'write' ? 'Can read and make changes' : 'Can read only');
    return { id, key };
  });
}

export function revokeApiKey(actor, id) {
  return transaction(() => {
    const key = one('SELECT * FROM api_keys WHERE id = ?', id);
    assert(key && (key.person_id === actor.id || actor.role === 'owner'), 'API key not found.', 404);
    run('DELETE FROM api_keys WHERE id = ?', id);
    recordWorkspaceAudit(actor, 'api_key_revoked', key, key.person_id === actor.id ? 'Revoked by its owner' : 'Revoked by the workspace owner');
    return { revoked: true };
  });
}

// The key keeps its owner's current role and team access, so losing access also limits the key.
export function apiKeyActor(req) {
  const key = req.headers.authorization?.match(/^Bearer (relay_[A-Za-z0-9_-]{43})$/i)?.[1];
  const actor = key && one(`SELECT member.person_id AS id, member.role, member.workspace_id, key.id AS key_id, key.access, key.last_used_at
    FROM api_keys AS key JOIN active_workspace_members AS member ON member.person_id = key.person_id
    WHERE key.key_hash = ? AND member.role <> 'guest'`, digest(key));
  assert(actor, 'Send a valid API key as “Authorization: Bearer relay_…”.', 401);
  const { key_id: id, access, last_used_at: used, ...person } = actor;
  if (!used || Date.now() - Date.parse(used) > 60_000) run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', now(), id);
  return { actor: person, access };
}
