import { randomUUID } from 'node:crypto';
import { one, run, transaction } from './db.mjs';
import { assert, reactionEmoji, string } from './validation.mjs';
import { nextIssueTimestamp } from './workspace.mjs';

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

// The discussion under a page such as a document or a project. open(actor, id) checks access and returns the page,
// related lists the [table, column] pairs to clear when a comment is emptied, and notify runs after a comment is saved.
export function pageDiscussion({ table, reactions, page, related, open, notify, changed = () => {} }) {
  function thread(pageId, rootId) {
    const root = typeof rootId === 'string' && one(`SELECT * FROM ${table} WHERE id = ? AND ${page} = ?`, rootId, pageId);
    assert(root, 'Comment thread not found.', 404);
    assert(!root.reply_to_id, 'Reply in the parent thread.');
    return root;
  }

  // A deleted comment keeps its place while other people's replies depend on it.
  function remove(comment, timestamp) {
    clearResolution(table, comment.id);
    if (one(`SELECT 1 FROM ${table} WHERE reply_to_id = ?`, comment.id)) {
      run(`UPDATE ${table} SET body = '', quote = NULL, quote_before = NULL, deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ?`, timestamp, timestamp, comment.id);
      for (const [name, column] of related) run(`DELETE FROM ${name} WHERE ${column} = ?`, comment.id);
      return;
    }
    run(`DELETE FROM ${table} WHERE id = ?`, comment.id);
    run(`DELETE FROM ${table} WHERE id = ? AND deleted_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM ${table} AS reply WHERE reply.reply_to_id = ${table}.id)`, comment.reply_to_id);
  }

  return {
    change(actor, id, commentId, input, removing = false) {
      return transaction(() => {
        const item = open(actor, id);
        const current = commentId ? one(`SELECT * FROM ${table} WHERE id = ? AND ${page} = ?`, commentId, id) : null;
        if (commentId) {
          assert(current && !current.deleted_at, 'Comment not found.', 404);
          assert(current.author_id === actor.id, 'Only the author can change this comment.', 403);
          assert(current.version === input.version, 'This comment changed. Reopen it before saving again.', 409);
        }
        const timestamp = nextIssueTimestamp(item);
        if (removing) remove(current, timestamp);
        else {
          const body = string(input.body, 5000, 'Comment');
          let root = null;
          if (current) run(`UPDATE ${table} SET body = ?, updated_at = ?, version = version + 1 WHERE id = ?`, body, timestamp, commentId);
          else {
            root = input.reply_to_id ? thread(id, input.reply_to_id) : null;
            const { quote, before } = commentQuote(input, root);
            commentId = randomUUID();
            run(`INSERT INTO ${table}(id, ${page}, author_id, body, created_at, updated_at, reply_to_id, quote, quote_before)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, commentId, id, actor.id, body, timestamp, timestamp, root?.id ?? null, quote, before);
            if (root) reopenThread(table, root);
          }
          notify(actor, id, { commentId, body, previous: current?.body, root });
        }
        changed(id, timestamp);
        return { id: commentId };
      });
    },

    resolve(actor, id, commentId, input) {
      return transaction(() => {
        const item = open(actor, id);
        const comment = one(`SELECT * FROM ${table} WHERE id = ? AND ${page} = ?`, commentId, id);
        assert(comment, 'Comment not found.', 404);
        const root = thread(id, comment.reply_to_id ?? comment.id);
        const timestamp = nextIssueTimestamp(item);
        const updated = resolveThread(table, actor, root, comment.reply_to_id && comment, input.resolved, timestamp);
        if (updated) changed(id, timestamp);
        return { updated };
      });
    },

    react(actor, id, commentId, input) {
      const emoji = reactionEmoji(input);
      return transaction(() => {
        const item = open(actor, id);
        assert(one(`SELECT id FROM ${table} WHERE id = ? AND ${page} = ? AND deleted_at IS NULL`, commentId, id), 'Comment not found.', 404);
        const result = input.active ? run(`INSERT OR IGNORE INTO ${reactions} VALUES (?, ?, ?)`, commentId, actor.id, emoji)
          : run(`DELETE FROM ${reactions} WHERE comment_id = ? AND person_id = ? AND emoji = ?`, commentId, actor.id, emoji);
        if (result.changes) changed(id, nextIssueTimestamp(item));
        return { updated: Boolean(result.changes) };
      });
    },
  };
}
