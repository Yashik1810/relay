import { escape } from './accounts.js';
import { priorityIcon, priorityNames } from './priority.js';
import { renderMarkdown } from './markdown.js';
import { initiativeDirectoryColumns as directoryColumns, initiativeDirectoryTabs as directoryTabs, planningViewMenu, projectStatuses, roadmapScales } from './planning-views.js';

export const initiativeStatuses = ['Proposed', 'Planned', 'Active', 'Completed', 'Canceled'];
const health = { on_track: ['↗', 'On track'], at_risk: ['◒', 'At risk'], off_track: ['!', 'Off track'] };
const tabNames = ['Overview', 'Activity', 'Projects'];
const dayMs = 86_400_000;
const formats = {
  date: new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
  full: new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
  month: new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' }),
};

export const dayValue = value => value ? Math.floor(Date.parse(value) / dayMs) : null;
export const todayDay = () => Math.floor(Date.now() / dayMs);
const dateAt = day => new Date(day * dayMs);
export const isoDay = day => day === null ? null : dateAt(day).toISOString().slice(0, 10);
export const initiativeUpdateLink = entry => `#initiatives/${entry.initiative_id}/activity?focus=initiative-update-${entry.update_key}`;
const dayLabel = day => formats.date.format(dateAt(day));
const dateLabel = value => value ? formats.full.format(new Date(value)) : '';
const byId = (items, id) => items.find(item => item.id === id);
const labelTags = labels => `<span class="initiative-labels">${labels.map(label => `<span class="tag ${escape(label.color)}">${escape(label.name)}${label.archived_at ? ' (archived)' : ''}</span>`).join('')}</span>`;

let roadmapSize;
const roadmapResize = new ResizeObserver(entries => {
  const viewport = entries[0].target;
  const width = visibleRoadmapWidth(viewport);
  if (roadmapSize !== undefined && width !== roadmapSize) viewport.scrollLeft += (roadmapSize - width) / 2;
  roadmapSize = width;
});

export function linkedProjects(data, id) {
  const linked = new Set(data.initiativeProjects.filter(link => link.initiative_id === id).map(link => link.project_id));
  return data.projects.filter(project => linked.has(project.id));
}

function rolledUpProjects(data, id) {
  const links = new Set(data.initiativeProjectRollups.filter(link => link.initiative_id === id).map(link => link.project_id));
  return data.projects.filter(project => links.has(project.id));
}

export function relatedInitiatives(data, id, direction) {
  const parents = direction === 'parents';
  const ids = new Set(data.initiativeHierarchy.filter(edge => edge[parents ? 'child_id' : 'parent_id'] === id)
    .map(edge => edge[parents ? 'parent_id' : 'child_id']));
  return data.initiatives.filter(initiative => ids.has(initiative.id));
}

const initiativeLink = item => `<a href="#initiatives/${item.id}">${escape(item.name)}</a>`;

function badge(kind) {
  const [icon, label] = health[kind] || ['·', 'No update'];
  return `<span class="roadmap-health ${kind || ''}" role="img" aria-label="${label}" title="${label}">${icon}</span>`;
}

function status(title) {
  const glyph = ({ 'In progress': '◐', Active: '◐', Done: '✓', Completed: '✓', Canceled: '×' })[title] || '○';
  return `<span class="roadmap-state" data-state="${escape(title)}" role="img" aria-label="${escape(title)}" title="${escape(title)}">${glyph}</span>`;
}

