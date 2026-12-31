import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { assert, reactionEmoji, string } from './validation.mjs';
import { clearResolution, commentQuote, reopenThread, resolveThread } from './comment-threads.mjs';
import { activeTeam, canEditProject, canSeeProject, canSeeTeam, nextIssueTimestamp, projectTeamIds, visibleTeams } from './workspace.mjs';
import { canSeeInitiative } from './initiatives.mjs';
import { issueRetention } from './issue-retention.mjs';
import { deleteOrphans, saveDocumentAttachments } from './attachments.mjs';
import { notifyDocumentMentions, notifyDocumentThread } from './notifications.mjs';
import { matchesTerms, matchesWorkspaceSearch, searchTerms, workspaceSearchQuery } from './public/search-query.js';

export const documentIcons = ['document', 'notebook', 'bookmark', 'checklist', 'idea'];
const scopeKinds = ['workspace', 'team', 'project', 'initiative'];
const documentRow = id => one('SELECT * FROM documents WHERE id = ?', id);

function visibleScope(actor, kind, id) {
  if (kind === 'workspace') return true;
  if (kind === 'team') return canSeeTeam(actor, id);
  if (kind === 'project') return canSeeProject(actor, id);
  return canSeeInitiative(actor, one('SELECT team_id, deleted_at FROM initiatives WHERE id = ?', id));
}

function writableScope(actor, kind, id) {
  if (kind === 'team') return activeTeam(id);
  if (kind === 'project') return canEditProject(actor, id);
  if (kind === 'initiative') return one('SELECT archived_at FROM initiatives WHERE id = ?', id)?.archived_at === null;
  return true;
}

function activeScope(root) {
  if (root.scope_kind === 'team') return activeTeam(root.scope_id);
  if (root.scope_kind === 'project') return one('SELECT archived_at FROM projects WHERE id = ?', root.scope_id)?.archived_at === null
    && projectTeamIds(root.scope_id).some(activeTeam);
  if (root.scope_kind === 'initiative') return one('SELECT archived_at FROM initiatives WHERE id = ?', root.scope_id)?.archived_at === null;
  return true;
}

function chooseScope(actor, input) {
  const kind = input.scope_kind;
  const id = input.scope_id || null;
  const audience = input.audience ?? 'private';
  assert(scopeKinds.includes(kind) && ['scope', 'private'].includes(audience)
    && (kind === 'workspace' ? id === null : typeof id === 'string'), 'Choose a document location and visibility.');
  assert(actor.role !== 'guest' && visibleScope(actor, kind, id) && writableScope(actor, kind, id),
    'Choose a location where you can create documents.', 403);
  return { kind, id, audience };
}

function lineage(item, find) {
  const chain = [];
  let entry = item;
  while (entry) {
    chain.push(entry);
    if (!entry.parent_id) return chain;
    entry = find(entry.parent_id);
  }
  return [];
}

export function documentSubtree(id) {
  return all(`WITH RECURSIVE subtree(id) AS (
    SELECT id FROM documents WHERE id = ? UNION ALL SELECT document.id FROM documents AS document
    JOIN subtree AS parent ON document.parent_id = parent.id
  ) SELECT id FROM subtree`, id).map(item => item.id);
}

function access(actor, item, find, includeDeleted = false) {
  if (!item || item.deleted_at !== null && !includeDeleted) return null;
  const chain = lineage(item, find);
  const root = chain.at(-1);
  if (!root || chain.slice(1).some(parent => parent.deleted_at !== null) || !visibleScope(actor, root.scope_kind, root.scope_id)) return null;
  if (chain.some(entry => !entry.published_at && entry.owner_id !== actor.id)) return null;
  const ownsRoot = root.owner_id === actor.id;
  const grant = ownsRoot ? null : one('SELECT role FROM document_shares WHERE document_id = ? AND person_id = ?', root.id, actor.id)?.role;
  const inAudience = root.audience === 'scope' && actor.role !== 'guest';
  if (!ownsRoot && !grant && !inAudience) return null;
  const editableScope = writableScope(actor, root.scope_kind, root.scope_id);
  const isArchived = chain.some(entry => entry.archived_at);
  const editor = editableScope && (ownsRoot || (grant ? grant === 'editor' : inAudience));
  return {
    root, grant, isArchived,
    edit: editor && !isArchived && item.deleted_at === null,
    manage: editor && (ownsRoot || item.owner_id === actor.id) && !chain.slice(1).some(parent => parent.archived_at),
    share: ownsRoot && root.id === item.id && editableScope && !isArchived && Boolean(root.published_at),
  };
}

