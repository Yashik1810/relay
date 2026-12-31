import { escape } from './accounts.js';
import { icon } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { resetEditorSource } from './editor.js';
import { quoteBlock, resolvedThread } from './text-comments.js';

export const documentIcons = [
  { id: 'document', name: 'Page', symbol: '▤' }, { id: 'notebook', name: 'Notebook', symbol: '▧' },
  { id: 'bookmark', name: 'Bookmark', symbol: '◇' }, { id: 'checklist', name: 'Checklist', symbol: '☑' },
  { id: 'idea', name: 'Idea', symbol: '✦' },
];
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const documentDate = value => date.format(new Date(value));
const tabs = [['recent', 'Recent'], ['mine', 'My documents'], ['shared', 'Shared with me'], ['all', 'All documents'], ['drafts', 'Drafts']];

export function documentIndexLink(kind = 'workspace', id = null, tab = 'recent') {
  const query = new URLSearchParams();
  if (kind !== 'workspace' && id) {
    query.set('scope', kind);
    query.set('location', id);
  }
  if (tab !== 'recent') query.set('tab', tab);
  return '#documents' + (query.size ? '?' + query : '');
}

export function documentLocation(data, kind, id) {
  const collection = ({ team: 'teams', project: 'projects', initiative: 'initiatives' })[kind];
  return collection ? data[collection].find(item => item.id === id) : null;
}

export function documentScopeName(data, item) {
  return item.scope_kind === 'workspace' ? 'Workspace' : documentLocation(data, item.scope_kind, item.scope_id)?.name;
}

export function documentSymbol(item) {
  return item.icon === 'document' ? icon('document') : documentIcons.find(choice => choice.id === item.icon)?.symbol ?? icon('document');
}

function tag(label) {
  return '<span class="subtle-tag">' + escape(label) + '</span>';
}

function documentRow(item, data, layout) {
  const person = data.people.find(person => person.id === item.owner_id);
  return `<a class="document-row" href="#documents/${escape(item.id)}"><span class="document-symbol" aria-hidden="true">${documentSymbol(item)}</span>
    <span class="document-row-title"><strong>${escape(item.title)}</strong>
      <small>${escape(documentScopeName(data, item) || 'Workspace')}${person ? ' · ' + escape(person.name) : ''}</small></span>
    ${!item.published_at ? tag('Draft') : item.audience === 'private' ? tag(item.shared_with_me ? 'Shared' : 'Restricted') : ''}
    ${layout === 'table' ? `<time datetime="${escape(item.updated_at)}">${documentDate(item.updated_at)}</time>` : ''}</a>`;
}

export function documentDirectoryRows(data, state) {
  const query = state.query.trim().toLowerCase();
  const items = data.documents.filter(item => {
    if (item.effectively_archived || (state.location && (item.scope_kind !== state.kind || item.scope_id !== state.location))) return false;
    if (state.favorites && !data.favorites.some(favorite => favorite.kind === 'document' && favorite.resource_id === item.id)) return false;
    if (query && !item.title.toLowerCase().includes(query)) return false;
    if (state.tab === 'drafts') return !item.published_at && item.owner_id === data.viewer;
    if (state.tab === 'mine') return item.owner_id === data.viewer && item.published_at;
    if (state.tab === 'shared') return item.shared_with_me;
    return item.published_at && (state.tab !== 'recent' || item.visited_at);
  });
  if (state.sort === 'name') items.sort((a, b) => a.title.localeCompare(b.title));
  else if (state.tab === 'recent') items.sort((a, b) => b.visited_at.localeCompare(a.visited_at));
  const empty = {
    recent: ['No recent documents', 'Documents you open will appear here.'],
    mine: ['No documents yet', 'Documents you create will appear here.'],
    shared: ['No shared documents', 'Documents shared with you will appear here.'],
    all: ['No documents here yet', 'Create a document to capture notes, decisions, or plans.'],
    drafts: ['No document drafts', 'Documents saved as drafts will appear here.'],
  }[state.tab];
  if (!items.length) return `<section class="document-empty"><span class="document-symbol" aria-hidden="true">${icon('document')}</span>
    <h2>${query || state.favorites ? 'No matches' : empty[0]}</h2><p>${query || state.favorites ? 'Try a different title or filter.' : empty[1]}</p>
    ${state.canCreate && !query && !state.favorites && state.tab !== 'shared' ? '<button type="button" class="button primary" data-action="create-document">New document</button>' : ''}</section>`;
  return `<div class="document-directory ${state.layout === 'grid' ? 'document-grid' : ''}" aria-label="Documents">${items.map(item => documentRow(item, data, state.layout)).join('')}</div>`;
}