function directoryControls(settings, definitions, active, hasRows, preview, savedView) {
  const options = (choices, selected) => choices.map(([id, name]) => `<option value="${escape(id)}" ${String(id) === selected ? 'selected' : ''}>${escape(name)}</option>`).join('');
  const columns = Object.entries(directoryColumns);
  return `<div class="tracker-bar initiative-directory-bar"><div class="tabs initiative-tabs" aria-label="Initiative status">${directoryTabs.map(label => `<button type="button" class="tab ${settings.tab === label ? 'current' : ''}" data-action="filter-initiatives" data-value="${label}" aria-pressed="${settings.tab === label}">${label}</button>`).join('')}</div>
    <div class="tracker-actions">
      <button type="button" class="view-control" popovertarget="initiative-filters" aria-label="Filter initiatives" title="Filter initiatives"><span class="filter-glyph" aria-hidden="true"></span>${active.size ? `<span class="count-badge" aria-label="${active.size} active filters">${active.size}</span>` : ''}</button>
      <section class="toolbar-popover" id="initiative-filters" popover aria-label="Initiative filters"><div class="popover-header"><strong>Filters</strong><button type="button" class="text-button" data-action="clear-initiative-filters" ${active.size ? '' : 'disabled'}>Clear all</button></div><div class="filter-fields">
      ${definitions.map(([key, label, choices]) => `<label><span>${label}</span><select id="initiative-filter-${key}" data-initiative-filter="${key}" class="filter-select">${options([['', 'Any'], ...choices], active.get(key) || '')}</select></label>`).join('')}</div></section>
      <button type="button" class="view-control" popovertarget="initiative-display" aria-label="Initiative display" title="Initiative display"><span class="display-glyph" aria-hidden="true"></span></button>
      <section class="toolbar-popover" id="initiative-display" popover aria-label="Initiative display options"><div class="popover-header"><strong>Display</strong></div><div class="filter-fields">
      <label><span>Sort by</span><select id="initiative-order" class="filter-select">${options([['recent', 'Recently updated'], ...columns], settings.order)}</select></label>
      <label><span>Descending</span><input id="initiative-descending" type="checkbox" ${settings.descending ? 'checked' : ''} ${settings.order === 'recent' ? 'disabled' : ''}></label>
      <label><span>Flat list</span><input id="initiative-flat" type="checkbox" ${settings.flat ? 'checked' : ''}></label>
      <label><span>Show summaries</span><input id="initiative-summaries" type="checkbox" ${settings.summaries ? 'checked' : ''}></label>
      <fieldset class="display-fields"><legend>Columns</legend>${columns.slice(1).map(([key, label]) => `<label><span>${label}</span><input type="checkbox" id="initiative-column-${key}" data-initiative-column="${key}" ${settings.hidden.includes(key) ? '' : 'checked'}></label>`).join('')}</fieldset>
      </div></section>
      <button type="button" class="view-control" data-action="toggle-initiative-preview" aria-label="Initiative details" title="Initiative details" aria-expanded="${Boolean(preview)}" aria-controls="initiative-directory-preview" ${hasRows ? '' : 'disabled'}><span class="preview-glyph" aria-hidden="true"></span></button>
      ${planningViewMenu('initiative', savedView)}
    </div></div>`;
}