export function canReadDocument(actor, id) {
  return Boolean(access(actor, documentRow(id), documentRow));
}

export function homeDocumentScope(document, team) {
  if (!document?.published_at || document.effectively_archived) return false;
  if (!team || document.scope_kind === 'workspace') return true;
  if (document.scope_kind === 'team') return document.scope_id === team;
  if (document.scope_kind === 'project') return projectTeamIds(document.scope_id).includes(team);
  return one('SELECT team_id FROM initiatives WHERE id = ?', document.scope_id)?.team_id === team;
}

export function canPinHomeDocument(actor, id, team) {
  const document = documentRow(id);
  const allowed = access(actor, document, documentRow);
  return Boolean(allowed && homeDocumentScope(summary(document, allowed), team));
}

export function canReadDocumentRevision(actor, id, createdAt) {
  const item = documentRow(id);
  return Boolean(access(actor, item, documentRow)) && (item.owner_id === actor.id || createdAt >= item.published_at);
}

function summary(item, allowed, visit) {
  const { root } = allowed;
  return {
    id: item.id, parent_id: item.parent_id, root_id: root.id, title: item.title, icon: item.icon,
    owner_id: item.owner_id, scope_kind: root.scope_kind, scope_id: root.scope_id, audience: root.audience,
    root_owner_id: root.owner_id, root_version: root.version,
    published_at: item.published_at, archived_at: item.archived_at, effectively_archived: allowed.isArchived,
    deleted_at: item.deleted_at, recover_until: item.deleted_at === null ? null : item.deleted_at + issueRetention,
    version: item.version, updated_at: item.updated_at, visited_at: visit ?? null, shared_with_me: Boolean(allowed.grant),
    can_edit: allowed.edit, can_manage: allowed.manage, can_share: allowed.share,
  };
}

export function documentSnapshot(actor, time = Date.now()) {
  const entries = all(`SELECT id, parent_id, owner_id, title, icon, scope_kind, scope_id, audience,
    version, updated_at, published_at, archived_at, deleted_at FROM documents ORDER BY updated_at DESC, id`);
  const byId = new Map(entries.map(item => [item.id, item]));
  const visits = new Map(all('SELECT document_id, visited_at FROM document_visits WHERE person_id = ?', actor.id)
    .map(item => [item.document_id, item.visited_at]));
  const favs = new Set(all('SELECT document_id FROM document_favorites WHERE person_id = ? ORDER BY rowid', actor.id).map(item => item.document_id));
  const documents = [];
  const deletedDocuments = [];
  for (const item of entries) {
    if (item.deleted_at !== null && item.deleted_at + issueRetention <= time) continue;
    const allowed = access(actor, item, id => byId.get(id), true);
    if (!allowed || item.deleted_at !== null && !allowed.manage) continue;
    const result = summary(item, allowed, visits.get(item.id));
    if (item.deleted_at === null) documents.push(result);
    else deletedDocuments.push(result);
  }
  const documentFavorites = documents.filter(item => favs.has(item.id))
    .map(item => ({ kind: 'document', resource_id: item.id }));
  return { documents, deletedDocuments, documentFavorites };
}

export function visibleProjectDocumentLinks(projects, documents) {
  const visibleProjects = new Set(projects.map(project => project.id));
  const visibleDocuments = new Map(documents.filter(item => item.published_at && !item.effectively_archived).map(item => [item.id, item]));
  return all('SELECT project_id, document_id FROM project_document_links ORDER BY rowid')
    .filter(link => {
      const item = visibleDocuments.get(link.document_id);
      return visibleProjects.has(link.project_id) && item && (item.scope_kind !== 'project' || item.scope_id !== link.project_id);
    });
}

