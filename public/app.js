import { accountPage, escape, roleNames, settingsPage } from './accounts.js';
import { inboxRows, isSnoozed, isUnread, queueTabs, timestamp, triageRows } from './queues.js';
import { effortPoints, estimateOptions, estimateScales } from './estimation.js';
import { dayValue, dependencyConflict, disconnectRoadmap, initiativeDetail, initiativeDirectory, initiativeStatuses, isoDay, linkedProjects, positionRoadmap, roadmapScales, todayDay } from './initiatives.js';

const main = document.querySelector('#main');
const sidebar = document.querySelector('#sidebar');
const issueDialog = document.querySelector('#issue-dialog');
const formDialog = document.querySelector('#form-dialog');
const searchDialog = document.querySelector('#search-dialog');
const notice = document.querySelector('#notice');
const priorityNames = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];
const statusMarks = { triage: '◇', backlog: '◌', unstarted: '○', started: '◐', completed: '✓', canceled: '×' };
const workflowCategories = [{ id: 'backlog', name: 'Backlog' }, { id: 'unstarted', name: 'Unstarted' }, { id: 'started', name: 'Started' }, { id: 'completed', name: 'Completed' }, { id: 'canceled', name: 'Canceled' }];
const workflowColors = ['Default', 'Gray', 'Blue', 'Purple', 'Green', 'Gold', 'Rose'].map(name => ({ id: name.toLowerCase(), name }));
const statusOrder = ['triage', ...workflowCategories.map(category => category.id)];
const dueOptions = [
  { id: 'overdue', name: 'Overdue' }, { id: 'week', name: 'Due within 7 days' }, { id: 'none', name: 'No due date' },
];
const relationNames = { 'blocked-by': 'Blocked by', blocks: 'Blocks', related: 'Related' };
const dependencyOptions = [{ id: 'blocked', name: 'Blocked' }, { id: 'blocking', name: 'Blocking' }];
const displayProperties = { labels: 'Labels', estimate: 'Estimate', project: 'Project', assignee: 'Assignee', due: 'Due date' };
const selection = new Set();
const collapsedGroups = new Set();
const projectHealth = { on_track: { label: 'On track', color: 'green' }, at_risk: { label: 'At risk', color: 'gold' }, off_track: { label: 'Off track', color: 'rose' } };

let data;
let scope;
let tab;
let layout;
let filters;
let editing;
let dragged;
let scheduleDrag;
let draggedRoadmapLink;
let notifyTimer;
let writePending = false;
let mobileNavigation = false;
let settings;
let live;
let liveDirty = false;
let liveLoading = false;
let liveStatus = 'Connecting';
let queueTab = 'all';
let queueQuery = '';
let snoozeTimer;
let navigationPrefix = 0;
let relationPrefix = 0;
let showUpdateHistory = false;
let detailExpanded = false;
let viewSearchOpen = false;
let previewId;
let highlightedIssueId;
let selectionAnchor;
let rangeBase;
let initiativeFilter = 'All initiatives';
let roadmap = { id: '', layout: 'timeline', zoom: 'year', pivot: todayDay(), status: '' };
let darkTheme = localStorage.getItem('relay-theme') !== 'light';

function applyTheme() {
  document.documentElement.dataset.theme = darkTheme ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').content = darkTheme ? '#08080a' : '#f7f7f8';
}

applyTheme();

const get = (kind, id) => data[kind].find(item => item.id === id);
const activeStatus = status => ['unstarted', 'started'].includes(status.category);
const option = (value, label, selected = '') => `<option value="${escape(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${escape(label)}</option>`;
const options = (items, selected) => items.map(item => option(item.id, item.name, selected)).join('');
const placeholder = (label, items, selected) => option('', label, selected) + options(items, selected);
const sortStatuses = (a, b) => statusOrder.indexOf(a.category) - statusOrder.indexOf(b.category) || a.position - b.position;
const statusesFor = team => data.statuses.filter(status => status.team_id === team).sort(sortStatuses);
const statusLaneKey = status => JSON.stringify([status.category, status.name]);
const defaultStatusFor = team => get('teams', team)?.default_status_id || statusesFor(team).find(status => status.category === 'backlog')?.id;
const cyclesFor = team => data.cycles.filter(cycle => cycle.team_id === team);
const projectsFor = team => data.projects.filter(project => data.projectTeams.some(link => link.project_id === project.id && link.team_id === team));
const milestonesFor = project => data.milestones.filter(milestone => milestone.project_id === project);
const updatesFor = project => data.projectUpdates.filter(update => update.project_id === project);
const rolloverFor = cycle => data.cycleRollovers.find(rollover => rollover.cycle_id === cycle);
const assigneesFor = (team, current) => data.people.filter(person => data.assignable[team]?.includes(person.id) || person.id === current);
const labelsFor = issue => data.issueLabels.filter(link => link.issue_id === issue.id).map(link => get('labels', link.label_id));
const issueLink = (issue, target = scope || 'issues') => `#${target.split('/').map(encodeURIComponent).join('/')}?issue=${encodeURIComponent(issue.identifier)}`;
const aliasIds = issue => data.issueAliases.filter(alias => alias.issue_id === issue.id).map(alias => alias.identifier);
const hint = (label, value) => `<span class="key" aria-label="${escape(label)}">${escape(value)}</span>`;
const today = () => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const isOpen = issue => !['completed', 'canceled'].includes(get('statuses', issue.status_id).category);
const overdue = (issue, day) => issue.due_date && issue.due_date < day && isOpen(issue);
const awaitingTriage = issue => get('statuses', issue.status_id)?.category === 'triage';
const teamQueue = id => data.issues.filter(issue => issue.team_id === id && !issue.archived_at && awaitingTriage(issue));