export function initiativeDirectory(data, settings, filters, avatar, collapsed, previewId, savedView) {
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  const initiatives = new Map(data.initiatives.map(item => [item.id, item]));
  const people = new Map(data.people.map(person => [person.id, person]));
  const projects = new Map(data.projects.map(project => [project.id, project]));
  const parentLinks = Map.groupBy(data.initiativeHierarchy, edge => edge.child_id);
  const projectLinks = Map.groupBy(data.initiativeProjectRollups, link => link.initiative_id);
  const updates = Map.groupBy(data.initiativeActivity.filter(update => update.health), update => update.initiative_id);
  const favorites = new Set(data.favorites.filter(item => item.kind === 'initiative').map(item => item.resource_id));
  const owners = new Set(data.initiatives.map(item => item.owner_id));
  const usedLabels = new Set(data.initiatives.flatMap(item => item.label_ids || []));
  const labels = data.labels.filter(label => usedLabels.has(label.id));
  const labelChoices = data.labels.filter(label => usedLabels.has(label.id) || label.id === filters.label).map(label => [label.id, label.name + (label.team_id ? ` (${byId(data.teams, label.team_id)?.name || 'Team'})` : ' (Workspace)')
    + (label.archived_at ? ' · Archived' : '')]);
  const definitions = [
    ['team', 'Lead team', [['workspace', 'Workspace initiatives'], ...data.teams.toSorted(byName).map(team => [team.id, team.name])]],
    ['owner', 'Owner', [['none', 'Unassigned'], ...data.people.filter(person => owners.has(person.id) || person.id === filters.owner).toSorted(byName).map(person => [person.id, person.name]),
      ...(filters.owner && filters.owner !== 'none' && !people.has(filters.owner) ? [[filters.owner, 'Unavailable owner']] : [])]],
    ['priority', 'Priority', priorityNames.map((name, id) => [id, name])],
    ['health', 'Health', [...Object.entries(health).map(([id, [, name]]) => [id, name]), ['none', 'No updates']]],
    ['favorite', 'Favorites', [['yes', 'Favorites only']]],
    ['label', 'Label', [['none', 'No labels'], ...labelChoices]],
  ];
  const active = new Map(definitions.filter(([key, , choices]) => choices.some(([id]) => String(id) === filters[key]))
    .map(([key]) => [key, filters[key]]));
  const inTab = data.initiatives.filter(item => settings.tab === 'Archived' ? item.archived_at
    : !item.archived_at && (settings.tab === 'All initiatives' || item.status === settings.tab));
  const rows = inTab.filter(item => {
    const values = { team: item.team_id || 'workspace', owner: item.owner_id || 'none', priority: String(item.priority),
      health: updates.get(item.id)?.[0].health || 'none', favorite: favorites.has(item.id) ? 'yes' : '' };
    const assigned = item.label_ids || [];
    return [...active].every(([key, value]) => {
      if (key !== 'label') return values[key] === value;
      return value === 'none' ? !assigned.length : assigned.includes(value);
    });
  }).map(item => {
    const linked = (projectLinks.get(item.id) || []).map(link => projects.get(link.project_id)).filter(Boolean);
    const parents = (parentLinks.get(item.id) || []).map(edge => initiatives.get(edge.parent_id)).filter(Boolean).sort(byName);
    return { item, parents, labels: labels.filter(label => item.label_ids?.includes(label.id)), owner: people.get(item.owner_id), health: updates.get(item.id)?.[0].health,
      projects: linked.length, complete: linked.filter(project => project.status === 'Done').length,
      active: linked.filter(project => !project.archived_at && project.status === 'In progress').length };
  });
  const sortValue = {
    name: row => row.item.name, parents: row => row.parents[0]?.name, status: row => initiativeStatuses.indexOf(row.item.status),
    priority: row => row.item.priority || priorityNames.length, owner: row => row.owner?.name, target: row => row.item.target_date,
    projects: row => row.projects, health: row => row.health && Object.keys(health).indexOf(row.health), active: row => row.active,
    labels: row => row.labels[0]?.name,
  }[settings.order];
  if (sortValue) rows.sort((a, b) => {
    const left = sortValue(a);
    const right = sortValue(b);
    if (left == null || right == null) return Number(left == null) - Number(right == null) || byName(a.item, b.item);
    const comparison = typeof left === 'number' ? left - right : left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
    return (settings.descending ? -comparison : comparison) || byName(a.item, b.item);
  });
  const visible = new Set(rows.map(({ item }) => item.id));
  const children = Map.groupBy(rows, ({ item }) => settings.flat ? undefined
    : parentLinks.get(item.id)?.find(edge => visible.has(edge.parent_id))?.parent_id);
  const shown = [];
  function collect(parent, depth) {
    for (const entry of children.get(parent) || []) {
      shown.push({ ...entry, depth });
      if (!collapsed.has(entry.item.id)) collect(entry.item.id, depth + 1);
    }
  }
  collect(undefined, 0);
  const index = shown.findIndex(entry => entry.item.id === previewId);
  const preview = shown[index];
  const columns = Object.entries(directoryColumns).filter(([key]) => !settings.hidden.includes(key));
  const placeholder = '<span class="muted">—</span>';
  const row = entry => {
    const { item, parents, owner, projects, complete, active, depth, health: latestHealth } = entry;
    const id = escape(item.id);
    const nested = children.get(item.id) || [];
    const open = !collapsed.has(item.id);
    const cells = {
      name: `<div class="initiative-name-cell" style="--initiative-depth: ${depth}">
        ${nested.length ? `<button type="button" class="icon-button initiative-tree-toggle" data-action="toggle-initiative-children" data-id="${id}" aria-label="Child initiatives of ${escape(item.name)}" aria-expanded="${open}">${open ? '▾' : '▸'}</button>` : '<span class="initiative-tree-spacer" aria-hidden="true"></span>'}
        <a class="initiative-row" href="#initiatives/${id}"><span class="initiative-icon" aria-hidden="true">◈</span>
        <span class="initiative-row-name"><strong title="${escape(item.name)}">${escape(item.name)}</strong>${settings.summaries && item.summary ? `<small title="${escape(item.summary)}">${escape(item.summary)}</small>` : ''}</span></a>
        <button type="button" class="icon-button initiative-row-preview" data-action="preview-initiative" data-id="${id}" aria-label="Preview ${escape(item.name)}" title="Preview ${escape(item.name)}" aria-controls="initiative-directory-preview" aria-expanded="${item.id === previewId}"><span class="preview-glyph" aria-hidden="true"></span></button></div>`,
      parents: parents.length ? `<div class="initiative-directory-parents">${parents.map(initiativeLink).join('')}</div>` : placeholder,
      status: `<span class="initiative-cell-detail">${status(item.status)}<span>${escape(item.status)}</span></span>`,
      priority: `<span class="initiative-cell-detail">${priorityIcon(item.priority)}<span>${priorityNames[item.priority]}</span></span>`,
      owner: `<span class="initiative-cell-detail">${avatar(owner)}<span>${escape(owner?.name || 'Unassigned')}</span></span>`,
      target: item.target_date ? `<time datetime="${escape(item.target_date)}">${dateLabel(item.target_date)}</time>` : placeholder,
      projects: `<span class="initiative-project-count" title="${complete} of ${projects} projects done">${projects}<span class="visually-hidden"> total, ${complete} done</span></span>`,
      health: `<span class="initiative-cell-detail">${badge(latestHealth)}<span>${health[latestHealth]?.[1] || 'No update'}</span></span>`,
      active: `<span title="Projects in progress">${active}</span>`,
      labels: entry.labels.length ? labelTags(entry.labels) : placeholder,
    };
    return `<tr data-initiative-row="${id}">${columns.map(([key]) => `<td>${cells[key]}</td>`).join('')}</tr>`;
  };
  const controls = directoryControls(settings, definitions, active, shown.length > 0, preview, savedView);
  if (!shown.length) return `${controls}<div id="initiative-directory-preview" hidden></div><div class="initiative-directory initiative-empty"><p>${active.size && inTab.length ? 'No initiatives match these filters.' : 'No initiatives in this view.'}</p>${active.size ? '<button type="button" class="text-button" data-action="clear-initiative-filters">Clear filters</button>' : ''}</div>`;
  const details = preview ? directoryPreview(data, preview, shown[index - 1], shown[index + 1], updates.get(previewId)?.[0], avatar)
    : '<div id="initiative-directory-preview" hidden></div>';
  return `${controls}<div class="initiative-directory-layout">${details}<div class="initiative-directory" tabindex="0" role="region" aria-label="Initiative list"><table class="initiative-table" aria-label="Initiatives"><thead><tr>
    ${columns.map(([key, label]) => {
      const sorted = settings.order === key;
      return `<th scope="col" ${sorted ? `aria-sort="${settings.descending ? 'descending' : 'ascending'}"` : ''}><button type="button" class="text-button" data-action="sort-initiatives" data-sort="${key}">${label}${sorted ? ` <span aria-hidden="true">${settings.descending ? '↓' : '↑'}</span>` : ''}</button></th>`;
    }).join('')}</tr></thead><tbody>${shown.map(row).join('')}</tbody></table></div></div>`;
}