export function changeProjectDocumentLink(actor, project, document, remove) {
  return transaction(() => {
    assert(canEditProject(actor, project), 'Project not found or access is limited.', 404);
    const item = documentRow(document);
    const allowed = access(actor, item, documentRow);
    assert(allowed && item.published_at && (remove || !allowed.isArchived), 'Document not found or access is limited.', 404);
    assert(remove || allowed.root.scope_kind !== 'project' || allowed.root.scope_id !== project,
      'This document already belongs to the project.');
    const result = remove ? run('DELETE FROM project_document_links WHERE project_id = ? AND document_id = ?', project, document)
      : run(`INSERT INTO project_document_links (project_id, document_id) VALUES (?, ?) ON CONFLICT DO NOTHING`, project, document);
    return { updated: result.changes > 0 };
  });
}

export function searchDocuments(actor, query, team, workspaceSyntax = false) {
  const text = string(query, 160, 'Search', false);
  const { terms, operators } = workspaceSyntax ? workspaceSearchQuery(text) : { terms: searchTerms(text), operators: new Map() };
  if (team && !canSeeTeam(actor, team)) return [];
  const teams = operators.has('team') ? visibleTeams(actor) : [];
  return all(`SELECT id, parent_id, owner_id, title, body, scope_kind, scope_id, audience, published_at, archived_at, deleted_at
    FROM documents WHERE deleted_at IS NULL ORDER BY updated_at DESC, id`)
    .filter(item => matchesTerms(`${item.title} ${item.body}`, terms))
    .filter(item => {
      const allowed = access(actor, item, documentRow);
      if (!allowed) return false;
      const { scope_kind: kind, scope_id: id } = allowed.root;
      const scoped = team || teams.length ? kind === 'team' ? [id] : kind === 'project' ? projectTeamIds(id)
        : kind === 'initiative' ? [one('SELECT team_id FROM initiatives WHERE id = ?', id)?.team_id] : [] : [];
      return (!team || scoped.includes(team)) && matchesWorkspaceSearch(operators, {
        type: ['document', 'documents'],
        team: teams.filter(item => scoped.includes(item.id)).flatMap(item => [item.id, item.name, item.code]),
        is: [allowed.isArchived ? 'archived' : 'active'],
      });
    }).sort((a, b) => Number(matchesTerms(b.title, terms)) - Number(matchesTerms(a.title, terms))).slice(0, 6).map(({ id, title }) => ({ id, title }));
}

function accessibleDocument(actor, id, recovering = false, time = Date.now()) {
  const item = documentRow(id);
  const allowed = access(actor, item, documentRow, recovering);
  assert(allowed && (!recovering || allowed.manage && item.deleted_at !== null && item.deleted_at + issueRetention > time),
    'Document not found.', 404);
  return { item, allowed };
}

function canDiscuss(item, allowed) {
  return !allowed.isArchived && Boolean(item.published_at) && activeScope(allowed.root);
}

function matchingMembers(actor, visible) {
  return all(`SELECT person.id, person.name, member.role FROM active_workspace_members AS member JOIN people AS person ON person.id = member.person_id
    WHERE person.id <> ? ORDER BY person.name`, actor.id).filter(visible).map(({ id, name }) => ({ id, name }));
}

export function newDocumentMentionable(actor, input) {
  if (input.parent_id) {
    assert(typeof input.parent_id === 'string', 'Choose a parent document.');
    const { item, allowed } = accessibleDocument(actor, input.parent_id);
    assert(allowed.edit && item.published_at, 'Choose an editable, published parent document.', 403);
    return matchingMembers(actor, person => access(person, item, documentRow));
  }
  const { kind, id, audience } = chooseScope(actor, input);
  return audience === 'scope' ? matchingMembers(actor, person => person.role !== 'guest' && visibleScope(person, kind, id)) : [];
}

function content(input, current) {
  const raw = input.body ?? current?.body ?? '';
  assert(typeof raw === 'string' && raw.length <= 40_000, 'Document text must be at most 40,000 characters.');
  const icon = input.icon ?? current?.icon ?? 'document';
  assert(documentIcons.includes(icon), 'Choose a document icon.');
  return { title: string(input.title ?? current?.title, 160, 'Title'), icon, body: raw };
}