async function api(path = '/api/workspace', method = 'GET', body) {
  const response = await fetch(path, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const payload = await response.json();
  if (!response.ok) throw Object.assign(new Error(payload.error || 'Request failed.'), { status: response.status });
  return payload;
}

function toast(message) {
  clearTimeout(notifyTimer);
  notice.textContent = message;
  notifyTimer = setTimeout(() => { notice.textContent = ''; }, 4000);
}

function currentRoute() {
  const [page, query] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  return { page: page || 'issues', issue: params.get('issue'), token: page === 'join' ? params.get('token') : null };
}

function updateRoute() {
  const route = currentRoute();
  const scopeChanged = route.page !== scope;
  if (scopeChanged) {
    scope = route.page;
    selection.clear();
    selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
    mobileNavigation = false;
    const config = savedView()?.config;
    tab = config?.tab || (scope === 'mine' ? 'assigned' : 'all');
    layout = config?.layout || (localStorage.getItem('relay-layout') === 'board' ? 'board' : 'list');
    filters = { ...config?.filters };
    queueTab = scope === 'inbox' ? 'all' : 'ready';
    queueQuery = '';
    showUpdateHistory = false;
    viewSearchOpen = Boolean(filters.query);
  }
  render();
  if (scopeChanged) {
    main.scrollTop = 0;
    window.scrollTo(0, 0);
  }
  if (scope === 'settings' && data.role === 'owner') refreshSettings();
}

function savedView() {
  const [page, id] = (scope || '').split('/');
  return page === 'views' && id ? get('views', id) : undefined;
}

const draftStorageKey = () => `relay-issue-drafts:${data.viewer}`;

function storedDrafts() {
  try {
    const entries = JSON.parse(localStorage.getItem(draftStorageKey()));
    return Array.isArray(entries) ? entries.filter(entry => entry?.id && entry.values?.team_id && Number.isFinite(Date.parse(entry.updated_at))) : [];
  } catch { return []; }
}

function drafts() {
  return storedDrafts().filter(draft => get('teams', draft.values.team_id));
}

function draftsPage() {
  const entries = drafts();
  if (!entries.length) return empty('No drafts', 'Saved issue drafts appear here on this browser.');
  return `<div class="settings-stack draft-list"><section class="settings-section" aria-label="Saved issue drafts"><ul class="settings-list">
    ${entries.map(draft => `<li><button type="button" class="draft-entry" data-action="open-draft" data-id="${escape(draft.id)}"><strong>${escape(draft.values.title || 'Untitled issue')}</strong>
    <span>${escape(get('teams', draft.values.team_id).name)} · ${dateLabel(draft.updated_at)}</span></button>
    <button type="button" class="button compact" data-action="remove-draft" data-id="${escape(draft.id)}">Delete draft</button></li>`).join('')}</ul></section></div>`;
}

function context() {
  const [page, id, section] = (savedView()?.config.scope || scope).split('/');
  return { page, id, section, item: get({ team: 'teams', triage: 'teams', initiatives: 'initiatives', projects: 'projects', cycles: 'cycles' }[page] || 'teams', id) };
}

function navLink(page, label, icon, extra = '', count = 0, accessibleLabel = label) {
  const selected = scope === page || page === 'initiatives' && scope.startsWith('initiatives/');
  return `<a class="nav-link ${selected ? 'selected' : ''}" href="#${page}" ${selected ? 'aria-current="page"' : ''}>
    <span class="nav-icon ${extra}" aria-hidden="true">${icon}</span><span class="nav-link-label" aria-label="${escape(accessibleLabel)}">${escape(label)}</span>${count ? `<span class="nav-count" aria-label="${count} pending">${count > 99 ? '99+' : count}</span>` : ''}</a>`;
}

const favoriteKinds = {
  issue: ['issues', '▤'], team: ['teams', '⚙'], initiative: ['initiatives', '◈'], project: ['projects', '◇'], cycle: ['cycles', '◷'], view: ['views', '▱'],
};

function isFavorite(kind, id) {
  return data.favorites.some(item => item.kind === kind && item.resource_id === id);
}

function favoriteControl(kind, id) {
  const selected = isFavorite(kind, id);
  return `<button type="button" class="icon-button favorite-toggle" data-action="toggle-favorite" data-kind="${kind}" data-id="${escape(id)}" aria-label="Favorite ${kind}" aria-pressed="${selected}" title="${selected ? 'Remove from favorites' : 'Add to favorites'}">${selected ? '★' : '☆'}</button>`;
}

function favoriteEntry({ kind, resource_id: id }) {
  const [collection, icon] = favoriteKinds[kind];
  const item = get(collection, id);
  const route = kind === 'issue' ? issueLink(item, item.archived_at ? 'archive' : 'issues').slice(1) : `${kind === 'team' ? 'team' : collection}/${id}`;
  const name = kind === 'issue' ? `${item.identifier} · ${item.title}` : item.name;
  return `<div class="favorite-entry">${navLink(route, name, icon)}<button type="button" class="icon-button favorite-remove" data-action="toggle-favorite" data-kind="${kind}" data-id="${escape(id)}" aria-label="Remove ${escape(name)} from favorites" title="Remove from favorites">×</button></div>`;
}

function avatar(person, className = '') {
  return person
    ? `<span class="avatar ${person.color} ${className}" title="${escape(person.name)}" aria-label="${escape(person.name)}">${escape(person.initials)}</span>`
    : `<span class="avatar vacant ${className}" title="Unassigned" aria-label="Unassigned">·</span>`;
}

function renderSidebar() {
  const person = get('people', data.viewer);
  const initials = data.workspace.name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase();
  sidebar.classList.toggle('mobile-open', mobileNavigation);
  sidebar.innerHTML = `
    <div class="workspace-identity"><a href="#issues" class="workspace-identity-link" title="${escape(data.workspace.name)}"><span class="workspace-initials" aria-hidden="true">${escape(initials)}</span><strong>${escape(data.workspace.name)}</strong></a>
      <button type="button" class="sidebar-control" data-action="workspace-search" aria-label="Search workspace" title="Search workspace"><span class="search-icon" aria-hidden="true"></span></button>
      ${data.teams.length ? '<button type="button" class="sidebar-control sidebar-create" data-action="sidebar-create" aria-label="New issue" title="New issue"><span aria-hidden="true">↗</span></button>' : ''}</div>
    <nav class="nav-stack" aria-label="Workspace">
      ${navLink('inbox', 'Inbox', '▣', '', data.inbox.filter(isUnread).length)}
      ${navLink('issues', 'All issues', '▤')}${navLink('mine', 'My issues', '◎')}
      ${drafts().length || scope === 'drafts' ? navLink('drafts', 'Drafts', '▱') : ''}
    </nav>
    <div class="nav-label">Workspace</div>
    <nav class="nav-stack" aria-label="Planning">
      ${data.role !== 'guest' ? navLink('initiatives', 'Initiatives', '◈') : ''}
      ${navLink('projects', 'Projects', '◇')}${navLink('cycles', 'Cycles', '◷')}
      ${navLink('views', 'Saved views', '▱')}
    </nav>
    ${data.favorites.length ? `<div class="nav-label">Favorites</div><nav class="nav-stack" aria-label="Favorites">${data.favorites.map(favoriteEntry).join('')}</nav>` : ''}
    <div class="nav-label">Your teams</div>
    <nav class="nav-stack" aria-label="Teams">${data.teams.map(team => `<div class="team-nav">${navLink(`team/${team.id}`, team.name, team.visibility === 'private' ? '◈' : '⚙', team.color)}${team.can_triage ? `<div class="team-nav-child">${navLink(`triage/${team.id}`, 'Triage', '◇', '', teamQueue(team.id).filter(issue => !isSnoozed(issue.triage_snoozed_until)).length, `${team.name} triage`)}</div>` : ''}</div>`).join('')}</nav>
    ${data.views.length ? `<div class="nav-label">Saved views</div><nav class="nav-stack" aria-label="Saved views">${data.views.map(view => navLink(`views/${view.id}`, view.name, '▱')).join('')}</nav>` : ''}
    <div class="sidebar-end">
      ${navLink('archive', 'Archive', '▣')}
      ${data.role === 'owner' ? navLink('settings', 'Workspace settings', '⚙') : ''}
      <div class="profile">${avatar(person)}<div><strong>${escape(person.name)}</strong><span>${roleNames[data.role]}</span></div>
        <button type="button" class="profile-sign-out theme-toggle" data-action="toggle-theme" aria-label="${darkTheme ? 'Use light theme' : 'Use dark theme'}" title="${darkTheme ? 'Use light theme' : 'Use dark theme'}">${darkTheme ? '☀' : '☾'}</button>
        <button type="button" class="profile-sign-out" data-action="sign-out" aria-label="Sign out" title="Sign out">↪</button></div>
    </div>`;
}

function render() {
  const focusedIssueId = document.activeElement?.dataset.issueLink;
  const previousViewport = main.querySelector('.roadmap-viewport');
  const previousRoadmap = previousViewport && { key: previousViewport.dataset.roadmapKey, left: previousViewport.scrollLeft, top: previousViewport.scrollTop };
  if (previousViewport) disconnectRoadmap();
  renderSidebar();
  const view = savedView();
  const { page, id, section, item } = context();
  const workflow = page === 'settings' && id && item;
  const labelSettings = page === 'settings' && id === 'labels';
  const templateSettings = page === 'settings' && id === 'templates';
  const settingsTeamId = (labelSettings || templateSettings) && scope.split('/')[2];
  const settingsTeam = settingsTeamId && get('teams', settingsTeamId);
  const title = page === 'triage' ? 'Triage' : labelSettings ? 'Issue labels' : templateSettings ? 'Issue templates' : workflow ? 'Team workflow' : view?.name || item?.name || ({ inbox: 'Inbox', issues: 'All issues', mine: 'My issues', drafts: 'Drafts', archive: 'Archive', initiatives: 'Initiatives', projects: 'Projects', cycles: 'Cycles', views: 'Saved views', settings: 'Workspace settings' })[page] || 'Workspace';
  const newAction = !id && !view && ['initiatives', 'projects', 'cycles'].includes(page) ? page.slice(0, -1) : 'issue';
  const canCreate = !['archive', 'settings'].includes(page) && (page !== 'initiatives' || !id) && (page !== 'triage' || item?.can_triage) && (newAction === 'issue' ? data.teams.length : data.role !== 'guest');
  const inlineTitle = !['projects', 'cycles', 'settings'].includes(page) && (page !== 'views' || Boolean(view));
  const kind = id ? ({ initiatives: 'Initiatives', projects: 'Projects', cycles: 'Cycles', triage: item?.name })[page] : '';
  const titleMarkup = inlineTitle ? `<h1>${escape(title)}</h1>` : `<strong>${escape(title)}</strong>`;
  const teamSuffix = page === 'team' && item && !view ? '<span class="breadcrumb-separator" aria-hidden="true">›</span><span>Issues</span>' : '';
  const favoriteKind = { team: 'team', initiatives: 'initiative', projects: 'project', cycles: 'cycle' }[page];
  const favorite = view ? favoriteControl('view', view.id) : favoriteKind && item ? favoriteControl(favoriteKind, item.id) : '';
  const initiativeActions = page === 'initiatives' && item ? `<button type="button" class="icon-button" data-action="copy-initiative" aria-label="Copy initiative link" title="Copy initiative link">↗</button>
    ${item.can_manage ? `<button type="button" class="icon-button" popovertarget="initiative-actions" aria-label="Initiative actions" title="Initiative actions">⋯</button>
    <div class="issue-actions-menu initiative-actions-menu" id="initiative-actions" popover><button type="button" class="button compact" data-action="edit-initiative">Edit initiative</button>
    <button type="button" class="button compact" data-action="archive-initiative">${item.archived_at ? 'Restore initiative' : 'Archive initiative'}</button></div>
    ${item.archived_at ? '' : '<button type="button" class="icon-button" data-action="manage-initiative-projects" aria-label="Manage initiative projects" title="Manage initiative projects">+</button>'}` : ''}` : '';
  main.innerHTML = `<header class="topbar">
      <button type="button" class="button mobile-menu" data-action="toggle-nav" aria-controls="sidebar" aria-expanded="${mobileNavigation}" aria-label="Workspace navigation">☰</button>
      <div class="breadcrumb">${page === 'team' && item && !view ? `<span class="team-header-icon ${item.color}" aria-hidden="true">⚙</span>` : ''}${kind ? `${page === 'initiatives' ? '<a href="#initiatives">Initiatives</a>' : `<span>${escape(kind)}</span>`}<span class="breadcrumb-separator" aria-hidden="true">›</span>` : ''}${titleMarkup}${teamSuffix}${favorite}</div>
      <span class="sync-status" id="sync-status" role="status" data-active="${liveStatus === 'Live'}">${liveStatus}</span>
      <button class="button search-button" data-action="search" aria-label="Search workspace"><span class="search-icon" aria-hidden="true"></span> <span>Search</span> <span class="shortcut">${hint('Control or Command K', /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K')}</span></button>
      ${canCreate ? `<button class="button new-resource" data-action="create-${newAction}"><span aria-hidden="true">+</span> New ${newAction}</button>` : ''}
      ${initiativeActions}
    </header><div class="workspace-content" id="page-content"></div>`;
  const pageContent = document.querySelector('#page-content');
  if (page === 'settings' && data.role === 'owner') {
    const back = '<a class="button" href="#settings">Workspace settings</a>';
    if (labelSettings && (!settingsTeamId || settingsTeam)) pageContent.innerHTML = heading(title, settingsTeam?.name || data.workspace.name, back) + labelsPage(settingsTeam);
    else if (templateSettings && (!settingsTeamId || settingsTeam)) pageContent.innerHTML = heading(title, settingsTeam?.name || data.workspace.name, back) + templatesPage(settingsTeam);
    else if (workflow) pageContent.innerHTML = heading(title, item.name, back) + workflowPage(item);
    else if (!id) {
      pageContent.innerHTML = heading(title) + '<div id="workspace-settings"></div>';
      showSettings();
    } else pageContent.innerHTML = empty('Team unavailable', 'The team may have been removed or your access may have changed.');
  } else if (page === 'inbox' && !id || page === 'triage' && item?.can_triage) {
    renderQueuePage(pageContent, title, item);
  } else if (page === 'drafts' && !id) {
    pageContent.innerHTML = draftsPage();
  } else if (page === 'initiatives' && data.role !== 'guest' && (!id || item)) {
    pageContent.classList.add('initiative-page');
    if (item && roadmap.id !== id) roadmap = { ...roadmap, id, pivot: todayDay(), status: '' };
    pageContent.innerHTML = item ? initiativeDetail(data, item, ['projects', 'activity'].includes(section) ? section : 'overview', roadmap, avatar) : initiativeDirectory(data, initiativeFilter, avatar);
    const viewport = main.querySelector('.roadmap-viewport');
    if (viewport) positionRoadmap(viewport, previousRoadmap);
  } else if (id && !item || !['issues', 'mine', 'archive', 'projects', 'cycles', 'views', 'team'].includes(page)) {
    pageContent.innerHTML = empty('Page unavailable', 'This workspace item may have been removed or your access may have changed.');
  } else if (!view && !id && page === 'projects') {
    pageContent.innerHTML = heading(title) + projectDirectory();
  } else if (!view && !id && page === 'cycles') {
    pageContent.innerHTML = heading(title) + cycleDirectory();
  } else if (!view && !id && page === 'views') {
    pageContent.innerHTML = heading(title) + viewDirectory();
  } else {
    renderIssuePage(pageContent, title, view);
  }
  renderDetail(currentRoute().issue);
  if (focusedIssueId && !issueDialog.open) visibleIssueLinks().find(link => link.dataset.issueLink === focusedIssueId)?.focus({ preventScroll: true });
  scheduleSnoozedItems();
}

function renderQueuePage(container, title, team) {
  const inbox = !team;
  container.classList.add('queue-page');
  container.innerHTML = `<section class="tracker queue-panel" aria-label="${title}">
    <header class="tracker-bar queue-toolbar"><div id="queue-tabs"></div>
      ${inbox ? '<button class="button compact" data-action="inbox-read-all">Mark all as read</button>' : ''}</header>
    <div class="filter-bar"><label class="filter-query"><span class="search-icon" aria-hidden="true"></span><span class="visually-hidden">Search ${title.toLowerCase()}</span><input id="queue-query" type="search" placeholder="Search ${title.toLowerCase()}…" maxlength="160" value="${escape(queueQuery)}"></label>
      <span id="queue-count" class="result-count" aria-live="polite"></span></div><div id="queue-results"></div></section>`;
  displayQueue();
}

function displayQueue() {
  const results = document.querySelector('#queue-results');
  if (!results) return;
  const { page, id } = context();
  const inbox = page === 'inbox';
  const issue = currentRoute().issue;
  const tabs = document.querySelector('#queue-tabs');
  let rows;
  if (inbox) {
    const unread = data.inbox.filter(isUnread);
    const snoozed = data.inbox.filter(item => isSnoozed(item.snoozed_until));
    const items = queueTab === 'snoozed' ? snoozed : queueTab === 'unread' ? unread : data.inbox.filter(item => !isSnoozed(item.snoozed_until));
    tabs.innerHTML = queueTabs([['all', 'All'], ['unread', 'Unread', unread.length], ['snoozed', 'Snoozed', snoozed.length]], queueTab);
    document.querySelector('[data-action="inbox-read-all"]').disabled = !unread.length;
    rows = inboxRows(items, queueQuery, id => get('issues', id), id => get('people', id), issue);
  } else {
    const queue = teamQueue(id);
    const ready = queue.filter(item => !isSnoozed(item.triage_snoozed_until));
    const snoozed = queue.filter(item => isSnoozed(item.triage_snoozed_until));
    const items = queueTab === 'snoozed' ? snoozed : ready;
    tabs.innerHTML = queueTabs([['ready', 'Ready to review', ready.length], ['snoozed', 'Snoozed', snoozed.length]], queueTab);
    rows = triageRows(items, queueQuery, issueLink, id => get('people', id), issue);
  }
  results.innerHTML = rows || empty(queueQuery ? 'No matches' : inbox ? 'You’re caught up' : 'Nothing to review',
    queueQuery ? 'Try a different title, issue ID, or keyword.' : inbox ? 'Issue updates will appear here.' : 'New requests will appear here when they’re ready for review.');
  const count = results.querySelectorAll('.queue-row').length;
  document.querySelector('#queue-count').textContent = inbox ? `${count} ${count === 1 ? 'notification' : 'notifications'}` : `${count} ${count === 1 ? 'issue' : 'issues'}`;
}

function scheduleSnoozedItems() {
  clearTimeout(snoozeTimer);
  if (!data) return;
  const current = Date.now();
  const deadlines = [...data.inbox.map(row => row.snoozed_until), ...data.issues.map(issue => issue.triage_snoozed_until)];
  const next = deadlines.reduce((earliest, time) => time > current && time < earliest ? time : earliest, Infinity);
  if (!Number.isFinite(next)) return;
  snoozeTimer = setTimeout(() => {
    if (!data) return;
    renderSidebar();
    displayQueue();
    scheduleSnoozedItems();
  }, Math.min(next - current + 10, 2_147_483_647));
}

function showSettings(message = 'Loading workspace settings…') {
  const container = document.querySelector('#workspace-settings');
  if (container) container.innerHTML = settings ? settingsPage(settings) : `<p class="muted">${escape(message)}</p>`;
}

async function refreshSettings() {
  const member = data.viewer;
  try {
    const updated = await api('/api/settings');
    if (data?.viewer !== member) return;
    settings = updated;
    showSettings();
  } catch (error) {
    if (error.status === 401) initialize();
    else if (data?.viewer === member) showSettings(error.message);
  }
}

function setLiveStatus(status) {
  liveStatus = status;
  const indicator = document.querySelector('#sync-status');
  if (indicator) {
    indicator.textContent = status;
    indicator.dataset.active = String(status === 'Live');
  }
}

function connectLive() {
  live?.close();
  setLiveStatus('Connecting');
  const connection = new EventSource('/api/events');
  live = connection;
  const refresh = () => {
    if (live !== connection) return;
    setLiveStatus('Live');
    liveDirty = true;
    refreshLive();
  };
  connection.addEventListener('ready', refresh);
  connection.addEventListener('workspace', refresh);
  connection.addEventListener('signed-out', () => { if (live === connection) initialize(); });
  connection.addEventListener('error', () => {
    if (live !== connection) return;
    setLiveStatus('Reconnecting');
    if (connection.readyState === EventSource.CLOSED) initialize();
  });
}

async function refreshLive() {
  if (!liveDirty || liveLoading || !data) return;
  liveDirty = false;
  liveLoading = true;
  const connection = live;
  let deferred = false;
  try {
    const updated = await api();
    if (live !== connection || !data) return;
    const lostAccess = data.teams.some(team => !updated.teams.some(current => current.id === team.id));
    const focused = document.activeElement;
    if (!lostAccess && (writePending || formDialog.open || searchDialog.open || dragged || scheduleDrag || document.querySelector('#inline-issue-form') || focused?.matches('input, textarea, select'))) {
      liveDirty = true;
      deferred = true;
      return;
    }
    if (lostAccess) {
      formDialog.close();
      searchDialog.close();
      filters = {};
      selection.clear();
      selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
    }
    const draft = !lostAccess && document.querySelector('#comment-input')?.value;
    const savedStatus = savedView()?.config.filters.status;
    data = updated;
    if (savedStatus && filters.status === savedStatus) filters.status = savedView()?.config.filters.status ?? filters.status;
    render();
    const comment = document.querySelector('#comment-input');
    if (comment && draft) comment.value = draft;
    if (scope === 'settings') await refreshSettings();
  } catch (error) {
    if (error.status === 401 && live === connection) initialize();
  } finally {
    liveLoading = false;
    if (liveDirty && !deferred) refreshLive();
  }
}

async function initialize() {
  clearTimeout(snoozeTimer);
  live?.close();
  live = null;
  liveDirty = false;
  try {
    const session = await api('/api/session');
    const route = currentRoute();
    if (!session.signedIn || route.page === 'join') {
      data = undefined;
      settings = undefined;
      scope = undefined;
      selection.clear();
      selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
      sidebar.innerHTML = '';
      for (const dialog of [issueDialog, formDialog, searchDialog]) {
        dialog.close();
        dialog.replaceChildren();
      }
      document.body.classList.add('account-screen');
      const mode = route.page === 'join' ? session.signedIn ? 'switch' : 'join' : session.needsSetup ? 'setup' : 'sign-in';
      main.innerHTML = accountPage(mode, session.workspace);
      return;
    }
    data = await api();
    document.body.classList.remove('account-screen');
    updateRoute();
    connectLive();
  } catch (error) {
    data = undefined;
    sidebar.innerHTML = '';
    main.innerHTML = empty('Couldn’t load Relay', error.message);
  }
}

function heading(title, detail = '', actions = '') {
  return `<section class="page-heading"><div><h1>${escape(title)}</h1>${detail ? `<p>${escape(detail)}</p>` : ''}</div>${actions}</section>`;
}

function empty(title, detail) {
  return `<div class="empty"><strong>${escape(title)}</strong><p>${escape(detail)}</p></div>`;
}

function countComplete(issues) {
  return issues.filter(issue => get('statuses', issue.status_id).category === 'completed').length;
}

function issueEffort(issues) {
  let total = 0;
  let completed = 0;
  for (const issue of issues) {
    const points = effortPoints(issue.estimate, get('teams', issue.team_id));
    total += points;
    if (get('statuses', issue.status_id).category === 'completed') completed += points;
  }
  return { total, completed };
}

function progress(issues, rollover, teamIds = []) {
  const complete = rollover?.completed ?? countComplete(issues);
  const total = rollover?.total ?? issues.length;
  const effort = rollover ? (rollover.effort_total != null ? { total: rollover.effort_total, completed: rollover.effort_completed } : null)
    : teamIds.some(id => get('teams', id)?.estimate_enabled) ? issueEffort(issues) : null;
  if (effort) return `<div class="progress" title="${complete} of ${total} issues done"><progress value="${effort.completed}" max="${effort.total || 1}" aria-label="Completed effort"></progress><span>${effort.completed} of ${effort.total} points done</span></div>`;
  return `<div class="progress"><progress value="${complete}" max="${total || 1}" aria-label="Completed issues"></progress><span>${complete} of ${total} done</span></div>`;
}

function summary(issues, compact = false) {
  const day = today();
  const open = issues.filter(isOpen).length;
  const underway = issues.filter(issue => get('statuses', issue.status_id).category === 'started').length;
  const metrics = [
    ['Open issues', open, '○', 'blue'], ['In progress', underway, '◐', 'gold'],
    ['Overdue', issues.filter(issue => overdue(issue, day)).length, '◷', 'rose'], ['Completed', countComplete(issues), '✓', 'green'],
  ];
  return `<dl class="summary ${compact ? 'compact-summary' : ''}">${metrics.map(([name, value, glyph, color]) => `<div class="metric"><span class="metric-icon ${color}" aria-hidden="true">${glyph}</span><div><dt>${name}</dt><dd>${value}</dd></div></div>`).join('')}</dl>`;
}

function dateLabel(value, long = false) {
  return value ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', ...(long ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(value)) : '';
}

function cycleState(cycle) {
  const day = new Date().toISOString().slice(0, 10);
  if (day < cycle.start_date) return 'Upcoming';
  return day <= cycle.end_date ? 'Current' : 'Past';
}

function projectDirectory() {
  return `<div class="directory">${data.projects.map(project => {
    const issues = data.issues.filter(issue => !issue.archived_at && issue.project_id === project.id);
    const latest = updatesFor(project.id)[0];
    return `<a href="#projects/${project.id}" class="directory-card">
      <div class="card-heading"><span class="project-icon ${project.color}" aria-hidden="true">◇</span><div class="project-badges">${latest ? healthBadge(latest.health) : ''}<span class="subtle-tag">${escape(project.status)}</span></div></div>
      <h2>${escape(project.name)}</h2><p>${escape(project.description)}</p>${progress(issues, null, data.projectTeams.filter(link => link.project_id === project.id).map(link => link.team_id))}
      <div class="card-foot">${avatar(get('people', project.lead_id))}<span>${project.target_date ? `Target ${dateLabel(project.target_date)}` : 'No target date'}</span></div></a>`;
  }).join('')}</div>`;
}

function healthBadge(status) {
  const health = projectHealth[status];
  return `<span class="tag ${health.color}">${health.label}</span>`;
}

function projectDependencies(project) {
  const links = data.projectDependencies.filter(link => link.blocking_id === project.id || link.blocked_id === project.id);
  const canAdd = project.can_edit && data.projects.some(other => other.can_edit && other.id !== project.id);
  if (!links.length && !canAdd) return '';
  return `<section class="settings-section project-dependencies" aria-labelledby="project-dependencies"><header><h2 id="project-dependencies">Dependencies</h2>
    ${canAdd ? '<button type="button" class="button compact" data-action="add-project-dependency">+ Add dependency</button>' : ''}</header>
    ${links.length ? links.map(link => {
      const blocking = get('projects', link.blocking_id);
      const blocked = get('projects', link.blocked_id);
      const outgoing = project.id === blocking.id;
      const related = outgoing ? blocked : blocking;
      return `<div class="project-dependency-row"><span class="muted">${outgoing ? 'Blocks' : 'Blocked by'}</span><a href="#projects/${related.id}">${escape(related.name)}</a>
        ${dependencyConflict(blocking, blocked) ? '<span class="dependency-conflict">Dates overlap</span>' : ''}
        ${blocking.can_edit && blocked.can_edit ? `<button class="text-button" type="button" data-action="view-project-dependency" data-id="${blocking.id}" data-target="${blocked.id}">Manage<span class="visually-hidden"> dependency with ${escape(related.name)}</span></button>` : ''}</div>`;
    }).join('') : '<p class="milestone-empty">No dependencies yet.</p>'}</section>`;
}

function projectUpdates(project) {
  const entries = updatesFor(project.id);
  const canPost = project.can_edit && (entries.length || !project.lead_id || project.lead_id === data.viewer || data.role === 'owner');
  const visible = showUpdateHistory ? entries : entries.slice(0, 1);
  return `<section class="settings-section project-updates" aria-labelledby="project-updates"><header><h2 id="project-updates">Project updates</h2>
    <div class="project-badges">${entries.length > 1 ? `<button class="button compact" data-action="update-history" aria-expanded="${showUpdateHistory}">${showUpdateHistory ? 'Latest only' : `History (${entries.length})`}</button>` : ''}
    ${canPost ? '<button class="button compact" data-action="new-project-update">+ Post update</button>' : ''}</div></header>
    ${visible.length ? visible.map(update => {
      const author = get('people', update.author_id);
      const editable = project.can_edit && (update.author_id === data.viewer || data.role === 'owner');
      return `<article class="project-update"><header class="project-update-head">
        ${avatar(author)}<strong>${escape(author.name)}</strong>${healthBadge(update.health)}<time datetime="${update.created_at}">${dateLabel(update.created_at, true)}</time>
        ${editable ? `<button class="text-button" data-action="edit-project-update" data-id="${update.id}">Edit update</button>` : ''}</header>
        <p>${escape(update.body)}</p></article>`;
    }).join('') : '<p class="milestone-empty">No updates yet.</p>'}</section>`;
}

function projectMilestones(project, issues) {
  const milestones = milestonesFor(project.id);
  return `<section class="settings-section project-milestones" aria-labelledby="project-milestones"><header><h2 id="project-milestones">Milestones</h2>
    ${project.can_edit ? '<button class="button compact" data-action="new-milestone">+ Add milestone</button>' : ''}</header>
    ${milestones.length ? `<ul class="settings-list">${milestones.map(milestone => {
      const linked = issues.filter(issue => issue.milestone_id === milestone.id);
      return `<li class="milestone-row"><div class="milestone-name"><button class="text-button" data-action="filter-milestone" data-id="${milestone.id}" aria-pressed="${filters.milestone === milestone.id}">${escape(milestone.name)}</button>
        ${milestone.description ? `<p>${escape(milestone.description)}</p>` : ''}</div>
        <span class="milestone-date">${milestone.target_date ? dateLabel(milestone.target_date, true) : 'No target date'}</span>${progress(linked)}
        ${project.can_edit ? `<div class="settings-actions"><button class="button compact" data-action="edit-milestone" data-id="${milestone.id}">Edit</button><button class="text-button" data-action="remove-milestone" data-id="${milestone.id}">Remove</button></div>` : ''}</li>`;
    }).join('')}</ul>` : `<p class="milestone-empty">${project.can_edit ? 'Add a milestone to group work and track a delivery date.' : 'This project has no milestones.'}</p>`}</section>`;
}

function cycleDirectory() {
  return data.teams.map(team => `<section class="directory-section"><h2>${escape(team.name)}</h2><div class="directory">${cyclesFor(team.id).map(cycle => {
    const issues = issuesInCycle(cycle.id);
    return `<a href="#cycles/${cycle.id}" class="directory-card cycle-card"><div class="card-heading"><span class="project-icon ${team.color}" aria-hidden="true">◷</span><span class="subtle-tag">${cycleState(cycle)}</span></div>
      <h3>${escape(cycle.name)}</h3><p>${dateLabel(cycle.start_date)} – ${dateLabel(cycle.end_date, true)}</p>${progress(issues, rolloverFor(cycle.id), [team.id])}${cycleCapacity(cycle, issues)}</a>`;
  }).join('')}</div></section>`).join('');
}

const issuesInCycle = id => data.issues.filter(issue => !issue.archived_at && issue.cycle_id === id);

function cycleCapacity(cycle, issues) {
  if (cycleState(cycle) !== 'Upcoming') return '';
  const estimated = Boolean(get('teams', cycle.team_id)?.estimate_enabled);
  const previous = cyclesFor(cycle.team_id).filter(item => cycleState(item) === 'Past').slice(0, 3);
  const history = previous.flatMap(item => {
    const recorded = rolloverFor(item.id);
    if (recorded) {
      const closed = estimated ? recorded.effort_completed : recorded.completed;
      return closed === null ? [] : [closed];
    }
    const priorIssues = issuesInCycle(item.id);
    return estimated ? [issueEffort(priorIssues).completed] : [countComplete(priorIssues)];
  });
  if (!history.length) return '';
  const capacity = Math.round(history.reduce((sum, amount) => sum + amount, 0) / history.length);
  const planned = estimated ? issueEffort(issues).total : issues.length;
  const unit = estimated ? 'points' : 'issues';
  return `<div class="cycle-capacity ${planned > capacity ? 'over-capacity' : ''}" title="Average completed ${unit} across ${history.length} previous ${history.length === 1 ? 'cycle' : 'cycles'}">
    <span>Capacity</span><span>${planned} / ${capacity} ${unit}</span></div>`;
}

function planningProgress() {
  const { page, item } = context();
  if (!item || savedView() || page === 'cycles' && rolloverFor(item.id)) return '';
  const teamIds = trackerTeamIds();
  const estimated = teamIds.some(teamId => get('teams', teamId)?.estimate_enabled);
  const issues = baseIssues();
  const capacity = page === 'cycles' ? cycleCapacity(item, issues) : '';
  return estimated || capacity ? `<section class="cycle-history" aria-label="Planning progress">${estimated ? progress(issues, null, teamIds) : ''}${capacity}</section>` : '';
}

function viewDirectory() {
  return data.views.length ? `<div class="directory">${data.views.map(view => `<a class="directory-card view-card" href="#views/${view.id}"><span class="project-icon green" aria-hidden="true">▱</span><h2>${escape(view.name)}</h2><p>${view.config.layout === 'board' ? 'Board' : 'List'}</p></a>`).join('')}</div>` : empty('No saved views', 'Filter an issue list and choose Save view to keep it here.');
}

function baseIssues() {
  const { page, id } = context();
  return data.issues.filter(issue => {
    if (page === 'archive') return issue.archived_at;
    if (issue.archived_at) return false;
    if (page === 'mine') {
      if (tab === 'subscribed') return data.subscriptions.includes(issue.id);
      return tab === 'created' ? issue.creator_id === data.viewer : issue.assignee_id === data.viewer;
    }
    if (page === 'team') return issue.team_id === id;
    if (page === 'projects') return issue.project_id === id;
    if (page === 'cycles') return issue.cycle_id === id;
    return true;
  });
}

function matchesSearch(issue, query, includeComments = false) {
  const comments = includeComments ? data.activity.filter(entry => entry.issue_id === issue.id && entry.kind === 'comment').map(entry => entry.body) : [];
  const searchable = [issue.identifier, ...aliasIds(issue), issue.title, issue.description, ...comments].join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(word => searchable.includes(word));
}

function openDependency(issue) {
  return !issue.archived_at && isOpen(issue);
}

function dependencies() {
  const issues = new Map(data.issues.map(issue => [issue.id, issue]));
  const result = { blocked: new Set(), blocking: new Set() };
  for (const relation of data.issueRelations) {
    if (relation.kind === 'blocks' && openDependency(issues.get(relation.source_id)) && openDependency(issues.get(relation.target_id))) {
      result.blocked.add(relation.target_id);
      result.blocking.add(relation.source_id);
    }
  }
  return result;
}

function shownIssues(issueDependencies = dependencies()) {
  const sort = filters.sort || 'priority';
  const day = today();
  const endOfWeek = new Date(Date.parse(day) + 7 * 86_400_000).toISOString().slice(0, 10);
  const selectedLabel = filters.label && get('labels', filters.label);
  const sharedLabelName = selectedLabel && !selectedLabel.archived_at && trackerTeamIds().length > 1 ? selectedLabel.name.toLowerCase() : null;
  return baseIssues().filter(issue => {
    const status = get('statuses', issue.status_id);
    return (tab !== 'active' || activeStatus(status))
      && (tab !== 'backlog' || status.category === 'backlog')
      && statusMatchesFilter(status)
      && (!filters.priority || (filters.priority === 'high' ? [1, 2].includes(issue.priority) : issue.priority === Number(filters.priority)))
      && (!filters.assignee || (issue.assignee_id || 'none') === filters.assignee)
      && (!filters.label || labelsFor(issue).some(label => label.id === filters.label || sharedLabelName && !label.archived_at && label.name.toLowerCase() === sharedLabelName))
      && (!filters.project || issue.project_id === filters.project)
      && (!filters.milestone || issue.milestone_id === filters.milestone)
      && (!filters.cycle || issue.cycle_id === filters.cycle)
      && (!filters.template || issue.template_id === filters.template)
      && (!filters.estimate || get('teams', issue.team_id)?.estimate_enabled &&
        (filters.estimate === 'none' ? issue.estimate === null : issue.estimate === Number(filters.estimate)))
      && (!filters.dependency || issueDependencies[filters.dependency].has(issue.id))
      && (filters.due !== 'overdue' || overdue(issue, day))
      && (filters.due !== 'week' || isOpen(issue) && issue.due_date >= day && issue.due_date <= endOfWeek)
      && (filters.due !== 'none' || !issue.due_date)
      && (!filters.query || matchesSearch(issue, filters.query));
  }).sort((a, b) => {
    if (sort === 'updated') return b.updated_at.localeCompare(a.updated_at);
    if (sort === 'newest') return b.created_at.localeCompare(a.created_at);
    if (sort === 'title') return a.title.localeCompare(b.title);
    if (sort === 'due') return (a.due_date || '9999').localeCompare(b.due_date || '9999') || a.title.localeCompare(b.title);
    return (a.priority || 5) - (b.priority || 5) || b.updated_at.localeCompare(a.updated_at);
  });
}

function trackerTeamIds() {
  const { page, id, item } = context();
  return page === 'team' ? [id] : page === 'cycles' && item ? [item.team_id]
    : page === 'projects' ? data.projectTeams.filter(link => link.project_id === id).map(link => link.team_id) : data.teams.map(team => team.id);
}

function statusMatchesFilter(status) {
  return !filters.status || status.name === filters.status || `id:${status.id}` === filters.status;
}

function lanes() {
  const teamIds = trackerTeamIds();
  const relevant = data.statuses.filter(status => teamIds.includes(status.team_id) && (status.category !== 'triage' || get('teams', status.team_id)?.triage_enabled));
  return [...new Map(relevant.map(status => [statusLaneKey(status), status])).values()].sort(sortStatuses);
}

function renderIssuePage(container, title, view) {
  const { page, id, item } = context();
  if (filters.status && trackerTeamIds().length === 1) {
    const status = lanes().find(statusMatchesFilter);
    filters.status = status ? `id:${status.id}` : '';
  }
  const issues = baseIssues();
  const subtitle = item?.description || (page === 'cycles' && item ? `${get('teams', item.team_id).name} · ${dateLabel(item.start_date)} – ${dateLabel(item.end_date, true)}` : '');
  const tabs = page === 'mine' ? [['assigned', 'Assigned'], ['created', 'Created'], ['subscribed', 'Subscribed']]
    : page === 'archive' ? [] : [['active', 'Active'], ['backlog', 'Backlog'], ['all', 'All issues']];
  const canEdit = page === 'projects' ? item?.can_edit : page === 'cycles' && data.role !== 'guest';
  const edit = !view && id && canEdit ? `<button class="button" data-action="edit-${page.slice(0, -1)}">Edit ${page.slice(0, -1)}</button>` : '';
  const metadata = !view && id && page === 'projects' ? `<div class="planning-details"><span class="subtle-tag">${escape(item.status)}</span>
    <span>${avatar(get('people', item.lead_id))} ${escape(get('people', item.lead_id)?.name || 'No lead')}</span>
    <span>${item.target_date ? `Target ${dateLabel(item.target_date, true)}` : 'No target date'}</span>
    ${data.projectTeams.filter(link => link.project_id === id).map(link => `<span class="tag blue">${escape(get('teams', link.team_id).name)}</span>`).join('')}</div>` : '';
  const milestones = !view && page === 'projects' && item ? projectMilestones(item, issues) : '';
  const updates = !view && page === 'projects' && item ? projectUpdates(item) : '';
  const dependencies = !view && page === 'projects' && item ? projectDependencies(item) : '';
  const rollover = !view && page === 'cycles' && item && rolloverFor(item.id);
  const cycleHistory = rollover ? `<section class="cycle-history" aria-label="Cycle results">${progress(issues, rollover)}<span>${rollover.carried} carried to <a href="#cycles/${rollover.next_cycle_id}">${escape(get('cycles', rollover.next_cycle_id)?.name || 'the next cycle')}</a>${rollover.effort_carried === null ? '' : ` · ${rollover.effort_carried} points`}</span></section>` : '';
  const workList = !['projects', 'cycles'].includes(page);
  container.classList.toggle('work-list-page', workList);
  const overview = page === 'archive' ? '' : summary(issues, workList);
  const pageHeader = workList ? '' : `${heading(title, subtitle, edit)}${metadata}<div id="planning-progress"></div>${cycleHistory || overview}`;
  container.innerHTML = `${pageHeader}${updates}${milestones}${dependencies}
    <section class="tracker" aria-label="Issue tracker">
      <div class="tracker-bar">
        <div class="tabs" aria-label="Issue scope">${tabs.map(([value, label]) => `<button data-tab="${value}" class="tab ${tab === value ? 'current' : ''}" aria-pressed="${tab === value}">${label}</button>`).join('')}</div>
        <div class="tracker-actions">
          ${view ? `<button class="button compact" data-action="delete-view">Remove view</button>` : ''}
          ${view ? '<button class="button compact" data-action="save-view">Update view</button>' : ''}
          <button type="button" class="view-control" data-action="find-in-view" aria-label="Find in view" aria-expanded="${viewSearchOpen}" aria-controls="issue-search-bar" title="Find in view"><span class="search-icon" aria-hidden="true"></span></button>
          <button type="button" class="view-control" popovertarget="property-filters" aria-label="Filters" title="Filters"><span class="filter-glyph" aria-hidden="true"></span><span id="filter-count" class="count-badge" hidden></span></button>
          <section class="toolbar-popover" id="property-filters" popover aria-label="Issue filters"><div class="popover-header"><strong>Filters</strong><button data-action="clear-filters" class="text-button" id="clear-filters">Clear all</button></div>
            <div class="filter-fields">${Object.entries(filterDefinitions()).map(([key, [name, items]]) => filterField(key, name, items, 'Any')).join('')}</div></section>
          <button type="button" class="view-control" popovertarget="display-options" aria-label="Display" title="Display"><span class="display-glyph" aria-hidden="true"></span></button>
          <section class="toolbar-popover" id="display-options" popover aria-label="Display options"><div class="popover-header"><strong>Display</strong></div><div class="filter-fields">
            <div class="segmented" aria-label="Layout"><button title="List layout" aria-pressed="${layout === 'list'}" data-layout="list"><span aria-hidden="true">▤</span> List</button><button title="Board layout" aria-pressed="${layout === 'board'}" data-layout="board"><span aria-hidden="true">▥</span> Board</button></div>
            ${filterField('group', 'Group by', [{ id: 'assignee', name: 'Assignee' }, { id: 'priority', name: 'Priority' }, { id: 'team', name: 'Team' }, { id: 'none', name: 'None' }], 'Status')}
            ${filterField('sort', 'Sort by', [{ id: 'updated', name: 'Recently updated' }, { id: 'newest', name: 'Newest' }, { id: 'title', name: 'Title' }, { id: 'due', name: 'Due date' }], 'Priority')}
            ${displayFields()}
            ${workList ? overview : ''}
            ${!view ? '<button class="button compact" data-action="save-view">Save view</button>' : ''}
          </div></section>
          <button type="button" class="view-control" data-action="toggle-preview" aria-label="Preview issue" aria-expanded="false" aria-controls="issue-preview" title="Preview issue (Space)"><span class="preview-glyph" aria-hidden="true"></span></button>
        </div>
      </div>
      <div class="filter-bar" id="issue-search-bar" ${viewSearchOpen ? '' : 'hidden'}>
        <label class="filter-query"><span class="search-icon" aria-hidden="true"></span><span class="visually-hidden">Find in view</span><input id="issue-query" type="search" placeholder="Find in view…" maxlength="160" value="${escape(filters.query || '')}"></label>
        <span class="result-count" id="result-count" aria-live="polite"></span>
      </div>
      <div id="active-filters" class="active-filters" hidden></div>
      <div class="tracker-content"><div id="issue-results"></div><aside class="issue-preview" id="issue-preview" aria-label="Issue preview" hidden></aside></div>
      <div id="bulk-actions" class="bulk-actions" role="group" aria-label="Selected issue actions" hidden><label class="result-selection" hidden><input id="select-all" type="checkbox"><span class="visually-hidden">Select all matching issues</span></label><div class="bulk-controls"></div></div>
    </section>`;
  renderResults();
}

function displayPreferences() {
  try {
    return JSON.parse(localStorage.getItem(`relay-display:${data.viewer}:${scope}`)) || {};
  } catch { return {}; }
}

function displayFields() {
  const fields = displayPreferences();
  const properties = Object.entries(displayProperties).filter(([key]) => key !== 'estimate' || trackerTeamIds().some(id => get('teams', id)?.estimate_enabled));
  return `<fieldset class="display-fields"><legend>Properties</legend>${properties.map(([key, name]) => `<label>${name}<input type="checkbox" data-display="${key}" ${fields[key] === false ? '' : 'checked'}></label>`).join('')}</fieldset>
    <label class="display-empty">Show empty groups<input type="checkbox" data-display="empty" ${(fields.empty ?? layout === 'board') ? 'checked' : ''}></label>`;
}

function filterDefinitions() {
  const teams = trackerTeamIds();
  const singleTeam = teams.length === 1;
  const statusOptions = [...new Map(lanes().map(status => {
    const id = singleTeam ? `id:${status.id}` : status.name;
    return [id, { id, name: status.name }];
  })).values()];
  const specificStatus = !singleTeam && filters.status?.startsWith('id:') && get('statuses', filters.status.slice(3));
  if (specificStatus) statusOptions.push({ id: filters.status, name: `${specificStatus.name} · ${get('teams', specificStatus.team_id).name}` });
  const labelOptions = new Map();
  const labels = data.labels.filter(label => !label.team_id || teams.includes(label.team_id));
  for (const label of labels) {
    const key = singleTeam || label.archived_at ? `id:${label.id}` : `name:${label.name.toLowerCase()}`;
    if (!labelOptions.has(key) || label.id === filters.label) {
      const sharedName = labels.some(other => other.id !== label.id && other.name.toLowerCase() === label.name.toLowerCase());
      const suffix = singleTeam && sharedName ? ` · ${label.team_id ? get('teams', label.team_id).name : 'Workspace'}` : '';
      labelOptions.set(key, { id: label.id, name: `${label.name}${suffix}${label.archived_at ? ' (archived)' : ''}` });
    }
  }
  const estimatedTeams = teams.map(id => get('teams', id)).filter(team => team?.estimate_enabled);
  const teamSet = new Set(estimatedTeams.map(team => team.id));
  const estimates = new Set(estimatedTeams.flatMap(team => estimateOptions(team).map(option => option.id)));
  for (const issue of data.issues) if (teamSet.has(issue.team_id) && issue.estimate !== null) estimates.add(issue.estimate);
  if (filters.estimate && filters.estimate !== 'none') estimates.add(Number(filters.estimate));
  return {
    status: ['Status', statusOptions],
    priority: ['Priority', [{ id: 'high', name: 'Urgent or high' }, ...priorityNames.map((name, id) => ({ name, id }))]],
    assignee: ['Assignee', [{ id: 'none', name: 'Unassigned' }, ...data.people]],
    label: ['Label', [...labelOptions.values()]], project: ['Project', data.projects],
    milestone: ['Milestone', data.milestones.filter(item => context().page !== 'projects' || !context().id || item.project_id === context().id)
      .map(item => ({ ...item, name: `${get('projects', item.project_id).name} · ${item.name}` }))],
    cycle: ['Cycle', data.cycles.map(cycle => ({ ...cycle, name: `${get('teams', cycle.team_id).code} · ${cycle.name}` }))],
    ...(data.issueTemplates.length || filters.template ? { template: ['Template', data.issueTemplates.map(template => ({
      id: template.id, name: `${template.name}${template.team_id ? ` · ${get('teams', template.team_id).code}` : ''}${template.archived_at ? ' (archived)' : ''}`,
    }))] } : {}),
    ...(estimatedTeams.length || filters.estimate ? { estimate: ['Estimate', [{ id: 'none', name: 'No estimate' }, ...[...estimates].sort((a, b) => a - b).map(id => ({ id, name: pointLabel(id) }))]] } : {}),
    due: ['Due date', dueOptions],
    dependency: ['Dependency', dependencyOptions],
  };
}

function filterField(key, name, items, fallback) {
  return `<label><span>${name}</span><select data-filter="${key}" class="filter-select">${placeholder(fallback, items, filters[key] || '')}</select></label>`;
}

function renderFilterChips() {
  for (const button of document.querySelectorAll('[data-action="filter-milestone"]')) {
    button.setAttribute('aria-pressed', String(button.dataset.id === filters.milestone));
  }
  const active = Object.entries(filterDefinitions()).filter(([key]) => filters[key]);
  const count = document.querySelector('#filter-count');
  const chips = document.querySelector('#active-filters');
  count.hidden = !active.length;
  count.textContent = active.length;
  chips.hidden = !active.length;
  chips.innerHTML = active.map(([key, [name, items]]) => {
    const value = items.find(item => String(item.id) === filters[key])?.name || filters[key];
    return `<button class="filter-chip" data-action="remove-filter" data-key="${key}" aria-label="Remove ${escape(name.toLowerCase())} filter"><span>${name}</span> ${escape(value)} <span aria-hidden="true">×</span></button>`;
  }).join('');
  document.querySelector('#clear-filters').hidden = !active.length && !filters.query;
}

function groupedIssues(issues) {
  const group = filters.group || 'status';
  if (group === 'none') return [{ key: 'all', name: 'Issues', issues }];
  if (group === 'status') {
    const exactStatus = filters.status?.startsWith('id:') && get('statuses', filters.status.slice(3));
    const filterName = exactStatus?.name || filters.status;
    const groups = lanes().filter(status => (!filters.status || filterName === status.name)
      && (tab !== 'active' || activeStatus(status)) && (tab !== 'backlog' || status.category === 'backlog'));
    if (layout === 'list' && tab === 'all') {
      const rank = ['triage', 'started', 'unstarted', 'backlog', 'completed', 'canceled'];
      groups.sort((a, b) => rank.indexOf(a.category) - rank.indexOf(b.category) || a.position - b.position);
    }
    return groups.map(status => {
      const key = statusLaneKey(status);
      const duplicateName = groups.some(other => other !== status && other.name === status.name);
      const name = duplicateName ? `${status.name} · ${workflowCategories.find(category => category.id === status.category)?.name}` : status.name;
      return { key, name, category: status.category, icon: statusIcon(status), issues: issues.filter(issue => statusLaneKey(get('statuses', issue.status_id)) === key) };
    });
  }
  if (group === 'assignee') {
    return [...data.people, { id: 'none', name: 'Unassigned' }].filter(person => !filters.assignee || person.id === filters.assignee)
      .map(person => ({ key: person.id, name: person.name, icon: avatar(get('people', person.id)), issues: issues.filter(issue => (issue.assignee_id || 'none') === person.id) }));
  }
  if (group === 'priority') {
    return [1, 2, 3, 4, 0].filter(priority => !filters.priority || filters.priority === String(priority) || filters.priority === 'high' && priority <= 2 && priority > 0)
      .map(priority => ({ key: String(priority), name: priorityNames[priority], icon: priorityIcon(priority), issues: issues.filter(issue => issue.priority === priority) }));
  }
  return data.teams.map(team => ({ key: team.id, name: team.name, issues: issues.filter(issue => issue.team_id === team.id) }));
}

function renderSelection(issues, redraw = false) {
  const bulk = document.querySelector('#bulk-actions');
  const selectAll = document.querySelector('#select-all');
  const chosen = issues.filter(issue => selection.has(issue.id));
  if (selectAll) {
    selectAll.closest('label').hidden = !chosen.length;
    selectAll.checked = Boolean(issues.length && chosen.length === issues.length);
    selectAll.indeterminate = chosen.length > 0 && chosen.length < issues.length;
  }
  if (redraw) {
    for (const checkbox of document.querySelectorAll('input[data-select-issue]')) {
      checkbox.checked = selection.has(checkbox.value);
      checkbox.closest('.issue-row, .board-item').classList.toggle('row-selected', checkbox.checked);
    }
  }
  bulk.hidden = !chosen.length;
  if (!chosen.length) return;
  const statuses = lanes().filter(status => status.category !== 'triage' && chosen.every(issue => !awaitingTriage(issue)
    && statusesFor(issue.team_id).some(candidate => statusLaneKey(candidate) === statusLaneKey(status))));
  const assignees = data.people.filter(person => chosen.every(issue => data.assignable[issue.team_id]?.includes(person.id)));
  const archive = context().page === 'archive';
  bulk.querySelector('.bulk-controls').innerHTML = `<strong role="status">${chosen.length} selected</strong>${archive ? '' : `
    ${statuses.length ? `<select data-bulk="status" aria-label="Change status of selected issues">${placeholder('Status', statuses.map(status => ({ id: status.name, name: status.name })))}</select>` : ''}
    <select data-bulk="priority" aria-label="Change priority of selected issues">${placeholder('Priority', priorityNames.map((name, id) => ({ id, name })))}</select>
    <select data-bulk="assignee_id" aria-label="Assign selected issues">${placeholder('Assignee', [{ id: 'none', name: 'Unassigned' }, ...assignees])}</select>`}
    <button class="button compact" data-action="bulk-archive">${archive ? 'Restore' : 'Archive'}</button>
    <button class="text-button" data-action="clear-selection">Clear selection</button>`;
}

function renderResults() {
  const results = document.querySelector('#issue-results');
  if (!results) return;
  const planning = document.querySelector('#planning-progress');
  if (planning) planning.innerHTML = planningProgress();
  const issueDependencies = dependencies();
  const issues = shownIssues(issueDependencies);
  const visible = new Set(issues.map(issue => issue.id));
  for (const id of selection) if (!visible.has(id)) selection.delete(id);
  if (selectionAnchor && !visible.has(selectionAnchor)) selectionAnchor = rangeBase = undefined;
  if (rangeBase) for (const id of rangeBase) if (!visible.has(id)) rangeBase.delete(id);
  renderFilterChips();
  document.querySelector('#result-count').textContent = `${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`;
  const board = layout === 'board';
  const display = displayPreferences();
  for (const key of Object.keys(displayProperties)) results.classList.toggle(`hide-${key}`, display[key] === false);
  const showEmpty = display.empty ?? board;
  if (!issues.length && !showEmpty) {
    results.innerHTML = empty('No issues found', context().page === 'archive' ? 'Archived issues will appear here.' : 'Adjust your filters or create a new issue.');
    renderSelection(issues);
    renderPreview();
    return;
  }
  const groups = groupedIssues(issues).filter(group => showEmpty || group.issues.length);
  const groupType = filters.group || 'status';
  const canDrop = board && !['team', 'none'].includes(groupType);
  if (!groups.length) results.innerHTML = empty('No matching groups', 'Adjust your filters to show issues.');
  else results.innerHTML = `<div class="${board ? 'board' : 'issue-list'}" data-grouping="${groupType}">${groups.map(group => {
      const collapsed = !board && collapsedGroups.has(JSON.stringify([scope, groupType, group.key]));
      const groupHeader = board ? `<h2>${escape(group.name)}</h2><span class="lane-count">${group.issues.length}</span>`
        : `<h2><button type="button" class="lane-toggle" data-action="toggle-group" data-key="${escape(group.key)}" aria-expanded="${!collapsed}"><span aria-hidden="true" class="lane-chevron"></span>${group.icon || ''}<span>${escape(group.name)}</span><span class="lane-count">${group.issues.length}</span></button></h2>`;
      const add = groupType === 'status' && group.category !== 'triage' && context().page !== 'archive' && data.teams.length;
      return `<section class="lane ${board ? 'board-lane' : ''}" ${canDrop ? `data-lane="${escape(group.key)}"` : ''}>
        ${groupType === 'none' && !board ? '' : `<div class="lane-title">${board ? group.icon || '' : ''}${groupHeader}${add ? `<button type="button" class="lane-add" data-action="add-to-group" data-key="${escape(group.key)}" aria-label="Add issue to ${escape(group.name)}" title="Add issue">+</button>` : ''}</div>`}
        <div class="lane-issues" ${collapsed ? 'hidden' : ''}>${group.issues.map(issue => {
          const blocked = issueDependencies.blocked.has(issue.id);
          return board ? boardCard(issue, canDrop, blocked) : issueRow(issue, blocked);
        }).join('')}${!group.issues.length ? '<p class="empty-lane">No issues</p>' : ''}</div></section>`;
    }).join('')}</div>`;
  renderSelection(issues);
  renderPreview();
}

function visibleIssueLinks() {
  return [...main.querySelectorAll('[data-issue-link]')].filter(link => !link.closest('[hidden]'));
}

function renderPreview() {
  const preview = main.querySelector('#issue-preview');
  if (!preview) return;
  const toggle = main.querySelector('[data-action="toggle-preview"]');
  const links = visibleIssueLinks();
  const index = links.findIndex(link => link.dataset.issueLink === previewId);
  const issue = index < 0 ? undefined : get('issues', previewId);
  if (!issue) previewId = undefined;
  preview.hidden = !issue;
  toggle.disabled = !links.length;
  toggle.setAttribute('aria-expanded', String(Boolean(issue)));
  for (const link of links) link.classList.toggle('issue-previewed', Boolean(issue) && link === links[index]);
  if (!issue) { preview.replaceChildren(); return; }
  const status = get('statuses', issue.status_id);
  const project = get('projects', issue.project_id);
  const assignee = get('people', issue.assignee_id);
  preview.innerHTML = `<header class="preview-header"><span class="issue-id">${escape(issue.identifier)}</span><div class="preview-actions">
    <button type="button" class="icon-button" data-action="step-preview" data-step="-1" aria-label="Previous issue" ${index === 0 ? 'disabled' : ''}>↑</button>
    <button type="button" class="icon-button" data-action="step-preview" data-step="1" aria-label="Next issue" ${index === links.length - 1 ? 'disabled' : ''}>↓</button>
    <button type="button" class="icon-button" data-action="close-preview" aria-label="Close preview">×</button></div></header>
    <div class="preview-content"><h2 id="preview-title" tabindex="-1">${escape(issue.title)}</h2>
      <div class="preview-meta"><span>${statusIcon(status)} ${escape(status.name)}</span><span>${avatar(assignee)} ${escape(assignee?.name || 'Unassigned')}</span></div>
      ${project || issue.due_date ? `<div class="preview-meta">${project ? `<span>${escape(project.name)}</span>` : ''}${issue.due_date ? `<span>Due ${dateLabel(issue.due_date, true)}</span>` : ''}</div>` : ''}
      <div class="preview-meta">${issueLabels(issue)}${estimateBadge(issue)}</div>
      <p class="preview-description ${issue.description ? '' : 'muted'}">${escape(issue.description || 'No description')}</p></div>
    <footer class="preview-footer"><a class="button compact" href="${issueLink(issue)}">Open issue <span aria-hidden="true">↗</span></a></footer>`;
}

function selectIssueRange(link, anchor) {
  const ids = visibleIssueLinks().map(row => row.dataset.issueLink);
  const target = ids.indexOf(link.dataset.issueLink);
  if (target === -1) return;
  if (!ids.includes(selectionAnchor)) selectionAnchor = anchor?.dataset.issueLink || ids[target];
  if (!rangeBase) rangeBase = new Set(selection);
  const from = ids.indexOf(selectionAnchor);
  selection.clear();
  for (const id of rangeBase) selection.add(id);
  for (const id of ids.slice(Math.min(from, target), Math.max(from, target) + 1)) selection.add(id);
  renderSelection(shownIssues(), true);
}

function clearIssueSelection() {
  selection.clear();
  selectionAnchor = rangeBase = undefined;
  renderSelection(shownIssues(), true);
}

function statusIcon(status) {
  const description = status.description || status.name;
  return `<span aria-hidden="true" class="status-mark ${status.category}" data-color="${escape(status.color)}" title="${escape(description)}">${statusMarks[status.category]}</span>`;
}

function priorityIcon(priority) {
  const label = priorityNames[priority];
  const mark = priority === 1
    ? '<span class="priority-alert" aria-hidden="true">!</span>'
    : '<span class="priority-bars" aria-hidden="true"><i></i><i></i><i></i></span>';
  return `<span class="priority priority-${priority}" role="img" title="${label}" aria-label="${label}">${mark}</span>`;
}

function issueLabels(issue) {
  return labelsFor(issue).map(label => `<span class="tag ${label.color}" title="${escape(label.description || label.name)}">${escape(label.name)}</span>`).join('');
}

function blockedMark(blocked) {
  return blocked ? '<span class="blocked-mark" role="img" title="Blocked by another issue" aria-label="Blocked by another issue">⚑</span>' : '';
}

function issueRow(issue, blocked) {
  const label = dateLabel(issue.due_date);
  const project = get('projects', issue.project_id);
  return `<div class="issue-row ${selection.has(issue.id) ? 'row-selected' : ''}"><span class="row-leading">${selectionCheckbox(issue)}${priorityIcon(issue.priority)}</span>
    <a class="issue-link" data-issue-link="${issue.id}" href="${issueLink(issue)}"><span class="issue-id">${escape(issue.identifier)}</span><span class="issue-name">${statusIcon(get('statuses', issue.status_id))}${blockedMark(blocked)}<span title="${escape(issue.title)}">${escape(issue.title)}</span></span><span class="row-labels">${issueLabels(issue)}${estimateBadge(issue)}</span></a>
    <div class="row-properties"><span class="row-project">${project ? `<span class="project-pill">${escape(project.name)}</span>` : ''}</span><span class="row-owner">${rowAssignee(issue)}</span>
    <span class="row-due ${overdue(issue, today()) ? 'overdue' : ''}">${label}</span></div></div>`;
}

function rowAssignee(issue) {
  const person = get('people', issue.assignee_id);
  if (issue.archived_at) return avatar(person);
  return `<label class="row-assignee" title="${escape(person?.name || 'Unassigned')}"><span aria-hidden="true">${avatar(person)}</span>
    <select data-row-assignee="${issue.id}" aria-label="Assign ${escape(issue.identifier)}">${placeholder('Unassigned', assigneesFor(issue.team_id, issue.assignee_id), issue.assignee_id)}</select></label>`;
}

function selectionCheckbox(issue) {
  return `<input class="issue-check" type="checkbox" data-select-issue value="${issue.id}" aria-label="Select ${escape(issue.identifier)}" ${selection.has(issue.id) ? 'checked' : ''}>`;
}

function showViewSearch(open) {
  const bar = document.querySelector('#issue-search-bar');
  if (!bar) return;
  const toggle = document.querySelector('[data-action="find-in-view"]');
  viewSearchOpen = open;
  bar.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (open) document.querySelector('#issue-query').focus();
  else {
    filters.query = '';
    document.querySelector('#issue-query').value = '';
    renderResults();
    toggle.focus();
  }
}

function boardCard(issue, canDrag, blocked) {
  const project = get('projects', issue.project_id);
  const due = dateLabel(issue.due_date);
  return `<div class="board-item ${selection.has(issue.id) ? 'row-selected' : ''}">${selectionCheckbox(issue)}<a class="board-card" data-issue-link="${issue.id}" href="${issueLink(issue)}" ${canDrag && !issue.archived_at ? `draggable="true" data-drag="${issue.id}"` : ''}>
    <div class="board-meta"><span class="issue-id">${escape(issue.identifier)} ${blockedMark(blocked)}</span>${priorityIcon(issue.priority)}</div>
    <strong>${escape(issue.title)}</strong><div class="board-meta"><div>${issueLabels(issue)}${estimateBadge(issue)}${project ? `<span class="project-pill">${escape(project.name)}</span>` : ''}${due ? `<span class="board-due ${overdue(issue, today()) ? 'overdue' : ''}">${due}</span>` : ''}</div><span class="row-owner">${avatar(get('people', issue.assignee_id))}</span></div></a></div>`;
}

function renderDetail(identifier) {
  if (!identifier) {
    if (issueDialog.open) issueDialog.close();
    issueDialog.replaceChildren();
    detailExpanded = false;
    return;
  }
  if (previewId) { previewId = undefined; renderPreview(); }
  const issue = findVisibleIssue(identifier);
  if (issue && issue.identifier !== identifier) history.replaceState(null, '', issueLink(issue));
  issueDialog.classList.toggle('issue-expanded', detailExpanded);
  const close = '<button class="icon-button" data-action="close-issue" aria-label="Close issue">×</button>';
  if (!issue) {
    issueDialog.innerHTML = `<header class="detail-header"><span>Issue</span>${close}</header><div class="detail-body"><h2 id="issue-title">Issue not found</h2></div>`;
  } else {
    rememberIssue(issue);
    const team = get('teams', issue.team_id);
    const status = get('statuses', issue.status_id);
    const project = get('projects', issue.project_id);
    const milestone = get('milestones', issue.milestone_id);
    const cycle = get('cycles', issue.cycle_id);
    const template = get('issueTemplates', issue.template_id);
    const parent = get('issues', issue.parent_id);
    const duplicate = get('issues', issue.duplicate_of_id);
    const children = data.issues.filter(item => item.parent_id === issue.id && !item.archived_at);
    const assignee = get('people', issue.assignee_id);
    const activities = data.activity.filter(entry => entry.issue_id === issue.id);
    const archiveAction = issue.archived_at ? 'Restore issue' : 'Archive issue';
    const subscribed = data.subscriptions.includes(issue.id);
    const canMove = !issue.archived_at && data.role !== 'guest' && data.teams.some(item => item.id !== issue.team_id);
    issueDialog.innerHTML = `<header class="detail-header"><div class="issue-path"><span>${escape(team.name)}</span><span aria-hidden="true">/</span><strong>${escape(issue.identifier)}</strong>${favoriteControl('issue', issue.id)}</div><div class="detail-header-actions">
      <button class="button compact expand-issue" data-action="expand-issue" aria-pressed="${detailExpanded}">${detailExpanded ? 'Exit focus' : 'Focus view'}</button>
      <button class="icon-button issue-menu-button" popovertarget="issue-actions" aria-label="Issue actions" title="Issue actions">⋯</button>
      <div id="issue-actions" class="issue-actions-menu" popover aria-label="Issue actions">
        <button class="button compact" data-action="copy-issue">Copy link</button>
        ${issue.archived_at ? '' : '<button class="button compact" data-action="add-relation">Add relationship</button>'}
        ${canMove ? '<button class="button compact" data-action="move-issue">Move to team</button>' : ''}</div>${close}</div></header>
      <div class="detail-body">
        <div class="detail-title"><div class="title-content" id="title-content"><h2 id="issue-title">${issue.archived_at ? escape(issue.title) : `<button class="editable-text editable-title" data-action="edit-title" title="Edit title">${escape(issue.title)}</button>`}</h2></div>${issue.archived_at ? '<span class="subtle-tag">Archived</span>' : '<button class="button compact" data-action="edit-issue">Edit issue</button>'}</div>
        ${parent ? `<a class="relation" href="${issueLink(parent)}">Parent · ${escape(parent.identifier)} ${escape(parent.title)}</a>` : ''}
        ${duplicate ? `<a class="relation duplicate-relation" href="${issueLink(duplicate)}">Duplicate of ${escape(duplicate.identifier)} · ${escape(duplicate.title)}</a>` : ''}
        ${awaitingTriage(issue) && !issue.archived_at ? triageActions(issue, team) : ''}
        <div class="detail-grid">
          <section class="detail-properties" aria-label="Issue properties"><h3>Properties</h3><dl class="properties">
            ${detailProperty(issue, 'status_id', 'Status', statusesFor(team.id).filter(item => item.category !== 'triage'), null, `${statusIcon(status)} ${escape(status.name)}`)}
            ${detailProperty(issue, 'priority', 'Priority', priorityNames.map((name, id) => ({ name, id })), null, `${priorityIcon(issue.priority)} ${priorityNames[issue.priority]}`)}
            ${team.estimate_enabled ? detailProperty(issue, 'estimate', 'Estimate', issueEstimateOptions(team, issue.estimate), 'No estimate', issue.estimate === null ? 'No estimate' : pointLabel(issue.estimate)) : ''}
            ${detailProperty(issue, 'assignee_id', 'Assignee', assigneesFor(team.id, issue.assignee_id), 'Unassigned', `${avatar(assignee)} ${escape(assignee?.name || 'Unassigned')}`)}
            ${detailProperty(issue, 'project_id', 'Project', projectsFor(team.id), 'No project', project ? `<a href="#projects/${project.id}">${escape(project.name)}</a>` : 'No project')}
            ${project ? detailProperty(issue, 'milestone_id', 'Milestone', milestonesFor(project.id), 'No milestone', escape(milestone?.name || 'No milestone')) : ''}
            ${detailProperty(issue, 'cycle_id', 'Cycle', cyclesFor(team.id), 'No cycle', cycle ? `<a href="#cycles/${cycle.id}">${escape(cycle.name)}</a>` : 'No cycle')}
            <div><dt>Due date</dt><dd>${issue.archived_at ? dateLabel(issue.due_date, true) || 'No due date' : `<input type="date" aria-label="Due date" data-property="due_date" value="${issue.due_date || ''}">`}</dd></div>
            ${template ? `<div><dt>Template</dt><dd>${escape(template.name)}</dd></div>` : ''}
            ${labelsFor(issue).length ? `<div><dt>Labels</dt><dd>${issueLabels(issue)}</dd></div>` : ''}
          </dl>${issueRelations(issue)}<p class="form-error" id="property-error" role="alert"></p><button class="button compact archive-action" data-action="archive-issue">${archiveAction}</button></section>
          <div class="detail-main">
            <h3>Description</h3><div id="description-content" class="issue-description ${issue.description ? '' : 'muted'}">${issue.archived_at ? escape(issue.description || 'No description') : `<button class="editable-text" data-action="edit-description" title="Edit description">${escape(issue.description || 'Add a description')}</button>`}</div>
            ${children.length || !issue.archived_at ? `<section class="detail-section"><div class="detail-section-heading"><h3>Sub-issues ${children.length ? `<span class="lane-count">${children.length}</span>` : ''}</h3>${issue.archived_at ? '' : '<button class="text-button" data-action="create-child">+ Add sub-issue</button>'}</div>${children.map(child => `<a class="sub-issue" href="${issueLink(child)}">${statusIcon(get('statuses', child.status_id))}<span class="issue-id">${escape(child.identifier)}</span>${escape(child.title)}</a>`).join('')}</section>` : ''}
            <section class="detail-section"><div class="detail-section-heading"><h3>Activity</h3><button class="button compact" data-action="issue-subscription" aria-pressed="${subscribed}">${subscribed ? 'Unsubscribe' : 'Subscribe'}</button></div>
              <ol class="activity">${activities.map(entry => {
                const author = get('people', entry.actor_id);
                return `<li>${avatar(author)}<div><strong>${escape(author.name)}</strong> ${entry.kind === 'event' ? `<span>${escape(entry.body)}</span>` : ''}<time datetime="${entry.created_at}">${dateLabel(entry.created_at)}</time>${entry.kind === 'comment' ? `<p>${escape(entry.body)}</p>` : ''}</div></li>`;
              }).join('')}</ol>
              ${issue.archived_at ? '' : `<form id="comment-form"><label class="visually-hidden" for="comment-input">Comment</label><textarea id="comment-input" name="body" rows="3" maxlength="5000" required placeholder="Write a comment…"></textarea><div class="detail-section-heading"><p class="form-error" role="alert"></p><button type="submit" class="button">Post comment</button></div></form>`}
            </section>
          </div>
        </div>
      </div>`;
  }
  if (!issueDialog.open) issueDialog.showModal();
}

function issueRelations(issue) {
  const groups = { 'blocked-by': [], blocks: [], related: [] };
  for (const relation of data.issueRelations) {
    const outgoing = relation.source_id === issue.id;
    if (!outgoing && relation.target_id !== issue.id) continue;
    const other = get('issues', outgoing ? relation.target_id : relation.source_id);
    const blocker = outgoing ? issue : other;
    const kind = relation.kind === 'blocks' && openDependency(blocker) ? outgoing ? 'blocks' : 'blocked-by' : 'related';
    groups[kind].push(`<li><a class="sub-issue" href="${issueLink(other)}">${statusIcon(get('statuses', other.status_id))}<span class="issue-id">${escape(other.identifier)}</span><span class="relation-title" title="${escape(other.title)}">${escape(other.title)}</span></a>
      ${issue.archived_at ? '' : `<button type="button" class="icon-button" data-action="remove-relation" data-id="${relation.id}" aria-label="Remove relationship with ${escape(other.identifier)}" title="Remove relationship">×</button>`}</li>`);
  }
  const content = Object.entries(groups).filter(([, links]) => links.length).map(([kind, links]) => `<h4 class="relation-kind ${kind}">${relationNames[kind]}</h4><ul>${links.join('')}</ul>`).join('');
  if (!content && issue.archived_at) return '';
  return `<section class="detail-section issue-relations" aria-labelledby="issue-relations-title"><div class="detail-section-heading"><h3 id="issue-relations-title">Relationships</h3>
    ${issue.archived_at ? '' : '<button class="text-button" data-action="add-relation" aria-label="Add relationship">+ Add</button>'}</div>${content}</section>`;
}

function triageActions(issue, team) {
  const snoozed = isSnoozed(issue.triage_snoozed_until);
  return `<section class="triage-actions" aria-label="Triage review"><div><strong>${snoozed ? 'Snoozed in triage' : 'Awaiting triage'}</strong>
    ${snoozed ? `<span>Returns ${escape(timestamp(issue.triage_snoozed_until))}</span>` : ''}</div>
    ${team.can_triage ? `<div class="queue-actions">
      <button class="button compact primary" data-action="triage-accept" title="Accept issue (1)">Accept</button>
      <button class="button compact" data-action="triage-decline" title="Decline issue (2)">Decline</button>
      <button class="button compact" data-action="triage-duplicate" title="Mark duplicate (3)">Mark duplicate</button>
      <button class="button compact" data-action="${snoozed ? 'triage-unsnooze' : 'triage-snooze'}" title="${snoozed ? 'Unsnooze issue' : 'Snooze issue (H)'}">${snoozed ? 'Unsnooze' : 'Snooze'}</button>
    </div>` : ''}</section>`;
}

function recentIssues() {
  try {
    const recent = JSON.parse(localStorage.getItem('relay-recent-issues') || '[]');
    if (Array.isArray(recent)) return recent.filter(id => typeof id === 'string');
  } catch { /* A preference can be cleared without changing workspace data. */ }
  return [];
}

function rememberIssue(issue) {
  localStorage.setItem('relay-recent-issues', JSON.stringify([issue.id, ...recentIssues().filter(id => id !== issue.id)].slice(0, 12)));
}

function detailProperty(issue, key, label, items, fallback, archived) {
  const selected = issue[key] ?? '';
  const choices = fallback === null ? options(items, selected) : placeholder(fallback, items, selected);
  const shortcut = key === 'status_id' ? `<span class="detail-status">${statusIcon(get('statuses', issue.status_id))}</span>` : '';
  return `<div><dt>${label}</dt><dd>${issue.archived_at || key === 'status_id' && awaitingTriage(issue) ? archived : `${shortcut}<select data-property="${key}" aria-label="${label}">${choices}</select>`}</dd></div>`;
}

function refreshDetail(issue) {
  const draft = document.querySelector('#comment-input')?.value;
  renderDetail(issue.identifier);
  if (draft && document.querySelector('#comment-input')) document.querySelector('#comment-input').value = draft;
}

function inlineIssueForm(issue, property) {
  if (!issue || issue.archived_at || document.querySelector('#inline-issue-form')) return;
  const name = property === 'title' ? 'Title' : 'Description';
  const editor = property === 'title'
    ? input('value', name, issue.title, 'text', 'required maxlength="200"')
    : textArea('value', name, issue.description);
  document.querySelector(`#${property}-content`).innerHTML = `<form id="inline-issue-form" data-property="${property}" data-version="${escape(issue.updated_at)}">
    ${property === 'title' ? '<h2 id="issue-title" class="visually-hidden">Edit issue title</h2>' : ''}${editor}<p class="form-error" role="alert"></p>
    <div class="inline-actions"><button type="button" class="button compact" data-action="cancel-inline">Cancel</button><button type="submit" class="button compact primary">Save</button></div></form>`;
  const form = document.querySelector('#inline-issue-form');
  form.elements.value.focus();
  if (property === 'title') form.elements.value.select();
}

function openedIssue() {
  return findVisibleIssue(currentRoute().issue);
}

function findVisibleIssue(identifier) {
  if (!identifier) return undefined;
  const key = identifier.toLowerCase();
  const alias = data.issueAliases.find(item => item.identifier.toLowerCase() === key);
  return data.issues.find(issue => issue.identifier.toLowerCase() === key || issue.id === alias?.issue_id);
}

function closeIssue() {
  if (!currentRoute().issue) return;
  const id = openedIssue()?.id;
  history.replaceState(null, '', `#${scope}`);
  renderDetail(null);
  displayQueue();
  if (id) visibleIssueLinks().find(link => link.dataset.issueLink === id)?.focus({ preventScroll: true });
}

function field(name, label, items, selected, fallback, required = false) {
  return `<label class="form-field"><span class="field-name">${label}</span><select name="${name}" ${required ? 'required' : ''}>
    ${fallback === null ? options(items, selected) : placeholder(fallback, items, selected)}</select></label>`;
}

function input(name, label, value = '', type = 'text', constraints = '') {
  return `<label class="form-field">${label}<input name="${name}" type="${type}" value="${escape(value)}" ${constraints}></label>`;
}

function textArea(name, label, value = '', max = 20_000) {
  return `<label class="form-field">${label}<textarea name="${name}" rows="4" maxlength="${max}">${escape(value)}</textarea></label>`;
}

function checklist(name, label, items, checked) {
  return `<fieldset class="checklist"><legend>${label}</legend><div>${items.map(item => `<label><input type="checkbox" name="${name}" value="${escape(item.id)}" ${checked.includes(item.id) ? 'checked' : ''}><span>${escape(item.name)}</span></label>`).join('')}</div></fieldset>`;
}

function draftValues(form) {
  const values = new FormData(form);
  const body = Object.fromEntries(values);
  delete body.create_more;
  return { ...body, label_ids: values.getAll('label_ids') };
}

function restoredDraft({ values }) {
  const team = get('teams', values.team_id);
  const draft = { ...values };
  if (!team.triage_enabled || !team.can_triage) delete draft.intake;
  if (!statusesFor(team.id).some(status => status.id === draft.status_id)) delete draft.status_id;
  if (!projectsFor(team.id).some(project => project.id === draft.project_id)) {
    delete draft.project_id;
    delete draft.milestone_id;
  }
  if (!data.issues.some(issue => issue.id === draft.parent_id && issue.team_id === team.id && !issue.archived_at)) delete draft.parent_id;
  draft.label_ids = (draft.label_ids || []).filter(id => {
    const label = get('labels', id);
    return label && !label.archived_at && (!label.team_id || label.team_id === team.id);
  });
  const estimate = draft.estimate === '' ? null : Number(draft.estimate);
  draft.estimate = estimateOptions(team).some(option => option.id === estimate) ? estimate : null;
  return draft;
}

function removeDraft(id) {
  localStorage.setItem(draftStorageKey(), JSON.stringify(storedDrafts().filter(draft => draft.id !== id)));
}

function saveIssueDraft() {
  const form = formDialog.querySelector('#editor-form');
  if (!form || !formDialog.classList.contains('issue-composer') || writePending) return;
  const values = draftValues(form);
  const id = editing.draftId || crypto.randomUUID();
  const saved = { id, values, updated_at: new Date().toISOString() };
  try {
    localStorage.setItem(draftStorageKey(), JSON.stringify([saved, ...storedDrafts().filter(draft => draft.id !== id)]));
  } catch {
    form.querySelector('.form-footer .form-error').textContent = 'This browser could not save the draft.';
    form.querySelector('.composer-dismiss').hidden = true;
    return;
  }
  formDialog.close();
  if (scope === 'drafts') render();
  else renderSidebar();
  toast('Draft saved');
}

function dismissForm() {
  if (writePending) return;
  const form = formDialog.querySelector('#editor-form');
  if (formDialog.classList.contains('issue-composer') && form && JSON.stringify(draftValues(form)) !== editing.baseline) {
    const prompt = form.querySelector('.composer-dismiss');
    prompt.hidden = false;
    prompt.querySelector('button').focus();
    return;
  }
  formDialog.close();
  formDialog.replaceChildren();
}

function issueForm(existing = null, parent = null, groupStatus = null, pickTemplate = false, saved = null) {
  if (!data.teams.length) return;
  const { page, item } = context();
  const projectTeams = page === 'projects' && item ? data.projectTeams.filter(link => link.project_id === item.id).map(link => link.team_id) : [];
  const suggestedTeam = parent?.team_id || (['team', 'triage'].includes(page) ? item?.id : page === 'cycles' ? item?.team_id : null);
  const groupTeam = groupStatus && data.teams.find(team => (!projectTeams.length || projectTeams.includes(team.id))
    && statusesFor(team.id).some(status => statusLaneKey(status) === groupStatus))?.id;
  const draft = existing || (saved && restoredDraft(saved)) || {
    team_id: suggestedTeam || groupTeam || projectTeams[0] || data.teams[0].id,
    project_id: parent?.project_id || (page === 'projects' ? item?.id : null),
    milestone_id: parent?.milestone_id || (page === 'projects' ? filters.milestone : null),
    cycle_id: page === 'cycles' ? item?.id : null,
    parent_id: parent?.id,
    assignee_id: page === 'mine' && tab === 'assigned' ? data.viewer : null,
  };
  if (!existing && groupStatus) draft.status_id = statusesFor(draft.team_id).find(status => statusLaneKey(status) === groupStatus)?.id;
  const triageRequest = saved ? Boolean(draft.intake) : !existing && !parent && page === 'triage' && item?.can_triage;
  const title = existing ? 'Edit issue' : parent ? 'New sub-issue' : triageRequest ? 'Submit to triage' : 'New issue';
  const team = get('teams', draft.team_id);
  const teamField = existing || parent || triageRequest
    ? `<div class="form-field"><span class="field-name">Team</span><span class="form-static">${escape(team.name)}</span><input type="hidden" name="team_id" value="${escape(team.id)}"></div>`
    : field('team_id', 'Team', data.teams, draft.team_id, null, true);
  const primaryFields = `<div id="status-field">${statusField(draft.team_id, draft.status_id, !existing, triageRequest)}</div>
    ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), draft.priority ?? 0, null)}
    <div id="assignee-field">${field('assignee_id', 'Assignee', assigneesFor(draft.team_id, draft.assignee_id), draft.assignee_id, 'Unassigned')}</div>
    <div id="project-field">${projectField(draft.team_id, draft.project_id)}</div>
    <div id="estimate-field" ${team.estimate_enabled ? '' : 'hidden'}>${issueEstimateField(draft.team_id, draft.estimate ?? null)}</div>
    <div id="cycle-field">${cycleField(draft.team_id, draft.cycle_id)}</div>`;
  const extraFields = `<div id="milestone-field">${milestoneField(draft.project_id, draft.milestone_id)}</div>
    <div id="parent-field">${parentField(draft.team_id, draft.parent_id, existing?.id)}</div>${input('due_date', 'Due date', draft.due_date ?? '', 'date')}`;
  const labels = issueLabelField(draft.team_id, existing ? labelsFor(existing).map(label => label.id) : draft.label_ids || []);
  if (!existing) {
    const contextFields = `<div class="issue-composer-context">${teamField}<div id="issue-template-field">${issueTemplateField(draft.team_id, draft.template_id)}</div></div>`;
    openIssueComposer(title, contextFields, `<div class="composer-writing">
      <label><span class="visually-hidden">Title</span><input name="title" value="${escape(draft.title)}" placeholder="Issue title" maxlength="200" required autofocus></label>
      <label><span class="visually-hidden">Description</span><textarea name="description" placeholder="Add description…" rows="3" maxlength="20000">${escape(draft.description)}</textarea></label></div>
      <div class="composer-properties">${primaryFields}<details class="composer-labels"><summary>Labels</summary><div id="issue-label-field">${labels}</div></details>
      <details class="composer-more"><summary aria-label="More properties" title="More properties">⋯</summary><div class="composer-extra form-grid">${extraFields}</div></details></div>
      ${triageRequest ? '<input type="hidden" name="intake" value="true">' : ''}`, triageRequest ? 'Submit issue' : 'Create issue', saved?.id);
    const form = document.querySelector('#editor-form');
    if (!saved) applyDefaultIssueTemplate(form, draft.team_id, Boolean(groupStatus || parent));
    if (pickTemplate) form.elements.template_id?.focus();
    updateComposerProperties(form);
    editing.baseline = JSON.stringify(draftValues(form));
    return;
  }
  openForm(title, 'issue', `
    <input type="hidden" name="if_updated_at" value="${escape(existing.updated_at)}">
    ${input('title', 'Title', draft.title, 'text', 'required maxlength="200" autofocus')}
    ${textArea('description', 'Description', draft.description)}
    <div class="form-grid">${teamField}${primaryFields}${extraFields}</div><div id="issue-label-field">${labels}</div>`, 'Save changes', existing.id);
}

function templatesFor(teamId) {
  return data.issueTemplates.filter(template => !template.archived_at && (!template.team_id || template.team_id === teamId))
    .map(template => ({ id: template.id, name: `${template.name} · ${template.team_id ? 'Team' : 'Workspace'}` }));
}

function issueTemplateField(teamId, selected = '') {
  const templates = templatesFor(teamId);
  return templates.length ? field('template_id', 'Template', templates, selected, 'Template') : '';
}

function restoreTemplateFields(form) {
  const previous = editing.template;
  const changed = new Set();
  if (!previous) return changed;
  for (const [name, { before, value }] of Object.entries(previous.fields)) {
    const control = form.elements[name];
    if (control?.value === value) control.value = before;
    else changed.add(name);
  }
  const selected = new FormData(form).getAll('label_ids').filter(id => !previous.addedLabels.includes(id));
  document.querySelector('#issue-label-field').innerHTML = issueLabelField(form.elements.team_id.value, selected);
  if (previous.fields.project_id && !changed.has('project_id')) {
    document.querySelector('#milestone-field').innerHTML = milestoneField(form.elements.project_id.value, previous.milestone);
  }
  editing.template = undefined;
  return changed;
}

function applyIssueTemplate(form, templateId, keepContext = false) {
  const changed = restoreTemplateFields(form);
  const template = get('issueTemplates', templateId);
  if (!template) return;
  const fields = {};
  const milestone = form.elements.milestone_id?.value;
  const currentLabels = new FormData(form).getAll('label_ids');
  const teamId = form.elements.team_id.value;
  for (const [name, value] of Object.entries(template.config)) {
    if (name === 'label_ids' || value === null || value === '' || changed.has(name)) continue;
    const control = form.elements[name];
    if (!control || ['title', 'description'].includes(name) && control.value) continue;
    if (keepContext && ['status_id', 'project_id'].includes(name) && control.value) continue;
    if (control instanceof HTMLSelectElement && ![...control.options].some(option => option.value === String(value))) continue;
    fields[name] = { before: control.value, value: String(value) };
    control.value = String(value);
  }
  if (fields.project_id) document.querySelector('#milestone-field').innerHTML = milestoneField(form.elements.project_id.value, milestone);
  const addedLabels = template.config.label_ids.filter(id => !currentLabels.includes(id));
  const activeLabels = data.labels.filter(label => !label.archived_at && (!label.team_id || label.team_id === teamId)).map(label => label.id);
  const availableLabels = addedLabels.filter(id => activeLabels.includes(id));
  document.querySelector('#issue-label-field').innerHTML = issueLabelField(teamId, [...currentLabels, ...availableLabels]);
  editing.template = { fields, addedLabels: availableLabels, milestone };
}

function applyDefaultIssueTemplate(form, teamId, keepContext = false) {
  const selector = form.elements.template_id;
  if (!selector) return;
  const team = get('teams', teamId);
  const audience = form.elements.intake || !team.is_team_member ? 'intake' : 'member';
  const templateId = data.issueTemplateDefaults.find(entry => entry.team_id === teamId && entry.audience === audience)?.template_id;
  if (templateId && [...selector.options].some(option => option.value === templateId)) {
    selector.value = templateId;
    applyIssueTemplate(form, templateId, keepContext);
  }
}

function statusField(teamId, selected, creating = false, intake = false) {
  const team = get('teams', teamId);
  const pending = get('statuses', selected)?.category === 'triage';
  if (pending || intake || creating && team?.triage_enabled && !team.can_triage) {
    return '<div class="form-field"><span class="field-name">Status</span><span class="form-static">Triage</span></div>';
  }
  const statuses = statusesFor(teamId).filter(item => item.category !== 'triage');
  return field('status_id', 'Status', statuses, selected ?? defaultStatusFor(teamId), null, true);
}

const pointLabel = value => `${value} ${value === 1 ? 'point' : 'points'}`;

function issueEstimateOptions(team, selected) {
  const options = estimateOptions(team);
  if (selected !== null && !options.some(option => option.id === selected)) options.push({ id: selected, name: `${pointLabel(selected)} (previous scale)` });
  return options;
}

function issueEstimateField(teamId, selected) {
  const team = get('teams', teamId);
  return team?.estimate_enabled ? field('estimate', 'Estimate', issueEstimateOptions(team, selected), selected ?? '', 'No estimate') : '';
}

function estimateBadge(issue) {
  const team = get('teams', issue.team_id);
  if (!team?.estimate_enabled || issue.estimate === null) return '';
  const option = estimateOptions(team).find(item => item.id === issue.estimate);
  const description = pointLabel(issue.estimate);
  const label = team.estimate_scale === 'sizes' && option && issue.estimate > 0 ? option.name : `${issue.estimate} pt`;
  return `<span class="estimate-pill" title="${description}">${label}</span>`;
}

function projectField(team, selected) {
  return field('project_id', 'Project', projectsFor(team), selected, 'No project');
}

function issueLabelField(teamId, selected) {
  const labels = data.labels.filter(label => (!label.team_id || label.team_id === teamId) && (!label.archived_at || selected.includes(label.id)));
  if (!labels.length) return '';
  return checklist('label_ids', 'Labels', labels.map(label => {
    const sharedName = labels.some(other => other.id !== label.id && other.name.toLowerCase() === label.name.toLowerCase());
    const suffix = sharedName ? ` · ${label.team_id ? get('teams', label.team_id).name : 'Workspace'}` : '';
    return { id: label.id, name: `${label.name}${suffix}${label.archived_at ? ' (archived)' : ''}` };
  }), selected);
}

function milestoneField(project, selected) {
  return project ? field('milestone_id', 'Milestone', milestonesFor(project), selected, 'No milestone') : '';
}

function cycleField(team, selected) {
  return field('cycle_id', 'Cycle', cyclesFor(team), selected, 'No cycle');
}

function parentField(team, selected, self) {
  const parents = data.issues.filter(candidate => candidate.id === selected || candidate.team_id === team && candidate.id !== self && !candidate.archived_at);
  return field('parent_id', 'Parent issue', parents.map(parent => ({ id: parent.id, name: `${parent.identifier} · ${parent.title}` })), selected, 'No parent');
}

function openForm(title, kind, body, submit, id) {
  editing = { kind, id };
  formDialog.classList.remove('issue-composer', 'composer-expanded');
  formDialog.innerHTML = `<form id="editor-form"><header class="form-header"><h2 id="form-title">${title}</h2><button type="button" class="icon-button" data-action="close-form" aria-label="Close dialog">×</button></header>
    <div class="form-body">${body}</div><footer class="form-footer"><p class="form-error" role="alert"></p><button type="button" class="button" data-action="close-form">Cancel</button><button class="button primary" type="submit">${submit}</button></footer></form>`;
  if (!formDialog.open) formDialog.showModal();
  formDialog.querySelector('[autofocus], input:not([type=hidden])')?.focus();
}

function openIssueComposer(title, contextFields, body, submit, draftId) {
  editing = { kind: 'issue', draftId };
  formDialog.classList.add('issue-composer');
  formDialog.classList.remove('composer-expanded');
  formDialog.innerHTML = `<form id="editor-form">
    <header class="form-header composer-header"><h2 id="form-title" class="visually-hidden">${title}</h2>${contextFields}
      <div class="composer-actions"><button type="button" class="button compact" data-action="save-issue-draft">Save as draft</button><button type="button" class="icon-button composer-expand" data-action="expand-composer" aria-label="Expand composer" aria-pressed="false" title="Expand composer">⤢</button><button type="button" class="icon-button" data-action="close-form" aria-label="Close dialog">×</button></div></header>
    <div class="form-body composer-body">${body}</div>
    <footer class="form-footer composer-footer"><p class="form-error" role="alert"></p>
      <label class="composer-repeat"><input type="checkbox" name="create_more"> Create more</label><button type="submit" class="button primary">${submit}</button></footer>
    <div class="composer-dismiss" hidden><p>Save this issue as a draft?</p><button type="button" class="button compact" data-action="keep-composing">Keep editing</button><button type="button" class="button compact" data-action="discard-composer">Discard changes</button><button type="button" class="button compact primary" data-action="save-issue-draft">Save draft</button></div>
    </form>`;
  if (!formDialog.open) formDialog.showModal();
  formDialog.querySelector('[autofocus]').focus();
}

function updateComposerProperties(form) {
  if (!formDialog.classList.contains('issue-composer')) return;
  const count = new FormData(form).getAll('label_ids').length;
  form.querySelector('.composer-labels summary').textContent = count ? `Labels · ${count}` : 'Labels';
  for (const select of form.querySelectorAll('.composer-properties select, .issue-composer-context select')) {
    select.title = select.selectedOptions[0]?.textContent || '';
  }
  const status = get('statuses', form.elements.status_id?.value);
  form.querySelector('#status-field').dataset.category = status?.category || 'triage';
}

function projectForm(project = null) {
  const teams = data.projectTeams.filter(link => link.project_id === project?.id).map(link => link.team_id);
  openForm(project ? 'Edit project' : 'New project', 'project', `${input('name', 'Name', project?.name, 'text', 'required maxlength="100" autofocus')}
    ${textArea('description', 'Description', project?.description, 5000)}${checklist('team_ids', 'Teams', data.teams, teams)}
    <div class="form-grid">${field('lead_id', 'Lead', data.people, project ? project.lead_id ?? '' : data.viewer, 'No lead')}
      ${field('status', 'Status', ['Planned', 'In progress', 'Done'].map(name => ({ id: name, name })), project?.status ?? 'Planned', null)}
      ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), project?.priority ?? 0, null)}
      ${input('start_date', 'Start date', project?.start_date ?? '', 'date')}
      ${input('target_date', 'Target date', project?.target_date ?? '', 'date')}</div>`, project ? 'Save changes' : 'Create project', project?.id);
}

function initiativeOwnerField(teamId, selected) {
  const owners = data.people.filter(person => data.initiativeOwners.includes(person.id) && (!teamId || data.assignable[teamId]?.includes(person.id)));
  return field('owner_id', 'Owner', owners, selected, 'Unassigned');
}

function initiativeForm(item = null) {
  document.querySelector('#initiative-actions:popover-open')?.hidePopover();
  const team = item ? `<div class="form-field">Lead team<span class="form-static">${escape(get('teams', item.team_id)?.name || 'Workspace')}</span></div>`
    : field('team_id', 'Lead team', data.teams, '', 'Workspace');
  openForm(item ? 'Edit initiative' : 'New initiative', 'initiative', `${input('name', 'Name', item?.name, 'text', 'required maxlength="100" autofocus')}
    ${input('summary', 'Summary', item?.summary, 'text', 'maxlength="240"')}${textArea('description', 'Description', item?.description)}
    <div class="form-grid">${team}<div id="initiative-owner-field">${initiativeOwnerField(item?.team_id, item ? item.owner_id : data.viewer)}</div>
    ${field('status', 'Status', initiativeStatuses.map(name => ({ id: name, name })), item?.status || 'Planned', null)}
    ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), item?.priority ?? 0, null)}
    ${input('target_date', 'Target date', item?.target_date, 'date')}</div>`, item ? 'Save changes' : 'Create initiative', item?.id);
}

function projectDependencyForm(project) {
  const candidates = data.projects.filter(candidate => candidate.can_edit && candidate.id !== project.id);
  if (!project.can_edit || !candidates.length) return;
  openForm('Add dependency', 'add-project-dependency', `<p class="form-context">${escape(project.name)}</p>
    ${field('direction', 'Relationship', [{ id: 'blocks', name: 'Blocks' }, { id: 'blocked-by', name: 'Blocked by' }], 'blocks', null)}
    ${field('project', 'Project', candidates, '', 'Choose a project', true)}`, 'Add dependency', project.id);
}

function viewProjectDependency(blocking, blocked) {
  if (!blocking || !blocked) return;
  const canEdit = blocking.can_edit && blocked.can_edit;
  openForm('Project dependency', 'view-project-dependency', `<p><a class="dependency-project-link" href="#projects/${blocking.id}">${escape(blocking.name)}</a> blocks
    <a class="dependency-project-link" href="#projects/${blocked.id}">${escape(blocked.name)}</a>.</p>
    ${dependencyConflict(blocking, blocked) ? '<p class="dependency-conflict">The blocking project finishes after the dependent project starts.</p>' : ''}`,
    canEdit ? 'Remove dependency' : 'Done', blocking.id);
  editing.blocked = blocked.id;
  editing.canEdit = canEdit;
}

function roadmapDatesForm(project) {
  if (!project?.can_edit) return;
  openForm('Schedule project', 'project-schedule', `<p class="form-context">${escape(project.name)}</p>
    <div class="form-grid">${input('start_date', 'Start date', project.start_date, 'date')}${input('target_date', 'Target date', project.target_date, 'date')}</div>`,
    'Save dates', project.id);
  editing.previousDates = project;
}

function saveRoadmapDates(project, start, target) {
  return api(`/api/projects/${project.id}/schedule`, 'PATCH', {
    start_date: start, target_date: target,
    previous_start_date: project.start_date, previous_target_date: project.target_date,
  });
}

function initiativeProjectsForm(item) {
  const projects = linkedProjects(data, item.id);
  openForm('Manage initiative projects', 'initiative-projects', `<p class="form-context">${escape(item.name)}</p>
    ${data.projects.length ? checklist('project_ids', 'Projects', data.projects, projects.map(project => project.id)) : '<p class="muted">Create a project to link it here.</p>'}`, 'Save projects', item.id);
  editing.projectIds = projects.map(project => project.id);
}

function initiativeUpdateForm(item) {
  const choices = Object.entries(projectHealth).map(([id, value]) => ({ id, name: value.label }));
  openForm('Post initiative update', 'initiative-update', `<p class="form-context">${escape(item.name)}</p>
    ${field('health', 'Health', choices, 'on_track', null)}${textArea('body', 'Update')}`, 'Post update', item.id);
}

function cycleForm(cycle = null) {
  const team = cycle ? `<div class="form-field">Team <span class="form-static">${escape(get('teams', cycle.team_id).name)}</span><input type="hidden" name="team_id" value="${cycle.team_id}"></div>` : field('team_id', 'Team', data.teams, data.teams[0].id, null, true);
  openForm(cycle ? 'Edit cycle' : 'New cycle', 'cycle', `${input('name', 'Name', cycle?.name, 'text', 'required maxlength="100" autofocus')}${team}
    <div class="form-grid">${input('start_date', 'Start date', cycle?.start_date, 'date', 'required')}${input('end_date', 'End date', cycle?.end_date, 'date', 'required')}</div>`, cycle ? 'Save changes' : 'Create cycle', cycle?.id);
}

function viewForm() {
  const view = savedView();
  openForm(view ? 'Update saved view' : 'Save issue view', 'view', input('name', 'View name', view?.name, 'text', 'required maxlength="60" autofocus'), 'Save view', view?.id);
}

function invitationForm() {
  openForm('Invite someone', 'invitation', `
    ${input('email', 'Email', '', 'email', 'required maxlength="254" autofocus')}
    ${field('role', 'Role', [{ id: 'member', name: 'Member' }, { id: 'guest', name: 'Guest' }], 'member', null)}
    ${checklist('team_ids', 'Team access', settings.teams, [])}
    <p class="field-hint">Members can access workspace teams. Guests can access the teams you select.</p>`, 'Create invitation');
}

function teamAccessForm(team) {
  const members = settings.teamMembers.filter(link => link.team_id === team.id).map(link => link.person_id);
  openForm('Team access', 'team-access', `<p class="form-context">${escape(team.name)}</p>
    ${field('visibility', 'Visibility', [{ id: 'workspace', name: 'Workspace' }, { id: 'private', name: 'Private' }], team.visibility, null)}
    ${checklist('member_ids', 'People with team access', settings.members.filter(member => member.role !== 'owner'), members)}
    <p class="field-hint">Private teams are limited to selected members and the workspace owner. Guests need explicit access for either visibility.</p>`, 'Save access', team.id);
}

function workflowPage(team) {
  const statuses = statusesFor(team.id);
  const defaultStatus = defaultStatusFor(team.id);
  return `<div class="settings-stack workflow-settings">${workflowCategories.map(category => {
    const rows = statuses.filter(status => status.category === category.id);
    const canDefault = ['backlog', 'unstarted'].includes(category.id);
    return `<section class="settings-section" aria-labelledby="workflow-${category.id}">
      <header><h2 id="workflow-${category.id}">${category.name}</h2><button class="button compact" data-action="add-workflow-status" data-category="${category.id}">+ Add status</button></header>
      <ul class="settings-list">${rows.map((status, index) => `<li class="workflow-row">
        ${statusIcon(status)}<div class="settings-identity"><strong>${escape(status.name)}${status.id === defaultStatus ? ' <span class="subtle-tag">Default</span>' : ''}</strong>${status.description ? `<span>${escape(status.description)}</span>` : ''}</div>
        <div class="workflow-actions">
          ${canDefault && status.id !== defaultStatus ? `<button class="button compact" data-action="default-workflow-status" data-id="${status.id}" aria-label="Make ${escape(status.name)} the default status">Make default</button>` : ''}
          ${rows.length > 1 ? `<button class="icon-button" data-action="reorder-workflow-status" data-id="${status.id}" data-direction="up" aria-label="Move ${escape(status.name)} up" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button class="icon-button" data-action="reorder-workflow-status" data-id="${status.id}" data-direction="down" aria-label="Move ${escape(status.name)} down" ${index === rows.length - 1 ? 'disabled' : ''}>↓</button>` : ''}
          <button class="button compact" data-action="edit-workflow-status" data-id="${status.id}" aria-label="Edit ${escape(status.name)}">Edit</button>
          ${rows.length > 1 ? `<button class="button compact" data-action="remove-workflow-status" data-id="${status.id}" aria-label="Remove ${escape(status.name)}">Remove</button>` : ''}
        </div></li>`).join('')}</ul>
    </section>`;
  }).join('')}</div>`;
}

function workflowStatusForm(team, status, categoryId) {
  const category = workflowCategories.find(value => value.id === (status?.category ?? categoryId));
  if (!team || !category) return;
  openForm(status ? 'Edit status' : 'Add status', 'workflow-status', `
    <p class="form-context">${escape(team.name)} · ${category.name}</p>
    <input type="hidden" name="category" value="${category.id}">
    ${input('name', 'Name', status?.name, 'text', 'required maxlength="60" autofocus')}
    ${field('color', 'Color', workflowColors, status?.color ?? 'default', null)}
    ${textArea('description', 'Description (optional)', status?.description, 240)}`, status ? 'Save status' : 'Add status', status?.id);
  editing.teamId = team.id;
}

function removeWorkflowStatusForm(team, status) {
  if (!team || !status) return;
  const replacements = statusesFor(team.id).filter(item => item.category === status.category && item.id !== status.id);
  const affected = data.issues.filter(issue => issue.status_id === status.id).length;
  openForm('Remove status', 'remove-workflow-status', `
    <p class="form-context">${escape(team.name)} · ${escape(status.name)}</p>
    ${field('replacement_id', 'Replacement status', replacements, '', 'Choose a status', true)}
    <p class="field-hint">${affected ? `${affected} ${affected === 1 ? 'issue currently uses' : 'issues currently use'} this status and will move to the replacement.` : 'The replacement also updates saved status filters.'}</p>`, 'Remove status', status.id);
  editing.teamId = team.id;
}

async function updateSettingsResource(path, method, body, focusSelector) {
  const result = await api(`/api/settings/${path}`, method, body);
  data = await api();
  if (formDialog.open) formDialog.close();
  render();
  const selector = typeof focusSelector === 'function' ? focusSelector(result) : focusSelector;
  main.querySelector(selector)?.focus();
}

function labelsPage(team) {
  const labels = data.labels.filter(label => label.team_id === (team?.id ?? null));
  return `<div class="settings-stack"><section class="settings-section" aria-label="Manage issue labels"><header><h2>Labels</h2>
    <button class="button compact" data-action="add-label" data-team="${team?.id ?? ''}">+ Add label</button></header>
    ${labels.length ? `<ul class="settings-list">${labels.map(label => `<li class="label-row">
      <div class="settings-identity"><strong><span class="tag ${label.color}" title="${escape(label.name)}">${escape(label.name)}</span>${label.archived_at ? ' <span class="subtle-tag">Archived</span>' : ''}</strong>
      ${label.description ? `<span>${escape(label.description)}</span>` : ''}</div>
      <div class="workflow-actions"><button class="button compact" data-action="edit-label" data-id="${label.id}" aria-label="Edit ${escape(label.name)}">Edit</button>
      <button class="button compact" data-action="archive-label" data-id="${label.id}" aria-label="${label.archived_at ? 'Restore' : 'Archive'} ${escape(label.name)}">${label.archived_at ? 'Restore' : 'Archive'}</button></div></li>`).join('')}</ul>` : empty('No labels', 'Add a label to categorize issues in this scope.')}
    </section></div>`;
}

function templatesPage(team) {
  const templates = data.issueTemplates.filter(item => item.team_id === (team?.id ?? null));
  const defaults = team ? data.issueTemplateDefaults.filter(item => item.team_id === team.id) : [];
  const defaultName = audience => get('issueTemplates', defaults.find(item => item.audience === audience)?.template_id)?.name || 'No default';
  return `<div class="settings-stack">
    ${team ? `<section class="settings-section" aria-label="Default templates"><header><h2>Default templates</h2><button type="button" class="button compact" data-action="template-defaults" data-team="${team.id}">Edit defaults</button></header>
      <ul class="settings-list"><li>Team members <span class="muted">${escape(defaultName('member'))}</span></li><li>People outside the team <span class="muted">${escape(defaultName('intake'))}</span></li></ul></section>` : ''}
    <section class="settings-section" aria-label="Manage issue templates"><header><h2>Templates</h2><button class="button compact" data-action="add-template" data-team="${team?.id || ''}">+ Add template</button></header>
    ${templates.length ? `<ul class="settings-list">${templates.map(template => `<li><div class="settings-identity"><strong>${escape(template.name)}</strong>
      <span>${template.archived_at ? 'Archived' : escape(template.config.title || (template.team_id ? 'Team template' : 'Workspace template'))}</span></div>
      <div class="workflow-actions">${template.archived_at ? '' : `<button class="button compact" data-action="edit-template" data-id="${template.id}" aria-label="Edit ${escape(template.name)}">Edit</button>`}
      <button class="button compact" data-action="archive-template" data-id="${template.id}" aria-label="${template.archived_at ? 'Restore' : 'Archive'} ${escape(template.name)}">${template.archived_at ? 'Restore' : 'Archive'}</button></div></li>`).join('')}</ul>` : empty('No templates yet', 'Create a template to reuse issue descriptions and properties.')}
    </section></div>`;
}

function templateEditor(team, template) {
  const config = template?.config || {};
  const labels = data.labels.filter(label => !label.archived_at && (!label.team_id || label.team_id === team?.id));
  const pendingEstimate = team?.estimate_enabled ? field('estimate', 'Estimate', estimateOptions(team), config.estimate ?? '', 'Keep issue default') : '';
  openForm(template ? 'Edit issue template' : 'New issue template', 'issue-template', `
    <p class="form-context">${escape(team?.name || data.workspace.name)}</p>
    ${input('name', 'Template name', template?.name, 'text', 'required maxlength="60" autofocus')}
    ${input('title', 'Issue title (optional)', config.title, 'text', 'maxlength="200"')}
    ${textArea('description', 'Issue description', config.description)}
    <div class="form-grid">${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), config.priority ?? '', 'Keep issue default')}
      ${team ? `${field('status_id', 'Status', statusesFor(team.id).filter(status => status.category !== 'triage'), config.status_id, 'Keep issue default')}
      ${field('assignee_id', 'Assignee', assigneesFor(team.id), config.assignee_id, 'Keep issue default')}${field('project_id', 'Project', projectsFor(team.id), config.project_id, 'Keep issue default')}${pendingEstimate}` : ''}</div>
    ${labels.length ? checklist('label_ids', 'Labels', labels, config.label_ids || []) : ''}`, template ? 'Save template' : 'Add template', template?.id);
  editing.teamId = team?.id ?? null;
}

function templateDefaultsForm(team) {
  const defaults = data.issueTemplateDefaults.filter(item => item.team_id === team.id);
  const candidates = templatesFor(team.id);
  openForm('Default issue templates', 'template-defaults', `<p class="form-context">${escape(team.name)}</p>
    ${field('member', 'Team members', candidates, defaults.find(item => item.audience === 'member')?.template_id, 'No default')}
    ${field('intake', 'People outside the team', candidates, defaults.find(item => item.audience === 'intake')?.template_id, 'No default')}`, 'Save defaults', team.id);
}

function labelForm(team, label) {
  openForm(label ? 'Edit label' : 'Add label', 'label', `<p class="form-context">${escape(team?.name || data.workspace.name)}</p>
    ${input('name', 'Name', label?.name, 'text', 'required maxlength="60" autofocus')}
    ${field('color', 'Color', workflowColors.filter(color => !['default', 'gray'].includes(color.id)), label?.color ?? 'blue', null)}
    ${textArea('description', 'Description (optional)', label?.description, 240)}`, label ? 'Save label' : 'Add label', label?.id);
  editing.teamId = team?.id ?? null;
}

function triageSettingsForm(team) {
  openForm('Triage settings', 'triage-settings', `<p class="form-context">${escape(team.name)}</p>
    <label class="setting-check"><input type="checkbox" name="enabled" ${team.triage_enabled ? 'checked' : ''}> Enable team triage</label>
    <label class="setting-check"><input type="checkbox" name="require_priority" ${team.triage_requires_priority ? 'checked' : ''}> Require a priority to accept an issue</label>
    <p class="field-hint">Requests from outside the team go to triage. Turning it off moves queued issues to Backlog.</p>`, 'Save triage settings', team.id);
}

function estimateSettingsForm(team) {
  const scales = Object.entries(estimateScales).map(([id, scale]) => ({ id, name: `${scale.name} · ${(scale.labels ?? scale.points).slice(0, 5).join(', ')}` }));
  openForm('Estimate settings', 'estimate-settings', `<p class="form-context">${escape(team.name)}</p>
    <label class="setting-check"><input type="checkbox" name="estimate_enabled" ${team.estimate_enabled ? 'checked' : ''}> Enable issue estimates</label>
    <fieldset class="cycle-schedule-fields estimate-settings-fields" ${team.estimate_enabled ? '' : 'disabled'}><legend>Scale options</legend>
      ${field('scale', 'Scale', scales, team.estimate_scale ?? 'fibonacci', null)}
      <label class="setting-check"><input type="checkbox" name="extended" ${team.estimate_extended ? 'checked' : ''}> Include two larger estimates</label>
      <label class="setting-check"><input type="checkbox" name="allow_zero" ${team.estimate_allow_zero ? 'checked' : ''}> Allow zero points</label>
      <label class="setting-check"><input type="checkbox" name="include_unestimated" ${(team.estimate_include_unestimated ?? 1) ? 'checked' : ''}> Count unestimated issues as one point</label>
      <p class="field-hint">Existing estimates keep their point values when the scale changes.</p>
    </fieldset>`, 'Save estimate settings', team.id);
}

function rolloverSettingsForm(team) {
  openForm('Cycle settings', 'rollover-settings', `<p class="form-context">${escape(team.name)}</p>
    <label class="setting-check"><input type="checkbox" name="schedule_enabled" ${team.duration_weeks ? 'checked' : ''}> Create cycles automatically</label>
    <fieldset class="cycle-schedule-fields" ${team.duration_weeks ? '' : 'disabled'}><legend>Schedule</legend><div class="form-grid">
      ${input('duration_weeks', 'Duration (weeks)', team.duration_weeks ?? 2, 'number', 'min="1" max="8" required')}
      ${input('cooldown_weeks', 'Break between cycles (weeks)', team.cooldown_weeks ?? 0, 'number', 'min="0" max="4" required')}
      ${input('upcoming_count', 'Upcoming cycles', team.upcoming_count ?? 2, 'number', 'min="1" max="15" required')}</div>
      <p class="field-hint">New cycles follow the latest scheduled cycle. Existing dates and assignments are preserved.</p></fieldset>
    <label class="setting-check"><input type="checkbox" name="enabled" ${team.rollover_enabled ? 'checked' : ''}> Carry active issues into the next cycle</label>
    <p class="field-hint">Rollover runs when the next scheduled cycle starts. It uses UTC dates and applies to cycles ending on or after the day you enable it.</p>`, 'Save cycle settings', team.id);
}

function projectUpdateForm(update) {
  openForm(update ? 'Edit project update' : 'Post project update', 'project-update', `
    ${update ? `<input type="hidden" name="if_updated_at" value="${escape(update.updated_at)}">` : ''}
    ${field('health', 'Project health', Object.entries(projectHealth).map(([id, health]) => ({ id, name: health.label })), update?.health ?? 'on_track', null)}
    ${textArea('body', 'Update', update?.body, 10_000)}
    <p class="field-hint">This update is visible to people with access to the project.</p>`, update ? 'Save update' : 'Post update', update?.id);
  formDialog.querySelector('[name="body"]').required = true;
}

async function submitProjectUpdate(form) {
  const id = editing.id;
  const project = context().item;
  await api(`/api/projects/${project.id}/updates${id ? `/${id}` : ''}`, id ? 'PATCH' : 'POST', Object.fromEntries(new FormData(form)));
  formDialog.close();
  await refreshQueueState();
  toast(id ? 'Update saved' : 'Update posted');
}

function milestoneForm(milestone) {
  openForm(milestone ? 'Edit milestone' : 'New milestone', 'milestone',
    `${input('name', 'Name', milestone?.name, 'text', 'required maxlength="100" autofocus')}
     ${textArea('description', 'Description', milestone?.description, 5_000)}
     ${input('target_date', 'Target date', milestone?.target_date ?? '', 'date')}`,
    milestone ? 'Save milestone' : 'Create milestone', milestone?.id);
}

async function submitMilestone(form) {
  const { kind, id } = editing;
  const project = context().item;
  const path = `/api/projects/${project.id}/milestones${id ? `/${id}` : ''}`;
  if (kind === 'remove-milestone') {
    await api(path, 'DELETE', {});
    if (filters.milestone === id) delete filters.milestone;
  } else {
    await api(path, id ? 'PATCH' : 'POST', Object.fromEntries(new FormData(form)));
  }
  formDialog.close();
  await refreshQueueState();
  toast(kind === 'remove-milestone' ? 'Milestone removed' : 'Milestone saved');
}

function snoozeHoursField() {
  const intervals = [{ id: '1', name: '1 hour' }, { id: '4', name: '4 hours' }, { id: '24', name: '24 hours' }, { id: '168', name: '7 days' }];
  return field('hours', 'Snooze for', intervals, '4', null);
}

function triageForm(issue, action) {
  if (!issue || !awaitingTriage(issue) || !get('teams', issue.team_id)?.can_triage) return;
  const title = { accept: 'Accept issue', decline: 'Decline issue', duplicate: 'Mark duplicate', snooze: 'Snooze issue' }[action];
  const statuses = statusesFor(issue.team_id).filter(status => ['backlog', 'unstarted', 'started'].includes(status.category));
  const candidates = data.issues.filter(item => item.id !== issue.id && !item.archived_at && !item.duplicate_of_id);
  const formFields = {
    accept: `${field('status_id', 'Move to', statuses, defaultStatusFor(issue.team_id), null)}
      ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), issue.priority, null)}`,
    decline: textArea('comment', 'Explanation (optional)', '', 5_000),
    duplicate: field('duplicate_of_id', 'Existing issue', candidates.map(item => ({ id: item.id, name: `${item.identifier} · ${item.title}` })), '', 'Choose an issue', true),
    snooze: snoozeHoursField(),
  };
  openForm(title, 'triage-action', `<input type="hidden" name="action" value="${action}"><p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>${formFields[action]}`, title, issue.id);
}

function relationForm(issue, kind = 'related') {
  if (!issue || issue.archived_at) return;
  document.querySelector('#issue-actions:popover-open')?.hidePopover();
  if (searchDialog.open) searchDialog.close();
  const types = Object.entries(relationNames).map(([id, name]) => ({ id, name }));
  openForm('Add relationship', 'issue-relation', `<p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>
    ${field('kind', 'Relationship', types, kind, null)}
    <label class="form-field">Find an issue<input id="relation-query" type="search" placeholder="Issue title or ID" maxlength="160" autofocus></label>
    <label class="form-field">Issue<select name="target_id" class="relation-picker" size="6" required></select></label>
    <p id="relation-result" class="field-hint" role="status"></p>`, 'Add relationship', issue.id);
  updateRelationPicker('');
}

function updateRelationPicker(query) {
  const picker = formDialog.querySelector('.relation-picker');
  const linked = new Set([editing.id]);
  for (const relation of data.issueRelations) {
    if (relation.source_id === editing.id) linked.add(relation.target_id);
    if (relation.target_id === editing.id) linked.add(relation.source_id);
  }
  const candidates = data.issues.filter(issue => !issue.archived_at && !linked.has(issue.id) && matchesSearch(issue, query));
  const results = candidates.slice(0, 50);
  picker.innerHTML = options(results.map(issue => ({ id: issue.id, name: `${issue.identifier} · ${issue.title}` })), picker.value);
  const count = results.length < candidates.length ? `${results.length} of ${candidates.length}` : results.length || 'No';
  formDialog.querySelector('#relation-result').textContent = `${count} matching ${candidates.length === 1 ? 'issue' : 'issues'}`;
}

async function changeRelation(issueId, method, body, relationId) {
  await api(`/api/issues/${issueId}/relations${relationId ? `/${relationId}` : ''}`, method, body);
  data = await api();
  if (method === 'POST') formDialog.close();
  renderResults();
  const issue = openedIssue();
  if (issue) {
    refreshDetail(issue);
    issueDialog.querySelector('.issue-relations [data-action="add-relation"]')?.focus();
  }
  toast(method === 'POST' ? 'Relationship added' : 'Relationship removed');
}

function moveIssueForm(issue) {
  if (!issue || issue.archived_at || data.role === 'guest') return;
  const teams = data.teams.filter(team => team.id !== issue.team_id);
  if (!teams.length) return;
  const actionMenu = document.querySelector('#issue-actions:popover-open');
  actionMenu?.hidePopover();
  openForm('Move issue to team', 'move-issue', `
    <p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>
    <input type="hidden" name="if_updated_at" value="${escape(issue.updated_at)}">
    ${field('team_id', 'Destination team', teams.map(team => ({ ...team, name: `${team.name}${team.visibility === 'private' ? ' · Private' : ''}` })), '', 'Choose a team', true)}
    <p class="field-hint">The issue receives a new ID. People who can access the destination team can read its description, comments, and activity.${issue.estimate === null ? '' : ' The estimate carries over when the destination scale supports it.'}</p>`, 'Move issue', issue.id);
}

async function submitIssueMove(form) {
  const issue = await api(`/api/issues/${editing.id}/move`, 'PATCH', Object.fromEntries(new FormData(form)));
  data = await api();
  formDialog.close();
  location.hash = issueLink(issue, `team/${issue.team_id}`);
  toast(`Moved to ${get('teams', issue.team_id).name} · ${issue.identifier}`);
}

async function refreshQueueState() {
  const draft = document.querySelector('#comment-input')?.value;
  data = await api();
  render();
  if (draft && document.querySelector('#comment-input')) document.querySelector('#comment-input').value = draft;
}

async function submitQueueForm(form) {
  const { kind, id } = editing;
  const values = new FormData(form);
  if (kind === 'triage-settings') {
    await api(`/api/settings/teams/${id}/triage`, 'PATCH', {
      enabled: values.has('enabled'), require_priority: values.has('require_priority'),
    });
    await refreshSettings();
  } else if (kind === 'rollover-settings') {
    const schedule = values.has('schedule_enabled') ? {
      duration_weeks: Number(values.get('duration_weeks')), cooldown_weeks: Number(values.get('cooldown_weeks')),
      upcoming_count: Number(values.get('upcoming_count')),
    } : null;
    await api(`/api/settings/teams/${id}/rollover`, 'PATCH', { enabled: values.has('enabled'), schedule });
    await refreshSettings();
  } else if (kind === 'inbox-snooze') {
    await api(`/api/inbox/${id}`, 'PATCH', { snooze_hours: Number(values.get('hours')) });
  } else {
    const input = Object.fromEntries(values);
    if (input.priority !== undefined) input.priority = Number(input.priority);
    if (input.hours !== undefined) input.hours = Number(input.hours);
    await api(`/api/issues/${id}/triage`, 'PATCH', input);
  }
  formDialog.close();
  await refreshQueueState();
}

async function submitSettings(form) {
  const { kind, id } = editing;
  const values = new FormData(form);
  if (kind === 'invitation') {
    const invite = await api('/api/settings/invitations', 'POST', {
      ...Object.fromEntries(values), team_ids: values.getAll('team_ids'),
    });
    const link = new URL(`#join?token=${invite.token}`, location.href).href;
    formDialog.innerHTML = `<div class="form-header"><h2 id="form-title">Invitation ready</h2><button type="button" class="icon-button" data-action="close-form" aria-label="Close dialog">×</button></div>
      <div class="form-body"><p>Share this link with ${escape(values.get('email'))}. It can be used once and expires in two days.</p>
        <label class="form-field">Invitation link<input id="invitation-link" type="url" value="${escape(link)}" readonly></label>
        <p id="invite-copy-status" role="status"></p></div>
      <footer class="form-footer"><button type="button" class="button" data-action="close-form">Done</button><button type="button" class="button primary" data-action="copy-invite">Copy link</button></footer>`;
    formDialog.querySelector('#invitation-link').focus();
    await refreshSettings();
  } else {
    await api(`/api/settings/teams/${id}`, 'PATCH', {
      visibility: values.get('visibility'), member_ids: values.getAll('member_ids'),
    });
    data = await api();
    formDialog.close();
    render();
    await refreshSettings();
    toast('Team access updated');
  }
}

function search() {
  if (searchDialog.open) return;
  searchDialog.innerHTML = `<div class="search-head"><span class="search-icon" aria-hidden="true"></span><input id="workspace-search" type="search" placeholder="Search the workspace…" aria-label="Search the workspace" autofocus maxlength="160"><button class="icon-button" data-action="close-search" aria-label="Close search">×</button></div><div class="search-results" id="search-results"></div><footer class="search-footer">${hint('Up and down arrows', '↑ ↓')} Navigate ${hint('Enter', 'Enter')} Open ${hint('Escape', 'Esc')} Close</footer>`;
  searchResults('');
  searchDialog.showModal();
}

function searchResults(query) {
  const normalized = query.trim().toLowerCase();
  const actions = [['New issue', 'create-issue', 'C'], ['Inbox', 'go-inbox'], ['All issues', 'go-issues'], ['My issues', 'go-mine'], ['Projects', 'go-projects'], ['Cycles', 'go-cycles'], ['Saved views', 'go-views']];
  if (data.role !== 'guest') actions.push(['Initiatives', 'go-initiatives'], ['New initiative', 'create-initiative']);
  const opened = openedIssue();
  if (opened && !opened.archived_at) actions.push(['Add issue relationship', 'add-relation']);
  const favorite = currentFavoriteControl();
  if (favorite) actions.push([favorite.title, 'toggle-current-favorite']);
  const issueScore = issue => [issue.identifier, ...aliasIds(issue)].some(id => id.toLowerCase() === normalized) ? 0 : issue.title.toLowerCase().includes(normalized) ? 1 : 2;
  const recent = recentIssues().map(id => get('issues', id)).filter(issue => issue && !issue.archived_at);
  const matching = normalized ? data.issues.filter(issue => matchesSearch(issue, query, true) || [issue.identifier, ...aliasIds(issue)].some(id => id.toLowerCase().replace('-', '') === normalized))
    .sort((a, b) => issueScore(a) - issueScore(b) || Number(Boolean(a.archived_at)) - Number(Boolean(b.archived_at)) || b.updated_at.localeCompare(a.updated_at)).slice(0, 8)
    : (recent.length ? recent : data.issues.filter(issue => !issue.archived_at).sort((a, b) => b.updated_at.localeCompare(a.updated_at))).slice(0, 5);
  const commands = actions.filter(([label]) => label.toLowerCase().includes(normalized));
  const searchGroups = normalized ? [['initiatives', 'Initiatives'], ['projects', 'Projects'], ['cycles', 'Cycles'], ['views', 'Saved views'], ['teams', 'Teams']].map(([kind, label]) => {
    const items = data[kind].filter(item => `${item.name} ${item.description || ''}`.toLowerCase().includes(normalized)).slice(0, 4);
    return items.length ? `<div class="search-group">${label}</div>${items.map(item => `<a class="search-result" href="#${kind === 'teams' ? 'team' : kind}/${item.id}">${escape(item.name)}</a>`).join('')}` : '';
  }).join('') : '';
  const issueResults = matching.length ? `<div class="search-group">${normalized ? 'Issues' : 'Recent issues'}</div>${matching.map(issue => `<a class="search-result" href="${issueLink(issue, issue.archived_at ? 'archive' : 'issues')}"><span class="issue-id">${escape(issue.identifier)}</span><span>${escape(issue.title)}</span>${issue.archived_at ? '<span class="subtle-tag">Archived</span>' : ''}</a>`).join('')}` : '';
  const shortcuts = commands.length ? `<div class="search-group">Commands</div>${commands.map(([title, action, key]) => `<button class="search-result" data-action="${action}">${title}${key ? hint('Shortcut C', key) : ''}</button>`).join('')}` : '';
  document.querySelector('#search-results').innerHTML = normalized ? issueResults + searchGroups + shortcuts || empty('No matches', 'Search by issue ID, title, description, or comment.') : shortcuts + issueResults;
}

function currentFavoriteControl() {
  return (issueDialog.open ? issueDialog : main).querySelector('.favorite-toggle');
}

async function toggleFavorite(control) {
  const { kind, id } = control.dataset;
  const favorite = !isFavorite(kind, id);
  const removedFromSidebar = control.classList.contains('favorite-remove');
  const { resource_id: resourceId } = await api('/api/favorites', 'PATCH', { kind, resource_id: id, favorite });
  data.favorites = data.favorites.filter(item => item.kind !== kind || ![id, resourceId].includes(item.resource_id));
  if (favorite && get(favoriteKinds[kind][0], resourceId)) data.favorites.push({ kind, resource_id: resourceId });
  renderSidebar();
  for (const toggle of document.querySelectorAll('.favorite-toggle')) {
    const selected = isFavorite(toggle.dataset.kind, toggle.dataset.id);
    toggle.setAttribute('aria-pressed', String(selected));
    toggle.title = selected ? 'Remove from favorites' : 'Add to favorites';
    toggle.textContent = selected ? '★' : '☆';
  }
  if (removedFromSidebar) (sidebar.querySelector('.favorite-entry a') || sidebar.querySelector('.workspace-identity-link')).focus();
  toast(favorite ? 'Added to favorites' : 'Removed from favorites');
}

async function write(operation, form) {
  if (writePending) return;
  const submit = form?.querySelector('[type=submit]');
  const errorMessage = form?.querySelector('.form-error');
  writePending = true;
  if (submit) submit.disabled = true;
  if (errorMessage) errorMessage.textContent = '';
  try {
    await operation();
  } catch (error) {
    if (error.status === 401 && data) await initialize();
    else if (errorMessage) errorMessage.textContent = error.message;
    else toast(error.message);
  } finally {
    writePending = false;
    if (submit) submit.disabled = false;
    refreshLive();
  }
}

async function submitEditor(form) {
  const { kind, id, draftId } = editing;
  const values = new FormData(form);
  const body = Object.fromEntries(values);
  const path = `/api/${kind}s${id ? `/${id}` : ''}`;
  if (kind === 'issue') {
    delete body.create_more;
    body.priority = Number(body.priority);
    if (!body.template_id) delete body.template_id;
    if (values.has('estimate')) body.estimate = body.estimate === '' ? null : Number(body.estimate);
    body.label_ids = values.getAll('label_ids');
    if (values.has('intake')) body.intake = true;
  }
  if (kind === 'project') body.team_ids = values.getAll('team_ids');
  if (kind === 'project' || kind === 'initiative') body.priority = Number(body.priority);
  if (kind === 'view') body.config = { scope: savedView()?.config.scope || scope, tab, layout, filters };
  const updated = await api(path, id ? 'PATCH' : 'POST', body);
  try {
    data = await api();
  } catch (error) {
    if (kind !== 'issue' || id || error.status === 401) throw error;
    if (!get('issues', updated.id)) data.issues.unshift(updated);
    liveDirty = true;
  }
  if (kind === 'issue' && draftId) {
    try { removeDraft(draftId); } catch { /* The issue was created even if the browser could not remove its draft. */ }
    editing.draftId = undefined;
  }
  if (kind === 'issue' && !id && values.has('create_more')) {
    form.elements.title.value = '';
    form.elements.description.value = '';
    if (editing.template) {
      delete editing.template.fields.title;
      delete editing.template.fields.description;
    }
    editing.baseline = JSON.stringify(draftValues(form));
    render();
    form.elements.title.focus();
    toast(`${updated.identifier} created`);
    return;
  }
  formDialog.close();
  if (kind === 'issue') {
    if (!id) location.hash = issueLink(updated);
    else render();
  } else if (scope === `${kind}s/${updated.id}` || kind === 'initiative' && context().id === updated.id) {
    render();
  } else {
    location.hash = `#${kind}s/${updated.id}`;
  }
  toast(kind === 'issue' ? `${updated.identifier} ${id ? 'updated' : 'created'}` : `${kind[0].toUpperCase()}${kind.slice(1)} saved`);
}

async function applySelection(property, value) {
  const ids = [...selection];
  if (!ids.length) return;
  await write(async () => {
    const { count } = await api('/api/issues/bulk', 'PATCH', { ids, property, value });
    data = await api();
    selection.clear();
    selectionAnchor = rangeBase = undefined;
    render();
    toast(`${count} ${count === 1 ? 'issue' : 'issues'} ${property === 'archived' ? value ? 'archived' : 'restored' : 'updated'}`);
  });
}

main.addEventListener('pointerdown', event => {
  draggedRoadmapLink = undefined;
  const bar = event.target.closest('[data-roadmap-project]');
  if (!bar || scheduleDrag || writePending || event.button !== 0 || event.pointerType === 'touch' || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const project = get('projects', bar.dataset.roadmapProject);
  if (!project?.can_edit) return;
  const viewport = bar.closest('.roadmap-viewport');
  scheduleDrag = {
    bar, viewport, project, pointer: event.pointerId, x: event.clientX, scroll: viewport.scrollLeft, edge: event.target.dataset.roadmapEdge,
    start: dayValue(project.start_date), target: dayValue(project.target_date),
  };
  bar.setPointerCapture(event.pointerId);
});

main.addEventListener('pointermove', event => {
  if (scheduleDrag?.pointer !== event.pointerId) return;
  const drag = scheduleDrag;
  const { bar, viewport, project, start, target, edge } = drag;
  const dx = event.clientX - drag.x + viewport.scrollLeft - drag.scroll;
  if (!drag.active && Math.abs(dx) < 5) return;
  drag.active = true;
  bar.classList.add('schedule-dragging');
  const unit = Number(viewport.dataset.roadmapUnit);
  const min = dayValue('0001-01-01');
  const max = dayValue('9999-12-31');
  const first = start ?? target;
  const last = target ?? start;
  const delta = Math.max(min - first, Math.min(max - last, Math.round(dx / unit)));
  const newStart = start === null ? null : edge === 'end' ? start : Math.min(start + delta, edge === 'start' ? target : max);
  const newTarget = target === null ? null : edge === 'start' ? target : Math.max(target + delta, edge === 'end' ? start : min);
  drag.dates = [isoDay(newStart), isoDay(newTarget)];
  const origin = Number(viewport.dataset.roadmapStart);
  const lastVisible = Number(viewport.dataset.roadmapEnd);
  const left = Math.min(lastVisible - 1, Math.max(origin, newStart ?? newTarget));
  const end = Math.min(lastVisible, Math.max(left + 1, (newTarget ?? newStart) + 1));
  bar.style.setProperty('--schedule-left', `${Math.round((left - origin) * unit)}px`);
  bar.style.setProperty('--schedule-width', `${Math.max(10, Math.round((end - left) * unit))}px`);
  bar.querySelector('span').textContent = delta
    ? drag.dates.filter(Boolean).map(value => dateLabel(value)).join(' – ')
    : project.name;
});

function finishScheduleDrag(event) {
  if (scheduleDrag?.pointer !== event.pointerId) return;
  const { bar, active, project, dates } = scheduleDrag;
  scheduleDrag = undefined;
  if (active && event.type === 'pointerup') draggedRoadmapLink = bar;
  bar.classList.remove('schedule-dragging');
  bar.style.removeProperty('--schedule-left');
  bar.style.removeProperty('--schedule-width');
  bar.querySelector('span').textContent = project.name;
  if (bar.isConnected && event.type === 'pointerup' && dates && (dates[0] !== project.start_date || dates[1] !== project.target_date)) {
    write(async () => {
      try {
        await saveRoadmapDates(project, ...dates);
      } catch (error) {
        if (error.status === 409) liveDirty = true;
        throw error;
      }
      data = await api();
      render();
      toast('Project dates saved');
    });
  } else refreshLive();
}

for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) main.addEventListener(event, finishScheduleDrag);

document.addEventListener('click', event => {
  if (event.detail && event.target.closest('.roadmap-bar') === draggedRoadmapLink) {
    draggedRoadmapLink = undefined;
    event.preventDefault();
    return;
  }
  if (event.target.closest('.dependency-project-link')) formDialog.close();
  const control = event.target.closest('button[data-action], button[data-tab], button[data-layout], button[data-queue-tab]');
  if (control?.dataset.action === 'switch-account') {
    write(async () => {
      await api('/api/sign-out', 'POST', {});
      await initialize();
    });
    return;
  }
  if (!data) return;
  if (!control) {
    const link = event.target.closest('[data-issue-link]');
    if (link && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      selectIssueRange(link);
      link.focus();
      return;
    }
    if (event.target.closest('#search-results a')) searchDialog.close();
    if (mobileNavigation && event.target.closest('#sidebar a')) {
      mobileNavigation = false;
      sidebar.classList.remove('mobile-open');
      document.querySelector('.mobile-menu').setAttribute('aria-expanded', 'false');
    }
    return;
  }
  const { action, tab: nextTab, layout: nextLayout, queueTab: nextQueueTab } = control.dataset;
  if (nextQueueTab) {
    queueTab = nextQueueTab;
    displayQueue();
    document.querySelector(`[data-queue-tab="${nextQueueTab}"]`)?.focus();
    return;
  }
  if (nextTab) {
    tab = nextTab;
    selection.clear();
    selectionAnchor = rangeBase = undefined;
    render();
    main.querySelector(`[data-tab="${nextTab}"]`)?.focus();
    return;
  }
  if (nextLayout) {
    layout = nextLayout;
    localStorage.setItem('relay-layout', layout);
    render();
    document.querySelector('[popovertarget="display-options"]')?.focus();
    return;
  }
  if (action.startsWith('go-')) { searchDialog.close(); location.hash = action.slice(3); return; }
  const issue = openedIssue();
  switch (action) {
    case 'skip-to-workspace': main.focus(); break;
    case 'toggle-favorite': write(() => toggleFavorite(control)); break;
    case 'toggle-current-favorite':
      searchDialog.close();
      currentFavoriteControl()?.click();
      break;
    case 'add-workflow-status': workflowStatusForm(context().item, null, control.dataset.category); break;
    case 'edit-workflow-status': workflowStatusForm(context().item, get('statuses', control.dataset.id)); break;
    case 'remove-workflow-status': removeWorkflowStatusForm(context().item, get('statuses', control.dataset.id)); break;
    case 'default-workflow-status':
      write(() => updateSettingsResource(`teams/${context().id}/workflow`, 'PATCH', { default_status_id: control.dataset.id },
        `[data-action="edit-workflow-status"][data-id="${control.dataset.id}"]`));
      break;
    case 'reorder-workflow-status':
      write(() => updateSettingsResource(`teams/${context().id}/statuses/${control.dataset.id}`, 'PATCH', { direction: control.dataset.direction },
        `[data-action="reorder-workflow-status"][data-id="${control.dataset.id}"][data-direction="${control.dataset.direction}"]:not(:disabled), [data-action="edit-workflow-status"][data-id="${control.dataset.id}"]`));
      break;
    case 'add-label': labelForm(get('teams', control.dataset.team)); break;
    case 'add-template': templateEditor(get('teams', control.dataset.team)); break;
    case 'edit-template': {
      const template = get('issueTemplates', control.dataset.id);
      if (template) templateEditor(get('teams', template.team_id), template);
      break;
    }
    case 'archive-template': {
      const template = get('issueTemplates', control.dataset.id);
      if (template) write(() => updateSettingsResource(`templates/${template.id}`, 'PATCH', { archived: !template.archived_at }, `[data-action="archive-template"][data-id="${template.id}"]`));
      break;
    }
    case 'template-defaults': {
      const team = get('teams', control.dataset.team);
      if (team) templateDefaultsForm(team);
      break;
    }
    case 'edit-label': {
      const label = get('labels', control.dataset.id);
      if (label) labelForm(get('teams', label.team_id), label);
      break;
    }
    case 'archive-label': {
      const label = get('labels', control.dataset.id);
      if (label) write(() => updateSettingsResource(`labels/${label.id}`, 'PATCH', { archived: !label.archived_at }, `[data-action="archive-label"][data-id="${label.id}"]`));
      break;
    }
    case 'toggle-nav': {
      mobileNavigation = !mobileNavigation;
      sidebar.classList.toggle('mobile-open', mobileNavigation);
      control.setAttribute('aria-expanded', String(mobileNavigation));
      break;
    }
    case 'search':
    case 'workspace-search': search(); break;
    case 'sidebar-create':
      if (mobileNavigation) {
        mobileNavigation = false;
        sidebar.classList.remove('mobile-open');
        document.querySelector('.mobile-menu').setAttribute('aria-expanded', 'false');
      }
      issueForm();
      break;
    case 'find-in-view': showViewSearch(!viewSearchOpen); break;
    case 'toggle-preview': {
      const links = visibleIssueLinks();
      const highlighted = links.find(link => link.dataset.issueLink === highlightedIssueId) || links[0];
      previewId = previewId ? undefined : highlighted?.dataset.issueLink;
      renderPreview();
      if (previewId) main.querySelector('#preview-title').focus({ preventScroll: true });
      break;
    }
    case 'step-preview': {
      const links = visibleIssueLinks();
      const index = links.findIndex(link => link.dataset.issueLink === previewId);
      const next = links[index + Number(control.dataset.step)];
      if (index === -1 || !next) break;
      previewId = next.dataset.issueLink;
      renderPreview();
      main.querySelector(`#issue-preview [data-step="${control.dataset.step}"]:not(:disabled)`)?.focus({ preventScroll: true });
      if (!main.querySelector('#issue-preview').contains(document.activeElement)) main.querySelector('#preview-title').focus({ preventScroll: true });
      break;
    }
    case 'close-preview':
      previewId = undefined;
      renderPreview();
      main.querySelector('[data-action="toggle-preview"]')?.focus({ preventScroll: true });
      break;
    case 'toggle-theme': {
      darkTheme = !darkTheme;
      const theme = darkTheme ? 'dark' : 'light';
      localStorage.setItem('relay-theme', theme);
      applyTheme();
      renderSidebar();
      sidebar.querySelector('[data-action="toggle-theme"]').focus();
      break;
    }
    case 'close-search': searchDialog.close(); break;
    case 'close-issue': closeIssue(); break;
    case 'expand-issue':
      detailExpanded = !detailExpanded;
      issueDialog.classList.toggle('issue-expanded', detailExpanded);
      control.textContent = detailExpanded ? 'Exit focus' : 'Focus view';
      control.setAttribute('aria-pressed', String(detailExpanded));
      break;
    case 'move-issue': moveIssueForm(issue); break;
    case 'toggle-group': {
      const key = JSON.stringify([scope, filters.group || 'status', control.dataset.key]);
      if (collapsedGroups.has(key)) collapsedGroups.delete(key);
      else collapsedGroups.add(key);
      renderResults();
      [...document.querySelectorAll('[data-action="toggle-group"]')].find(button => button.dataset.key === control.dataset.key)?.focus();
      break;
    }
    case 'add-to-group': issueForm(null, null, control.dataset.key); break;
    case 'close-form': dismissForm(); break;
    case 'save-issue-draft': saveIssueDraft(); break;
    case 'open-draft': {
      const saved = drafts().find(draft => draft.id === control.dataset.id);
      if (saved) issueForm(null, null, null, false, saved);
      break;
    }
    case 'remove-draft': {
      const saved = drafts().find(draft => draft.id === control.dataset.id);
      if (saved) openForm('Delete draft', 'remove-draft', `<p>Delete the draft “${escape(saved.values.title || 'Untitled issue')}”?</p>`, 'Delete draft', saved.id);
      break;
    }
    case 'expand-composer': {
      const expanded = formDialog.classList.toggle('composer-expanded');
      control.setAttribute('aria-pressed', String(expanded));
      control.setAttribute('aria-label', expanded ? 'Shrink composer' : 'Expand composer');
      control.title = expanded ? 'Shrink composer' : 'Expand composer';
      break;
    }
    case 'keep-composing':
      control.closest('.composer-dismiss').hidden = true;
      control.form.elements.title.focus();
      break;
    case 'discard-composer':
      formDialog.close();
      formDialog.replaceChildren();
      break;
    case 'sign-out':
      write(async () => {
        await api('/api/sign-out', 'POST', {});
        history.replaceState(null, '', '#issues');
        await initialize();
      });
      break;
    case 'invite': if (settings) invitationForm(); break;
    case 'team-access': {
      const team = settings?.teams.find(team => team.id === control.dataset.id);
      if (team) teamAccessForm(team);
      break;
    }
    case 'team-triage': {
      const team = settings?.teams.find(team => team.id === control.dataset.id);
      if (team) triageSettingsForm(team);
      break;
    }
    case 'team-rollover': {
      const team = settings?.teams.find(team => team.id === control.dataset.id);
      if (team) rolloverSettingsForm(team);
      break;
    }
    case 'team-estimates': {
      const team = get('teams', control.dataset.id);
      if (team) estimateSettingsForm(team);
      break;
    }
    case 'new-milestone': milestoneForm(); break;
    case 'new-project-update': projectUpdateForm(); break;
    case 'edit-project-update': {
      const update = data.projectUpdates.find(entry => entry.id === control.dataset.id);
      if (update) projectUpdateForm(update);
      break;
    }
    case 'update-history': {
      showUpdateHistory = !showUpdateHistory;
      render();
      document.querySelector('[data-action="update-history"]')?.focus();
      break;
    }
    case 'edit-milestone': milestoneForm(get('milestones', control.dataset.id)); break;
    case 'remove-milestone': {
      const milestone = get('milestones', control.dataset.id);
      if (milestone) openForm('Remove milestone', 'remove-milestone', `<p>Remove ${escape(milestone.name)}? Its issues will stay in the project.</p>`, 'Remove milestone', milestone.id);
      break;
    }
    case 'filter-milestone': {
      const id = control.dataset.id;
      filters.milestone = filters.milestone === id ? '' : id;
      render();
      document.querySelector(`[data-action="filter-milestone"][data-id="${id}"]`)?.focus();
      break;
    }
    case 'triage-accept': triageForm(issue, 'accept'); break;
    case 'triage-decline': triageForm(issue, 'decline'); break;
    case 'triage-duplicate': triageForm(issue, 'duplicate'); break;
    case 'triage-snooze': triageForm(issue, 'snooze'); break;
    case 'triage-unsnooze':
      if (issue) write(async () => {
        await api(`/api/issues/${issue.id}/triage`, 'PATCH', { action: 'unsnooze' });
        await refreshQueueState();
      });
      break;
    case 'issue-subscription':
      if (issue) write(async () => {
        const subscribed = !data.subscriptions.includes(issue.id);
        await api(`/api/issues/${issue.id}/subscription`, 'PATCH', { subscribed });
        await refreshQueueState();
        issueDialog.querySelector('[data-action="issue-subscription"]')?.focus();
      });
      break;
    case 'open-notification':
      write(async () => {
        const id = control.dataset.id;
        const target = get('issues', id);
        if (!target) return;
        const notification = data.inbox.find(item => item.issue_id === id);
        if (notification && !notification.read_at) await api(`/api/inbox/${id}`, 'PATCH', { read: true });
        data = await api();
        const destination = issueLink(target, 'inbox');
        if (location.hash === destination) render();
        else location.hash = destination;
      });
      break;
    case 'notification-read':
      write(async () => {
        const id = control.dataset.id;
        const notification = data.inbox.find(item => item.issue_id === id);
        if (notification) await api(`/api/inbox/${id}`, 'PATCH', { read: !notification.read_at });
        await refreshQueueState();
      });
      break;
    case 'notification-snooze':
      openForm('Snooze notification', 'inbox-snooze', snoozeHoursField(), 'Snooze', control.dataset.id);
      break;
    case 'notification-unsnooze':
      write(async () => {
        await api(`/api/inbox/${control.dataset.id}`, 'PATCH', { snooze_hours: null });
        await refreshQueueState();
      });
      break;
    case 'inbox-read-all':
      write(async () => {
        await api('/api/inbox/read-all', 'PATCH', {});
        await refreshQueueState();
      });
      break;
    case 'revoke-invite':
      write(async () => {
        await api(`/api/settings/invitations/${control.dataset.id}`, 'DELETE', {});
        await refreshSettings();
        toast('Invitation revoked');
      });
      break;
    case 'copy-invite': {
      const link = document.querySelector('#invitation-link');
      const status = document.querySelector('#invite-copy-status');
      navigator.clipboard.writeText(link.value).then(() => { status.textContent = 'Invitation link copied'; }).catch(() => {
        link.select();
        status.textContent = 'The link is selected. Copy it to share.';
      });
      break;
    }
    case 'clear-filters': {
      for (const key of Object.keys(filterDefinitions())) filters[key] = '';
      filters.query = '';
      document.querySelector('#issue-query').value = '';
      document.querySelectorAll('#property-filters select').forEach(select => { select.value = ''; });
      renderResults();
      break;
    }
    case 'remove-filter': {
      const key = control.dataset.key;
      filters[key] = '';
      document.querySelector(`[data-filter="${key}"]`).value = '';
      renderResults();
      document.querySelector('[popovertarget="property-filters"]').focus();
      break;
    }
    case 'clear-selection': {
      const anchor = visibleIssueLinks().find(link => link.dataset.issueLink === selectionAnchor);
      clearIssueSelection();
      (anchor || visibleIssueLinks()[0])?.focus({ preventScroll: true });
      break;
    }
    case 'bulk-archive': applySelection('archived', context().page !== 'archive'); break;
    case 'create-issue':
      if (searchDialog.open) searchDialog.close();
      issueForm();
      break;
    case 'create-project': projectForm(); break;
    case 'create-initiative':
      if (searchDialog.open) searchDialog.close();
      initiativeForm();
      break;
    case 'edit-initiative': if (context().item?.can_manage) initiativeForm(context().item); break;
    case 'copy-initiative':
      write(async () => {
        await navigator.clipboard.writeText(location.href);
        toast('Initiative link copied');
      });
      break;
    case 'archive-initiative': {
      const { item } = context();
      if (!item?.can_manage) break;
      document.querySelector('#initiative-actions:popover-open')?.hidePopover();
      const action = item.archived_at ? 'Restore initiative' : 'Archive initiative';
      openForm(action, 'initiative-archive', `<p>${action} “${escape(item.name)}”?</p>`, action, item.id);
      break;
    }
    case 'manage-initiative-projects': if (context().item?.can_manage) initiativeProjectsForm(context().item); break;
    case 'post-initiative-update': if (context().item) initiativeUpdateForm(context().item); break;
    case 'filter-initiatives':
      initiativeFilter = control.dataset.value;
      render();
      main.querySelector(`[data-value="${initiativeFilter}"]`)?.focus();
      break;
    case 'roadmap-today': {
      if (roadmap.pivot !== todayDay()) { roadmap.pivot = todayDay(); render(); }
      else {
        const viewport = main.querySelector('.roadmap-viewport');
        if (viewport) positionRoadmap(viewport);
      }
      main.querySelector('[data-action="roadmap-today"]')?.focus({ preventScroll: true });
      break;
    }
    case 'roadmap-shift': {
      const { step } = control.dataset;
      roadmap.pivot += Number(step) * roadmapScales[roadmap.zoom][2];
      render();
      main.querySelector(`[data-action="roadmap-shift"][data-step="${step}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'create-cycle': cycleForm(); break;
    case 'edit-project': projectForm(context().item); break;
    case 'edit-roadmap-dates': roadmapDatesForm(get('projects', control.dataset.id)); break;
    case 'add-project-dependency': projectDependencyForm(context().item); break;
    case 'view-project-dependency': viewProjectDependency(get('projects', control.dataset.id), get('projects', control.dataset.target)); break;
    case 'edit-cycle': cycleForm(context().item); break;
    case 'copy-issue':
      if (issue) write(async () => {
        await navigator.clipboard.writeText(new URL(issueLink(issue, 'issues'), location.href).href);
        document.querySelector('#issue-actions:popover-open')?.hidePopover();
        toast('Issue link copied');
      });
      break;
    case 'create-child': if (issue) issueForm(null, issue); break;
    case 'add-relation': relationForm(issue); break;
    case 'remove-relation':
      if (issue) write(() => changeRelation(issue.id, 'DELETE', {}, control.dataset.id));
      break;
    case 'edit-issue': if (issue) issueForm(issue); break;
    case 'edit-title': inlineIssueForm(issue, 'title'); break;
    case 'edit-description': inlineIssueForm(issue, 'description'); break;
    case 'cancel-inline': if (issue) refreshDetail(issue); refreshLive(); break;
    case 'save-view':
      document.querySelector('#display-options:popover-open')?.hidePopover();
      viewForm();
      break;
    case 'delete-view': {
      const view = savedView();
      if (!view) break;
      openForm('Remove saved view', 'remove-view', `<p>Remove ${escape(view.name)} from saved views?</p>`, 'Remove view', view.id);
      break;
    }
    case 'archive-issue':
      if (!issue) break;
      write(async () => {
        await api(`/api/issues/${issue.id}/archive`, 'PATCH', { archived: !issue.archived_at });
        data = await api();
        render();
        toast(`${issue.identifier} ${issue.archived_at ? 'restored' : 'archived'}`);
      });
      break;
  }
});

document.addEventListener('input', event => {
  if (event.target.id === 'queue-query') {
    queueQuery = event.target.value;
    displayQueue();
  }
  if (event.target.id === 'issue-query') {
    filters.query = event.target.value;
    renderResults();
  }
  if (event.target.id === 'workspace-search') searchResults(event.target.value);
  if (event.target.id === 'relation-query') updateRelationPicker(event.target.value);
});

document.addEventListener('change', event => {
  const target = event.target;
  const roadmapField = { 'roadmap-scale': 'zoom', 'initiative-project-layout': 'layout', 'initiative-project-status': 'status' }[target.id];
  if (roadmapField) {
    roadmap[roadmapField] = target.value;
    render();
    document.getElementById(target.id)?.focus({ preventScroll: true });
  }
  if (target.name === 'team_id' && editing?.kind === 'initiative' && target.form?.id === 'editor-form') {
    document.querySelector('#initiative-owner-field').innerHTML = initiativeOwnerField(target.value, target.form.elements.owner_id.value);
  }
  if (target.dataset.rowAssignee) {
    const issue = get('issues', target.dataset.rowAssignee);
    if (!issue) return;
    const assignee = target.value || null;
    target.value = issue.assignee_id ?? '';
    if (assignee !== issue.assignee_id) write(async () => {
      await api(`/api/issues/${issue.id}`, 'PATCH', { assignee_id: assignee });
      data = await api();
      renderResults();
      document.querySelector(`[data-row-assignee="${issue.id}"]`)?.focus();
    });
  }
  if (target.name === 'schedule_enabled' && editing?.kind === 'rollover-settings') {
    target.form.querySelector('.cycle-schedule-fields').disabled = !target.checked;
  }
  if (target.name === 'estimate_enabled' && editing?.kind === 'estimate-settings') {
    target.form.querySelector('.estimate-settings-fields').disabled = !target.checked;
  }
  if (target.matches('input[data-select-issue], #select-all')) {
    const issues = shownIssues();
    const ids = target.id === 'select-all' ? issues.map(issue => issue.id) : [target.value];
    selectionAnchor = target.id === 'select-all' ? undefined : target.value;
    rangeBase = undefined;
    for (const id of ids) {
      if (target.checked) selection.add(id);
      else selection.delete(id);
    }
    renderSelection(issues, true);
  }
  if (target.dataset.bulk && target.value) {
    const property = target.dataset.bulk;
    const value = property === 'priority' ? Number(target.value) : target.value === 'none' ? null : target.value;
    target.value = '';
    applySelection(property, value);
  }
  if (target.dataset.property) {
    const issue = openedIssue();
    const field = target.dataset.property;
    const value = field === 'priority' || field === 'estimate' && target.value !== '' ? Number(target.value) : target.value || null;
    const error = document.querySelector('#property-error');
    const comment = document.querySelector('#comment-input')?.value;
    if (!issue || writePending) {
      if (issue) target.value = issue[field] ?? '';
      return;
    }
    target.disabled = true;
    write(async () => {
      try {
        await api(`/api/issues/${issue.id}`, 'PATCH', { [field]: value });
        data = await api();
        renderResults();
        if (openedIssue()?.id !== issue.id) return;
        renderDetail(issue.identifier);
        const commentInput = document.querySelector('#comment-input');
        if (commentInput && comment) commentInput.value = comment;
        document.querySelector(`[data-property="${field}"]`)?.focus();
      } catch (failure) {
        target.value = issue[field] ?? '';
        error.textContent = failure.message;
      } finally {
        target.disabled = false;
      }
    });
  }
  if (target.dataset.filter) {
    filters[target.dataset.filter] = target.value;
    renderResults();
  }
  if (target.dataset.display) {
    const preferences = displayPreferences();
    preferences[target.dataset.display] = target.checked;
    localStorage.setItem(`relay-display:${data.viewer}:${scope}`, JSON.stringify(preferences));
    renderResults();
  }
  if (target.name === 'template_id' && editing?.kind === 'issue' && !editing.id) applyIssueTemplate(target.form, target.value);
  if (target.name === 'team_id' && editing?.kind === 'issue' && target.closest('#editor-form')) {
    restoreTemplateFields(target.form);
    document.querySelector('#status-field').innerHTML = statusField(target.value, null, !editing.id);
    document.querySelector('#project-field').innerHTML = projectField(target.value);
    document.querySelector('#milestone-field').replaceChildren();
    document.querySelector('#cycle-field').innerHTML = cycleField(target.value);
    document.querySelector('#parent-field').innerHTML = parentField(target.value);
    const assignee = target.form.elements.assignee_id.value;
    const selectedLabels = new FormData(target.form).getAll('label_ids');
    document.querySelector('#issue-label-field').innerHTML = issueLabelField(target.value, selectedLabels);
    document.querySelector('#assignee-field').innerHTML = field('assignee_id', 'Assignee', assigneesFor(target.value), assignee, 'Unassigned');
    const estimateField = document.querySelector('#estimate-field');
    const team = get('teams', target.value);
    const rawEstimate = target.form.elements.estimate?.value;
    const selectedEstimate = rawEstimate !== '' && estimateOptions(team).some(option => option.id === Number(rawEstimate)) ? Number(rawEstimate) : null;
    estimateField.hidden = !team?.estimate_enabled;
    estimateField.innerHTML = issueEstimateField(target.value, selectedEstimate);
    const templateField = document.querySelector('#issue-template-field');
    if (templateField) {
      templateField.innerHTML = issueTemplateField(target.value);
      applyDefaultIssueTemplate(target.form, target.value);
    }
  }
  if (target.name === 'project_id' && editing?.kind === 'issue' && target.closest('#editor-form')) {
    document.querySelector('#milestone-field').innerHTML = milestoneField(target.value);
  }
  if (target.form?.id === 'editor-form' && editing?.kind === 'issue') updateComposerProperties(target.form);
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (form.id === 'inline-issue-form') {
    event.preventDefault();
    const issue = openedIssue();
    if (!issue) return;
    const property = form.dataset.property;
    const value = new FormData(form).get('value');
    write(async () => {
      await api(`/api/issues/${issue.id}`, 'PATCH', { [property]: value, if_updated_at: form.dataset.version });
      data = await api();
      renderResults();
      if (openedIssue()?.id !== issue.id) return;
      refreshDetail(issue);
      issueDialog.querySelector(`[data-action="edit-${property}"]`)?.focus();
    }, form);
  }
  if (form.id === 'account-form') {
    event.preventDefault();
    write(async () => {
      const body = Object.fromEntries(new FormData(form));
      const mode = form.dataset.mode;
      if (mode === 'join') body.token = currentRoute().token;
      await api({ setup: '/api/setup', join: '/api/invitations/accept', 'sign-in': '/api/sign-in' }[mode], 'POST', body);
      if (mode === 'join') history.replaceState(null, '', '#mine');
      await initialize();
    }, form);
  }
  if (form.id === 'editor-form') {
    event.preventDefault();
    write(async () => {
      if (editing.kind === 'remove-draft') {
        removeDraft(editing.id);
        formDialog.close();
        render();
        return;
      }
      if (['invitation', 'team-access'].includes(editing.kind)) return submitSettings(form);
      if (['triage-settings', 'triage-action', 'inbox-snooze', 'rollover-settings'].includes(editing.kind)) return submitQueueForm(form);
      if (['milestone', 'remove-milestone'].includes(editing.kind)) return submitMilestone(form);
      if (editing.kind === 'project-update') return submitProjectUpdate(form);
      if (editing.kind === 'move-issue') return submitIssueMove(form);
      if (editing.kind === 'estimate-settings') {
        const { id } = editing;
        const fields = form.elements;
        return updateSettingsResource(`teams/${id}/estimates`, 'PATCH', {
          enabled: fields.estimate_enabled.checked, scale: fields.scale.value, extended: fields.extended.checked,
          allow_zero: fields.allow_zero.checked, include_unestimated: fields.include_unestimated.checked,
        }, `[data-action="team-estimates"][data-id="${id}"]`);
      }
      if (editing.kind === 'issue-relation') return changeRelation(editing.id, 'POST', Object.fromEntries(new FormData(form)));
      if (['add-project-dependency', 'view-project-dependency', 'project-schedule'].includes(editing.kind)) {
        const { id, kind, blocked, canEdit, previousDates } = editing;
        const values = new FormData(form);
        if (kind === 'add-project-dependency') {
          const related = values.get('project');
          const [source, target] = values.get('direction') === 'blocks' ? [id, related] : [related, id];
          await api(`/api/projects/${source}/dependencies/${target}`, 'PATCH', {});
        }
        if (kind === 'view-project-dependency' && canEdit) await api(`/api/projects/${id}/dependencies/${blocked}`, 'DELETE', {});
        if (kind === 'project-schedule') await saveRoadmapDates(previousDates, values.get('start_date'), values.get('target_date'));
        data = await api();
        formDialog.close();
        render();
        return;
      }
      if (['initiative-projects', 'initiative-update', 'initiative-archive'].includes(editing.kind)) {
        const { id, kind } = editing;
        const item = get('initiatives', id);
        const path = `/api/initiatives/${id}`;
        const values = new FormData(form);
        if (kind === 'initiative-projects') {
          const selected = values.getAll('project_ids');
          await api(`${path}/projects`, 'PATCH', {
            link_ids: selected.filter(id => !editing.projectIds.includes(id)),
            unlink_ids: editing.projectIds.filter(id => !selected.includes(id)),
          });
        }
        if (kind === 'initiative-update') await api(`${path}/updates`, 'POST', Object.fromEntries(values));
        if (kind === 'initiative-archive') await api(path, 'PATCH', { archived: !item.archived_at });
        data = await api();
        formDialog.close();
        if (kind === 'initiative-update' && !scope.endsWith('/activity')) location.hash = `#initiatives/${id}/activity`;
        else render();
        return;
      }
      if (editing.kind === 'issue-template') {
        const { id, teamId } = editing;
        const fields = new FormData(form);
        const values = { ...Object.fromEntries(fields), team_id: teamId, label_ids: fields.getAll('label_ids') };
        for (const key of ['status_id', 'assignee_id', 'project_id']) values[key] ||= null;
        for (const key of ['priority', 'estimate']) values[key] = fields.get(key) ? Number(fields.get(key)) : null;
        return updateSettingsResource(id ? `templates/${id}` : 'templates', id ? 'PATCH' : 'POST', values, result => `[data-action="edit-template"][data-id="${result.id}"]`);
      }
      if (editing.kind === 'template-defaults') {
        const { id } = editing;
        const values = new FormData(form);
        return updateSettingsResource(`teams/${id}/template-defaults`, 'PATCH', { member: values.get('member') || null, intake: values.get('intake') || null }, '[data-action="template-defaults"]');
      }
      if (editing.kind === 'workflow-status' || editing.kind === 'remove-workflow-status') {
        const { kind, teamId, id } = editing;
        const values = Object.fromEntries(new FormData(form));
        const path = `teams/${teamId}/statuses${id ? `/${id}` : ''}`;
        if (kind === 'remove-workflow-status') return updateSettingsResource(path, 'DELETE', values, `[data-action="edit-workflow-status"][data-id="${values.replacement_id}"]`);
        return updateSettingsResource(path, id ? 'PATCH' : 'POST', values, result => `[data-action="edit-workflow-status"][data-id="${result.id}"]`);
      }
      if (editing.kind === 'label') {
        const { teamId, id } = editing;
        const values = { ...Object.fromEntries(new FormData(form)), team_id: teamId };
        return updateSettingsResource(id ? `labels/${id}` : 'labels', id ? 'PATCH' : 'POST', values, result => `[data-action="edit-label"][data-id="${result.id}"]`);
      }
      if (editing.kind !== 'remove-view') return submitEditor(form);
      await api(`/api/views/${editing.id}`, 'DELETE', {});
      data = await api();
      formDialog.close();
      location.hash = '#views';
    }, form);
  }
  if (form.id === 'comment-form') {
    event.preventDefault();
    const issue = openedIssue();
    if (!issue) return;
    const body = Object.fromEntries(new FormData(form));
    write(async () => {
      await api(`/api/issues/${issue.id}/activity`, 'POST', body);
      data = await api();
      renderDetail(issue.identifier);
      document.querySelector('#comment-input').focus();
    }, form);
  }
});