function directoryPreview(data, entry, previous, next, latest, avatar) {
  const { item, parents, owner, labels, projects, complete, active } = entry;
  const route = `#initiatives/${escape(item.id)}`;
  const step = (entry, name, symbol) => `<button type="button" class="icon-button" data-action="preview-initiative" data-id="${escape(entry?.item.id || '')}" aria-label="${name} initiative" title="${name} initiative" ${entry ? '' : 'disabled'}>${symbol}</button>`;
  return `<aside id="initiative-directory-preview" class="initiative-directory-preview" data-id="${escape(item.id)}" aria-labelledby="initiative-preview-title">
    <header><h2 id="initiative-preview-title" tabindex="-1">${escape(item.name)}</h2><div class="tracker-actions">
      ${step(previous, 'Previous', '‹')}${step(next, 'Next', '›')}
      <button type="button" class="icon-button" data-action="close-initiative-preview" aria-label="Close initiative details" title="Close initiative details">×</button>
    </div></header>
    ${item.summary ? `<p class="initiative-preview-summary">${escape(item.summary)}</p>` : ''}
    ${initiativeProperties(data, item, owner, labels, avatar)}
    ${parents.length ? `<div class="initiative-preview-section"><h3>Parent initiatives</h3><div class="initiative-directory-parents">${parents.map(initiativeLink).join('')}</div></div>` : ''}
    <div class="initiative-preview-section"><h3>Projects</h3><p>${complete} of ${projects} done · ${active} in progress</p><a class="text-button" href="${route}/projects">View projects</a></div>
    <div class="initiative-preview-section"><h3>Latest update</h3>${latest
      ? `<p>${badge(latest.health)} ${health[latest.health][1]}</p><a class="text-button" href="${initiativeUpdateLink(latest)}">Read update</a>` : '<p class="muted">No updates yet.</p>'}</div>
    <a class="button compact" href="${route}">Open initiative</a></aside>`;
}