function checkVersion(item, input) {
  assert(Number.isInteger(input.version), 'Choose the current version of this document.');
  assert(input.version === item.version, 'This document changed. Reopen it before saving again.', 409);
}

function addRevision(actor, item) {
  run('INSERT INTO document_revisions VALUES (?, ?, ?, ?, ?, ?, ?)',
    item.id, item.version, actor.id, item.title, item.icon, item.body, item.updated_at);
  saveDocumentAttachments(actor, item.id, item.version, item.body);
}

export function readDocument(actor, id) {
  const { item, allowed } = accessibleDocument(actor, id);
  const comments = all(`SELECT comment.*, person.name AS author FROM document_comments AS comment
    JOIN people AS person ON person.id = comment.author_id WHERE document_id = ? ORDER BY comment.created_at, comment.rowid`, id);
  const reactions = all(`SELECT reaction.comment_id, reaction.person_id, reaction.emoji, person.name AS name
    FROM document_comment_reactions AS reaction JOIN document_comments AS comment ON comment.id = reaction.comment_id
    JOIN people AS person ON person.id = reaction.person_id WHERE comment.document_id = ? ORDER BY reaction.rowid`, id);
  const audienceItem = item.published_at ? item : { ...item, published_at: item.created_at };
  const mentionable = allowed.edit || canDiscuss(item, allowed) ? matchingMembers(actor, person => access(person, audienceItem, documentRow)) : [];
  return {
    ...summary(item, allowed), body: item.body, comments, reactions, mentionable, can_comment: canDiscuss(item, allowed),
  };
}

