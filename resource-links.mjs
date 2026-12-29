import { randomUUID } from 'node:crypto';
import { now, one, run } from './db.mjs';
import { assert, externalUrl, string } from './validation.mjs';
import { nextIssueTimestamp } from './workspace.mjs';

const locations = {
  project: ['project_resources', 'project_id'],
  initiative: ['initiative_resources', 'initiative_id'],
};

// Call within the parent resource's authorized write transaction.
export function writeResourceLink(kind, parentId, input, id, remove) {
  const [table, parentColumn] = locations[kind];
  const current = id && one(`SELECT updated_at FROM ${table} WHERE id = ? AND ${parentColumn} = ?`, id, parentId);
  if (id) {
    assert(current, 'Resource not found.', 404);
    assert(input.if_updated_at === current.updated_at, 'This link changed. Reopen it before making changes.', 409);
  }
  if (remove) {
    run(`DELETE FROM ${table} WHERE id = ?`, id);
    return id;
  }
  const url = externalUrl(input.url);
  const host = new URL(url).hostname;
  const name = string(input.name ?? '', 100, 'Name', false) || (host.length > 100 ? `${host.slice(0, 99)}…` : host);
  if (current) {
    run(`UPDATE ${table} SET name = ?, url = ?, updated_at = ? WHERE id = ?`, name, url, nextIssueTimestamp(current), id);
    return id;
  }
  const created = randomUUID();
  run(`INSERT INTO ${table} (id, ${parentColumn}, name, url, updated_at) VALUES (?, ?, ?, ?, ?)`, created, parentId, name, url, now());
  return created;
}