export function initiativeDetail(data, item, tab, state, avatar) {
  const projects = rolledUpProjects(data, item.id);
  const activity = data.initiativeActivity.filter(entry => entry.initiative_id === item.id);
  const latest = activity.find(entry => entry.health);
  const canPost = !item.archived_at && (item.can_manage || latest);
  const action = canPost ? '<button type="button" class="button compact" data-action="post-initiative-update">Post update</button>' : '';
  const body = tab === 'projects' ? projectView(data, item, projects, state, avatar) : tab === 'activity'
    ? `<section class="initiative-content initiative-activity" aria-label="Initiative activity"><header><h2>Activity</h2>${action}</header>${activity.map(entry => activityEntry(entry, data, item, avatar)).join('') || '<p class="muted">No activity yet.</p>'}</section>`
    : overview(data, item, projects, latest, action, avatar);
  return `${initiativeBreadcrumbs(data, item)}<div class="tracker-bar initiative-tabs initiative-detail-tabs"><nav class="tabs" aria-label="Initiative sections">${tabNames.map(label => {
    const value = label.toLowerCase();
    return `<a class="tab ${tab === value ? 'current' : ''}" href="#initiatives/${item.id}${value === 'overview' ? '' : `/${value}`}" ${tab === value ? 'aria-current="page"' : ''}>${label}</a>`;
  }).join('')}</nav><button type="button" class="button compact" data-action="follow-initiative-updates" data-id="${item.id}"
    aria-pressed="${data.initiativeSubscriptions.includes(item.id)}">${data.initiativeSubscriptions.includes(item.id) ? 'Unfollow updates' : 'Follow updates'}</button></div>${body}`;
}

function initiativeBreadcrumbs(data, item) {
  const parents = relatedInitiatives(data, item.id, 'parents');
  if (!parents.length) return '';
  return `<nav class="initiative-ancestry" aria-label="Initiative ancestry">${parents.map(parent => {
    const path = [parent];
    let ancestor = relatedInitiatives(data, parent.id, 'parents')[0];
    while (ancestor && path.length < 4) {
      path.unshift(ancestor);
      ancestor = relatedInitiatives(data, ancestor.id, 'parents')[0];
    }
    return `<div>${path.map(initiativeLink).join('<span aria-hidden="true">›</span>')}<span aria-hidden="true">›</span>
      <span aria-current="page">${escape(item.name)}</span></div>`;
  }).join('')}</nav>`;
}

function initiativeRelationships(data, item) {
  const parents = relatedInitiatives(data, item.id, 'parents');
  const children = relatedInitiatives(data, item.id, 'children');
  const editable = item.can_manage && !item.archived_at;
  if (!editable && !parents.length && !children.length) return '';
  return `<section class="initiative-section initiative-relationships"><header><h3>Hierarchy</h3>
    ${editable ? '<div class="settings-actions"><button type="button" class="button compact" data-action="manage-initiative-parents">Manage parents</button><button type="button" class="button compact" data-action="manage-initiative-children">Manage children</button><button type="button" class="button compact" data-action="new-child-initiative">New child initiative</button></div>' : ''}</header>
    ${parents.length ? `<div><h4>Parent initiatives</h4><ul>${parents.map(parent => `<li>${initiativeLink(parent)}</li>`).join('')}</ul></div>` : ''}
    ${children.length ? `<div><h4>Child initiatives</h4><ul>${children.map(child => `<li>${initiativeLink(child)}</li>`).join('')}</ul></div>` : ''}
  </section>`;
}

function overview(data, item, projects, latest, action, avatar) {
  const owner = byId(data.people, item.owner_id);
  const labels = data.labels.filter(label => item.label_ids?.includes(label.id));
  const completed = projects.filter(project => project.status === 'Done').length;
  const progress = `<progress max="${projects.length || 1}" value="${completed}" aria-label="Completed projects"></progress>`;
  const direct = linkedProjects(data, item.id).length;
  return `<div class="initiative-overview initiative-content"><div><div class="initiative-overview-title"><span class="initiative-icon" aria-hidden="true">◈</span><div><h2>${escape(item.name)}</h2>
    <div id="initiative-summary">${item.summary ? `<p>${escape(item.summary)}</p>` : ''}
      ${item.can_manage && !item.archived_at ? `<button type="button" class="text-button" data-action="edit-initiative-summary">${item.summary ? 'Edit summary' : 'Add summary'}</button>` : ''}</div></div></div>
    ${item.description ? `<div class="initiative-description markdown-content">${renderMarkdown(item.description)}</div>` : ''}
    <section class="initiative-section"><header><h3>Latest update</h3>${action}</header>${latest ? activityEntry(latest, data, item, avatar) : '<p class="muted">No updates yet.</p>'}</section>
    <section class="initiative-section"><header><h3>Projects</h3><a class="button compact" href="#initiatives/${item.id}/projects">View projects</a></header>
      <div class="initiative-progress">${progress}<span>${completed} of ${projects.length} projects done</span>
        ${projects.length > direct ? `<span>${direct} directly linked · ${projects.length - direct} from child initiatives</span>` : ''}</div></section>
    ${initiativeRelationships(data, item)}<div id="initiative-linked-resources"></div></div>
    <aside class="initiative-properties" aria-label="Initiative properties"><h3>Properties</h3>${initiativeProperties(data, item, owner, labels, avatar, true)}</aside></div>`;
}