document.addEventListener('keydown', event => {
  if (!data) return;
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && formDialog.open && formDialog.classList.contains('issue-composer')) {
    event.preventDefault();
    const form = formDialog.querySelector('#editor-form');
    if (form.querySelector('.composer-dismiss').hidden) form.requestSubmit();
    return;
  }
  if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyC' && !formDialog.open && !searchDialog.open && !event.target.closest('input, textarea, select, [contenteditable]')) {
    event.preventDefault();
    issueForm(null, null, null, true);
    return;
  }
  if (event.altKey && !event.metaKey && !event.ctrlKey && event.code === 'KeyF' && !formDialog.open && !searchDialog.open && !event.target.closest('input, textarea, select, [contenteditable]')) {
    const favorite = currentFavoriteControl();
    if (favorite) { event.preventDefault(); favorite.click(); }
    return;
  }
  if (event.key === 'Escape' && event.target.id === 'issue-query') {
    event.preventDefault();
    showViewSearch(false);
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f' && !issueDialog.open && !formDialog.open && !searchDialog.open && document.querySelector('#issue-search-bar')) {
    event.preventDefault();
    showViewSearch(true);
    return;
  }
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'b' && !issueDialog.open && !formDialog.open && !searchDialog.open && !event.target.closest('input, textarea, select, [contenteditable]')) {
    const button = main.querySelector(`[data-layout="${layout === 'board' ? 'list' : 'board'}"]`);
    if (button) { event.preventDefault(); button.click(); }
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a' && event.target.closest('[data-issue-link]')) {
    event.preventDefault();
    const issues = shownIssues();
    for (const issue of issues) selection.add(issue.id);
    selectionAnchor = rangeBase = undefined;
    renderSelection(issues, true);
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'm' && issueDialog.open && !formDialog.open && !searchDialog.open) {
    const move = issueDialog.querySelector('[data-action="move-issue"]');
    if (move) { event.preventDefault(); move.click(); }
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (!formDialog.open) search();
    return;
  }
  if (searchDialog.open && ['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
    const results = [...searchDialog.querySelectorAll('.search-result')];
    const index = results.indexOf(document.activeElement);
    if (event.key === 'Enter' && index >= 0) return;
    event.preventDefault();
    if (event.key === 'Enter') results[0]?.click();
    if (event.key === 'ArrowDown') results[(index + 1) % results.length]?.focus();
    if (event.key === 'ArrowUp') results[index <= 0 ? results.length - 1 : index - 1]?.focus();
    return;
  }
  if (event.target.closest('input, textarea, select, [contenteditable]') || event.ctrlKey || event.metaKey || event.altKey || formDialog.open || searchDialog.open) return;
  const key = event.key.toLowerCase();
  const relationRow = event.target.closest('[data-issue-link]')?.closest('.issue-row, .board-item');
  const relationIssue = issueDialog.open ? openedIssue() : get('issues', relationRow?.querySelector('.issue-check').value);
  const relationKind = { b: 'blocked-by', x: 'blocks', r: 'related' }[key];
  if (relationIssue && !relationIssue.archived_at) {
    if (key === 'm') { relationPrefix = Date.now(); return; }
    if (relationKind && Date.now() - relationPrefix < 900) {
      relationPrefix = 0;
      event.preventDefault();
      relationForm(relationIssue, relationKind);
      return;
    }
  }
  relationPrefix = 0;
  if (issueDialog.open) {
    const estimate = event.shiftKey && key === 'e' && issueDialog.querySelector('[data-property="estimate"]');
    if (estimate) { event.preventDefault(); estimate.focus(); return; }
    const actions = { '1': 'triage-accept', '2': 'triage-decline', '3': 'triage-duplicate', h: 'triage-snooze' };
    const action = event.shiftKey && key === 's' ? 'issue-subscription' : !event.shiftKey ? actions[key] : null;
    const button = action && issueDialog.querySelector(`[data-action="${action}"]`);
    if (button) {
      event.preventDefault();
      button.click();
      return;
    }
  } else {
    if (key === 'g') navigationPrefix = Date.now();
    if (key === 'i' && Date.now() - navigationPrefix < 900) {
      event.preventDefault();
      navigationPrefix = 0;
      location.hash = '#inbox';
      return;
    }
    if (document.querySelector('#queue-results')) {
      const links = [...document.querySelectorAll('.queue-link')];
      const index = links.indexOf(document.activeElement);
      if (['j', 'k', 'arrowdown', 'arrowup'].includes(key)) {
        const step = ['j', 'arrowdown'].includes(key) ? 1 : -1;
        links[index === -1 ? 0 : Math.max(0, Math.min(links.length - 1, index + step))]?.focus();
        event.preventDefault();
      }
      if (index !== -1 && (key === 'u' || key === 'h')) {
        const action = key === 'u' ? 'notification-read' : 'notification-snooze';
        const button = links[index].closest('.queue-row').querySelector(`[data-action="${action}"]`);
        if (button) { event.preventDefault(); button.click(); }
      }
    }
  }
  if (!issueDialog.open && document.querySelector('#issue-results')) {
    const openPopover = document.querySelector(':popover-open');
    if (event.shiftKey && key === 'v') {
      event.preventDefault();
      main.querySelector('[popovertarget="display-options"]')?.click();
      return;
    }
    if (key === 'escape' && !openPopover) {
      if (previewId) {
        const current = visibleIssueLinks().find(link => link.dataset.issueLink === previewId);
        previewId = undefined;
        renderPreview();
        current?.focus({ preventScroll: true });
        return;
      }
      if (selection.size) clearIssueSelection();
    }
    if (['j', 'k', 'arrowdown', 'arrowup'].includes(key) && !openPopover && !event.target.closest('#bulk-actions')) {
      const links = visibleIssueLinks();
      const index = event.target.closest('#issue-preview') ? links.findIndex(link => link.dataset.issueLink === previewId) : links.indexOf(document.activeElement);
      const step = ['j', 'arrowdown'].includes(key) ? 1 : -1;
      const next = links[index === -1 ? 0 : Math.max(0, Math.min(links.length - 1, index + step))];
      if (next) {
        if (event.shiftKey) selectIssueRange(next, links[index]);
        next.focus();
        if (previewId) { previewId = next.dataset.issueLink; renderPreview(); }
        event.preventDefault();
      }
    }
    const focusedIssue = event.target.closest('[data-issue-link]');
    const previewLink = focusedIssue || (!event.target.closest('button, a') && main.querySelector('[data-issue-link]:hover'));
    if (previewLink && key === ' ' && !openPopover) {
      event.preventDefault();
      if (!event.repeat) {
        previewId = previewLink.dataset.issueLink === previewId ? undefined : previewLink.dataset.issueLink;
        renderPreview();
      }
    }
    if (focusedIssue && key === 'x') {
      event.preventDefault();
      focusedIssue.closest('.issue-row, .board-item').querySelector('.issue-check').click();
    }
  }
  if (event.key.toLowerCase() === 'c') { event.preventDefault(); issueForm(); }
  if (event.key === '/') { event.preventDefault(); search(); }
});

