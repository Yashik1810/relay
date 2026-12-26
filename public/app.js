import { accountPage, escape, roleNames, settingsPage } from './accounts.js';
import { connectQueueSplitter, inboxActivity, inboxDocumentActor, inboxItems, inboxNoticeId, inboxRows, isSnoozed, isUnread, notificationActions, queueTabs, sizeQueueRail, timestamp, triageButtons, triageRows } from './queues.js';
import { effortPoints, estimateOptions, estimateScales } from './estimation.js';
import { priorityIcon, priorityNames } from './priority.js';
import { icon } from './icons.js';
import { connectMarkdownReferences, renderMarkdown } from './markdown.js';
import { attachmentPath, mentionText } from './markdown-config.js';
import { connectEditorReferences, hasPendingUploads, markdownEditor, resetEditorSource } from './editor.js';
import { dayValue, dependencyConflict, disconnectRoadmap, initiativeDetail, initiativeDirectory, initiativeStatuses, initiativeUpdateLink, isoDay, linkedProjects, positionRoadmap, projectHealthIcon, projectRoadmap, projectStatusIcon, relatedInitiatives, roadmapControls, todayDay } from './initiatives.js';
import { initiativeDirectorySettings, planningViewMenu, projectDirectorySettings, projectSorts, projectStatuses, projectViewScope, roadmapScales } from './planning-views.js';
import { documentAutosave, documentDetail, documentDirectory, documentDirectoryRows, documentFields, documentGroup, documentIcons, documentLocation } from './documents.js';
import { intakeBuilder, intakeDirectory, intakeFormLink, intakeSettingsLink, intakeTeamLink, manageIntakePage, readIntakeBuilder, rebuildIntakeFields, requestPage, syncResponseFields, updateIntakeBuilderPreview } from './intake.js';
import { followupLink, publicFollowupPage, requestDetail, requestDirectory, requestLink, requestRows, responseBadge, trackingIssueOptions } from './customer-requests.js';
import { notificationEvents } from './notification-events.js';

const main = document.querySelector('#main');
const sidebar = document.querySelector('#sidebar');
const issueDialog = document.querySelector('#issue-dialog');
const formDialog = document.querySelector('#form-dialog');
const searchDialog = document.querySelector('#search-dialog');
const notice = document.querySelector('#notice');
const mobileNavQuery = matchMedia('(max-width: 700px)');
const singlePaneQueue = matchMedia('(max-width: 850px)');
const navBackdrop = document.querySelector('.nav-backdrop');
const statusMarks = { triage: 'triage', completed: 'check', canceled: 'close' };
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
const inboxSelection = new Set();
const personalActivity = new WeakMap();
const commentDrafts = new Map();
const replyDrafts = new Map();
const openThreads = new Set();
const quickReactions = [['👍', 'Thumbs up'], ['❤️', 'Heart'], ['🎉', 'Celebrate'], ['👀', 'Eyes'], ['🚀', 'Rocket'], ['✅', 'Check mark'], ['🙌', 'Raised hands'], ['😄', 'Smile']];
const personalTabs = [['assigned', 'Assigned'], ['created', 'Created'], ['subscribed', 'Subscribed'], ['activity', 'Activity']];
const projectHealth = { on_track: { label: 'On track', color: 'green' }, at_risk: { label: 'At risk', color: 'gold' }, off_track: { label: 'Off track', color: 'rose' } };
const projectDisplays = new Map();
let projectViewDraft;

let data;
const documentDisplay = { query: '', sort: 'updated', layout: 'table', favorites: false };
let documentLoad;
let lastDocumentVisit;
let lastDocumentFocus;
let inboxDocumentLoad;
let documentSearchTimer;
let intakeRequest;
let intakeManagement;
let customerPage;
let publicFollowup;
let customerMessage;
const customerFilters = { query: '', team: '', account: '', status: '', response: '', resolution: '' };
let collapsedGroups = new Set();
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
let focusAfterSidebarNavigation = false;
let settings;
let live;
let liveDirty = false;
let liveLoading = false;
let liveStatus = 'Connecting';
let queueTab = 'all';
let queueQuery = '';
let inboxOldestFirst = localStorage.getItem('relay-inbox-order') === 'oldest';
let inboxListOnly = localStorage.getItem('relay-inbox-list-only') === 'true';
let focusInboxTitle = false;
let snoozeTimer;
let navigationPrefix = 0;
let relationPrefix = 0;
let showProjectProperties = matchMedia('(min-width: 701px)').matches;
let detailExpanded = false;
let focusIssueDetail;
let detailAnchor;
let viewSearchOpen = false;
let previewId;
let highlightedIssueId;
let quickIssue;
let selectionAnchor;
let rangeBase;
let initiativeFilters = {};
let initiativeViewDraft;
let initiativePreviewId;
let initiativePreviewOrigin;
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
const cyclesFor = (team, selected) => data.cycles.filter(cycle => cycle.team_id === team && (!cycle.archived_at || cycle.id === selected));
const teamCycle = (team, section) => {
  const cycles = cyclesFor(team);
  return section === 'current' ? cycles.find(cycle => cycleState(cycle) === 'Current')
    : section === 'upcoming' ? cycles.findLast(cycle => cycleState(cycle) === 'Upcoming') : undefined;
};
const projectsFor = (team, selected) => data.projects.filter(project => (!project.archived_at || project.id === selected)
  && data.projectTeams.some(link => link.project_id === project.id && link.team_id === team));
const milestonesFor = project => data.milestones.filter(milestone => milestone.project_id === project);
const updatesFor = project => data.projectUpdates.filter(update => update.project_id === project);
const rolloverFor = cycle => data.cycleRollovers.find(rollover => rollover.cycle_id === cycle);
const assigneesFor = (team, current) => data.people.filter(person => data.assignable[team]?.includes(person.id) || person.id === current);
const labelsFor = issue => data.issueLabels.filter(link => link.issue_id === issue.id).map(link => get('labels', link.label_id));
function issueLink(issue, target = scope && scope !== 'inbox' ? scope : 'issues') {
  const query = new URLSearchParams({ issue: issue.identifier });
  const route = currentRoute();
  if (target === scope && route.milestone) query.set('milestone', route.milestone);
  if (target === scope && scope === 'mine' && tab !== 'assigned') query.set('tab', tab);
  if (target === scope && target.startsWith('archive') && route.team) query.set('team', route.team);
  return `#${target.split('/').map(encodeURIComponent).join('/')}?${query}`;
}
const aliasIds = issue => data.issueAliases.filter(alias => alias.issue_id === issue.id).map(alias => alias.identifier);

const markdownLookups = new WeakMap();

function markdownDirectory() {
  if (!markdownLookups.has(data)) {
    const issues = new Map(data.issues.map(issue => [issue.identifier.toLowerCase(), issue]));
    const byId = new Map(data.issues.map(issue => [issue.id, issue]));
    for (const alias of data.issueAliases) issues.set(alias.identifier.toLowerCase(), byId.get(alias.issue_id));
    markdownLookups.set(data, { issues, people: new Map(data.people.map(person => [person.id, person])) });
  }
  return markdownLookups.get(data);
}

connectMarkdownReferences({
  person: id => {
    if (!data) return;
    const visible = markdownDirectory().people.get(id);
    const candidates = formDialog.open && editing?.mentionable || (scope === `documents/${documentLoad?.id}` ? documentLoad?.detail?.mentionable
      : scope === 'inbox' && currentRoute().notice === inboxDocumentLoad?.id ? inboxDocumentLoad?.detail?.mentionable : null);
    return visible || candidates?.find(person => person.id === id);
  },
  issue: identifier => {
    const issue = data && markdownDirectory().issues.get(identifier.toLowerCase());
    return issue && issueLink(issue);
  },
});

connectEditorReferences((kind, query, team, documentMention) => {
  if (!data) return [];
  if (kind === 'people') {
    if (documentMention) return (editing?.mentionable || []).filter(person => person.name.toLowerCase().includes(query))
      .slice(0, 8).map(person => ({ label: person.name, value: mentionText(person) }));
    const available = new Set(data.mentionable?.[team] || []);
    return data.people.filter(person => person.id !== data.viewer && available.has(person.id) && person.name.toLowerCase().includes(query))
      .slice(0, 8).map(person => ({ label: person.name, value: mentionText(person) }));
  }
  const found = new Map();
  for (const [identifier, issue] of markdownDirectory().issues) {
    if (!issue || issue.archived_at) continue;
    const rank = identifier === query ? 0 : identifier.startsWith(query) ? 1 : issue.title.toLowerCase().includes(query) ? 2 : 3;
    if (rank < (found.get(issue.id)?.rank ?? 3)) found.set(issue.id, { rank, identifier: issue.identifier, label: issue.title, value: issue.identifier });
  }
  return [...found.values()].sort((a, b) => a.rank - b.rank).slice(0, 8);
});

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

function toast(message, undo) {
  clearTimeout(notifyTimer);
  notice.textContent = message;
  if (undo) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'button compact toast-undo';
    control.textContent = 'Undo';
    control.addEventListener('click', () => write(undo));
    notice.append(control);
  }
  notifyTimer = setTimeout(() => {
    if (!notice.contains(document.activeElement)) notice.textContent = '';
  }, undo ? 8000 : 4000);
}

function currentRoute() {
  const [page, query] = location.hash.slice(1).split('?');
  const params = new URLSearchParams(query);
  return { page: page || 'issues', tab: params.get('tab'), issue: params.get('issue'), notice: params.get('notice'), review: params.get('review'), milestone: params.get('milestone'),
    focus: params.get('focus'), team: params.get('team'), viewType: params.get('type'), token: page === 'join' ? params.get('token') : null };
}

function routeWithParameter(name, value) {
  const [path, query] = location.hash.split('?');
  const params = new URLSearchParams(query);
  if (value) params.set(name, value);
  else params.delete(name);
  const next = params.toString();
  return path + (next ? `?${next}` : '');
}

function replaceRouteParameter(name, value) {
  history.replaceState(null, '', routeWithParameter(name, value));
}

function updateRoute() {
  const route = currentRoute();
  if (route.page === 'requests' && route.team) customerFilters.team = route.team;
  const scopeChanged = route.page !== scope;
  const previousProject = scope?.match(/^projects\/([^/]+)/)?.[1];
  if (scopeChanged) {
    initiativeViewDraft = undefined;
    projectViewDraft = undefined;
    initiativePreviewId = initiativePreviewOrigin = undefined;
    lastDocumentVisit = undefined;
    lastDocumentFocus = undefined;
    if (!route.page.startsWith('settings/intake/')) intakeManagement = undefined;
    customerPage = undefined;
    customerMessage = undefined;
    scope = route.page;
    quickIssue = undefined;
    selection.clear();
    inboxSelection.clear();
    selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
    setMobileNavigation(false);
    const config = savedView()?.config;
    tab = config?.tab || 'all';
    layout = config?.layout || (localStorage.getItem('relay-layout') === 'board' ? 'board' : 'list');
    filters = { ...config?.filters };
    queueTab = scope === 'inbox' ? 'all' : 'ready';
    queueQuery = '';
    if (previousProject !== scope.match(/^projects\/([^/]+)/)?.[1]) {
      showProjectProperties = matchMedia('(min-width: 701px)').matches;
    }
    viewSearchOpen = Boolean(filters.query);
  }
  if (scope === 'mine') {
    const nextTab = personalTabs.some(([value]) => value === route.tab) ? route.tab : 'assigned';
    if (nextTab !== tab) {
      tab = nextTab;
      quickIssue = undefined;
      selection.clear();
      selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
    }
  }
  if (scope === 'inbox') queueTab = ['unread', 'snoozed', 'dismissed'].includes(route.tab) ? route.tab : 'all';
  const { page } = context();
  const previousReview = main.querySelector('#triage-detail')?.dataset.review;
  render();
  if (page === 'triage' && route.review && route.review !== previousReview && !route.issue) {
    main.querySelector('#triage-issue-title')?.focus({ preventScroll: true });
  }
  if (focusAfterSidebarNavigation) {
    focusAfterSidebarNavigation = false;
    main.focus({ preventScroll: true });
  }
  if (scopeChanged) {
    main.scrollTop = 0;
    window.scrollTo(0, 0);
  }
  if (page === 'projects') {
    if (route.focus === 'post-project-update') main.querySelector('[data-action="new-project-update"]')?.focus();
    else if (route.focus?.startsWith('project-update-')) main.querySelector(`#${CSS.escape(route.focus)}`)?.focus();
  }
  if (page === 'initiatives' && route.focus?.startsWith('initiative-update-')) main.querySelector(`#${CSS.escape(route.focus)}`)?.focus();
  if (scope === 'settings' && data.role === 'owner') refreshSettings();
}

function savedView() {
  const [page, id] = (scope || '').split('/');
  return page === 'views' && id ? get('views', id) : undefined;
}

const draftStorageKey = () => `relay-issue-drafts:${data.viewer}`;

function storedDrafts(key = draftStorageKey()) {
  try {
    const entries = JSON.parse(localStorage.getItem(key));
    return Array.isArray(entries) ? entries.filter(entry => typeof entry?.id === 'string' && entry.values?.team_id && Number.isFinite(Date.parse(entry.updated_at))) : [];
  } catch { return []; }
}

function drafts() {
  const synced = data.issueDrafts;
  const ids = new Set(synced.map(draft => draft.id));
  const local = storedDrafts().filter(draft => !ids.has(draft.id) && get('teams', draft.values.team_id))
    .map(draft => ({ id: draft.id, title: draft.values.title, team_id: draft.values.team_id, updated_at: draft.updated_at }));
  return [...synced, ...local].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

function forgetLocalDraft(id, key = draftStorageKey(), updatedAt) {
  try {
    const remaining = storedDrafts(key).filter(draft => draft.id !== id || updatedAt && draft.updated_at !== updatedAt);
    if (remaining.length) localStorage.setItem(key, JSON.stringify(remaining));
    else localStorage.removeItem(key);
  } catch { /* Keep the browser copy if its storage cannot be edited. */ }
}

async function importLocalDrafts() {
  const key = draftStorageKey();
  const viewer = data.viewer;
  const local = storedDrafts(key).filter(draft => get('teams', draft.values.team_id));
  for (const draft of local) {
    if (data?.viewer !== viewer) return;
    try {
      await api('/api/drafts/import', 'POST', { id: draft.id, values: draft.values });
      forgetLocalDraft(draft.id, key, draft.updated_at);
    } catch (error) {
      if (error.status === 401) return;
    }
  }
  if (local.length && data?.viewer === viewer) {
    liveDirty = true;
    refreshLive();
  }
}

function draftsPage() {
  const entries = drafts();
  if (!entries.length) return empty('No drafts', 'Saved issue drafts appear here on any device you sign in on.');
  return `<div class="settings-stack draft-list"><section class="settings-section" aria-label="Saved issue drafts"><ul class="settings-list">
    ${entries.map(draft => `<li><button type="button" class="draft-entry" data-action="open-draft" data-id="${escape(draft.id)}"><strong>${escape(draft.title || 'Untitled issue')}</strong>
    <span>${escape(get('teams', draft.team_id).name)} · ${dateLabel(draft.updated_at)}${draft.version ? '' : ' · On this browser'}</span></button>
    <button type="button" class="button compact" data-action="remove-draft" data-id="${escape(draft.id)}">Delete draft</button></li>`).join('')}</ul></section></div>`;
}

function archiveNavigation(deleted, resource = 'issues') {
  const team = get('teams', currentRoute().team);
  const query = team ? `?team=${encodeURIComponent(team.id)}` : '';
  const route = resource === 'issues' ? '#archive' : `#archive/${resource}`;
  const sections = [['issues', 'Issues', '#archive'], ['projects', 'Projects', '#archive/projects'], ['cycles', 'Cycles', '#archive/cycles']];
  if (data.role !== 'guest') sections.push(['initiatives', 'Initiatives', '#archive/initiatives']);
  sections.push(['documents', 'Documents', '#archive/documents']);
  return `<nav class="tabs archive-tabs" aria-label="Archive">
    <a class="tab ${deleted ? '' : 'current'}" href="${route}${query}" ${deleted ? '' : 'aria-current="page"'}>Archived</a>
    ${resource === 'documents' || data.role !== 'guest' && resource !== 'cycles' ? `<a class="tab ${deleted ? 'current' : ''}" href="${route}/deleted${query}" ${deleted ? 'aria-current="page"' : ''}>Recently deleted</a>` : ''}
    ${sections.filter(([key]) => key !== resource).map(([key, label, path]) =>
      `<a class="tab" href="${path}${deleted && key !== 'cycles' ? '/deleted' : ''}${query}">${label}</a>`).join('')}
  </nav><select class="filter-select archive-team-select" data-archive-team aria-label="Archive team">${placeholder('All teams', data.teams, team?.id)}</select>`;
}

function recentlyDeletedPage() {
  const team = get('teams', currentRoute().team);
  const items = data.deletedIssues.filter(issue => !team || issue.team_id === team.id);
  return `<section class="tracker" aria-label="Recently deleted issues">
    <div class="tracker-bar">${archiveNavigation(true)}</div>
    ${items.length ? `<ul class="deleted-issues">${items.map(issue => `<li>
      <a href="${issueLink(issue)}"><span class="issue-id">${escape(issue.identifier)}</span> <strong>${escape(issue.title)}</strong>
        <small>${escape(get('teams', issue.team_id).name)} · Recover by ${escape(dateLabel(issue.recover_until, true))}</small></a>
      <button class="button compact" type="button" data-action="recover-issue" data-id="${escape(issue.id)}" aria-label="Recover ${escape(issue.identifier)}">Recover</button></li>`).join('')}</ul>`
      : empty('No recently deleted issues', 'Deleted issues can be recovered here for 30 days.')}</section>`;
}

function planningArchivePage(resource, deleted) {
  const team = get('teams', currentRoute().team);
  const projects = resource === 'projects';
  const kind = projects ? 'project' : 'initiative';
  const action = deleted ? 'Recover' : 'Restore';
  const title = `${deleted ? 'Recently deleted' : 'Archived'} ${resource}`;
  const items = deleted ? projects ? data.deletedProjects : data.deletedInitiatives : data[resource].filter(item => item.archived_at);
  const visible = items.filter(item => !team || (projects ? (deleted ? item.team_ids.includes(team.id)
    : data.projectTeams.some(link => link.project_id === item.id && link.team_id === team.id)) : item.team_id === team.id));
  return `<section class="tracker" aria-label="${title}">
    <div class="tracker-bar">${archiveNavigation(deleted, resource)}</div>
    ${visible.length ? `<ul class="deleted-issues">${visible.map(item => `<li>
      <a href="#${resource}/${escape(item.id)}"><strong>${escape(item.name)}</strong>
        <small>${deleted ? 'Recover by ' + dateLabel(item.recover_until, true) : 'Archived ' + dateLabel(item.archived_at, true)}</small></a>
      ${deleted || item.can_manage ? `<button class="button compact" type="button" data-action="${action.toLowerCase()}-${kind}"
        data-id="${escape(item.id)}" aria-label="${action} ${escape(item.name)}">${action}</button>` : ''}</li>`).join('')}</ul>`
      : empty(`No ${title.toLowerCase()}`, deleted ? `Deleted ${resource} can be recovered here for 30 days.` : `Archived ${resource} appear here.`)}</section>`;
}

function cycleArchivePage() {
  const team = get('teams', currentRoute().team);
  const cycles = data.cycles.filter(cycle => cycle.archived_at && (!team || cycle.team_id === team.id));
  return `<section class="tracker" aria-label="Archived cycles"><div class="tracker-bar">${archiveNavigation(false, 'cycles')}</div>
    ${cycles.length ? `<ul class="deleted-issues">${cycles.map(cycle => `<li>
      <a href="#cycles/${escape(cycle.id)}"><strong>${escape(cycle.name)}</strong>
        <small>${escape(get('teams', cycle.team_id).name)} · ${dateLabel(cycle.start_date)} – ${dateLabel(cycle.end_date, true)}</small></a>
      ${data.role !== 'guest' ? `<button type="button" class="button compact" data-action="restore-cycle" data-id="${escape(cycle.id)}"
        aria-label="Restore ${escape(cycle.name)}">Restore</button>` : ''}</li>`).join('')}</ul>`
      : empty('No archived cycles', 'Archived cycles appear here.')}</section>`;
}

function documentArchivePage(deleted) {
  const team = currentRoute().team;
  const items = (deleted ? data.deletedDocuments : data.documents.filter(item => item.archived_at)).filter(item => !team
    || item.scope_kind === 'team' && item.scope_id === team
    || item.scope_kind === 'project' && data.projectTeams.some(link => link.project_id === item.scope_id && link.team_id === team)
    || item.scope_kind === 'initiative' && get('initiatives', item.scope_id)?.team_id === team);
  const label = deleted ? 'Recover' : 'Restore';
  return `<section class="tracker" aria-label="${deleted ? 'Recently deleted documents' : 'Archived documents'}">
    <div class="tracker-bar">${archiveNavigation(deleted, 'documents')}</div>
    ${items.length ? `<ul class="deleted-issues">${items.map(item => `<li><a href="#documents/${escape(item.id)}"><strong>${escape(item.title)}</strong>
      <small>${deleted ? 'Recover by ' + dateLabel(item.recover_until, true) : 'Archived ' + dateLabel(item.archived_at, true)}</small></a>
      ${item.can_manage ? `<button type="button" class="button compact" data-action="${label.toLowerCase()}-document" data-id="${escape(item.id)}" aria-label="${label} ${escape(item.title)}">${label}</button>` : ''}</li>`).join('')}</ul>`
      : empty(deleted ? 'No recently deleted documents' : 'No archived documents', deleted ? 'Deleted documents can be recovered for 30 days.' : 'Archived documents appear here.')}</section>`;
}

function currentDocumentDirectory() {
  const route = currentRoute();
  const { page, id, section } = context();
  const params = new URLSearchParams(location.hash.split('?')[1]);
  const teamPage = page === 'team' && section === 'documents';
  const kind = teamPage ? 'team' : params.get('scope') || 'workspace';
  const locationId = teamPage ? id : params.get('location');
  const item = documentLocation(data, kind, locationId);
  const unavailable = kind !== 'workspace' && !item;
  const canCreate = !unavailable && data.role !== 'guest' && !item?.archived_at && (kind !== 'project' || item?.can_edit);
  const selected = ['recent', 'mine', 'shared', 'all', 'drafts'].includes(route.tab) ? route.tab : kind === 'workspace' ? 'recent' : 'all';
  return { ...documentDisplay, kind, location: locationId, unavailable, canCreate, tab: selected };
}

function documentHeaderActions(item) {
  return `<button type="button" class="icon-button" data-action="copy-document" aria-label="Copy document link" title="Copy document link">↗</button>
    ${item.can_edit ? '<button type="button" class="button compact" data-action="edit-document">Edit</button>' : ''}
    <button type="button" class="icon-button" popovertarget="document-actions" aria-label="Document actions">${icon('overflow')}</button>
    <div class="issue-actions-menu" id="document-actions" popover>
    ${item.can_share ? '<button type="button" class="button compact" data-action="share-document">Manage access</button>' : ''}
    ${item.can_manage && item.can_edit ? '<button type="button" class="button compact" data-action="move-document">Move document</button>' : ''}
    ${item.can_edit && !item.published_at ? '<button type="button" class="button compact" data-action="publish-document">Publish draft</button>' : ''}
    <button type="button" class="button compact" data-action="document-history">Version history</button>
    <button type="button" class="button compact" data-action="export-document">Download Markdown</button>
    ${item.can_manage && (item.archived_at || !item.effectively_archived) ? `<button type="button" class="button compact" data-action="${item.archived_at ? 'restore-document' : 'archive-document'}" data-id="${escape(item.id)}">${item.archived_at ? 'Restore' : 'Archive'} document</button>
      <button type="button" class="button compact delete-issue-action" data-action="delete-document" data-id="${escape(item.id)}">Delete document</button>` : ''}</div>`;
}

function renderDocument(container, item) {
  const matches = documentLoad?.id === item.id && documentLoad.version === item.version && documentLoad.updated === item.updated_at;
  if (!matches) {
    const load = { id: item.id, version: item.version, updated: item.updated_at };
    documentLoad = load;
    api(`/api/documents/${item.id}`).then(detail => {
      load.detail = detail;
      if (!data || documentLoad !== load || context().id !== item.id || context().page !== 'documents') return;
      if (lastDocumentVisit !== item.id) {
        lastDocumentVisit = item.id;
        api(`/api/documents/${item.id}/visits`, 'POST', {}).then(() => {
          const current = data && get('documents', item.id);
          if (current) current.visited_at = new Date().toISOString();
        }).catch(() => {});
      }
      render();
    }).catch(error => {
      load.error = error.message;
      if (data && documentLoad === load && context().page === 'documents' && context().id === item.id) render();
    });
  }
  container.classList.add('document-detail-page');
  container.innerHTML = documentLoad.detail ? documentDetail(item, documentLoad.detail, data, commentReactions)
    : documentLoad.error ? empty('Document unavailable', documentLoad.error) : '<p class="document-loading" role="status">Loading document…</p>';
  const focus = currentRoute().focus;
  if (focus && lastDocumentFocus !== focus) {
    const target = document.getElementById(focus);
    if (target && container.contains(target) && target.matches('.document-comment, .document-content')) {
      lastDocumentFocus = focus;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    }
  } else if (!focus) lastDocumentFocus = undefined;
}

function context() {
  const [page, id, section, subsection] = (savedView()?.config.scope || scope).split('/');
  if (page === 'team' && section === 'cycles') {
    const team = get('teams', id);
    const cycle = team && teamCycle(team.id, subsection);
    if (cycle) return { page: 'cycles', id: cycle.id, item: cycle };
    return { page, id, section, item: team, cycleShortcut: subsection };
  }
  return { page, id, section, item: get({ team: 'teams', triage: 'teams', initiatives: 'initiatives', projects: 'projects', cycles: 'cycles', documents: 'documents' }[page] || 'teams', id) };
}

function projectCollection() {
  if (!data || !scope) return null;
  const view = savedView();
  if (view) {
    if (!projectViewScope(view.config.scope)) return null;
    const route = view.config.scope;
    const team = route === 'projects' ? undefined : get('teams', route.split('/')[1]);
    const collection = { route, team, view };
    return { ...collection, timeline: projectDisplay(collection).layout === 'timeline' };
  }
  const { page, id, section, item } = context();
  if (page === 'projects' && (!id || scope === 'projects/timeline')) {
    return { route: 'projects', timeline: scope === 'projects/timeline' };
  }
  if (page === 'team' && item && section === 'projects') {
    return { route: `team/${item.id}/projects`, timeline: scope.endsWith('/timeline'), team: item };
  }
  return null;
}

function projectDisplay(collection) {
  if (collection.view) {
    const { id, config } = collection.view;
    if (projectViewDraft?.id !== id) projectViewDraft = {
      id, pivot: todayDay(), ...projectDirectorySettings(config.display), ...config.filters,
    };
    return projectViewDraft;
  }
  if (!projectDisplays.has(collection.route)) {
    projectDisplays.set(collection.route, {
      id: collection.route, pivot: todayDay(), ...projectDirectorySettings(), status: '', health: '', priority: '', initiative: '',
    });
  }
  return projectDisplays.get(collection.route);
}

function navLink(page, label, symbol, count = 0, accessibleLabel = label) {
  const selected = scope === page || ['initiatives', 'projects', 'archive', 'documents', 'intake', 'requests'].includes(page) && scope.startsWith(`${page}/`)
    || page.endsWith('/projects') && scope === `${page}/timeline`;
  const name = accessibleLabel !== label ? `aria-label="${escape(accessibleLabel)}${count ? `, ${count} pending` : ''}"` : '';
  return `<a class="nav-link ${selected ? 'selected' : ''}" href="#${escape(page)}" ${selected ? 'aria-current="page"' : ''} ${name}>
    ${symbol ? icon(symbol, 'nav-icon') : ''}<span class="nav-link-label">${escape(label)}</span>${count ? `<span class="nav-count" aria-label="${count} pending">${count > 99 ? '99+' : count}</span>` : ''}</a>`;
}

const favoriteKinds = {
  issue: ['issues', 'issues'], team: ['teams', 'settings'], initiative: ['initiatives', 'initiative'], project: ['projects', 'project'], cycle: ['cycles', 'cycle'], view: ['views', 'views'],
  document: ['documents', 'document'],
};

function isFavorite(kind, id) {
  return data.favorites.some(item => item.kind === kind && item.resource_id === id);
}

function favoriteControl(kind, id, label = kind) {
  const selected = isFavorite(kind, id);
  return `<button type="button" class="icon-button favorite-toggle" data-action="toggle-favorite" data-kind="${kind}" data-id="${escape(id)}" aria-label="Favorite ${escape(label)}" aria-pressed="${selected}" title="${selected ? 'Remove from favorites' : 'Add to favorites'}">${selected ? '★' : '☆'}</button>`;
}

function favoriteEntry({ kind, resource_id: id }) {
  const [collection, symbol] = favoriteKinds[kind];
  const item = get(collection, id);
  const route = kind === 'issue' ? issueLink(item, item.archived_at ? 'archive' : 'issues').slice(1) : `${kind === 'team' ? 'team' : collection}/${id}`;
  const name = kind === 'issue' ? `${item.identifier} · ${item.title}` : item.name || item.title;
  return `<div class="favorite-entry">${navLink(route, name, symbol)}<button type="button" class="icon-button favorite-remove" data-action="toggle-favorite" data-kind="${kind}" data-id="${escape(id)}" aria-label="Remove ${escape(name)} from favorites" title="Remove from favorites">${icon('close')}</button></div>`;
}

function avatar(person, className = '') {
  return person
    ? `<span class="avatar ${person.color} ${className}" title="${escape(person.name)}" aria-label="${escape(person.name)}">${escape(person.initials)}</span>`
    : `<span class="avatar vacant ${className}" title="Unassigned" aria-label="Unassigned">·</span>`;
}

const sidebarStorageKey = () => `relay-sidebar:${data.workspace.id}:${data.viewer}`;
const groupStorageKey = () => `relay-collapsed-groups:${data.workspace.id}:${data.viewer}`;

function sidebarPreferences() {
  try { return JSON.parse(localStorage.getItem(sidebarStorageKey())) || {}; }
  catch { return {}; }
}

function setMobileNavigation(open, focus = false) {
  mobileNavigation = open;
  sidebar.classList.toggle('mobile-open', open);
  navBackdrop.hidden = !open;
  main.inert = open;
  document.querySelector('.skip-link').inert = open;
  const toggle = main.querySelector('.mobile-menu');
  toggle?.setAttribute('aria-expanded', String(open));
  if (focus) (open ? sidebar.querySelector('.mobile-nav-close') : toggle)?.focus({ preventScroll: true });
}

mobileNavQuery.addEventListener('change', event => {
  if (!event.matches && mobileNavigation) setMobileNavigation(false);
});

function navSection(id, label, body, preferences) {
  return `<details class="nav-section" data-nav-group="${id}" ${preferences[id] !== false ? 'open' : ''}>
    <summary class="nav-label">${label}<span class="nav-disclosure" aria-hidden="true"></span></summary>
    <nav class="nav-stack" aria-label="${label}">${body}</nav>
  </details>`;
}

function teamNavigation(team, preferences, activeTeam) {
  const route = `team/${team.id}`;
  const inTeam = activeTeam === team.id;
  return `<details class="team-nav" data-nav-group="${escape(route)}" ${preferences[route] !== false ? 'open' : ''}>
    <summary class="nav-link team-nav-summary ${inTeam ? 'team-nav-active' : ''}">
      ${icon(team.visibility === 'private' ? 'lock' : 'settings', `nav-icon ${escape(team.color)}`)}
      <span class="nav-link-label">${escape(team.name)}</span><span class="nav-disclosure" aria-hidden="true"></span></summary>
    <div class="team-nav-child">
      ${navLink(`${route}/home`, 'Home', 'home', 0, `${team.name} home`)}
      ${navLink(route, 'Issues', 'issues', 0, `${team.name} issues`)}
      ${team.can_triage ? navLink(`triage/${team.id}`, 'Triage', 'triage', teamQueue(team.id).filter(issue => !isSnoozed(issue.triage_snoozed_until)).length, `${team.name} triage`) : ''}
      ${navLink(`${route}/cycles`, 'Cycles', 'cycle', 0, `${team.name} cycles`)}
      <div class="team-cycle-links">
        ${navLink(`${route}/cycles/current`, 'Current', '', 0, `${team.name} current cycle`)}
        ${navLink(`${route}/cycles/upcoming`, 'Upcoming', '', 0, `${team.name} upcoming cycle`)}
      </div>
      ${navLink(`${route}/projects`, 'Projects', 'project', 0, `${team.name} projects`)}
      ${navLink(`${route}/documents`, 'Documents', 'document', 0, `${team.name} documents`)}
      ${team.triage_enabled && (data.role === 'owner' || data.intakeForms.some(form => form.team_id === team.id)) ? `<a class="nav-link" href="${intakeTeamLink(team.id)}" aria-label="Request forms for ${escape(team.name)}">${icon('document', 'nav-icon')}<span class="nav-link-label">Request forms</span></a>` : ''}
      ${navLink(`${route}/views`, 'Views', 'views', 0, `${team.name} views`)}
      ${data.role !== 'guest' ? navLink(`${route}/recurrences`, 'Recurring issues', 'cycle', 0, `${team.name} recurring issues`) : ''}
    </div></details>`;
}

sidebar.addEventListener('toggle', event => {
  const group = event.target;
  if (!data || !group.matches('details[data-nav-group]') || !group.isConnected) return;
  const preferences = sidebarPreferences();
  const key = group.dataset.navGroup;
  if (group.open === (preferences[key] !== false)) return;
  if (group.open) delete preferences[key];
  else preferences[key] = false;
  try { localStorage.setItem(sidebarStorageKey(), JSON.stringify(preferences)); } catch { /* The disclosure still works for this page. */ }
}, true);

function renderSidebar() {
  const person = get('people', data.viewer);
  const initials = data.workspace.name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase();
  const preferences = sidebarPreferences();
  const { page, id, item } = context();
  const activeTeam = page === 'team' || page === 'triage' ? id : page === 'cycles' ? item?.team_id
    : page === 'documents' && item?.scope_kind === 'team' ? item.scope_id : null;
  const scroll = sidebar.querySelector('.sidebar-links')?.scrollTop ?? 0;
  const focusedGroup = sidebar.contains(document.activeElement) ? document.activeElement.closest('summary')?.parentElement.dataset.navGroup : undefined;
  sidebar.classList.toggle('mobile-open', mobileNavigation);
  sidebar.innerHTML = `
    <div class="workspace-identity"><a href="#home" class="workspace-identity-link" title="${escape(data.workspace.name)}"><span class="workspace-initials" aria-hidden="true">${escape(initials)}</span><strong>${escape(data.workspace.name)}</strong></a>
      <button type="button" class="sidebar-control" data-action="workspace-search" aria-label="Search workspace" title="Search workspace"><span class="search-icon" aria-hidden="true"></span></button>
      ${data.teams.length ? `<button type="button" class="sidebar-control sidebar-create" data-action="sidebar-create" aria-label="New issue" title="New issue">${icon('compose')}</button>` : ''}
      <button type="button" class="sidebar-control mobile-nav-close" data-action="close-nav" aria-label="Close workspace navigation">${icon('close')}</button></div>
    <div class="sidebar-links">
    <nav class="nav-stack" aria-label="Workspace">
      ${navLink('inbox', 'Inbox', 'inbox', data.inbox.filter(isUnread).length)}
      ${navLink('issues', 'All issues', 'issues')}${navLink('mine', 'My issues', 'person')}
      ${drafts().length || scope === 'drafts' ? navLink('drafts', 'Drafts', 'document') : ''}
    </nav>
    ${navSection('workspace', 'Workspace', `${navLink('home', 'Home', 'home')}
      ${data.role !== 'guest' ? navLink('initiatives', 'Initiatives', 'initiative') : ''}
      ${navLink('projects', 'Projects', 'project')}${navLink('documents', 'Documents', 'document')}${navLink('views', 'Views', 'views')}
      ${data.intakeForms.length || scope.startsWith('intake') ? navLink('intake', 'Request forms', 'document') : ''}
      <button class="nav-link nav-more" type="button" popovertarget="workspace-more">${icon('overflow', 'nav-icon')}<span class="nav-link-label">More</span></button>
      <nav id="workspace-more" class="nav-more-menu" popover aria-label="More workspace pages">
        ${navLink('requests', 'Customer requests', 'inbox')}${navLink('cycles', 'Cycles', 'cycle')}${navLink('archive', 'Archive', 'archive')}
      </nav>`, preferences)}
    ${data.favorites.length ? navSection('favorites', 'Favorites', data.favorites.map(favoriteEntry).join(''), preferences) : ''}
    ${data.teams.length ? navSection('teams', 'Your teams', data.teams.map(team => teamNavigation(team, preferences, activeTeam)).join(''), preferences) : ''}
    ${data.views.length ? navSection('views', 'Saved views', data.views.map(view => navLink(`views/${view.id}`, view.name, 'views')).join(''), preferences) : ''}
    </div>
    <div class="sidebar-end">
      ${data.role === 'owner' ? navLink('settings', 'Workspace settings', 'settings') : ''}
      <button type="button" class="nav-link" data-action="notification-preferences">${icon('inbox', 'nav-icon')}<span class="nav-link-label">Notification preferences</span></button>
      <div class="profile">${avatar(person)}<div><strong>${escape(person.name)}</strong><span>${roleNames[data.role]}</span></div>
        <button type="button" class="profile-sign-out theme-toggle" data-action="toggle-theme" aria-label="${darkTheme ? 'Use light theme' : 'Use dark theme'}" title="${darkTheme ? 'Use light theme' : 'Use dark theme'}">${icon(darkTheme ? 'sun' : 'moon')}</button>
        <button type="button" class="profile-sign-out" data-action="sign-out" aria-label="Sign out" title="Sign out">${icon('signout')}</button></div>
    </div>`;
  sidebar.querySelector('.sidebar-links').scrollTop = scroll;
  if (focusedGroup) [...sidebar.querySelectorAll('details[data-nav-group]')]
    .find(group => group.dataset.navGroup === focusedGroup)?.querySelector('summary').focus({ preventScroll: true });
}

function render() {
  const focusedIssueId = document.activeElement?.dataset.issueLink;
  const focusedRowActionId = document.activeElement?.matches('.issue-row-actions') ? document.activeElement.dataset.id : null;
  const previousQueue = main.querySelector('.queue-split');
  const previousResults = previousQueue?.querySelector('#queue-results');
  const listScroll = previousResults?.getClientRects().length ? previousResults.scrollTop : Number(previousQueue?.dataset.listScroll || 0);
  const previousDetail = previousQueue?.querySelector('.queue-detail');
  const detailScroll = previousDetail?.scrollTop ?? 0;
  const queueFocus = previousQueue?.contains(document.activeElement) ? document.activeElement : null;
  const previousViewport = main.querySelector('.roadmap-viewport');
  const initiativeScroll = main.querySelector('.initiative-directory[tabindex]')?.scrollLeft;
  const previewFocus = document.activeElement?.closest('#initiative-directory-preview') && document.activeElement;
  const previousRoadmap = previousViewport && { key: previousViewport.dataset.roadmapKey, left: previousViewport.scrollLeft, top: previousViewport.scrollTop };
  if (previousViewport) disconnectRoadmap();
  renderSidebar();
  const view = savedView();
  const { page, id, section, item, cycleShortcut } = context();
  if (page === 'projects' && section === 'issues') {
    const milestone = currentRoute().milestone;
    filters.milestone = get('milestones', milestone)?.project_id === id ? milestone : '';
  }
  const collection = projectCollection();
  const project = !collection && page === 'projects' && !view && item;
  const planningArchive = page === 'archive' && (id === 'projects' || id === 'initiatives' && data.role !== 'guest');
  const cycleArchive = page === 'archive' && id === 'cycles';
  const documentArchive = page === 'archive' && id === 'documents';
  const deletedPlanning = page === 'projects' ? data.deletedProjects.find(entry => entry.id === id)
    : page === 'initiatives' && data.deletedInitiatives.find(entry => entry.id === id);
  const teamPage = page === 'team' && item && !view;
  const teamCycleDirectory = teamPage && section === 'cycles';
  const documentList = page === 'documents' && !id || teamPage && section === 'documents';
  const documentsState = documentList ? currentDocumentDirectory() : null;
  const deletedDocument = page === 'documents' && data.deletedDocuments.find(entry => entry.id === id);
  const workflow = page === 'settings' && id && item;
  const labelSettings = page === 'settings' && id === 'labels';
  const templateSettings = page === 'settings' && id === 'templates';
  const intakeSettings = page === 'settings' && id === 'intake';
  const settingsTeamId = (labelSettings || templateSettings || intakeSettings) && scope.split('/')[2];
  const settingsTeam = settingsTeamId && get('teams', settingsTeamId);
  const title = cycleArchive ? 'Archived cycles' : planningArchive || documentArchive ? `${section === 'deleted' ? 'Recently deleted' : 'Archived'} ${id}`
    : intakeSettings || page === 'intake' ? 'Request forms'
    : page === 'requests' ? 'Customer requests'
    : page === 'documents' ? item?.title || deletedDocument?.title || 'Documents'
    : page === 'archive' && id === 'deleted' ? 'Recently deleted' : page === 'triage' ? 'Triage' : labelSettings ? 'Issue labels' : templateSettings ? 'Issue templates' : workflow ? 'Team workflow' : view?.name || item?.name || ({ home: 'Home', inbox: 'Inbox', issues: 'All issues', mine: 'My issues', drafts: 'Drafts', archive: 'Archive', initiatives: 'Initiatives', projects: 'Projects', cycles: 'Cycles', views: 'Saved views', settings: 'Workspace settings' })[page] || 'Workspace';
  const newAction = documentList ? 'document' : collection ? 'project' : teamCycleDirectory ? 'cycle'
    : (!id && page === 'views') || (teamPage && section === 'views') ? 'view'
    : page === 'initiatives' && !id ? 'initiative' : page === 'cycles' && !id && !view ? 'cycle' : 'issue';
  const canCreate = !['archive', 'settings', 'intake', 'requests'].includes(page) && section !== 'recurrences' && !project?.archived_at && !deletedPlanning
    && !(page === 'cycles' && item?.archived_at) && (page !== 'initiatives' || !id) && (page !== 'triage' || item?.can_triage)
    && (documentList ? documentsState.canCreate : page !== 'documents'
      && (newAction === 'issue' ? data.teams.length : data.role !== 'guest' && (newAction !== 'cycle' || data.teams.length)));
  const inlineTitle = Boolean(collection || project) || !['projects', 'cycles', 'settings'].includes(page);
  const cycleTeam = page === 'cycles' && item ? get('teams', item.team_id) : null;
  const kind = id && !collection ? ({ initiatives: 'Initiatives', projects: 'Projects', cycles: 'Cycles', triage: item?.name, documents: 'Documents' })[page] : '';
  const titleMarkup = inlineTitle ? `<h1>${escape(title)}</h1>` : `<strong>${escape(title)}</strong>`;
  const teamSuffix = teamPage ? `<span class="breadcrumb-separator" aria-hidden="true">›</span><span>${({ home: 'Home', cycles: 'Cycles', documents: 'Documents', projects: 'Projects', views: 'Views', recurrences: 'Recurring issues' })[section] || 'Issues'}</span>` : '';
  const favoriteKind = { team: 'team', initiatives: 'initiative', projects: 'project', cycles: 'cycle', documents: 'document' }[page];
  const favorite = view ? favoriteControl('view', view.id) : favoriteKind && item && !collection ? favoriteControl(favoriteKind, item.id) : '';
  const initiativeActions = page === 'initiatives' && item ? `<button type="button" class="icon-button" data-action="copy-initiative" aria-label="Copy initiative link" title="Copy initiative link">↗</button>
    ${item.can_manage ? `<button type="button" class="icon-button" popovertarget="initiative-actions" aria-label="Initiative actions" title="Initiative actions">⋯</button>
    <div class="issue-actions-menu initiative-actions-menu" id="initiative-actions" popover>
    ${item.archived_at ? '' : '<button type="button" class="button compact" data-action="edit-initiative">Edit initiative</button>'}
    <button type="button" class="button compact" data-action="${item.archived_at ? 'restore-initiative' : 'archive-initiative'}" data-id="${escape(item.id)}">${item.archived_at ? 'Restore initiative' : 'Archive initiative'}</button>
    <button type="button" class="button compact delete-issue-action" data-action="delete-initiative" data-id="${escape(item.id)}">Delete initiative</button></div>
    ${item.archived_at ? '' : '<button type="button" class="icon-button" data-action="manage-initiative-projects" aria-label="Manage initiative projects" title="Manage initiative projects">+</button>'}` : ''}` : '';
  main.innerHTML = `<header class="topbar">
      <button type="button" class="button mobile-menu" data-action="toggle-nav" aria-controls="sidebar" aria-expanded="${mobileNavigation}" aria-label="Workspace navigation">${icon('menu')}</button>
      <div class="breadcrumb">${teamPage ? icon(item.visibility === 'private' ? 'lock' : 'settings', `team-header-icon ${escape(item.color)}`) : ''}${kind ? `${cycleTeam ? `<a href="#team/${cycleTeam.id}/cycles" title="${escape(cycleTeam.name)} cycles">Cycles</a>` : ['documents', 'initiatives'].includes(page) || project ? `<a href="#${page}">${escape(kind)}</a>` : `<span>${escape(kind)}</span>`}<span class="breadcrumb-separator" aria-hidden="true">›</span>` : ''}${titleMarkup}${teamSuffix}${favorite}</div>
      <span class="sync-status" id="sync-status" role="status" data-active="${liveStatus === 'Live'}">${liveStatus}</span>
      <button class="button search-button" data-action="search" aria-label="Search workspace"><span class="search-icon" aria-hidden="true"></span> <span>Search</span> <span class="shortcut">${hint('Control or Command K', /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K')}</span></button>
      ${canCreate ? `<button class="button new-resource" data-action="create-${newAction}">${icon('plus')} New ${newAction}</button>` : ''}
      ${view ? `<button type="button" class="icon-button" data-action="share-view" aria-label="${view.can_manage && data.role !== 'guest' ? 'Share view' : 'View access'}" title="${view.can_manage && data.role !== 'guest' ? 'Share view' : 'View access'}">${icon('link')}</button>` : ''}
      ${initiativeActions}
      ${page === 'documents' && item ? documentHeaderActions(item) : ''}
    </header><div class="workspace-content" id="page-content"></div>`;
  const pageContent = document.querySelector('#page-content');
  if (page === 'settings' && data.role === 'owner') {
    const back = '<a class="button" href="#settings">Workspace settings</a>';
    if (labelSettings && (!settingsTeamId || settingsTeam)) pageContent.innerHTML = heading(title, settingsTeam?.name || data.workspace.name, back) + labelsPage(settingsTeam);
    else if (templateSettings && (!settingsTeamId || settingsTeam)) pageContent.innerHTML = heading(title, settingsTeam?.name || data.workspace.name, back) + templatesPage(settingsTeam);
    else if (intakeSettings && settingsTeam) {
      pageContent.innerHTML = heading(settingsTeam.name, '', back) + '<div id="intake-management"></div>';
      renderIntakeManagement(settingsTeam);
    }
    else if (workflow) pageContent.innerHTML = heading(title, item.name, back) + workflowPage(item);
    else if (!id) {
      pageContent.innerHTML = heading(title) + '<div id="workspace-settings"></div>';
      showSettings();
    } else pageContent.innerHTML = empty('Team unavailable', 'The team may have been removed or your access may have changed.');
  } else if (page === 'inbox' && !id || page === 'triage' && item?.can_triage) {
    renderQueuePage(pageContent, title, item);
    const split = pageContent.querySelector('.queue-split');
    const detail = split.querySelector('.queue-detail');
    if (previousQueue?.dataset.scope === scope) {
      split.dataset.listScroll = listScroll;
      split.querySelector('#queue-results').scrollTop = listScroll;
      if (detail.dataset.issue === previousDetail.dataset.issue) detail.scrollTop = detailScroll;
      if (queueFocus) restoreQueueFocus(queueFocus);
    }
  } else if (page === 'drafts' && !id) {
    pageContent.innerHTML = draftsPage();
  } else if (page === 'requests') {
    showCustomerPage(pageContent, id, section);
  } else if (page === 'intake') {
    const team = get('teams', currentRoute().team);
    if (id) showIntakeRequest(id);
    else pageContent.innerHTML = (team ? heading(team.name) : '') + intakeDirectory(data.intakeForms, team, data.role === 'owner');
  } else if (page === 'archive' && id === 'deleted' && data.role !== 'guest') {
    pageContent.classList.add('work-list-page');
    pageContent.innerHTML = recentlyDeletedPage();
  } else if (planningArchive && (!section || section === 'deleted' && data.role !== 'guest')) {
    pageContent.classList.add('work-list-page');
    pageContent.innerHTML = planningArchivePage(id, section === 'deleted');
  } else if (cycleArchive && !section) {
    pageContent.classList.add('work-list-page');
    pageContent.innerHTML = cycleArchivePage();
  } else if (documentArchive && (!section || section === 'deleted')) {
    pageContent.classList.add('work-list-page');
    pageContent.innerHTML = documentArchivePage(section === 'deleted');
  } else if (documentList) {
    pageContent.classList.add('documents-page');
    pageContent.innerHTML = documentsState.unavailable ? empty('Location unavailable', 'Choose a location you can access.') : documentDirectory(data, documentsState);
  } else if (page === 'documents') {
    if (deletedDocument) pageContent.innerHTML = heading(deletedDocument.title, `Deleted. Recover by ${dateLabel(deletedDocument.recover_until, true)}.`,
      `<button type="button" class="button primary" data-action="recover-document" data-id="${escape(id)}">Recover document</button>`);
    else if (item) renderDocument(pageContent, item);
    else pageContent.innerHTML = empty('Document unavailable', 'The document may have moved or your access may have changed.');
  } else if (deletedPlanning) {
    const kind = page === 'projects' ? 'project' : 'initiative';
    pageContent.innerHTML = heading(deletedPlanning.name, `Deleted. Recover by ${dateLabel(deletedPlanning.recover_until, true)}.`,
      `<button class="button primary" type="button" data-action="recover-${kind}" data-id="${escape(deletedPlanning.id)}">Recover ${kind}</button>`);
  } else if (page === 'home' && !id || teamPage && section === 'home') {
    pageContent.innerHTML = workspaceHome(teamPage ? item : null);
  } else if (teamCycleDirectory) {
    const fallback = ['current', 'upcoming'].includes(cycleShortcut) ? `No ${cycleShortcut} cycle scheduled.` : '';
    pageContent.innerHTML = heading('Cycles', fallback, cycleNavigation(item)) + cycleDirectory(item);
  } else if (teamPage && section === 'views') {
    pageContent.classList.add('view-catalog-page');
    pageContent.innerHTML = viewDirectory(item);
  } else if (teamPage && section === 'recurrences' && data.role !== 'guest') {
    pageContent.innerHTML = teamRecurrencePage(item);
  } else if (collection) {
    pageContent.classList.add('projects-page');
    pageContent.innerHTML = projectDirectory(collection);
    const viewport = pageContent.querySelector('.roadmap-viewport');
    if (viewport) positionRoadmap(viewport, previousRoadmap);
  } else if (project) {
    renderProject(pageContent, project, section);
  } else if (page === 'initiatives' && data.role !== 'guest' && (!id || item)) {
    pageContent.classList.add('initiative-page');
    if (item && roadmap.id !== id) roadmap = { ...roadmap, id, pivot: todayDay(), status: '', linkScope: 'all' };
    pageContent.innerHTML = item ? initiativeDetail(data, item, ['projects', 'activity'].includes(section) ? section : 'overview', roadmap, avatar)
      : initiativeDirectory(data, initiativeDisplay(), currentInitiativeFilters(), avatar, collapsedInitiatives(), initiativePreviewId, view);
    const directory = pageContent.querySelector('.initiative-directory[tabindex]');
    if (directory && initiativeScroll !== undefined) directory.scrollLeft = initiativeScroll;
    if (!item) {
      const preview = pageContent.querySelector('#initiative-directory-preview');
      initiativePreviewId = preview?.dataset.id;
      if (previewFocus && !initiativePreviewId) {
        (pageContent.querySelector('[data-action="toggle-initiative-preview"]:enabled')
          || pageContent.querySelector('[data-action="filter-initiatives"][aria-pressed="true"]'))?.focus({ preventScroll: true });
      }
      if (previewFocus && initiativePreviewId) {
        const action = previewFocus.dataset.action;
        const href = previewFocus.getAttribute('href');
        const targetId = previewFocus.dataset.id;
        const selector = action ? `[data-action="${CSS.escape(action)}"]${targetId ? `[data-id="${CSS.escape(targetId)}"]` : ''}`
          : href ? `a[href="${CSS.escape(href)}"]` : '';
        const target = selector && preview.querySelector(selector);
        (target || preview.querySelector('#initiative-preview-title'))?.focus({ preventScroll: true });
      }
    }
    const linkedResources = pageContent.querySelector('#initiative-linked-resources');
    if (linkedResources) linkedResources.innerHTML = resourceLinks('initiative', item) + documentGroup(data, 'initiative', item.id, !item.archived_at);
    const viewport = main.querySelector('.roadmap-viewport');
    if (viewport) positionRoadmap(viewport, previousRoadmap);
  } else if (id && !item || teamPage && section && section !== 'issues' || !['issues', 'mine', 'archive', 'projects', 'cycles', 'views', 'team'].includes(page)) {
    pageContent.innerHTML = empty('Page unavailable', 'This workspace item may have been removed or your access may have changed.');
  } else if (!view && !id && page === 'cycles') {
    pageContent.innerHTML = heading(title) + cycleDirectory();
  } else if (!view && !id && page === 'views') {
    pageContent.classList.add('view-catalog-page');
    pageContent.innerHTML = viewDirectory();
  } else {
    renderIssuePage(pageContent, title, view);
  }
  renderDetail(page === 'inbox' ? null : currentRoute().issue);
  if (page === 'inbox' && focusInboxTitle) {
    focusInboxTitle = false;
    const activeRow = main.querySelector('.inbox-row-active .inbox-link');
    const target = singlePaneQueue.matches || inboxListOnly || !activeRow ? document.querySelector('#inbox-issue-title') : activeRow;
    target?.focus({ preventScroll: true });
  }
  if (focusedIssueId && !issueDialog.open) visibleIssueLinks().find(link => link.dataset.issueLink === focusedIssueId)?.focus({ preventScroll: true });
  if (focusedRowActionId && !issueDialog.open) rowActionTrigger(focusedRowActionId)?.focus({ preventScroll: true });
  scheduleSnoozedItems();
}

function renderQueuePage(container, title, team) {
  const name = team ? 'triage' : 'inbox';
  const search = `<label class="filter-query"><span class="search-icon" aria-hidden="true"></span><span class="visually-hidden">Search ${title.toLowerCase()}</span><input id="queue-query" type="search" placeholder="Search ${title.toLowerCase()}…" maxlength="160" value="${escape(queueQuery)}"></label>`;
  container.classList.add('split-queue-page', `${name}-page`);
  container.innerHTML = `<div class="queue-split ${name}-split ${!team && inboxListOnly ? 'inbox-list-only' : ''}" data-scope="${escape(scope)}">
    <section id="${name}-rail" class="queue-rail ${name}-rail" aria-label="${team ? 'Triage requests' : 'Notifications'}">
      <header class="queue-toolbar"><div id="queue-tabs"></div>
        ${team ? `<div class="tracker-actions"><a class="button compact" href="${intakeTeamLink(team.id)}">Request forms</a><a class="button compact" href="#requests?team=${encodeURIComponent(team.id)}">Customer requests</a>
          ${data.role !== 'guest' ? `<button type="button" class="button compact" data-action="triage-coverage" data-id="${team.id}">Coverage</button>` : ''}
          ${data.role === 'owner' ? `<button type="button" class="button compact" data-action="team-triage-routing" data-id="${team.id}">Routing</button>` : ''}</div>` : `<button type="button" class="icon-button" popovertarget="inbox-options" aria-label="Inbox options" title="Inbox options">${icon('overflow')}</button>
          <div id="inbox-options" class="issue-actions-menu queue-menu inbox-menu" popover aria-label="Inbox options">
            <button type="button" class="button compact" data-action="inbox-read-all">Mark all as read</button>
            <button type="button" class="button compact" data-action="notification-preferences">Notification preferences</button>
            <button type="button" class="button compact" data-action="inbox-order" aria-pressed="${inboxOldestFirst}">Oldest first</button>
            <button type="button" class="button compact" data-action="inbox-list-only" aria-pressed="${inboxListOnly}">List only</button>
          </div>`}
      </header>
      <div class="queue-search">${search}<span id="queue-count" class="result-count" aria-live="polite"></span></div>
      ${team ? '' : '<div id="inbox-selection"></div>'}<div id="queue-results"></div>
    </section>
    <div id="${name}-splitter" class="queue-splitter" data-width-key="relay-${name}-width" role="separator" aria-label="${team ? 'Triage' : 'Notification'} list width" aria-orientation="vertical" aria-controls="${name}-rail ${name}-detail" tabindex="0" title="Drag to resize. Double-click to reset."></div>
    <section id="${name}-detail" class="queue-detail ${name}-detail" aria-label="${team ? 'Request preview' : 'Notification details'}"></section>
  </div>`;
  connectQueueSplitter(container.querySelector('.queue-splitter'), refreshLive);
  displayQueue();
}

function activeIntakeRequest(state) {
  return intakeRequest === state && currentRoute().page === `${state.publicLink ? 'request' : 'intake'}/${state.key}`;
}

function showCustomerPage(container, formId, requestId) {
  const path = '/api/customer-requests';
  const detail = Boolean(formId && requestId);
  if (!customerPage) {
    const state = { scope };
    customerPage = state;
    const load = detail ? Promise.all([api(path), api(`${path}/${encodeURIComponent(formId)}/${encodeURIComponent(requestId)}`)])
      : api(path).then(result => [result]);
    load.then(([directory, item]) => { state.directory = directory; state.item = item; }, error => { state.error = error.message; }).then(() => {
      const current = main.querySelector('#page-content');
      if (!current || customerPage !== state || scope !== state.scope) return;
      showCustomerPage(current, formId, requestId);
      const latest = state.item?.messages.at(-1);
      if (latest && state.directory.requests.some(item => item.form_id === formId && item.request_id === requestId && item.unread)) {
        api(`${path}/${formId}/${requestId}/read`, 'POST', { through: latest.id }).catch(() => {});
      }
    });
  }
  const { directory, item, error } = customerPage;
  if (error) container.innerHTML = empty('Customer requests unavailable', error);
  else if (!directory) container.innerHTML = '<p class="settings-loading" role="status">Loading customer requests…</p>';
  else if (item) container.innerHTML = requestDetail(item, get('teams', item.team_id), directory.customers.find(customer => customer.id === item.customer_id), customerMessage?.body);
  else container.innerHTML = requestDirectory(directory, data.teams, customerFilters, currentRoute().tab);
}

async function showPublicFollowup(token) {
  const state = publicFollowup?.token === token ? publicFollowup : { token };
  publicFollowup = state;
  if (state.loading) return;
  state.loading = true;
  if (!state.item) main.innerHTML = publicFollowupPage(state, customerMessage?.body);
  try {
    state.item = await api(`/api/customer-follow-up/${encodeURIComponent(token)}`);
    state.error = undefined;
  } catch (error) {
    state.error = error.message;
    if (error.status === 404) {
      state.item = undefined;
      if (publicFollowup === state) customerMessage = undefined;
    }
  } finally {
    state.loading = false;
    if (publicFollowup === state && currentRoute().page === `follow-up/${token}`) main.innerHTML = publicFollowupPage(state, customerMessage?.body);
  }
}

function newMessageDraft(body) {
  if (!customerMessage || customerMessage.body.trim() !== body.trim()) customerMessage = { body, message_key: crypto.randomUUID() };
  else customerMessage.body = body;
  return customerMessage;
}

async function sendRequestMessage(form) {
  const publicState = publicFollowup;
  const start = currentRoute().page;
  const item = customerPage?.item;
  if (!publicState?.item && !item) return;
  const draft = newMessageDraft(form.elements.body.value);
  const target = publicState ? `/api/customer-follow-up/${encodeURIComponent(publicState.token)}`
    : `/api/customer-requests/${item.form_id}/${item.request_id}`;
  try { await api(`${target}/messages`, 'POST', draft); }
  catch (error) {
    if (publicState && error.status === 404 && currentRoute().page === start) await showPublicFollowup(publicState.token);
    throw error;
  }
  if (currentRoute().page !== start) return;
  if (customerMessage === draft) customerMessage = undefined;
  if (publicState) await showPublicFollowup(publicState.token);
  else {
    customerPage = undefined;
    await refreshQueueState();
  }
  toast('Message sent');
}

function requestFollowupForm(item) {
  if (!item?.can_manage || item.channel !== 'shared_link') return;
  const enabled = !item.followup_link;
  const title = enabled ? 'Enable follow-up link' : 'Manage follow-up link';
  const contents = enabled ? '<p>Anyone with the link can check this request and message your team.</p>'
    : `<p>Share this link only with the requester.</p><div class="settings-actions"><button type="button" class="button compact" data-action="copy-request-followup">Copy follow-up link</button></div>
       <p class="muted">Revoking the link closes public access. The conversation stays available to reviewers.</p>`;
  openForm(title, 'customer-followup', contents, enabled ? 'Enable link' : 'Revoke link', item.request_id);
  editing.request = item;
  editing.enableLink = enabled;
}

function refreshCustomerRows() {
  const results = main.querySelector('#customer-request-results');
  if (results && customerPage?.directory) results.innerHTML = requestRows(customerPage.directory, data.teams, customerFilters);
}

function customerAccountForm(account) {
  const teams = data.teams.filter(team => team.is_team_member);
  if (!teams.length) return;
  const team = account && get('teams', account.team_id);
  openForm(account ? 'Edit customer account' : 'New customer account', 'customer-account',
    `${team ? `<p class="form-context">${escape(team.name)}</p>` : field('team_id', 'Team', teams, currentRoute().team || teams[0].id, null, true)}
      ${input('name', 'Name', account?.name, 'text', 'required maxlength="120" autofocus')}
      ${input('website', 'Website', account?.website || '', 'url', 'maxlength="2048"')}${textArea('notes', 'Internal notes', account?.notes, 2000)}`,
  account ? 'Save changes' : 'Create account', account?.id);
  editing.teamId = account?.team_id;
  editing.version = account?.version;
}

function customerRequestForm(item) {
  if (!item?.can_manage) return;
  const accounts = customerPage.directory.customers.filter(account => account.team_id === item.team_id
    && (!account.archived_at || account.id === item.customer_id));
  const issues = data.issues.filter(issue => issue.id !== item.original.id && !issue.archived_at);
  const selected = item.linked_issue?.id || '';
  openForm('Manage request links', 'customer-request',
    `${field('customer_id', 'Customer account', accounts, item.customer_id, 'No customer account')}
      ${input('tracking_query', 'Find an issue by ID or title', '', 'search', 'maxlength="160"')}
      <label class="form-field">Tracking issue<select name="issue_id">${trackingIssueOptions(issues, '', selected, item.linked_issue)}</select></label>
      <p class="form-context">Requests can follow the same issue while retaining their own source and answers.</p>`, 'Save links', item.request_id);
  editing.request = item;
  editing.candidates = issues;
  editing.selectedIssue = selected;
}

function customerAccountLifecycleForm(account) {
  const archive = !account.archived_at;
  const title = archive ? 'Archive customer account' : 'Restore customer account';
  const summary = archive ? 'Existing requests stay linked. Reviewers can link new requests after you restore the account.'
    : 'Reviewers will be able to link new requests to this account.';
  openForm(title, 'customer-account-lifecycle', `<p class="form-context">${escape(account.name)}</p><p>${summary}</p>`, title, account.id);
  editing.account = account;
}

async function submitCustomerChange(form) {
  const values = Object.fromEntries(new FormData(form));
  if (editing.kind === 'customer-account') {
    const team = editing.teamId || values.team_id;
    await api(`/api/customer-accounts/${team}${editing.id ? '/' + editing.id : ''}`, editing.id ? 'PATCH' : 'POST',
      { name: values.name, website: values.website, notes: values.notes, version: editing.version });
  } else if (editing.kind === 'customer-account-lifecycle') {
    const account = editing.account;
    const archived = !account.archived_at;
    await api(`/api/customer-accounts/${account.team_id}/${account.id}`, 'PATCH', { archived, version: account.version });
    toast(archived ? 'Customer account archived' : 'Customer account restored');
  } else if (editing.kind === 'customer-followup') {
    const item = editing.request;
    await api(`/api/customer-requests/${item.form_id}/${item.request_id}/follow-up`, 'PATCH', { enabled: editing.enableLink, version: item.followup_version });
  } else {
    const item = editing.request;
    const input = { version: item.version, customer_id: values.customer_id || null };
    if (editing.selectedIssue !== values.issue_id) input.issue_id = values.issue_id || null;
    await api(`/api/customer-requests/${item.form_id}/${item.request_id}`, 'PATCH', input);
  }
  formDialog.close();
  customerPage = undefined;
  await refreshQueueState();
}

async function openResponseTarget(team) {
  if (!team) return;
  const rule = await api(`/api/settings/teams/${team.id}/response-target`);
  const schedule = rule.business_schedule;
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name, index) => ({ id: index + 1, name }));
  const target = 'min="1" max="720" step="1" placeholder="Off"';
  const reminder = 'min="1" max="719" step="1" placeholder="No reminder"';
  openForm('Request deadlines', 'response-target', `<p class="form-context">${escape(team.name)}</p>
    <p class="muted">For new form submissions, the first reviewer reply satisfies the response target. Completion of the tracking issue satisfies the resolution target.</p>
    <div class="form-grid">${input('response_hours', 'First response hours', rule.response_hours ?? '', 'number', target)}
    ${input('reminder_hours', 'Response reminder (hours before)', rule.reminder_hours ?? '', 'number', reminder)}
    ${input('resolution_hours', 'Resolution hours', rule.resolution_hours ?? '', 'number', target)}
    ${input('resolution_reminder_hours', 'Resolution reminder (hours before)', rule.resolution_reminder_hours ?? '', 'number', reminder)}</div>
    ${field('deadline_clock', 'Count time in', [{ id: 'elapsed', name: 'Elapsed hours' }, { id: 'business', name: 'Business hours' }], schedule ? 'business' : 'elapsed', null)}
    <fieldset class="deadline-calendar" data-deadline-calendar ${schedule ? '' : 'hidden disabled'}>
      <legend>Business hours</legend>
      ${checklist('workday', 'Working days', weekdays, schedule?.days || [1, 2, 3, 4, 5])}
      <div class="form-grid">${input('workday_start', 'Start time', schedule?.start || '09:00', 'time', 'required')}
        ${input('workday_end', 'End time', schedule?.end || '17:00', 'time', 'required')}</div>
      ${input('workday_timezone', 'Time zone', schedule?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone, 'text', 'required placeholder="America/New_York"')}
    </fieldset>
    <p class="field-hint">Reviewers receive Inbox alerts. Leave a target empty to turn it off for new requests.</p>`, 'Save request deadlines');
  editing.teamId = team.id;
  editing.version = rule.version;
}

async function submitResponseTarget(form) {
  const values = new FormData(form);
  const hours = name => values.get(name) ? Number(values.get(name)) : null;
  const target = hours('response_hours');
  const resolution = hours('resolution_hours');
  const schedule = values.get('deadline_clock') === 'business' ? {
    days: values.getAll('workday').map(Number), start: values.get('workday_start'),
    end: values.get('workday_end'), timezone: values.get('workday_timezone').trim(),
  } : null;
  await api(`/api/settings/teams/${editing.teamId}/response-target`, 'PATCH', {
    version: editing.version, response_hours: target, reminder_hours: target === null ? null : hours('reminder_hours'),
    resolution_hours: resolution, resolution_reminder_hours: resolution === null ? null : hours('resolution_reminder_hours'),
    business_schedule: schedule,
  });
  formDialog.close();
  toast('Request deadlines saved');
}

function intakeResponseContainer(publicLink) {
  return publicLink ? main : main.querySelector('#page-content');
}

function renderIntakeRequest(state) {
  const container = intakeResponseContainer(state.publicLink);
  if (!container || !activeIntakeRequest(state)) return;
  container.innerHTML = requestPage(state, state.publicLink);
  const form = container.querySelector('#intake-response');
  if (form) syncResponseFields(form, state.config);
}

async function loadIntakeRequest(state) {
  state.loading = true;
  try {
    state.config = await api(`/api/intake/${state.publicLink ? 'public/' : ''}${encodeURIComponent(state.key)}`);
  } catch (error) {
    state.config = undefined;
    state.error = error.message;
    state.unlisted = error.status === 404 && !state.publicLink;
  } finally {
    state.loading = false;
    renderIntakeRequest(state);
  }
}

function showIntakeRequest(key, publicLink = false) {
  if (intakeRequest?.key !== key || intakeRequest.publicLink !== publicLink) {
    intakeRequest = { key, publicLink, requestId: crypto.randomUUID(), followupKey: publicLink ? crypto.randomUUID() : undefined };
  }
  const state = intakeRequest;
  const listed = !publicLink && data.intakeForms.some(form => form.id === key);
  if (!publicLink && !listed && state.wasListed && state.config) {
    state.config = undefined;
    state.error = 'This form is unavailable or its access has changed.';
    state.unlisted = true;
  } else if (!publicLink && listed && state.unlisted) {
    state.error = undefined;
    state.unlisted = false;
  }
  if (listed) state.wasListed = true;
  renderIntakeRequest(state);
  if (!state.config && !state.error && !state.loading) loadIntakeRequest(state);
}

async function submitIntakeRequest(form) {
  const state = intakeRequest;
  if (!state?.config || !activeIntakeRequest(state) || state.conflict) return;
  state.values = syncResponseFields(form, state.config);
  state.error = undefined;
  const path = `/api/intake/${state.publicLink ? 'public/' : ''}${encodeURIComponent(state.key)}`;
  try {
    state.result = await api(path, 'POST', { ...state.values, version: state.config.version, request_id: state.requestId, followup_key: state.followupKey });
  } catch (error) {
    state.error = error.message;
    state.conflict = error.status === 409;
    if (!state.conflict) throw error;
  }
  renderIntakeRequest(state);
  if (state.result && !state.publicLink) {
    data = await api();
    render();
  }
}

function intakeManagementPath(team) {
  return `/api/settings/teams/${team.id}/intake-forms`;
}

function renderIntakeManagement(team) {
  const container = main.querySelector('#intake-management');
  if (!container) return;
  if (intakeManagement?.id !== team.id) {
    const state = { id: team.id };
    intakeManagement = state;
    api(intakeManagementPath(team)).then(forms => { state.forms = forms; }, error => { state.error = error.message; }).then(() => {
      if (scope === `settings/intake/${team.id}` && intakeManagement === state) renderIntakeManagement(team);
    });
  }
  container.innerHTML = intakeManagement.forms ? manageIntakePage(team, intakeManagement.forms)
    : intakeManagement.error ? empty('Couldn’t load request forms', intakeManagement.error) : '<p class="settings-loading" role="status">Loading request forms…</p>';
}

function intakeBuilderForm(team, item) {
  const draft = item?.draft || { name: '', title_label: 'Title', description: '', fields: [] };
  const templates = data.issueTemplates.filter(template => !template.archived_at && (!template.team_id || template.team_id === team.id));
  openForm(item ? 'Edit request form draft' : 'New request form', 'intake-builder', intakeBuilder(draft, templates), 'Save draft', item?.id);
  editing.teamId = team.id;
  editing.version = item?.version;
  updateIntakeBuilderPreview(formDialog.querySelector('form'));
}

async function updateIntakeManagement(form) {
  const { id, teamId, version, action } = editing;
  const path = intakeManagementPath(get('teams', teamId));
  const config = editing.kind === 'intake-builder' ? readIntakeBuilder(form) : undefined;
  await api(id ? `${path}/${id}` : path, id ? 'PATCH' : 'POST', { version, action, config });
  formDialog.close();
  intakeManagement = undefined;
  await refreshQueueState();
}

const intakeLifecycleActions = {
  'publish-intake-form': ['publish', 'Publish request form', 'The published form will accept new requests using this draft.'],
  'unpublish-intake-form': ['unpublish', 'Unpublish request form', 'The form will stop accepting requests and its shared link will expire.'],
  'archive-intake-form': ['archive', 'Archive request form', 'The form will close and its shared link will expire. Previous requests stay in Triage or Issues.'],
  'restore-intake-form': ['restore', 'Restore request form', 'If the form was published, workspace members with access can submit again.'],
  'enable-intake-form-link': ['enable_link', 'Enable shared link', 'Anyone with this link can submit a request to this team without signing in.'],
  'revoke-intake-form-link': ['revoke_link', 'Revoke shared link', 'The shared link will stop working. The workspace form will stay available.'],
};

function intakeLifecycleForm(team, item, action) {
  const [value, title, detail] = intakeLifecycleActions[action];
  openForm(title, 'intake-lifecycle', `<p>${escape(item.draft.name)}</p><p class="muted">${detail}</p>`, title, item.id);
  editing.teamId = team.id;
  editing.version = item.version;
  editing.action = value;
  formDialog.querySelector('.form-footer [data-action="close-form"]').focus();
}

function handleBuilderAction(button) {
  const form = button.closest('form');
  const { fields } = readIntakeBuilder(form);
  const action = button.dataset.intakeBuilder;
  const row = button.closest('[data-builder-id]');
  const index = fields.findIndex(field => field.id === row?.dataset.builderId);
  let focusId;
  if (action === 'add') {
    if (fields.length >= 20) return;
    focusId = crypto.randomUUID();
    fields.push({ id: focusId, type: 'text', label: '', description: '', required: false });
  } else if (index < 0) return;
  else if (action === 'remove') {
    const [removed] = fields.splice(index, 1);
    for (const field of fields) if (field.condition?.field_id === removed.id) field.condition = undefined;
    focusId = fields[Math.min(index, fields.length - 1)]?.id;
  } else {
    const destination = index + (action === 'up' ? -1 : 1);
    if (destination < 0 || destination >= fields.length) return;
    const [moved] = fields.splice(index, 1);
    fields.splice(destination, 0, moved);
    const positions = new Map(fields.map((field, position) => [field.id, position]));
    if (fields.some((field, position) => field.condition && positions.get(field.condition.field_id) >= position)) {
      toast('Keep conditional fields after the field they use.');
      return;
    }
    focusId = moved.id;
  }
  rebuildIntakeFields(form, fields);
  (form.querySelector(`[data-builder-id="${focusId}"] [name="builder-label"]`) || form.querySelector('[data-intake-builder="add"]')).focus();
}

function restoreQueueFocus(control) {
  const { action, id, inboxCheck, queueTab: previousTab } = control.dataset;
  const menu = control.getAttribute('popovertarget') || control.closest('.queue-menu')?.id;
  let target;
  if (menu) target = main.querySelector(`[popovertarget="${menu}"]`);
  else if (inboxCheck) target = main.querySelector(`[data-inbox-check="${inboxCheck}"]`);
  else if (action) {
    const detail = control.closest('.queue-detail');
    const region = detail ? `#${detail.id} ` : '';
    target = main.querySelector(`${region}[data-action="${action}"]${id ? `[data-id="${id}"]` : ''}`);
  } else if (previousTab) target = main.querySelector(`[data-queue-tab="${previousTab}"]`);
  else if (control.hasAttribute('data-queue-link')) target = main.querySelector(`[data-queue-link][data-id="${id}"]`);
  else if (control.id) target = document.getElementById(control.id);
  if (!target || target.disabled || !target.getClientRects().length) {
    const preview = main.querySelector('.queue-split.has-queue-detail .queue-detail');
    target = (control.closest('.queue-detail') || !main.querySelector('.queue-rail').getClientRects().length) && preview
      ? preview.querySelector('h2')
      : main.querySelector('#queue-query');
  }
  target?.focus({ preventScroll: true });
}

main.addEventListener('beforetoggle', event => {
  const menu = event.target;
  if (event.newState !== 'open' || !menu.classList.contains('queue-menu')) return;
  const anchor = main.querySelector(`[popovertarget="${menu.id}"]`).getBoundingClientRect();
  const fitsBelow = innerHeight - anchor.bottom >= 158 || anchor.top < 158;
  menu.style.right = `${Math.max(8, innerWidth - anchor.right)}px`;
  menu.style.top = fitsBelow ? `${anchor.bottom + 4}px` : 'auto';
  menu.style.bottom = fitsBelow ? 'auto' : `${innerHeight - anchor.top + 4}px`;
}, true);

window.addEventListener('resize', () => {
  const splitter = main.querySelector('.queue-splitter');
  if (splitter && !splitter.closest('.queue-resizing')) sizeQueueRail(splitter);
  main.querySelector('.queue-menu:popover-open, #row-issue-actions:popover-open')?.hidePopover();
});

function displayQueue() {
  const results = document.querySelector('#queue-results');
  if (!results) return;
  const { page, id } = context();
  if (page === 'inbox') {
    displayInbox(results);
    return;
  }
  const queue = teamQueue(id);
  const ready = queue.filter(item => !isSnoozed(item.triage_snoozed_until));
  const snoozed = queue.filter(item => isSnoozed(item.triage_snoozed_until));
  const items = queueTab === 'snoozed' ? snoozed : ready;
  const { issue: opened, review } = currentRoute();
  const selected = findVisibleIssue(review || opened);
  document.querySelector('#queue-tabs').innerHTML = queueTabs([['ready', 'Ready to review', ready.length], ['snoozed', 'Snoozed', snoozed.length]], queueTab);
  const sources = new Map(data.intakeSources.map(source => [source.issue_id, source]));
  const rows = triageRows(items, queueQuery, { issueLink: triagePreviewLink, personById: id => get('people', id),
    sourceFor: id => sources.get(id), selected: selected?.identifier, avatar, priorityIcon });
  results.innerHTML = rows || empty(queueQuery ? 'No matches' : queueTab === 'snoozed' ? 'No snoozed requests' : 'Nothing to review',
    queueQuery ? 'Try a different title, issue ID, or keyword.' : 'New requests will appear here when they’re ready for review.');
  const count = results.querySelectorAll('.queue-row').length;
  document.querySelector('#queue-count').textContent = `${count} ${count === 1 ? 'issue' : 'issues'}`;
  const detail = document.querySelector('#triage-detail');
  const issue = selected?.team_id === id ? selected : null;
  detail.dataset.review = review || '';
  displayQueuePreview(detail, review ? issue : null, review ? issue
    ? triagePreview(issue)
    : '<div class="queue-detail-empty"><h2 id="triage-issue-title" tabindex="-1">Request unavailable</h2><button type="button" class="button compact" data-action="close-triage-preview">Back to triage</button></div>'
    : `<div class="queue-detail-empty"><span class="inbox-empty-icon" aria-hidden="true">${icon('triage')}</span><strong>${count ? 'Select a request to review' : 'No requests to review'}</strong></div>`, Boolean(review));
}

const triagePreviewLink = issue => `#${scope}?review=${encodeURIComponent(issue.identifier)}`;

function displayQueuePreview(detail, issue, markup, shown) {
  const scroll = detail.dataset.issue === issue?.id ? detail.scrollTop : 0;
  const split = detail.closest('.queue-split');
  const results = split.querySelector('#queue-results');
  const listVisible = Boolean(results.getClientRects().length);
  if (listVisible) split.dataset.listScroll = results.scrollTop;
  detail.dataset.issue = issue?.id || '';
  split.classList.toggle('has-queue-detail', shown);
  if (!listVisible && results.getClientRects().length) results.scrollTop = Number(split.dataset.listScroll || 0);
  detail.innerHTML = markup;
  detail.scrollTop = scroll;
}

function triagePreview(issue) {
  const team = get('teams', issue.team_id);
  const requester = get('people', issue.creator_id);
  const requesterName = data.intakeSources.find(source => source.issue_id === issue.id)?.contact_name || requester?.name || 'a workspace member';
  const assignee = get('people', issue.assignee_id);
  const status = get('statuses', issue.status_id);
  const project = get('projects', issue.project_id);
  const activities = data.activity.filter(entry => entry.issue_id === issue.id && !entry.deleted_at).slice(-6);
  const links = [...main.querySelectorAll('[data-queue-link]')];
  const index = links.findIndex(link => link.dataset.id === issue.id);
  const previous = index > 0 ? links[index - 1] : null;
  const next = links[index + 1];
  const openLink = `${issueLink(issue)}&review=${encodeURIComponent(issue.identifier)}`;
  return `<header class="queue-detail-header">
    <button type="button" class="icon-button" data-action="close-triage-preview" aria-label="Back to triage" title="Back to triage">${icon('back')}</button>
    <span class="issue-id">${escape(issue.identifier)}</span>
    <div class="triage-preview-nav">
      ${previous ? `<a class="icon-button" data-triage-step="-1" href="${previous.hash}" aria-label="Previous request" title="Previous request">${icon('back', 'step-up')}</a>` : ''}
      ${next ? `<a class="icon-button" data-triage-step="1" href="${next.hash}" aria-label="Next request" title="Next request">${icon('back', 'step-down')}</a>` : ''}
    </div><a class="button compact" href="${openLink}">Open issue ${icon('external')}</a>
  </header>
  <div class="queue-detail-body">
    <div class="inbox-detail-event">${avatar(requester)}<span>Requested by ${escape(requesterName)} · <time datetime="${new Date(issue.created_at).toISOString()}">${escape(timestamp(issue.created_at))}</time></span></div>
    <h2 id="triage-issue-title" tabindex="-1">${escape(issue.title)}</h2>
    <div class="preview-meta">${status ? `<span>${issueStatusIcon(issue, status)} ${issue.is_duplicate ? 'Duplicate' : escape(status.name)}</span>` : ''}<span>${priorityIcon(issue.priority)} ${priorityNames[issue.priority]}</span><span>${avatar(assignee)} ${escape(assignee?.name || 'Unassigned')}</span>
      ${project ? `<a class="subtle-tag" href="#projects/${project.id}">${escape(project.name)}</a>` : ''}${issueLabels(issue)}</div>
    ${issueIntakeSource(issue)}
    ${awaitingTriage(issue) && !issue.archived_at ? triageActions(issue, team) : ''}
    <section class="triage-preview-description"><h3>Description</h3><div class="preview-description markdown-content ${issue.description ? '' : 'muted'}">${renderMarkdown(issue.description || 'No description')}</div></section>
    ${activities.length ? `<section class="triage-preview-activity"><h3>Recent activity</h3><ol class="activity">${issueActivityRows(activities, { dateTime: timestamp })}</ol></section>` : ''}
  </div>`;
}

function issueIntakeSource(issue) {
  const source = data.intakeSources.find(source => source.issue_id === issue.id);
  if (!source) return '';
  const contact = [source.contact_name, source.contact_email].filter(Boolean).map(escape).join(' · ');
  return `<section class="issue-intake-source" aria-label="Request source"><dl>
    <div><dt>Request form</dt><dd>${escape(source.form_name)}</dd></div>
    <div><dt>Channel</dt><dd>${source.channel === 'shared_link' ? 'Shared link' : 'Workspace form'}</dd></div>
    ${source.response_target ? `<div><dt>First response</dt><dd>${responseBadge(source.response_target, true)}</dd></div>` : ''}
    ${source.resolution_target ? `<div><dt>Resolution</dt><dd>${responseBadge(source.resolution_target, true, 'resolution')}</dd></div>` : ''}
    ${contact ? `<div><dt>Submitted contact</dt><dd>${contact}</dd></div>` : ''}</dl>
    ${source.can_view_answers ? `<details data-intake-answers="${escape(issue.id)}"><summary>Original answers</summary><div></div></details>
      <a class="intake-back" href="${requestLink(source.form_id, source.request_id)}">Track request</a>` : ''}</section>`;
}

async function showIntakeAnswers(event) {
  const disclosure = event.target;
  if (!disclosure.matches('[data-intake-answers]') || !disclosure.open || disclosure.dataset.loading) return;
  disclosure.dataset.loading = 'true';
  const results = disclosure.querySelector('div');
  results.innerHTML = '<p role="status">Loading answers…</p>';
  try {
    const answers = await api(`/api/issues/${encodeURIComponent(disclosure.dataset.intakeAnswers)}/intake-answers`);
    results.innerHTML = answers.length ? `<dl class="intake-original-answers">${answers.map(answer => {
      const value = typeof answer.value === 'boolean' ? answer.value ? 'Yes' : 'No' : Array.isArray(answer.value) ? answer.value.join(', ') : answer.value;
      return `<div><dt>${escape(answer.label)}</dt><dd>${escape(value)}</dd></div>`;
    }).join('')}</dl>` : '<p class="muted">This form contained a title only.</p>';
  } catch (error) {
    results.innerHTML = `<p role="alert">${escape(error.message)}</p>`;
    delete disclosure.dataset.loading;
  }
}

main.addEventListener('toggle', showIntakeAnswers, true);
issueDialog.addEventListener('toggle', showIntakeAnswers, true);

function displayInbox(results) {
  const active = data.inbox.filter(item => !item.dismissed_at);
  const dismissed = data.inbox.filter(item => item.dismissed_at).sort((a, b) => b.dismissed_at - a.dismissed_at);
  const unread = data.inbox.filter(isUnread);
  const snoozed = active.filter(item => isSnoozed(item.snoozed_until));
  const items = { dismissed, snoozed, unread }[queueTab] || active.filter(item => !isSnoozed(item.snoozed_until));
  const matched = inboxItems(items, queueQuery, inboxResource, id => get('people', id));
  if (inboxOldestFirst) matched.reverse();
  const visible = new Set(matched.map(item => inboxNoticeId(item.notice)));
  for (const id of inboxSelection) if (!visible.has(id)) inboxSelection.delete(id);
  const route = currentRoute();
  const opened = route.notice ? null : openedIssue();
  const selected = route.notice || opened?.id;
  const notification = findInboxNotice(selected);
  const issue = route.notice && notification?.form_id ? inboxResource(notification) : opened;
  document.querySelector('#queue-tabs').innerHTML = queueTabs([['all', 'All'], ['unread', 'Unread', unread.length],
    ['snoozed', 'Snoozed', snoozed.length], ['dismissed', 'Dismissed']], queueTab);
  document.querySelector('[data-action="inbox-read-all"]').disabled = !unread.length;
  document.querySelector('#queue-count').textContent = `${matched.length} ${matched.length === 1 ? 'notification' : 'notifications'}`;
  results.innerHTML = inboxRows(matched, {
    selected, checked: inboxSelection, avatar,
    issueStatus: item => {
      const status = get('statuses', item.status_id);
      return status ? `${issueStatusIcon(item, status)}<span class="visually-hidden">${item.is_duplicate ? 'Duplicate' : escape(status.name)}</span>` : '';
    },
  }) || empty(queueQuery ? 'No matches' : { snoozed: 'No snoozed notifications', dismissed: 'No dismissed notifications' }[queueTab] || 'You’re caught up',
    queueQuery ? 'Try a different title, issue ID, or keyword.' : queueTab === 'dismissed' ? 'Dismissed notifications can be restored from this tab.' : 'Updates and mentions will appear here.');
  renderInboxSelection();
  const detail = document.querySelector('#inbox-detail');
  const requested = Boolean(route.issue || route.notice);
  const documentItem = route.notice && notification?.document_id && inboxResource(notification);
  const project = route.notice && notification?.project_id && inboxResource(notification);
  const initiative = route.notice && notification?.initiative_id && inboxResource(notification);
  const update = project ? get('projectUpdates', notification.project_update_id)
    : initiative && data.initiativeActivity.find(entry => entry.update_key === notification.initiative_update_key);
  const reminder = project && notification.project_reminder_id;
  const previewRecord = route.notice && (issue || documentItem || update || reminder) ? { id: notification.id } : issue;
  displayQueuePreview(detail, previewRecord, reminder ? inboxProjectReminderPreview(project, notification) : update ? inboxPlanningUpdatePreview(project || initiative, update, notification)
    : documentItem ? inboxDocumentPreview(documentItem, notification) : issue ? inboxPreview(issue, notification) : requested
    ? '<div class="queue-detail-empty"><h2 id="inbox-issue-title" tabindex="-1">Notification unavailable</h2><button type="button" class="button compact" data-action="close-inbox-preview">Back to inbox</button></div>'
    : `<div class="queue-detail-empty"><span class="inbox-empty-icon" aria-hidden="true">${icon('inbox')}</span><strong>${unread.length ? `${unread.length} unread ${unread.length === 1 ? 'notification' : 'notifications'}` : 'You’re caught up'}</strong>${items.length ? '<p>Select a notification to see its details.</p>' : ''}</div>`, requested);
}

function findInboxNotice(id) {
  return data.inbox.find(notice => inboxNoticeId(notice) === id);
}

function inboxResource(notice) {
  if (notice.initiative_id) return get('initiatives', notice.initiative_id);
  if (notice.project_id) return get('projects', notice.project_id);
  return notice.document_id ? get('documents', notice.document_id) : get('issues', notice.issue_id);
}

const projectUpdateLink = update => `#projects/${update.project_id}/activity?focus=project-update-${update.id}`;

function inboxProjectReminderPreview(project, notice) {
  return `<header class="queue-detail-header"><button class="icon-button" type="button" data-action="close-inbox-preview" aria-label="Back to inbox">${icon('back')}</button>
    <a class="button compact" href="#projects/${project.id}/activity?focus=post-project-update">Go to project updates ${icon('external')}</a></header>
    <div class="queue-detail-body"><div class="inbox-detail-event">${icon('clock')}<span>Project update due ·
      <time datetime="${new Date(notice.due_at).toISOString()}">${escape(timestamp(notice.due_at))}</time></span></div>
      <h2 id="inbox-issue-title" tabindex="-1">${escape(project.name)}</h2>
      <div class="inbox-detail-actions">${notificationActions(notice)}</div></div>`;
}

function inboxPlanningUpdatePreview(item, update, notification) {
  const actor = get('people', update.author_id);
  const link = notification.initiative_id ? initiativeUpdateLink(update) : projectUpdateLink(update);
  return `<header class="queue-detail-header"><button class="icon-button" type="button" data-action="close-inbox-preview" aria-label="Back to inbox">${icon('back')}</button>
    <a class="button compact" href="${link}">Open update ${icon('external')}</a></header>
    <div class="queue-detail-body"><div class="inbox-detail-event">${avatar(actor)} <span>${escape(inboxActivity(notification, actor))}
      · <time datetime="${update.created_at}">${escape(timestamp(update.created_at))}</time></span></div>
      <h2 id="inbox-issue-title" tabindex="-1">${escape(item.name)}</h2>
      <div class="preview-meta">${healthBadge(update.health)}</div>
      <div class="preview-description markdown-content">${renderMarkdown(update.body)}</div>
      <div class="inbox-detail-actions">${notificationActions(notification)}</div></div>`;
}

function inboxDocumentPreview(item, notification) {
  if (inboxDocumentLoad?.id !== notification.id || inboxDocumentLoad.updated !== item.updated_at || inboxDocumentLoad.version !== item.version) {
    const load = { id: notification.id, updated: item.updated_at, version: item.version };
    inboxDocumentLoad = load;
    const refresh = () => {
      if (inboxDocumentLoad !== load || scope !== 'inbox' || currentRoute().notice !== notification.id) return;
      const focused = document.activeElement?.id === 'inbox-issue-title';
      displayQueue();
      if (focused) main.querySelector('#inbox-issue-title')?.focus({ preventScroll: true });
    };
    api(`/api/documents/${item.id}`).then(detail => { load.detail = detail; }, error => { load.error = error.message; }).then(refresh);
  }
  const actor = get('people', notification.actor_id) || inboxDocumentActor(notification);
  const time = notification.updated_at;
  const { detail, error } = inboxDocumentLoad;
  const comment = detail?.comments.find(comment => comment.id === notification.comment_id);
  const target = notification.comment_id ? `document-comment-${notification.comment_id}` : 'document-content';
  const openLabel = notification.comment_id ? 'Open comment' : 'Open document';
  const preview = notification.comment_id ? comment?.body : detail?.body;
  return `<header class="queue-detail-header"><button class="icon-button" type="button" data-action="close-inbox-preview" aria-label="Back to inbox" title="Back to inbox">${icon('back')}</button>
    ${icon('document')}${!error && (!detail || !notification.comment_id || comment) ? `<a class="button compact" href="#documents/${escape(item.id)}?focus=${escape(target)}">${openLabel} ${icon('external')}</a>` : ''}</header>
    <div class="queue-detail-body"><div class="inbox-detail-event">${avatar(actor)} <span>${escape(inboxActivity(notification, actor))} · <time datetime="${new Date(time).toISOString()}">${escape(timestamp(time))}</time></span></div>
      <h2 id="inbox-issue-title" tabindex="-1">${escape(item.title)}</h2>
      <div class="preview-description markdown-content">${error ? `<p class="muted">${escape(error)}</p>` : !detail ? '<p role="status">Loading document…</p>'
        : notification.comment_id && !comment ? '<p class="muted">This comment is unavailable.</p>' : renderMarkdown(preview || 'No document text')}</div>
      <div class="inbox-detail-actions">${notificationActions(notification)}
      ${isSnoozed(notification.snoozed_until) ? `<span class="muted">Until ${escape(timestamp(notification.snoozed_until))}</span>` : ''}</div></div>`;
}

function renderInboxSelection() {
  const bar = document.querySelector('#inbox-selection');
  const count = inboxSelection.size;
  const checks = main.querySelectorAll('[data-inbox-check]');
  for (const check of checks) check.checked = inboxSelection.has(check.dataset.inboxCheck);
  bar.hidden = !checks.length;
  bar.innerHTML = `<div class="inbox-selection-bar">
    <button type="button" class="button compact" data-action="inbox-select-all">${count === Math.min(checks.length, 500) ? 'Clear selection' : 'Select visible'}</button>
    ${count ? `<span role="status">${count} selected</span>
      ${queueTab === 'dismissed' ? '<button type="button" class="button compact" data-action="inbox-bulk-restore">Restore to Inbox</button>' : `
      <button type="button" class="button compact" data-action="inbox-bulk-read">Mark read</button>
      <button type="button" class="button compact" data-action="inbox-bulk-unread">Mark unread</button>
      <button type="button" class="button compact" data-action="inbox-bulk-snooze">${queueTab === 'snoozed' ? 'Unsnooze' : 'Snooze'}</button>
      <button type="button" class="button compact" data-action="inbox-bulk-dismiss">Dismiss</button>`}` : ''}
  </div>`;
}

function inboxPreview(issue, notification) {
  const status = get('statuses', issue.status_id);
  const project = get('projects', issue.project_id);
  const assignee = get('people', issue.assignee_id);
  const actor = get('people', notification?.actor_id);
  const time = notification?.updated_at;
  const snoozed = isSnoozed(notification?.snoozed_until);
  let target = '';
  let openLabel = 'Open issue';
  const customerRequest = notification?.form_id && requestLink(notification.form_id, notification.request_id);
  if (notification?.activity_id) {
    target = `&focus=comment-${notification.activity_id}`;
    openLabel = notification.kind === 'reply' ? 'Open reply' : 'Open comment';
  } else if (notification?.kind === 'mention') {
    target = '&focus=description-content';
    openLabel = 'Open description';
  }
  return `<header class="queue-detail-header"><button class="icon-button" type="button" data-action="${customerRequest ? 'close-inbox-preview' : 'close-issue'}" aria-label="Back to inbox" title="Back to inbox">${icon('back')}</button>
    <span class="issue-id">${escape(issue.identifier)}</span><a class="button compact" href="${customerRequest || issueLink(issue, 'issues') + target}">${customerRequest ? 'Open request' : openLabel} ${icon('external')}</a></header>
    <div class="queue-detail-body">
      ${notification ? `<div class="inbox-detail-event">${customerRequest ? icon('clock') : avatar(actor)} <span>${escape(inboxActivity(notification, actor))} · <time datetime="${new Date(time).toISOString()}">${escape(timestamp(time))}</time></span></div>` : ''}
      <h2 id="inbox-issue-title" tabindex="-1">${escape(issue.title)}</h2>
      <div class="preview-meta">${status ? `<span>${issueStatusIcon(issue, status)} ${issue.is_duplicate ? 'Duplicate' : escape(status.name)}</span>` : ''}<span>${priorityIcon(issue.priority)} ${priorityNames[issue.priority]}</span><span>${avatar(assignee)} ${escape(assignee?.name || 'Unassigned')}</span>
        ${project ? `<a class="subtle-tag" href="#projects/${project.id}">${escape(project.name)}</a>` : ''}${issueLabels(issue)}</div>
      <div class="preview-description markdown-content ${issue.description ? '' : 'muted'}">${renderMarkdown(issue.description || 'No description')}</div>
      ${notification ? `<div class="inbox-detail-actions">
        ${notificationActions(notification)}
        ${snoozed ? `<span class="muted">Until ${escape(timestamp(notification.snoozed_until))}</span>` : ''}
      </div>` : ''}
    </div>`;
}

function scheduleSnoozedItems() {
  clearTimeout(snoozeTimer);
  if (!data) return;
  const current = Date.now();
  const requestTimes = data.intakeSources.flatMap(({ response_target, resolution_target }) => [response_target, resolution_target]
    .flatMap(target => target && target.responded_at === null && !target.paused ? [target.remind_at, target.due_at] : []));
  const deadlines = [...data.inbox.map(row => row.snoozed_until), ...data.issues.map(issue => issue.triage_snoozed_until), ...requestTimes];
  const next = deadlines.reduce((earliest, time) => time > current && time < earliest ? time : earliest, Infinity);
  if (!Number.isFinite(next)) return;
  snoozeTimer = setTimeout(() => {
    if (!data) return;
    renderSidebar();
    displayQueue();
    refreshCustomerRows();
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
    const currentDocumentId = context().page === 'documents' ? context().id : null;
    const lostDocument = currentDocumentId && get('documents', currentDocumentId) && !updated.documents.some(item => item.id === currentDocumentId);
    const currentView = savedView();
    const currentViewId = scope.match(/^views\/([^/]+)$/)?.[1];
    const nextView = currentViewId && updated.views.find(view => view.id === currentViewId);
    const dialogView = formDialog.open && ['share-view', 'view-access', 'remove-view', 'view'].includes(editing?.kind) && editing?.id;
    const lostView = currentView && !nextView || dialogView && !updated.views.some(view => view.id === dialogView);
    const noticeId = scope === 'inbox' && currentRoute().notice;
    const lostNotice = noticeId && findInboxNotice(noticeId) && !updated.inbox.some(notice => inboxNoticeId(notice) === noticeId);
    const focused = document.activeElement;
    if (!lostAccess && !lostDocument && !lostNotice && !lostView && (writePending || formDialog.open || searchDialog.open || dragged || scheduleDrag || document.querySelector('#inline-issue-form, #initiative-summary-form, .queue-resizing, #row-issue-actions:popover-open, .reaction-picker:popover-open, [data-uploading]') || focused?.matches('input, textarea, select, [contenteditable]'))) {
      liveDirty = true;
      deferred = true;
      return;
    }
    if (lostAccess) {
      formDialog.close();
      searchDialog.close();
      filters = {};
      initiativeFilters = {};
      initiativeViewDraft = undefined;
      projectViewDraft = undefined;
      selection.clear();
      quickIssue = undefined;
      selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
    }
    if (lostDocument) {
      if (editing?.kind.startsWith('document-') && (!writePending || editing.autosave)) {
        editing.autosave?.dispose();
        formDialog.close();
        formDialog.replaceChildren();
      }
      documentLoad = undefined;
    }
    if (lostNotice) inboxDocumentLoad = undefined;
    if (lostView) {
      formDialog.close();
      searchDialog.close();
      initiativePreviewId = initiativePreviewOrigin = undefined;
      initiativeViewDraft = projectViewDraft = undefined;
    }
    const changedSharedView = nextView && !nextView.can_manage && JSON.stringify(currentView?.config) !== JSON.stringify(nextView.config);
    if (changedSharedView) {
      filters = { ...nextView.config.filters };
      tab = nextView.config.tab || 'all';
      layout = nextView.config.layout || 'list';
      initiativeViewDraft = projectViewDraft = undefined;
    }
    const savedStatus = savedView()?.config.filters.status;
    data = updated;
    if (lostAccess) for (const id of commentDrafts.keys()) {
      if (!get('issues', id)) commentDrafts.delete(id);
    }
    if (lostAccess) {
      const roots = new Set(data.activity.filter(entry => !entry.reply_to_id).map(entry => `${entry.issue_id}/${entry.id}`));
      for (const id of replyDrafts.keys()) if (!roots.has(id)) replyDrafts.delete(id);
      for (const id of openThreads) if (!roots.has(id)) openThreads.delete(id);
    }
    if (savedStatus && filters.status === savedStatus) filters.status = savedView()?.config.filters.status ?? filters.status;
    if (scope.startsWith('settings/intake/')) intakeManagement = undefined;
    if (scope === 'requests' || scope.startsWith('requests/')) customerPage = undefined;
    const projectAction = focused?.closest('.initiative-project-toolbar button[data-action]')?.dataset.action;
    render();
    if (projectAction) main.querySelector(`.initiative-project-toolbar [data-action="${CSS.escape(projectAction)}"]`)?.focus({ preventScroll: true });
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
  focusAfterSidebarNavigation = false;
  setMobileNavigation(false);
  projectDisplays.clear();
  projectViewDraft = undefined;
  initiativeFilters = {};
  initiativeViewDraft = undefined;
  initiativePreviewId = initiativePreviewOrigin = undefined;
  documentLoad = lastDocumentVisit = undefined;
  inboxDocumentLoad = lastDocumentFocus = undefined;
  intakeRequest = intakeManagement = undefined;
  customerPage = undefined;
  publicFollowup = customerMessage = undefined;
  Object.assign(customerFilters, { query: '', team: '', account: '', status: '', response: '', resolution: '' });
  clearTimeout(documentSearchTimer);
  live?.close();
  live = null;
  liveDirty = false;
  try {
    const route = currentRoute();
    const publicForm = route.page.match(/^request\/([^/]+)$/);
    const followup = route.page.match(/^follow-up\/([^/]+)$/);
    const session = publicForm || followup ? null : await api('/api/session');
    if (publicForm || followup || !session.signedIn || route.page === 'join') {
      data = undefined;
      settings = undefined;
      scope = undefined;
      quickIssue = undefined;
      commentDrafts.clear();
      replyDrafts.clear();
      openThreads.clear();
      clearTimeout(notifyTimer);
      notice.replaceChildren();
      selection.clear();
      selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
      sidebar.innerHTML = '';
      for (const dialog of [issueDialog, formDialog, searchDialog]) {
        dialog.close();
        dialog.replaceChildren();
      }
      document.body.classList.add('account-screen');
      if (publicForm) {
        showIntakeRequest(publicForm[1], true);
        return;
      }
      if (followup) {
        showPublicFollowup(followup[1]);
        return;
      }
      const mode = route.page === 'join' ? session.signedIn ? 'switch' : 'join' : session.needsSetup ? 'setup' : 'sign-in';
      main.innerHTML = accountPage(mode, session.workspace);
      return;
    }
    data = await api();
    try {
      const groups = JSON.parse(localStorage.getItem(groupStorageKey()));
      collapsedGroups = new Set(Array.isArray(groups) ? groups.filter(key => typeof key === 'string') : []);
    } catch { collapsedGroups = new Set(); }
    document.body.classList.remove('account-screen');
    updateRoute();
    connectLive();
    await importLocalDrafts();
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

function projectDirectory(collection) {
  const state = projectDisplay(collection);
  const teamProjects = collection.team && new Set(data.projectTeams.filter(link => link.team_id === collection.team.id).map(link => link.project_id));
  const initiatives = new Map(data.initiatives.filter(item => !item.archived_at).map(item => [item.id, item]));
  const projectInitiatives = Map.groupBy(data.initiativeProjects.filter(link => initiatives.has(link.initiative_id)), link => link.project_id);
  const visibleIssues = Map.groupBy(data.issues.filter(issue => issue.project_id && !issue.archived_at), issue => issue.project_id);
  const rows = data.projects.filter(project => !project.archived_at && (!teamProjects || teamProjects.has(project.id))).map(project => {
    const issueList = visibleIssues.get(project.id) || [];
    return {
      project, issues: issueList.length, complete: countComplete(issueList),
      health: updatesFor(project.id)[0]?.health || '',
      lead: get('people', project.lead_id),
      initiatives: (projectInitiatives.get(project.id) || []).map(link => initiatives.get(link.initiative_id)),
      assignees: [...new Set(issueList.map(issue => issue.assignee_id).filter(Boolean))].map(id => get('people', id)).filter(Boolean),
    };
  });
  const filtered = rows.filter(row => (!state.status || row.project.status === state.status)
    && (!state.health || (row.health || 'none') === state.health)
    && (!state.priority || row.project.priority === Number(state.priority))
    && (!state.initiative || row.initiatives.some(item => item.id === state.initiative)));
  const order = {
    name: row => row.project.name, priority: row => row.project.priority || priorityNames.length,
    lead: row => row.lead?.name || '', target: row => row.project.target_date || '',
    issues: row => row.issues, status: row => projectStatuses.indexOf(row.project.status),
  }[state.sort];
  filtered.sort((a, b) => {
    const left = order(a);
    const right = order(b);
    if (left === '' || right === '') return Number(left === '') - Number(right === '') || a.project.name.localeCompare(b.project.name);
    const compared = typeof left === 'number' ? left - right : left.localeCompare(right);
    return (state.descending ? -compared : compared) || a.project.name.localeCompare(b.project.name);
  });

  const filterChoices = [
    ['status', 'Status', projectStatuses.map(name => ({ id: name, name }))],
    ['health', 'Health', [...Object.entries(projectHealth).map(([id, { label }]) => ({ id, name: label })), { id: 'none', name: 'No updates' }]],
    ['priority', 'Priority', priorityNames.map((name, id) => ({ id, name }))],
    ...(initiatives.size || state.initiative ? [['initiative', 'Initiative', [...initiatives.values(),
      ...(state.initiative && !initiatives.has(state.initiative) ? [{ id: state.initiative, name: 'Unavailable initiative' }] : [])]]] : []),
  ];
  const activeFilters = filterChoices.filter(([key]) => state[key]).length;
  const filteredProjects = filtered.map(row => row.project);
  const results = filtered.length
    ? collection.timeline ? projectRoadmap(data, filteredProjects, state, avatar)
      : state.layout === 'cards' ? projectCards(filteredProjects) : projectTable(filtered, state)
    : empty(rows.length ? 'No matching projects' : 'No projects yet', rows.length ? 'Change or clear your filters.' : 'Projects will appear here when created.');
  const routes = collection.view ? `
    <button type="button" class="tab ${collection.timeline ? '' : 'current'}" data-action="set-saved-project-layout" data-value="list" aria-pressed="${!collection.timeline}">Projects</button>
    <button type="button" class="tab ${collection.timeline ? 'current' : ''}" data-action="set-saved-project-layout" data-value="timeline" aria-pressed="${collection.timeline}"><span aria-hidden="true">▱</span> Timeline view</button>` : `
    <a class="tab ${collection.timeline ? '' : 'current'}" href="#${collection.route}" ${collection.timeline ? '' : 'aria-current="page"'}>All projects</a>
    <a class="tab ${collection.timeline ? 'current' : ''}" href="#${collection.route}/timeline" ${collection.timeline ? 'aria-current="page"' : ''}><span aria-hidden="true">▱</span> Timeline view</a>`;
  return `<div class="tracker-bar project-collection-bar"><nav class="tabs initiative-tabs" aria-label="Project views">${routes}
    </nav><div class="tracker-actions">
    <button type="button" class="view-control" popovertarget="project-filters" aria-label="Filter projects" title="Filter projects"><span class="filter-glyph" aria-hidden="true"></span>${activeFilters ? `<span class="count-badge">${activeFilters}</span>` : ''}</button>
    <section class="toolbar-popover" id="project-filters" popover aria-label="Project filters"><div class="popover-header"><strong>Filters</strong><button type="button" class="text-button" data-action="clear-project-filters">Clear all</button></div><div class="filter-fields">
    ${filterChoices.map(([key, label, choices]) => `<label><span>${label}</span><select class="filter-select" data-project-filter="${key}">${placeholder('Any', choices, state[key])}</select></label>`).join('')}</div></section>
    <button type="button" class="view-control" popovertarget="project-display" aria-label="Project display" title="Project display"><span class="display-glyph" aria-hidden="true"></span></button>
    <section class="toolbar-popover" id="project-display" popover aria-label="Project display options"><div class="popover-header"><strong>Display</strong></div><div class="filter-fields">
    ${!collection.timeline || collection.view ? `<label><span>Layout</span><select id="project-list-layout" class="filter-select">${options([{ id: 'list', name: 'List' }, { id: 'cards', name: 'Cards' }, ...(collection.view ? [{ id: 'timeline', name: 'Timeline' }] : [])], state.layout)}</select></label>` : ''}
    <label><span>Sort by</span><select id="project-order" class="filter-select">${options(projectSorts, state.sort)}</select></label>
    <label><span>Descending</span><input type="checkbox" id="project-descending" ${state.descending ? 'checked' : ''}></label></div></section>
    ${planningViewMenu('project', collection.view)}
    </div></div>
    ${collection.timeline ? `<div class="roadmap-toolbar project-timeline-toolbar">${roadmapControls(state)}</div>` : ''}${results}`;
}

function projectTable(rows, state) {
  const headers = [['name', 'Name'], ['', 'Health'], ['', 'Initiatives'], ['priority', 'Priority'], ['lead', 'Lead'],
    ['', 'Assignees'], ['target', 'Target date'], ['issues', 'Issues'], ['status', 'Status']];
  return `<div class="project-table-scroll" tabindex="0" role="region" aria-label="Project list"><table class="project-table" aria-label="Projects">
    <thead><tr>${headers.map(([key, name]) => {
      const sorted = key === state.sort;
      const sort = sorted ? `aria-sort="${state.descending ? 'descending' : 'ascending'}"` : '';
      return `<th scope="col" ${sort}>${key ? `<button type="button" class="text-button" data-action="sort-projects" data-sort="${key}">${name}${sorted ? ` <span aria-hidden="true">${state.descending ? '↓' : '↑'}</span>` : ''}</button>` : name}</th>`;
    }).join('')}</tr></thead><tbody>${rows.map(({ project, health, lead, initiatives, issues, complete, assignees }) => {
      const initiative = initiatives[0];
      const percent = issues ? Math.round(complete / issues * 100) : 0;
      return `<tr data-project-row="${project.id}">
      <td><a class="project-table-link" href="#projects/${project.id}"><span class="project-cube roadmap-project-icon ${escape(project.color)}" aria-hidden="true"></span><span title="${escape(project.name)}">${escape(project.name)}</span></a></td>
      <td><span class="project-table-health ${health}">${projectHealthIcon(health)}${projectHealth[health]?.label || 'No updates'}</span></td>
      <td>${initiative ? `<span class="project-table-initiative"><a href="#initiatives/${initiative.id}" title="${escape(initiative.name)}"><span aria-hidden="true">◈</span><span>${escape(initiative.name)}</span></a>${initiatives.length > 1 ? `<span class="muted" title="${escape(initiatives.slice(1).map(item => item.name).join(', '))}">+${initiatives.length - 1}</span>` : ''}</span>` : '<span class="muted">—</span>'}</td>
      <td>${priorityIcon(project.priority)}</td><td>${avatar(lead)}</td>
      <td>${assignees.length ? `<span class="project-assignees">${assignees.slice(0, 4).map(person => avatar(person)).join('')}${assignees.length > 4 ? `<span class="muted">+${assignees.length - 4}</span>` : ''}</span>` : '<span class="muted">—</span>'}</td>
      <td>${project.target_date ? `<time datetime="${escape(project.target_date)}">${dateLabel(project.target_date)}</time>` : '<span class="muted">—</span>'}</td>
      <td class="project-issue-count">${issues}</td><td><span class="project-table-status" title="${complete} of ${issues} issues done">${projectStatusIcon(project.status)}${percent}%</span></td></tr>`;
    }).join('')}</tbody></table></div>`;
}

function projectCards(projects) {
  return `<div class="directory project-cards">${projects.map(project => {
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

function projectUpdates(project, history = false) {
  const entries = updatesFor(project.id);
  const canPost = project.can_edit && (entries.length || !project.lead_id || project.lead_id === data.viewer || data.role === 'owner');
  const visible = history ? entries : entries.slice(0, 1);
  return `<section class="settings-section project-updates" aria-labelledby="project-updates"><header><h2 id="project-updates">${history ? 'Project updates' : 'Latest update'}</h2>
    <div class="project-badges">${!history && entries.length > 1 ? `<a class="button compact" href="#projects/${project.id}/activity">History (${entries.length})</a>` : ''}
    ${project.can_edit ? '<button type="button" class="button compact" data-action="project-update-reminders">Reminders</button>' : ''}
    ${canPost ? '<button class="button compact" data-action="new-project-update">+ Post update</button>' : ''}</div></header>
    ${visible.length ? visible.map(update => {
      const author = get('people', update.author_id);
      const editable = project.can_edit && (update.author_id === data.viewer || data.role === 'owner');
      return `<article class="project-update" id="project-update-${update.id}" tabindex="-1"><header class="project-update-head">
        ${avatar(author)}<strong>${escape(author.name)}</strong>${healthBadge(update.health)}<time datetime="${update.created_at}">${dateLabel(update.created_at, true)}</time>
        <button type="button" class="text-button" data-action="copy-project-update" data-id="${update.id}">Copy link</button>
        ${editable ? `<button class="text-button" data-action="edit-project-update" data-id="${update.id}">Edit update</button>
          <button type="button" class="text-button" data-action="remove-project-update" data-id="${update.id}">Remove</button>` : ''}</header>
        <div class="markdown-content">${renderMarkdown(update.body)}</div></article>`;
    }).join('') : '<p class="milestone-empty">No updates yet.</p>'}</section>`;
}

function projectMilestones(project, issues) {
  const milestones = milestonesFor(project.id);
  return `<section class="settings-section project-milestones" aria-labelledby="project-milestones"><header><h2 id="project-milestones">Milestones</h2>
    ${project.can_edit ? '<button class="button compact" data-action="new-milestone">+ Add milestone</button>' : ''}</header>
    ${milestones.length ? `<ul class="settings-list">${milestones.map(milestone => {
      const linked = issues.filter(issue => issue.milestone_id === milestone.id);
      return `<li class="milestone-row"><div class="milestone-name"><a class="text-button" href="#projects/${project.id}/issues?milestone=${milestone.id}">${escape(milestone.name)}</a>
        ${milestone.description ? `<p>${escape(milestone.description)}</p>` : ''}</div>
        <span class="milestone-date">${milestone.target_date ? dateLabel(milestone.target_date, true) : 'No target date'}</span>${progress(linked)}
        ${project.can_edit ? `<div class="settings-actions"><button class="button compact" data-action="edit-milestone" data-id="${milestone.id}">Edit</button><button class="text-button" data-action="remove-milestone" data-id="${milestone.id}">Remove</button></div>` : ''}</li>`;
    }).join('')}</ul>` : `<p class="milestone-empty">${project.can_edit ? 'Add a milestone to group work and track a delivery date.' : 'This project has no milestones.'}</p>`}</section>`;
}

function renderProject(container, project, section) {
  const page = ['issues', 'activity'].includes(section) ? section : 'overview';
  const route = `#projects/${project.id}`;
  const issues = baseIssues();
  const teams = data.projectTeams.filter(link => link.project_id === project.id).map(link => get('teams', link.team_id)).filter(Boolean);
  const properties = projectProperties(project, teams, issues);
  container.classList.add('project-detail-page');
  container.innerHTML = `<div class="tracker-bar project-detail-nav">
    <nav class="tabs initiative-tabs" aria-label="Project sections">${[['overview', 'Overview'], ['issues', 'Issues'], ['activity', 'Activity']].map(([value, label]) =>
      `<a class="tab ${value === page ? 'current' : ''}" href="${route}${value === 'overview' ? '' : '/' + value}" ${value === page ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <div class="tracker-actions">
      <button class="button compact" type="button" data-action="follow-project-updates" data-id="${project.id}" aria-pressed="${data.projectSubscriptions.includes(project.id)}">${data.projectSubscriptions.includes(project.id) ? 'Unfollow updates' : 'Follow updates'}</button>
      ${project.can_edit ? '<button class="button compact" type="button" data-action="edit-project">Edit project</button>' : ''}
      ${project.archived_at ? '<span class="subtle-tag">Archived</span>' : ''}
      ${project.can_manage ? `<button type="button" class="view-control" popovertarget="project-lifecycle-actions" aria-label="Project actions" title="Project actions">${icon('overflow')}</button>
        <div class="issue-actions-menu project-lifecycle-menu" id="project-lifecycle-actions" popover aria-label="Project actions">
          <button type="button" class="button compact" data-action="${project.archived_at ? 'restore-project' : 'archive-project'}" data-id="${escape(project.id)}">${project.archived_at ? 'Restore project' : 'Archive project'}</button>
          <button type="button" class="button compact delete-issue-action" data-action="delete-project" data-id="${escape(project.id)}">Delete project</button>
        </div>` : ''}
      <button class="view-control" type="button" data-action="project-properties" aria-label="Project properties" aria-expanded="${showProjectProperties}" aria-controls="project-properties" title="Project properties"><span class="preview-glyph" aria-hidden="true"></span></button>
    </div>
  </div>${page === 'overview' ? `<div class="project-overview-title"><span class="project-cube roadmap-project-icon ${escape(project.color)}" aria-hidden="true"></span><h2>${escape(project.name)}</h2></div>` : ''}
  <div class="project-detail-grid ${page === 'issues' ? 'project-detail-tracker' : ''}">
    <div class="project-detail-body">${page === 'overview' ? `<section class="project-description"><h3>Description</h3>
      <div class="markdown-content ${project.description ? '' : 'muted'}">${renderMarkdown(project.description || 'No description yet.')}</div></section>
      ${projectUpdates(project)}${resourceLinks('project', project)}${documentGroup(data, 'project', project.id, project.can_edit)}${projectMilestones(project, issues)}${projectDependencies(project)}`
    : page === 'activity' ? projectUpdates(project, true) + projectIssueActivity(project) : ''}</div>
    ${properties}
  </div>`;
  if (page === 'issues') renderIssuePage(container.querySelector('.project-detail-body'), project.name, null, true);
}

function resourceLinks(kind, item) {
  const resources = data[kind + 'Resources'].filter(link => link[kind + '_id'] === item.id);
  const editable = kind === 'project' ? item.can_edit : item.can_manage && !item.archived_at;
  if (!resources.length && !editable) return '';
  return `<section class="settings-section project-resources" aria-labelledby="${kind}-resources"><header><h2 id="${kind}-resources">Resources</h2>
    ${editable ? `<button class="button compact" type="button" data-action="add-${kind}-resource">+ Add link</button>` : ''}</header>
    ${resources.length ? `<ul class="settings-list">${resources.map(resource => `<li>
      <div class="project-resource-name"><a href="${escape(resource.url)}" target="_blank" rel="noopener noreferrer">${escape(resource.name)} <span aria-hidden="true">↗</span></a>
        <span class="muted" title="${escape(resource.url)}">${escape(new URL(resource.url).hostname)}</span></div>
      ${editable ? `<div class="settings-actions"><button type="button" class="button compact" data-action="edit-${kind}-resource" data-id="${resource.id}" aria-label="Edit ${escape(resource.name)}">Edit</button>
        <button type="button" class="text-button" data-action="remove-${kind}-resource" data-id="${resource.id}" aria-label="Remove ${escape(resource.name)}">Remove</button></div>` : ''}
      </li>`).join('')}</ul>` : '<p class="milestone-empty">No links yet.</p>'}</section>`;
}

function projectIssueActivity(project) {
  const issues = new Map(data.issues.filter(issue => issue.project_id === project.id).map(issue => [issue.id, issue]));
  const entries = data.activity.filter(entry => issues.has(entry.issue_id)).slice(-30).reverse();
  return `<section class="settings-section project-updates" aria-labelledby="project-issue-activity"><header><h2 id="project-issue-activity">Recent issue activity</h2></header>
    ${entries.length ? entries.map(entry => {
      const issue = issues.get(entry.issue_id);
      const author = get('people', entry.actor_id);
      return `<article class="project-update"><header class="project-update-head">
        ${avatar(author)}<strong>${escape(author?.name || 'Workspace member')}</strong>
        <a class="dependency-project-link" href="${issueLink(issue)}">${escape(issue.identifier)}</a>
        <time datetime="${escape(entry.created_at)}">${dateLabel(entry.created_at, true)}</time></header><p>${escape(entry.body)}</p></article>`;
    }).join('') : '<p class="milestone-empty">No issue activity yet.</p>'}</section>`;
}

function projectProperties(project, teams, issues) {
  const lead = get('people', project.lead_id);
  const initiatives = data.initiativeProjects.filter(link => link.project_id === project.id)
    .map(link => get('initiatives', link.initiative_id)).filter(item => item && !item.archived_at);
  const date = value => value ? `<time datetime="${escape(value)}">${dateLabel(value, true)}</time>` : '<span class="muted">Not set</span>';
  const property = (label, value, name) => `<div><dt>${label}</dt><dd>${project.can_edit && name
    ? `<button type="button" class="project-property-control" data-action="edit-project" data-field="${name}" aria-label="Edit ${label.toLowerCase()}">${value}</button>` : value}</dd></div>`;
  return `<aside id="project-properties" class="project-properties-panel" aria-labelledby="project-properties-title" ${showProjectProperties ? '' : 'hidden'}>
    <h3 id="project-properties-title">Properties</h3><dl>
    ${property('Status', `${projectStatusIcon(project.status)} ${escape(project.status)}`, 'status')}
    ${property('Priority', `${priorityIcon(project.priority)} ${priorityNames[project.priority]}`, 'priority')}
    ${property('Lead', `${avatar(lead)} ${escape(lead?.name || 'No lead')}`, 'lead_id')}
    ${property('Start date', date(project.start_date), 'start_date')}
    ${property('Target date', date(project.target_date), 'target_date')}
    ${teams.length ? property('Teams', teams.map(team => `<a href="#team/${team.id}/projects" class="tag blue">${escape(team.name)}</a>`).join(' ')) : ''}
    ${initiatives.length ? property('Initiatives', initiatives.map(item => `<a href="#initiatives/${item.id}">${escape(item.name)}</a>`).join(' ')) : ''}
    </dl><div class="project-properties-progress"><h3>Progress</h3>${progress(issues, null, teams.map(team => team.id))}</div>
  </aside>`;
}

function workspaceHome(team) {
  const teamRoute = team && `team/${team.id}`;
  const projects = team ? projectsFor(team.id) : data.projects.filter(project => !project.archived_at);
  const issues = data.issues.filter(issue => !issue.archived_at && (!team || issue.team_id === team.id));
  const views = team ? data.views.filter(view => view.config.scope === teamRoute) : data.views;
  const current = team && teamCycle(team.id, 'current');
  const upcoming = team && teamCycle(team.id, 'upcoming');
  const card = (label, route, icon, detail) => `<a class="directory-card home-card" href="#${escape(route)}"><span class="home-card-icon" aria-hidden="true">${icon}</span>
    <div><h3>${escape(label)}</h3><span>${escape(detail)}</span></div><span class="home-card-arrow" aria-hidden="true">›</span></a>`;
  return `${heading(team?.name || data.workspace.name, team ? `${team.code} · ${team.visibility === 'private' ? 'Private team' : 'Workspace team'}` : '')}
    ${summary(issues)}
    ${homeResourcesSection(team)}
    <section class="directory-section home-section" aria-labelledby="home-work-title"><h2 id="home-work-title">${team ? 'Team work' : 'Workspace work'}</h2><div class="directory">
    ${card('Issues', teamRoute || 'issues', '▤', `${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`)}
    ${card('Projects', team ? `${teamRoute}/projects` : 'projects', '◇', `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`)}
    ${card('Documents', team ? `${teamRoute}/documents` : 'documents', '▤', 'Browse documents')}
    ${card('Views', team ? `${teamRoute}/views` : 'views', '▱', `${views.length} saved`)}
    ${team?.can_triage ? card('Triage', `triage/${team.id}`, '◇', `${teamQueue(team.id).filter(issue => !isSnoozed(issue.triage_snoozed_until)).length} awaiting review`) : ''}
    ${!team && data.role !== 'guest' ? card('Initiatives', 'initiatives', '◈', `${data.initiatives.filter(item => !item.archived_at).length} initiatives`) : ''}
    </div></section>
    ${team ? `<section class="directory-section home-section" aria-labelledby="home-cycles-title"><h2 id="home-cycles-title">Cycles</h2><div class="directory">
      ${card('Current', `${teamRoute}/cycles/current`, '◷', current?.name || 'No current cycle')}
      ${card('Upcoming', `${teamRoute}/cycles/upcoming`, '◷', upcoming?.name || 'No upcoming cycle')}
    </div></section>${homeRoster(team)}`
    : data.teams.length ? `<section class="directory-section home-section" aria-labelledby="home-teams-title"><h2 id="home-teams-title">Your teams</h2><div class="directory">
      ${data.teams.map(group => card(group.name, `team/${group.id}/home`, group.visibility === 'private' ? '◈' : '⚙', group.code)).join('')}
    </div></section>` : ''}`;
}

function canManageHome(team) {
  return team ? data.role !== 'guest' && team.is_team_member : data.role === 'owner';
}

function homeResourcesSection(team) {
  const manageable = canManageHome(team);
  const resources = data.homeResources.filter(resource => resource.team_id === (team?.id ?? null));
  if (!team && data.role === 'guest') return '';
  const rows = resources.map(resource => {
    const issue = get('issues', resource.issue_id);
    const project = get('projects', resource.project_id);
    const external = Boolean(resource.url);
    const domain = external ? new URL(resource.url).hostname : '';
    const name = issue?.title ?? project?.name ?? (resource.name || domain);
    const detail = issue?.identifier ?? (project ? 'Project' : domain);
    const href = issue ? issueLink(issue, 'issues') : project ? `#projects/${project.id}` : resource.url;
    const icon = issue ? '▤' : project ? '◇' : '↗';
    const pinAction = resource.pinned ? 'Unpin' : 'Pin';
    return `<li class="home-resource" data-home-resource="${resource.id}"><a class="home-resource-link" href="${escape(href)}" ${external ? 'target="_blank" rel="noopener noreferrer"' : ''}>
      <span class="home-card-icon" aria-hidden="true">${icon}</span>
      <span class="home-resource-title"><strong title="${escape(name)}">${escape(name)}</strong><span>${escape(detail)}</span></span>
    </a>${manageable ? `<div class="home-resource-actions">
      <button type="button" class="icon-button home-resource-pin" data-action="toggle-home-pin" data-id="${resource.id}" aria-label="Pin ${escape(name)}" aria-pressed="${Boolean(resource.pinned)}" title="${pinAction}">${resource.pinned ? '★' : '☆'}</button>
      <button type="button" class="icon-button" popovertarget="home-resource-menu-${resource.id}" aria-label="Actions for ${escape(name)}" title="Resource actions">⋯</button>
      <div class="home-resource-menu" id="home-resource-menu-${resource.id}" popover>
        ${external ? `<button type="button" class="button compact" data-action="edit-home-resource" data-id="${resource.id}">Edit link</button>` : ''}
        <button type="button" class="button compact" data-action="remove-home-resource" data-id="${resource.id}">Remove resource</button>
      </div></div>` : ''}</li>`;
  });
  const pinned = rows.filter((_, index) => resources[index].pinned);
  const other = rows.filter((_, index) => !resources[index].pinned);
  return `<section class="directory-section home-section home-resources" aria-labelledby="home-resources-title">
    <header><h2 id="home-resources-title">Resources</h2>${manageable ? '<button type="button" class="button compact" data-action="add-home-resource">+ Add resource</button>' : ''}</header>
    ${pinned.length ? `<h3>Pinned</h3><ul class="home-resource-list" aria-label="Pinned resources">${pinned.join('')}</ul>` : ''}
    ${other.length ? `<ul class="home-resource-list" aria-label="Other resources">${other.join('')}</ul>` : ''}
    ${rows.length ? '' : '<p class="muted">No resources yet.</p>'}</section>`;
}

function homeRoster(team) {
  const roster = data.teamMembers.filter(member => member.team_id === team.id)
    .map(member => ({ ...member, person: get('people', member.person_id) }))
    .sort((a, b) => a.person.name.localeCompare(b.person.name));
  return `<section class="directory-section home-section" aria-labelledby="home-members-title">
      <h2 id="home-members-title">Members${roster.length ? ` <span class="muted">${roster.length}</span>` : ''}</h2>
      ${roster.length ? `<ul class="team-roster">${roster.map(({ role, person }) => `<li>${avatar(person)}<div><strong>${escape(person.name)}</strong><span>${roleNames[role]}</span></div></li>`).join('')}</ul>`
    : '<p class="muted">No members assigned to this team yet.</p>'}
    </section>`;
}

function cycleNavigation(team, cycle) {
  const route = `#team/${team.id}/cycles`;
  const cycles = cyclesFor(team.id, cycle?.id);
  const index = cycle ? cycles.findIndex(item => item.id === cycle.id) : -1;
  const previous = index >= 0 && cycles[index + 1];
  const next = index > 0 && cycles[index - 1];
  return `<nav class="cycle-navigation" aria-label="Cycle navigation">
    ${cycle ? `${previous ? `<a class="button compact" href="#cycles/${previous.id}" aria-label="Previous cycle">‹</a>` : ''}
      <a class="button compact" href="${route}">All cycles</a>
      ${next ? `<a class="button compact" href="#cycles/${next.id}" aria-label="Next cycle">›</a>` : ''}`
    : `<a class="button compact" href="${route}/current">Current</a><a class="button compact" href="${route}/upcoming">Upcoming</a>`}
    <a class="button compact" href="#archive/cycles?team=${escape(team.id)}">Cycle archive</a>
  </nav>`;
}

function cycleDirectory(team) {
  const teams = team ? [team] : data.teams;
  if (!teams.some(group => cyclesFor(group.id).length)) return empty('No cycles yet', 'Scheduled cycles will appear here.');
  return teams.map(group => `<section class="directory-section">${team ? '' : `<h2><a href="#team/${group.id}/cycles">${escape(group.name)}</a></h2>`}<div class="directory">${cyclesFor(group.id).map(cycle => {
    const issues = issuesInCycle(cycle.id);
    return `<a href="#cycles/${cycle.id}" class="directory-card cycle-card"><div class="card-heading"><span class="project-icon ${escape(group.color)}" aria-hidden="true">◷</span><span class="subtle-tag">${cycleState(cycle)}</span></div>
      <h3>${escape(cycle.name)}</h3><p>${dateLabel(cycle.start_date)} – ${dateLabel(cycle.end_date, true)}</p>${progress(issues, rolloverFor(cycle.id), [group.id])}${cycleCapacity(cycle, issues)}</a>`;
  }).join('')}</div></section>`).join('');
}

function issuesInCycle(id) {
  const archived = get('cycles', id)?.archived_at;
  return data.issues.filter(issue => (archived || !issue.archived_at) && issue.cycle_id === id);
}

function cycleCapacity(cycle, issues) {
  if (cycleState(cycle) !== 'Upcoming') return '';
  const estimated = Boolean(get('teams', cycle.team_id)?.estimate_enabled);
  const previous = data.cycles.filter(item => item.team_id === cycle.team_id && cycleState(item) === 'Past').slice(0, 3);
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

const viewTypes = { issues: 'Issues', projects: 'Projects', initiatives: 'Initiatives' };
const viewTypeOf = scope => projectViewScope(scope) ? 'projects' : scope === 'initiatives' ? 'initiatives' : 'issues';
const viewCatalogKey = () => `relay-view-catalog:${data.workspace.id}:${data.viewer}`;

function viewCatalogSettings() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(viewCatalogKey())); } catch { saved = null; }
  return { sort: saved?.sort === 'owner' ? 'owner' : 'name', descending: saved?.descending === true,
    grouped: saved?.grouped !== false, owner: saved?.owner !== false };
}

function viewCatalogTypes(team) {
  return Object.entries(viewTypes).filter(([type]) => type !== 'initiatives' || !team && data.role !== 'guest')
    .map(([id, name]) => ({ id, name }));
}

function viewScopeGroup(scope) {
  const [kind, id] = scope.split('/');
  if (kind === 'team') return { id: `team/${id}`, name: get('teams', id)?.name || 'Team', icon: 'settings' };
  if (id && ['projects', 'cycles'].includes(kind)) return { id: scope, name: get(kind, id)?.name || 'Planning', icon: kind === 'projects' ? 'project' : 'cycle' };
  return { id: 'workspace', name: 'Workspace', icon: 'home' };
}

function viewVisibilityLabel(view) {
  if (view.visibility === 'team') return `Shared with ${get('teams', view.share_team_id)?.name || 'a team'}`;
  return view.visibility === 'workspace' ? 'Shared with workspace' : 'Private';
}

function viewDirectory(team) {
  const catalog = viewCatalogSettings();
  const types = [{ id: '', name: 'All views' }, ...viewCatalogTypes(team)];
  const type = currentRoute().viewType;
  const selected = types.some(({ id }) => id === type) ? type : '';
  const route = team ? `team/${team.id}/views` : 'views';
  const groups = new Map();
  const owner = get('people', data.viewer);
  const views = data.views.filter(view => (!team || viewScopeGroup(view.config.scope).id === `team/${team.id}`) && (!selected || selected === viewTypeOf(view.config.scope)))
    .map(view => ({ ...view, owner: get('people', view.owner_id || data.viewer) || owner, group: viewScopeGroup(view.config.scope) }));
  const initialGroup = viewScopeGroup(team ? `team/${team.id}` : 'issues');
  if (catalog.grouped) groups.set(initialGroup.id, { ...initialGroup, views: [] });
  const compareName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  views.sort((a, b) => {
    const comparison = catalog.sort === 'owner' ? compareName(a.owner || { name: '' }, b.owner || { name: '' }) : compareName(a, b);
    return (catalog.descending ? -comparison : comparison) || compareName(a, b);
  });
  for (const view of views) {
    const group = catalog.grouped ? view.group : { id: '', name: '' };
    if (!groups.has(group.id)) groups.set(group.id, { ...group, views: [] });
    groups.get(group.id).views.push(view);
  }
  const columns = catalog.owner ? 3 : 2;
  const sort = (key, label) => `<th scope="col" ${catalog.sort === key ? `aria-sort="${catalog.descending ? 'descending' : 'ascending'}"` : ''}><button class="text-button" type="button" data-action="sort-view-catalog" data-sort="${key}">${label}${catalog.sort === key ? ` <span aria-hidden="true">${catalog.descending ? '↓' : '↑'}</span>` : ''}</button></th>`;
  const add = group => `<button type="button" class="icon-button" data-action="create-view" data-scope="${escape(group.id)}" aria-label="New view in ${escape(group.name)}" title="New view in ${escape(group.name)}">+</button>`;
  const row = view => {
    const id = escape(view.id);
    const name = escape(view.name);
    return `<tr class="saved-view-row">
      <td><a class="saved-view-link" href="#views/${id}">${icon('views')}<span><strong>${name}</strong><small>${viewTypes[viewTypeOf(view.config.scope)]}${catalog.grouped ? '' : ` · ${escape(view.group.name)}`}${view.visibility === 'private' ? '' : ` · ${escape(viewVisibilityLabel(view))}`}</small></span></a></td>
      ${catalog.owner ? `<td><span class="saved-view-owner"><span aria-hidden="true">${avatar(view.owner)}</span><span>${escape(view.owner?.name || 'Unknown')}</span></span></td>` : ''}
      <td><div class="saved-view-actions">${favoriteControl('view', view.id, view.name)}<button type="button" class="icon-button" popovertarget="saved-view-actions-${id}" aria-label="Actions for ${name}" title="Actions for ${name}">⋯</button>
      <div class="toolbar-popover saved-view-menu" id="saved-view-actions-${id}" popover><button type="button" class="button compact" data-action="share-view" data-id="${id}">${view.can_manage && data.role !== 'guest' ? 'Share view' : 'View access'}</button>
      <button type="button" class="button compact" data-action="duplicate-catalog-view" data-id="${id}">Duplicate view</button>
      ${view.can_manage ? `<button type="button" class="button compact" data-action="delete-view" data-id="${id}">Remove view</button>` : ''}</div></div></td>
    </tr>`;
  };
  const body = [...groups.values()].sort((a, b) => Number(b.id === initialGroup.id) - Number(a.id === initialGroup.id) || compareName(a, b))
    .map(group => `<tbody>${catalog.grouped ? `<tr class="saved-view-scope"><th colspan="${columns}" scope="rowgroup"><div>${icon(group.icon)}<span>${escape(group.name)}</span>${add(group)}</div></th></tr>` : ''}${group.views.map(row).join('')}${!group.views.length ? `<tr><td class="saved-view-empty" colspan="${columns}">No saved views in this scope.</td></tr>` : ''}</tbody>`).join('');
  return `<div class="tracker-bar view-catalog-toolbar"><nav class="tabs" aria-label="Saved view types">${types.map(({ id, name }) => `<a class="tab ${id === selected ? 'current' : ''}" href="#${route}${id ? `?type=${id}` : ''}" ${id === selected ? 'aria-current="page"' : ''}>${name}</a>`).join('')}</nav>
    <button type="button" class="view-control" popovertarget="view-catalog-display" aria-label="Saved views display" title="Saved views display"><span class="display-glyph" aria-hidden="true"></span></button>
    <section class="toolbar-popover" id="view-catalog-display" popover aria-label="Saved views display"><div class="filter-fields">
    <label><span>Group by scope</span><input type="checkbox" id="view-catalog-grouped" ${catalog.grouped ? 'checked' : ''}></label>
    <label><span>Show owner</span><input type="checkbox" id="view-catalog-owner" ${catalog.owner ? 'checked' : ''}></label></div></section></div>
    ${body ? `<div class="view-catalog-scroll"><table class="saved-view-table" aria-label="Saved views"><thead><tr>${sort('name', 'Name')}${catalog.owner ? sort('owner', 'Owner') : ''}<th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>${body}</table></div>` : empty('No saved views', 'Create a view to keep it here.')}`;
}

function latestPersonalActivity() {
  if (!personalActivity.has(data)) {
    const issues = new Map();
    for (const entry of data.activity) {
      if (entry.actor_id !== data.viewer || entry.deleted_at) continue;
      const previous = issues.get(entry.issue_id);
      if (!previous || activityOrder(entry, previous) < 0) issues.set(entry.issue_id, entry);
    }
    personalActivity.set(data, issues);
  }
  return personalActivity.get(data);
}

function activityOrder(a, b) {
  return b.created_at.localeCompare(a.created_at) || b.id - a.id;
}

const issueGrouping = () => filters.group || (tab === 'activity' ? 'none' : 'status');

function baseIssues() {
  const { page, id, item } = context();
  const activity = page === 'mine' && tab === 'activity' ? latestPersonalActivity() : null;
  const archiveTeam = page === 'archive' && get('teams', currentRoute().team);
  return data.issues.filter(issue => {
    if (page === 'archive') return issue.archived_at && (!archiveTeam || archiveTeam.id === issue.team_id);
    if (page === 'cycles' && item?.archived_at) return issue.cycle_id === id;
    if (issue.archived_at) return false;
    if (page === 'mine') {
      if (activity) return activity.has(issue.id);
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
  const sort = filters.sort || (tab === 'activity' ? 'activity' : 'priority');
  const activity = tab === 'activity' && sort === 'activity' ? latestPersonalActivity() : null;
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
    if (activity) return activityOrder(activity.get(a.id), activity.get(b.id));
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

function renderIssuePage(container, title, view, projectTracker = false) {
  const { page, id, item } = context();
  if (filters.status && trackerTeamIds().length === 1) {
    const status = lanes().find(statusMatchesFilter);
    filters.status = status ? `id:${status.id}` : '';
  }
  const issues = baseIssues();
  const subtitle = item?.description || (page === 'cycles' && item ? `${get('teams', item.team_id).name} · ${dateLabel(item.start_date)} – ${dateLabel(item.end_date, true)}` : '');
  const tabs = page === 'mine' ? personalTabs
    : page === 'archive' ? [] : [['active', 'Active'], ['backlog', 'Backlog'], ['all', 'All issues']];
  const cycleActions = !view && page === 'cycles' && item ? `<div class="cycle-heading-actions">${cycleNavigation(get('teams', item.team_id), item)}
    ${item.archived_at ? '<span class="subtle-tag">Archived</span>' : ''}
    ${data.role !== 'guest' && !item.archived_at ? '<button class="button compact" data-action="edit-cycle">Edit cycle</button>' : ''}
    ${data.role !== 'guest' && cycleState(item) === 'Past' ? `<button type="button" class="button compact" data-action="${item.archived_at ? 'restore-cycle' : 'archive-cycle'}"
      data-id="${escape(item.id)}">${item.archived_at ? 'Restore cycle' : 'Archive cycle'}</button>` : ''}</div>` : '';
  const rollover = !view && page === 'cycles' && item && rolloverFor(item.id);
  const cycleHistory = rollover ? `<section class="cycle-history" aria-label="Cycle results">${progress(issues, rollover)}<span>${rollover.carried} carried to <a href="#cycles/${rollover.next_cycle_id}">${escape(get('cycles', rollover.next_cycle_id)?.name || 'the next cycle')}</a>${rollover.effort_carried === null ? '' : ` · ${rollover.effort_carried} points`}</span></section>` : '';
  const workList = projectTracker || !['projects', 'cycles'].includes(page);
  container.classList.toggle('work-list-page', workList);
  const overview = page === 'archive' ? '' : summary(issues, workList);
  const pageHeader = workList ? '' : `${heading(title, subtitle, cycleActions)}<div id="planning-progress"></div>${cycleHistory || overview}`;
  container.innerHTML = `${pageHeader}
    <section class="tracker" aria-label="Issue tracker">
      <div class="tracker-bar">
        ${page === 'archive' ? archiveNavigation(false) : `<div class="tabs" aria-label="Issue scope">${tabs.map(([value, label]) => `<button data-tab="${value}" class="tab ${tab === value ? 'current' : ''}" aria-pressed="${tab === value}">${label}</button>`).join('')}</div>`}
        <div class="tracker-actions">
          ${view?.can_manage ? `<button class="button compact" data-action="delete-view">Remove view</button><button class="button compact" data-action="save-view">Update view</button>` : ''}
          ${view && !view.can_manage ? '<button class="button compact" data-action="duplicate-planning-view">Duplicate view</button>' : ''}
          <button type="button" class="view-control" data-action="find-in-view" aria-label="Find in view" aria-expanded="${viewSearchOpen}" aria-controls="issue-search-bar" title="Find in view"><span class="search-icon" aria-hidden="true"></span></button>
          <button type="button" class="view-control" popovertarget="property-filters" aria-label="Filters" title="Filters"><span class="filter-glyph" aria-hidden="true"></span><span id="filter-count" class="count-badge" hidden></span></button>
          <section class="toolbar-popover" id="property-filters" popover aria-label="Issue filters"><div class="popover-header"><strong>Filters</strong><button data-action="clear-filters" class="text-button" id="clear-filters">Clear all</button></div>
            <div class="filter-fields">${Object.entries(filterDefinitions()).map(([key, [name, items]]) => filterField(key, name, items, 'Any')).join('')}</div></section>
          <button type="button" class="view-control" popovertarget="display-options" aria-label="Display" title="Display"><span class="display-glyph" aria-hidden="true"></span></button>
          <section class="toolbar-popover" id="display-options" popover aria-label="Display options"><div class="popover-header"><strong>Display</strong></div><div class="filter-fields">
            <div class="segmented" aria-label="Layout"><button title="List layout" aria-pressed="${layout === 'list'}" data-layout="list"><span aria-hidden="true">▤</span> List</button><button title="Board layout" aria-pressed="${layout === 'board'}" data-layout="board"><span aria-hidden="true">▥</span> Board</button></div>
            ${filterField('group', 'Group by', [{ id: 'status', name: 'Status' }, { id: 'assignee', name: 'Assignee' }, { id: 'priority', name: 'Priority' }, { id: 'team', name: 'Team' }, { id: 'none', name: 'None' }], tab === 'activity' ? 'None (default)' : 'Status (default)')}
            ${filterField('sort', 'Sort by', [{ id: 'priority', name: 'Priority' }, { id: 'updated', name: 'Recently updated' }, { id: 'newest', name: 'Newest' }, { id: 'title', name: 'Title' }, { id: 'due', name: 'Due date' }], tab === 'activity' ? 'My latest activity' : 'Priority (default)')}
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
      <section id="row-issue-actions" class="issue-actions-menu" popover aria-label="Issue actions"></section>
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
  const group = issueGrouping();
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
  const statuses = lanes().filter(status => status.category !== 'triage' && chosen.every(issue => !issue.is_duplicate && !awaitingTriage(issue)
    && statusesFor(issue.team_id).some(candidate => statusLaneKey(candidate) === statusLaneKey(status))));
  const assignees = data.people.filter(person => chosen.every(issue => data.assignable[issue.team_id]?.includes(person.id)));
  const archive = context().page === 'archive';
  bulk.querySelector('.bulk-controls').innerHTML = `<strong role="status">${chosen.length} selected</strong>${archive ? '' : `
    ${statuses.length ? `<select data-bulk="status" aria-label="Change status of selected issues">${placeholder('Status', statuses.map(status => ({ id: status.name, name: status.name })))}</select>` : ''}
    <select data-bulk="priority" aria-label="Change priority of selected issues">${placeholder('Priority', priorityNames.map((name, id) => ({ id, name })))}</select>
    <select data-bulk="assignee_id" aria-label="Assign selected issues">${placeholder('Assignee', [{ id: 'none', name: 'Unassigned' }, ...assignees])}</select>
    ${moveDestinations(chosen).length ? '<button type="button" class="button compact" data-action="move-selected-issues">Move</button>' : ''}`}
    <button class="button compact" data-action="bulk-archive">${archive ? 'Restore' : 'Archive'}</button>
    <button class="text-button" data-action="clear-selection">Clear selection</button>`;
}

function renderResults() {
  const results = document.querySelector('#issue-results');
  if (!results) return displayQueue();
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
  if (!issues.length && !showEmpty && !quickIssue) {
    const unfilteredActivity = tab === 'activity' && !Object.entries(filters).some(([key, value]) => key !== 'sort' && key !== 'group' && value);
    results.innerHTML = unfilteredActivity ? empty('No issue activity yet', 'Issues you create, update, or comment on will appear here.')
      : empty('No issues found', context().page === 'archive' ? 'Archived issues will appear here.' : 'Adjust your filters or create a new issue.');
    renderSelection(issues);
    renderPreview();
    return;
  }
  const groups = groupedIssues(issues).filter(group => showEmpty || group.issues.length || quickIssue?.key === group.key);
  const groupType = issueGrouping();
  const canDrop = board && !['team', 'none'].includes(groupType);
  if (!groups.length) results.innerHTML = empty('No matching groups', 'Adjust your filters to show issues.');
  else results.innerHTML = `<div class="${board ? 'board' : 'issue-list'}" data-grouping="${groupType}">${groups.map(group => {
      const collapsed = !board && collapsedGroups.has(JSON.stringify([scope, groupType, group.key]));
      const groupHeader = board ? `<h2>${escape(group.name)}</h2><span class="lane-count">${group.issues.length}</span>`
        : `<h2><button type="button" class="lane-toggle" data-action="toggle-group" data-key="${escape(group.key)}" aria-expanded="${!collapsed}"><span aria-hidden="true" class="lane-chevron"></span>${group.icon || ''}<span>${escape(group.name)}</span><span class="lane-count">${group.issues.length}</span></button></h2>`;
      const teams = groupType === 'status' && group.category !== 'triage' ? quickIssueTeams(group.key) : [];
      const add = teams.length > 0;
      const inline = add && quickIssue?.key === group.key ? quickIssueForm(group, teams) : '';
      const anchor = inline && group.issues.some(issue => issue.id === quickIssue.after) ? quickIssue.after : null;
      return `<section class="lane ${board ? 'board-lane' : ''}" ${canDrop ? `data-lane="${escape(group.key)}"` : ''}>
        ${groupType === 'none' && !board ? '' : `<div class="lane-title">${board ? group.icon || '' : ''}${groupHeader}${add ? `<button type="button" class="lane-add" data-action="add-to-group" data-key="${escape(group.key)}" aria-label="Add issue to ${escape(group.name)}" title="Add issue">${icon('plus')}</button>` : ''}</div>`}
        <div class="lane-issues" ${collapsed ? 'hidden' : ''}>${group.issues.map(issue => {
          const blocked = issueDependencies.blocked.has(issue.id);
          const row = board ? boardCard(issue, canDrop, blocked) : issueRow(issue, blocked);
          return row + (issue.id === anchor ? inline : '');
        }).join('')}${!group.issues.length && !inline ? '<p class="empty-lane">No issues</p>' : ''}
        ${inline && !anchor ? inline : ''}
        ${add && !inline ? `<button type="button" class="lane-quick-add" data-action="quick-add-issue" data-key="${escape(group.key)}" aria-label="Quick add issue to ${escape(group.name)}">${icon('plus')}<span>Add issue</span></button>` : ''}</div></section>`;
    }).join('')}</div>`;
  renderSelection(issues);
  renderPreview();
}

function quickIssueTeams(key) {
  const { page, item } = context();
  if (page === 'archive' || ['projects', 'cycles'].includes(page) && item?.archived_at) return [];
  return trackerTeamIds().map(id => get('teams', id)).filter(team => team
    && statusesFor(team.id).some(status => statusLaneKey(status) === key));
}

function quickIssueForm(group, teams) {
  const preferred = teams.some(team => team.id === quickIssue.teamId) ? quickIssue.teamId : teams[0].id;
  return `<form id="quick-issue-form" class="quick-issue-form" aria-label="Quick add issue to ${escape(group.name)}">
    <input type="text" name="title" aria-label="Issue title" placeholder="Issue title" maxlength="200" required value="${escape(quickIssue.title)}">
    <div class="quick-issue-controls">
      ${teams.length === 1 ? `<input type="hidden" name="team_id" value="${escape(preferred)}">`
        : `<select name="team_id" aria-label="Team">${options(teams, preferred)}</select>`}
      <button type="button" class="icon-button" data-action="expand-quick-issue" aria-label="Open in issue composer" title="Open in issue composer">${icon('external')}</button>
      <button type="button" class="icon-button" data-action="cancel-quick-issue" aria-label="Cancel quick add" title="Cancel quick add">${icon('close')}</button>
      <button type="submit" class="button compact primary">Add</button>
    </div>
    <p class="form-error" role="alert"></p>
  </form>`;
}

function startQuickIssue(key) {
  if (writePending || !quickIssueTeams(key).length) return;
  quickIssue = { key, title: '', teamId: issueCreationContext(null, key).team_id };
  renderResults();
  main.querySelector('#quick-issue-form input[name="title"]')?.focus();
}

function cancelQuickIssue() {
  if (!quickIssue || writePending) return;
  const { key } = quickIssue;
  quickIssue = undefined;
  renderResults();
  [...main.querySelectorAll('[data-action="quick-add-issue"]')].find(button => button.dataset.key === key)?.focus();
}

async function submitQuickIssue(form) {
  const current = quickIssue;
  if (!current) return;
  const values = new FormData(form);
  const draft = issueCreationContext(null, current.key, values.get('team_id'));
  const fields = Object.fromEntries(Object.entries(draft).filter(([, value]) => value != null));
  const issue = await api('/api/issues', 'POST', {
    ...fields, title: values.get('title'), template_id: defaultIssueTemplateId(fields.team_id),
  });
  await reloadAfterIssueCreation(issue);
  if (quickIssue === current) {
    current.title = '';
    current.after = issue.id;
    renderResults();
    main.querySelector('#quick-issue-form input[name="title"]')?.focus();
  } else render();
  toast(`${issue.identifier} ${awaitingTriage(issue) ? 'submitted to triage' : 'created'}`);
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
      <div class="preview-meta"><span>${issueStatusIcon(issue, status)} ${issue.is_duplicate ? 'Duplicate' : escape(status.name)}</span><span>${avatar(assignee)} ${escape(assignee?.name || 'Unassigned')}</span></div>
      ${project || issue.due_date ? `<div class="preview-meta">${project ? `<span>${escape(project.name)}</span>` : ''}${issue.due_date ? `<span>Due ${dateLabel(issue.due_date, true)}</span>` : ''}</div>` : ''}
      <div class="preview-meta">${issueLabels(issue)}${estimateBadge(issue)}</div>
      <div class="preview-description markdown-content ${issue.description ? '' : 'muted'}">${renderMarkdown(issue.description || 'No description')}</div></div>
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
  const symbol = statusMarks[status.category];
  return `<span aria-hidden="true" class="status-mark ${status.category}" data-color="${escape(status.color)}" title="${escape(description)}">${symbol ? icon(symbol) : ''}</span>`;
}

function issueStatusIcon(issue, status = get('statuses', issue.status_id)) {
  return issue.is_duplicate
    ? `<span class="status-mark duplicate" role="img" aria-label="Duplicate" title="Duplicate">${icon('views')}</span>`
    : statusIcon(status);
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
    <a class="issue-link" data-issue-link="${issue.id}" href="${issueLink(issue)}"><span class="issue-id">${escape(issue.identifier)}</span><span class="issue-name">${issueStatusIcon(issue)}${blockedMark(blocked)}<span title="${escape(issue.title)}">${escape(issue.title)}</span></span><span class="row-labels">${issueLabels(issue)}${estimateBadge(issue)}</span></a>
    <div class="row-properties"><span class="row-project">${project ? `<span class="project-pill">${escape(project.name)}</span>` : ''}</span><span class="row-owner">${rowAssignee(issue)}</span>
    <span class="row-due ${overdue(issue, today()) ? 'overdue' : ''}">${label}</span>${tab === 'activity' ? activityDate(issue) : ''}${rowActionControl(issue)}</div></div>`;
}

function rowActionControl(issue) {
  return `<button type="button" class="icon-button issue-row-actions" data-action="open-row-issue-actions" data-id="${escape(issue.id)}"
    aria-label="Actions for ${escape(issue.identifier)}" aria-controls="row-issue-actions" aria-expanded="false" title="Issue actions">${icon('overflow')}</button>`;
}

function rowActionTrigger(id) {
  return main.querySelector(`.issue-row-actions[data-id="${id}"]:not([hidden] *)`);
}

function openRowIssueActions(control, point) {
  const menu = document.querySelector('#row-issue-actions');
  const issue = get('issues', control.dataset.id);
  if (!menu || !issue || writePending) return;
  if (menu.matches(':popover-open')) {
    const toggle = menu.dataset.issue === issue.id && !point;
    menu.hidePopover();
    if (toggle) return;
  }
  const id = escape(issue.id);
  const canMove = data.role !== 'guest' && data.teams.some(team => team.id !== issue.team_id);
  menu.dataset.issue = issue.id;
  menu.setAttribute('aria-label', `Actions for ${issue.identifier}`);
  menu.innerHTML = `<a class="button compact" href="${issueLink(issue)}" autofocus>${icon('external')}Open issue</a>
    <button type="button" class="button compact" data-action="row-preview-issue" data-id="${id}">${icon('views')}Preview issue</button>
    <button type="button" class="button compact" data-action="copy-issue" data-id="${id}">${icon('link')}Copy link</button>
    ${issue.archived_at ? '' : `<div class="row-action-fields">
      ${awaitingTriage(issue) || issue.is_duplicate ? '' : field('status_id', 'Status', statusesFor(issue.team_id).filter(status => status.category !== 'triage'), issue.status_id, null)}
      ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), issue.priority, null)}
      ${field('assignee_id', 'Assignee', assigneesFor(issue.team_id, issue.assignee_id), issue.assignee_id, 'Unassigned')}
    </div>${duplicateMenuActions(issue)}${canMove ? `<button type="button" class="button compact" data-action="move-issue" data-id="${id}">${icon('external')}Move to team</button>` : ''}`}
    <button type="button" class="button compact" data-action="archive-issue" data-id="${id}">${icon(issue.archived_at ? 'cycle' : 'archive')}${issue.archived_at ? 'Restore issue' : 'Archive issue'}</button>
    ${deleteIssueControl(issue)}`;
  menu.showPopover({ source: control });
  control.setAttribute('aria-expanded', 'true');
  const anchor = control.getBoundingClientRect();
  const { width, height } = menu.getBoundingClientRect();
  const x = point ? point.clientX : anchor.right - width;
  const y = point ? point.clientY : anchor.bottom + 4;
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`;
  menu.querySelector('[autofocus]').focus({ preventScroll: true });
}

main.addEventListener('beforetoggle', event => {
  if (event.target.id !== 'row-issue-actions' || event.newState !== 'closed') return;
  main.querySelector('.issue-row-actions[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
  setTimeout(refreshLive, 0);
}, true);

main.addEventListener('contextmenu', event => {
  const control = event.target.closest('.issue-row, .board-item')?.querySelector('.issue-row-actions');
  if (!control || event.target.closest('input, select') || window.getSelection()?.toString()) return;
  event.preventDefault();
  openRowIssueActions(control, event);
});

main.addEventListener('scroll', event => {
  const menu = main.querySelector('#row-issue-actions:popover-open');
  if (menu && !menu.contains(event.target)) menu.hidePopover();
}, true);

function activityDate(issue) {
  const entry = latestPersonalActivity().get(issue.id);
  if (!entry) return '';
  const date = new Date(entry.created_at);
  const detail = `You ${entry.kind === 'comment' ? 'commented' : entry.body} · ${timestamp(date)}`;
  return `<time class="issue-activity-date" datetime="${date.toISOString()}" aria-label="${escape(detail)}" title="${escape(detail)}">${icon('clock')}${escape(date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</time>`;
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
    <div class="board-meta"><span class="issue-id">${escape(issue.identifier)} ${issue.is_duplicate ? issueStatusIcon(issue) : ''}${blockedMark(blocked)}</span>${priorityIcon(issue.priority)}</div>
    <strong>${escape(issue.title)}</strong><div class="board-meta"><div>${issueLabels(issue)}${estimateBadge(issue)}${project ? `<span class="project-pill">${escape(project.name)}</span>` : ''}${due ? `<span class="board-due ${overdue(issue, today()) ? 'overdue' : ''}">${due}</span>` : ''}${tab === 'activity' ? activityDate(issue) : ''}</div><span class="row-owner">${avatar(get('people', issue.assignee_id))}</span></div></a>${rowActionControl(issue)}</div>`;
}

function adjacentIssues(id) {
  const links = visibleIssueLinks();
  const index = links.findIndex(link => link.dataset.issueLink === id);
  return index < 0 ? [] : [links[index - 1], links[index + 1]];
}

function stepIssueDetail(direction) {
  const issue = openedIssue();
  const destination = issue && adjacentIssues(issue.id)[direction > 0 ? 1 : 0];
  if (!destination) return;
  focusIssueDetail = destination.hash;
  location.hash = destination.hash;
}

function renderDetail(identifier) {
  const previousId = issueDialog.dataset.issue;
  const previousComment = issueDialog.querySelector('#comment-input')?.value;
  if (previousId && previousComment && get('issues', previousId)) commentDrafts.set(previousId, previousComment);
  else if (previousId) commentDrafts.delete(previousId);
  if (!identifier) {
    if (issueDialog.open) issueDialog.close();
    issueDialog.replaceChildren();
    detailExpanded = false;
    focusIssueDetail = undefined;
    detailAnchor = undefined;
    delete issueDialog.dataset.issue;
    return;
  }
  if (previewId) { previewId = undefined; renderPreview(); }
  const issue = findVisibleIssue(identifier);
  const focused = document.activeElement;
  const focusedId = focused?.id;
  const reactionComment = focused?.matches('.reaction-chip') && focused.closest('li[id^="comment-"]');
  const restoreTitleFocus = focusedId === 'issue-title';
  const openedDifferentIssue = issueDialog.dataset.issue !== (issue?.id || identifier);
  issueDialog.dataset.issue = issue?.id || identifier;
  if (issue && issue.identifier !== identifier) replaceRouteParameter('issue', issue.identifier);
  issueDialog.classList.toggle('issue-expanded', detailExpanded);
  const close = `<button class="icon-button" data-action="close-issue" aria-label="Close issue">${icon('close')}</button>`;
  if (!issue) {
    const deleted = findDeletedIssue(identifier);
    issueDialog.innerHTML = `<header class="detail-header"><span>${escape(deleted?.identifier || 'Issue')}</span>${close}</header>
      <div class="detail-body"><h2 id="issue-title" tabindex="-1">${deleted ? escape(deleted.title) : 'Issue not found'}</h2>
      ${deleted ? `<p>Deleted. Recover by ${escape(dateLabel(deleted.recover_until, true))}.</p>
      <button class="button primary" type="button" data-action="recover-issue" data-id="${escape(deleted.id)}">Recover issue</button>` : ''}</div>`;
  } else {
    rememberIssue(issue);
    const team = get('teams', issue.team_id);
    const status = get('statuses', issue.status_id);
    const project = get('projects', issue.project_id);
    const milestone = get('milestones', issue.milestone_id);
    const cycle = get('cycles', issue.cycle_id);
    const template = get('issueTemplates', issue.template_id);
    const parent = get('issues', issue.parent_id);
    const copies = data.issues.filter(item => item.duplicate_of_id === issue.id);
    const children = data.issues.filter(item => item.parent_id === issue.id && !item.archived_at);
    const assignee = get('people', issue.assignee_id);
    const activities = data.activity.filter(entry => entry.issue_id === issue.id);
    const archiveAction = issue.archived_at ? 'Restore issue' : 'Archive issue';
    const subscribed = data.subscriptions.includes(issue.id);
    const canMove = !issue.archived_at && data.role !== 'guest' && data.teams.some(item => item.id !== issue.team_id);
    const [previous, next] = adjacentIssues(issue.id);
    issueDialog.innerHTML = `<header class="detail-header"><div class="issue-path"><span>${escape(team.name)}</span><span aria-hidden="true">/</span><button type="button" class="detail-issue-id" data-action="copy-issue-id" aria-label="Copy issue ID ${escape(issue.identifier)}" title="Copy issue ID">${escape(issue.identifier)}</button>${favoriteControl('issue', issue.id)}</div><div class="detail-header-actions">
      ${previous || next ? `<div class="detail-navigation" role="group" aria-label="Navigate issues">
        <button type="button" class="icon-button" data-action="step-issue-detail" data-step="-1" aria-label="Previous issue" aria-keyshortcuts="K" title="Previous issue (K)" ${previous ? '' : 'disabled'}>${icon('back', 'step-up')}</button>
        <button type="button" class="icon-button" data-action="step-issue-detail" data-step="1" aria-label="Next issue" aria-keyshortcuts="J" title="Next issue (J)" ${next ? '' : 'disabled'}>${icon('back', 'step-down')}</button>
      </div>` : ''}
      <button class="button compact expand-issue" data-action="expand-issue" aria-pressed="${detailExpanded}">${detailExpanded ? 'Exit focus' : 'Focus view'}</button>
      <button class="icon-button issue-menu-button" popovertarget="issue-actions" aria-label="Issue actions" title="Issue actions">${icon('overflow')}</button>
      <div id="issue-actions" class="issue-actions-menu" popover aria-label="Issue actions">
        <button class="button compact" data-action="copy-issue">Copy link</button>
        ${issue.archived_at ? '' : '<button class="button compact" data-action="add-relation">Add relationship</button>'}
        ${duplicateMenuActions(issue)}
        ${data.role !== 'guest' && !issue.archived_at ? '<button class="button compact" data-action="configure-recurrence">Repeat issue</button>' : ''}
        ${canMove ? '<button class="button compact" data-action="move-issue">Move to team</button>' : ''}${deleteIssueControl(issue)}</div>${close}</div></header>
      <div class="detail-body">
        <div class="detail-title"><div class="title-content" id="title-content"><h2 id="issue-title" tabindex="-1">${issue.archived_at ? escape(issue.title) : `<button class="editable-text editable-title" data-action="edit-title" title="Edit title">${escape(issue.title)}</button>`}</h2></div>${issue.archived_at ? '<span class="subtle-tag">Archived</span>' : '<button class="button compact" data-action="edit-issue">Edit issue</button>'}</div>
        ${parent ? `<div class="issue-parent"><a class="relation" href="${issueLink(parent)}">Parent · ${escape(parent.identifier)} ${escape(parent.title)}</a>
          ${issue.archived_at ? '' : `<button type="button" class="icon-button" data-action="unlink-parent" data-id="${issue.id}" aria-label="Remove parent" title="Remove parent">${icon('close')}</button>`}</div>` : ''}
        ${issue.is_duplicate ? duplicateBanner(issue) : ''}
        ${awaitingTriage(issue) && !issue.archived_at ? triageActions(issue, team) : ''}
        ${issueIntakeSource(issue)}
        <div class="detail-grid">
          <section class="detail-properties" aria-label="Issue properties"><h3>Properties</h3><dl class="properties">
            ${detailProperty(issue, 'status_id', 'Status', statusesFor(team.id).filter(item => item.category !== 'triage'), null, `${issueStatusIcon(issue)} ${issue.is_duplicate ? 'Duplicate' : escape(status.name)}`)}
            ${detailProperty(issue, 'priority', 'Priority', priorityNames.map((name, id) => ({ name, id })), null, `${priorityIcon(issue.priority)} ${priorityNames[issue.priority]}`)}
            ${team.estimate_enabled ? detailProperty(issue, 'estimate', 'Estimate', issueEstimateOptions(team, issue.estimate), 'No estimate', issue.estimate === null ? 'No estimate' : pointLabel(issue.estimate)) : ''}
            ${detailProperty(issue, 'assignee_id', 'Assignee', assigneesFor(team.id, issue.assignee_id), 'Unassigned', `${avatar(assignee)} ${escape(assignee?.name || 'Unassigned')}`)}
            ${detailProperty(issue, 'project_id', 'Project', projectsFor(team.id, issue.project_id), 'No project', project ? `<a href="#projects/${project.id}">${escape(project.name)}</a>` : 'No project')}
            ${project ? detailProperty(issue, 'milestone_id', 'Milestone', milestonesFor(project.id), 'No milestone', escape(milestone?.name || 'No milestone')) : ''}
            ${detailProperty(issue, 'cycle_id', 'Cycle', cyclesFor(team.id, issue.cycle_id), 'No cycle', cycle ? `<a href="#cycles/${cycle.id}">${escape(cycle.name)}</a>` : 'No cycle')}
            <div><dt>Due date</dt><dd>${issue.archived_at ? dateLabel(issue.due_date, true) || 'No due date' : `<input type="date" aria-label="Due date" data-property="due_date" value="${issue.due_date || ''}">`}</dd></div>
            ${template ? `<div><dt>Template</dt><dd>${escape(template.name)}</dd></div>` : ''}
            ${recurrenceProperty(issue)}
            ${labelsFor(issue).length ? `<div><dt>Labels</dt><dd>${issueLabels(issue)}</dd></div>` : ''}
          </dl>${issueRelations(issue)}<p class="form-error" id="property-error" role="alert"></p><button class="button compact archive-action" data-action="archive-issue">${archiveAction}</button></section>
          <div class="detail-main">
            <div class="detail-section-heading"><h3>Description</h3>${issue.description && !issue.archived_at ? '<button type="button" class="text-button" data-action="edit-description">Edit description</button>' : ''}</div>
            <div id="description-content" tabindex="-1" class="issue-description ${issue.description ? '' : 'muted'}">${issue.description || issue.archived_at ? `<div class="markdown-content">${renderMarkdown(issue.description || 'No description')}</div>` : '<button type="button" class="editable-text" data-action="edit-description">Add a description</button>'}</div>
            ${issueFileList(issue)}
            ${subIssuesSection(issue, children)}
            ${copies.length ? `<section class="detail-section issue-duplicates"><div class="detail-section-heading"><h3>Duplicates <span class="lane-count">${copies.length}</span></h3></div>
              ${copies.map(copy => `<a class="sub-issue" href="${issueLink(copy)}">${issueStatusIcon(copy)}<span class="issue-id">${escape(copy.identifier)}</span>${escape(copy.title)}</a>`).join('')}</section>` : ''}
            <section class="detail-section"><div class="detail-section-heading"><h3>Activity</h3><button class="button compact" data-action="issue-subscription" aria-pressed="${subscribed}">${subscribed ? 'Unsubscribe' : 'Subscribe'}</button></div>
              <ol class="activity">${issueActivityRows(activities, { issue })}</ol>
              ${issue.archived_at ? '' : `<form id="comment-form">${markdownEditor({ name: 'body', id: 'comment-input', label: 'Comment', placeholder: 'Write a comment…', max: 5000, required: true, hiddenLabel: true, mentionTeam: issue.team_id, attachments: true })}
                <div class="detail-section-heading"><p class="form-error" role="alert"></p><button type="submit" class="button">Post comment</button></div></form>`}
            </section>
          </div>
        </div>
      </div>`;
  }
  const comment = issueDialog.querySelector('#comment-input');
  if (comment && commentDrafts.has(issue?.id)) comment.value = commentDrafts.get(issue.id);
  if (!issueDialog.open) issueDialog.showModal();
  if (openedDifferentIssue) issueDialog.scrollTop = 0;
  if (focusIssueDetail === location.hash || restoreTitleFocus) {
    focusIssueDetail = undefined;
    issueDialog.querySelector('#issue-title')?.focus({ preventScroll: true });
  }
  const focus = currentRoute().focus;
  if (focus && detailAnchor !== location.hash && /^(comment-\d+|description-content)$/.test(focus)) {
    const target = issueDialog.querySelector(`#${focus}`);
    if (target) focusDiscussionTarget(target);
  } else if (!openedDifferentIssue && /^(comment-\d+|description-content)$/.test(focusedId || '')) {
    issueDialog.querySelector(`#${focusedId}`)?.focus({ preventScroll: true });
  } else if (!openedDifferentIssue && reactionComment) {
    focusCommentReaction(reactionComment.id, focused.dataset.emoji);
  }
  detailAnchor = focus ? location.hash : undefined;
}

function duplicateBanner(issue) {
  const original = get('issues', issue.duplicate_of_id);
  return `<div class="issue-duplicate-summary">${issueStatusIcon(issue)}
    ${original ? `<a class="duplicate-relation" href="${issueLink(original)}">Duplicate of ${escape(original.identifier)} · ${escape(original.title)}</a>`
      : '<span>Marked as duplicate</span>'}
    ${issue.archived_at ? '' : '<button type="button" class="button compact" data-action="unlink-duplicate">Remove duplicate link</button>'}
  </div>`;
}

function issueFileList(issue) {
  const files = (data.issueAttachments || []).filter(file => file.issue_id === issue.id);
  if (!files.length) return '';
  const format = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 1 });
  return `<section class="detail-section issue-files"><div class="detail-section-heading"><h3>Attachments</h3></div>
    <ul>${files.map(file => `<li><a href="${attachmentPath(file.id)}?download=1" download>
      ${icon('link')}<span>${escape(file.name)}</span><small>${escape(format.format(file.size / 1000))}</small></a></li>`).join('')}</ul>
  </section>`;
}

function duplicateMenuActions(issue) {
  if (issue.archived_at || awaitingTriage(issue)) return '';
  const id = escape(issue.id);
  return `<button type="button" class="button compact" data-action="link-duplicate" data-id="${id}">${icon('views')}${issue.is_duplicate ? 'Change original issue' : 'Mark as duplicate'}</button>
    ${issue.is_duplicate ? `<button type="button" class="button compact" data-action="unlink-duplicate" data-id="${id}">${icon('close')}Remove duplicate link</button>` : ''}`;
}

function subIssuesSection(issue, children) {
  if (issue.archived_at && !children.length) return '';
  const completed = countComplete(children);
  return `<section class="detail-section issue-sub-issues"><div class="detail-section-heading">
    <h3>Sub-issues ${children.length ? `<span class="lane-count" aria-label="${completed} of ${children.length} completed" title="${completed} of ${children.length} completed">${completed}/${children.length}</span>` : ''}</h3>
    ${issue.archived_at ? '' : `<div class="sub-issue-actions">
      <button type="button" class="text-button" data-action="add-existing-child">Add existing</button>
      <button type="button" class="text-button" data-action="create-child">New sub-issue</button></div>`}
    </div>${children.map(child => `<div class="sub-issue-line">
      <a class="sub-issue" href="${issueLink(child)}">${issueStatusIcon(child)}<span class="issue-id">${escape(child.identifier)}</span><span class="relation-title">${escape(child.title)}</span></a>
      ${issue.archived_at ? '' : `<button type="button" class="icon-button" data-action="unlink-parent" data-id="${child.id}" aria-label="Remove ${escape(child.identifier)} from sub-issues" title="Remove from sub-issues">${icon('close')}</button>`}
    </div>`).join('')}</section>`;
}

function issueActivityRows(activities, { dateTime = dateLabel, issue } = {}) {
  if (!issue) return activities.map(entry => activityItem(entry, dateTime)).join('');
  const replies = Map.groupBy(activities.filter(entry => entry.reply_to_id), entry => entry.reply_to_id);
  const visibleIds = new Set(activities.map(entry => entry.id));
  const reactions = Map.groupBy((data.commentReactions || []).filter(entry => visibleIds.has(entry.activity_id)), entry => entry.activity_id);
  return activities.filter(entry => !entry.reply_to_id).map(entry => {
    const children = replies.get(entry.id) || [];
    const thread = children.length || !issue.archived_at && entry.kind === 'comment'
      ? `<details class="comment-thread" data-thread="${entry.id}" ${openThreads.has(`${issue.id}/${entry.id}`) ? 'open' : ''}>
        <summary>${children.length ? `${children.length} ${children.length === 1 ? 'reply' : 'replies'}` : 'Reply'}</summary>
        ${children.length ? `<ol class="activity comment-replies">${children.map(child => activityItem(child, dateTime, issue, reactions.get(child.id))).join('')}</ol>` : ''}
      </details>` : '';
    return activityItem(entry, dateTime, issue, reactions.get(entry.id), thread);
  }).join('');
}

function activityItem(entry, dateTime, issue, reactions = [], thread = '') {
  const author = get('people', entry.actor_id);
  const isComment = entry.kind === 'comment';
  const writable = issue && !issue.archived_at && !entry.deleted_at;
  const content = entry.deleted_at ? '<span class="muted deleted-comment">Comment deleted</span>'
    : `<strong>${escape(author?.name || 'Workspace member')}</strong>
      ${isComment ? '' : `<span> ${escape(entry.body)}</span>`}<time datetime="${escape(entry.created_at)}">${escape(dateTime(entry.created_at))}</time>
      ${entry.edited_at ? `<time datetime="${escape(entry.edited_at)}" title="${escape(timestamp(entry.edited_at))}">Edited</time>` : ''}
      ${isComment ? `<div class="activity-comment markdown-content">${renderMarkdown(entry.body)}</div>` : ''}`;
  return `<li${isComment && issue ? ` id="comment-${entry.id}" tabindex="-1"` : ''}>${avatar(entry.deleted_at ? null : author)}
    <div class="activity-content">${content}${isComment && (writable || reactions.length) ? commentReactions(entry.id, reactions, writable) : ''}${thread}</div>
    ${writable && isComment && entry.actor_id === data.viewer ? commentActions(entry) : ''}</li>`;
}

function commentReactions(id, reactions, writable, action = 'react-comment') {
  const emojis = Map.groupBy(reactions, entry => entry.emoji);
  const current = emoji => emojis.get(emoji)?.some(entry => entry.person_id === data.viewer) ?? false;
  const chips = [...emojis].map(([emoji, members]) => {
    const names = members.map(entry => entry.name || get('people', entry.person_id)?.name || 'Workspace member').join(', ');
    const label = `${emoji}, ${members.length} ${members.length === 1 ? 'reaction' : 'reactions'}`;
    const contents = `<span aria-hidden="true">${escape(emoji)}</span><span>${members.length}</span>`;
    return writable ? `<button type="button" class="reaction-chip" data-action="${action}" data-id="${id}" data-emoji="${escape(emoji)}"
      aria-pressed="${current(emoji)}" aria-label="${escape(label)}" title="${escape(names)}">${contents}</button>`
      : `<span class="reaction-chip" aria-label="${escape(label)}" title="${escape(names)}">${contents}</span>`;
  }).join('');
  return `<div class="comment-reactions" role="group" aria-label="Reactions">${chips}
    ${writable ? `<button type="button" class="reaction-chip add-reaction" popovertarget="comment-reactions-${id}" aria-label="Add reaction" title="Add reaction"><span aria-hidden="true">☺</span></button>
      <div class="issue-actions-menu reaction-picker" id="comment-reactions-${id}" popover aria-label="Choose a reaction">
        <div class="reaction-choices">${quickReactions.map(([emoji, label]) => `<button type="button" class="icon-button" data-action="${action}" data-id="${id}" data-emoji="${emoji}"
          aria-label="${label}" title="${label}" aria-pressed="${current(emoji)}">${emoji}</button>`).join('')}</div>
        <form class="reaction-form" data-id="${id}" data-resource="${action === 'react-document-comment' ? 'documents' : 'issues'}">
          <label><span class="visually-hidden">Custom emoji</span><input name="emoji" required maxlength="40" placeholder="Paste an emoji"></label>
          <button class="button compact" type="submit">Add</button>
          <p class="form-error" role="alert"></p>
        </form>
      </div>` : ''}</div>`;
}

function focusDiscussionTarget(target) {
  const thread = target.closest('.comment-thread');
  if (thread) {
    openThreads.add(`${issueDialog.dataset.issue}/${thread.dataset.thread}`);
    thread.open = true;
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest' });
}

function commentActions(entry) {
  return `<button type="button" class="icon-button comment-menu-button" popovertarget="comment-actions-${entry.id}" aria-label="Comment actions" title="Comment actions">${icon('overflow')}</button>
    <div class="issue-actions-menu comment-menu" id="comment-actions-${entry.id}" popover aria-label="Comment actions">
      <button type="button" class="button compact" data-action="edit-comment" data-id="${entry.id}">Edit comment</button>
      ${entry.revision > 1 ? `<button type="button" class="button compact" data-action="comment-history" data-id="${entry.id}">View history</button>` : ''}
      <button type="button" class="button compact" data-action="delete-comment" data-id="${entry.id}">Delete comment</button>
    </div>`;
}

function positionDiscussionMenu(event) {
  const menu = event.target;
  if (event.newState !== 'open' || !menu.matches('.comment-menu, .reaction-picker')) return;
  const anchor = event.currentTarget.querySelector(`[popovertarget="${menu.id}"]`).getBoundingClientRect();
  const size = menu.classList.contains('reaction-picker') ? { width: 260, height: 126 } : { width: 148, height: 112 };
  const fitsBelow = innerHeight - anchor.bottom >= size.height || anchor.top < size.height;
  menu.style.right = `${Math.max(8, Math.min(innerWidth - anchor.right, innerWidth - size.width - 8))}px`;
  menu.style.top = fitsBelow ? `${anchor.bottom + 4}px` : 'auto';
  menu.style.bottom = fitsBelow ? 'auto' : `${innerHeight - anchor.top + 4}px`;
}
issueDialog.addEventListener('beforetoggle', positionDiscussionMenu, true);
main.addEventListener('beforetoggle', positionDiscussionMenu, true);
main.addEventListener('toggle', event => {
  if (event.target.matches('.reaction-picker') && event.newState === 'closed') refreshLive();
}, true);

issueDialog.addEventListener('toggle', event => {
  const thread = event.target;
  if (thread.matches('.reaction-picker') && event.newState === 'closed') refreshLive();
  if (!thread.matches('.comment-thread')) return;
  const id = Number(thread.dataset.thread);
  const key = `${issueDialog.dataset.issue}/${id}`;
  if (!thread.open) {
    openThreads.delete(key);
    return;
  }
  openThreads.add(key);
  const issue = openedIssue();
  if (!issue || issue.archived_at || thread.querySelector('.reply-form')) return;
  thread.insertAdjacentHTML('beforeend', `<form class="reply-form" data-thread="${id}">
    ${markdownEditor({ name: 'body', id: `reply-${id}`, label: 'Reply', value: replyDrafts.get(key), placeholder: 'Write a reply…', max: 5000, required: true, hiddenLabel: true, mentionTeam: issue.team_id, attachments: true })}
    <div class="detail-section-heading"><p class="form-error" role="alert"></p><button type="submit" class="button compact">Post reply</button></div>
  </form>`);
  if (document.activeElement === thread.firstElementChild && !thread.querySelector('.comment-replies')) thread.querySelector('textarea').focus();
}, true);

issueDialog.addEventListener('input', event => {
  const field = event.target;
  if (!field.form?.matches('.reply-form') || field.name !== 'body') return;
  const id = `${issueDialog.dataset.issue}/${field.form.dataset.thread}`;
  if (field.value) replyDrafts.set(id, field.value);
  else replyDrafts.delete(id);
});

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
  const similar = team.can_triage && suggestedDuplicate(issue);
  return `<section class="triage-actions" aria-label="Triage review"><div><strong>${snoozed ? 'Snoozed in triage' : 'Awaiting triage'}</strong>
    ${snoozed ? `<span>Returns ${escape(timestamp(issue.triage_snoozed_until))}</span>` : ''}</div>
    ${team.can_triage ? `<div class="queue-actions">${!issue.assignee_id && data.role !== 'guest'
      ? `<button type="button" class="button compact" data-action="claim-triage" data-id="${issue.id}">${icon('person')}Claim</button>` : ''}
      ${triageButtons(issue)}</div>` : ''}
    ${similar ? `<div class="triage-suggestion"><div><strong>Possible duplicate</strong><span>${escape(similar.identifier)} · ${escape(similar.title)}</span></div>
      <button type="button" class="button compact" data-action="review-triage-suggestion" data-id="${issue.id}" data-candidate="${similar.id}">Review duplicate</button></div>` : ''}</section>`;
}

function suggestedDuplicate(issue) {
  const key = title => (title.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).join(' ');
  const title = key(issue.title);
  if (!title) return null;
  return data.issues.filter(candidate => candidate.team_id === issue.team_id && candidate.id !== issue.id && !candidate.archived_at
    && !candidate.is_duplicate && !awaitingTriage(candidate) && key(candidate.title) === title)
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.identifier.localeCompare(b.identifier))[0];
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
  return `<div><dt>${label}</dt><dd>${issue.archived_at || key === 'status_id' && (awaitingTriage(issue) || issue.is_duplicate) ? archived : `${shortcut}<select data-property="${key}" aria-label="${label}">${choices}</select>`}</dd></div>`;
}

function inlineIssueForm(issue, property) {
  if (!issue || issue.archived_at || document.querySelector('#inline-issue-form')) return;
  const name = property === 'title' ? 'Title' : 'Description';
  const editor = property === 'title'
    ? input('value', name, issue.title, 'text', 'required maxlength="200"')
    : markdownEditor({ name: 'value', label: name, value: issue.description, hiddenLabel: true, mentionTeam: issue.team_id, attachments: true });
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

function findDeletedIssue(identifier) {
  return data.deletedIssues.find(issue => issue.id === identifier || issue.identifier.toLowerCase() === identifier?.toLowerCase());
}

function closeIssue() {
  if (!currentRoute().issue) return;
  const id = openedIssue()?.id;
  replaceRouteParameter('issue');
  renderDetail(null);
  displayQueue();
  if (scope.startsWith('triage/') && currentRoute().review) {
    main.querySelector('#triage-issue-title')?.focus({ preventScroll: true });
    return;
  }
  if (scope === 'inbox' || scope.startsWith('triage/')) {
    (main.querySelector(`.queue-link[data-id="${id}"]`) || main.querySelector('#queue-query'))?.focus({ preventScroll: true });
    return;
  }
  if (id) visibleIssueLinks().find(link => link.dataset.issueLink === id)?.focus({ preventScroll: true });
}

function closeInboxPreview() {
  const notice = currentRoute().notice;
  if (!notice) return closeIssue();
  replaceRouteParameter('notice');
  inboxDocumentLoad = undefined;
  displayQueue();
  (main.querySelector(`.queue-link[data-id="${CSS.escape(notice)}"]`) || main.querySelector('#queue-query'))?.focus({ preventScroll: true });
}

function closeTriagePreview() {
  const review = currentRoute().review;
  if (!review) return;
  const id = findVisibleIssue(review)?.id;
  replaceRouteParameter('review');
  render();
  (main.querySelector(`[data-queue-link][data-id="${id}"]`) || main.querySelector('#queue-query'))?.focus({ preventScroll: true });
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
  addComposerRecurrence(form, body);
  return { ...body, label_ids: values.getAll('label_ids') };
}

function recurrenceValues(form) {
  const fields = form.elements;
  return {
    frequency: fields.repeat_frequency.value, interval: Number(fields.repeat_interval.value),
    start_date: fields.repeat_date.value, local_time: fields.repeat_time.value, time_zone: fields.repeat_zone.value,
    end_date: fields.repeat_end.value === 'date' ? fields.repeat_end_date.value : null,
    max_runs: fields.repeat_end.value === 'count' ? Number(fields.repeat_count.value) : null,
  };
}

function addComposerRecurrence(form, body) {
  for (const key of Object.keys(body)) if (key.startsWith('repeat_')) delete body[key];
  if (form.elements.repeat_enabled?.checked) body.recurrence = recurrenceValues(form);
}

function recurrenceFields(rule = {}, disabled = false) {
  const timeZone = rule.time_zone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const zones = [...new Set(['UTC', timeZone, ...(Intl.supportedValuesOf?.('timeZone') || [])])];
  const end = rule.end_date ? 'date' : rule.max_runs ? 'count' : 'never';
  return `<fieldset class="recurrence-fields" data-recurrence-fields ${disabled ? 'disabled hidden' : ''}>
    <div class="form-grid">
      ${input('repeat_interval', 'Repeat every', rule.interval ?? 1, 'number', 'min="1" max="99" required')}
      ${field('repeat_frequency', 'Frequency', [{ id: 'day', name: 'Days' }, { id: 'week', name: 'Weeks' }, { id: 'month', name: 'Months' }, { id: 'year', name: 'Years' }], rule.frequency || 'week', null)}
      ${input('repeat_date', 'First date', rule.start_date || today(), 'date', 'required')}
      ${input('repeat_time', 'Time', rule.local_time || '09:00', 'time', 'required')}
    </div>
    ${input('repeat_zone', 'Time zone', timeZone, 'text', 'required maxlength="80" list="recurrence-zones"')}
    <datalist id="recurrence-zones">${zones.map(zone => `<option value="${escape(zone)}"></option>`).join('')}</datalist>
    <div class="form-grid">
      ${field('repeat_end', 'Ends', [{ id: 'never', name: 'Never' }, { id: 'date', name: 'On a date' }, { id: 'count', name: 'After a number of issues' }], end, null)}
      <div data-recurrence-end="date" ${end === 'date' ? '' : 'hidden'}>${input('repeat_end_date', 'End date', rule.end_date, 'date', end === 'date' ? 'required' : 'disabled')}</div>
      <div data-recurrence-end="count" ${end === 'count' ? '' : 'hidden'}>${input('repeat_count', 'Issue limit', rule.max_runs ?? 10, 'number', `min="1" max="1000" ${end === 'count' ? 'required' : 'disabled'}`)}</div>
    </div>
    <div class="recurrence-preview"><button type="button" class="button compact" data-action="preview-recurrence">Preview schedule</button>
      <div class="recurrence-dates" role="status"></div></div>
  </fieldset>`;
}

function composerRecurrence(rule, enabled) {
  if (data.role === 'guest') return '';
  return `<details class="composer-recurrence" ${enabled ? 'open' : ''}><summary aria-label="Recurring issue">${icon('cycle')} Repeat issue</summary>
    <label class="recurrence-enable"><input name="repeat_enabled" type="checkbox" ${enabled ? 'checked' : ''}> Create recurring copies</label>
    ${recurrenceFields(rule, !enabled)}</details>`;
}

function syncRecurrenceFields(form) {
  const fields = form.querySelector('[data-recurrence-fields]');
  if (!fields) return;
  fields.disabled = fields.hidden = form.elements.repeat_enabled?.checked === false;
  for (const group of fields.querySelectorAll('[data-recurrence-end]')) {
    const control = group.querySelector('input');
    group.hidden = control.disabled = form.elements.repeat_end.value !== group.dataset.recurrenceEnd;
    control.required = !control.disabled;
  }
  fields.querySelector('.recurrence-dates').replaceChildren();
}

const recurrenceFor = issue => data.issueRecurrences.find(schedule => schedule.source_id === issue.id);

function recurrenceDate(time, zone) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: zone }).format(time);
}

function recurrenceStatus(schedule) {
  if (schedule.paused) return 'Paused';
  if (schedule.next_run == null) return 'Finished';
  return `Next ${recurrenceDate(schedule.next_run, schedule.rule.time_zone)}`;
}

function recurrenceProperty(issue) {
  const schedule = recurrenceFor(issue);
  const occurrence = data.issueOccurrences.find(item => item.issue_id === issue.id);
  const source = occurrence && get('issues', occurrence.source_id);
  const editable = schedule ? `<div><dt>Recurrence</dt><dd><button type="button" class="text-button" data-action="configure-recurrence"
    aria-label="Manage recurrence">${escape(recurrenceStatus(schedule))}</button></dd></div>` : '';
  return editable + (source ? `<div><dt>Recurring source</dt><dd><a href="${issueLink(source)}">${escape(source.identifier)}</a></dd></div>` : '');
}

function teamRecurrencePage(team) {
  const schedules = data.issueRecurrences.flatMap(schedule => {
    const issue = get('issues', schedule.source_id);
    return issue?.team_id === team.id ? [{ schedule, issue }] : [];
  });
  return heading('Recurring issues', team.name, '<button type="button" class="button compact" data-action="new-recurring-issue">New recurring issue</button>')
    + (schedules.length ? `<ul class="deleted-issues recurrence-list">${schedules.map(({ schedule, issue }) => `<li>
      <a href="${issueLink(issue)}"><span class="issue-id">${escape(issue.identifier)}</span> <strong>${escape(issue.title)}</strong>
        <small>${escape(recurrenceStatus(schedule))} · ${escape(schedule.rule.time_zone)}</small>
        ${schedule.pause_reason ? `<small>${escape(schedule.pause_reason)}</small>` : ''}</a>
      <button type="button" class="button compact" data-action="configure-recurrence" data-id="${escape(issue.id)}" aria-label="Edit recurrence for ${escape(issue.identifier)}">Edit schedule</button>
    </li>`).join('')}</ul>` : empty('No recurring issues', 'Create a schedule from a new or existing issue.'));
}

function recurrenceForm(issue) {
  const schedule = recurrenceFor(issue);
  openForm(schedule ? 'Edit recurrence' : 'Repeat issue', 'issue-recurrence',
    `<p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>
    ${recurrenceFields(schedule?.rule)}
    ${schedule ? `<div class="recurrence-management">
      <span>${escape(recurrenceStatus(schedule))} · ${schedule.generated_count} created</span>
      ${schedule.pause_reason ? `<p class="muted">${escape(schedule.pause_reason)}</p>` : ''}
      <button type="button" class="button compact" data-action="toggle-recurrence" ${schedule.paused && issue.archived_at ? 'disabled' : ''}>${schedule.paused ? 'Resume' : 'Pause'}</button>
      <button type="button" class="button compact" data-action="remove-recurrence">Remove schedule</button></div>` : ''}`,
    'Save schedule', issue.id);
  editing.version = schedule?.version;
}

async function showRecurrencePreview(form, button) {
  const invalid = [...form.querySelectorAll('[data-recurrence-fields] input, [data-recurrence-fields] select')].find(field => !field.checkValidity());
  if (invalid) {
    invalid.reportValidity();
    return;
  }
  const rule = recurrenceValues(form);
  const current = JSON.stringify(rule);
  const output = form.querySelector('.recurrence-dates');
  const source = editing?.kind === 'issue-recurrence' ? editing.id : undefined;
  button.disabled = true;
  output.textContent = 'Loading preview…';
  try {
    const { dates } = await api('/api/issue-recurrences/preview', 'POST', { rule, source_id: source });
    if (!form.isConnected || current !== JSON.stringify(recurrenceValues(form))) return;
    output.innerHTML = dates.length ? `<ol>${dates.map(time => `<li>${escape(recurrenceDate(time, rule.time_zone))}</li>`).join('')}</ol>`
      : 'No upcoming occurrences.';
  } catch (error) {
    if (form.isConnected && current === JSON.stringify(recurrenceValues(form))) output.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function submitRecurrenceChange(values, method = 'PATCH') {
  const { id, version } = editing;
  await api(`/api/issues/${id}/recurrence`, method, { ...values, version });
  formDialog.close();
  await refreshQueueState();
  const control = issueDialog.querySelector('[aria-label="Manage recurrence"]')
    || main.querySelector(`[data-action="configure-recurrence"][data-id="${CSS.escape(id)}"]`)
    || issueDialog.querySelector('[popovertarget="issue-actions"]');
  control?.focus({ preventScroll: true });
  toast(method === 'DELETE' ? 'Schedule removed' : values.paused === true ? 'Schedule paused' : values.paused === false ? 'Schedule resumed' : 'Schedule saved');
}

function updateDraftResume(form) {
  const button = form.querySelector('.composer-resume');
  if (button) button.hidden = editing.baseline !== JSON.stringify(draftValues(form));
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
  if (!milestonesFor(draft.project_id).some(milestone => milestone.id === draft.milestone_id)) delete draft.milestone_id;
  if (!cyclesFor(team.id).some(cycle => cycle.id === draft.cycle_id)) delete draft.cycle_id;
  if (!data.assignable[team.id]?.includes(draft.assignee_id)) delete draft.assignee_id;
  if (!templatesFor(team.id).some(template => template.id === draft.template_id)) delete draft.template_id;
  if (!data.issues.some(issue => issue.id === draft.parent_id && issue.team_id === team.id && !issue.archived_at)) delete draft.parent_id;
  draft.label_ids = (draft.label_ids || []).filter(id => {
    const label = get('labels', id);
    return label && !label.archived_at && (!label.team_id || label.team_id === team.id);
  });
  const estimate = draft.estimate === '' ? null : Number(draft.estimate);
  draft.estimate = estimateOptions(team).some(option => option.id === estimate) ? estimate : null;
  return draft;
}

function saveIssueDraft(copy = false) {
  const form = formDialog.querySelector('#editor-form');
  if (!form || !formDialog.classList.contains('issue-composer') || writePending) return;
  if (hasPendingUploads(form)) return;
  if (copy || !editing.draftId) {
    editing.draftId = crypto.randomUUID();
    editing.draftVersion = undefined;
  }
  write(async () => {
    const id = editing.draftId;
    const values = draftValues(form);
    let saved;
    try {
      saved = editing.draftVersion
        ? await api(`/api/drafts/${id}`, 'PATCH', { version: editing.draftVersion, values })
        : await api('/api/drafts', 'POST', { id, values });
    } catch (error) {
      form.querySelector('.composer-dismiss').hidden = true;
      if (error.status === 409 || error.status === 404) form.querySelector('[data-action="save-draft-copy"]').hidden = false;
      throw error;
    }
    forgetLocalDraft(id);
    updateDraftSummary(saved);
    formDialog.close();
    if (scope === 'drafts') render();
    else renderSidebar();
    toast(copy ? 'Draft copy saved' : 'Draft saved');
  }, form);
}

function updateDraftSummary(draft) {
  data.issueDrafts = data.issueDrafts.filter(entry => entry.id !== draft.id);
  const { id, version, updated_at, values } = draft;
  data.issueDrafts.push({ id, version, updated_at, team_id: values.team_id, title: values.title });
}

async function openSavedDraft(id) {
  const summary = drafts().find(draft => draft.id === id);
  if (!summary) return;
  const saved = summary.version ? await api(`/api/drafts/${id}`) : storedDrafts().find(draft => draft.id === id);
  if (saved && get('teams', saved.values.team_id)) issueForm(null, null, null, false, saved);
}

async function deleteSavedDraft() {
  const { id, draftVersion: version } = editing;
  if (version) await api(`/api/drafts/${id}`, 'DELETE', { version });
  else {
    const synced = data.issueDrafts.find(draft => draft.id === id);
    if (synced) throw new Error('This draft has finished syncing. Reopen it before deleting.');
  }
  forgetLocalDraft(id);
  data.issueDrafts = data.issueDrafts.filter(draft => draft.id !== id);
  formDialog.close();
  render();
  toast('Draft deleted');
}

function dismissForm() {
  if (writePending) return;
  const form = formDialog.querySelector('#editor-form');
  if (form && editing?.autosave) {
    write(() => finishDocumentEditing(form), form);
    return;
  }
  if (formDialog.classList.contains('issue-composer') && form && JSON.stringify(draftValues(form)) !== editing.baseline) {
    const prompt = form.querySelector('.composer-dismiss');
    prompt.hidden = false;
    prompt.querySelector('button').focus();
    return;
  }
  formDialog.close();
  formDialog.replaceChildren();
}

function issueCreationContext(parent, groupStatus, preferredTeam) {
  const { page, item } = context();
  const projectTeams = page === 'projects' && item ? data.projectTeams.filter(link => link.project_id === item.id).map(link => link.team_id) : [];
  const suggestedTeam = parent?.team_id || (['team', 'triage'].includes(page) ? item?.id : page === 'cycles' ? item?.team_id : null);
  const groupTeam = groupStatus && data.teams.find(team => (!projectTeams.length || projectTeams.includes(team.id))
    && statusesFor(team.id).some(status => statusLaneKey(status) === groupStatus))?.id;
  const team = preferredTeam || suggestedTeam || groupTeam || projectTeams[0] || data.teams[0].id;
  const candidate = parent?.project_id || (page === 'projects' ? item?.id : null);
  const project = projectsFor(team).find(item => item.id === candidate);
  return {
    team_id: team,
    status_id: groupStatus ? statusesFor(team).find(status => statusLaneKey(status) === groupStatus)?.id : undefined,
    project_id: project?.id || null,
    milestone_id: project ? parent?.milestone_id || (page === 'projects' ? filters.milestone : null) : null,
    cycle_id: page === 'cycles' && !item?.archived_at ? item?.id : null,
    parent_id: parent?.id,
    assignee_id: page === 'mine' && tab === 'assigned' ? data.viewer : null,
  };
}

function issueForm(existing = null, parent = null, groupStatus = null, pickTemplate = false, saved = null, prefill = null) {
  if (!data.teams.length) return;
  const { page, item } = context();
  const draft = existing || (saved && restoredDraft(saved)) || { ...issueCreationContext(parent, groupStatus, prefill?.team_id), title: prefill?.title };
  const triageRequest = saved ? Boolean(draft.intake) : !existing && !parent && page === 'triage' && item?.can_triage;
  const title = existing ? 'Edit issue' : parent ? 'New sub-issue' : triageRequest ? 'Submit to triage' : 'New issue';
  const team = get('teams', draft.team_id);
  const teamField = existing || parent || triageRequest
    ? `<div class="form-field"><span class="field-name">Team</span><span class="form-static">${escape(team.name)}</span><input type="hidden" name="team_id" value="${escape(team.id)}"></div>`
    : field('team_id', 'Team', data.teams, draft.team_id, null, true);
  const statusControl = existing?.is_duplicate
    ? '<div class="form-field"><span class="field-name">Status</span><span class="form-static">Duplicate</span></div>'
    : statusField(draft.team_id, draft.status_id, !existing, triageRequest);
  const primaryFields = `<div id="status-field">${statusControl}</div>
    ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), draft.priority ?? 0, null)}
    <div id="assignee-field">${field('assignee_id', 'Assignee', assigneesFor(draft.team_id, draft.assignee_id), draft.assignee_id, 'Unassigned')}</div>
    <div id="project-field">${projectField(draft.team_id, draft.project_id)}</div>
    <div id="estimate-field" ${team.estimate_enabled ? '' : 'hidden'}>${issueEstimateField(draft.team_id, draft.estimate ?? null)}</div>
    <div id="cycle-field">${cycleField(draft.team_id, draft.cycle_id)}</div>`;
  const extraFields = `<div id="milestone-field">${milestoneField(draft.project_id, draft.milestone_id)}</div>
    <div id="parent-field">${parentField(draft.team_id, draft.parent_id, existing?.id)}</div>${input('due_date', 'Due date', draft.due_date ?? '', 'date')}`;
  const labels = issueLabelField(draft.team_id, existing ? labelsFor(existing).map(label => label.id) : draft.label_ids || []);
  if (!existing) {
    const resume = !parent && !groupStatus && !saved && !prefill && !pickTemplate && !triageRequest ? drafts()[0] : null;
    const contextFields = `<div class="issue-composer-context">${teamField}<div id="issue-template-field">${issueTemplateField(draft.team_id, draft.template_id)}</div></div>`;
    openIssueComposer(title, contextFields, `<div class="composer-writing">
      <label><span class="visually-hidden">Title</span><input name="title" value="${escape(draft.title)}" placeholder="Issue title" maxlength="200" required autofocus></label>
      ${markdownEditor({ name: 'description', label: 'Description', value: draft.description, placeholder: 'Add description…', hiddenLabel: true, mentionTeam: '', attachments: true })}</div>
      ${composerRecurrence(draft.recurrence, Boolean(draft.recurrence || prefill?.repeat))}
      <div class="composer-properties">${primaryFields}<details class="composer-labels"><summary>Labels</summary><div id="issue-label-field">${labels}</div></details>
      <details class="composer-more"><summary aria-label="More properties" title="More properties">⋯</summary><div class="composer-extra form-grid">${extraFields}</div></details></div>
      ${triageRequest ? '<input type="hidden" name="intake" value="true">' : ''}`, triageRequest ? 'Submit issue' : 'Create issue', saved, resume);
    const form = document.querySelector('#editor-form');
    if (!saved) applyDefaultIssueTemplate(form, draft.team_id, Boolean(groupStatus || parent));
    if (pickTemplate) form.elements.template_id?.focus();
    updateComposerProperties(form);
    editing.baseline = JSON.stringify(draftValues(form));
    updateDraftResume(form);
    return;
  }
  openForm(title, 'issue', `
    <input type="hidden" name="if_updated_at" value="${escape(existing.updated_at)}">
    ${input('title', 'Title', draft.title, 'text', 'required maxlength="200" autofocus')}
    ${markdownEditor({ name: 'description', label: 'Description', value: draft.description, mentionTeam: draft.team_id, attachments: true })}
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
  const templateId = defaultIssueTemplateId(teamId, Boolean(form.elements.intake));
  if (templateId && [...selector.options].some(option => option.value === templateId)) {
    selector.value = templateId;
    applyIssueTemplate(form, templateId, keepContext);
  }
}

function defaultIssueTemplateId(teamId, intake = false) {
  const audience = intake || !get('teams', teamId)?.is_team_member ? 'intake' : 'member';
  return data.issueTemplateDefaults.find(entry => entry.team_id === teamId && entry.audience === audience)?.template_id;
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
  return field('project_id', 'Project', projectsFor(team, selected), selected, 'No project');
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
  return field('cycle_id', 'Cycle', cyclesFor(team, selected), selected, 'No cycle');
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

const documentLocations = () => [{ id: 'workspace', name: 'Workspace' }, ...[['team', 'teams'], ['project', 'projects'], ['initiative', 'initiatives']]
  .flatMap(([kind, collection]) => data[collection].filter(item => !item.archived_at && (kind !== 'project' || item.can_edit))
    .map(item => ({ id: `${kind}/${item.id}`, name: `${kind[0].toUpperCase()}${kind.slice(1)} · ${item.name}` })))];
const documentAudiences = [{ id: 'private', name: 'Restricted' }, { id: 'scope', name: 'Anyone with location access' }];
const documentRoles = [{ id: 'viewer', name: 'Can view and comment' }, { id: 'editor', name: 'Can edit' }];
const documentTemplates = {
  notes: '## Agenda\n\n## Notes\n\n## Decisions\n\n## Follow-up\n',
  brief: '## Objective\n\n## Scope\n\n## Success criteria\n\n## Plan\n',
  decision: '## Context\n\n## Options\n\n## Decision\n\n## Follow-up\n',
};

function documentForm(item, kind, locationId, parent) {
  const detail = item && documentLoad?.id === item.id && documentLoad.detail;
  if (item && (!item.can_edit || !detail)) return;
  if (!item && !parent && data.role === 'guest') return;
  const location = kind && kind !== 'workspace' ? `${kind}/${locationId}` : 'workspace';
  const creation = !item ? `${parent ? `<p class="form-context">Subpage of ${escape(parent.title)}</p>`
    : `<div class="form-grid">${field('location', 'Location', documentLocations(), location, null)}
      ${field('audience', 'Access', documentAudiences, location === 'workspace' ? 'private' : 'scope', null)}</div>`}
    <div class="form-grid">${field('document_template', 'Template', [{ id: 'notes', name: 'Meeting notes' }, { id: 'brief', name: 'Project brief' }, { id: 'decision', name: 'Decision record' }], '', 'Blank document')}
    <label class="form-field">Import Markdown<input type="file" id="document-import" accept=".md,.markdown,.txt,text/markdown,text/plain"></label></div>
    <label class="setting-check"><input type="checkbox" name="draft"${currentRoute().tab === 'drafts' ? ' checked' : ''}> Save as draft</label>` : '';
  openForm(item ? 'Edit document' : parent ? 'New subpage' : 'New document', 'document-editor',
    `${input('title', 'Title', item?.title, 'text', 'required maxlength="160" autofocus')}
      ${field('icon', 'Icon', documentIcons, item?.icon || 'document', null)}${creation}
      ${markdownEditor({ name: 'body', label: 'Document', value: detail?.body, rows: 12, max: 40_000, attachments: true, mentionDocument: true })}
      ${item ? `<div class="document-save-controls"><p data-document-save-status role="status">Changes save automatically</p>
        <button type="button" class="button compact" data-action="close-unsaved-document" hidden>Discard unsaved edits and close</button></div>
        <section class="document-conflict" data-document-conflict hidden aria-label="Compare versions">
        <h3>Latest saved version</h3><strong data-document-latest-title></strong><pre data-document-latest-body></pre>
        <p>Your unsaved edits are still in the editor.</p><div class="settings-actions">
        <button type="button" class="button compact" data-action="document-use-latest">Use latest version</button>
        <button type="button" class="button compact primary" data-action="document-save-my-edits">Save my edits</button></div></section>` : ''}`,
    item ? 'Save and close' : 'Create document', item?.id);
  editing.parentId = parent?.id;
  editing.mentionable = detail?.mentionable || [];
  if (!item) refreshNewDocumentMentionable(formDialog.querySelector('form'));
  if (detail) {
    const form = formDialog.querySelector('form');
    const path = `/api/documents/${item.id}`;
    const autosave = documentAutosave(form, detail, fields => api(path, 'PATCH', fields), () => api(path));
    editing.autosave = autosave;
    form.querySelector('.form-footer [data-action="close-form"]').textContent = 'Close';
    form.addEventListener('input', autosave.queue);
    formDialog.addEventListener('close', autosave.dispose, { once: true });
  }
}

function documentLocationInput(form) {
  const [scopeKind, scopeId] = (form.elements.location?.value || 'workspace').split('/');
  return { scope_kind: scopeKind, scope_id: scopeId || null, audience: form.elements.audience?.value || 'private' };
}

async function refreshNewDocumentMentionable(form) {
  const editor = editing;
  const input = { ...documentLocationInput(form), parent_id: editor.parentId };
  const request = {};
  editor.mentionRequest = request;
  editor.mentionable = [];
  try {
    const people = await api('/api/documents/mentionable', 'POST', input);
    if (editing === editor && editor.mentionRequest === request && formDialog.open) {
      editor.mentionable = people;
      if (document.activeElement === form.elements.body) form.elements.body.dispatchEvent(new Event('input', { bubbles: true }));
    }
  } catch { /* Creating the document still validates its location and audience. */ }
}

async function finishDocumentEditing(form) {
  const autosave = editing.autosave;
  if (hasPendingUploads(form)) return;
  await autosave.flush();
  if (!autosave.active || !formDialog.open) return;
  autosave.dispose();
  formDialog.close();
  formDialog.replaceChildren();
  await refreshQueueState();
}

async function documentShareForm(item) {
  const access = await api(`/api/documents/${item.id}/access`);
  if (context().id !== item.id || context().page !== 'documents') return;
  const shareList = access.shares.length ? `<ul class="settings-list document-share-list">${access.shares.map(entry => `<li>
    <span><strong>${escape(entry.name)}</strong><small>${escape(documentRoles.find(role => role.id === entry.role)?.name)}</small></span>
    <button type="button" class="button compact" data-action="revoke-document-access" data-id="${escape(entry.person_id)}" aria-label="Remove ${escape(entry.name)}">Remove</button></li>`).join('')}</ul>` : '';
  openForm('Manage access', 'document-access', `<p class="form-context">A link opens this document for people who already have access. Subpages inherit access.</p>
    ${field('audience', 'General access', documentAudiences, access.audience, null)}${shareList}<div class="form-grid">
    ${field('person_id', 'Add or update a person', access.eligible, '', 'Choose a person')}${field('role', 'Role', documentRoles, 'viewer', null)}</div>`, 'Save access', item.id);
  editing.version = access.version;
}

function documentMoveForm(item) {
  if (!item.can_manage || !item.can_edit) return;
  const byId = new Map(data.documents.map(entry => [entry.id, entry]));
  const managesSource = item.root_owner_id === data.viewer;
  const locations = managesSource && (!item.parent_id || item.owner_id === data.viewer) && data.role !== 'guest' ? documentLocations() : [];
  const targets = data.documents.filter(entry => {
    if ((!managesSource && entry.root_id !== item.root_id) || !entry.published_at || !entry.can_edit) return false;
    for (let ancestor = entry; ancestor; ancestor = byId.get(ancestor.parent_id)) if (ancestor.id === item.id) return false;
    return true;
  });
  const currentLocation = item.scope_kind === 'workspace' ? 'workspace' : `${item.scope_kind}/${item.scope_id}`;
  const current = item.parent_id ? `document/${item.parent_id}` : `location/${currentLocation}`;
  const pages = targets.map(entry => ({ id: `document/${entry.id}`, name: entry.title }));
  const places = locations.map(entry => ({ id: `location/${entry.id}`, name: entry.name }));
  const select = `<label class="form-field">Destination<select name="destination" required>
    ${places.length ? `<optgroup label="As a standalone document">${options(places, current)}</optgroup>` : ''}
    ${pages.length ? `<optgroup label="As a subpage">${options(pages, current)}</optgroup>` : ''}</select></label>`;
  openForm('Move document', 'document-move', `${select}<div data-move-audience>${field('audience', 'Access', documentAudiences, item.parent_id ? 'private' : item.audience, null)}</div>
    <div data-move-confirmation hidden><p class="form-context" data-move-explanation></p><label class="setting-check">
    <input type="checkbox" name="confirm_access_change"> Apply the destination’s access to this document and its subpages</label></div>`, 'Move document', item.id);
  editing.version = item.version;
  editing.source = item;
  editing.targets = targets;
  const form = formDialog.querySelector('form');
  syncDocumentMove(form);
  form.elements.destination.focus();
}

function documentMoveInput(form) {
  const [type, kindOrId, locationId] = form.elements.destination.value.split('/');
  const source = editing.source;
  if (type === 'document') {
    const target = editing.targets.find(entry => entry.id === kindOrId);
    const changed = target.root_id !== source.root_id;
    return { changed, target, input: { parent_id: target.id, parent_version: target.version, destination_root_version: target.root_version } };
  }
  const scopeId = locationId || null;
  const audience = form.elements.audience.value;
  return {
    changed: Boolean(source.parent_id) || source.scope_kind !== kindOrId || source.scope_id !== scopeId || source.audience !== audience,
    input: { scope_kind: kindOrId, scope_id: scopeId, audience },
  };
}

function syncDocumentMove(form) {
  const { target, changed } = documentMoveInput(form);
  form.querySelector('[data-move-audience]').hidden = Boolean(target);
  form.querySelector('[data-move-confirmation]').hidden = !changed;
  form.elements.confirm_access_change.checked = false;
  form.elements.confirm_access_change.required = changed;
  if (!changed) return;
  form.querySelector('[data-move-explanation]').textContent = target
    ? `Anyone with access to “${target.title}” will inherit their role on the moved pages. Existing direct shares on a moved root page will end.`
    : 'The selected location and access setting will apply to this document and its subpages.';
}

async function documentHistoryForm(item) {
  const revisions = await api(`/api/documents/${item.id}/history`);
  if (context().id !== item.id || context().page !== 'documents') return;
  openForm('Version history', 'document-history', `${field('revision', 'Version', revisions.map(entry => ({ id: entry.version,
    name: `${dateLabel(entry.created_at, true)} · ${entry.author} · v${entry.version}` })), revisions[0]?.version, null, true)}
    <section id="document-version-preview" class="markdown-content" aria-label="Selected revision"></section>`, item.can_edit ? 'Restore version' : 'Done', item.id);
  editing.version = item.version;
  editing.canEdit = item.can_edit;
  await previewDocumentVersion(formDialog.querySelector('[name="revision"]'));
}

async function previewDocumentVersion(select) {
  const token = editing;
  const version = select.value;
  const detail = await api(`/api/documents/${editing.id}/history/${version}`);
  if (editing === token && formDialog.open && select.value === version) {
    formDialog.querySelector('#document-version-preview').innerHTML = `<h3>${escape(detail.title)}</h3>${renderMarkdown(detail.body)}`;
  }
}

function documentCommentForm(item, comment, remove = false) {
  if (!documentLoad?.detail?.can_comment || documentLoad.id !== item.id) return;
  openForm(remove ? 'Delete comment' : comment ? 'Edit comment' : 'Add comment', 'document-comment',
    remove ? '<p>Delete this comment from the document?</p>' : markdownEditor({ name: 'body', label: 'Comment', value: comment?.body, required: true, max: 5000, mentionDocument: true }),
    remove ? 'Delete comment' : comment ? 'Save comment' : 'Post comment', item.id);
  editing.comment = comment;
  editing.remove = remove;
  editing.mentionable = documentLoad.detail.mentionable;
  formDialog.querySelector(remove ? '[data-action="close-form"]' : 'textarea')?.focus();
}

async function submitDocumentForm(form) {
  const { kind, id, version, parentId, comment, remove } = editing;
  if (kind === 'document-editor' && id) return finishDocumentEditing(form);
  const values = new FormData(form);
  const path = `/api/documents/${id}`;
  if (kind === 'document-editor' && hasPendingUploads(form)) return;
  let saved;
  if (kind === 'document-editor') {
    saved = await api('/api/documents', 'POST',
      { ...documentFields(form), ...documentLocationInput(form), parent_id: parentId, draft: values.has('draft') });
  }
  if (kind === 'document-move') await api(`${path}/move`, 'PATCH', { ...documentMoveInput(form).input, version,
    source_root_version: editing.source.root_version, confirm_access_change: values.has('confirm_access_change') });
  if (kind === 'document-access') {
    const personId = values.get('person_id');
    await api(`${path}/access`, 'PATCH', personId ? { person_id: personId, role: values.get('role'), audience: values.get('audience'), version }
      : { audience: values.get('audience'), version });
  }
  if (kind === 'document-history' && editing.canEdit) await api(`${path}/history`, 'PATCH', { revision: Number(values.get('revision')), version });
  if (kind === 'document-comment') await api(`${path}/comments${comment ? '/' + comment.id : ''}`, remove ? 'DELETE' : comment ? 'PATCH' : 'POST',
    { body: values.get('body'), version: comment?.version });
  formDialog.close();
  await refreshQueueState();
  if (saved && !id) location.hash = `#documents/${saved.id}`;
  if (kind === 'document-editor') toast('Document saved');
}

async function changeDocumentState(item, verb) {
  const archive = ['archive', 'restore'].includes(verb);
  const enable = ['archive', 'delete'].includes(verb);
  const result = await api(`/api/documents/${item.id}/${archive ? 'archive' : 'deleted'}`, 'PATCH',
    { [archive ? 'archived' : 'deleted']: enable, version: item.version });
  if (formDialog.open && editing?.kind === 'document-delete') formDialog.close();
  await refreshQueueState();
  if (verb === 'delete') location.hash = '#archive/documents/deleted';
  if (verb === 'recover') location.hash = `#documents/${item.id}`;
  toast(`${result.title} ${{ archive: 'archived', restore: 'restored', delete: 'deleted', recover: 'recovered' }[verb]}`,
    enable ? () => changeDocumentState(result, archive ? 'restore' : 'recover') : undefined);
}

function updateDocumentResults() {
  const results = main.querySelector('#document-results');
  if (results) results.innerHTML = documentDirectoryRows(data, currentDocumentDirectory());
}

function exportDocument(item) {
  const detail = documentLoad?.id === item.id && documentLoad.detail;
  if (!detail) return;
  const objectUrl = URL.createObjectURL(new Blob([`# ${detail.title}\n\n${detail.body}`], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `${detail.title.replace(/[<>:"/\\|?*]/g, '-').slice(0, 100)}.md`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function openIssueComposer(title, contextFields, body, submit, saved, resume) {
  editing = { kind: 'issue', draftId: saved?.id, draftVersion: saved?.version };
  formDialog.classList.add('issue-composer');
  formDialog.classList.remove('composer-expanded');
  formDialog.innerHTML = `<form id="editor-form">
    <header class="form-header composer-header"><h2 id="form-title" class="visually-hidden">${title}</h2>${contextFields}
      <div class="composer-actions">${resume ? `<button type="button" class="button compact composer-resume" data-action="open-draft" data-id="${escape(resume.id)}" title="${escape(resume.title || 'Untitled issue')}">Resume draft</button>` : ''}
      <button type="button" class="button compact" data-action="save-issue-draft">Save as draft</button><button type="button" class="icon-button composer-expand" data-action="expand-composer" aria-label="Expand composer" aria-pressed="false" title="Expand composer">⤢</button><button type="button" class="icon-button" data-action="close-form" aria-label="Close dialog">×</button></div></header>
    <div class="form-body composer-body">${body}</div>
    <footer class="form-footer composer-footer"><p class="form-error" role="alert"></p><button type="button" class="button compact" data-action="save-draft-copy" hidden>Save a copy</button>
      <label class="composer-repeat"><input type="checkbox" name="create_more"> Create more</label><button type="submit" class="button primary">${submit}</button></footer>
    <div class="composer-dismiss" hidden><p>Save this issue as a draft?</p><button type="button" class="button compact" data-action="keep-composing">Keep editing</button><button type="button" class="button compact" data-action="discard-composer">Discard changes</button><button type="button" class="button compact primary" data-action="save-issue-draft">Save draft</button></div>
    </form>`;
  if (!formDialog.open) formDialog.showModal();
  formDialog.querySelector('[autofocus]').focus();
}

function commentForm(issue, entry, remove = false) {
  openForm(remove ? 'Delete comment' : 'Edit comment', remove ? 'delete-comment' : 'edit-comment',
    remove ? '<p>Remove this comment from the issue activity?</p>'
      : markdownEditor({ name: 'body', label: 'Comment', value: entry.body, max: 5000, required: true, mentionTeam: issue.team_id, attachments: true }),
    remove ? 'Delete comment' : 'Save changes', issue.id);
  editing.commentId = entry.id;
  editing.revision = entry.revision;
  formDialog.querySelector(remove ? '.form-footer [data-action="close-form"]' : 'textarea')?.focus();
}

async function showCommentHistory(issue, entry) {
  const history = await api(`/api/issues/${issue.id}/comments/${entry.id}/history`);
  if (openedIssue()?.id !== issue.id || formDialog.open) return;
  formDialog.classList.remove('issue-composer', 'composer-expanded');
  editing = { kind: 'comment-history', id: issue.id, commentId: entry.id, ...history };
  formDialog.innerHTML = `<header class="form-header"><h2 id="form-title">Comment history</h2>
    <button type="button" class="icon-button" data-action="close-form" aria-label="Close dialog">${icon('close')}</button></header>
    <div class="form-body">${history.versions.map(version => `<section class="comment-version">
      <div class="detail-section-heading"><h3>Version ${version.revision}</h3>
        <time datetime="${escape(version.created_at)}">${escape(timestamp(version.created_at))}</time></div>
      <div class="markdown-content">${renderMarkdown(version.body)}</div>
      <button type="button" class="button compact" data-action="use-comment-version" data-revision="${version.revision}">Use this version</button>
    </section>`).join('') || '<p>No earlier versions yet.</p>'}</div>`;
  formDialog.showModal();
}

async function submitCommentChange(form) {
  const { id, commentId, kind, revision } = editing;
  const remove = kind === 'delete-comment';
  const values = Object.fromEntries(new FormData(form));
  await api(`/api/issues/${id}/comments/${commentId}`, remove ? 'DELETE' : 'PATCH', { ...values, revision });
  formDialog.close();
  await refreshQueueState();
  if (openedIssue()?.id === id) {
    issueDialog.querySelector(remove ? '#issue-title' : `[popovertarget="comment-actions-${commentId}"]`)?.focus({ preventScroll: true });
  }
  toast(remove ? 'Comment deleted' : 'Comment saved');
}

async function changeCommentReaction(issue, id, emoji, active) {
  await api(`/api/issues/${issue.id}/comments/${id}/reaction`, 'PATCH', { emoji, active });
  await refreshQueueState();
  if (openedIssue()?.id === issue.id) focusCommentReaction(`comment-${id}`, emoji.trim());
}

function focusCommentReaction(id, emoji) {
  const reactions = issueDialog.querySelector(`#${CSS.escape(id)} > .activity-content > .comment-reactions`);
  const chip = emoji && reactions?.querySelector(`.reaction-chip[data-emoji="${CSS.escape(emoji)}"]`);
  (chip || reactions?.querySelector('.add-reaction'))?.focus({ preventScroll: true });
}

async function changeDocumentCommentReaction(id, commentId, emoji, active) {
  await api(`/api/documents/${id}/comments/${commentId}/reaction`, 'PATCH', { emoji, active });
  data = await api();
  const item = get('documents', id);
  if (item && scope === `documents/${id}`) {
    const detail = await api(`/api/documents/${id}`);
    if (scope === `documents/${id}`) {
      documentLoad = { id, detail, version: item.version, updated: item.updated_at };
      render();
      const comment = document.getElementById(`document-comment-${commentId}`);
      const chip = comment?.querySelector(`.reaction-chip[data-emoji="${CSS.escape(emoji.trim())}"]`);
      (chip || comment?.querySelector('.add-reaction'))?.focus({ preventScroll: true });
      return;
    }
  }
  render();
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

function projectForm(project = null, focusField, initiative = null) {
  const currentTeam = projectCollection()?.team;
  const defaultTeam = initiative?.team_id || currentTeam?.id;
  const teams = project ? data.projectTeams.filter(link => link.project_id === project.id).map(link => link.team_id)
    : defaultTeam ? [defaultTeam] : [];
  openForm(project ? 'Edit project' : 'New project', 'project', `${project ? `<input type="hidden" name="version" value="${project.version}">` : ''}
    ${initiative ? `<p class="form-context">Initiative · ${escape(initiative.name)}</p>` : ''}
    ${input('name', 'Name', project?.name, 'text', 'required maxlength="100" autofocus')}
    ${markdownEditor({ name: 'description', label: 'Description', value: project?.description, max: 5000 })}
    <div class="form-grid project-form-properties">${field('status', 'Status', projectStatuses.map(name => ({ id: name, name })), project?.status ?? 'Planned', null)}
      ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), project?.priority ?? 0, null)}
      ${field('lead_id', 'Lead', data.people, project ? project.lead_id ?? '' : data.viewer, 'No lead')}
      ${input('start_date', 'Start date', project?.start_date ?? '', 'date')}
      ${input('target_date', 'Target date', project?.target_date ?? '', 'date')}</div>
    ${checklist('team_ids', 'Teams', data.teams, teams)}`, project ? 'Save changes' : 'Create project', project?.id);
  editing.initiative = initiative;
  if (focusField) formDialog.querySelector('#editor-form').elements.namedItem(focusField)?.focus();
}

function initiativeOwnerField(teamId, selected) {
  const owners = data.people.filter(person => data.initiativeOwners.includes(person.id) && (!teamId || data.assignable[teamId]?.includes(person.id)));
  return field('owner_id', 'Owner', owners, selected, 'Unassigned');
}

function initiativeLabelField(teamId, selected, existing = []) {
  const labels = data.labels.filter(label => (!label.team_id || label.team_id === teamId) && (!label.archived_at || existing.includes(label.id)))
    .map(label => ({ ...label, name: label.name + (label.archived_at ? ' (archived)' : '') }));
  return labels.length ? checklist('label_ids', 'Labels', labels, selected) : '';
}

const initiativeCollapseKey = () => `relay-initiative-collapse:${data.workspace.id}:${data.viewer}`;

const initiativeDisplayKey = () => `relay-initiative-display:${data.workspace.id}:${data.viewer}`;

function activeInitiativeView() {
  const view = savedView();
  if (view?.config.scope !== 'initiatives') return undefined;
  if (initiativeViewDraft?.id !== view.id) initiativeViewDraft = {
    id: view.id, display: initiativeDirectorySettings(view.config.display), filters: { ...view.config.filters },
  };
  return initiativeViewDraft;
}

function currentInitiativeFilters() {
  return activeInitiativeView()?.filters ?? initiativeFilters;
}

function initiativeDisplay() {
  const draft = activeInitiativeView();
  if (draft) return draft.display;
  try { return initiativeDirectorySettings(JSON.parse(localStorage.getItem(initiativeDisplayKey()))); }
  catch { return initiativeDirectorySettings(); }
}

function saveInitiativeDisplay(changes) {
  const display = { ...initiativeDisplay(), ...changes };
  const draft = activeInitiativeView();
  if (draft) draft.display = display;
  else localStorage.setItem(initiativeDisplayKey(), JSON.stringify(display));
}

function showInitiativePreview(id) {
  initiativePreviewId = id;
  render();
  const title = main.querySelector('#initiative-preview-title');
  title?.focus({ preventScroll: true });
  if (mobileNavQuery.matches) title?.scrollIntoView({ block: 'nearest' });
}

function closeInitiativePreview() {
  const origin = initiativePreviewOrigin;
  initiativePreviewId = initiativePreviewOrigin = undefined;
  render();
  const row = origin && main.querySelector(`.initiative-row-preview[data-id="${CSS.escape(origin)}"]`);
  (row || main.querySelector('[data-action="toggle-initiative-preview"]'))?.focus();
}

function collapsedInitiatives() {
  try { return new Set(JSON.parse(localStorage.getItem(initiativeCollapseKey()) || '[]')); }
  catch { return new Set(); }
}

function initiativeForm(item = null, parent = null) {
  document.querySelector('#initiative-actions:popover-open')?.hidePopover();
  const team = item ? `<div class="form-field">Lead team<span class="form-static">${escape(get('teams', item.team_id)?.name || 'Workspace')}</span></div>`
    : field('team_id', 'Lead team', data.teams, parent?.team_id ?? '', 'Workspace');
  openForm(item ? 'Edit initiative' : parent ? 'New child initiative' : 'New initiative', 'initiative', `
    ${item ? `<input type="hidden" name="version" value="${item.version}">` : ''}
    ${parent ? `<p class="form-context">Parent initiative · ${escape(parent.name)}</p>` : ''}
    ${input('name', 'Name', item?.name, 'text', 'required maxlength="100" autofocus')}
    ${input('summary', 'Summary', item?.summary, 'text', 'maxlength="240"')}${markdownEditor({ name: 'description', label: 'Description', value: item?.description })}
    <div class="form-grid">${team}<div id="initiative-owner-field">${initiativeOwnerField(item?.team_id || parent?.team_id, item ? item.owner_id : data.viewer)}</div>
    ${field('status', 'Status', initiativeStatuses.map(name => ({ id: name, name })), item?.status || 'Planned', null)}
    ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), item?.priority ?? 0, null)}
    ${input('target_date', 'Target date', item?.target_date, 'date')}</div>
    <div id="initiative-label-field">${initiativeLabelField(item?.team_id || parent?.team_id, item?.label_ids || [], item?.label_ids)}</div>`, item ? 'Save changes' : 'Create initiative', item?.id);
  editing.parentId = parent?.id;
}

function initiativeHierarchyForm(item, direction) {
  const existing = relatedInitiatives(data, item.id, direction).filter(initiative => initiative.can_manage);
  const selected = existing.map(initiative => initiative.id);
  const candidates = data.initiatives.filter(initiative => initiative.id !== item.id && initiative.can_manage
    && (!initiative.archived_at || selected.includes(initiative.id)));
  const label = direction === 'parents' ? 'Parent initiatives' : 'Child initiatives';
  openForm(`Manage ${label.toLowerCase()}`, 'initiative-hierarchy', `<p class="form-context">${escape(item.name)}</p>
    ${candidates.length ? `${input('initiative_hierarchy_query', 'Search initiatives', '', 'search', 'maxlength="120" autofocus')}
      ${checklist('initiative_ids', label, candidates, selected)}` : '<p>No other initiatives are available to link.</p>'}`,
  'Save links', item.id);
  editing.direction = direction;
  editing.relatedIds = selected;
  editing.version = item.version;
}

async function submitInitiativeHierarchy(form) {
  const { id, version, direction, relatedIds } = editing;
  const selected = new FormData(form).getAll('initiative_ids');
  await api(`/api/initiatives/${id}/hierarchy`, 'PATCH', {
    version, direction, link_ids: selected.filter(candidate => !relatedIds.includes(candidate)),
    unlink_ids: relatedIds.filter(candidate => !selected.includes(candidate)),
  });
  formDialog.close();
  await refreshQueueState();
  main.querySelector(`[data-action="manage-initiative-${direction}"]`)?.focus({ preventScroll: true });
  toast('Initiative hierarchy saved');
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
  if (!item?.can_manage || item.archived_at) return;
  const projects = linkedProjects(data, item.id);
  const selected = projects.map(project => project.id);
  const sort = (a, b) => a.name.localeCompare(b.name);
  const available = data.projects.filter(project => !project.archived_at && !selected.includes(project.id)).sort(sort);
  openForm('Manage initiative projects', 'initiative-projects', `<p class="form-context">${escape(item.name)}</p>
    <div id="initiative-project-picker">
      ${projects.length || available.length ? `${input('initiative_project_query', 'Search projects', '', 'search', 'maxlength="120" autofocus')}
        ${projects.length ? checklist('project_ids', 'Directly linked', projects.sort(sort), selected) : ''}
        ${available.length ? checklist('project_ids', 'Available projects', available, []) : ''}
        <p class="muted" id="initiative-project-no-matches" role="status" hidden>No projects match your search.</p>` : '<p class="muted">Create a project to link it here.</p>'}
    </div>
    <section id="initiative-project-review" hidden aria-labelledby="initiative-project-review-title">
      <h3 id="initiative-project-review-title" tabindex="-1">Unlink projects?</h3>
      <p>These projects will be removed from this initiative’s direct links.</p>
      <ul></ul><button type="button" class="text-button" data-action="revise-initiative-projects">Back to project selection</button>
    </section>`, 'Save projects', item.id);
  editing.projectIds = selected;
  editing.version = item.version;
  formDialog.querySelector('button[type="submit"]').disabled = !projects.length && !available.length;
}

async function submitInitiativeProjects(form) {
  const { id, projectIds, version } = editing;
  const selected = new FormData(form).getAll('project_ids');
  const linkIds = selected.filter(projectId => !projectIds.includes(projectId));
  const unlinkIds = projectIds.filter(projectId => !selected.includes(projectId));
  const picker = form.querySelector('#initiative-project-picker');
  const review = form.querySelector('#initiative-project-review');
  if (unlinkIds.length && review.hidden) {
    review.querySelector('ul').innerHTML = unlinkIds.map(projectId => `<li>${escape(get('projects', projectId)?.name || 'Project')}</li>`).join('');
    picker.hidden = true;
    review.hidden = false;
    form.querySelector('button[type="submit"]').textContent = 'Confirm changes';
    review.querySelector('h3').focus();
    return;
  }
  const endpoint = `/api/initiatives/${id}/projects`;
  const result = linkIds.length || unlinkIds.length
    ? await api(endpoint, 'PATCH', { link_ids: linkIds, unlink_ids: unlinkIds, version }) : { updated: false };
  formDialog.close();
  await refreshQueueState();
  (main.querySelector('.initiative-project-toolbar [data-action="manage-initiative-projects"]')
    || main.querySelector('.topbar [data-action="manage-initiative-projects"]'))?.focus({ preventScroll: true });
  if (result.updated) toast('Initiative projects updated', async () => {
    await api(endpoint, 'PATCH', { link_ids: unlinkIds, unlink_ids: linkIds, version: result.version });
    await refreshQueueState();
    toast('Initiative project changes undone');
  });
}

function closeInitiativeSummary() {
  render();
  main.querySelector('[data-action="edit-initiative-summary"]')?.focus({ preventScroll: true });
  refreshLive();
}

function editInitiativeSummary(item) {
  const summary = main.querySelector('#initiative-summary');
  if (!summary || !item?.can_manage || item.archived_at) return;
  summary.innerHTML = `<form id="initiative-summary-form" data-id="${item.id}" data-version="${item.version}">
    ${textArea('summary', 'Summary', item.summary, 240)}
    <p class="form-error" role="alert"></p>
    <div class="settings-actions"><button type="submit" class="button primary compact">Save summary</button>
      <button type="button" class="button compact" data-action="cancel-initiative-summary">Cancel</button></div>
    </form>`;
  const form = summary.querySelector('form');
  form.elements.summary.focus();
  form.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeInitiativeSummary();
  });
}

async function submitInitiativeSummary(form) {
  await api(`/api/initiatives/${form.dataset.id}/summary`, 'PATCH', { summary: form.elements.summary.value, version: Number(form.dataset.version) });
  await refreshQueueState();
  main.querySelector('[data-action="edit-initiative-summary"]')?.focus({ preventScroll: true });
  toast('Initiative summary saved');
}

function initiativeUpdateForm(item, update, remove = false) {
  const choices = Object.entries(projectHealth).map(([id, value]) => ({ id, name: value.label }));
  const title = remove ? 'Remove initiative update' : update ? 'Edit initiative update' : 'Post initiative update';
  const fields = remove ? '<p>Remove this update from initiative activity and followers’ Inbox?</p>'
    : `${field('health', 'Health', choices, update?.health ?? 'on_track', null)}
      ${markdownEditor({ name: 'body', label: 'Update', value: update?.body, max: 20_000, required: true })}`;
  openForm(title, 'initiative-update', `<p class="form-context">${escape(item.name)}</p>
    ${update ? `<input type="hidden" name="if_updated_at" value="${escape(update.updated_at)}">` : ''}${fields}`,
  remove ? 'Remove update' : update ? 'Save update' : 'Post update', item.id);
  editing.updateKey = update?.update_key;
  editing.removeUpdate = remove;
}

async function submitInitiativeUpdate(form) {
  const { id, updateKey, removeUpdate } = editing;
  await api(`/api/initiatives/${id}/updates${updateKey ? '/' + updateKey : ''}`,
    removeUpdate ? 'DELETE' : updateKey ? 'PATCH' : 'POST', Object.fromEntries(new FormData(form)));
  formDialog.close();
  if (removeUpdate && currentRoute().focus === 'initiative-update-' + updateKey) replaceRouteParameter('focus');
  await refreshQueueState();
  if (!updateKey && context().id === id && !scope.endsWith('/activity')) location.hash = `#initiatives/${id}/activity`;
  toast(removeUpdate ? 'Update removed' : updateKey ? 'Update saved' : 'Update posted');
}

function cycleForm(cycle = null) {
  const contextTeam = context().page === 'team' ? context().id : data.teams[0]?.id;
  const team = cycle ? `<div class="form-field">Team <span class="form-static">${escape(get('teams', cycle.team_id).name)}</span><input type="hidden" name="team_id" value="${cycle.team_id}"></div>` : field('team_id', 'Team', data.teams, contextTeam, null, true);
  openForm(cycle ? 'Edit cycle' : 'New cycle', 'cycle', `${cycle ? `<input type="hidden" name="version" value="${cycle.version}">` : ''}
    ${input('name', 'Name', cycle?.name, 'text', 'required maxlength="100" autofocus')}${team}
    <div class="form-grid">${input('start_date', 'Start date', cycle?.start_date, 'date', 'required')}${input('end_date', 'End date', cycle?.end_date, 'date', 'required')}</div>`, cycle ? 'Save changes' : 'Create cycle', cycle?.id);
}

function viewForm(duplicate = false, view = savedView()) {
  if (view && !duplicate && !view.can_manage) return;
  const initiatives = context().page === 'initiatives';
  const title = duplicate ? 'Duplicate view' : view ? 'Update saved view' : initiatives ? 'Save initiative view' : projectCollection() ? 'Save project view' : 'Save issue view';
  const name = duplicate ? `${view.name.slice(0, 53)} (copy)` : view?.name;
  openForm(title, 'view', input('name', 'View name', name, 'text', 'required maxlength="60" autofocus'), 'Save view', duplicate ? undefined : view?.id);
  if (duplicate && view !== savedView()) editing.viewConfig = view.config;
  if (view && !duplicate) editing.viewVersion = view.version;
}

function viewAccessForm(view) {
  const canShare = view.can_manage && data.role !== 'guest';
  const teams = data.teams.filter(team => data.role === 'owner' || team.is_team_member);
  const options = [{ id: 'private', name: 'Private' }, { id: 'workspace', name: 'Workspace members' },
    ...(teams.length ? [{ id: 'team', name: 'Team members' }] : [])];
  const sharing = canShare ? `${field('view_visibility', 'Visibility', options, view.visibility, null)}
    <div id="view-share-team" ${view.visibility === 'team' ? '' : 'hidden'}>${field('share_team_id', 'Team', teams, view.share_team_id, 'Choose a team')}</div>`
    : `<p>${escape(viewVisibilityLabel(view))}</p>`;
  openForm(canShare ? 'Share view' : 'View access', canShare ? 'share-view' : 'view-access', `<p class="form-context">${escape(view.name)}</p>
    ${sharing}<div class="view-share-link">${input('view_link', 'Link', viewLink(view), 'url', 'readonly')}
    <button type="button" class="button compact" data-action="copy-view-link" data-id="${escape(view.id)}">Copy link</button></div>`, canShare ? 'Save access' : 'Done', view.id);
  editing.viewVersion = view.version;
  if (canShare) updateViewTeamField(formDialog.querySelector('#editor-form'));
}

function viewLink(view) {
  return new URL(`#views/${encodeURIComponent(view.id)}`, location.href).href;
}

function updateViewTeamField(form) {
  const show = form.elements.view_visibility.value === 'team';
  form.querySelector('#view-share-team').hidden = !show;
  form.elements.share_team_id.required = show;
  form.elements.share_team_id.disabled = !show;
}

function catalogViewScopeField(type, selected) {
  const workspace = { id: type, name: 'Workspace' };
  const teams = type === 'initiatives' ? [] : data.teams.map(team => ({ id: `team/${team.id}${type === 'projects' ? '/projects' : ''}`, name: team.name }));
  const contexts = type === 'issues' ? ['projects', 'cycles'].flatMap(kind => data[kind].filter(item => !item.archived_at)
    .map(item => ({ id: `${kind}/${item.id}`, name: `${kind === 'projects' ? 'Project' : 'Cycle'} · ${item.name}` }))) : [];
  const choices = [workspace, ...teams, ...contexts];
  const preferred = selected?.startsWith('team/') ? `team/${selected.split('/')[1]}${type === 'projects' ? '/projects' : ''}` : selected;
  return field('view_scope', 'Scope', choices, choices.some(item => item.id === preferred) ? preferred : workspace.id, null, true);
}

function catalogViewForm(scopeHint) {
  const { page, item } = context();
  const team = page === 'team' ? item : undefined;
  const available = viewCatalogTypes(team);
  const requested = currentRoute().viewType;
  const type = available.some(item => item.id === requested) ? requested : 'issues';
  const initialScope = scopeHint || (team ? `team/${team.id}` : type);
  openForm('New view', 'view', `${input('name', 'View name', '', 'text', 'required maxlength="60" autofocus')}
    ${field('view_type', 'Type', available, type, null)}
    <div id="catalog-view-scope">${catalogViewScopeField(type, initialScope)}</div>`, 'Create view');
  editing.catalogScope = initialScope;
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
  return `<div class="settings-stack workflow-settings"><section class="settings-section">
    <header><h2>Issue rules</h2><button type="button" class="button compact" data-action="team-issue-rules" data-id="${escape(team.id)}">Manage issue rules</button></header>
  </section>${workflowCategories.map(category => {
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

async function issueRulesForm(team) {
  const rule = await api(`/api/settings/teams/${team.id}/issue-rules`);
  const canceled = statusesFor(team.id).filter(status => status.category === 'canceled');
  openForm('Issue rules', 'team-issue-rules', `<p class="form-context">${escape(team.name)}</p>
    <section class="issue-rule-options" aria-label="Auto-close">
      <label class="setting-check"><input type="checkbox" name="rule_close" ${rule.close_days !== null ? 'checked' : ''}> Auto-close inactive issues</label>
      <fieldset class="form-grid" data-rule-fields="close" ${rule.close_days === null ? 'disabled hidden' : ''}>
        ${input('rule_close_days', 'Inactive days', rule.close_days ?? 90, 'number', 'required min="1" max="3650"')}
        ${field('rule_close_status', 'Canceled status', canceled, rule.close_status_id || canceled[0]?.id, null, true)}
      </fieldset>
    </section>
    <section class="issue-rule-options" aria-label="Auto-archive">
      <label class="setting-check"><input type="checkbox" name="rule_archive" ${rule.archive_days !== null ? 'checked' : ''}> Auto-archive issues, projects, and cycles</label>
      <fieldset class="form-grid" data-rule-fields="archive" ${rule.archive_days === null ? 'disabled hidden' : ''}>
        ${input('rule_archive_days', 'Inactive days after closing', rule.archive_days ?? 90, 'number', 'required min="1" max="3650"')}
      </fieldset>
    </section>
    <div class="issue-rules-preview">
      <button type="button" class="button compact" data-action="preview-issue-rules">Preview impact</button>
      <div id="issue-rules-impact" role="status"></div>
    </div>`, 'Save rules', team.id);
  editing.version = rule.version;
}

function issueRuleValues(form) {
  const fields = form.elements;
  return {
    close_days: fields.rule_close.checked ? Number(fields.rule_close_days.value) : null,
    close_status_id: fields.rule_close.checked ? fields.rule_close_status.value : null,
    archive_days: fields.rule_archive.checked ? Number(fields.rule_archive_days.value) : null,
  };
}

function updateIssueRuleFields(form) {
  for (const fields of form.querySelectorAll('[data-rule-fields]')) {
    fields.disabled = fields.hidden = !form.elements[`rule_${fields.dataset.ruleFields}`].checked;
  }
  form.querySelector('#issue-rules-impact').replaceChildren();
}

async function showIssueRuleImpact(form, button) {
  if (!form.reportValidity()) return;
  const output = form.querySelector('#issue-rules-impact');
  const values = issueRuleValues(form);
  const token = JSON.stringify(values);
  button.disabled = true;
  output.textContent = 'Checking eligible issues…';
  try {
    const result = await api(`/api/settings/teams/${editing.id}/issue-rules/preview`, 'POST', values);
    if (!form.isConnected || token !== JSON.stringify(issueRuleValues(form))) return;
    const issuePreview = [['close', 'Would close'], ['archive', 'Would archive']].map(([kind, title]) => {
      const impact = result[kind];
      return `<section><h3>${title} ${impact.count} ${impact.count === 1 ? 'issue' : 'issues'}</h3>
        ${impact.issues.length ? `<ul>${impact.issues.map(issue => `<li><span class="issue-id">${escape(issue.identifier)}</span> ${escape(issue.title)}</li>`).join('')}</ul>` : ''}
        ${impact.count > impact.issues.length ? `<p>And ${impact.count - impact.issues.length} more.</p>` : ''}</section>`;
    }).join('');
    const planningPreview = [['cycles', 'cycle', 'cycles'], ['projects', 'project', 'projects']].map(([kind, singular, plural]) => {
      const entry = result[kind];
      return entry.count ? `<section><h3>Would archive ${entry.count} ${entry.count === 1 ? singular : plural}</h3>
        <ul>${entry.names.map(name => `<li>${escape(name)}</li>`).join('')}</ul>
        ${entry.count > entry.names.length ? `<p>And ${entry.count - entry.names.length} more.</p>` : ''}</section>` : '';
    }).join('');
    output.innerHTML = issuePreview + planningPreview;
  } catch (error) {
    if (form.isConnected && token === JSON.stringify(issueRuleValues(form))) output.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function submitIssueRules(form) {
  const { id, version } = editing;
  await api(`/api/settings/teams/${id}/issue-rules`, 'PATCH', { ...issueRuleValues(form), version });
  formDialog.close();
  main.querySelector(`[data-action="team-issue-rules"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  toast('Issue rules saved');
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
      <button type="button" class="button compact" data-action="duplicate-template" data-id="${template.id}" aria-label="Duplicate ${escape(template.name)}">Duplicate</button>
      <button class="button compact" data-action="archive-template" data-id="${template.id}" aria-label="${template.archived_at ? 'Restore' : 'Archive'} ${escape(template.name)}">${template.archived_at ? 'Restore' : 'Archive'}</button></div></li>`).join('')}</ul>` : empty('No templates yet', 'Create a template to reuse issue descriptions and properties.')}
    </section></div>`;
}

function duplicateTemplateName(template) {
  const names = new Set(data.issueTemplates.filter(item => item.team_id === template.team_id && !item.archived_at)
    .map(item => item.name.toLowerCase()));
  for (let number = 1; ; number += 1) {
    const suffix = number === 1 ? ' copy' : ` copy ${number}`;
    const name = template.name.slice(0, 60 - suffix.length).trimEnd() + suffix;
    if (!names.has(name.toLowerCase())) return name;
  }
}

function templateEditor(team, template, duplicate = false) {
  const config = template?.config || {};
  const editingTemplate = template && !duplicate;
  const name = duplicate ? duplicateTemplateName(template) : template?.name;
  const labels = data.labels.filter(label => !label.archived_at && (!label.team_id || label.team_id === team?.id));
  const pendingEstimate = team?.estimate_enabled ? field('estimate', 'Estimate', estimateOptions(team), config.estimate ?? '', 'Keep issue default') : '';
  openForm(duplicate ? 'Duplicate issue template' : editingTemplate ? 'Edit issue template' : 'New issue template', 'issue-template', `
    <p class="form-context">${escape(team?.name || data.workspace.name)}</p>
    ${input('name', 'Template name', name, 'text', 'required maxlength="60" autofocus')}
    ${input('title', 'Issue title (optional)', config.title, 'text', 'maxlength="200"')}
    ${markdownEditor({ name: 'description', label: 'Issue description', value: config.description })}
    <div class="form-grid">${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), config.priority ?? '', 'Keep issue default')}
      ${team ? `${field('status_id', 'Status', statusesFor(team.id).filter(status => status.category !== 'triage'), config.status_id, 'Keep issue default')}
      ${field('assignee_id', 'Assignee', assigneesFor(team.id), config.assignee_id, 'Keep issue default')}${field('project_id', 'Project', projectsFor(team.id), config.project_id, 'Keep issue default')}${pendingEstimate}` : ''}</div>
    ${labels.length ? checklist('label_ids', 'Labels', labels, config.label_ids || []) : ''}
    <details class="template-preview"><summary>Preview issue text</summary>
      <h3 data-template-preview="title">${escape(config.title || 'Untitled issue')}</h3><div class="preview-description markdown-content" data-template-preview="description">${renderMarkdown(config.description || 'No description')}</div>
    </details>`, editingTemplate ? 'Save template' : 'Add template', editingTemplate ? template.id : undefined);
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

const routingSources = [{ id: 'issue', name: 'Issue submission' }, { id: 'workspace_form', name: 'Workspace form' }, { id: 'shared_link', name: 'Shared form link' }];
const routingPriorities = priorityNames.map((name, id) => ({ id, name }));
const routingHours = [{ id: 'any', name: 'Any time' }, { id: 'open', name: 'During business hours' }, { id: 'closed', name: 'Outside business hours' }];
const ruleOptions = (choices, selection, missing) => choices.some(item => item.id === selection) || !selection
  ? choices : [...choices, { id: selection, name: missing }];

function rotationReviewers(reviewers, selected) {
  return `<fieldset class="checklist"><legend>Reviewers in rotation order</legend><ol class="routing-reviewers">
    ${reviewers.map(person => `<li><label><input name="reviewer_ids" type="checkbox" value="${escape(person.id)}" ${selected.includes(person.id) ? 'checked' : ''}>
      <span>${escape(person.name)}</span></label><div class="settings-actions">
      <button type="button" class="button compact" data-action="move-coverage-reviewer" data-step="-1" aria-label="Move ${escape(person.name)} up">↑</button>
      <button type="button" class="button compact" data-action="move-coverage-reviewer" data-step="1" aria-label="Move ${escape(person.name)} down">↓</button>
      </div></li>`).join('')}</ol></fieldset>`;
}

function coverageAbsenceOptions(reviewers, selected, current) {
  return ruleOptions(reviewers.filter(person => selected.includes(person.id)), current, 'Unavailable reviewer');
}

function coverageAbsence(absence, reviewers, selected) {
  return `<div class="coverage-exception" data-coverage-exception>
    ${field('absence_reviewer', 'Reviewer', coverageAbsenceOptions(reviewers, selected, absence.reviewer_id), absence.reviewer_id, 'Choose a reviewer')}
    <div class="form-grid">${input('absence_from', 'First day away', absence.from, 'date')}
      ${input('absence_through', 'Last day away', absence.through, 'date')}</div>
    <div><button type="button" class="button compact" data-action="remove-coverage-exception">Remove absence</button></div>
  </div>`;
}

function routingCoverage(rule, reviewers, businessHours) {
  const coverage = rule.coverage;
  const timezone = coverage?.timezone || businessHours?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return `${field('rotation_type', 'Assignment rotation', [{ id: 'per_issue', name: 'Next reviewer per request' },
    { id: 'scheduled', name: 'Scheduled coverage' }], coverage ? 'scheduled' : 'per_issue', null)}
    <fieldset class="deadline-calendar" data-coverage-settings ${coverage ? '' : 'hidden disabled'}>
      <legend>Coverage schedule</legend>
      <div class="form-grid">
        ${input('coverage_start', 'Rotation starts', coverage?.starts_on || localDateTime(Date.now()).slice(0, 10), 'date')}
        ${input('coverage_time', 'Handoff time', coverage?.handoff_time || '09:00', 'time')}
        ${input('coverage_interval', 'Days per shift', coverage?.interval_days ?? 7, 'number', 'min="1" max="28" step="1"')}
        ${input('coverage_timezone', 'Time zone', timezone, 'text', 'maxlength="100"')}
      </div>
      <label class="setting-check"><input name="coverage_pending" type="checkbox" ${coverage?.handoff_pending ? 'checked' : ''}>
        Hand off automatically assigned requests still in Triage</label>
      <p class="field-hint">The next available reviewer covers an absence or a change in team access.</p>
      <div class="coverage-exceptions" data-coverage-exceptions>
        ${(coverage?.absences || []).map(absence => coverageAbsence(absence, reviewers, rule.reviewer_ids)).join('')}
      </div>
      <div><button type="button" class="button compact" data-action="add-coverage-exception">Add absence</button></div>
    </fieldset>`;
}

function updateCoverageControls(entry) {
  const scheduled = entry.querySelector('[name="rotation_type"]').value === 'scheduled';
  const fields = entry.querySelector('[data-coverage-settings]');
  fields.hidden = fields.disabled = !scheduled;
  const reviewers = [...entry.querySelectorAll('[name="reviewer_ids"]:checked')];
  for (const checkbox of entry.querySelectorAll('[name="reviewer_ids"]')) {
    const index = reviewers.indexOf(checkbox);
    const [up, down] = checkbox.closest('li').querySelectorAll('[data-action="move-coverage-reviewer"]');
    up.parentElement.hidden = index < 0;
    up.disabled = index <= 0;
    down.disabled = index < 0 || index === reviewers.length - 1;
  }
  const reviewerIds = reviewers.map(checkbox => checkbox.value);
  for (const select of fields.querySelectorAll('[name="absence_reviewer"]')) {
    const choices = coverageAbsenceOptions(editing.routing.reviewers, reviewerIds, select.value);
    select.innerHTML = placeholder('Choose a reviewer', choices, select.value);
  }
  fields.querySelector('[data-action="add-coverage-exception"]').disabled = reviewerIds.length === 0
    || fields.querySelectorAll('[data-coverage-exception]').length >= 50;
}

function changeCoverage(action, control) {
  const form = control.form;
  const entry = control.closest('[data-routing-rule]');
  if (action === 'move-coverage-reviewer') {
    const rows = [...entry.querySelectorAll('[name="reviewer_ids"]:checked')].map(checkbox => checkbox.closest('li'));
    const current = control.closest('li');
    const step = Number(control.dataset.step);
    const other = rows[rows.indexOf(current) + step];
    if (other) other[step < 0 ? 'before' : 'after'](current);
  } else {
    const exceptions = entry.querySelector('[data-coverage-exceptions]');
    if (action === 'remove-coverage-exception') control.closest('[data-coverage-exception]').remove();
    else {
      const reviewers = [...entry.querySelectorAll('[name="reviewer_ids"]:checked')].map(checkbox => checkbox.value);
      exceptions.insertAdjacentHTML('beforeend', coverageAbsence({}, editing.routing.reviewers, reviewers));
    }
  }
  updateCoverageControls(entry);
  if (action === 'add-coverage-exception') entry.querySelector('[data-coverage-exception]:last-child select')?.focus();
  if (action === 'remove-coverage-exception') entry.querySelector('[data-action="add-coverage-exception"]').focus();
  if (action === 'move-coverage-reviewer') (control.disabled ? control.closest('li').querySelector('input') : control).focus();
  form.querySelector('[data-routing-preview-result]').replaceChildren();
}

function routingRuleEditor(rule, index, count, config, expanded) {
  const reviewers = [...rule.reviewer_ids.map(id => config.reviewers.find(person => person.id === id) || { id, name: 'Unavailable reviewer' }),
    ...config.reviewers.filter(person => !rule.reviewer_ids.includes(person.id))];
  return `<details class="routing-rule" data-routing-rule="${rule.id}" ${expanded ? 'open' : ''}>
    <summary><strong>${escape(rule.name || 'New rule')}</strong>${rule.enabled ? '' : '<span class="subtle-tag">Paused</span>'}</summary>
    <div class="routing-rule-fields">
      ${input('name', 'Rule name', rule.name, 'text', 'maxlength="80"')}
      <label class="setting-check"><input name="enabled" type="checkbox" ${rule.enabled ? 'checked' : ''}> Rule enabled</label>
      <div class="form-grid">${field('source', 'Source', [{ id: 'any', name: 'Any source' }, ...routingSources], rule.source, null)}
        ${field('form_id', 'Request form', ruleOptions(config.forms, rule.form_id, 'Unavailable form'), rule.form_id, 'Any form')}
        ${input('title_contains', 'Title contains', rule.title_contains, 'text', 'maxlength="120"')}
        ${field('match_priority', 'Incoming priority', routingPriorities, rule.match_priority, 'Any priority')}
        ${field('business_hours', 'When', config.business_schedule || rule.business_hours !== 'any' ? routingHours : routingHours.slice(0, 1), rule.business_hours, null)}
      </div>
      ${rotationReviewers(reviewers, rule.reviewer_ids)}
      ${routingCoverage(rule, reviewers, config.business_schedule)}
      <div class="form-grid">${field('set_priority', 'Set priority when unset', routingPriorities.slice(1), rule.set_priority, 'Keep priority')}
        ${field('label_id', 'Add label', ruleOptions(config.labels, rule.label_id, 'Unavailable label'), rule.label_id, 'Keep labels')}</div>
      <div class="settings-actions">
        <button class="button compact" type="button" data-action="move-triage-rule" data-step="-1" ${index === 0 ? 'disabled' : ''}>Move up</button>
        <button class="button compact" type="button" data-action="move-triage-rule" data-step="1" ${index === count - 1 ? 'disabled' : ''}>Move down</button>
        <button class="button compact" type="button" data-action="remove-triage-rule">Remove rule</button>
      </div>
    </div></details>`;
}

function drawRoutingRules(form, rules, opened) {
  const list = form.querySelector('[data-routing-rules]');
  list.innerHTML = rules.map((rule, i) => routingRuleEditor(rule, i, rules.length, editing.routing, opened.has(rule.id))).join('');
  form.querySelector('[data-action="add-triage-rule"]').disabled = rules.length >= 20;
  form.querySelector('[data-routing-preview-result]').textContent = '';
  for (const entry of list.children) {
    entry.querySelector('[name="form_id"]').disabled = entry.querySelector('[name="source"]').value === 'issue';
    updateCoverageControls(entry);
  }
}

function readRoutingRules(form) {
  return [...form.querySelectorAll('[data-routing-rule]')].map(entry => {
    const value = name => entry.querySelector(`[name="${name}"]`).value;
    const numeric = name => value(name) === '' ? null : Number(value(name));
    const source = value('source');
    const coverage = value('rotation_type') === 'scheduled' ? {
      starts_on: value('coverage_start'), handoff_time: value('coverage_time'), interval_days: numeric('coverage_interval'),
      timezone: value('coverage_timezone').trim(), handoff_pending: entry.querySelector('[name="coverage_pending"]').checked,
      absences: [...entry.querySelectorAll('[data-coverage-exception]')].map(exception => ({
        reviewer_id: exception.querySelector('[name="absence_reviewer"]').value,
        from: exception.querySelector('[name="absence_from"]').value, through: exception.querySelector('[name="absence_through"]').value,
      })),
    } : null;
    return {
      id: entry.dataset.routingRule, name: value('name'), enabled: entry.querySelector('[name="enabled"]').checked,
      source, form_id: source === 'issue' ? null : value('form_id') || null, title_contains: value('title_contains'),
      match_priority: numeric('match_priority'), business_hours: value('business_hours'), set_priority: numeric('set_priority'),
      label_id: value('label_id') || null, reviewer_ids: [...entry.querySelectorAll('[name="reviewer_ids"]:checked')].map(input => input.value), coverage,
    };
  });
}

async function openTriageRouting(team) {
  if (!team) return;
  const config = await api(`/api/settings/teams/${team.id}/triage-routing`);
  const hint = config.business_schedule ? 'Time conditions use the team’s business hours.' : 'Set business hours in Request deadlines to route by time.';
  openForm('Triage routing', 'triage-routing', `<p class="form-context">${escape(team.name)}</p>
    <p class="muted">Rules run in order for new Triage submissions. The first matching rule with an available action applies. Existing assignees and priorities are preserved.</p>
    <div class="routing-rules" data-routing-rules></div>
    <div><button class="button compact" type="button" data-action="add-triage-rule">Add rule</button></div>
    <p class="field-hint">${hint}</p>
    <details class="routing-rule"><summary>Preview routing</summary><div class="routing-rule-fields">
      ${input('sample_title', 'Sample title', '', 'text', 'maxlength="200"')}
      <div class="form-grid">${field('sample_source', 'Source', routingSources, 'issue', null)}
        ${field('sample_form', 'Request form', config.forms, '', 'No form')}
        ${field('sample_priority', 'Incoming priority', routingPriorities, 0, null)}
        ${input('sample_time', 'Preview at (local time)', '', 'datetime-local')}</div>
      <div><button class="button compact" type="button" data-action="preview-triage-rule">Preview</button></div>
      <p data-routing-preview-result role="status"></p></div></details>`, 'Save routing rules', team.id);
  editing.routing = config;
  const form = formDialog.querySelector('form');
  form.elements.sample_form.disabled = true;
  drawRoutingRules(form, config.rules, new Set());
  form.querySelector('[data-action="add-triage-rule"]').focus();
}

async function openTriageCoverage(team) {
  if (!team?.can_triage) return;
  const coverage = await api(`/api/triage/${team.id}/coverage`);
  const rows = coverage.map(item => {
    const date = new Date(item.next_handoff_at);
    const handoff = new Intl.DateTimeFormat(undefined, { timeZone: item.timezone, dateStyle: 'medium', timeStyle: 'short' }).format(date);
    return `<li><strong>${escape(item.name)}</strong><span>Current reviewer · ${escape(item.current || 'No reviewer available')}</span>
      <span>Next scheduled reviewer · ${escape(item.next || 'No reviewer available')}</span>
      <time datetime="${date.toISOString()}">${escape(handoff)} · ${escape(item.timezone)}</time></li>`;
  });
  openForm('Triage coverage', 'triage-coverage', `<p class="form-context">${escape(team.name)}</p>
    ${rows.length ? `<ul class="triage-coverage-list">${rows.join('')}</ul>` : '<p>No scheduled coverage rules.</p>'}`, 'Close');
  const footer = formDialog.querySelector('.form-footer');
  footer.querySelector('[type="submit"]').remove();
  const close = footer.querySelector('[data-action="close-form"]');
  close.textContent = 'Close';
  close.focus();
}

function changeTriageRule(action, control) {
  const form = control.form;
  const rules = readRoutingRules(form);
  const opened = new Set([...form.querySelectorAll('[data-routing-rule][open]')].map(rule => rule.dataset.routingRule));
  let focusId = control.closest('[data-routing-rule]')?.dataset.routingRule;
  const index = rules.findIndex(rule => rule.id === focusId);
  if (action === 'add-triage-rule') {
    focusId = crypto.randomUUID();
    opened.add(focusId);
    rules.push({ id: focusId, name: '', enabled: true, source: 'any', form_id: null, title_contains: '', match_priority: null,
      business_hours: 'any', set_priority: null, label_id: null, reviewer_ids: [] });
  } else if (action === 'remove-triage-rule') {
    rules.splice(index, 1);
    focusId = undefined;
  } else {
    const target = index + Number(control.dataset.step);
    [rules[index], rules[target]] = [rules[target], rules[index]];
  }
  drawRoutingRules(form, rules, opened);
  const row = focusId && form.querySelector(`[data-routing-rule="${focusId}"]`);
  (row?.querySelector(action === 'add-triage-rule' ? '[name="name"]' : 'summary') || form.querySelector('[data-action="add-triage-rule"]')).focus();
}

async function submitTriageRouting(form, preview = false) {
  const { id, routing } = editing;
  const path = `/api/settings/teams/${id}/triage-routing`;
  const input = { version: routing.version, rules: readRoutingRules(form) };
  if (preview) {
    const fields = form.elements;
    input.request = { title: fields.sample_title.value, source: fields.sample_source.value, priority: Number(fields.sample_priority.value),
      form_id: fields.sample_form.disabled ? null : fields.sample_form.value || null };
    if (fields.sample_time.value) {
      const time = Date.parse(fields.sample_time.value);
      if (!Number.isFinite(time) || localDateTime(time) !== fields.sample_time.value) throw new Error('Choose a valid local date and time.');
      input.request.at = time;
    }
    const { result } = await api(`${path}/preview`, 'POST', input);
    const assignee = routing.reviewers.find(person => person.id === result?.assignee_id);
    const label = routing.labels.find(item => item.id === result?.label_id);
    const changes = [assignee && `Assign to ${assignee.name}`, result?.priority && `Set priority to ${priorityNames[result.priority]}`,
      label && `Add ${label.name}`, result?.next_handoff_at && `Next scheduled handoff ${new Date(result.next_handoff_at).toLocaleString()}`].filter(Boolean);
    form.querySelector('[data-routing-preview-result]').textContent = result ? `${result.rule_name} · ${changes.join(' · ')}` : 'No routing action matched.';
  } else {
    await api(path, 'PATCH', input);
    formDialog.close();
    toast('Triage routing saved');
  }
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
  const project = context().item;
  openForm(update ? 'Edit project update' : 'Post project update', 'project-update', `
    <p class="form-context">${escape(project.name)}</p>
    ${update ? `<input type="hidden" name="if_updated_at" value="${escape(update.updated_at)}">` : ''}
    ${field('health', 'Project health', Object.entries(projectHealth).map(([id, health]) => ({ id, name: health.label })), update?.health ?? 'on_track', null)}
    ${markdownEditor({ name: 'body', label: 'Update', value: update?.body, max: 10_000, required: true })}
    <p class="field-hint">This update is visible to people with access to the project.</p>`, update ? 'Save update' : 'Post update', update?.id);
  formDialog.querySelector('[name="body"]').required = true;
}

async function openProjectCadence(project) {
  const path = `/api/projects/${project.id}/update-reminders`;
  const configuration = await api(path);
  if (context().item?.id !== project.id) return;
  const schedule = configuration.schedule;
  const recipients = [...configuration.recipients];
  if (schedule?.recipient_id && !recipients.some(person => person.id === schedule.recipient_id)) {
    recipients.push({ id: schedule.recipient_id, name: 'Unavailable recipient' });
  }
  openForm('Project update reminders', 'project-cadence', `<p class="form-context">${escape(project.name)}</p>
    <label class="setting-check"><input type="checkbox" name="cadence_enabled" ${schedule ? 'checked' : ''}> Send update reminders</label>
    <fieldset class="deadline-calendar" data-project-cadence ${schedule ? '' : 'hidden disabled'}><legend>Reminder schedule</legend>
      <div class="form-grid">${field('interval_weeks', 'Repeat', [[1, 'Every week'], [2, 'Every two weeks'], [4, 'Every four weeks']].map(([id, name]) => ({ id, name })), schedule?.interval_weeks ?? 1, null)}
        ${input('starts_on', 'First reminder date', schedule?.starts_on || localDateTime(Date.now()).slice(0, 10), 'date', 'required')}
        ${input('at', 'Local time', schedule?.at || '09:00', 'time', 'required')}
        ${input('timezone', 'Time zone', schedule?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone, 'text', 'required maxlength="100"')}</div>
      ${field('recipient_id', 'Send to', recipients, schedule?.recipient_id, 'Project lead or workspace owner')}
      <p class="field-hint">Relay sends a reminder when no update was posted during the current period.</p>
      <div><button type="button" class="button compact" data-action="preview-project-cadence">Preview dates</button></div>
      <div data-project-cadence-preview role="status"></div>
    </fieldset>`, 'Save reminders', project.id);
  editing.version = configuration.version;
}

async function submitProjectCadence(form, preview = false) {
  const path = `/api/projects/${editing.id}/update-reminders`;
  const values = new FormData(form);
  const schedule = values.has('cadence_enabled') ? {
    interval_weeks: Number(values.get('interval_weeks')), starts_on: values.get('starts_on'), at: values.get('at'),
    timezone: values.get('timezone').trim(), recipient_id: values.get('recipient_id') || null,
  } : null;
  if (preview) {
    const { recipient, dates, timezone } = await api(path + '/preview', 'POST', { schedule });
    const format = new Intl.DateTimeFormat(undefined, { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' });
    const target = form.querySelector('[data-project-cadence-preview]');
    target.innerHTML = `<strong>${escape(recipient)}</strong><span class="muted"> · ${escape(timezone)}</span>
      <ul>${dates.map(time => `<li><time datetime="${new Date(time).toISOString()}">${escape(format.format(time))}</time></li>`).join('')}</ul>`;
    return;
  }
  await api(path, 'PATCH', { version: editing.version, schedule });
  formDialog.close();
  await refreshQueueState();
  toast('Project reminder schedule saved');
}

function resourceLinkForm(kind, item, resource, remove = false) {
  const editable = kind === 'project' ? item?.can_edit : item?.can_manage && !item.archived_at;
  if (!editable || resource && item.id !== resource[kind + '_id']) return;
  const version = resource ? `<input type="hidden" name="if_updated_at" value="${escape(resource.updated_at)}">` : '';
  const title = remove ? `Remove ${kind} link` : resource ? `Edit ${kind} link` : `Add ${kind} link`;
  openForm(title, 'resource-link',
    `<p class="form-context">${escape(item.name)}</p>${version}${remove ? `<p>Remove “${escape(resource.name)}”?</p>` : `
    ${input('name', 'Name', resource?.name, 'text', 'required maxlength="100" autofocus')}
    ${input('url', 'URL', resource?.url, 'url', 'required maxlength="2048" placeholder="https://"')}`}`,
    remove ? 'Remove link' : resource ? 'Save link' : 'Add link', resource?.id);
  Object.assign(editing, { resourceKind: kind, parentId: item.id, remove });
}

function homeResourcePath(teamId, id) {
  return `/api/home${teamId ? `/teams/${teamId}` : ''}/resources${id ? `/${id}` : ''}`;
}

function homeResourceForm(resource, remove = false) {
  const { page, item } = context();
  const team = page === 'team' ? item : null;
  if (!canManageHome(team) || resource && resource.team_id !== (team?.id ?? null)) return;
  const name = resource?.name || get('issues', resource?.issue_id)?.title || get('projects', resource?.project_id)?.name || resource?.url;
  const scopeName = escape(team?.name || data.workspace.name);
  const version = resource ? `<input type="hidden" name="if_updated_at" value="${escape(resource.updated_at)}">` : '';
  const linkFields = `${input('name', 'Name (optional)', resource?.name ?? '', 'text', 'maxlength="100"')}
    ${input('url', 'URL', resource?.url ?? '', 'url', 'maxlength="2048" required placeholder="https://"')}`;
  if (remove) {
    openForm('Remove resource', 'remove-home-resource', `<p class="form-context">${scopeName}</p>${version}
      <p>Remove “${escape(name)}” from Home?</p>`, 'Remove resource', resource.id);
  } else if (resource) {
    openForm('Edit link', 'home-resource', `<p class="form-context">${scopeName}</p>${version}${linkFields}`, 'Save link', resource.id);
  } else {
    const issues = data.issues.filter(issue => !issue.archived_at && (!team || issue.team_id === team.id))
      .map(issue => ({ id: issue.id, name: `${issue.identifier} · ${issue.title}` }));
    const projects = team ? projectsFor(team.id) : data.projects.filter(project => !project.archived_at);
    const kinds = [{ id: 'link', name: 'Link' }, { id: 'issue', name: 'Issue' }, { id: 'project', name: 'Project' }];
    openForm('Add resource', 'home-resource', `<p class="form-context">${scopeName}</p>
      ${field('kind', 'Resource type', kinds, 'link', null)}
      <fieldset class="home-resource-fields" data-home-kind="link">${linkFields}</fieldset>
      <fieldset class="home-resource-fields" data-home-kind="issue" disabled hidden>${field('target_id', 'Issue', issues, '', 'Choose an issue', true)}</fieldset>
      <fieldset class="home-resource-fields" data-home-kind="project" disabled hidden>${field('target_id', 'Project', projects, '', 'Choose a project', true)}</fieldset>
      <label class="setting-check"><input type="checkbox" name="pinned" checked> Pin on Home</label>`, 'Add resource');
    formDialog.querySelector('[name="kind"]').focus();
  }
  editing.teamId = team?.id ?? null;
}

async function submitHomeResource(form) {
  const { id, kind, teamId } = editing;
  const remove = kind === 'remove-home-resource';
  const payload = Object.fromEntries(new FormData(form));
  if (!id) payload.pinned = form.elements.pinned.checked;
  const result = await api(homeResourcePath(teamId, id), remove ? 'DELETE' : id ? 'PATCH' : 'POST', payload);
  formDialog.close();
  await refreshQueueState();
  const focus = remove ? '[data-action="add-home-resource"]' : `[data-action="toggle-home-pin"][data-id="${result.id}"]`;
  main.querySelector(focus)?.focus({ preventScroll: true });
  toast(remove ? 'Resource removed' : id ? 'Link saved' : 'Resource added');
}

async function submitResourceLink(form) {
  const { id, resourceKind, parentId, remove } = editing;
  await api(`/api/${resourceKind}s/${parentId}/resources${id ? `/${id}` : ''}`,
    remove ? 'DELETE' : id ? 'PATCH' : 'POST', Object.fromEntries(new FormData(form)));
  formDialog.close();
  await refreshQueueState();
  main.querySelector(`[data-action="add-${resourceKind}-resource"]`)?.focus({ preventScroll: true });
  toast(remove ? 'Link removed' : 'Link saved');
}

async function submitProjectUpdate(form) {
  const { id, kind } = editing;
  const project = context().item;
  const remove = kind === 'remove-project-update';
  await api(`/api/projects/${project.id}/updates${id ? `/${id}` : ''}`, remove ? 'DELETE' : id ? 'PATCH' : 'POST', Object.fromEntries(new FormData(form)));
  formDialog.close();
  if (remove && currentRoute().focus === 'project-update-' + id) replaceRouteParameter('focus');
  await refreshQueueState();
  toast(remove ? 'Update removed' : id ? 'Update saved' : 'Update posted');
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
    if (filters.milestone === id) {
      delete filters.milestone;
      replaceRouteParameter('milestone');
    }
  } else {
    await api(path, id ? 'PATCH' : 'POST', Object.fromEntries(new FormData(form)));
  }
  formDialog.close();
  await refreshQueueState();
  toast(kind === 'remove-milestone' ? 'Milestone removed' : 'Milestone saved');
}

function snoozeHoursField() {
  const intervals = [{ id: '1', name: '1 hour' }, { id: '4', name: '4 hours' }, { id: '24', name: '24 hours' }, { id: '168', name: '7 days' }, { id: 'custom', name: 'Custom date and time' }];
  const now = Date.now();
  return field('hours', 'Snooze for', intervals, '4', null)
    + `<label class="form-field" id="snooze-date" hidden>Wake up at (local time)
      <input type="datetime-local" name="until" min="${localDateTime(now + 60_000)}" max="${localDateTime(now + 30 * 86_400_000)}"
        value="${localDateTime(now + 4 * 3_600_000)}" required disabled>
    </label>`;
}

function localDateTime(time) {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function snoozeInput(values, durationField) {
  if (values.get('hours') !== 'custom') return { [durationField]: Number(values.get('hours')) };
  const date = values.get('until');
  const time = Date.parse(date);
  if (!Number.isFinite(time) || localDateTime(time) !== date) throw new Error('Choose a valid local date and time.');
  return { snooze_until: time };
}

function triageForm(issue, action, suggested) {
  if (!issue || !awaitingTriage(issue) || !get('teams', issue.team_id)?.can_triage) return;
  const title = { accept: 'Accept issue', decline: 'Decline issue', duplicate: 'Mark duplicate', snooze: 'Snooze issue' }[action];
  const statuses = statusesFor(issue.team_id).filter(status => ['backlog', 'unstarted', 'started'].includes(status.category));
  const formFields = {
    accept: `${field('status_id', 'Move to', statuses, defaultStatusFor(issue.team_id), null)}
      ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), issue.priority, null)}`,
    decline: textArea('comment', 'Explanation (optional)', '', 5_000),
    duplicate: duplicatePicker(),
    snooze: snoozeHoursField(),
  };
  openForm(title, 'triage-action', `<input type="hidden" name="action" value="${action}"><p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>${formFields[action]}`, title, issue.id);
  if (action === 'duplicate') {
    const query = formDialog.querySelector('#relation-query');
    query.value = suggested?.identifier || '';
    updateRelationPicker(query.value);
    if (suggested) {
      formDialog.querySelector('.relation-picker').value = suggested.id;
      updateIssuePickerPreview(suggested.id);
    }
  }
  if (action === 'snooze') formDialog.querySelector('select[name="hours"]').focus();
}

function reviewTriageIssue(issue, action) {
  if (!issue || issue.archived_at || !awaitingTriage(issue) || !get('teams', issue.team_id)?.can_triage) return;
  if (action !== 'unsnooze') return triageForm(issue, action);
  write(async () => {
    await api(`/api/issues/${issue.id}/triage`, 'PATCH', { action });
    await refreshQueueState();
  });
}

function issuePicker(name, label) {
  return `<label class="form-field">Find an issue<input id="relation-query" type="search" placeholder="Issue title or ID" maxlength="160" autofocus></label>
    <label class="form-field">${label}<select name="${name}" class="relation-picker" size="6" required></select></label>
    <p id="relation-result" class="field-hint" role="status"></p>`;
}

function duplicatePicker() {
  return `${issuePicker('duplicate_of_id', 'Original issue')}<div class="duplicate-preview issue-picker-preview" hidden></div>${textArea('comment', 'Explanation (optional)', '', 5_000)}`;
}

function existingChildForm(issue) {
  if (!issue || issue.archived_at) return;
  openForm('Add existing sub-issue', 'existing-child', `<p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>
    ${issuePicker('child_id', 'Sub-issue')}<div class="issue-picker-preview" hidden></div>
    <p class="field-hint">If the issue already has a parent, this replaces that link.</p>`, 'Add sub-issue', issue.id);
  updateRelationPicker('');
}

async function changeIssueParent(issue, parentId) {
  await api(`/api/issues/${issue.id}`, 'PATCH', { parent_id: parentId, if_updated_at: issue.updated_at });
  if (formDialog.open && editing.kind === 'existing-child') formDialog.close();
  await refreshQueueState();
  issueDialog.querySelector(parentId ? '[data-action="add-existing-child"]' : '#issue-title')?.focus({ preventScroll: true });
  toast(parentId ? `${issue.identifier} added as a sub-issue` : 'Parent link removed');
}

function duplicateForm(issue, remove) {
  if (!issue || issue.archived_at || awaitingTriage(issue)) return;
  document.querySelector('#issue-actions:popover-open')?.hidePopover();
  const title = remove ? 'Remove duplicate link' : issue.is_duplicate ? 'Change original issue' : 'Mark as duplicate';
  const fields = remove
    ? '<p>The issue will return to its previous status if that status is available.</p>'
    : duplicatePicker();
  openForm(title, 'issue-duplicate', `<p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>${fields}`, title, issue.id);
  editing.version = issue.updated_at;
  if (!remove) updateRelationPicker('');
}

async function submitIssueDuplicate(form) {
  const { id, version } = editing;
  const values = new FormData(form);
  const original = values.get('duplicate_of_id');
  const issue = await api(`/api/issues/${id}/duplicate`, 'PATCH', {
    duplicate_of_id: original, if_updated_at: version, comment: values.get('comment') || '',
  });
  formDialog.close();
  await refreshQueueState();
  if (issueDialog.open) (issueDialog.querySelector('.duplicate-relation') || issueDialog.querySelector('[popovertarget="issue-actions"]'))?.focus();
  else rowActionTrigger(id)?.focus();
  toast(original ? `${issue.identifier} marked as duplicate` : 'Duplicate link removed');
}

function relationForm(issue, kind = 'related') {
  if (!issue || issue.archived_at) return;
  document.querySelector('#issue-actions:popover-open')?.hidePopover();
  if (searchDialog.open) searchDialog.close();
  const types = Object.entries(relationNames).map(([id, name]) => ({ id, name }));
  openForm('Add relationship', 'issue-relation', `<p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>
    ${field('kind', 'Relationship', types, kind, null)}
    ${issuePicker('target_id', 'Issue')}`, 'Add relationship', issue.id);
  updateRelationPicker('');
}

function updateRelationPicker(query) {
  const picker = formDialog.querySelector('.relation-picker');
  const duplicate = picker.name === 'duplicate_of_id';
  const child = picker.name === 'child_id';
  const linked = new Set([editing.id]);
  if (duplicate) linked.add(get('issues', editing.id)?.duplicate_of_id);
  const parent = child ? get('issues', editing.id) : null;
  if (child && parent) {
    let current = parent;
    while (current.parent_id && !linked.has(current.parent_id)) {
      linked.add(current.parent_id);
      current = get('issues', current.parent_id);
      if (!current) break;
    }
  } else if (!duplicate) for (const relation of data.issueRelations) {
    if (relation.source_id === editing.id) linked.add(relation.target_id);
    if (relation.target_id === editing.id) linked.add(relation.source_id);
  }
  const candidates = data.issues.filter(issue => !issue.archived_at && !linked.has(issue.id)
    && (!duplicate || !issue.is_duplicate)
    && (!child || issue.team_id === parent?.team_id && issue.parent_id !== editing.id)
    && matchesSearch(issue, query));
  const results = candidates.slice(0, 50);
  picker.innerHTML = options(results.map(issue => ({ id: issue.id, name: `${issue.identifier} · ${issue.title}` })), picker.value);
  const count = results.length < candidates.length ? `${results.length} of ${candidates.length}` : results.length || 'No';
  formDialog.querySelector('#relation-result').textContent = `${count} matching ${candidates.length === 1 ? 'issue' : 'issues'}`;
  if (duplicate || child) {
    picker.size = Math.max(2, Math.min(5, results.length));
    updateIssuePickerPreview(picker.value);
  }
}

function updateIssuePickerPreview(id) {
  const preview = formDialog.querySelector('.issue-picker-preview');
  const issue = get('issues', id);
  preview.hidden = !issue;
  if (!issue) {
    preview.replaceChildren();
    return;
  }
  const status = get('statuses', issue.status_id);
  const team = get('teams', issue.team_id);
  preview.innerHTML = `<strong>${escape(issue.identifier)} · ${escape(issue.title)}</strong>
    <div class="preview-meta"><span>${statusIcon(status)} ${escape(status.name)}</span><span>${escape(team.name)}</span></div>
    ${issue.description ? `<div class="preview-description markdown-content">${renderMarkdown(issue.description)}</div>` : ''}`;
}

async function changeRelation(issueId, method, body, relationId) {
  await api(`/api/issues/${issueId}/relations${relationId ? `/${relationId}` : ''}`, method, body);
  data = await api();
  if (method === 'POST') formDialog.close();
  renderResults();
  const issue = openedIssue();
  if (issue) {
    renderDetail(issue.identifier);
    issueDialog.querySelector('.issue-relations [data-action="add-relation"]')?.focus();
  }
  toast(method === 'POST' ? 'Relationship added' : 'Relationship removed');
}

function moveIssueForm(issue) {
  if (!issue || issue.archived_at || data.role === 'guest') return;
  const teams = moveDestinations([issue]);
  if (!teams.length) return;
  const actionMenu = document.querySelector('#issue-actions:popover-open');
  actionMenu?.hidePopover();
  openForm('Move issue to team', 'move-issue', `
    <p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>
    <input type="hidden" name="if_updated_at" value="${escape(issue.updated_at)}">
    ${field('team_id', 'Destination team', teams.map(team => ({ ...team, name: `${team.name}${team.visibility === 'private' ? ' · Private' : ''}` })), '', 'Choose a team', true)}
    <p class="field-hint">The issue receives a new ID. People who can access the destination team can read its description, comments, and activity.${issue.estimate === null ? '' : ' The estimate carries over when the destination scale supports it.'}</p>`, 'Move issue', issue.id);
}

function moveDestinations(issues) {
  if (!issues.length || data.role === 'guest' || issues.some(issue => issue.archived_at)) return [];
  const sources = new Set(issues.map(issue => issue.team_id));
  return data.teams.filter(team => !sources.has(team.id));
}

function moveSelectedIssuesForm() {
  const issues = shownIssues().filter(issue => selection.has(issue.id));
  const teams = moveDestinations(issues);
  if (!teams.length) return;
  if (issues.length > 500) {
    toast('Select up to 500 issues.');
    return;
  }
  const label = issues.length === 1 ? issues[0].identifier : `${issues.length} selected issues`;
  openForm('Move selected issues', 'move-selected-issues', `
    <p class="form-context">${escape(label)}</p>
    ${field('team_id', 'Destination team', teams.map(team => ({ ...team, name: `${team.name}${team.visibility === 'private' ? ' · Private' : ''}` })), '', 'Choose a team', true)}
    <p class="field-hint">Each issue receives a new ID. People with access to the destination team can read its description, comments, and activity.</p>`, 'Move issues',
    issues.map(({ id, updated_at }) => ({ id, updated_at })));
}

async function submitSelectedIssuesMove(form) {
  const teamId = new FormData(form).get('team_id');
  const result = await api('/api/issues/bulk-move', 'PATCH', { issues: editing.id, team_id: teamId });
  selection.clear();
  selectionAnchor = rangeBase = undefined;
  formDialog.close();
  await refreshQueueState();
  main.querySelector('[data-action="find-in-view"]')?.focus({ preventScroll: true });
  toast(`Moved ${result.count} ${result.count === 1 ? 'issue' : 'issues'} to ${get('teams', teamId)?.name || 'the destination team'}`);
}

async function submitIssueMove(form) {
  const issue = await api(`/api/issues/${editing.id}/move`, 'PATCH', Object.fromEntries(new FormData(form)));
  data = await api();
  formDialog.close();
  location.hash = issueLink(issue, `team/${issue.team_id}`);
  toast(`Moved to ${get('teams', issue.team_id).name} · ${issue.identifier}`);
}

async function refreshQueueState() {
  data = await api();
  render();
}

async function mutateRowIssue(issue, endpoint, values) {
  const origin = scope;
  const index = visibleIssueLinks().findIndex(link => link.dataset.issueLink === issue.id);
  const focused = document.activeElement;
  function refresh() {
    if (origin !== scope) return;
    const restoreFocus = document.activeElement === focused || document.activeElement === document.body;
    renderResults();
    if (!restoreFocus) return;
    const links = visibleIssueLinks();
    const trigger = rowActionTrigger(issue.id);
    (trigger || links[Math.max(0, Math.min(index, links.length - 1))] || main.querySelector('[data-action="find-in-view"]'))?.focus();
  }
  let updated;
  try {
    updated = await api(`/api/issues/${issue.id}${endpoint}`, 'PATCH', { ...values, if_updated_at: issue.updated_at });
  } catch (error) {
    if (error.status === 409 || error.status === 404) {
      data = await api();
      refresh();
    }
    throw error;
  }
  data = await api();
  refresh();
  return updated;
}

async function archiveRowIssue(issue) {
  const archived = !issue.archived_at;
  const updated = await mutateRowIssue(issue, '/archive', { archived });
  toast(`${issue.identifier} ${archived ? 'archived' : 'restored'}`, async () => {
    await mutateRowIssue(updated, '/archive', { archived: !archived });
    toast(`${updated.identifier} ${archived ? 'restored' : 'archived'}`);
  });
}

function deleteIssueControl(issue) {
  return data.role === 'guest' ? '' : `<button type="button" class="button compact delete-issue-action" data-action="delete-issue" data-id="${escape(issue.id)}">${icon('close')}Delete issue</button>`;
}

function deleteIssueForm(issue) {
  openForm('Delete issue', 'delete-issue',
    `<p>Delete ${escape(issue.identifier)} · ${escape(issue.title)}?</p><p class="muted">The issue can be recovered from Recently deleted for 30 days.</p>`,
    'Delete issue', issue.id);
  editing.version = issue.updated_at;
  formDialog.querySelector('.form-footer [data-action="close-form"]').focus();
}

async function submitIssueDeletion() {
  const deleted = await api(`/api/issues/${editing.id}/deleted`, 'PATCH', { deleted: true, if_updated_at: editing.version });
  formDialog.close();
  if (openedIssue()?.id === deleted.id) {
    replaceRouteParameter('issue');
    replaceRouteParameter('focus');
  }
  if (previewId === deleted.id) previewId = undefined;
  selection.delete(deleted.id);
  await refreshQueueState();
  (visibleIssueLinks()[0] || main.querySelector('[data-action="find-in-view"]') || main).focus({ preventScroll: true });
  toast(`${deleted.identifier} deleted`, () => recoverIssue(deleted));
}

async function recoverIssue(issue) {
  const recovered = await api(`/api/issues/${issue.id}/deleted`, 'PATCH', { deleted: false, if_updated_at: issue.updated_at });
  const origin = currentRoute();
  await refreshQueueState();
  if (origin.page === 'archive/deleted' && origin.issue) location.hash = issueLink(recovered, recovered.archived_at ? 'archive' : 'issues');
  else if (origin.page === 'archive/deleted') (main.querySelector('[data-action="recover-issue"]') || main).focus({ preventScroll: true });
  toast(`${recovered.identifier} recovered`);
}

function planningLifecycleForm(item, action, detail = '') {
  const [verb, kind] = action.split('-');
  const label = `${verb[0].toUpperCase()}${verb.slice(1)} ${kind}`;
  openForm(label, action, `<p>${label} “${escape(item.name)}”?</p>${detail ? `<p class="muted">${detail}</p>` : ''}`, label, item.id);
  editing.version = item.version;
  formDialog.querySelector('.form-footer [data-action="close-form"]').focus();
}

async function changePlanningState(item, action, openRecovered = false) {
  const [verb, kind] = action.split('-');
  const resource = `${kind}s`;
  const archive = verb === 'archive' || verb === 'restore';
  const enable = verb === 'archive' || verb === 'delete';
  const updated = await api(`/api/${resource}/${item.id}/${archive ? 'archive' : 'deleted'}`, 'PATCH',
    { [archive ? 'archived' : 'deleted']: enable, version: item.version });
  if (formDialog.open && editing?.kind === action) formDialog.close();
  const origin = scope;
  await refreshQueueState();
  if (scope === origin) {
    if (verb === 'delete') location.hash = `#archive/${resource}/deleted`;
    else if (openRecovered || verb === 'recover' && context().id === item.id) {
      location.hash = `#${resource}/${encodeURIComponent(item.id)}`;
    } else if (context().page === resource && context().id === item.id) {
      main.querySelector(`[popovertarget="${kind === 'project' ? 'project-lifecycle-actions' : 'initiative-actions'}"]`)?.focus({ preventScroll: true });
    } else if (origin.startsWith(`archive/${resource}`)) {
      (main.querySelector('.deleted-issues button') || main).focus({ preventScroll: true });
    }
  }
  const label = { archive: 'archived', restore: 'restored', delete: 'deleted', recover: 'recovered' }[verb];
  const undo = verb === 'delete' ? () => changePlanningState(updated, `recover-${kind}`, true)
    : verb === 'archive' ? () => changePlanningState(updated, `restore-${kind}`) : undefined;
  toast(`${updated.name} ${label}`, undo);
}

async function changeCycleState(cycle, archived) {
  const updated = await api(`/api/cycles/${cycle.id}/archive`, 'PATCH', { archived, version: cycle.version });
  await refreshQueueState();
  (main.querySelector(`[data-action="${archived ? 'restore-cycle' : 'archive-cycle'}"][data-id="${CSS.escape(cycle.id)}"]`)
    || main.querySelector('.deleted-issues button') || main).focus({ preventScroll: true });
  toast(`${updated.name} ${archived ? 'archived' : 'restored'}`, archived ? () => changeCycleState(updated, false) : undefined);
}

function toggleNotificationRead(id) {
  write(async () => {
    const notification = findInboxNotice(id);
    if (!notification) return;
    await api(`/api/inbox/${id}`, 'PATCH', { read: !notification.read_at });
    await refreshQueueState();
  });
}

async function changeNotificationDismissal(ids, dismissed) {
  await api('/api/inbox/bulk', 'PATCH', { ids, dismissed });
  inboxSelection.clear();
  if (scope === 'inbox') {
    const route = currentRoute();
    const selected = route.notice || openedIssue()?.id;
    if (ids.includes(selected)) {
      replaceRouteParameter('notice');
      replaceRouteParameter('issue');
    }
  }
  await refreshQueueState();
  main.querySelector('[data-queue-tab][aria-pressed="true"]')?.focus({ preventScroll: true });
  const label = ids.length === 1 ? 'Notification' : `${ids.length} notifications`;
  toast(`${label} ${dismissed ? 'dismissed' : 'restored'}`, dismissed ? () => changeNotificationDismissal(ids, false) : undefined);
}

function snoozeNotification(id) {
  const bulk = Array.isArray(id);
  openForm(bulk ? 'Snooze notifications' : 'Snooze notification', bulk ? 'inbox-bulk-snooze' : 'inbox-snooze', snoozeHoursField(), 'Snooze', id);
  formDialog.querySelector('select[name="hours"]').focus();
}

async function openNotificationPreferences() {
  const preferences = await api('/api/notification-preferences');
  const activePause = preferences.pause_until > Date.now() ? localDateTime(preferences.pause_until) : '';
  const quiet = preferences.quiet_hours;
  const digest = preferences.digest;
  openForm('Notification preferences', 'notification-preferences', `<fieldset class="notification-settings"><legend>Receive in Inbox</legend>
    <div class="notification-events">${notificationEvents.map(event => `<label class="setting-check">
      <input type="checkbox" name="notification_event" value="${event.id}" ${preferences.muted.includes(event.id) ? '' : 'checked'}> ${escape(event.name)}
    </label>`).join('')}</div></fieldset>
    <fieldset class="notification-settings"><legend>Pause new notifications</legend>
      ${input('pause_until', 'Deliver after (local time)', activePause, 'datetime-local')}
      <div class="settings-actions notification-pause-actions">
        <button type="button" class="button compact" data-action="notification-pause" data-hours="1">Pause 1 hour</button>
        <button type="button" class="button compact" data-action="notification-pause" data-hours="4">Pause 4 hours</button>
        <button type="button" class="button compact" data-action="notification-pause" data-hours="0">End pause</button>
      </div>
    </fieldset>
    <label class="setting-check"><input type="checkbox" name="quiet_enabled" ${quiet ? 'checked' : ''}> Use daily quiet hours</label>
    <fieldset class="deadline-calendar" data-inbox-quiet-hours ${quiet ? '' : 'hidden disabled'}>
      <legend>Quiet hours</legend>
      <div class="form-grid">${input('quiet_start', 'Start', quiet?.start ?? '22:00', 'time', 'required')}
        ${input('quiet_end', 'End', quiet?.end ?? '08:00', 'time', 'required')}</div>
      ${input('quiet_timezone', 'Time zone', quiet?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, 'text', 'required maxlength="100"')}
      <p class="field-hint">Relay delivers held notifications when quiet hours end.</p>
    </fieldset>
    <label class="setting-check"><input type="checkbox" name="digest_enabled" ${digest ? 'checked' : ''}> Deliver a daily Inbox digest</label>
    <fieldset class="deadline-calendar" data-inbox-digest ${digest ? '' : 'hidden disabled'}>
      <legend>Daily delivery</legend>
      <div class="form-grid">${input('digest_at', 'Delivery time', digest?.at ?? '09:00', 'time', 'required')}
        ${input('digest_timezone', 'Time zone', digest?.timezone ?? quiet?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, 'text', 'required maxlength="100"')}</div>
    </fieldset>`, 'Save preferences');
  editing.preferences = preferences;
  editing.originalPause = activePause;
}

async function submitNotificationPreferences(form) {
  const values = new FormData(form);
  const date = values.get('pause_until');
  let pause = null;
  if (date) {
    if (date === editing.originalPause) pause = editing.preferences.pause_until;
    else {
      pause = Date.parse(date);
      if (!Number.isFinite(pause) || localDateTime(pause) !== date) throw new Error('Choose a valid local date and time.');
    }
  }
  const checked = new Set(values.getAll('notification_event'));
  await api('/api/notification-preferences', 'PATCH', {
    version: editing.preferences.version, muted: notificationEvents.filter(event => !checked.has(event.id)).map(event => event.id),
    pause_until: pause, quiet_hours: values.has('quiet_enabled') ? {
      start: values.get('quiet_start'), end: values.get('quiet_end'), timezone: values.get('quiet_timezone').trim(),
    } : null,
    digest: values.has('digest_enabled') ? { at: values.get('digest_at'), timezone: values.get('digest_timezone').trim() } : null,
  });
  formDialog.close();
  await refreshQueueState();
  toast('Notification preferences saved');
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
  } else if (kind === 'inbox-snooze' || kind === 'inbox-bulk-snooze') {
    const snooze = snoozeInput(values, 'snooze_hours');
    if (kind === 'inbox-bulk-snooze') {
      await api('/api/inbox/bulk', 'PATCH', { ids: id, ...snooze });
      inboxSelection.clear();
    } else await api(`/api/inbox/${id}`, 'PATCH', snooze);
  } else {
    const input = values.get('action') === 'snooze' ? { action: 'snooze', ...snoozeInput(values, 'hours') } : Object.fromEntries(values);
    if (input.priority !== undefined) input.priority = Number(input.priority);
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
  clearTimeout(documentSearchTimer);
  const normalized = query.trim().toLowerCase();
  const actions = [['New issue', 'create-issue', 'C'], ['Inbox', 'go-inbox'], ['All issues', 'go-issues'], ['My issues', 'go-mine'],
    ['Home', 'go-home'], ['Projects', 'go-projects'], ['Documents', 'go-documents'], ['Cycles', 'go-cycles'], ['Saved views', 'go-views'], ['Archive', 'go-archive']];
  if (data.intakeForms.length) actions.push(['Request forms', 'go-intake']);
  actions.push(['Customer requests', 'go-requests']);
  if (data.role !== 'guest') actions.push(['Initiatives', 'go-initiatives'], ['New initiative', 'create-initiative'], ['New document', 'create-document']);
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
  document.querySelector('#search-results').innerHTML = normalized ? issueResults + searchGroups + '<div id="search-document-results"></div>' + shortcuts
    + (issueResults || searchGroups || shortcuts ? '' : `<div id="search-empty">${empty('No matches', 'Search by title, issue ID, description, or comment.')}</div>`) : shortcuts + issueResults;
  if (normalized) documentSearchTimer = setTimeout(async () => {
    try {
      const results = await api(`/api/documents/search?q=${encodeURIComponent(query.trim())}`);
      if (!searchDialog.open || document.querySelector('#workspace-search')?.value !== query || !results.length) return;
      document.querySelector('#search-empty')?.remove();
      document.querySelector('#search-document-results').innerHTML = `<div class="search-group">Documents</div>${results.map(item =>
        `<a class="search-result" href="#documents/${escape(item.id)}">${escape(item.title)}</a>`).join('')}`;
    } catch { /* Other workspace search results remain available. */ }
  }, 160);
}

function currentFavoriteControl() {
  return (issueDialog.open ? issueDialog : main).querySelector('.favorite-toggle:not(.saved-view-actions .favorite-toggle)');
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

async function reloadAfterIssueCreation(issue) {
  try {
    data = await api();
  } catch (error) {
    if (error.status === 401) throw error;
    if (!get('issues', issue.id)) data.issues.unshift(issue);
    liveDirty = true;
  }
}

async function submitEditor(form) {
  const { kind, id, draftId, initiative } = editing;
  const values = new FormData(form);
  const body = Object.fromEntries(values);
  const path = `/api/${kind}s${id ? `/${id}` : ''}`;
  if (kind === 'issue') {
    delete body.create_more;
    addComposerRecurrence(form, body);
    body.priority = Number(body.priority);
    if (!body.template_id) delete body.template_id;
    if (values.has('estimate')) body.estimate = body.estimate === '' ? null : Number(body.estimate);
    body.label_ids = values.getAll('label_ids');
    if (values.has('intake')) body.intake = true;
  }
  if (kind === 'project') {
    body.team_ids = values.getAll('team_ids');
    if (id) body.version = Number(body.version);
    if (initiative) Object.assign(body, { initiative_id: initiative.id, initiative_version: initiative.version });
  }
  if (['cycle', 'initiative'].includes(kind) && id) body.version = Number(body.version);
  if (kind === 'project' || kind === 'initiative') body.priority = Number(body.priority);
  if (kind === 'initiative') {
    body.label_ids = values.getAll('label_ids');
    if (editing.parentId) body.parent_ids = [editing.parentId];
  }
  if (kind === 'view') {
    if (id) body.version = editing.viewVersion;
    const current = context();
    const collection = projectCollection();
    if (editing.viewConfig) body.config = editing.viewConfig;
    else if (editing.catalogScope) {
      const { view_scope: viewScope, view_type: viewType } = body;
      delete body.view_scope;
      delete body.view_type;
      body.config = viewType === 'issues' ? { scope: viewScope, tab: 'all', layout: 'list', filters: {} }
        : { scope: viewScope, display: viewType === 'projects' ? projectDirectorySettings() : initiativeDirectorySettings(), filters: {} };
    } else if (collection) {
      const state = projectDisplay(collection);
      const { status, health, priority, initiative } = state;
      body.config = {
        scope: collection.route, display: projectDirectorySettings({ ...state, layout: collection.timeline ? 'timeline' : state.layout }),
        filters: Object.fromEntries(Object.entries({ status, health, priority, initiative }).filter(([, value]) => value)),
      };
    } else body.config = current.page === 'initiatives' ? { scope: 'initiatives', display: initiativeDisplay(), filters: currentInitiativeFilters() }
      : { scope: current.id ? `${current.page}/${current.id}` : current.page, tab, layout, filters };
  }
  let updated;
  try {
    if (kind === 'issue' && !id && draftId) {
      if (!editing.draftVersion) {
        const saved = await api('/api/drafts', 'POST', { id: draftId, values: draftValues(form) });
        editing.draftVersion = saved.version;
      }
      body.draft_id = draftId;
      body.draft_version = editing.draftVersion;
    }
    updated = await api(path, id ? 'PATCH' : 'POST', body);
  } catch (error) {
    if (kind === 'issue' && draftId && (error.status === 409 || error.status === 404)) form.querySelector('[data-action="save-draft-copy"]').hidden = false;
    throw error;
  }
  if (kind === 'issue' && !id) await reloadAfterIssueCreation(updated);
  else data = await api();
  if (kind === 'issue' && !id && editing.quickIssue && editing.quickIssue === quickIssue) quickIssue = undefined;
  if (kind === 'issue' && draftId) {
    forgetLocalDraft(draftId);
    data.issueDrafts = data.issueDrafts.filter(draft => draft.id !== draftId);
    editing.draftId = undefined;
    editing.draftVersion = undefined;
    form.querySelector('[data-action="save-draft-copy"]').hidden = true;
  }
  if (kind === 'issue' && !id && values.has('create_more')) {
    form.elements.title.value = '';
    resetEditorSource(form.elements.description, '');
    form.querySelector('.editor-upload').hidden = true;
    if (form.elements.repeat_enabled) {
      form.elements.repeat_enabled.checked = false;
      form.querySelector('.composer-recurrence').open = false;
      syncRecurrenceFields(form);
    }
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
  if (kind === 'view' && body.config.scope === 'initiatives') initiativeViewDraft = undefined;
  if (kind === 'view' && projectViewScope(body.config.scope)) projectViewDraft = undefined;
  if (initiative) {
    roadmap.status = '';
    render();
    main.querySelector('[data-action="create-initiative-project"]')?.focus({ preventScroll: true });
    toast('Project created and linked to initiative');
    return;
  }
  if (kind === 'issue') {
    if (!id) location.hash = issueLink(updated);
    else render();
  } else if (scope === `${kind}s/${updated.id}` || ['initiative', 'project'].includes(kind) && context().page === `${kind}s` && context().id === updated.id) {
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
  if (event.target.closest('[data-followup-refresh]') && publicFollowup) {
    showPublicFollowup(publicFollowup.token);
    return;
  }
  const builderControl = event.target.closest('[data-intake-builder]');
  if (builderControl && editing?.kind === 'intake-builder') {
    handleBuilderAction(builderControl);
    return;
  }
  const requestControl = event.target.closest('[data-intake-another], [data-intake-reload]');
  if (requestControl && intakeRequest && activeIntakeRequest(intakeRequest)) {
    if (requestControl.hasAttribute('data-intake-another')) {
      intakeRequest = { key: intakeRequest.key, publicLink: intakeRequest.publicLink, requestId: crypto.randomUUID(),
        followupKey: intakeRequest.publicLink ? crypto.randomUUID() : undefined };
    } else {
      intakeRequest.config = undefined;
      intakeRequest.error = undefined;
      intakeRequest.conflict = false;
    }
    renderIntakeRequest(intakeRequest);
    loadIntakeRequest(intakeRequest);
    return;
  }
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
    const planningRow = event.target.closest('[data-project-row], [data-initiative-row]');
    if (planningRow && !event.target.closest('a, button') && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      const { projectRow, initiativeRow } = planningRow.dataset;
      location.hash = initiativeRow ? `#initiatives/${initiativeRow}` : `#projects/${projectRow}`;
    }
    const sidebarLink = event.target.closest('#sidebar a');
    if (sidebarLink?.closest('#workspace-more')) document.querySelector('#workspace-more:popover-open')?.hidePopover();
    if (mobileNavigation && sidebarLink && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      focusAfterSidebarNavigation = sidebarLink.hash !== location.hash;
      setMobileNavigation(false, !focusAfterSidebarNavigation);
    }
    return;
  }
  const { action, tab: nextTab, layout: nextLayout, queueTab: nextQueueTab } = control.dataset;
  if (nextQueueTab) {
    if (scope === 'inbox' && queueTab !== nextQueueTab) {
      history.pushState(null, '', routeWithParameter('tab', nextQueueTab === 'all' ? null : nextQueueTab));
      updateRoute();
    } else {
      queueTab = nextQueueTab;
      displayQueue();
    }
    document.querySelector(`[data-queue-tab="${nextQueueTab}"]`)?.focus();
    return;
  }
  if (nextTab) {
    if (nextTab === tab) return;
    if (scope === 'mine') {
      history.pushState(null, '', routeWithParameter('tab', nextTab !== 'assigned' ? nextTab : null));
      updateRoute();
    } else {
      tab = nextTab;
      quickIssue = undefined;
      selection.clear();
      selectionAnchor = rangeBase = undefined;
      render();
    }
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
  const rowMenu = control.closest('.queue-menu');
  if (rowMenu && (action.startsWith('notification-') || control.dataset.triageIssue)) {
    rowMenu.hidePopover();
    main.querySelector(`[popovertarget="${rowMenu.id}"]`)?.focus({ preventScroll: true });
  }
  const rowIssueMenu = control.closest('#row-issue-actions');
  if (rowIssueMenu) rowIssueMenu.hidePopover();
  const issue = rowIssueMenu ? get('issues', control.dataset.id) : openedIssue();
  switch (action) {
    case 'team-response-target':
      write(() => openResponseTarget(get('teams', control.dataset.id)));
      break;
    case 'create-customer-account':
    case 'edit-customer-account':
    case 'change-customer-account-lifecycle': {
      const account = customerPage?.directory?.customers.find(item => item.id === control.dataset.id);
      if (action === 'change-customer-account-lifecycle' && account) customerAccountLifecycleForm(account);
      else if (action === 'create-customer-account' || account && !account.archived_at) customerAccountForm(account);
      break;
    }
    case 'manage-customer-request':
      customerRequestForm(customerPage?.item);
      break;
    case 'manage-request-followup':
      requestFollowupForm(customerPage?.item);
      break;
    case 'copy-request-followup': {
      const token = editing?.request?.followup_link;
      if (token) write(async () => {
        await navigator.clipboard.writeText(new URL(followupLink(token), location.href).href);
        toast('Follow-up link copied');
      });
      break;
    }
    case 'filter-customer-account':
      Object.assign(customerFilters, { query: '', team: '', status: '', response: '', resolution: '', account: control.dataset.id });
      location.hash = '#requests';
      break;
    case 'new-intake-form':
    case 'edit-intake-form': {
      const team = get('teams', intakeManagement?.id);
      const form = intakeManagement?.forms?.find(item => item.id === control.dataset.id);
      if (team && (form || action === 'new-intake-form')) intakeBuilderForm(team, form);
      break;
    }
    case 'publish-intake-form':
    case 'unpublish-intake-form':
    case 'archive-intake-form':
    case 'restore-intake-form':
    case 'enable-intake-form-link':
    case 'revoke-intake-form-link': {
      const team = get('teams', intakeManagement?.id);
      const form = intakeManagement?.forms?.find(item => item.id === control.dataset.id);
      if (team && form) intakeLifecycleForm(team, form, action);
      break;
    }
    case 'copy-intake-form':
    case 'copy-intake-form-link': {
      const item = intakeManagement?.forms?.find(item => item.id === control.dataset.id);
      const route = item && (action === 'copy-intake-form' ? intakeFormLink(item.id) : item.link_token && `#request/${item.link_token}`);
      if (route) write(async () => {
        await navigator.clipboard.writeText(new URL(route, location.href).href);
        toast('Request form link copied');
      });
      break;
    }
    case 'close-unsaved-document':
      editing?.autosave?.dispose();
      formDialog.close();
      formDialog.replaceChildren();
      break;
    case 'document-use-latest':
      editing?.autosave?.resolve(true);
      (formDialog.querySelector('.rich-surface:not([hidden]) .rich-content') || formDialog.querySelector('textarea'))?.focus();
      break;
    case 'document-save-my-edits':
      if (editing?.autosave) write(() => editing.autosave.resolve(false), formDialog.querySelector('form'));
      break;
    case 'filter-document-favorites':
      documentDisplay.favorites = !documentDisplay.favorites;
      control.setAttribute('aria-pressed', String(documentDisplay.favorites));
      control.textContent = documentDisplay.favorites ? '★' : '☆';
      updateDocumentResults();
      break;
    case 'create-document': {
      const current = context();
      const index = current.page === 'documents' && !current.id || current.page === 'team' && current.section === 'documents';
      const state = index ? currentDocumentDirectory() : null;
      if (searchDialog.open) searchDialog.close();
      documentForm(null, control.dataset.documentScope || state?.kind, control.dataset.id || state?.location);
      break;
    }
    case 'create-subdocument': {
      const parent = get('documents', control.dataset.id);
      if (parent?.can_edit) documentForm(null, null, null, parent);
      break;
    }
    case 'recover-document': {
      const item = get('deletedDocuments', control.dataset.id);
      if (item) write(() => changeDocumentState(item, 'recover'));
      break;
    }
    case 'revoke-document-access': {
      const item = get('documents', editing?.id);
      if (!item) break;
      write(async () => {
        await api(`/api/documents/${item.id}/access`, 'PATCH', { person_id: control.dataset.id, version: editing.version, role: null });
        await refreshQueueState();
        await documentShareForm(item);
      }, formDialog.querySelector('form'));
      break;
    }
    case 'edit-document':
    case 'copy-document':
    case 'move-document':
    case 'share-document':
    case 'document-history':
    case 'export-document':
    case 'publish-document':
    case 'comment-document':
    case 'edit-document-comment':
    case 'delete-document-comment':
    case 'archive-document':
    case 'restore-document':
    case 'delete-document': {
      const current = context();
      const item = get('documents', control.dataset.id) || (current.page === 'documents' ? current.item : null);
      if (!item) break;
      main.querySelector('#document-actions:popover-open')?.hidePopover();
      if (action === 'edit-document') documentForm(item);
      if (action === 'move-document') documentMoveForm(item);
      if (action === 'share-document') write(() => documentShareForm(item));
      if (action === 'document-history') write(() => documentHistoryForm(item));
      if (action === 'export-document') exportDocument(item);
      if (action === 'publish-document') write(async () => {
        await api(`/api/documents/${item.id}`, 'PATCH', { publish: true, version: item.version });
        await refreshQueueState();
        toast('Document published');
      });
      if (action === 'copy-document') write(async () => {
        const link = new URL(`#documents/${item.id}`, location.href);
        await navigator.clipboard.writeText(link.href);
        toast('Document link copied');
      });
      if (action === 'comment-document') documentCommentForm(item);
      if (['edit-document-comment', 'delete-document-comment'].includes(action)) {
        const comment = documentLoad?.detail?.comments.find(entry => entry.id === control.dataset.id);
        if (comment) documentCommentForm(item, comment, action === 'delete-document-comment');
      }
      if (action === 'archive-document' || action === 'restore-document') write(() => changeDocumentState(item, action.split('-')[0]));
      if (action === 'delete-document') {
        openForm('Delete document', 'document-delete', `<p>Delete “${escape(item.title)}”?</p>
          <p class="muted">This document and its subpages will be hidden. Recover them from Recently deleted within 30 days.</p>`, 'Delete document', item.id);
        editing.version = item.version;
        formDialog.querySelector('.form-footer [data-action="close-form"]').focus();
      }
      break;
    }
    case 'open-row-issue-actions':
      openRowIssueActions(control);
      break;
    case 'row-preview-issue':
      if (issue) {
        previewId = issue.id;
        renderPreview();
        main.querySelector('#preview-title')?.focus({ preventScroll: true });
      }
      break;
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
    case 'edit-template':
    case 'duplicate-template': {
      const template = get('issueTemplates', control.dataset.id);
      if (template) templateEditor(get('teams', template.team_id), template, action === 'duplicate-template');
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
      if (mobileNavQuery.matches) setMobileNavigation(!mobileNavigation, true);
      break;
    }
    case 'close-nav': setMobileNavigation(false, true); break;
    case 'search':
    case 'workspace-search':
      if (mobileNavigation) setMobileNavigation(false, true);
      search();
      break;
    case 'sidebar-create':
      if (mobileNavigation) setMobileNavigation(false, true);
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
    case 'notification-preferences':
      document.querySelector('#inbox-options:popover-open')?.hidePopover();
      write(openNotificationPreferences);
      break;
    case 'notification-pause': {
      const hours = Number(control.dataset.hours);
      control.form.elements.pause_until.value = hours ? localDateTime(Date.now() + hours * 3_600_000) : '';
      break;
    }
    case 'close-search': searchDialog.close(); break;
    case 'close-issue': closeIssue(); break;
    case 'close-inbox-preview': closeInboxPreview(); break;
    case 'step-issue-detail': stepIssueDetail(Number(control.dataset.step)); break;
    case 'close-triage-preview': closeTriagePreview(); break;
    case 'expand-issue':
      detailExpanded = !detailExpanded;
      issueDialog.classList.toggle('issue-expanded', detailExpanded);
      control.textContent = detailExpanded ? 'Exit focus' : 'Focus view';
      control.setAttribute('aria-pressed', String(detailExpanded));
      break;
    case 'move-issue': moveIssueForm(issue); break;
    case 'link-duplicate': duplicateForm(issue, false); break;
    case 'unlink-duplicate': duplicateForm(issue, true); break;
    case 'move-selected-issues': moveSelectedIssuesForm(); break;
    case 'toggle-group': {
      const key = JSON.stringify([scope, issueGrouping(), control.dataset.key]);
      if (collapsedGroups.has(key)) collapsedGroups.delete(key);
      else collapsedGroups.add(key);
      try { localStorage.setItem(groupStorageKey(), JSON.stringify([...collapsedGroups])); } catch { /* Keep the current group state if browser storage is unavailable. */ }
      renderResults();
      [...document.querySelectorAll('[data-action="toggle-group"]')].find(button => button.dataset.key === control.dataset.key)?.focus();
      break;
    }
    case 'add-to-group': issueForm(null, null, control.dataset.key); break;
    case 'quick-add-issue': startQuickIssue(control.dataset.key); break;
    case 'cancel-quick-issue': cancelQuickIssue(); break;
    case 'expand-quick-issue': {
      const form = main.querySelector('#quick-issue-form');
      if (!form || !quickIssue || writePending) break;
      issueForm(null, null, quickIssue.key, false, null, { team_id: form.elements.team_id.value, title: form.elements.title.value });
      editing.quickIssue = quickIssue;
      break;
    }
    case 'close-form': dismissForm(); break;
    case 'new-recurring-issue':
      if (context().item && data.role !== 'guest') issueForm(null, null, null, false, null, { team_id: context().item.id, repeat: true });
      break;
    case 'configure-recurrence': {
      const source = control.dataset.id ? get('issues', control.dataset.id) : issue;
      if (source) {
        issueDialog.querySelector('#issue-actions:popover-open')?.hidePopover();
        recurrenceForm(source);
      }
      break;
    }
    case 'preview-recurrence': showRecurrencePreview(control.form, control); break;
    case 'toggle-recurrence': {
      const source = get('issues', editing?.id);
      if (source) write(() => submitRecurrenceChange({ paused: !recurrenceFor(source).paused }), control.form);
      break;
    }
    case 'remove-recurrence': {
      const source = get('issues', editing?.id);
      const version = editing.version;
      if (source) {
        openForm('Remove schedule', 'remove-recurrence', `<p>Remove the recurring schedule for ${escape(source.identifier)}?</p>
          <p class="muted">Issues already created by this schedule stay in the workspace.</p>`, 'Remove schedule', source.id);
        editing.version = version;
      }
      break;
    }
    case 'react-comment':
      if (issue) write(() => changeCommentReaction(issue, control.dataset.id, control.dataset.emoji, control.getAttribute('aria-pressed') !== 'true'));
      break;
    case 'react-document-comment': {
      const { page, item } = context();
      if (page === 'documents' && item) write(() => changeDocumentCommentReaction(item.id, control.dataset.id, control.dataset.emoji,
        control.getAttribute('aria-pressed') !== 'true'));
      break;
    }
    case 'edit-comment':
    case 'delete-comment':
    case 'comment-history': {
      const entry = data.activity.find(item => String(item.id) === control.dataset.id && item.issue_id === issue?.id && item.actor_id === data.viewer);
      if (!entry) break;
      const menu = control.closest('.comment-menu');
      menu.hidePopover();
      issueDialog.querySelector(`[popovertarget="${menu.id}"]`)?.focus({ preventScroll: true });
      if (action === 'comment-history') write(() => showCommentHistory(issue, entry));
      else commentForm(issue, entry, action === 'delete-comment');
      break;
    }
    case 'use-comment-version': {
      if (editing?.kind !== 'comment-history' || issue?.id !== editing.id) break;
      const version = editing.versions.find(item => String(item.revision) === control.dataset.revision);
      if (version) commentForm(issue, { id: editing.commentId, body: version.body, revision: editing.revision });
      break;
    }
    case 'save-issue-draft': saveIssueDraft(); break;
    case 'save-draft-copy': saveIssueDraft(true); break;
    case 'open-draft': write(() => openSavedDraft(control.dataset.id)); break;
    case 'remove-draft': {
      const saved = drafts().find(draft => draft.id === control.dataset.id);
      if (saved) {
        openForm('Delete draft', 'remove-draft', `<p>Delete the draft “${escape(saved.title || 'Untitled issue')}”?</p>`, 'Delete draft', saved.id);
        editing.draftVersion = saved.version;
      }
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
    case 'team-triage-routing':
      write(() => openTriageRouting(get('teams', control.dataset.id)));
      break;
    case 'triage-coverage':
      write(() => openTriageCoverage(get('teams', control.dataset.id)));
      break;
    case 'add-triage-rule':
    case 'move-triage-rule':
    case 'remove-triage-rule':
      changeTriageRule(action, control);
      break;
    case 'preview-triage-rule':
      write(() => submitTriageRouting(control.form, true), control.form);
      break;
    case 'move-coverage-reviewer':
    case 'add-coverage-exception':
    case 'remove-coverage-exception':
      changeCoverage(action, control);
      break;
    case 'team-rollover': {
      const team = settings?.teams.find(team => team.id === control.dataset.id);
      if (team) rolloverSettingsForm(team);
      break;
    }
    case 'team-issue-rules': {
      const team = get('teams', control.dataset.id);
      if (team) write(() => issueRulesForm(team));
      break;
    }
    case 'preview-issue-rules': showIssueRuleImpact(control.form, control); break;
    case 'team-estimates': {
      const team = get('teams', control.dataset.id);
      if (team) estimateSettingsForm(team);
      break;
    }
    case 'new-milestone': milestoneForm(); break;
    case 'new-project-update': projectUpdateForm(); break;
    case 'project-update-reminders':
      write(() => openProjectCadence(context().item));
      break;
    case 'preview-project-cadence':
      write(() => submitProjectCadence(control.form, true), control.form);
      break;
    case 'follow-project-updates':
      write(async () => {
        const id = control.dataset.id;
        const subscribed = !data.projectSubscriptions.includes(id);
        await api(`/api/projects/${id}/subscription`, 'PATCH', { subscribed });
        await refreshQueueState();
        main.querySelector('[data-action="follow-project-updates"]')?.focus();
        toast(subscribed ? 'Following project updates' : 'Unfollowed project updates');
      });
      break;
    case 'copy-project-update': {
      const update = get('projectUpdates', control.dataset.id);
      if (update) write(async () => {
        await navigator.clipboard.writeText(new URL(projectUpdateLink(update), location.href).href);
        toast('Update link copied');
      });
      break;
    }
    case 'remove-project-update': {
      const update = get('projectUpdates', control.dataset.id);
      if (update) openForm('Remove project update', 'remove-project-update', `<p>Remove this update from project activity and subscribers’ Inbox?</p>
        <input name="if_updated_at" type="hidden" value="${escape(update.updated_at)}">`, 'Remove update', update.id);
      break;
    }
    case 'edit-project-update': {
      const update = data.projectUpdates.find(entry => entry.id === control.dataset.id);
      if (update) projectUpdateForm(update);
      break;
    }
    case 'add-project-resource':
    case 'add-initiative-resource':
      resourceLinkForm(action.includes('initiative') ? 'initiative' : 'project', context().item);
      break;
    case 'add-home-resource': homeResourceForm(); break;
    case 'edit-home-resource':
    case 'remove-home-resource': {
      const resource = get('homeResources', control.dataset.id);
      if (resource) {
        control.closest(':popover-open')?.hidePopover();
        homeResourceForm(resource, action === 'remove-home-resource');
      }
      break;
    }
    case 'toggle-home-pin': {
      const resource = get('homeResources', control.dataset.id);
      if (resource) write(async () => {
        await api(homeResourcePath(resource.team_id, resource.id), 'PATCH', { pinned: !resource.pinned, if_updated_at: resource.updated_at });
        await refreshQueueState();
        main.querySelector(`[data-action="toggle-home-pin"][data-id="${resource.id}"]`)?.focus({ preventScroll: true });
        toast(resource.pinned ? 'Resource unpinned' : 'Resource pinned');
      });
      break;
    }
    case 'edit-project-resource':
    case 'remove-project-resource':
    case 'edit-initiative-resource':
    case 'remove-initiative-resource': {
      const kind = action.includes('initiative') ? 'initiative' : 'project';
      const resource = get(kind + 'Resources', control.dataset.id);
      if (resource) resourceLinkForm(kind, context().item, resource, action.startsWith('remove-'));
      break;
    }
    case 'edit-milestone': milestoneForm(get('milestones', control.dataset.id)); break;
    case 'remove-milestone': {
      const milestone = get('milestones', control.dataset.id);
      if (milestone) openForm('Remove milestone', 'remove-milestone', `<p>Remove ${escape(milestone.name)}? Its issues will stay in the project.</p>`, 'Remove milestone', milestone.id);
      break;
    }
    case 'triage-accept':
    case 'triage-decline':
    case 'triage-duplicate':
    case 'triage-snooze':
    case 'triage-unsnooze':
      reviewTriageIssue(control.dataset.triageIssue ? get('issues', control.dataset.triageIssue) : issue, action.slice('triage-'.length));
      break;
    case 'review-triage-suggestion':
      triageForm(get('issues', control.dataset.id), 'duplicate', get('issues', control.dataset.candidate));
      break;
    case 'claim-triage':
      write(async () => {
        await api(`/api/issues/${control.dataset.id}/triage`, 'PATCH', { action: 'claim' });
        await refreshQueueState();
        const preview = main.querySelector('#triage-issue-title');
        (issueDialog.open ? issueDialog.querySelector('[data-action="triage-accept"]') : preview)?.focus({ preventScroll: true });
        toast('Request assigned to you');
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
        const notification = findInboxNotice(id);
        const target = notification && inboxResource(notification);
        if (!target) return;
        if (!notification.read_at) {
          await api(`/api/inbox/${id}`, 'PATCH', { read: true });
          data = await api();
        }
        if (currentRoute().page !== 'inbox') return;
        if (notification.issue_id) rememberIssue(target);
        focusInboxTitle = true;
        const destination = notification.id ? `#inbox?notice=${encodeURIComponent(id)}` : issueLink(target, 'inbox');
        if (location.hash === destination) render();
        else location.hash = destination;
      });
      break;
    case 'notification-read':
      toggleNotificationRead(control.dataset.id);
      break;
    case 'notification-dismiss':
    case 'notification-restore':
      write(() => changeNotificationDismissal([control.dataset.id], action === 'notification-dismiss'));
      break;
    case 'notification-snooze':
      snoozeNotification(control.dataset.id);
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
    case 'inbox-order':
      inboxOldestFirst = !inboxOldestFirst;
      localStorage.setItem('relay-inbox-order', inboxOldestFirst ? 'oldest' : 'newest');
      control.setAttribute('aria-pressed', String(inboxOldestFirst));
      control.closest('[popover]').hidePopover();
      displayQueue();
      main.querySelector('[popovertarget="inbox-options"]').focus();
      break;
    case 'inbox-list-only':
      inboxListOnly = !inboxListOnly;
      localStorage.setItem('relay-inbox-list-only', String(inboxListOnly));
      control.setAttribute('aria-pressed', String(inboxListOnly));
      control.closest('[popover]').hidePopover();
      main.querySelector('.inbox-split').classList.toggle('inbox-list-only', inboxListOnly);
      if (inboxListOnly && (currentRoute().issue || currentRoute().notice)) closeInboxPreview();
      else main.querySelector('[popovertarget="inbox-options"]').focus();
      break;
    case 'inbox-select-all': {
      const checks = [...main.querySelectorAll('[data-inbox-check]')].slice(0, 500);
      if (inboxSelection.size === checks.length) inboxSelection.clear();
      else for (const check of checks) {
        if (inboxSelection.size >= 500) break;
        inboxSelection.add(check.dataset.inboxCheck);
      }
      renderInboxSelection();
      main.querySelector('[data-action="inbox-select-all"]').focus();
      break;
    }
    case 'inbox-bulk-dismiss':
    case 'inbox-bulk-restore':
      if (inboxSelection.size) write(() => changeNotificationDismissal([...inboxSelection], action === 'inbox-bulk-dismiss'));
      break;
    case 'inbox-bulk-read':
    case 'inbox-bulk-unread':
    case 'inbox-bulk-snooze': {
      const ids = [...inboxSelection];
      if (!ids.length) break;
      if (action === 'inbox-bulk-snooze' && queueTab !== 'snoozed') {
        snoozeNotification(ids);
        break;
      }
      write(async () => {
        const change = action === 'inbox-bulk-snooze' ? { snooze_hours: null } : { read: action === 'inbox-bulk-read' };
        await api('/api/inbox/bulk', 'PATCH', { ids, ...change });
        inboxSelection.clear();
        await refreshQueueState();
      });
      break;
    }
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
      if (currentRoute().milestone) replaceRouteParameter('milestone');
      document.querySelector('#issue-query').value = '';
      document.querySelectorAll('#property-filters select').forEach(select => { select.value = ''; });
      renderResults();
      break;
    }
    case 'remove-filter': {
      const key = control.dataset.key;
      filters[key] = '';
      if (key === 'milestone' && currentRoute().milestone) replaceRouteParameter('milestone');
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
    case 'create-initiative-project': {
      const initiative = context().item;
      if (initiative?.can_manage && !initiative.archived_at && data.teams.length) projectForm(null, undefined, initiative);
      break;
    }
    case 'create-initiative':
      if (searchDialog.open) searchDialog.close();
      initiativeForm();
      break;
    case 'new-child-initiative': {
      const parent = context().item;
      if (parent?.can_manage && !parent.archived_at) initiativeForm(null, parent);
      break;
    }
    case 'manage-initiative-parents':
    case 'manage-initiative-children': {
      const item = context().item;
      if (item?.can_manage && !item.archived_at) initiativeHierarchyForm(item, action.endsWith('-parents') ? 'parents' : 'children');
      break;
    }
    case 'toggle-initiative-children': {
      const collapsed = collapsedInitiatives();
      const id = control.dataset.id;
      if (collapsed.has(id)) collapsed.delete(id);
      else collapsed.add(id);
      localStorage.setItem(initiativeCollapseKey(), JSON.stringify([...collapsed]));
      render();
      main.querySelector(`[data-action="toggle-initiative-children"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'edit-initiative':
      if (context().item?.can_manage && !context().item.archived_at) {
        initiativeForm(context().item);
        if (control.dataset.field === 'labels') formDialog.querySelector('#initiative-label-field input')?.focus();
      }
      break;
    case 'edit-initiative-summary': editInitiativeSummary(context().item); break;
    case 'cancel-initiative-summary': closeInitiativeSummary(); break;
    case 'copy-initiative':
      write(async () => {
        await navigator.clipboard.writeText(location.href);
        toast('Initiative link copied');
      });
      break;
    case 'manage-initiative-projects': initiativeProjectsForm(context().item); break;
    case 'revise-initiative-projects': {
      const form = control.form;
      form.querySelector('#initiative-project-review').hidden = true;
      form.querySelector('#initiative-project-picker').hidden = false;
      form.querySelector('button[type="submit"]').textContent = 'Save projects';
      form.elements.initiative_project_query.focus();
      break;
    }
    case 'post-initiative-update': if (context().item) initiativeUpdateForm(context().item); break;
    case 'follow-initiative-updates':
      write(async () => {
        const id = control.dataset.id;
        const subscribed = !data.initiativeSubscriptions.includes(id);
        await api(`/api/initiatives/${id}/subscription`, 'PATCH', { subscribed });
        await refreshQueueState();
        main.querySelector('[data-action="follow-initiative-updates"]')?.focus();
        toast(subscribed ? 'Following initiative updates' : 'Unfollowed initiative updates');
      });
      break;
    case 'copy-initiative-update':
    case 'edit-initiative-update':
    case 'remove-initiative-update': {
      const update = data.initiativeActivity.find(entry => entry.update_key === control.dataset.id);
      if (!update) break;
      if (action === 'copy-initiative-update') write(async () => {
        await navigator.clipboard.writeText(new URL(initiativeUpdateLink(update), location.href).href);
        toast('Update link copied');
      });
      else initiativeUpdateForm(context().item, update, action === 'remove-initiative-update');
      break;
    }
    case 'filter-initiatives':
      saveInitiativeDisplay({ tab: control.dataset.value });
      render();
      main.querySelector('[data-action="filter-initiatives"][aria-pressed="true"]')?.focus({ preventScroll: true });
      break;
    case 'toggle-initiative-preview':
      if (initiativePreviewId) closeInitiativePreview();
      else {
        initiativePreviewOrigin = undefined;
        showInitiativePreview(main.querySelector('[data-initiative-row]')?.dataset.initiativeRow);
      }
      break;
    case 'preview-initiative':
      if (control.matches('.initiative-row-preview')) {
        if (control.dataset.id === initiativePreviewId) { closeInitiativePreview(); break; }
        initiativePreviewOrigin = control.dataset.id;
      }
      showInitiativePreview(control.dataset.id);
      break;
    case 'close-initiative-preview': closeInitiativePreview(); break;
    case 'sort-initiatives': {
      const state = initiativeDisplay();
      const order = control.dataset.sort;
      saveInitiativeDisplay({ order, descending: state.order === order && !state.descending });
      render();
      main.querySelector(`[data-action="sort-initiatives"][data-sort="${CSS.escape(order)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'clear-initiative-filters':
      if (activeInitiativeView()) activeInitiativeView().filters = {};
      else initiativeFilters = {};
      render();
      main.querySelector('[popovertarget="initiative-filters"]')?.focus({ preventScroll: true });
      break;
    case 'sort-projects': {
      const state = projectDisplay(projectCollection());
      const key = control.dataset.sort;
      state.descending = state.sort === key ? !state.descending : false;
      state.sort = key;
      render();
      main.querySelector(`[data-sort="${key}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'set-saved-project-layout': {
      const collection = projectCollection();
      if (!collection?.view) break;
      projectDisplay(collection).layout = control.dataset.value;
      render();
      main.querySelector('[data-action="set-saved-project-layout"][aria-pressed="true"]')?.focus();
      break;
    }
    case 'clear-project-filters': {
      const state = projectDisplay(projectCollection());
      for (const key of ['status', 'health', 'priority', 'initiative']) state[key] = '';
      render();
      main.querySelector('[popovertarget="project-filters"]')?.focus();
      break;
    }
    case 'roadmap-today': {
      const collection = projectCollection();
      const state = collection ? projectDisplay(collection) : roadmap;
      if (state.pivot !== todayDay()) { state.pivot = todayDay(); render(); }
      else {
        const viewport = main.querySelector('.roadmap-viewport');
        if (viewport) positionRoadmap(viewport);
      }
      main.querySelector('[data-action="roadmap-today"]')?.focus({ preventScroll: true });
      break;
    }
    case 'roadmap-shift': {
      const { step } = control.dataset;
      const collection = projectCollection();
      const state = collection ? projectDisplay(collection) : roadmap;
      state.pivot += Number(step) * roadmapScales[state.zoom][2];
      render();
      main.querySelector(`[data-action="roadmap-shift"][data-step="${step}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'create-cycle': cycleForm(); break;
    case 'edit-project': projectForm(context().item, control.dataset.field); break;
    case 'archive-project':
    case 'restore-project':
    case 'delete-project':
    case 'archive-initiative':
    case 'restore-initiative':
    case 'delete-initiative': {
      const [verb, kind] = action.split('-');
      const item = get(`${kind}s`, control.dataset.id);
      if (!item?.can_manage) break;
      main.querySelector('#project-lifecycle-actions:popover-open, #initiative-actions:popover-open')?.hidePopover();
      if (verb === 'delete') {
        const retained = kind === 'project' ? 'Its issues stay in the workspace.' : 'Its projects stay in the workspace.';
        planningLifecycleForm(item, action, `${retained} Documents in this ${kind} will be deleted with it. Recover them together from Recently deleted within 30 days.`);
      } else if (action === 'archive-initiative') planningLifecycleForm(item, action);
      else write(() => changePlanningState(item, action));
      break;
    }
    case 'recover-project':
    case 'recover-initiative': {
      const items = action === 'recover-project' ? data.deletedProjects : data.deletedInitiatives;
      const item = items.find(entry => entry.id === control.dataset.id);
      if (item) write(() => changePlanningState(item, action));
      break;
    }
    case 'project-properties': {
      showProjectProperties = !showProjectProperties;
      document.querySelector('#project-properties').hidden = !showProjectProperties;
      control.setAttribute('aria-expanded', String(showProjectProperties));
      break;
    }
    case 'edit-roadmap-dates': roadmapDatesForm(get('projects', control.dataset.id)); break;
    case 'add-project-dependency': projectDependencyForm(context().item); break;
    case 'view-project-dependency': viewProjectDependency(get('projects', control.dataset.id), get('projects', control.dataset.target)); break;
    case 'edit-cycle': cycleForm(context().item); break;
    case 'archive-cycle':
    case 'restore-cycle': {
      const cycle = get('cycles', control.dataset.id);
      if (cycle) write(() => changeCycleState(cycle, action === 'archive-cycle'));
      break;
    }
    case 'copy-issue':
      if (issue) write(async () => {
        await navigator.clipboard.writeText(new URL(issueLink(issue, rowIssueMenu && issue.archived_at ? 'archive' : 'issues'), location.href).href);
        document.querySelector('#issue-actions:popover-open')?.hidePopover();
        toast('Issue link copied');
      });
      break;
    case 'copy-issue-id':
      if (issue) write(async () => {
        await navigator.clipboard.writeText(issue.identifier);
        toast(`${issue.identifier} copied`);
      });
      break;
    case 'create-child': if (issue) issueForm(null, issue); break;
    case 'add-existing-child': existingChildForm(issue); break;
    case 'unlink-parent': {
      const child = get('issues', control.dataset.id);
      if (child?.parent_id && !child.archived_at) write(() => changeIssueParent(child, null));
      break;
    }
    case 'add-relation': relationForm(issue); break;
    case 'remove-relation':
      if (issue) write(() => changeRelation(issue.id, 'DELETE', {}, control.dataset.id));
      break;
    case 'edit-issue': if (issue) issueForm(issue); break;
    case 'edit-title': inlineIssueForm(issue, 'title'); break;
    case 'edit-description': inlineIssueForm(issue, 'description'); break;
    case 'cancel-inline': if (issue) renderDetail(issue.identifier); refreshLive(); break;
    case 'save-view':
      document.querySelector('#display-options:popover-open, #planning-view-menu:popover-open')?.hidePopover();
      viewForm();
      break;
    case 'create-view': catalogViewForm(control.dataset.scope); break;
    case 'share-view': {
      const view = control.dataset.id ? get('views', control.dataset.id) : savedView();
      control.closest(':popover-open')?.hidePopover();
      if (view) viewAccessForm(view);
      break;
    }
    case 'copy-view-link': {
      const view = get('views', control.dataset.id);
      if (view) write(async () => {
        await navigator.clipboard.writeText(viewLink(view));
        toast('View link copied');
      });
      break;
    }
    case 'sort-view-catalog': {
      const catalog = viewCatalogSettings();
      const sort = control.dataset.sort;
      localStorage.setItem(viewCatalogKey(), JSON.stringify({ ...catalog, sort, descending: catalog.sort === sort && !catalog.descending }));
      render();
      main.querySelector(`[data-action="sort-view-catalog"][data-sort="${CSS.escape(sort)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'duplicate-catalog-view': {
      const source = get('views', control.dataset.id);
      control.closest(':popover-open')?.hidePopover();
      if (source) viewForm(true, source);
      break;
    }
    case 'duplicate-planning-view':
      document.querySelector('#planning-view-menu:popover-open')?.hidePopover();
      viewForm(true);
      break;
    case 'reset-planning-view':
      initiativeViewDraft = undefined;
      projectViewDraft = undefined;
      render();
      main.querySelector('[popovertarget="planning-view-menu"]')?.focus();
      break;
    case 'delete-view': {
      const view = control.dataset.id ? get('views', control.dataset.id) : savedView();
      if (!view?.can_manage) break;
      control.closest(':popover-open')?.hidePopover();
      openForm('Remove saved view', 'remove-view', `<p>Remove ${escape(view.name)} from saved views?</p>`, 'Remove view', view.id);
      editing.fromCatalog = Boolean(control.dataset.id);
      editing.viewVersion = view.version;
      break;
    }
    case 'archive-issue':
      if (!issue) break;
      if (rowIssueMenu) write(() => archiveRowIssue(issue));
      else write(async () => {
        await api(`/api/issues/${issue.id}/archive`, 'PATCH', { archived: !issue.archived_at });
        data = await api();
        render();
        toast(`${issue.identifier} ${issue.archived_at ? 'restored' : 'archived'}`);
      });
      break;
    case 'delete-issue':
      if (issue) {
        issueDialog.querySelector('#issue-actions:popover-open')?.hidePopover();
        issueDialog.querySelector('[popovertarget="issue-actions"]')?.focus({ preventScroll: true });
        if (rowIssueMenu) rowActionTrigger(issue.id)?.focus({ preventScroll: true });
        deleteIssueForm(issue);
      }
      break;
    case 'recover-issue': {
      const deleted = findDeletedIssue(control.dataset.id);
      if (deleted) write(() => recoverIssue(deleted));
      break;
    }
  }
});

document.addEventListener('input', event => {
  if (event.target.name === 'initiative_hierarchy_query') {
    const query = event.target.value.trim().toLowerCase();
    for (const label of event.target.form.querySelectorAll('.checklist label')) label.hidden = !label.textContent.toLowerCase().includes(query);
  }
  if (event.target.name === 'initiative_project_query') {
    const { form, value } = event.target;
    const query = value.trim().toLowerCase();
    let matches = false;
    for (const group of form.querySelectorAll('#initiative-project-picker .checklist')) {
      const labels = [...group.querySelectorAll('label')];
      for (const label of labels) label.hidden = !label.textContent.toLowerCase().includes(query);
      group.hidden = labels.every(label => label.hidden);
      matches ||= !group.hidden;
    }
    form.querySelector('#initiative-project-no-matches').hidden = matches;
  }
  if (event.target.form?.id === 'customer-message-form') newMessageDraft(event.target.value);
  if (event.target.dataset.requestFilter === 'query') {
    customerFilters.query = event.target.value;
    refreshCustomerRows();
  }
  if (event.target.name === 'tracking_query' && editing?.kind === 'customer-request') {
    const input = event.target;
    const select = input.form.elements.issue_id;
    select.innerHTML = trackingIssueOptions(editing.candidates, input.value, select.value, editing.request.linked_issue);
  }
  if (event.target.form?.id === 'intake-response' && intakeRequest?.config) {
    intakeRequest.values = syncResponseFields(event.target.form, intakeRequest.config);
  }
  if (event.target.form?.id === 'editor-form' && editing?.kind === 'intake-builder') {
    const form = event.target.form;
    if (event.target.closest('[data-intake-builder-preview]')) syncResponseFields(form.querySelector('[data-intake-builder-preview]'), readIntakeBuilder(form));
    else if (event.target.name !== 'builder-type' && event.target.name !== 'builder-condition') updateIntakeBuilderPreview(form);
  }
  if (event.target.form && event.target.name.startsWith('rule_')) updateIssueRuleFields(event.target.form);
  if (event.target.form?.id === 'editor-form' && formDialog.classList.contains('issue-composer')) updateDraftResume(event.target.form);
  if (event.target.form?.id === 'editor-form' && editing?.kind === 'issue-template') {
    const { name, value } = event.target;
    if (name === 'title' || name === 'description') {
      const preview = formDialog.querySelector(`[data-template-preview="${name}"]`);
      if (name === 'description') preview.innerHTML = renderMarkdown(value.trim() || 'No description');
      else preview.textContent = value.trim() || 'Untitled issue';
    }
  }
  if (quickIssue && event.target.form?.id === 'quick-issue-form' && event.target.name === 'title') quickIssue.title = event.target.value;
  if (event.target.id === 'queue-query') {
    queueQuery = event.target.value;
    displayQueue();
  }
  if (event.target.id === 'issue-query') {
    filters.query = event.target.value;
    renderResults();
  }
  if (event.target.id === 'workspace-search') searchResults(event.target.value);
  if (event.target.id === 'document-query') {
    documentDisplay.query = event.target.value;
    updateDocumentResults();
  }
  if (event.target.id === 'relation-query') updateRelationPicker(event.target.value);
});

document.addEventListener('change', event => {
  if (event.target.form?.id === 'editor-form' && editing?.kind === 'project-cadence') {
    const form = event.target.form;
    if (event.target.name === 'cadence_enabled') {
      const fields = form.querySelector('[data-project-cadence]');
      fields.hidden = fields.disabled = !event.target.checked;
    }
    form.querySelector('[data-project-cadence-preview]').replaceChildren();
  }
  if (event.target.form?.id === 'editor-form' && editing?.kind === 'notification-preferences') {
    const selector = { quiet_enabled: '[data-inbox-quiet-hours]', digest_enabled: '[data-inbox-digest]' }[event.target.name];
    const fields = selector && event.target.form.querySelector(selector);
    if (fields) fields.hidden = fields.disabled = !event.target.checked;
  }
  if (event.target.form?.id === 'editor-form' && editing?.kind === 'triage-routing') {
    const { name, value, form } = event.target;
    if (name === 'source') event.target.closest('[data-routing-rule]').querySelector('[name="form_id"]').disabled = value === 'issue';
    if (name === 'sample_source') form.elements.sample_form.disabled = value === 'issue';
    if (name === 'rotation_type' || name === 'reviewer_ids') updateCoverageControls(event.target.closest('[data-routing-rule]'));
    form.querySelector('[data-routing-preview-result]').textContent = '';
  }
  if (event.target.form?.id === 'editor-form' && editing?.kind === 'response-target' && event.target.name === 'deadline_clock') {
    const calendar = event.target.form.querySelector('[data-deadline-calendar]');
    calendar.hidden = calendar.disabled = event.target.value !== 'business';
  }
  const requestFilter = event.target.dataset.requestFilter;
  if (requestFilter && requestFilter !== 'query') {
    customerFilters[requestFilter] = event.target.value;
    refreshCustomerRows();
  }
  if (event.target.form?.id === 'intake-response' && intakeRequest?.config) {
    intakeRequest.values = syncResponseFields(event.target.form, intakeRequest.config);
  }
  if (event.target.form?.id === 'editor-form' && editing?.kind === 'intake-builder' && ['builder-type', 'builder-condition', 'builder-options'].includes(event.target.name)) {
    const form = event.target.form;
    const row = event.target.closest('[data-builder-id]');
    const selected = event.target.name;
    const fields = readIntakeBuilder(form).fields;
    if (row && fields.length) {
      rebuildIntakeFields(form, fields);
      form.querySelector(`[data-builder-id="${row.dataset.builderId}"] [name="${selected}"]`)?.focus();
    }
  }
  if (event.target.form && event.target.name.startsWith('rule_')) updateIssueRuleFields(event.target.form);
  if (event.target.form && event.target.name.startsWith('repeat_')) syncRecurrenceFields(event.target.form);
  if (event.target.matches('[data-archive-team]')) {
    replaceRouteParameter('team', event.target.value);
    render();
    main.querySelector('[data-archive-team]')?.focus({ preventScroll: true });
    return;
  }
  const inboxCheck = event.target.dataset.inboxCheck;
  if (inboxCheck) {
    if (!event.target.checked) inboxSelection.delete(inboxCheck);
    else if (inboxSelection.size < 500) inboxSelection.add(inboxCheck);
    else toast('Select up to 500 notifications.');
    renderInboxSelection();
    return;
  }
  const target = event.target;
  if (target.name === 'view_visibility' && editing?.kind === 'share-view') {
    updateViewTeamField(target.form);
    return;
  }
  if (target.name === 'view_type' && target.form?.id === 'editor-form' && editing?.catalogScope) {
    const selected = target.form.elements.view_scope.value;
    const preferred = selected === 'initiatives' ? editing.catalogScope : selected;
    target.form.querySelector('#catalog-view-scope').innerHTML = catalogViewScopeField(target.value, preferred);
    return;
  }
  if (['view-catalog-grouped', 'view-catalog-owner'].includes(target.id)) {
    const key = target.id === 'view-catalog-grouped' ? 'grouped' : 'owner';
    const catalog = viewCatalogSettings();
    const updates = key === 'owner' && !target.checked && catalog.sort === 'owner' ? { sort: 'name', descending: false } : {};
    localStorage.setItem(viewCatalogKey(), JSON.stringify({ ...catalog, ...updates, [key]: target.checked }));
    render();
    main.querySelector('[popovertarget="view-catalog-display"]')?.click();
    document.getElementById(target.id)?.focus({ preventScroll: true });
    return;
  }
  if (target.id === 'document-layout' || target.id === 'document-sort') {
    documentDisplay[target.id === 'document-layout' ? 'layout' : 'sort'] = target.value;
    updateDocumentResults();
  }
  if (target.form?.id === 'editor-form' && editing?.kind === 'document-history' && target.name === 'revision') {
    previewDocumentVersion(target).catch(() => toast('Couldn’t load this version'));
  }
  if (target.form?.id === 'editor-form' && editing?.kind === 'document-move' && ['destination', 'audience'].includes(target.name)) syncDocumentMove(target.form);
  if (target.form?.id === 'editor-form' && editing?.kind === 'document-editor') {
    if (!editing.id && ['location', 'audience'].includes(target.name)) refreshNewDocumentMentionable(target.form);
    if (target.name === 'document_template') {
      const source = target.form.elements.body;
      if (!source.value.trim() || Object.values(documentTemplates).includes(source.value)) resetEditorSource(source, documentTemplates[target.value] || '');
      else toast('Keep the current text or clear it before applying a template');
    }
    if (target.id === 'document-import' && target.files[0]) {
      const file = target.files[0];
      const source = target.form.elements.body;
      write(async () => {
        if (file.size > 160_000) throw new Error('Choose Markdown with up to 40,000 characters.');
        const body = await file.text();
        if (body.length > source.maxLength) throw new Error('Choose Markdown with up to 40,000 characters.');
        if (source.value.trim()) throw new Error('Clear the current text before importing Markdown.');
        resetEditorSource(source, body);
        if (!target.form.elements.title.value) target.form.elements.title.value = file.name.replace(/\.[^.]+$/, '').slice(0, 160);
      }, target.form);
    }
  }
  if (quickIssue && target.name === 'team_id' && target.form?.id === 'quick-issue-form') {
    quickIssue.teamId = target.value;
    return;
  }
  const rowIssueMenu = target.closest('#row-issue-actions');
  if (rowIssueMenu && target.matches('select')) {
    const issue = get('issues', rowIssueMenu.dataset.issue);
    const field = target.name;
    const value = field === 'priority' ? Number(target.value) : target.value || null;
    if (issue && value !== issue[field] && !writePending) {
      rowIssueMenu.hidePopover();
      write(async () => {
        await mutateRowIssue(issue, '', { [field]: value });
        toast(`${issue.identifier} updated`);
      });
    }
    return;
  }
  if (target.name === 'hours' && target.form?.querySelector('#snooze-date')) {
    const custom = target.value === 'custom';
    target.form.querySelector('#snooze-date').hidden = !custom;
    target.form.elements.until.disabled = !custom;
    return;
  }
  if (['duplicate_of_id', 'child_id'].includes(target.name) && target.matches('.relation-picker')) {
    updateIssuePickerPreview(target.value);
    return;
  }
  if (editing?.kind === 'home-resource' && target.form?.id === 'editor-form' && target.name === 'kind') {
    for (const fields of target.form.querySelectorAll('[data-home-kind]')) {
      fields.disabled = fields.hidden = fields.dataset.homeKind !== target.value;
    }
  }
  const initiativeFilter = target.dataset.initiativeFilter;
  const initiativeColumn = target.dataset.initiativeColumn;
  const initiativeOption = { 'initiative-order': 'order', 'initiative-descending': 'descending',
    'initiative-flat': 'flat', 'initiative-summaries': 'summaries' }[target.id];
  if (initiativeFilter || initiativeColumn || initiativeOption) {
    if (initiativeFilter) currentInitiativeFilters()[initiativeFilter] = target.value;
    else if (initiativeColumn) {
      const hidden = new Set(initiativeDisplay().hidden);
      if (target.checked) hidden.delete(initiativeColumn);
      else hidden.add(initiativeColumn);
      saveInitiativeDisplay({ hidden: [...hidden] });
    } else if (initiativeOption === 'order') saveInitiativeDisplay({ order: target.value, descending: false });
    else saveInitiativeDisplay({ [initiativeOption]: target.checked });
    render();
    main.querySelector(`[popovertarget="${initiativeFilter ? 'initiative-filters' : 'initiative-display'}"]`)?.click();
    document.getElementById(target.id)?.focus({ preventScroll: true });
    return;
  }
  const collection = projectCollection();
  if (collection && (target.dataset.projectFilter || ['project-list-layout', 'project-order', 'project-descending'].includes(target.id))) {
    const state = projectDisplay(collection);
    const key = target.dataset.projectFilter;
    if (key) state[key] = target.value;
    else if (target.id === 'project-list-layout') state.layout = target.value;
    else if (target.id === 'project-descending') state.descending = target.checked;
    else {
      state.sort = target.value;
      state.descending = false;
    }
    render();
    main.querySelector(`[popovertarget="${key ? 'project-filters' : 'project-display'}"]`)?.click();
    const field = key ? main.querySelector(`[data-project-filter="${key}"]`) : document.getElementById(target.id);
    field?.focus({ preventScroll: true });
    return;
  }
  const roadmapField = { 'roadmap-scale': 'zoom', 'initiative-project-layout': 'layout', 'initiative-project-status': 'status',
    'initiative-project-link-scope': 'linkScope' }[target.id];
  if (roadmapField) {
    const state = collection ? projectDisplay(collection) : roadmap;
    state[roadmapField] = target.value;
    render();
    document.getElementById(target.id)?.focus({ preventScroll: true });
  }
  if (target.name === 'team_id' && editing?.kind === 'initiative' && target.form?.id === 'editor-form') {
    document.querySelector('#initiative-owner-field').innerHTML = initiativeOwnerField(target.value, target.form.elements.owner_id.value);
    document.querySelector('#initiative-label-field').innerHTML = initiativeLabelField(target.value, new FormData(target.form).getAll('label_ids'));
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
    if (target.dataset.filter === 'milestone' && context().section === 'issues') replaceRouteParameter('milestone', target.value);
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
  if (target.form?.id === 'editor-form' && editing?.kind === 'issue') {
    updateComposerProperties(target.form);
    if (formDialog.classList.contains('issue-composer')) updateDraftResume(target.form);
  }
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (form.id === 'customer-message-form') {
    event.preventDefault();
    write(() => sendRequestMessage(form), form);
    return;
  }
  if (form.id === 'intake-response') {
    event.preventDefault();
    write(() => submitIntakeRequest(form), form);
    return;
  }
  if (form.id === 'quick-issue-form') {
    event.preventDefault();
    write(() => submitQuickIssue(form), form);
    return;
  }
  if (form.id === 'initiative-summary-form') {
    event.preventDefault();
    write(() => submitInitiativeSummary(form), form);
    return;
  }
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
      renderDetail(issue.identifier);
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
      if (editing.kind === 'remove-draft') return deleteSavedDraft();
      if (editing.kind === 'delete-issue') return submitIssueDeletion();
      if (editing.kind === 'document-delete') return changeDocumentState({ id: editing.id, version: editing.version }, 'delete');
      if (editing.kind === 'intake-builder' || editing.kind === 'intake-lifecycle') return updateIntakeManagement(form);
      if (editing.kind === 'response-target') return submitResponseTarget(form);
      if (editing.kind === 'notification-preferences') return submitNotificationPreferences(form);
      if (editing.kind === 'triage-routing') return submitTriageRouting(form);
      if (['customer-account', 'customer-account-lifecycle', 'customer-request', 'customer-followup'].includes(editing.kind)) return submitCustomerChange(form);
      if (editing.kind.startsWith('document-')) return submitDocumentForm(form);
      if (['delete-project', 'delete-initiative', 'archive-initiative'].includes(editing.kind)) {
        return changePlanningState({ id: editing.id, version: editing.version }, editing.kind);
      }
      if (editing.kind === 'team-issue-rules') return submitIssueRules(form);
      if (editing.kind === 'issue-recurrence') return submitRecurrenceChange({ rule: recurrenceValues(form) });
      if (editing.kind === 'remove-recurrence') return submitRecurrenceChange({}, 'DELETE');
      if (['edit-comment', 'delete-comment'].includes(editing.kind)) return submitCommentChange(form);
      if (['invitation', 'team-access'].includes(editing.kind)) return submitSettings(form);
      if (['triage-settings', 'triage-action', 'inbox-snooze', 'inbox-bulk-snooze', 'rollover-settings'].includes(editing.kind)) return submitQueueForm(form);
      if (['milestone', 'remove-milestone'].includes(editing.kind)) return submitMilestone(form);
      if (['project-update', 'remove-project-update'].includes(editing.kind)) return submitProjectUpdate(form);
      if (editing.kind === 'project-cadence') return submitProjectCadence(form);
      if (editing.kind === 'resource-link') return submitResourceLink(form);
      if (['home-resource', 'remove-home-resource'].includes(editing.kind)) return submitHomeResource(form);
      if (editing.kind === 'move-issue') return submitIssueMove(form);
      if (editing.kind === 'move-selected-issues') return submitSelectedIssuesMove(form);
      if (editing.kind === 'estimate-settings') {
        const { id } = editing;
        const fields = form.elements;
        return updateSettingsResource(`teams/${id}/estimates`, 'PATCH', {
          enabled: fields.estimate_enabled.checked, scale: fields.scale.value, extended: fields.extended.checked,
          allow_zero: fields.allow_zero.checked, include_unestimated: fields.include_unestimated.checked,
        }, `[data-action="team-estimates"][data-id="${id}"]`);
      }
      if (editing.kind === 'issue-duplicate') return submitIssueDuplicate(form);
      if (editing.kind === 'existing-child') {
        const child = get('issues', new FormData(form).get('child_id'));
        if (!child) throw new Error('Choose an accessible issue.');
        return changeIssueParent(child, editing.id);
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
      if (editing.kind === 'initiative-update') return submitInitiativeUpdate(form);
      if (editing.kind === 'initiative-hierarchy') return submitInitiativeHierarchy(form);
      if (editing.kind === 'initiative-projects') return submitInitiativeProjects(form);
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
      if (editing.kind === 'view-access') { formDialog.close(); return; }
      if (editing.kind === 'share-view') {
        const { id, viewVersion } = editing;
        const values = new FormData(form);
        await api(`/api/views/${id}`, 'PATCH', { visibility: values.get('view_visibility'), share_team_id: values.get('share_team_id'), version: viewVersion });
        formDialog.close();
        await refreshQueueState();
        main.querySelector('.topbar [data-action="share-view"]')?.focus({ preventScroll: true });
        toast('View access updated');
        return;
      }
      if (editing.kind !== 'remove-view') return submitEditor(form);
      const viewScope = savedView()?.config.scope;
      const fromCatalog = editing.fromCatalog;
      await api(`/api/views/${editing.id}`, 'DELETE', { version: editing.viewVersion });
      data = await api();
      formDialog.close();
      if (fromCatalog) {
        render();
        main.querySelector('.topbar [data-action="create-view"]')?.focus({ preventScroll: true });
      } else location.hash = viewScope === 'initiatives' ? '#views?type=initiatives' : projectViewScope(viewScope) ? '#views?type=projects' : '#views';
    }, form);
  }
  if (form.matches('.reaction-form')) {
    event.preventDefault();
    if (form.dataset.resource === 'documents') {
      const { page, item } = context();
      if (page === 'documents' && item) write(() => changeDocumentCommentReaction(item.id, form.dataset.id, form.elements.emoji.value, true), form);
      return;
    }
    const issue = openedIssue();
    if (issue) write(() => changeCommentReaction(issue, form.dataset.id, form.elements.emoji.value, true), form);
    return;
  }
  if (form.matches('#comment-form, .reply-form')) {
    event.preventDefault();
    const issue = openedIssue();
    if (!issue) return;
    const body = Object.fromEntries(new FormData(form));
    const thread = Number(form.dataset.thread) || null;
    if (thread) body.reply_to_id = thread;
    write(async () => {
      const posted = await api(`/api/issues/${issue.id}/activity`, 'POST', body);
      const drafts = thread ? replyDrafts : commentDrafts;
      const draftId = thread ? `${issue.id}/${thread}` : issue.id;
      if (drafts.get(draftId) === body.body) drafts.delete(draftId);
      if (form.elements.body.value === body.body) resetEditorSource(form.elements.body, '');
      data = await api();
      if (scope.startsWith('triage/')) displayQueue();
      if (openedIssue()?.id !== issue.id) return;
      renderDetail(issue.identifier);
      if (thread) {
        const reply = issueDialog.querySelector(`#comment-${posted.activity_id}`);
        if (reply) focusDiscussionTarget(reply);
      } else document.querySelector('#comment-input')?.focus();
    }, form);
  }
});

document.addEventListener('keydown', event => {
  if (!data) return;
  if (event.key === 'Escape' && event.target.closest('#initiative-directory-preview')) {
    event.preventDefault();
    closeInitiativePreview();
    return;
  }
  if (event.key === 'Escape' && event.target.closest('#quick-issue-form')) {
    event.preventDefault();
    cancelQuickIssue();
    return;
  }
  if (event.target.closest('#row-issue-actions')) return;
  if (!issueDialog.open && !formDialog.open && !searchDialog.open
      && (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey)) {
    const trigger = event.target.closest('.issue-row, .board-item')?.querySelector('.issue-row-actions');
    if (trigger) {
      event.preventDefault();
      openRowIssueActions(trigger);
      return;
    }
  }
  if (mobileNavigation && event.key === 'Escape' && !sidebar.querySelector(':popover-open')) {
    event.preventDefault();
    setMobileNavigation(false, true);
    return;
  }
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
  if (event.key === 'Escape' && scope === 'inbox' && (currentRoute().issue || currentRoute().notice) && !formDialog.open && !searchDialog.open && !document.querySelector(':popover-open')) {
    event.preventDefault();
    closeInboxPreview();
    return;
  }
  if (event.key === 'Escape' && scope.startsWith('triage/') && currentRoute().review
      && !issueDialog.open && !formDialog.open && !searchDialog.open && !document.querySelector(':popover-open')) {
    event.preventDefault();
    closeTriagePreview();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f' && !issueDialog.open && !formDialog.open && !searchDialog.open && document.querySelector('#issue-search-bar')) {
    event.preventDefault();
    showViewSearch(true);
    return;
  }
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'i'
      && !issueDialog.open && !formDialog.open && !searchDialog.open && !event.target.closest('input, textarea, select, [contenteditable]')) {
    const toggle = main.querySelector('[data-action="project-properties"]');
    if (toggle) { event.preventDefault(); toggle.click(); }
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
    if (!event.shiftKey && !issueDialog.querySelector(':popover-open') && ['j', 'k'].includes(key)) {
      const step = key === 'j' ? 1 : -1;
      const button = issueDialog.querySelector(`[data-action="step-issue-detail"][data-step="${step}"]:not(:disabled)`);
      if (button) {
        event.preventDefault();
        button.click();
        return;
      }
    }
    const estimate = event.shiftKey && key === 'e' && issueDialog.querySelector('[data-property="estimate"]');
    if (estimate) { event.preventDefault(); estimate.focus(); return; }
    const actions = { '1': 'triage-accept', '2': 'triage-decline', '3': 'triage-duplicate', h: 'triage-snooze' };
    const action = event.shiftKey && key === 's' ? 'issue-subscription' : !event.shiftKey ? actions[key] : null;
    const button = action && issueDialog.querySelector(key === 'h'
      ? '[data-action="triage-snooze"], [data-action="triage-unsnooze"]'
      : `[data-action="${action}"]`);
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
      const triageDetail = event.target.closest('#triage-detail');
      if (['j', 'k', 'arrowdown', 'arrowup'].includes(key)) {
        const step = ['j', 'arrowdown'].includes(key) ? 1 : -1;
        if (triageDetail) triageDetail.querySelector(`[data-triage-step="${step}"]`)?.click();
        else links[index === -1 ? 0 : Math.max(0, Math.min(links.length - 1, index + step))]?.focus();
        event.preventDefault();
        return;
      }
      if (scope === 'inbox' && index !== -1 && (key === 'u' || key === 'h')) {
        event.preventDefault();
        const id = links[index].dataset.id;
        if (key === 'u') toggleNotificationRead(id);
        else snoozeNotification(id);
      }
      const triageAction = { '1': 'accept', '2': 'decline', '3': 'duplicate', h: 'snooze' }[key];
      if (scope.startsWith('triage/') && typeof triageAction === 'string' && (index !== -1 || triageDetail?.dataset.issue)) {
        event.preventDefault();
        const issue = get('issues', triageDetail?.dataset.issue || links[index].dataset.id);
        reviewTriageIssue(issue, key === 'h' && isSnoozed(issue?.triage_snoozed_until) ? 'unsnooze' : triageAction);
        return;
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
  if (awaitingTriage(dragged) || dragged.is_duplicate) return null;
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
    renderDetail(issue.identifier);
    issueDialog.querySelector(`[data-action="edit-${property}"]`)?.focus();
    refreshLive();
  } else {
    closeIssue();
  }
});
for (const dialog of [issueDialog, formDialog, searchDialog]) dialog.addEventListener('close', refreshLive);
formDialog.addEventListener('cancel', event => {
  if (editing?.autosave) {
    event.preventDefault();
    dismissForm();
    return;
  }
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
  if (!data || currentRoute().page === 'join' || /^(request|follow-up)\//.test(currentRoute().page)) initialize();
  else updateRoute();
});

await initialize();