function initiativeProperties(data, item, owner, labels, avatar, editable = false) {
  const team = byId(data.teams, item.team_id);
  const canEditLabels = editable && item.can_manage && !item.archived_at && (labels.length
    || data.labels.some(label => !label.archived_at && (!label.team_id || label.team_id === item.team_id)));
  return `<dl class="properties">
      <div><dt>Status</dt><dd>${status(item.status)} ${escape(item.status)}</dd></div><div><dt>Priority</dt><dd>${priorityIcon(item.priority)} ${priorityNames[item.priority]}</dd></div>
      <div><dt>Owner</dt><dd>${avatar(owner)} ${escape(owner?.name || 'Unassigned')}</dd></div><div><dt>Lead team</dt><dd>${escape(team?.name || 'Workspace')}</dd></div>
      <div><dt>Target date</dt><dd>${dateLabel(item.target_date) || 'No target date'}</dd></div>
      <div><dt>Labels</dt><dd>${labels.length ? labelTags(labels) : 'No labels'}
      ${canEditLabels ? '<button type="button" class="text-button" data-action="edit-initiative" data-field="labels">Edit labels</button>' : ''}</dd></div></dl>`;
}

function activityEntry(entry, data, item, avatar) {
  const author = byId(data.people, entry.author_id);
  const project = byId(data.projects, entry.project_id);
  const related = byId(data.initiatives, entry.related_initiative_id);
  const editable = !item.archived_at && (item.can_manage || entry.author_id === data.viewer);
  return `<article class="initiative-activity-entry"${entry.update_key ? ` id="initiative-update-${entry.update_key}" tabindex="-1"` : ''}><header>${avatar(author)}<strong>${escape(author?.name || 'Workspace member')}</strong>
    ${entry.health ? `<span>${badge(entry.health)} ${health[entry.health][1]}</span>` : `<span>${escape(entry.body)}${project ? ` <a href="#projects/${project.id}">${escape(project.name)}</a>`
      : related ? ' ' + initiativeLink(related) : ''}</span>`}
    <time datetime="${escape(entry.created_at)}">${dateLabel(entry.created_at)}</time>
    ${entry.update_key ? `<div class="settings-actions">
      <button type="button" class="text-button" data-action="copy-initiative-update" data-id="${entry.update_key}">Copy link</button>
      ${editable ? `<button type="button" class="text-button" data-action="edit-initiative-update" data-id="${entry.update_key}">Edit update</button>
      <button type="button" class="text-button" data-action="remove-initiative-update" data-id="${entry.update_key}">Remove</button>` : ''}
    </div>` : ''}</header>${entry.health ? `<div class="markdown-content">${renderMarkdown(entry.body)}</div>` : ''}</article>`;
}

function projectView(data, item, projects, state, avatar) {
  const direct = linkedProjects(data, item.id);
  const shown = state.linkScope === 'direct' ? direct : projects;
  const filtered = state.status ? shown.filter(project => project.status === state.status) : shown;
  const editable = item.can_manage && !item.archived_at;
  const tools = `<div class="roadmap-toolbar initiative-project-toolbar"><div class="tracker-actions">
    ${projects.length > direct.length ? `<select id="initiative-project-link-scope" aria-label="Project scope">
      <option value="all">All linked projects</option><option value="direct" ${state.linkScope === 'direct' ? 'selected' : ''}>Directly linked</option></select>` : ''}
    <select id="initiative-project-status" aria-label="Filter projects by status"><option value="">All statuses</option>${projectStatuses.map(value => `<option ${value === state.status ? 'selected' : ''}>${value}</option>`).join('')}</select>
    <select id="initiative-project-layout" aria-label="Project layout"><option value="timeline" ${state.layout === 'timeline' ? 'selected' : ''}>Timeline</option><option value="list" ${state.layout === 'list' ? 'selected' : ''}>List</option></select>
    ${editable ? '<button type="button" class="button compact" data-action="manage-initiative-projects">Manage projects</button>' : ''}
    ${editable && data.teams.length ? '<button type="button" class="button compact" data-action="create-initiative-project">New project</button>' : ''}</div>
    ${state.layout === 'timeline' ? roadmapControls(state) : ''}</div>`;
  if (!filtered.length) return `${tools}<p class="initiative-empty">${shown.length ? 'No projects match this filter.' : 'No projects linked in this scope.'}</p>`;
  return tools + (state.layout === 'timeline' ? projectRoadmap(data, filtered, state, avatar, item) : `<div class="roadmap-project-list">${filtered.map(project => projectLabel(data, project, avatar)).join('')}</div>`);
}