function dropChange(lane) {
  if (!lane || !dragged) return null;
  const key = lane.dataset.lane;
  if (filters.group === 'assignee') {
    const assignee = key === 'none' ? null : key;
    if (assignee && !data.assignable[dragged.team_id]?.includes(assignee)) return null;
    return assignee !== dragged.assignee_id ? { assignee_id: assignee } : null;
  }
  if (filters.group === 'priority') return Number(key) !== dragged.priority ? { priority: Number(key) } : null;
  if (awaitingTriage(dragged)) return null;
  const status = statusesFor(dragged.team_id).find(item => statusLaneKey(item) === key);
  return status && status.category !== 'triage' && status.id !== dragged.status_id ? { status_id: status.id } : null;
}

document.addEventListener('dragstart', event => {
  const card = event.target.closest('[data-drag]');
  if (!card) return;
  dragged = get('issues', card.dataset.drag);
  event.dataTransfer.setData('text/plain', dragged.identifier);
  event.dataTransfer.effectAllowed = 'move';
});

document.addEventListener('dragover', event => {
  const lane = event.target.closest('[data-lane]');
  if (!dropChange(lane)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  document.querySelector('.drop-target')?.classList.remove('drop-target');
  lane.classList.add('drop-target');
});

document.addEventListener('dragend', () => {
  dragged = null;
  document.querySelector('.drop-target')?.classList.remove('drop-target');
  refreshLive();
});

document.addEventListener('drop', event => {
  const lane = event.target.closest('[data-lane]');
  const change = dropChange(lane);
  if (!change) return;
  event.preventDefault();
  const issue = dragged;
  write(async () => {
    await api(`/api/issues/${issue.id}`, 'PATCH', change);
    data = await api();
    render();
    toast(`${issue.identifier} updated`);
  });
});

issueDialog.addEventListener('cancel', event => {
  event.preventDefault();
  const form = document.querySelector('#inline-issue-form');
  const issue = openedIssue();
  if (form && issue) {
    const property = form.dataset.property;
    refreshDetail(issue);
    issueDialog.querySelector(`[data-action="edit-${property}"]`)?.focus();
    refreshLive();
  } else {
    closeIssue();
  }
});
for (const dialog of [issueDialog, formDialog, searchDialog]) dialog.addEventListener('close', refreshLive);
formDialog.addEventListener('cancel', event => {
  if (!formDialog.classList.contains('issue-composer')) return;
  event.preventDefault();
  const prompt = formDialog.querySelector('.composer-dismiss');
  if (prompt && !prompt.hidden) {
    prompt.hidden = true;
    formDialog.querySelector('[name="title"]').focus();
  } else dismissForm();
});
main.addEventListener('focusin', event => {
  const link = event.target.closest('[data-issue-link]');
  if (link) highlightedIssueId = link.dataset.issueLink;
});
document.addEventListener('focusout', () => setTimeout(refreshLive, 0));
window.addEventListener('hashchange', () => {
  if (!data || currentRoute().page === 'join') initialize();
  else updateRoute();
});

await initialize();
