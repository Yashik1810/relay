import { randomUUID } from 'node:crypto';
import MarkdownIt from 'markdown-it';
import { all, one, run, transaction } from './db.mjs';
import { assert } from './validation.mjs';
import { canEditProject, canSeeProject, canSeeTeam } from './workspace.mjs';
import { canReadDocumentRevision } from './documents.mjs';
import { attachmentId, attachmentLimit, attachmentPath, markdownEngine } from './public/markdown-config.js';

const markdown = markdownEngine(MarkdownIt);
const pendingLimit = 100 * 1024 * 1024;
const pendingLifetime = 7 * 24 * 60 * 60 * 1000;

function previewType(contents) {
  if (contents.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (contents.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(contents.toString('ascii', 0, 6))) return 'image/gif';
  if (contents.toString('ascii', 0, 4) === 'RIFF' && contents.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export async function uploadAttachment(actor, req, projectId) {
  if (projectId) assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
  assert(req.headers['content-type'] === 'application/octet-stream', 'Upload a file as binary data.', 415);
  assert(!req.headers.origin || req.headers.origin === `http://${req.headers.host}`, 'Origin is not allowed.', 403);
  let name;
  try { name = decodeURIComponent(req.headers['x-relay-filename'] || '').normalize('NFC').trim(); }
  catch { assert(false, 'Choose a valid filename.'); }
  assert(name && name.length <= 200 && !/[\/\\\u0000-\u001f\u007f]/u.test(name), 'Choose a valid filename of up to 200 characters.');
  assert(!req.headers['content-length'] || Number(req.headers['content-length']) <= attachmentLimit, 'Files can be up to 10 MB.', 413);
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    assert(bytes <= attachmentLimit, 'Files can be up to 10 MB.', 413);
    chunks.push(chunk);
  }
  assert(bytes > 0, 'The file is empty.');
  const contents = Buffer.concat(chunks);
  const type = previewType(contents);
  const id = randomUUID();
  transaction(() => {
    const time = Date.now();
    if (projectId) {
      assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
      run('INSERT INTO attachments(id, uploader_id, name, preview_type, contents, created_at, staged) VALUES (?, ?, ?, ?, ?, ?, 0)',
        id, actor.id, name, type, contents, time);
      run('INSERT INTO project_files (project_id, attachment_id) VALUES (?, ?)', projectId, id);
      return;
    }
    run(`DELETE FROM attachments WHERE uploader_id = ? AND staged = 1 AND created_at < ?
      AND NOT EXISTS (SELECT 1 FROM draft_attachments WHERE attachment_id = attachments.id)`, actor.id, time - pendingLifetime);
    const staged = one('SELECT COALESCE(SUM(length(contents)), 0) AS bytes FROM attachments WHERE uploader_id = ? AND staged = 1', actor.id);
    assert(staged.bytes + bytes <= pendingLimit, 'Publish pending files or remove a saved draft before uploading more.', 413);
    run('INSERT INTO attachments(id, uploader_id, name, preview_type, contents, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      id, actor.id, name, type, contents, time);
  });
  return { id, name, size: bytes, image: Boolean(type), url: attachmentPath(id) };
}

function hasAccess(actor, file) {
  const project = one('SELECT project_id FROM project_files WHERE attachment_id = ?', file.id);
  if (project) return canSeeProject(actor, project.project_id);
  if (file.staged && file.uploader_id === actor.id) return true;
  if (all(`SELECT link.document_id, MAX(revision.created_at) AS created_at FROM document_revision_attachments AS link
    JOIN document_revisions AS revision ON revision.document_id = link.document_id AND revision.version = link.version
    WHERE link.attachment_id = ? GROUP BY link.document_id`, file.id)
    .some(source => canReadDocumentRevision(actor, source.document_id, source.created_at))) return true;
  return all(`SELECT issue.team_id, NULL AS reader FROM description_attachments AS link
    JOIN issues AS issue ON issue.id = link.issue_id WHERE link.attachment_id = ? AND issue.deleted_at IS NULL
    UNION ALL SELECT issue.team_id, CASE WHEN link.revision > 0 THEN entry.actor_id END AS reader
    FROM comment_attachments AS link JOIN activity AS entry ON entry.id = link.activity_id
    JOIN issues AS issue ON issue.id = entry.issue_id WHERE link.attachment_id = ? AND entry.deleted_at IS NULL AND issue.deleted_at IS NULL
    UNION ALL SELECT draft.team_id, draft.owner_id FROM draft_attachments AS link
    JOIN issue_drafts AS draft ON draft.owner_id = link.owner_id AND draft.id = link.draft_id
    WHERE link.attachment_id = ? AND draft.owner_id = ? AND draft.values_json IS NOT NULL`, file.id, file.id, file.id, actor.id)
    .some(source => (!source.reader || source.reader === actor.id) && canSeeTeam(actor, source.team_id));
}

function visibleFile(actor, id, forEditing = false) {
  const file = one('SELECT id, uploader_id, name, preview_type, staged, length(contents) AS size FROM attachments WHERE id = ?', id);
  assert(file && hasAccess(actor, file),
    forEditing ? 'An attachment is unavailable. Remove its link or upload it again.' : 'Attachment not found or no longer accessible.',
    forEditing ? 422 : 404);
  return file;
}

export function downloadAttachment(actor, id, req, res, download) {
  const file = visibleFile(actor, id);
  const inline = !download && file.preview_type;
  const filename = encodeURIComponent(file.name).replace(/['()*]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase());
  res.writeHead(200, {
    'Content-Type': inline ? file.preview_type : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${filename}`,
    'Content-Length': file.size,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'private, no-store',
  });
  return res.end(req.method === 'HEAD' ? undefined : one('SELECT contents FROM attachments WHERE id = ?', id).contents);
}

function attachmentIds(actor, text) {
  if (!text.includes('/api/attachments/')) return [];
  const ids = new Set();
  for (const { children } of markdown.parse(text, {})) {
    for (const token of children || []) {
      const id = attachmentId(token.type === 'image' ? token.attrGet('src') : token.type === 'link_open' ? token.attrGet('href') : null);
      if (id) ids.add(id);
    }
  }
  for (const id of ids) {
    assert(!one('SELECT 1 FROM project_files WHERE attachment_id = ?', id), 'An attachment is unavailable. Remove its link or upload it again.', 422);
    visibleFile(actor, id, true);
  }
  return ids;
}

export function deleteOrphans(rows, removeStaged = false) {
  for (const { attachment_id: id } of rows) {
    run(`DELETE FROM attachments WHERE id = ? AND (staged = 0 OR ?)
      AND NOT EXISTS (SELECT 1 FROM description_attachments WHERE attachment_id = ?)
      AND NOT EXISTS (SELECT 1 FROM comment_attachments WHERE attachment_id = ?)
      AND NOT EXISTS (SELECT 1 FROM draft_attachments WHERE attachment_id = ?)
      AND NOT EXISTS (SELECT 1 FROM document_revision_attachments WHERE attachment_id = ?)
      AND NOT EXISTS (SELECT 1 FROM project_files WHERE attachment_id = ?)`, id, Number(removeStaged), id, id, id, id, id);
  }
}

export function projectFileSnapshot(projects) {
  const visible = new Set(projects.map(project => project.id));
  return all(`SELECT link.project_id, file.id, file.name, file.preview_type, file.created_at, length(file.contents) AS size
    FROM project_files AS link JOIN attachments AS file ON file.id = link.attachment_id ORDER BY link.rowid`)
    .filter(file => visible.has(file.project_id));
}

export function removeProjectFile(actor, projectId, id) {
  transaction(() => {
    assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
    const removed = run('DELETE FROM project_files WHERE project_id = ? AND attachment_id = ?', projectId, id);
    assert(removed.changes, 'Project file not found.', 404);
    deleteOrphans([{ attachment_id: id }]);
  });
}

export function saveDocumentAttachments(actor, documentId, version, body) {
  for (const id of attachmentIds(actor, body)) {
    run('UPDATE attachments SET staged = 0 WHERE id = ?', id);
    run('INSERT INTO document_revision_attachments VALUES (?, ?, ?)', documentId, version, id);
  }
}

export function saveDescriptionAttachments(actor, issueId, body) {
  const ids = attachmentIds(actor, body);
  const prior = all('SELECT attachment_id FROM description_attachments WHERE issue_id = ?', issueId);
  run('DELETE FROM description_attachments WHERE issue_id = ?', issueId);
  for (const id of ids) {
    run('UPDATE attachments SET staged = 0 WHERE id = ?', id);
    run('INSERT INTO description_attachments VALUES (?, ?)', issueId, id);
  }
  deleteOrphans(prior);
}

export function saveCommentAttachments(actor, activityId, body, previousRevision) {
  const ids = attachmentIds(actor, body);
  if (previousRevision) run('UPDATE comment_attachments SET revision = ? WHERE activity_id = ? AND revision = 0', previousRevision, activityId);
  for (const id of ids) {
    run('UPDATE attachments SET staged = 0 WHERE id = ?', id);
    run('INSERT INTO comment_attachments VALUES (?, 0, ?)', activityId, id);
  }
}

export function removeCommentAttachments(activityId) {
  const prior = all('SELECT DISTINCT attachment_id FROM comment_attachments WHERE activity_id = ?', activityId);
  run('DELETE FROM comment_attachments WHERE activity_id = ?', activityId);
  deleteOrphans(prior);
}

export function saveDraftAttachments(actor, draftId, body) {
  const ids = attachmentIds(actor, body);
  const prior = all('SELECT attachment_id FROM draft_attachments WHERE owner_id = ? AND draft_id = ?', actor.id, draftId);
  run('DELETE FROM draft_attachments WHERE owner_id = ? AND draft_id = ?', actor.id, draftId);
  for (const id of ids) run('INSERT INTO draft_attachments VALUES (?, ?, ?)', actor.id, draftId, id);
  deleteOrphans(prior);
}

export function removeDraftAttachments(actor, draftId) {
  const prior = all('SELECT attachment_id FROM draft_attachments WHERE owner_id = ? AND draft_id = ?', actor.id, draftId);
  run('DELETE FROM draft_attachments WHERE owner_id = ? AND draft_id = ?', actor.id, draftId);
  deleteOrphans(prior, true);
}