export function roadmapControls(state) {
  return `<div class="tracker-actions"><button type="button" class="icon-button" data-action="roadmap-shift" data-step="-1" aria-label="Earlier dates">‹</button><button type="button" class="button compact" data-action="roadmap-today">Today</button>
    <button type="button" class="icon-button" data-action="roadmap-shift" data-step="1" aria-label="Later dates">›</button><select id="roadmap-scale" aria-label="Timeline scale">${Object.keys(roadmapScales).map(scale => `<option value="${scale}" ${scale === state.zoom ? 'selected' : ''}>${scale[0].toUpperCase()}${scale.slice(1)}</option>`).join('')}</select></div>`;
}

function projectLabel(data, project, avatar) {
  const current = data.projectUpdates.find(update => update.project_id === project.id);
  return `<a class="roadmap-project" href="#projects/${project.id}"><span class="project-cube roadmap-project-icon ${escape(project.color)}" aria-hidden="true"></span>
    <span class="roadmap-project-name" title="${escape(project.name)}">${escape(project.name)}</span>${badge(current?.health)}${status(project.status)}${priorityIcon(project.priority)}${avatar(byId(data.people, project.lead_id))}</a>`;
}

function timelineTicks(start, end, scale) {
  const ticks = [];
  for (let day = start; day < end; day++) {
    const date = dateAt(day);
    const isMonth = date.getUTCDate() === 1;
    const isWeek = date.getUTCDay() === 1;
    if (scale !== 'week' && !isMonth && !isWeek) continue;
    if (scale === 'year' && !isMonth && (day - 4) % 14 !== 0) continue;
    const label = isMonth ? `${formats.month.format(date)}${date.getUTCMonth() === 0 ? ` ${date.getUTCFullYear()}` : ''}` : String(date.getUTCDate());
    ticks.push({ day, label, major: isMonth });
  }
  return ticks;
}

export function dependencyConflict(blocking, blocked) {
  const finish = blocking.target_date || blocking.start_date;
  const start = blocked.start_date || blocked.target_date;
  return Boolean(finish && start && finish > start);
}

export { badge as projectHealthIcon, status as projectStatusIcon };