export function documentDirectory(data, state) {
  return `<div class="tracker-bar documents-toolbar"><nav class="tabs" aria-label="Document views">
    ${tabs.map(([key, label]) => `<a href="${escape(documentIndexLink(state.kind, state.location, key))}" class="tab ${key === state.tab ? 'current' : ''}"
      ${key === state.tab ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <div class="documents-controls">
      <label class="visually-hidden" for="document-query">Filter by title</label><input type="search" id="document-query" maxlength="160" value="${escape(state.query)}" placeholder="Filter by title">
      <button type="button" class="view-control" popovertarget="document-display" aria-label="Document display">${icon('settings')}</button>
      <button type="button" class="view-control" data-action="filter-document-favorites" aria-label="Show only favorites" aria-pressed="${state.favorites}" title="Show only favorites">${state.favorites ? '★' : '☆'}</button>
      <div class="issue-actions-menu document-display" id="document-display" popover>
        <label>Layout<select id="document-layout"><option value="table">List</option><option value="grid" ${state.layout === 'grid' ? 'selected' : ''}>Grid</option></select></label>
        <label>Sort<select id="document-sort"><option value="updated">Most recent</option><option value="name" ${state.sort === 'name' ? 'selected' : ''}>Name</option></select></label>
      </div>
    </div></div><div id="document-results">${documentDirectoryRows(data, state)}</div>`;
}

export function documentGroup(data, kind, id, canCreate) {
  const items = data.documents.filter(item => !item.parent_id && item.scope_kind === kind && item.scope_id === id
    && !item.effectively_archived && item.published_at).slice(0, 5);
  return `<section class="settings-section document-group" aria-label="Documents"><header><h2>Documents</h2><div class="settings-actions">
    <a class="button compact" href="${escape(documentIndexLink(kind, id, 'all'))}">View all</a>
    ${canCreate ? `<button type="button" class="button compact" data-action="create-document" data-document-scope="${kind}" data-id="${escape(id)}">New document</button>` : ''}
    </div></header>${items.length ? items.map(item => documentRow(item, data)).join('') : '<p class="milestone-empty">No documents here yet.</p>'}</section>`;
}

export function documentDetail(item, detail, data, commentReactions, openResolved) {
  const parent = data.documents.find(parent => parent.id === item.parent_id);
  const children = data.documents.filter(child => child.parent_id === item.id && !child.effectively_archived);
  const canAdd = item.can_edit && item.published_at;
  const permission = item.effectively_archived ? 'Archived' : !item.published_at ? 'Draft' : item.audience === 'private' ? 'Restricted' : '';
  const reactions = Map.groupBy(detail.reactions, reaction => reaction.comment_id);
  const replies = Map.groupBy(detail.comments.filter(comment => comment.reply_to_id), comment => comment.reply_to_id);
  const control = (action, label, comment, style = 'button compact') => `<button type="button" class="${style}" data-action="${action}" data-id="${escape(comment.id)}">${label}</button>`;
  const contents = (comment, root) => {
    if (comment.deleted_at) return '<p class="muted deleted-comment">Comment deleted</p>';
    const actions = !detail.can_comment ? '' : [
      !root && control('reply-document-comment', 'Reply', comment),
      !root && !comment.resolved_at && control('resolve-thread', 'Resolve', comment),
      root && root.resolution_id !== comment.id && control('resolve-thread', 'Resolve with this reply', comment),
      comment.author_id === data.viewer && control('edit-document-comment', 'Edit', comment),
      comment.author_id === data.viewer && control('delete-document-comment', 'Delete', comment, 'text-button'),
    ].filter(Boolean).join('');
    return `<header><strong>${escape(comment.author)}</strong> <time datetime="${escape(comment.created_at)}">${documentDate(comment.created_at)}</time>
      ${root?.resolution_id === comment.id ? tag('Resolution') : ''}${actions ? `<div class="settings-actions">${actions}</div>` : ''}</header>
      ${quoteBlock(comment)}<div class="markdown-content">${renderMarkdown(comment.body)}</div>
      ${detail.can_comment || reactions.has(comment.id) ? commentReactions(comment.id, reactions.get(comment.id) || [], detail.can_comment, 'react-document-comment') : ''}`;
  };
  const thread = comment => {
    const answers = replies.get(comment.id) || [];
    const body = contents(comment) + (answers.length ? `<div class="document-replies">${answers.map(reply =>
      `<article class="document-comment" id="document-comment-${escape(reply.id)}" tabindex="-1">${contents(reply, comment)}</article>`).join('')}</div>` : '');
    return `<article class="document-comment" id="document-comment-${escape(comment.id)}" tabindex="-1">${comment.resolved_at ? resolvedThread(comment, {
      contents: body, author: comment.deleted_at ? '' : comment.author, resolver: data.people.find(person => person.id === comment.resolved_by_id)?.name,
      time: documentDate(comment.resolved_at), resolution: answers.find(reply => reply.id === comment.resolution_id), open: openResolved.has(comment.id),
      writable: detail.can_comment, key: comment.id }) : body}</article>`;
  };
  return `<article class="document-detail" aria-label="Document"><header class="document-header">
    <div class="document-path"><a href="${escape(documentIndexLink(item.scope_kind, item.scope_id, 'all'))}">${escape(documentScopeName(data, item) || 'Documents')}</a>
      ${parent ? `<span aria-hidden="true">›</span><a href="#documents/${escape(parent.id)}">${escape(parent.title)}</a>` : ''}</div>
    <div class="document-title"><span class="document-symbol" aria-hidden="true">${documentSymbol(item)}</span><h2>${escape(item.title)}</h2></div>
    ${permission ? tag(permission) : ''}</header>
    <div class="markdown-content document-content" id="document-content" tabindex="-1">${detail.body ? renderMarkdown(detail.body) : '<p class="muted">Nothing has been written yet.</p>'}</div>
    ${children.length || canAdd ? `<section class="document-children" aria-labelledby="document-children-title"><header><h3 id="document-children-title">Subpages</h3>
      ${canAdd ? `<button type="button" class="button compact" data-action="create-subdocument" data-id="${escape(item.id)}">New subpage</button>` : ''}</header>
      ${children.map(child => documentRow(child, data)).join('')}</section>` : ''}
    <section class="document-discussion" aria-labelledby="document-comments-title"><header><h3 id="document-comments-title">Comments</h3>
      ${detail.can_comment ? '<button type="button" class="button compact" data-action="comment-document">Add comment</button>' : ''}</header>
      ${detail.comments.length ? detail.comments.filter(comment => !comment.reply_to_id).map(thread).join('') : '<p class="milestone-empty">No comments yet.</p>'}</section>
  </article>`;
}

export function documentFields(source) {
  if ('elements' in source) {
    return { title: source.elements.title.value.trim(), icon: source.elements.icon.value, body: source.elements.body.value };
  }
  return { title: source.title, icon: source.icon, body: source.body };
}

export function documentAutosave(form, detail, save, read) {
  const status = form.querySelector('[data-document-save-status]');
  const comparison = form.querySelector('[data-document-conflict]');
  const closeAnyway = form.querySelector('[data-action="close-unsaved-document"]');
  let baseline = documentFields(detail);
  let version = detail.version;
  let conflict;
  let pending;
  let timer;
  let disposed = false;
  const same = (left, right) => left.title === right.title && left.body === right.body && left.icon === right.icon;
  const dirty = () => !same(documentFields(form), baseline);

  function show(message, failed = false) {
    if (disposed) return;
    if (status.textContent !== message) status.textContent = message;
    closeAnyway.hidden = !failed;
  }

  function showConflict(latest) {
    if (disposed) return;
    conflict = latest;
    comparison.hidden = false;
    comparison.querySelector('[data-document-latest-title]').textContent = latest.title;
    comparison.querySelector('[data-document-latest-body]').textContent = latest.body;
  }

  async function send(fields) {
    try {
      const result = await save({ ...fields, version });
      version = result.version;
      baseline = fields;
    } catch (error) {
      if (error.status !== 409) throw error;
      const latest = await read();
      if (!same(fields, documentFields(latest))) {
        showConflict(latest);
        throw new Error('Review the newer version before saving your changes.');
      }
      version = latest.version;
      baseline = fields;
    }
  }

  async function flush() {
    clearTimeout(timer);
    try {
      while (!disposed) {
        if (pending) {
          await pending;
          continue;
        }
        if (conflict) throw new Error('Review the newer version before saving your changes.');
        if (!dirty()) break;
        if (form.querySelector('[data-uploading]')) throw new Error('Wait for the file upload to finish.');
        const fields = documentFields(form);
        if (!fields.title) throw new Error('Enter a title before saving.');
        show('Saving…');
        pending = send(fields);
        try { await pending; } finally { pending = undefined; }
      }
      show('All changes saved');
    } catch (error) {
      show(error.message, true);
      throw error;
    }
  }

  function queue() {
    clearTimeout(timer);
    if (disposed || conflict) return;
    if (!dirty() && !pending) {
      show('All changes saved');
      return;
    }
    show('Waiting to save…');
    timer = setTimeout(() => {
      if (form.querySelector('[data-uploading]')) queue();
      else flush().catch(() => {});
    }, 800);
  }

  function resolve(useLatest) {
    if (!conflict || disposed) return;
    baseline = documentFields(conflict);
    version = conflict.version;
    conflict = undefined;
    comparison.hidden = true;
    if (useLatest) {
      form.elements.title.value = baseline.title;
      form.elements.icon.value = baseline.icon;
      resetEditorSource(form.elements.body, baseline.body);
      const preview = form.querySelector('[data-markdown-preview][aria-pressed="true"]');
      if (preview) preview.click();
      show('Latest version loaded');
    } else return flush();
  }

  function dispose() {
    disposed = true;
    clearTimeout(timer);
  }

  return { queue, flush, resolve, dispose, get active() { return !disposed; } };
}
