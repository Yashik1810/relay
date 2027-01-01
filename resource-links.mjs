import { randomUUID } from 'node:crypto';
import { now, one, run } from './db.mjs';
import { assert, externalUrl, string } from './validation.mjs';
import { nextIssueTimestamp } from './workspace.mjs';

const locations = {
  project: ['project_resources', 'project_id'],
  initiative: ['initiative_resources', 'initiative_id'],
  issue: ['issue_resources', 'issue_id'],
};

export const issueResourceLimit = 20;

function linkValues(input) {
  assert(input && typeof input === 'object' && !Array.isArray(input), 'Enter a link and optional title.');
  const url = externalUrl(input.url);
  const host = new URL(url).hostname;
  const name = string(input.name ?? '', 100, 'Name', false) || (host.length > 100 ? `${host.slice(0, 99)}…` : host);
  return { url, name };
}

export function issueResourceValues(input) {
  assert(Array.isArray(input) && input.length <= issueResourceLimit, `Add up to ${issueResourceLimit} links to an issue.`);
  const values = input.map(linkValues);
  assert(new Set(values.map(link => link.url)).size === values.length, 'Add each URL only once.');
  return values;
}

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
  const { url, name } = linkValues(input);
  if (kind === 'issue') {
    const duplicate = one('SELECT id FROM issue_resources WHERE issue_id = ? AND url = ?', parentId, url);
    assert(!duplicate || duplicate.id === id, 'This issue already has that link.', 409);
    if (!id) assert(one('SELECT count(*) AS total FROM issue_resources WHERE issue_id = ?', parentId).total < issueResourceLimit,
      `Add up to ${issueResourceLimit} links to an issue.`);
  }
  if (current) {
    run(`UPDATE ${table} SET name = ?, url = ?, updated_at = ? WHERE id = ?`, name, url, nextIssueTimestamp(current), id);
    return id;
  }
  const created = randomUUID();
  run(`INSERT INTO ${table} (id, ${parentColumn}, name, url, updated_at) VALUES (?, ?, ?, ?, ?)`, created, parentId, name, url, now());
  return created;
}