export function projectRoadmap(data, projects, state, avatar, item) {
  const [unit, days] = roadmapScales[state.zoom];
  const start = state.pivot - Math.floor(days / 2);
  const end = start + days;
  const today = todayDay();
  const target = dayValue(item?.target_date);
  const within = day => day !== null && day >= start && day < end;
  const offset = day => Math.round((day - start) * unit);
  const ticks = timelineTicks(start, end, state.zoom);
  const marker = (day, kind) => within(day) ? `<span class="roadmap-marker ${kind}" data-roadmap-left="${offset(day)}"><span>${dayLabel(day)}</span></span>` : '';
  const rowsByProject = new Map(projects.map((project, row) => {
    const first = dayValue(project.start_date || project.target_date);
    const last = dayValue(project.target_date || project.start_date);
    const intersects = first !== null && last >= start && first < end;
    const left = intersects ? Math.max(first, start) : 0;
    const width = intersects ? Math.max(10, offset(Math.min(last + 1, end)) - offset(left)) : 0;
    return [project.id, { project, row, first, last, intersects, left, width }];
  }));
  const dependencies = data.projectDependencies.map(({ blocking_id, blocked_id }) => {
    const from = rowsByProject.get(blocking_id);
    const to = rowsByProject.get(blocked_id);
    if (!from?.intersects || !to?.intersects || !within(from.last) || !within(to.first)) return '';
    const x1 = offset(from.left) + from.width;
    const x2 = offset(to.left);
    const y1 = from.row * 68 + 39;
    const y2 = to.row * 68 + 39;
    const conflict = dependencyConflict(from.project, to.project);
    const label = `${from.project.name} blocks ${to.project.name}${conflict ? ' · Dates overlap' : ''}`;
    const jointX = Math.round((x1 + x2) / 2);
    const controlY = y1 + (y2 > y1 ? 22 : -46);
    const segment = (a, b, y) => `<i class="dependency-horizontal" data-roadmap-left="${Math.min(a, b)}" data-roadmap-width="${Math.abs(b - a)}" data-roadmap-top="${y}"></i>`;
    return `<div class="roadmap-dependency ${conflict ? 'conflict' : ''}">${segment(x1, jointX, y1)}${segment(jointX, x2, y2)}
      <i class="dependency-vertical" data-roadmap-left="${jointX}" data-roadmap-top="${Math.min(y1, y2)}" data-roadmap-height="${Math.abs(y1 - y2)}"></i>
      ${x1 < x2 ? `<i class="dependency-arrow" data-roadmap-left="${x2 - 5}" data-roadmap-top="${y2 - 2}"></i>` : ''}
      <button class="dependency-point" type="button" data-action="view-project-dependency" data-id="${blocking_id}" data-target="${blocked_id}" data-roadmap-left="${jointX}" data-roadmap-top="${controlY}" aria-label="${escape(label)}" title="${escape(label)}"></button></div>`;
  }).join('');
  return `<div class="roadmap-viewport" tabindex="0" aria-label="Project timeline" data-roadmap-key="${escape(state.id)}:${state.zoom}:${state.pivot}" data-roadmap-center="${offset(state.pivot)}" data-roadmap-unit="${unit}" data-roadmap-start="${start}" data-roadmap-end="${end}">
    <div class="roadmap-table" data-roadmap-width="${offset(end)}"><div class="roadmap-lines" aria-hidden="true">${ticks.filter(tick => tick.major || state.zoom === 'week').map(tick => `<i data-roadmap-left="${offset(tick.day)}"></i>`).join('')}${marker(today, 'today')}${marker(target, 'target')}</div>
      <div class="roadmap-row roadmap-header"><span class="roadmap-column-title">Projects</span><div class="roadmap-track">${ticks.map(tick => `<span class="roadmap-tick ${tick.major ? 'major' : ''}" data-roadmap-left="${offset(tick.day)}">${tick.label}</span>`).join('')}${marker(today, 'today')}${marker(target, 'target')}</div></div>
      <div class="roadmap-dependencies">${dependencies}</div>
      ${[...rowsByProject.values()].map(({ project, first, last, intersects, left, width }) => {
        const label = [dateLabel(project.start_date), dateLabel(project.target_date)].filter(Boolean).join(' – ');
        const futureStart = intersects && project.status !== 'Done' && last > today ? offset(Math.max(left, today)) - offset(left) : null;
        const editable = project.can_edit && !item?.archived_at;
        const handles = editable && first !== last && width >= 26
          ? `${within(first) ? '<b class="roadmap-grip start" data-roadmap-edge="start" aria-hidden="true"></b>' : ''}${within(last) ? '<b class="roadmap-grip end" data-roadmap-edge="end" aria-hidden="true"></b>' : ''}` : '';
        return `<div class="roadmap-row">${projectLabel(data, project, avatar)}<div class="roadmap-track">
          ${intersects ? `<a class="roadmap-bar ${first === last ? 'roadmap-point' : ''}" href="#projects/${project.id}" aria-label="${escape(project.name)} · ${escape(label)}" title="${escape(label)}" data-roadmap-left="${offset(left)}" data-roadmap-width="${width}" ${editable ? `data-roadmap-project="${project.id}"` : ''} draggable="false"><span>${escape(project.name)}</span>${futureStart !== null ? `<i data-roadmap-left="${futureStart}"></i>` : ''}${handles}</a>` : first === null ? `<p class="roadmap-unscheduled">${editable ? `<button class="text-button" type="button" data-action="edit-roadmap-dates" data-id="${project.id}">Set dates<span class="visually-hidden"> for ${escape(project.name)}</span></button>` : 'No dates set'}</p>` : ''}
          ${data.milestones.filter(milestone => milestone.project_id === project.id && within(dayValue(milestone.target_date))).map(milestone => `<span class="roadmap-milestone" role="img" aria-label="${escape(milestone.name)}" title="${escape(milestone.name)}" data-roadmap-left="${offset(dayValue(milestone.target_date))}">◆</span>`).join('')}
        </div></div>`;
      }).join('')}
    </div></div>`;
}

export function positionRoadmap(viewport, previous) {
  for (const item of viewport.querySelectorAll('[data-roadmap-left], [data-roadmap-width]')) {
    for (const property of ['Left', 'Width', 'Top', 'Height']) {
      const value = item.dataset[`roadmap${property}`];
      if (value !== undefined) item.style.setProperty(`--roadmap-${property.toLowerCase()}`, `${Number(value)}px`);
    }
  }
  if (previous?.key === viewport.dataset.roadmapKey) {
    viewport.scrollLeft = previous.left;
    viewport.scrollTop = previous.top;
  } else {
    viewport.scrollLeft = Number(viewport.dataset.roadmapCenter) - visibleRoadmapWidth(viewport) / 2;
  }
  roadmapResize.disconnect();
  roadmapSize = visibleRoadmapWidth(viewport);
  roadmapResize.observe(viewport);
}

export function disconnectRoadmap() {
  roadmapResize.disconnect();
  roadmapSize = undefined;
}

function visibleRoadmapWidth(viewport) {
  return viewport.clientWidth - viewport.querySelector('.roadmap-column-title').offsetWidth;
}
