import { all, now, run } from './db.mjs';
import { auditEvents } from './public/audit-events.js';
import { assert } from './validation.mjs';

// Call from the same transaction as the change being recorded.
export function recordWorkspaceAudit(actor, action, target, detail) {
  run(`INSERT INTO workspace_audit(occurred_at, actor_id, actor_name, action, target_id, target_name, detail)
    VALUES (?, ?, (SELECT name FROM people WHERE id = ?), ?, ?, ?, ?)`, now(), actor.id, actor.id, action,
  String(target.id), target.name, detail);
}

export function workspaceAudit(actor, params) {
  assert(actor.role === 'owner', 'The audit log is available to the workspace owner.', 403);
  const action = params.get('action') || '';
  const query = (params.get('q') || '').trim();
  const cursor = params.get('before') || null;
  const before = cursor === null ? null : Number(cursor);
  assert(!action || Object.hasOwn(auditEvents, action), 'Choose an audit event.');
  assert(query.length <= 120, 'Search using at most 120 characters.');
  assert(before === null || /^\d+$/.test(cursor) && Number.isSafeInteger(before) && before > 0, 'Choose a valid audit page.');
  const limit = 25;
  const rows = all(`SELECT id, occurred_at, actor_name, action, target_name, detail FROM workspace_audit
    WHERE (? IS NULL OR id < ?) AND (? = '' OR action = ?) AND (? = '' OR instr(lower(actor_name || ' ' || target_name || ' ' || detail), lower(?)) > 0)
    ORDER BY id DESC LIMIT ?`, before, before, action, action, query, query, limit + 1);
  const events = rows.slice(0, limit);
  return { events, next: rows.length > limit ? events.at(-1).id : null };
}