export function createDocument(actor, input) {
  return transaction(() => {
    const parent = input.parent_id ?? null;
    assert(parent === null || typeof parent === 'string' && parent, 'Choose a parent document.');
    let scope = { kind: null, id: null, audience: 'private' };
    if (parent) {
      const { item, allowed } = accessibleDocument(actor, parent);
      assert(allowed.edit && item.published_at, 'Choose an editable, published parent document.', 403);
    } else scope = chooseScope(actor, input);
    const fields = content(input);
    assert(input.draft === undefined || typeof input.draft === 'boolean', 'Choose whether to publish the document.');
    const id = randomUUID();
    const timestamp = now();
    run(`INSERT INTO documents(id, parent_id, owner_id, scope_kind, scope_id, audience, title, icon, body, created_at, updated_at, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, parent, actor.id, scope.kind, scope.id, scope.audience, fields.title,
    fields.icon, fields.body, timestamp, timestamp, input.draft ? null : timestamp);
    const item = documentRow(id);
    addRevision(actor, item);
    if (item.published_at) notifyDocumentMentions(actor, id, item.body, '');
    return { id, version: item.version };
  });
}

export function saveDocument(actor, id, input) {
  return transaction(() => {
    const { item, allowed } = accessibleDocument(actor, id);
    assert(allowed.edit, 'You cannot edit this document.', 403);
    checkVersion(item, input);
    assert(input.publish === undefined || input.publish === true, 'Choose whether to publish the draft.');
    const fields = content(input, item);
    const timestamp = nextIssueTimestamp(item);
    const published = item.published_at ?? (input.publish ? timestamp : null);
    if (fields.title === item.title && fields.icon === item.icon && fields.body === item.body && published === item.published_at) {
      return { id, version: item.version };
    }
    run('UPDATE documents SET title = ?, icon = ?, body = ?, published_at = ?, updated_at = ?, version = version + 1 WHERE id = ?',
      fields.title, fields.icon, fields.body, published, timestamp, id);
    addRevision(actor, documentRow(id));
    if (published) notifyDocumentMentions(actor, id, fields.body, item.published_at ? item.body : '');
    return { id, version: item.version + 1 };
  });
}

export function visitDocument(actor, id) {
  accessibleDocument(actor, id);
  run(`INSERT INTO document_visits VALUES (?, ?, ?) ON CONFLICT (document_id, person_id) DO UPDATE SET visited_at = excluded.visited_at`, id, actor.id, now());
}

export function favoriteDocument(actor, id, favorite) {
  accessibleDocument(actor, id);
  if (favorite) return run('INSERT OR IGNORE INTO document_favorites VALUES (?, ?)', id, actor.id).changes > 0;
  return run('DELETE FROM document_favorites WHERE document_id = ? AND person_id = ?', id, actor.id).changes > 0;
}

export function documentHistory(actor, id, version) {
  const { item } = accessibleDocument(actor, id);
  const earliest = actor.id === item.owner_id ? '' : item.published_at;
  if (version !== undefined) {
    const revision = one('SELECT version, title, icon, body, created_at FROM document_revisions WHERE document_id = ? AND version = ? AND created_at >= ?', id, version, earliest);
    assert(revision, 'Document version not found.', 404);
    return revision;
  }
  return all(`SELECT revision.version, title, revision.created_at, person.name AS author FROM document_revisions AS revision
    JOIN people AS person ON person.id = revision.author_id WHERE document_id = ? AND revision.created_at >= ? ORDER BY version DESC`, id, earliest);
}

export function restoreDocumentVersion(actor, id, input) {
  assert(Number.isInteger(input.revision), 'Choose a revision.');
  const revision = documentHistory(actor, id, input.revision);
  return saveDocument(actor, id, { ...revision, version: input.version });
}

export function documentAccess(actor, id, input) {
  return transaction(() => {
    const { item, allowed } = accessibleDocument(actor, id);
    assert(allowed.share, 'Only the document owner can manage access.', 403);
    if (input !== undefined) {
      checkVersion(item, input);
      const { person_id: personId, role, audience } = input;
      assert(personId !== undefined || audience !== undefined, 'Choose an access change.');
      if (audience !== undefined) {
        assert(['private', 'scope'].includes(audience), 'Choose a visibility.');
        run('UPDATE documents SET audience = ? WHERE id = ?', audience, id);
      }
      if (personId !== undefined) {
        assert(typeof personId === 'string' && [null, 'viewer', 'editor'].includes(role) && personId !== item.owner_id, 'Choose a member and a role.');
        if (role) {
          const member = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', personId);
          assert(member && visibleScope(member, item.scope_kind, item.scope_id), 'Choose a member with access to this location.');
          run(`INSERT INTO document_shares VALUES (?, ?, ?) ON CONFLICT (document_id, person_id) DO UPDATE SET role = excluded.role`, id, personId, role);
        } else run('DELETE FROM document_shares WHERE document_id = ? AND person_id = ?', id, personId);
      }
      run('UPDATE documents SET version = version + 1 WHERE id = ?', id);
    }
    return {
      audience: documentRow(id).audience, version: item.version + Number(input !== undefined),
      shares: all(`SELECT role, person_id, person.name FROM document_shares AS share JOIN people AS person ON person.id = share.person_id
        WHERE document_id = ? ORDER BY person.name`, id),
      eligible: all(`SELECT person.id, person.name, member.role FROM active_workspace_members AS member
        JOIN people AS person ON person.id = member.person_id WHERE person.id <> ? ORDER BY person.name`, actor.id)
        .filter(person => visibleScope(person, item.scope_kind, item.scope_id)).map(({ id, name }) => ({ id, name })),
    };
  });
}

export function moveDocument(actor, id, input) {
  return transaction(() => {
    const { item, allowed } = accessibleDocument(actor, id);
    assert(allowed.manage && allowed.edit, 'You cannot move this document.', 403);
    checkVersion(item, input);
    const parent = input.parent_id ?? null;
    assert(parent === null || typeof parent === 'string' && parent, 'Choose a parent document.');
    const source = allowed.root;
    let scope = { kind: null, id: null, audience: 'private' };
    let changesAccess;
    if (parent) {
      const target = accessibleDocument(actor, parent);
      assert(target.allowed.edit && target.item.published_at, 'Choose an editable, published parent document.', 403);
      assert(lineage(target.item, documentRow).every(entry => entry.id !== id), 'A document cannot be moved beneath itself or a child.');
      changesAccess = target.allowed.root.id !== source.id;
      if (changesAccess) {
        assert(target.item.version === input.parent_version && target.allowed.root.version === input.destination_root_version,
          'The destination changed. Reopen the move dialog and review its access.', 409);
      }
    } else {
      assert(!item.parent_id || item.owner_id === actor.id, 'Only the page owner can make it a standalone document.', 403);
      scope = chooseScope(actor, input);
      changesAccess = Boolean(item.parent_id) || source.scope_kind !== scope.kind || source.scope_id !== scope.id || source.audience !== scope.audience;
    }
    if (changesAccess) {
      assert(source.owner_id === actor.id, 'Only the source document owner can change inherited access.', 403);
      assert(input.confirm_access_change === true, 'Confirm the change to document access.');
      assert(source.version === input.source_root_version, 'The source access changed. Reopen the move dialog and review it.', 409);
    }
    if (parent === item.parent_id && scope.kind === item.scope_kind && scope.id === item.scope_id && scope.audience === item.audience) {
      return { id, version: item.version };
    }
    run('UPDATE documents SET parent_id = ?, scope_kind = ?, scope_id = ?, audience = ?, updated_at = ?, version = version + 1 WHERE id = ?',
      parent, scope.kind, scope.id, scope.audience, nextIssueTimestamp(item), id);
    if (changesAccess) {
      if (parent && !item.parent_id) run('DELETE FROM document_shares WHERE document_id = ?', id);
      for (const child of documentSubtree(id)) {
        if (child !== id) run('UPDATE documents SET version = version + 1 WHERE id = ?', child);
      }
    }
    return { id, version: item.version + 1 };
  });
}

export function changeDocumentLifecycle(actor, id, field, input, time = Date.now()) {
  const archive = field === 'archive';
  const enable = input[archive ? 'archived' : 'deleted'];
  assert(typeof enable === 'boolean', 'Choose a document action.');
  return transaction(() => {
    const { item, allowed } = accessibleDocument(actor, id, !archive && !enable, time);
    assert(allowed.manage, 'You cannot manage this document.', 403);
    checkVersion(item, input);
    assert((archive ? item.archived_at !== null : item.deleted_at !== null) !== enable, 'This document changed.', 409);
    const column = archive ? 'archived_at' : 'deleted_at';
    const timestamp = nextIssueTimestamp(item, time);
    run(`UPDATE documents SET ${column} = ?, updated_at = ?, version = version + 1 WHERE id = ?`,
      enable ? archive ? timestamp : time : null, timestamp, id);
    return { id, title: item.title, version: item.version + 1 };
  });
}

export function changeDocumentComment(actor, id, commentId, input, remove) {
  return transaction(() => {
    const { item, allowed } = accessibleDocument(actor, id);
    assert(canDiscuss(item, allowed), 'You cannot comment on this document.', 403);
    const current = commentId ? one('SELECT * FROM document_comments WHERE id = ? AND document_id = ?', commentId, id) : null;
    if (commentId) {
      assert(current && !current.deleted_at, 'Comment not found.', 404);
      assert(current.author_id === actor.id, 'Only the author can change this comment.', 403);
      assert(current.version === input.version, 'This comment changed. Reopen it before saving again.', 409);
    }
    const timestamp = nextIssueTimestamp(item);
    if (remove) removeDocumentComment(current, timestamp);
    else {
      const body = string(input.body, 5000, 'Comment');
      if (current) run('UPDATE document_comments SET body = ?, updated_at = ?, version = version + 1 WHERE id = ?', body, timestamp, commentId);
      else {
        const root = input.reply_to_id ? documentThread(id, input.reply_to_id) : null;
        const { quote, before } = commentQuote(input, root);
        commentId = randomUUID();
        run(`INSERT INTO document_comments(id, document_id, author_id, body, created_at, updated_at, reply_to_id, quote, quote_before)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, commentId, id, actor.id, body, timestamp, timestamp, root?.id ?? null, quote, before);
        if (root) {
          reopenThread('document_comments', root);
          notifyDocumentThread(actor, id, root, commentId, body);
        }
      }
      notifyDocumentMentions(actor, id, body, current?.body || '', commentId);
    }
    run('UPDATE documents SET updated_at = ? WHERE id = ?', timestamp, id);
    return { id: commentId };
  });
}

