import { run } from './db.mjs';
import { assert, string } from './validation.mjs';

const quoteContext = 40;

// A comment can point at text in a description or document. The words before it tell repeated phrases apart.
export function commentQuote(input, reply) {
  if (!input.quote) return { quote: null, before: null };
  assert(!reply, 'Only the first comment in a thread can point at selected text.');
  const before = input.quote_before ?? '';
  assert(typeof before === 'string' && before.length <= quoteContext, `Send at most ${quoteContext} characters of the text before the selection.`);
  return { quote: string(input.quote, 1_000, 'Selected text'), before };
}

export function resolveThread(table, actor, root, reply, resolved, timestamp) {
  assert(typeof resolved === 'boolean', 'Choose whether to resolve this thread.');
  const resolution = resolved ? reply?.id ?? null : null;
  if (Boolean(root.resolved_at) === resolved && root.resolution_id === resolution) return false;
  run(`UPDATE ${table} SET resolved_at = ?, resolved_by_id = ?, resolution_id = ? WHERE id = ?`,
    resolved ? timestamp : null, resolved ? actor.id : null, resolution, root.id);
  return true;
}

// A new reply means the discussion isn't settled, so it opens the thread again.
export function reopenThread(table, root) {
  if (root.resolved_at) run(`UPDATE ${table} SET resolved_at = NULL, resolved_by_id = NULL, resolution_id = NULL WHERE id = ?`, root.id);
}

export function clearResolution(table, id) {
  run(`UPDATE ${table} SET resolution_id = NULL WHERE resolution_id = ?`, id);
}