function documentThread(id, rootId) {
  const root = typeof rootId === 'string' && one('SELECT * FROM document_comments WHERE id = ? AND document_id = ?', rootId, id);
  assert(root, 'Comment thread not found.', 404);
  assert(!root.reply_to_id, 'Reply in the parent thread.');
  return root;
}

// A deleted comment keeps its place while other people's replies depend on it.
function removeDocumentComment(comment, timestamp) {
  clearResolution('document_comments', comment.id);
  if (one('SELECT 1 FROM document_comments WHERE reply_to_id = ?', comment.id)) {
    run("UPDATE document_comments SET body = '', quote = NULL, quote_before = NULL, deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ?", timestamp, timestamp, comment.id);
    for (const table of ['document_comment_reactions', 'document_notifications', 'pending_inbox_notices']) run(`DELETE FROM ${table} WHERE comment_id = ?`, comment.id);
    return;
  }
  run('DELETE FROM document_comments WHERE id = ?', comment.id);
  run(`DELETE FROM document_comments WHERE id = ? AND deleted_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM document_comments AS reply WHERE reply.reply_to_id = document_comments.id)`, comment.reply_to_id);
}

export function changeDocumentResolution(actor, id, commentId, input) {
  return transaction(() => {
    const { item, allowed } = accessibleDocument(actor, id);
    assert(canDiscuss(item, allowed), 'You cannot comment on this document.', 403);
    const comment = one('SELECT * FROM document_comments WHERE id = ? AND document_id = ?', commentId, id);
    assert(comment, 'Comment not found.', 404);
    const root = documentThread(id, comment.reply_to_id ?? comment.id);
    const timestamp = nextIssueTimestamp(item);
    const updated = resolveThread('document_comments', actor, root, comment.reply_to_id && comment, input.resolved, timestamp);
    if (updated) run('UPDATE documents SET updated_at = ? WHERE id = ?', timestamp, id);
    return { updated };
  });
}

export function changeDocumentReaction(actor, id, commentId, input) {
  const emoji = reactionEmoji(input);
  return transaction(() => {
    const { item, allowed } = accessibleDocument(actor, id);
    assert(canDiscuss(item, allowed), 'You cannot react on this document.', 403);
    assert(one('SELECT id FROM document_comments WHERE id = ? AND document_id = ? AND deleted_at IS NULL', commentId, id), 'Comment not found.', 404);
    const result = input.active ? run('INSERT OR IGNORE INTO document_comment_reactions VALUES (?, ?, ?)', commentId, actor.id, emoji)
      : run('DELETE FROM document_comment_reactions WHERE comment_id = ? AND person_id = ? AND emoji = ?', commentId, actor.id, emoji);
    if (result.changes) run('UPDATE documents SET updated_at = ? WHERE id = ?', nextIssueTimestamp(item), id);
    return { updated: Boolean(result.changes) };
  });
}

function purgeDocumentTree(id) {
  const files = all(`WITH RECURSIVE descendants(id) AS (
    SELECT id FROM documents WHERE id = ? UNION ALL SELECT document.id FROM documents AS document
    JOIN descendants AS parent ON document.parent_id = parent.id
  ) SELECT DISTINCT attachment_id FROM document_revision_attachments WHERE document_id IN (SELECT id FROM descendants)`, id);
  run('DELETE FROM documents WHERE id = ?', id);
  deleteOrphans(files);
}

export function purgeDocumentsInScope(kind, id) {
  for (const document of all('SELECT id FROM documents WHERE scope_kind = ? AND scope_id = ?', kind, id)) purgeDocumentTree(document.id);
}

export function purgeDeletedDocuments(time = Date.now()) {
  return transaction(() => {
    const expired = all('SELECT id FROM documents WHERE deleted_at <= ? ORDER BY deleted_at LIMIT 100', time - issueRetention);
    for (const { id } of expired) purgeDocumentTree(id);
    return expired.length;
  });
}
