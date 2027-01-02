import { accountPage, escape, roleNames, settingsPage, workspaceBadge } from './accounts.js';
import { connectQueueSplitter, inboxActivity, inboxDocumentActor, inboxItems, inboxNoticeId, inboxRows, isSnoozed, isUnread, notificationActions, queueTabs, relativeAge, sizeQueueRail, timestamp, triageButtons, triageRows } from './queues.js';
import { averageCompleted, comparableCycles, effortPoints, estimateOptions, estimateScales, pointsScaleKey } from './estimation.js';
import { priorityIcon, priorityNames } from './priority.js';
import { icon } from './icons.js';
import { filterSettingsNavigation, settingsNavigation, workspaceSetupStatus } from './settings-navigation.js';
import { auditFilters, auditLink, auditResults } from './audit-log.js';
import { reviewsPage } from './reviews.js';
import { markQuotes, pageDiscussion, quoteBlock, resolvedThread, selectedQuote, showQuotedText } from './text-comments.js';
import { apiKeyFields, developerPage, keyList, secretReady, webhookFields } from './developer.js';
import { branchName, connectRepositoryFields, issuePullRequests } from './github.js';
import { automationFields, automationInput, automationsPage } from './automations.js';
import { importFields, importPreview, readIssueCsv } from './issue-transfer.js';
import { draftReleaseNotes, releaseDetail, releaseDirectory, releaseFields, releaseIssueFields } from './releases.js';
import { dashboardLink, insightDashboardList, insightDashboardPage, insightsNavigation, insightsPage, insightsParams, insightsResults, syncInsightsFilters } from './insights.js';
import { cycleCapacityLink, cycleCapacityPage, cycleCapacityResults } from './cycle-report.js';
import { connectCycleProgress, disconnectCycleProgress } from './cycle-progress.js';
import { cycleCalendarDay, cycleCalendarLink, cycleCalendarView } from './cycle-calendar.js';
import { connectMarkdownReferences, renderMarkdown } from './markdown.js';
import { attachmentPath, mentionText } from './markdown-config.js';
import { connectEditorReferences, hasPendingUploads, markdownEditor, resetEditorSource, uploadFile } from './editor.js';
import { dayValue, dependencyConflict, disconnectRoadmap, initiativeDetail, initiativeDirectory, initiativeRuleFields, initiativeStatuses, initiativeUpdateLink, isoDay, linkedProjects, matchesProjectDependency, matchingInitiatives, positionRoadmap, projectDependencyIndex, projectHealthIcon, projectMarker, projectRoadmap, projectStatusIcon as catalogStatusIcon, relatedInitiatives, roadmapCenterDay, roadmapControls, todayDay } from './initiatives.js';
import { currentUserFilter, defaultProjectStatus, initiativeDirectorySettings, planningViewMenu, projectBoardGroups, projectColorOptions, projectDependencyFilters, projectDirectorySettings, projectIconOptions, projectLabelChoiceKey, projectLabelGroupId, projectLabelGroupKey, projectListColumns, projectSorts, projectStatusCategories, projectViewFilters, projectViewScope, resolvePersonFilter, roadmapScales } from './planning-views.js';
import { documentAutosave, documentDetail, documentDirectory, documentDirectoryRows, documentFields, documentGroup, documentIcons, documentLocation, documentScopeName } from './documents.js';
import { intakeBuilder, intakeDirectory, intakeFormLink, intakeSettingsLink, intakeTeamLink, manageIntakePage, readIntakeBuilder, rebuildIntakeFields, requestPage, syncResponseFields, updateIntakeBuilderPreview } from './intake.js';
import { customerRequestFilters, customerSorts, customerStatuses } from './customer-fields.js';
import { customerBadge, customerDetail, customerFilterTests, customerMergeTargets, customerRows, customerSection, customerTiers, issueCustomers, projectCustomers } from './customers.js';
import { followupLink, publicFollowupPage, requestDetail, requestDirectory, requestLink, requestRows, responseBadge, trackingIssueOptions } from './customer-requests.js';
import { notificationEvents } from './notification-events.js';
import { matchesTerms, matchesSearchOperator, matchesWorkspaceSearch, searchTerms, workspaceSearchQuery } from './search-query.js';
import { defaultHomeLayout, homeSections } from './home-layout.js';
import { boardOnlyProperties, issueDisplayProperties, issueDisplaySettings, issueSortFields, orderIssueLanes } from './issue-display.js';
import { connectIssueTouchDrag } from './issue-touch-drag.js';
import { describeFilterRules, filterConditions, initiativeFilterFields, issueFilterFields, matchesFilterRules, matchesTargetDate, projectFilterFields, targetDateFilters } from './issue-filters.js';
import { connectFilterEditor } from './filter-editor.js';

const main = document.querySelector('#main');
const sidebar = document.querySelector('#sidebar');
const issueDialog = document.querySelector('#issue-dialog');
const formDialog = document.querySelector('#form-dialog');
const searchDialog = document.querySelector('#search-dialog');
const notice = document.querySelector('#notice');
let focusInsightsReport;
let focusInsightChart;
let cycleProgressState;
let focusCycleAvailability;
let backFromSettings = '#home';
let currentSettingsAnchor;
let focusAuditResults;
let cycleTodayDestination;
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
const selection = new Set();
const deletedIssueSelection = new Set();
const projectSelection = new Set();
const inboxSelection = new Set();
const personalActivity = new WeakMap();
const commentDrafts = new Map();
const replyDrafts = new Map();
const openThreads = new Set();
const openResolved = new Set();
const quickReactions = [['👍', 'Thumbs up'], ['❤️', 'Heart'], ['🎉', 'Celebrate'], ['👀', 'Eyes'], ['🚀', 'Rocket'], ['✅', 'Check mark'], ['🙌', 'Raised hands'], ['😄', 'Smile']];
const personalTabs = [['assigned', 'Assigned'], ['created', 'Created'], ['subscribed', 'Subscribed'], ['activity', 'Activity']];
const projectHealth = { on_track: { label: 'On track', color: 'green' }, at_risk: { label: 'At risk', color: 'gold' }, off_track: { label: 'Off track', color: 'rose' } };
const projectDisplays = new Map();
let projectViewDraft;
let issueDisplayDraft;

let data;
const documentDisplay = { query: '', sort: 'updated', layout: 'table', favorites: false };
let documentLoad;
let lastDocumentVisit;
let lastPageFocus;
let inboxDocumentLoad;
let documentSearchTimer;
let searchFocusOrigin;
let intakeRequest;
let intakeManagement;
let customerPage;
let publicFollowup;
let customerMessage;
const noCustomerFilters = { query: '', team: '', account: '', status: '', response: '', resolution: '', accountQuery: '', accountStatus: '', accountSort: 'name' };
const customerFilters = { ...noCustomerFilters };
let collapsedGroups = new Set();
let scope;
let lastTeamIssueRoute;
let tab;
let layout;
let filters;
let lastProjectIssueTeam;
let editing;
let dragged;
let scheduleDrag;
let draggedRoadmapLink;
let dependencyDrag;
let draggedDependencyHandle;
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
const pageShortcuts = { i: 'inbox', a: 'issues', m: 'mine', h: 'home', p: 'projects', d: 'documents', c: 'cycles', v: 'views', r: 'releases', s: 'settings' };
const pageShortcut = page => { const key = Object.keys(pageShortcuts).find(letter => pageShortcuts[letter] === page); return key && `G then ${key.toUpperCase()}`; };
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
let themePreference = localStorage.getItem('relay-theme') || 'dark';
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
let darkTheme = themePreference === 'system' ? systemTheme.matches : themePreference !== 'light';
let densityPreference = localStorage.getItem('relay-density') === 'comfortable' ? 'comfortable' : 'compact';

function applyTheme() {
  darkTheme = themePreference === 'system' ? systemTheme.matches : themePreference !== 'light';
  document.documentElement.dataset.theme = darkTheme ? 'dark' : 'light';
  document.documentElement.dataset.density = densityPreference;
  document.querySelector('meta[name="theme-color"]').content = darkTheme ? '#08080a' : '#f7f7f8';
}

applyTheme();
systemTheme.addEventListener('change', () => {
  if (themePreference !== 'system') return;
  applyTheme();
  if (data) renderSidebar();
  main.querySelector('[data-cycle-progress]')?.dispatchEvent(new Event('cycle-progress-theme'));
});

const get = (kind, id) => data[kind].find(item => item.id === id);
const projectStatusName = id => get('projectStatuses', id)?.name || id;
const projectStatusIcon = id => catalogStatusIcon(data, id);
const projectStatusOptions = (selected, includeArchived = false) => data.projectStatuses
  .filter(status => includeArchived || !status.archived_at || status.id === selected)
  .map(({ id, name, archived_at }) => ({ id, name: archived_at ? name + ' (archived)' : name }));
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
const milestonesFor = project => data.milestones.filter(milestone => milestone.project_id === project)
  .sort((a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER));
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
  if (kind === 'links') {
    const documents = data.documents.filter(item => item.published_at && !item.effectively_archived && item.title.toLowerCase().includes(query))
      .map(item => ({ label: item.title, identifier: 'Document', value: `#documents/${encodeURIComponent(item.id)}` }));
    const found = new Map();
    for (const [identifier, issue] of markdownDirectory().issues) {
      if (!issue || issue.archived_at || !identifier.includes(query) && !issue.title.toLowerCase().includes(query)) continue;
      found.set(issue.id, { label: issue.title, identifier: issue.identifier, value: issueLink(issue, 'issues') });
    }
    return [...found.values(), ...documents].slice(0, 7);
  }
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
const activeTeams = () => data.teams.filter(team => !team.retired_at);
const issueInRetiredTeam = issue => Boolean(get('teams', issue.team_id)?.retired_at);
const issueReadOnly = issue => Boolean(issue.archived_at) || issueInRetiredTeam(issue);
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
    focus: params.get('focus'), team: params.get('team'), viewType: params.get('type'), token: page === 'join' ? params.get('token') : null,
    standardIssues: params.get('standard') === '1', issueLayout: params.get('layout') };
}

function teamIssueLanding(route, workspace = data) {
  const teamId = route.page.match(/^team\/([^/]+)(?:\/issues)?$/)?.[1];
  if (!teamId) return null;
  const explicitTab = ['all', 'active', 'backlog'].includes(route.tab) ? route.tab : null;
  const explicitLayout = ['list', 'board'].includes(route.issueLayout) ? route.issueLayout : null;
  const standard = Boolean(route.standardIssues || explicitTab || explicitLayout);
  const preference = workspace.teamIssueDefaults.find(item => item.team_id === teamId);
  const view = !standard && preference?.view_id && workspace.views.find(item => item.id === preference.view_id);
  const personalLayout = localStorage.getItem('relay-layout') === 'board' ? 'board' : 'list';
  return { preference, view, standard, key: [standard, explicitTab, explicitLayout].join('/'),
    config: view?.config ?? { tab: explicitTab || (!standard && preference?.tab) || 'all',
      layout: explicitLayout || (!standard && preference?.layout) || personalLayout, filters: {} } };
}

function applyIssueRouteConfig(config) {
  issueDisplayDraft = undefined;
  tab = config?.tab || 'all';
  layout = config?.layout || (localStorage.getItem('relay-layout') === 'board' ? 'board' : 'list');
  filters = { ...config?.filters };
  viewSearchOpen = Boolean(filters.query);
}

function routeWithParameter(name, value, omit) {
  const [path, query] = location.hash.split('?');
  const params = new URLSearchParams(query);
  if (value) params.set(name, value);
  else params.delete(name);
  if (omit) params.delete(omit);
  const next = params.toString();
  return path + (next ? `?${next}` : '');
}

function replaceRouteParameter(name, value) {
  history.replaceState(null, '', routeWithParameter(name, value));
}

function updateRoute() {
  let composerLink;
  if (currentRoute().page === 'compose') {
    if (formDialog.open || searchDialog.open) return;
    composerLink = new URLSearchParams(location.hash.split('?')[1]);
    history.replaceState(null, '', homeLayoutFor(null).landing === 'home' ? '#home' : '#issues');
  }
  const route = currentRoute();
  if (route.page !== scope) cancelIssueTouchDrag();
  if (route.page !== 'settings' && !route.page.startsWith('settings/')) backFromSettings = location.hash || '#issues';
  if (route.page !== 'settings') currentSettingsAnchor = undefined;
  if (route.page === 'requests' && route.team) customerFilters.team = route.team;
  const scopeChanged = route.page !== scope;
  const landing = teamIssueLanding(route);
  const defaultRouteChanged = landing && landing.key !== lastTeamIssueRoute;
  lastTeamIssueRoute = landing?.key;
  const previousProject = scope?.match(/^projects\/([^/]+)/)?.[1];
  if (scopeChanged) {
    initiativeViewDraft = undefined;
    projectViewDraft = undefined;
    initiativePreviewId = initiativePreviewOrigin = undefined;
    lastDocumentVisit = undefined;
    lastPageFocus = undefined;
    if (!route.page.startsWith('settings/intake/')) intakeManagement = undefined;
    customerPage = undefined;
    customerMessage = undefined;
    scope = route.page;
    quickIssue = undefined;
    selection.clear();
    deletedIssueSelection.clear();
    projectSelection.clear();
    inboxSelection.clear();
    selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
    setMobileNavigation(false);
    queueTab = scope === 'inbox' ? 'all' : 'ready';
    queueQuery = '';
    if (previousProject !== scope.match(/^projects\/([^/]+)/)?.[1]) {
      showProjectProperties = matchMedia('(min-width: 701px)').matches;
    }
  }
  if (scopeChanged || defaultRouteChanged) applyIssueRouteConfig(savedView()?.config || landing?.config);
  if (!scopeChanged && defaultRouteChanged) {
    quickIssue = undefined;
    selection.clear();
    selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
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
  const projectTeam = projectIssueTeam();
  const teamChanged = projectTeam !== lastProjectIssueTeam;
  lastProjectIssueTeam = projectTeam;
  if (!scopeChanged && teamChanged) {
    quickIssue = undefined;
    selection.clear();
    selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
  }
  const previousReview = main.querySelector('#triage-detail')?.dataset.review;
  render();
  if (scopeChanged && savedView()?.config.attached && !route.issue) {
    const activeTab = main.querySelector('.project-detail-nav [aria-current="page"]');
    activeTab?.focus({ preventScroll: true });
    activeTab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  if (teamChanged && projectTeam !== undefined && !route.issue) {
    main.querySelector('.project-issue-team-tabs [aria-current="page"]')?.focus({ preventScroll: true });
  }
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
  if (cycleTodayDestination) {
    if (location.hash === cycleTodayDestination) focusCalendarToday();
    cycleTodayDestination = undefined;
  }
  if (page === 'projects') {
    if (route.focus === 'post-project-update') main.querySelector('[data-action="new-project-update"]')?.focus();
    else if (route.focus === 'project-dependencies') main.querySelector('#project-dependencies')?.focus();
    else if (route.focus?.startsWith('project-update-')) main.querySelector(`#${CSS.escape(route.focus)}`)?.focus();
  }
  if (page === 'initiatives' && route.focus?.startsWith('initiative-update-')) main.querySelector(`#${CSS.escape(route.focus)}`)?.focus();
  if (scope === 'settings' && data.role === 'owner') refreshSettings();
  if (composerLink) openIssueFromLink(composerLink);
}

function savedView() {
  const [page, id, section, viewId] = (scope || '').split('/');
  if (page === 'views' && id) return get('views', id);
  if (page !== 'projects' || section !== 'views' || !viewId) return;
  const view = get('views', viewId);
  if (view?.config.attached && view.config.scope === `projects/${id}`) return view;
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
  const recoverable = new Set(items.filter(issue => !issueInRetiredTeam(issue)).map(issue => issue.id));
  for (const id of deletedIssueSelection) if (!recoverable.has(id)) deletedIssueSelection.delete(id);
  return `<section class="tracker" aria-label="Recently deleted issues">
    <div class="tracker-bar">${archiveNavigation(true)}</div>
    ${recoverable.size ? `<div class="deleted-selection-bar" role="group" aria-label="Recently deleted selection">
      <label><input type="checkbox" id="select-deleted-issues" ${deletedIssueSelection.size === recoverable.size ? 'checked' : ''}> Select all</label>
      <strong id="deleted-issue-selection-count" role="status">${deletedIssueSelection.size ? `${deletedIssueSelection.size} selected` : ''}</strong>
      <button type="button" class="button compact" data-action="recover-selected-issues" ${deletedIssueSelection.size ? '' : 'disabled'}>Recover selected</button></div>` : ''}
    ${items.length ? `<ul class="deleted-issues">${items.map(issue => `<li>
      ${recoverable.has(issue.id) ? `<input type="checkbox" data-select-deleted-issue value="${escape(issue.id)}" aria-label="Select ${escape(issue.identifier)}" ${deletedIssueSelection.has(issue.id) ? 'checked' : ''}>` : ''}
      <a href="${issueLink(issue)}"><span class="issue-id">${escape(issue.identifier)}</span> <strong>${escape(issue.title)}</strong>
        <small>${escape(get('teams', issue.team_id).name)} · Recover by ${escape(dateLabel(issue.recover_until, true))}</small></a>
      ${recoverable.has(issue.id) ? `<button class="button compact" type="button" data-action="recover-issue" data-id="${escape(issue.id)}" aria-label="Recover ${escape(issue.identifier)}">Recover</button>` : ''}</li>`).join('')}</ul>`
      : empty('No recently deleted issues', 'Deleted issues can be recovered here for 30 days.')}</section>`;
}

function updateDeletedIssueSelection() {
  const selectAll = main.querySelector('#select-deleted-issues');
  if (!selectAll) return;
  const total = main.querySelectorAll('[data-select-deleted-issue]').length;
  const count = deletedIssueSelection.size;
  selectAll.checked = Boolean(total && count === total);
  selectAll.indeterminate = count > 0 && count < total;
  main.querySelector('#deleted-issue-selection-count').textContent = count ? `${count} selected` : '';
  main.querySelector('[data-action="recover-selected-issues"]').disabled = !count;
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
  container.innerHTML = documentLoad.detail ? documentDetail(item, documentLoad.detail, data, commentReactions, openResolved)
    : documentLoad.error ? empty('Document unavailable', documentLoad.error) : '<p class="document-loading" role="status">Loading document…</p>';
  if (documentLoad.detail) markQuotes(container.querySelector('#document-content'), documentLoad.detail.comments, container);
  focusLinkedComment(container);
}

function focusLinkedComment(container) {
  const focus = currentRoute().focus;
  if (focus && lastPageFocus !== focus) {
    const target = document.getElementById(focus);
    if (target && container.contains(target) && target.matches('.page-comment, .document-content')) {
      lastPageFocus = focus;
      focusDiscussionTarget(target);
    }
  } else if (!focus) lastPageFocus = undefined;
}

function context() {
  const [page, id, section, subsection] = (savedView()?.config.scope || scope).split('/');
  if (page === 'team' && section === 'cycles') {
    const team = get('teams', id);
    const cycle = team && teamCycle(team.id, subsection);
    if (cycle) return { page: 'cycles', id: cycle.id, item: cycle };
    return { page, id, section, item: team, cycleShortcut: subsection };
  }
  return { page, id, section, item: get({ team: 'teams', triage: 'teams', initiatives: 'initiatives', projects: 'projects', cycles: 'cycles', documents: 'documents', releases: 'releases' }[page] || 'teams', id) };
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
  const selected = scope === page || ['initiatives', 'projects', 'archive', 'documents', 'intake', 'requests', 'releases'].includes(page) && scope.startsWith(`${page}/`)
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

const favoriteKey = item => `${item.kind}:${item.resource_id}`;

function favoriteEntry({ kind, resource_id: id }, index, entries) {
  const [collection, symbol] = favoriteKinds[kind];
  const item = get(collection, id);
  const route = kind === 'issue' ? issueLink(item, item.archived_at ? 'archive' : 'issues').slice(1) : `${kind === 'team' ? 'team' : collection}/${id}`;
  const name = kind === 'issue' ? `${item.identifier} · ${item.title}` : item.name || item.title;
  const key = escape(`${kind}:${id}`);
  const attrs = `data-kind="${kind}" data-id="${escape(id)}"`;
  return `<div class="favorite-entry" data-favorite-entry="${key}">${navLink(route, name, symbol)}
    <button type="button" class="icon-button favorite-menu-trigger" popovertarget="favorite-${key}" aria-label="Actions for ${escape(name)}">${icon('overflow')}</button>
    <div id="favorite-${key}" class="resource-action-popover" popover aria-label="Favorite actions">
      ${data.favoriteFolders.length ? `<button type="button" class="button compact" data-action="move-favorite" ${attrs}>Move to folder</button>` : ''}
      <button type="button" class="button compact" data-action="reorder-favorite" data-direction="earlier" ${attrs} ${index === 0 ? 'disabled' : ''}>Move earlier</button>
      <button type="button" class="button compact" data-action="reorder-favorite" data-direction="later" ${attrs} ${index === entries.length - 1 ? 'disabled' : ''}>Move later</button>
      <button type="button" class="button compact favorite-remove" data-action="toggle-favorite" ${attrs}>Remove favorite</button>
    </div></div>`;
}

function favoriteNavigation(preferences) {
  const grouped = Map.groupBy(data.favorites, favorite => favorite.folder_id ?? null);
  const folders = data.favoriteFolders.map((folder, index, list) => {
    const entries = grouped.get(folder.id) || [];
    const group = `favorite-folder-${folder.id}`;
    const actions = `${group}-actions`;
    return `<div class="favorite-folder" data-favorite-folder="${folder.id}">
      <details data-nav-group="${group}" ${preferences[group] !== false ? 'open' : ''}>
        <summary class="nav-label"><span class="favorite-folder-name">${escape(folder.name)}</span><span class="nav-count">${entries.length}</span><span class="nav-disclosure" aria-hidden="true"></span></summary>
        <div class="nav-stack">${entries.map(favoriteEntry).join('') || '<p class="favorite-folder-empty">No favorites</p>'}</div>
      </details>
      <button type="button" class="icon-button favorite-menu-trigger favorite-folder-menu" popovertarget="${actions}" aria-label="Actions for ${escape(folder.name)}">${icon('overflow')}</button>
      <div class="resource-action-popover" id="${actions}" popover aria-label="Folder actions">
        <button type="button" class="button compact" data-action="rename-favorite-folder" data-id="${folder.id}">Rename folder</button>
        <button type="button" class="button compact" data-action="reorder-favorite-folder" data-id="${folder.id}" data-direction="earlier" ${index === 0 ? 'disabled' : ''}>Move earlier</button>
        <button type="button" class="button compact" data-action="reorder-favorite-folder" data-id="${folder.id}" data-direction="later" ${index === list.length - 1 ? 'disabled' : ''}>Move later</button>
        <button type="button" class="button compact" data-action="remove-favorite-folder" data-id="${folder.id}">Delete folder</button>
      </div>
    </div>`;
  }).join('');
  return navSection('favorites', 'Favorites', `<button type="button" class="nav-link" data-action="add-favorite-folder">${icon('plus', 'nav-icon')}<span class="nav-link-label">New folder</span></button>
    ${folders}${(grouped.get(null) || []).map(favoriteEntry).join('')}`, preferences);
}

function avatar(person, className = '') {
  return person
    ? `<span class="avatar ${person.color} ${className}" title="${escape(person.name)}" aria-label="${escape(person.name)}">${escape(person.initials)}</span>`
    : `<span class="avatar vacant ${className}" title="Unassigned" aria-label="Unassigned"></span>`;
}

const sidebarStorageKey = () => `relay-sidebar:${data.workspace.id}:${data.viewer}`;
const groupStorageKey = () => `relay-collapsed-groups:${data.workspace.id}:${data.viewer}`;
function toggleCollapsedGroup(key) {
  if (collapsedGroups.has(key)) collapsedGroups.delete(key);
  else collapsedGroups.add(key);
  try { localStorage.setItem(groupStorageKey(), JSON.stringify([...collapsedGroups])); } catch { /* Keep the current group state if browser storage is unavailable. */ }
  return collapsedGroups.has(key);
}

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

function automationTeams() {
  return data.teams.filter(team => team.can_manage_team && !team.retired_at);
}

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
      ${icon(team.visibility === 'private' ? 'lock' : 'team', `nav-icon ${escape(team.color)}`)}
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
    ${team.can_manage_team ? navLink(`${route}/settings`, 'Settings', 'settings', 0, `${team.name} settings`) : ''}
      ${data.role !== 'guest' ? navLink(`${route}/insights`, 'Insights', 'views', 0, `${team.name} insights`) : ''}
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
  if (data.appearance) {
    themePreference = data.appearance.theme;
    densityPreference = data.appearance.density;
    localStorage.setItem('relay-theme', themePreference);
    localStorage.setItem('relay-density', densityPreference);
    applyTheme();
  }
  const person = get('people', data.viewer);
  const initials = workspaceBadge(data.workspace);
  const preferences = sidebarPreferences();
  const { page, id, item } = context();
  const activeTeam = page === 'team' || page === 'triage' ? id : page === 'cycles' ? item?.team_id
    : page === 'documents' && item?.scope_kind === 'team' ? item.scope_id : null;
  const scroll = sidebar.querySelector('.sidebar-links')?.scrollTop ?? 0;
  if (page === 'settings' && data.role === 'owner') {
    const active = document.activeElement;
    const previousSearch = sidebar.querySelector('#settings-navigation-search');
    const query = previousSearch?.value || '';
    const href = sidebar.contains(active) && active.matches('a') ? active.getAttribute('href') : null;
    sidebar.classList.toggle('mobile-open', mobileNavigation);
    sidebar.innerHTML = settingsNavigation(data.workspace, backFromSettings, location.hash, data.teams) + themeControl();
    const search = sidebar.querySelector('#settings-navigation-search');
    search.value = query;
    filterSettingsNavigation(sidebar, query);
    search.addEventListener('input', () => filterSettingsNavigation(sidebar, search.value));
    search.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
      const first = sidebar.querySelector('[data-settings-nav-group]:not([hidden]) a:not([hidden])');
      if (!first) return;
      event.preventDefault();
      if (event.key === 'Enter' && search.value.trim()) first.click();
      else first.focus();
    });
    sidebar.querySelector('.sidebar-links').scrollTop = scroll;
    if (previousSearch && active === previousSearch) {
      search.focus({ preventScroll: true });
      search.setSelectionRange(previousSearch.selectionStart, previousSearch.selectionEnd);
    } else if (href) sidebar.querySelector(`a[href="${CSS.escape(href)}"]:not([hidden])`)?.focus({ preventScroll: true });
    return;
  }
  const focusedGroup = sidebar.contains(document.activeElement) ? document.activeElement.closest('summary')?.parentElement.dataset.navGroup : undefined;
  const focusedFavoriteMenu = sidebar.contains(document.activeElement) && document.activeElement.closest('.favorite-menu-trigger')?.getAttribute('popovertarget');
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
      ${data.reviewSetup && !data.reviewSetup.hidden ? navLink('reviews', 'Reviews', 'reviews', data.reviewSetup.requests?.length) : ''}
      ${drafts().length || scope === 'drafts' ? navLink('drafts', 'Drafts', 'document') : ''}
    </nav>
    ${navSection('workspace', 'Workspace', `${navLink('home', 'Home', 'home')}
      ${data.role !== 'guest' ? navLink('initiatives', 'Initiatives', 'initiative') : ''}
      ${navLink('projects', 'Projects', 'project')}${navLink('documents', 'Documents', 'document')}${navLink('views', 'Views', 'views')}
      ${automationTeams().length ? navLink('automations', 'Automations', 'automation') : ''}
      ${data.intakeForms.length || scope.startsWith('intake') ? navLink('intake', 'Request forms', 'document') : ''}
      <button class="nav-link nav-more" type="button" popovertarget="workspace-more">${icon('overflow', 'nav-icon')}<span class="nav-link-label">More</span></button>
      <nav id="workspace-more" class="nav-more-menu" popover aria-label="More workspace pages">
        ${navLink('releases', 'Releases', 'project')}${navLink('requests', 'Customer requests', 'inbox')}${navLink('cycles', 'Cycles', 'cycle')}${navLink('archive', 'Archive', 'archive')}
        ${data.role !== 'guest' ? navLink('insights', 'Insights', 'views') : ''}
        ${data.reviewSetup?.hidden ? navLink('reviews', 'Reviews', 'reviews', data.reviewSetup.requests?.length) : ''}
        <button type="button" class="nav-link" data-action="open-command-menu">Command menu</button>
      </nav>`, preferences)}
    ${favoriteNavigation(preferences)}
    ${activeTeams().length ? navSection('teams', 'Your teams', activeTeams().map(team => teamNavigation(team, preferences, activeTeam)).join(''), preferences) : ''}
    ${data.views.length ? navSection('views', 'Saved views', data.views.map(view => navLink(`views/${view.id}`, view.name, 'views')).join(''), preferences) : ''}
    </div>
    <div class="sidebar-end">
      ${data.role === 'owner' ? navLink('settings', 'Workspace settings', 'settings') : ''}
      <button type="button" class="profile-trigger" popovertarget="account-menu" aria-label="Account menu for ${escape(person.name)}">${avatar(person)}
        <span class="profile-identity"><strong>${escape(person.name)}</strong><span>${roleNames[data.role]}</span></span>${icon('overflow', 'nav-icon')}</button>
      <div id="account-menu" class="nav-more-menu account-menu" popover aria-label="Account">
        <button type="button" class="nav-link" data-action="edit-profile">${icon('person', 'nav-icon')}<span class="nav-link-label">Edit profile</span></button>
        <button type="button" class="nav-link" data-action="appearance-preferences">${icon('settings', 'nav-icon')}<span class="nav-link-label">Appearance</span></button>
        <button type="button" class="nav-link" data-action="notification-preferences">${icon('inbox', 'nav-icon')}<span class="nav-link-label">Notification preferences</span></button>
        <button type="button" class="nav-link" data-action="account-sessions">${icon('lock', 'nav-icon')}<span class="nav-link-label">Account sessions</span></button>
        ${data.role === 'guest' ? '' : `<button type="button" class="nav-link" data-action="api-keys">${icon('link', 'nav-icon')}<span class="nav-link-label">API keys</span></button>`}
        <button type="button" class="nav-link" data-action="toggle-theme">${icon(darkTheme ? 'sun' : 'moon', 'nav-icon')}<span class="nav-link-label">${darkTheme ? 'Use light theme' : 'Use dark theme'}</span></button>
        <hr><button type="button" class="nav-link" data-action="sign-out">${icon('signout', 'nav-icon')}<span class="nav-link-label">Sign out</span></button>
      </div>
    </div>`;
  sidebar.querySelector('.sidebar-links').scrollTop = scroll;
  if (focusedGroup) [...sidebar.querySelectorAll('details[data-nav-group]')]
    .find(group => group.dataset.navGroup === focusedGroup)?.querySelector('summary').focus({ preventScroll: true });
  if (focusedFavoriteMenu) sidebar.querySelector(`[popovertarget="${CSS.escape(focusedFavoriteMenu)}"]`)?.focus({ preventScroll: true });
}

function themeControl() {
  return `<div class="sidebar-end"><button type="button" class="nav-link" data-action="toggle-theme">${icon(darkTheme ? 'sun' : 'moon', 'nav-icon')}
    ${darkTheme ? 'Use light theme' : 'Use dark theme'}</button><button type="button" class="nav-link" data-action="appearance-preferences">Appearance</button></div>`;
}

function render() {
  clearRoadmapConnection();
  if (cycleProgressState) {
    if (cycleProgressState.route !== location.hash || cycleProgressState.viewer !== data.viewer) cycleProgressState = undefined;
    else cycleProgressState.focus = document.activeElement?.dataset.progressFocus
      || (document.activeElement === document.body ? cycleProgressState.focus : undefined);
  }
  disconnectCycleProgress(main.querySelector('[data-cycle-progress]'));
  const calendarFocus = document.activeElement?.closest('.cycle-calendar-view') && document.activeElement.dataset;
  const focusedChart = document.activeElement?.closest('.insights-chart h3');
  const focusedDashboard = focusedChart?.closest('#insight-dashboard')?.dataset.id;
  if (focusedDashboard && !focusInsightChart) {
    focusInsightChart = { dashboard: focusedDashboard, chart: focusedChart.id };
  }
  const focusedIssueId = document.activeElement?.dataset.issueLink;
  const focusedGroupControl = document.activeElement?.closest('#issue-results .lane-toggle, #issue-results [data-select-issue-group]');
  const groupFocusSelector = focusedGroupControl?.matches('.lane-toggle')
    ? `.lane-toggle[data-action="${CSS.escape(focusedGroupControl.dataset.action)}"][data-key="${CSS.escape(focusedGroupControl.dataset.key)}"]`
    : focusedGroupControl && `[data-select-issue-group][value="${CSS.escape(focusedGroupControl.value)}"]`;
  const focusedProperty = document.activeElement?.matches('[data-action="edit-project-property"]') && document.activeElement.dataset.field;
  const focusedConnection = document.activeElement?.matches('.roadmap-connect') && document.activeElement.dataset.id;
  const focusedConnector = document.activeElement?.matches('.dependency-point') && document.activeElement.dataset;
  const focusedProjectTab = document.activeElement?.closest('.project-detail-nav a.tab')?.hash;
  const focusedProjectPicker = document.activeElement?.closest('#project-properties button')?.dataset.action;
  const focusedProjectOwner = document.activeElement?.matches('[data-project-owner]');
  const focusedHomeLayout = document.activeElement?.matches('[data-action="edit-home-layout"]');
  const settingsAction = focusedSettingsAction();
  const focusedCycleAdd = document.activeElement?.matches('[data-action="add-issues-to-cycle"]');
  const reviewDemoOpen = main.querySelector('.reviews-demo')?.open;
  const focusedReview = document.activeElement?.closest('.reviews-page') && document.activeElement;
  const focusedComment = document.activeElement?.closest('.page-comment')?.id;
  const focusedCustomers = document.activeElement?.id === 'project-customers';
  const focusedProjectCheck = document.activeElement?.dataset.projectCheck;
  const focusedProjectGroup = focusedProjectCheck && document.activeElement.closest('tbody')?.dataset.projectGroup;
  const focusedMilestone = document.activeElement?.closest('.milestone-row .settings-actions')?.closest('.milestone-row')?.dataset.milestoneId;
  const focusedResource = document.activeElement?.closest('.project-resources .settings-actions')?.closest('[data-resource-link]')?.dataset.resourceLink;
  const focusedProjectDocument = document.activeElement?.closest('[data-project-document]')?.dataset.projectDocument;
  const focusedListMenu = document.activeElement?.closest('.saved-view-actions, .project-menu-cell') && document.activeElement.getAttribute('popovertarget');
  const focusedRowActionId = document.activeElement?.matches('.issue-row-actions') ? document.activeElement.dataset.id : null;
  const previousQueue = main.querySelector('.queue-split');
  const previousResults = previousQueue?.querySelector('#queue-results');
  const listScroll = previousResults?.getClientRects().length ? previousResults.scrollTop : Number(previousQueue?.dataset.listScroll || 0);
  const previousDetail = previousQueue?.querySelector('.queue-detail');
  const detailScroll = previousDetail?.scrollTop ?? 0;
  const queueFocus = previousQueue?.contains(document.activeElement) ? document.activeElement : null;
  const previousViewport = main.querySelector('.roadmap-viewport');
  const focusedViewport = previousViewport === document.activeElement;
  const previousBoard = main.querySelector('.project-board');
  const previousIssueBoard = main.querySelector('#issue-results .board');
  const focusedIssueBoard = previousIssueBoard === document.activeElement;
  const issueBoardScroll = previousIssueBoard?.scrollLeft;
  const issueBoardTop = previousIssueBoard?.scrollTop;
  const previousProjectTable = main.querySelector('.project-table-scroll');
  const initiativeScroll = main.querySelector('.initiative-directory[tabindex]')?.scrollLeft;
  const previewFocus = document.activeElement?.closest('#initiative-directory-preview') && document.activeElement;
  const previousRoadmap = previousViewport && { key: previousViewport.dataset.roadmapKey, scope: previousViewport.dataset.roadmapScope,
    left: previousViewport.scrollLeft, top: previousViewport.scrollTop };
  if (previousViewport) disconnectRoadmap();
  renderSidebar();
  const view = savedView();
  const { page, id, section, item, cycleShortcut } = context();
  if (page === 'projects' && section === 'issues') {
    const milestone = currentRoute().milestone;
    filters.milestone = get('milestones', milestone)?.project_id === id ? milestone : '';
  }
  const collection = projectCollection();
  const project = !collection && page === 'projects' && (!view || view.config.attached) && item;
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
  const projectLabelSettings = page === 'settings' && id === 'project-labels';
  const labelSettings = page === 'settings' && (id === 'labels' || projectLabelSettings);
  const templateSettings = page === 'settings' && id === 'templates';
  const projectTemplateSettings = page === 'settings' && id === 'project-templates';
  const projectStatusSettings = page === 'settings' && id === 'project-statuses';
  const intakeSettings = page === 'settings' && id === 'intake';
  const settingsTeamId = (labelSettings || templateSettings || projectTemplateSettings || intakeSettings) && scope.split('/')[2];
  const settingsTeam = settingsTeamId && get('teams', settingsTeamId);
  const title = page === 'settings' && id === 'audit' ? 'Audit log'
    : page === 'settings' && id === 'deleted-teams' ? 'Recently deleted teams'
    : page === 'settings' && id === 'api' ? 'API and webhooks'
    : cycleArchive ? 'Archived cycles' : planningArchive || documentArchive ? `${section === 'deleted' ? 'Recently deleted' : 'Archived'} ${id}`
    : intakeSettings || page === 'intake' ? 'Request forms'
    : page === 'requests' ? 'Customer requests'
    : page === 'reviews' ? 'Reviews'
    : page === 'automations' ? 'Automations'
    : page === 'releases' ? item?.name || 'Releases'
    : page === 'insights' ? 'Insights'
    : page === 'documents' ? item?.title || deletedDocument?.title || 'Documents'
    : projectTemplateSettings ? 'Project templates'
    : projectStatusSettings ? 'Project statuses'
    : page === 'archive' && id === 'deleted' ? 'Recently deleted' : page === 'triage' ? 'Triage' : labelSettings ? projectLabelSettings ? 'Project labels' : 'Issue labels' : templateSettings ? 'Issue templates' : workflow ? 'Team workflow' : view?.name || item?.name || ({ home: 'Home', inbox: 'Inbox', issues: 'All issues', mine: 'My issues', drafts: 'Drafts', archive: 'Archive', initiatives: 'Initiatives', projects: 'Projects', cycles: 'Cycles', views: 'Saved views', settings: 'Workspace settings' })[page] || 'Workspace';
  const newAction = documentList ? 'document' : collection ? 'project' : teamCycleDirectory ? 'cycle'
    : (!id && page === 'views') || (teamPage && section === 'views') ? 'view'
    : page === 'automations' ? 'automation' : page === 'releases' ? 'release' : page === 'initiatives' && !id ? 'initiative' : page === 'cycles' && !id && !view ? 'cycle' : 'issue';
  const canCreate = !['archive', 'settings', 'intake', 'requests', 'reviews', 'insights'].includes(page) && !['recurrences', 'insights', 'settings'].includes(section) && !project?.archived_at && !deletedPlanning
    && !(page === 'cycles' && item?.archived_at) && (!['initiatives', 'releases'].includes(page) || !id) && (page !== 'automations' || automationTeams().length) && (page !== 'triage' || item?.can_triage)
    && (documentList ? documentsState.canCreate : page !== 'documents'
      && (newAction === 'issue' ? data.teams.length : data.role !== 'guest' && (newAction !== 'cycle' || data.teams.length)));
  const inlineTitle = Boolean(collection || project) || !['projects', 'cycles', 'settings'].includes(page);
  const cycleTeam = page === 'cycles' && item ? get('teams', item.team_id) : null;
  const kind = id && !collection ? ({ initiatives: 'Initiatives', projects: 'Projects', cycles: 'Cycles', triage: item?.name, documents: 'Documents', releases: 'Releases' })[page] : '';
  const projectCrumb = project && view?.config.attached ? `<a href="#projects/${escape(item.id)}">${escape(item.name)}</a><span class="breadcrumb-separator" aria-hidden="true">›</span>` : '';
  const titleMarkup = projectCrumb + (inlineTitle ? `<h1>${escape(title)}</h1>` : `<strong>${escape(title)}</strong>`);
  const teamSuffix = teamPage ? `<span class="breadcrumb-separator" aria-hidden="true">›</span><span>${({ home: 'Home', cycles: 'Cycles', documents: 'Documents', projects: 'Projects', views: 'Views', recurrences: 'Recurring issues', insights: 'Insights' })[section] || 'Issues'}</span>` : '';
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
      <div class="breadcrumb">${teamPage ? icon(item.visibility === 'private' ? 'lock' : 'team', `team-header-icon ${escape(item.color)}`) : ''}${kind ? `${cycleTeam ? `<a href="#team/${cycleTeam.id}/cycles" title="${escape(cycleTeam.name)} cycles">Cycles</a>` : ['documents', 'initiatives'].includes(page) || project ? `<a href="#${page}">${escape(kind)}</a>` : `<span>${escape(kind)}</span>`}<span class="breadcrumb-separator" aria-hidden="true">›</span>` : ''}${titleMarkup}${teamSuffix}${favorite}</div>
      <span class="sync-status" id="sync-status" role="status" data-active="${liveStatus === 'Live'}">${liveStatus}</span>
      <button class="button search-button" data-action="search" aria-label="Search workspace"><span class="search-icon" aria-hidden="true"></span> <span>Search</span> <span class="shortcut">${hint('Control or Command K', /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K')}</span></button>
      ${canCreate ? `<button class="button new-resource" data-action="create-${newAction}">${icon('plus')} New ${newAction}</button>` : ''}
      ${view ? `<button type="button" class="icon-button" data-action="share-view" aria-label="${view.can_manage && !view.config.attached && data.role !== 'guest' ? 'Share view' : 'View access'}" title="${view.can_manage && !view.config.attached && data.role !== 'guest' ? 'Share view' : 'View access'}">${icon('link')}</button>` : ''}
      ${initiativeActions}
      ${page === 'documents' && item ? documentHeaderActions(item) : ''}
    </header><div class="workspace-content" id="page-content"></div>`;
  const pageContent = document.querySelector('#page-content');
  if (page === 'settings' && data.role === 'owner') {
    const back = '<a class="button" href="#settings">Workspace settings</a>';
    if (id === 'audit') showAuditLog(pageContent, back);
    else if (id === 'deleted-teams') showDeletedTeams(pageContent);
    else if (id === 'api') showDeveloperSettings(pageContent, back);
    else if (settingsTeam?.retired_at || workflow && item.retired_at) {
      const retiredTeam = settingsTeam || item;
      pageContent.innerHTML = heading(retiredTeam.name, 'Restore this team before changing its settings.',
        '<a class="button compact" href="#settings?focus=settings-teams">Teams and access</a>');
    }
    else if (labelSettings && (!settingsTeamId || settingsTeam)) pageContent.innerHTML = heading(title, settingsTeam?.name || data.workspace.name, back) + labelsPage(settingsTeam, projectLabelSettings);
    else if (templateSettings && (!settingsTeamId || settingsTeam)) pageContent.innerHTML = heading(title, settingsTeam?.name || data.workspace.name, back) + templatesPage(settingsTeam);
    else if (projectTemplateSettings && (!settingsTeamId || settingsTeam)) pageContent.innerHTML = heading(title, settingsTeam?.name || data.workspace.name, back) + projectTemplatesPage(settingsTeam);
    else if (projectStatusSettings) pageContent.innerHTML = heading(title, data.workspace.name, back) + projectStatusesPage();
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
  } else if (page === 'insights' && !id || teamPage && section === 'insights') {
    if (data.role === 'guest') pageContent.innerHTML = empty('Insights unavailable', 'Insights are available to workspace members.');
    else showInsights(pageContent, teamPage ? id : undefined);
  } else if (page === 'reviews' && !id) {
    pageContent.innerHTML = data.reviewSetup ? reviewsPage(data.reviewSetup, reviewDemoOpen, data, issue => issueLink(issue)) : empty('Reviews unavailable', 'Reviews are available to workspace members.');
    if (focusedReview && data.reviewSetup) {
      const action = focusedReview.dataset.action;
      const next = action && Array.from(pageContent.querySelectorAll('[data-action]')).find(button =>
        button.dataset.action === action && button.dataset.id === focusedReview.dataset.id);
      const fallback = focusedReview.matches('summary') ? 'summary'
        : action === 'review-dismiss' || focusedReview.id === 'reviews-requests' ? '#reviews-requests' : '#reviews-intro-title';
      (next || pageContent.querySelector(fallback))
        ?.focus({ preventScroll: true });
    }
  } else if (page === 'automations' && !id) {
    pageContent.innerHTML = automationsPage(data, issue => issueLink(issue, 'automations'));
  } else if (page === 'releases') {
    pageContent.innerHTML = !id ? releaseDirectory(data)
      : item ? releaseDetail(item, data, { issueHref: issue => issueLink(issue, `releases/${id}`), statusIcon, renderMarkdown })
        : empty('Release unavailable', 'The release may have been deleted or your access may have changed.');
  } else if (page === 'requests') {
    showCustomerPage(pageContent, id, section);
  } else if (page === 'intake') {
    const team = get('teams', currentRoute().team);
    if (id) showIntakeRequest(id);
    else pageContent.innerHTML = (team ? heading(team.name) : '') + intakeDirectory(data.intakeForms, team, data.role === 'owner');
  } else if (page === 'archive' && id === 'deleted' && data.role !== 'guest') {
    pageContent.classList.add('work-list-page');
    pageContent.innerHTML = recentlyDeletedPage();
    updateDeletedIssueSelection();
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
    else if (item) {
      renderDocument(pageContent, item);
      restoreCommentFocus(focusedComment);
    }
    else pageContent.innerHTML = empty('Document unavailable', 'The document may have moved or your access may have changed.');
  } else if (deletedPlanning) {
    const kind = page === 'projects' ? 'project' : 'initiative';
    pageContent.innerHTML = heading(deletedPlanning.name, `Deleted. Recover by ${dateLabel(deletedPlanning.recover_until, true)}.`,
      `<button class="button primary" type="button" data-action="recover-${kind}" data-id="${escape(deletedPlanning.id)}">Recover ${kind}</button>`);
  } else if (page === 'home' && !id || teamPage && section === 'home') {
    pageContent.innerHTML = workspaceHome(teamPage ? item : null);
  } else if (teamCycleDirectory) {
    const fallback = ['current', 'upcoming'].includes(cycleShortcut) ? `No ${cycleShortcut} cycle scheduled.` : '';
    if (cycleShortcut === 'calendar') {
      pageContent.classList.add('cycle-calendar-page');
      const month = new URLSearchParams(location.hash.split('?')[1]).get('month');
      const today = cycleCalendarDay(Date.now(), item.cycle_timezone);
      pageContent.innerHTML = heading('Cycle calendar', '', cycleNavigation(item, null, true))
        + cycleCalendarView(item, cyclesFor(item.id), month, today, cycleState);
      if (calendarFocus) {
        const attribute = calendarFocus.calendarControl ? 'data-calendar-control' : 'data-calendar-event';
        const key = calendarFocus.calendarControl || calendarFocus.calendarEvent;
        const control = key && [...pageContent.querySelectorAll(`[${attribute}="${CSS.escape(key)}"]`)].find(link => link.getClientRects().length);
        if (control || key) (control || pageContent.querySelector('#cycle-calendar-month'))?.focus({ preventScroll: true });
      }
    } else pageContent.innerHTML = heading('Cycles', fallback, cycleNavigation(item)) + cycleDirectory(item);
  } else if (page === 'team' && section === 'settings') {
    showTeamAdministration(pageContent, item);
  } else if (teamPage && section === 'views') {
    pageContent.classList.add('view-catalog-page');
    pageContent.innerHTML = viewDirectory(item);
  } else if (teamPage && section === 'recurrences' && data.role !== 'guest') {
    pageContent.innerHTML = teamRecurrencePage(item);
  } else if (collection) {
    pageContent.classList.add('projects-page');
    pageContent.innerHTML = projectDirectory(collection);
    const board = pageContent.querySelector('.project-board');
    if (board && previousBoard?.dataset.boardKey === board.dataset.boardKey) board.scrollLeft = previousBoard.scrollLeft;
    const table = pageContent.querySelector('.project-table-scroll');
    if (table) {
      sizeProjectTable(table.querySelector('table'));
      if (previousProjectTable?.dataset.tableKey === table.dataset.tableKey) table.scrollLeft = previousProjectTable.scrollLeft;
      renderProjectSelection();
      if (focusedProjectCheck) {
        const selector = `[data-project-check="${CSS.escape(focusedProjectCheck)}"]`;
        const inGroup = focusedProjectGroup && table.querySelector(`tbody[data-project-group="${CSS.escape(focusedProjectGroup)}"] ${selector}`);
        (inGroup || table.querySelector(selector))?.focus({ preventScroll: true });
      }
    } else projectSelection.clear();
    const viewport = pageContent.querySelector('.roadmap-viewport');
    if (viewport) positionRoadmap(viewport, previousRoadmap);
  } else if (project) {
    renderProject(pageContent, project, section, view);
    restoreCommentFocus(focusedComment);
  } else if (page === 'initiatives' && data.role !== 'guest' && (!id || item)) {
    pageContent.classList.add('initiative-page');
    if (item && roadmap.id !== id) roadmap = { ...roadmap, id, pivot: todayDay(), status: '', dependency: '', linkScope: 'all' };
    pageContent.innerHTML = item ? initiativeDetail(data, item, ['projects', 'activity'].includes(section) ? section : 'overview', roadmap, avatar,
      projects => timelineProjectGroups(projects.map(project => ({ project, health: updatesFor(project.id)[0]?.health })), roadmap),
      projectGroupOptions())
      : initiativeDirectory(data, initiativeDisplay(), currentInitiativeFilters(), avatar, collapsedInitiatives(), initiativePreviewId, view, planningRulesChip());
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
  const issueBoard = main.querySelector('#issue-results .board');
  if (issueBoard && previousIssueBoard?.dataset.boardScope === issueBoard.dataset.boardScope
    && previousIssueBoard.dataset.grouping === issueBoard.dataset.grouping
    && previousIssueBoard.dataset.swimlaneGroup === issueBoard.dataset.swimlaneGroup) {
    issueBoard.scrollLeft = issueBoardScroll;
    issueBoard.scrollTop = issueBoardTop;
    if (focusedIssueBoard) issueBoard.focus({ preventScroll: true });
  }
  renderDetail(page === 'inbox' ? null : currentRoute().issue);
  if (page === 'inbox' && focusInboxTitle) {
    focusInboxTitle = false;
    const activeRow = main.querySelector('.inbox-row-active .inbox-link');
    const target = singlePaneQueue.matches || inboxListOnly || !activeRow ? document.querySelector('#inbox-issue-title') : activeRow;
    target?.focus({ preventScroll: true });
  }
  if (focusedIssueId && !issueDialog.open) visibleIssueLinks().find(link => link.dataset.issueLink === focusedIssueId)?.focus({ preventScroll: true });
  if (groupFocusSelector && !issueDialog.open) main.querySelector(`#issue-results ${groupFocusSelector}`)?.focus({ preventScroll: true });
  if (focusedRowActionId && !issueDialog.open) rowActionTrigger(focusedRowActionId)?.focus({ preventScroll: true });
  if (focusedCycleAdd) pageContent.querySelector('[data-action="add-issues-to-cycle"]')?.focus({ preventScroll: true });
  if (focusedListMenu) main.querySelector(`[popovertarget="${CSS.escape(focusedListMenu)}"]`)?.focus({ preventScroll: true });
  if (focusedProperty) focusProjectProperty(focusedProperty);
  if (project && focusedMilestone) focusMilestone(project.id, focusedMilestone);
  if (focusedResource && item) focusResourceLink(page === 'projects' ? 'project' : 'initiative', item.id, focusedResource);
  if (project && focusedProjectDocument) {
    (main.querySelector(`[data-project-document="${CSS.escape(focusedProjectDocument)}"] a`)
      || main.querySelector('[data-action="link-project-document"]'))?.focus({ preventScroll: true });
  }
  if (focusedConnection) main.querySelector(`.roadmap-connect[data-id="${CSS.escape(focusedConnection)}"]`)?.focus({ preventScroll: true });
  if (focusedConnector) roadmapConnector(focusedConnector.id, focusedConnector.target)?.focus({ preventScroll: true });
  if (focusedViewport) main.querySelector('.roadmap-viewport')?.focus({ preventScroll: true });
  if (focusedProjectTab) [...main.querySelectorAll('.project-detail-nav a.tab')].find(link => link.hash === focusedProjectTab)?.focus({ preventScroll: true });
  if (['manage-project-initiatives', 'manage-project-labels', 'transfer-project-ownership'].includes(focusedProjectPicker)) {
    main.querySelector(`[data-action="${focusedProjectPicker}"]`)?.focus({ preventScroll: true });
  }
  if (focusedCustomers) main.querySelector('#project-customers')?.focus({ preventScroll: true });
  if (focusedProjectOwner) main.querySelector('[data-project-owner]')?.focus({ preventScroll: true });
  if (focusedHomeLayout) main.querySelector('[data-action="edit-home-layout"]')?.focus({ preventScroll: true });
  if (settingsAction) main.querySelector(settingsAction)?.focus({ preventScroll: true });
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
  if (state.container) return formDialog.open && state.container.isConnected && editing?.composerIntake === state;
  return intakeRequest === state && currentRoute().page === `${state.publicLink ? 'request' : 'intake'}/${state.key}`;
}

function showInsights(container, teamId) {
  const query = location.hash.split('?')[1];
  const route = new URLSearchParams(query);
  const dashboard = route.get('dashboard');
  const capacity = route.get('capacity');
  const editDashboard = route.get('edit_dashboard');
  const editChart = route.get('edit_chart');
  const editBoard = data.insightDashboards.find(board => board.id === editDashboard && board.can_manage);
  const nav = insightsNavigation(teamId, dashboard, editBoard && dashboardLink(editBoard.team_id, editBoard.id), capacity);
  if (capacity) {
    showCycleCapacity(container, teamId, capacity, route.get('unit'), nav);
    return;
  }
  if (dashboard) {
    showInsightDashboard(container, teamId, dashboard, nav);
    return;
  }
  container.innerHTML = nav + insightsPage(data.teams, teamId, query);
  const form = container.querySelector('#insights-filters');
  syncInsightsFilters(form);
  form.elements.metric.addEventListener('change', () => syncInsightsFilters(form));
  const params = insightsParams(form);
  const results = container.querySelector('#insights-results');
  const finish = markup => {
    if (!results.isConnected) return;
    results.innerHTML = markup;
    results.setAttribute('aria-busy', 'false');
    if (focusInsightsReport === location.hash) {
      focusInsightsReport = undefined;
      results.querySelector('[tabindex="-1"]')?.focus({ preventScroll: true });
    }
  };
  api(`/api/insights?${params}`).then(report => {
    finish(insightsResults(report, params, issue => routeWithParameter('issue', issue.identifier), editBoard && editChart));
  }).catch(error => {
    finish(`<p class="insights-empty" role="alert" tabindex="-1">${escape(error.message)}</p>`);
  });
}

function showCycleCapacity(container, teamId, requested, unit, nav) {
  const cycles = data.cycles.filter(cycle => !teamId || cycle.team_id === teamId);
  const active = cycles.filter(cycle => !cycle.archived_at);
  const status = cycle => cycleState(cycle);
  const selected = requested === 'current' ? (active.find(cycle => status(cycle) === 'Current')
    || active.findLast(cycle => status(cycle) === 'Upcoming') || active[0] || cycles[0])?.id : requested;
  container.innerHTML = nav + cycleCapacityPage(cycles, selected, unit, id => get('teams', id)?.name, teamId);
  const panel = container.querySelector('#cycle-capacity-results');
  if (!panel) return;
  const query = new URLSearchParams({ cycle: selected, ...(unit ? { unit } : {}) });
  const finish = markup => {
    if (!panel.isConnected) return;
    panel.innerHTML = markup;
    panel.setAttribute('aria-busy', 'false');
    if (focusInsightsReport === location.hash) {
      focusInsightsReport = undefined;
      panel.querySelector('[tabindex="-1"]')?.focus({ preventScroll: true });
    }
  };
  if (!cycles.some(cycle => cycle.id === selected)) {
    finish('<p role="alert" tabindex="-1" class="insights-empty">This cycle is unavailable.</p>');
    return;
  }
  api(`/api/insights/capacity?${query}`)
    .then(report => {
      if (!panel.isConnected) return;
      finish(cycleCapacityResults(report));
      if (focusCycleAvailability?.route === location.hash) {
        focusCycleAvailability = undefined;
        panel.querySelector('#cycle-availability-title')?.focus({ preventScroll: true });
      }
      const root = panel.querySelector('[data-cycle-progress]');
      if (!root) return;
      const key = report.cycle.id + '/' + report.unit;
      if (cycleProgressState?.key !== key) cycleProgressState = { key, route: location.hash, viewer: data.viewer };
      connectCycleProgress(root, report, cycleProgressState);
      const focus = cycleProgressState.focus;
      cycleProgressState.focus = undefined;
      if (focus && document.activeElement === document.body) {
        root.querySelector(`[data-progress-focus="${CSS.escape(focus)}"]:not(:disabled)`)?.focus({ preventScroll: true });
      }
    })
    .catch(error => finish(`<p role="alert" tabindex="-1" class="insights-empty">${escape(error.message)}</p>`));
}

function editCycleAvailability(control) {
  const cycle = get('cycles', control.dataset.cycle);
  if (!cycle) return;
  const person = JSON.parse(control.dataset.person);
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
    .map((name, index) => ({ id: index + 1, name }));
  openForm('Set cycle availability', 'cycle-availability', `<p class="form-context">${escape(person.name)} · ${escape(cycle.name)}</p>
    <p class="field-hint">${cycle.start_date} through ${cycle.end_date}</p>
    ${checklist('workingDays', 'Working days', days, person.workingDays ?? [1, 2, 3, 4, 5])}
    ${input('dailyHours', 'Hours per working day', (person.dailyMinutes ?? 480) / 60, 'number', 'min="0" max="24" step="any" required')}
    ${textArea('daysOff', 'Days off (YYYY-MM-DD, one per line)', person.daysOff?.join('\n'), 5000)}`,
  'Save availability', cycle.id);
  editing.personId = person.id;
  editing.version = person.version;
}

function showInsightDashboard(container, teamId, id, nav) {
  const boards = data.insightDashboards.filter(board => (board.team_id || undefined) === teamId);
  if (id === 'all') {
    container.innerHTML = nav + insightDashboardList(boards, teamId);
    return;
  }
  if (!boards.some(board => board.id === id)) {
    container.innerHTML = nav + empty('Dashboard unavailable', 'This dashboard may have been removed or your access may have changed.');
    return;
  }
  container.innerHTML = nav + '<div id="insight-dashboard" aria-busy="true"><p class="loading" role="status">Loading dashboard…</p></div>';
  const panel = container.querySelector('#insight-dashboard');
  panel.dataset.id = id;
  api(`/api/insights/dashboards/${id}`).then(board => {
    if (!panel.isConnected) return;
    panel.dataset.version = board.version;
    panel.innerHTML = insightDashboardPage(board);
    panel.setAttribute('aria-busy', 'false');
    if (focusInsightChart?.dashboard === id) {
      (panel.querySelector(`#${CSS.escape(focusInsightChart.chart)}`) || panel.querySelector('#insight-dashboard-title'))?.focus({ preventScroll: true });
      focusInsightChart = undefined;
    }
  }).catch(error => {
    if (!panel.isConnected) return;
    panel.setAttribute('aria-busy', 'false');
    panel.innerHTML = empty('Dashboard unavailable', error.message);
  });
}

function newInsightDashboardForm() {
  const { page, id } = context();
  const team = page === 'team' ? get('teams', id) : null;
  const shared = team ? team.is_team_member : data.role === 'owner';
  const choices = [{ id: 'private', name: 'Personal' }, ...(shared ? [{ id: 'shared', name: team ? 'Shared with team viewers' : 'Shared with workspace members' }] : [])];
  openForm('New dashboard', 'insight-dashboard-create', `${input('title', 'Title', '', 'text', 'required maxlength="100" autofocus')}
    ${field('visibility', 'Visibility', choices, 'private', null)}`, 'Create dashboard');
  editing.teamId = team?.id;
}

async function insightChartForm(control) {
  const { page, id } = context();
  const teamId = page === 'team' ? id : null;
  const params = new URLSearchParams(control.dataset.query);
  const team = params.get('team');
  const route = new URLSearchParams(location.hash.split('?')[1]);
  const editBoard = data.insightDashboards.find(board => board.can_manage && board.id === route.get('edit_dashboard'));
  const choices = data.insightDashboards.filter(board => board.can_manage
    && (board.team_id ? board.team_id === team : board.visibility === 'private' || !team));
  let chart;
  if (route.has('edit_dashboard')) {
    if (!editBoard) throw new Error('You no longer have permission to edit this dashboard.');
    const loaded = await api(`/api/insights/dashboards/${editBoard.id}`);
    chart = loaded.charts.find(item => item.id === route.get('edit_chart'));
    if (!chart || Number(route.get('edit_version')) !== loaded.version) throw new Error('This dashboard changed. Reopen the chart from its dashboard.');
  }
  const destinations = choices.map(board => ({ id: board.id, name: `${board.title} · ${board.team_id ? get('teams', board.team_id).name : 'Workspace'}` }));
  const title = chart?.title || control.dataset.title;
  const range = [{ id: 'fixed', name: 'Keep these dates' }, { id: 'rolling', name: 'Always end today' }];
  openForm(chart ? 'Edit saved chart' : 'Save chart', 'insight-chart-save',
    `${input('title', 'Chart title', title, 'text', 'required maxlength="100" autofocus')}
      ${chart ? '' : destinations.length ? field('dashboard', 'Dashboard', destinations, destinations[0].id, null)
        : input('dashboard_title', 'New personal dashboard', '', 'text', 'required maxlength="100"')}
      ${params.get('metric') === 'workload' ? '' : field('range', 'Date range', range, chart?.rangeDays ? 'rolling' : 'fixed', null)}`, 'Save chart');
  const select = formDialog.querySelector('select[name=dashboard]');
  if (select) choices.forEach((board, index) => { select.options[index].dataset.version = board.version; });
  Object.assign(editing, { query: control.dataset.query, teamId, chartId: chart?.id, dashboardId: chart && editBoard.id,
    dashboardVersion: chart && Number(route.get('edit_version')) });
}

async function submitInsightDashboard(form) {
  const { kind, id, teamId, query, chartId, dashboardId, dashboardVersion, version } = editing;
  const fields = Object.fromEntries(new FormData(form));
  let board;
  if (kind === 'insight-dashboard-create') {
    board = await api('/api/insights/dashboards', 'POST', { ...fields, team_id: teamId });
  } else if (kind === 'insight-chart-save') {
    const chart = { title: fields.title, query, range: fields.range || 'fixed' };
    const target = dashboardId || fields.dashboard;
    board = target ? await api(`/api/insights/dashboards/${target}`, 'PATCH', {
      ...chart, action: chartId ? 'edit-chart' : 'add-chart', chart_id: chartId,
      version: chartId ? dashboardVersion : Number(form.elements.dashboard.selectedOptions[0].dataset.version),
    }) : await api('/api/insights/dashboards', 'POST', { title: fields.dashboard_title, visibility: 'private', team_id: teamId, chart });
  } else {
    const remove = kind === 'insight-dashboard-delete';
    const action = kind === 'insight-chart-remove' ? 'remove-chart' : 'rename';
    board = await api(`/api/insights/dashboards/${id}`, remove ? 'DELETE' : 'PATCH', { ...fields, action, version, chart_id: chartId });
  }
  formDialog.close();
  data = await api();
  const link = dashboardLink(board.team_id, kind === 'insight-dashboard-delete' ? 'all' : board.id);
  if (location.hash === link) render();
  else location.hash = link;
}

function showCustomerPage(container, formId, requestId) {
  if (formId === 'customer') {
    container.innerHTML = customerDetail(get('customers', requestId), data, { issueHref: issue => issueLink(issue, scope), statusIcon: issueStatusIcon, projectIcon: projectStatusIcon, renderMarkdown, canEdit: canEditNeeds });
    return;
  }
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
  else container.innerHTML = requestDirectory(directory, data, customerFilters, currentRoute().tab);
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
  const accounts = main.querySelector('#customer-account-results');
  if (accounts) accounts.innerHTML = customerRows(data, customerFilters, currentRoute().tab === 'archived-accounts');
}

function customerAccountForm(account) {
  const scopes = [...(data.role === 'guest' ? [] : [{ id: 'workspace', name: 'All members' }]), ...data.teams.filter(team => team.is_team_member).map(team => ({ id: team.id, name: `${team.name} reviewers` }))];
  if (!account && !scopes.length) return;
  const amount = (name, label, value) => input(name, label, value ?? '', 'number', 'min="0" max="1000000000000" step="1" inputmode="numeric"');
  openForm(account ? 'Edit customer' : 'New customer', 'customer-account',
    `${input('name', 'Name', account?.name, 'text', 'required maxlength="120" autofocus')}
      <div class="form-grid">${field('status', 'Status', customerStatuses, account?.status || 'active', null)}
      ${input('tier', 'Tier', account?.tier || '', 'text', 'maxlength="40" list="customer-tiers"')}<datalist id="customer-tiers">${customerTiers(data.customers).map(tier => `<option value="${escape(tier.name)}"></option>`).join('')}</datalist>
      ${amount('revenue', 'Revenue', account?.revenue)}${amount('size', 'Size (people)', account?.size)}
      ${field('owner_id', 'Owner', customerOwners(account), account?.owner_id, 'No owner')}
      ${account ? '' : field('scope', 'Visible to', scopes, scopes[0].id, null)}</div>
      ${input('website', 'Website', account?.website || '', 'url', 'maxlength="2048" placeholder="https://"')}${textArea('notes', 'Notes', account?.notes, 2000)}`,
  account ? 'Save changes' : 'Add customer', account?.id);
  editing.account = account;
}

function customerOwners(account) {
  return data.people.filter(person => person.id === account?.owner_id || data.initiativeOwners.includes(person.id));
}

function canEditNeeds(kind, item) {
  return data.role !== 'guest' && (kind === 'issue' ? !issueReadOnly(item) : Boolean(item.can_comment));
}

function customerNeedForm(kind, item, need, remove = false) {
  if (!item || !canEditNeeds(kind, item)) return;
  const customers = data.customers.filter(customer => !customer.archived_at || customer.id === need?.customer_id);
  const title = remove ? 'Remove customer request' : need ? 'Edit customer request' : 'Add customer request';
  openForm(title, 'customer-need', `<p class="form-context">${escape(kind === 'issue' ? `${item.identifier} · ${item.title}` : item.name)}</p>${remove ? `<p>Remove this request from ${escape(get('customers', need.customer_id).name)}? This can’t be undone.</p>`
    : `${field('customer_id', 'Customer', customers, need?.customer_id, need ? null : 'Choose a customer', true)}
      ${markdownEditor({ name: 'body', id: 'customer-need-body', label: 'What they asked for', value: need?.body || '', max: 5000 })}
      <label class="setting-check"><input type="checkbox" name="important" ${need?.important ? 'checked' : ''}> Important to this customer</label>`}`,
  remove ? 'Remove request' : need ? 'Save changes' : 'Add request', need?.id);
  Object.assign(editing, { needKind: kind, itemId: item.id, version: need?.version, remove });
}

function customerMergeForm(customer) {
  const targets = customerMergeTargets(customer, data);
  if (!targets.length) return;
  openForm('Merge customer', 'customer-merge', `<p class="form-context">${escape(customer.name)}</p>
    ${field('target_id', 'Merge into', targets, '', 'Choose a customer', true)}
    <p>All requests from ${escape(customer.name)} move to the customer you choose, and any details missing there are filled in. Then ${escape(customer.name)} is deleted. This can’t be undone.</p>
    ${customer.team_id ? '<p class="muted">If the other customer is visible to all members, these requests and notes will be too.</p>' : ''}`, 'Merge and delete', customer.id);
  editing.account = customer;
}

async function submitCustomerMerge(form) {
  const { account } = editing;
  const target = get('customers', form.elements.target_id.value);
  await api(`/api/customer-accounts/${account.team_id || 'workspace'}/${account.id}/merge`, 'POST', { target_id: target.id, version: account.version, target_version: target.version });
  formDialog.close();
  location.hash = `#requests/customer/${target.id}`;
  await refreshQueueState();
  toast(`Merged into ${target.name}`);
}

async function submitCustomerNeed(form) {
  const { id, needKind, itemId, version, remove } = editing;
  const values = remove ? {} : { customer_id: form.elements.customer_id.value, body: form.elements.body.value, important: form.elements.important.checked };
  await api(`/api/${needKind}s/${itemId}/customer-requests${id ? `/${id}` : ''}`, remove ? 'DELETE' : id ? 'PATCH' : 'POST', { ...values, version });
  formDialog.close();
  await refreshQueueState();
  document.querySelector(`#${needKind}-customers`)?.focus({ preventScroll: true });
  toast(remove ? 'Customer request removed' : 'Customer request saved');
}

function customerRequestForm(item) {
  if (!item?.can_manage) return;
  const accounts = customerPage.directory.customers.filter(account => (account.team_id === item.team_id || !account.team_id)
    && (!account.archived_at || account.id === item.customer_id));
  const issues = data.issues.filter(issue => issue.id !== item.original.id && !issue.archived_at);
  const selected = item.linked_issue?.id || '';
  openForm('Manage request links', 'customer-request',
    `${field('customer_id', 'Customer', accounts, item.customer_id, 'No customer')}
      ${input('tracking_query', 'Find an issue by ID or title', '', 'search', 'maxlength="160"')}
      <label class="form-field">Tracking issue<select name="issue_id">${trackingIssueOptions(issues, '', selected, item.linked_issue)}</select></label>
      <p class="form-context">Requests can follow the same issue while retaining their own source and answers.</p>`, 'Save links', item.request_id);
  editing.request = item;
  editing.candidates = issues;
  editing.selectedIssue = selected;
}

function customerAccountLifecycleForm(account) {
  const archive = !account.archived_at;
  const title = archive ? 'Archive customer' : 'Restore customer';
  const summary = archive ? 'Existing requests stay on their issues. New requests can be added after you restore the customer.'
    : 'New requests can be added for this customer again.';
  openForm(title, 'customer-account-lifecycle', `<p class="form-context">${escape(account.name)}</p><p>${summary}</p>`, title, account.id);
  editing.account = account;
}

async function submitCustomerChange(form) {
  const values = Object.fromEntries(new FormData(form));
  if (editing.kind === 'customer-account') {
    const { account } = editing;
    const { scope: chosen, ...fields } = values;
    for (const name of ['revenue', 'size']) fields[name] = fields[name] === '' ? null : Number(fields[name]);
    await api(`/api/customer-accounts/${account ? `${account.team_id || 'workspace'}/${account.id}` : chosen}`, account ? 'PATCH' : 'POST', { ...fields, version: account?.version });
    toast(account ? 'Customer saved' : 'Customer added');
  } else if (editing.kind === 'customer-account-lifecycle') {
    const account = editing.account;
    const archived = !account.archived_at;
    await api(`/api/customer-accounts/${account.team_id || 'workspace'}/${account.id}`, 'PATCH', { archived, version: account.version });
    toast(archived ? 'Customer archived' : 'Customer restored');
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
  const container = state.container || intakeResponseContainer(state.publicLink);
  if (!container || !activeIntakeRequest(state)) return;
  const focused = container.contains(document.activeElement);
  container.innerHTML = requestPage(state, state.publicLink, Boolean(state.container));
  const form = container.querySelector('[data-intake-response]');
  if (form) syncResponseFields(form, state.config);
  if (focused && state.container) {
    const target = container.querySelector('[data-intake-reload], [name="request-title"], h3, [role="status"]');
    if (target && !target.matches('input, button')) target.tabIndex = -1;
    target?.focus({ preventScroll: true });
  }
}

async function loadIntakeRequest(state) {
  state.loading = true;
  try {
    const config = await api(`/api/intake/${state.publicLink ? 'public/' : ''}${encodeURIComponent(state.key)}`);
    if (!state.unlisted) state.config = config;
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
  const state = requestState(form);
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

function requestState(element) {
  return formDialog.contains(element) ? editing?.composerIntake : intakeRequest;
}

function composerIntakeForms(form) {
  const teamId = form.elements.team_id.value;
  return data.intakeForms.filter(item => item.team_id === teamId);
}

function showComposerIntake(form, id) {
  if (!form || writePending) return;
  const panel = formDialog.querySelector('.composer-intake');
  const container = panel.querySelector('[data-composer-intake-content]');
  const forms = composerIntakeForms(form);
  const selected = forms.find(item => item.id === id);
  const heading = panel.querySelector('h2');
  panel.querySelector('[data-action="choose-composer-intake"]').hidden = !selected;
  panel.hidden = false;
  form.hidden = true;
  formDialog.setAttribute('aria-labelledby', heading.id);
  heading.focus({ preventScroll: true });
  formDialog.scrollTop = 0;
  if (!selected) {
    editing.composerIntake = undefined;
    container.innerHTML = forms.length ? `<ul class="intake-form-list">${forms.map(item => `<li>
      <button type="button" data-action="open-composer-intake" data-id="${escape(item.id)}">${icon('document')}
      <span><strong>${escape(item.name)}</strong>${item.description ? `<small>${escape(item.description)}</small>` : ''}</span><span aria-hidden="true">›</span></button></li>`).join('')}</ul>`
      : '<p role="status">No request forms are available for this team.</p>';
    return;
  }
  const states = editing.composerIntakeStates ??= new Map();
  if (!states.has(id)) states.set(id, { key: id, container, requestId: crypto.randomUUID(), values: { title: form.elements.title.value } });
  const state = editing.composerIntake = states.get(id);
  if (state.unlisted) {
    state.unlisted = false;
    state.error = undefined;
  }
  renderIntakeRequest(state);
  if (!state.config && !state.loading) loadIntakeRequest(state);
}

function backToIssueComposer() {
  if (writePending) return;
  const panel = formDialog.querySelector('.composer-intake');
  if (!panel || panel.hidden) return;
  editing.composerIntake = undefined;
  panel.hidden = true;
  const form = formDialog.querySelector('#editor-form');
  form.hidden = false;
  formDialog.setAttribute('aria-labelledby', 'form-title');
  (form.querySelector('[data-action="choose-composer-intake"]:not([hidden])') || form.elements.title).focus();
}

function syncComposerIntake(forms) {
  const entry = formDialog.open && formDialog.querySelector('.composer-intake-entry');
  if (!entry || JSON.stringify(data.intakeForms) === JSON.stringify(forms)) return;
  data.intakeForms = forms;
  entry.hidden = !composerIntakeForms(entry.form).length;
  const panel = formDialog.querySelector('.composer-intake');
  const state = editing.composerIntake;
  if (!panel.hidden && !state) showComposerIntake(entry.form);
  for (const cached of editing.composerIntakeStates?.values() || []) {
    if (cached.result || cached.unlisted || forms.some(item => item.id === cached.key)) continue;
    cached.config = undefined;
    cached.error = 'This form is unavailable or its access has changed.';
    cached.unlisted = true;
    renderIntakeRequest(cached);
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
  main.querySelector('.queue-menu:popover-open, #row-issue-actions:popover-open, #roadmap-dependency-menu:popover-open')?.hidePopover();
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
  const comment = project && get('projectComments', notification.project_comment_id);
  const reminder = project && notification.project_reminder_id;
  const view = route.notice && notification?.view_id && inboxResource(notification);
  const previewRecord = route.notice && (issue || documentItem || update || comment || reminder || view) ? { id: notification.id } : issue;
  displayQueuePreview(detail, previewRecord, view ? inboxSavedViewPreview(view, notification)
    : reminder ? inboxProjectReminderPreview(project, notification) : update || comment ? inboxPlanningUpdatePreview(project || initiative, update || comment, notification)
    : documentItem ? inboxDocumentPreview(documentItem, notification) : issue ? inboxPreview(issue, notification) : requested
    ? '<div class="queue-detail-empty"><h2 id="inbox-issue-title" tabindex="-1">Notification unavailable</h2><button type="button" class="button compact" data-action="close-inbox-preview">Back to inbox</button></div>'
    : `<div class="queue-detail-empty"><span class="inbox-empty-icon" aria-hidden="true">${icon('inbox')}</span><strong>${unread.length ? `${unread.length} unread ${unread.length === 1 ? 'notification' : 'notifications'}` : 'You’re caught up'}</strong>${items.length ? '<p>Select a notification to see its details.</p>' : ''}</div>`, requested);
}

function findInboxNotice(id) {
  return data.inbox.find(notice => inboxNoticeId(notice) === id);
}

function inboxResource(notice) {
  if (notice.view_id) return get('views', notice.view_id);
  if (notice.initiative_id) return get('initiatives', notice.initiative_id);
  if (notice.project_id) return get('projects', notice.project_id);
  return notice.document_id ? get('documents', notice.document_id) : get('issues', notice.issue_id);
}

const projectUpdateLink = update => `#projects/${update.project_id}/activity?focus=project-update-${update.id}`;

function inboxSavedViewPreview(view, notice) {
  const actor = get('people', notice.actor_id);
  return `<header class="queue-detail-header"><button class="icon-button" type="button" data-action="close-inbox-preview" aria-label="Back to inbox">${icon('back')}</button>
    <a class="button compact" href="${escape(savedViewRoute(view))}">Open view ${icon('external')}</a></header>
    <div class="queue-detail-body"><div class="inbox-detail-event">${avatar(actor)}<span>${escape(inboxActivity(notice, actor))} · ${escape(timestamp(notice.updated_at))}</span></div>
      <h2 id="inbox-issue-title" tabindex="-1">${escape(view.name)}</h2><div class="inbox-detail-actions">${notificationActions(notice)}</div></div>`;
}

function inboxProjectReminderPreview(project, notice) {
  return `<header class="queue-detail-header"><button class="icon-button" type="button" data-action="close-inbox-preview" aria-label="Back to inbox">${icon('back')}</button>
    <a class="button compact" href="#projects/${project.id}/activity?focus=post-project-update">Go to project updates ${icon('external')}</a></header>
    <div class="queue-detail-body"><div class="inbox-detail-event">${icon('clock')}<span>Project update due ·
      <time datetime="${new Date(notice.due_at).toISOString()}">${escape(timestamp(notice.due_at))}</time></span></div>
      <h2 id="inbox-issue-title" tabindex="-1">${escape(project.name)}</h2>
      <div class="inbox-detail-actions">${notificationActions(notice)}</div></div>`;
}

function inboxPlanningUpdatePreview(item, update, notification) {
  const actor = get('people', update.author_id) || inboxDocumentActor(notification);
  const comment = notification.project_comment_id;
  const link = comment ? `#projects/${update.project_id}?focus=page-comment-${update.id}` : notification.initiative_id ? initiativeUpdateLink(update) : projectUpdateLink(update);
  return `<header class="queue-detail-header"><button class="icon-button" type="button" data-action="close-inbox-preview" aria-label="Back to inbox">${icon('back')}</button>
    <a class="button compact" href="${link}">${comment ? 'Open comment' : 'Open update'} ${icon('external')}</a></header>
    <div class="queue-detail-body"><div class="inbox-detail-event">${avatar(actor)} <span>${escape(inboxActivity(notification, actor))}
      · <time datetime="${update.created_at}">${escape(timestamp(update.created_at))}</time></span></div>
      <h2 id="inbox-issue-title" tabindex="-1">${escape(item.name)}</h2>
      ${comment ? update.quote ? `<blockquote class="comment-quote">${escape(update.quote)}</blockquote>` : '' : `<div class="preview-meta">${healthBadge(update.health)}</div>`}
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
  const target = notification.comment_id ? `page-comment-${notification.comment_id}` : 'document-content';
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

function showAuditLog(container, back) {
  const params = new URLSearchParams(location.hash.split('?')[1]);
  container.innerHTML = heading('Audit log', data.workspace.name, back) + auditFilters(params);
  const results = container.querySelector('#audit-results');
  const finish = markup => {
    if (!results.isConnected) return;
    results.innerHTML = markup;
    results.setAttribute('aria-busy', 'false');
    if (focusAuditResults === location.hash) {
      focusAuditResults = undefined;
      results.querySelector('[tabindex="-1"]')?.focus({ preventScroll: true });
    }
  };
  api(`/api/settings/audit?${params}`).then(page => finish(auditResults(page, params)))
    .catch(error => finish(`<p role="alert" tabindex="-1">${escape(error.message)}</p>`));
}

let developerSettings;

async function showDeveloperSettings(container = main.querySelector('#page-content'), back = '<a class="button" href="#settings">Workspace settings</a>') {
  const show = markup => { container.innerHTML = heading('API and webhooks', data.workspace.name, back) + markup; };
  const open = [...container.querySelectorAll('details[data-webhook][open]')].map(item => item.dataset.webhook);
  if (!container.querySelector('#webhooks')) show('<p class="muted" role="status">Loading…</p>');
  try {
    developerSettings = await api('/api/webhooks');
    if (!container.isConnected || currentRoute().page !== 'settings/api') return;
    show(developerPage(developerSettings, data.teams));
    for (const id of open) container.querySelector(`details[data-webhook="${CSS.escape(id)}"]`)?.setAttribute('open', '');
  } catch (error) {
    if (container.isConnected) show(`<p role="alert">${escape(error.message)}</p>`);
  }
}

async function showApiKeys() {
  openForm('API keys', 'api-keys', `${keyList(await api('/api/api-keys'))}<button type="button" class="button" data-action="create-api-key">New API key</button>`, 'Done');
}

function showSecret(title, help, value) {
  formDialog.innerHTML = secretReady(title, help, value);
  formDialog.addEventListener('close', () => formDialog.replaceChildren(), { once: true });
  formDialog.querySelector('#new-secret').select();
}

function focusedSettingsAction() {
  const focused = document.activeElement?.closest('#workspace-settings button[data-action]');
  if (!focused) return;
  const { action, id } = focused.dataset;
  return `#workspace-settings button[data-action="${CSS.escape(action)}"]${id ? `[data-id="${CSS.escape(id)}"]` : ''}`;
}

function showSettings(message = 'Loading workspace settings…') {
  const container = document.querySelector('#workspace-settings');
  if (!container) return;
  const focusedHeading = container.contains(document.activeElement) && document.activeElement.matches('h2[tabindex="-1"]')
    ? document.activeElement.id : null;
  const settingsAction = focusedSettingsAction();
  container.innerHTML = settings ? settingsPage(settings, workspaceSetupStatus(settings, data)) : `<p class="muted">${escape(message)}</p>`;
  const anchor = currentRoute().focus;
  if (settings && ['settings-identity', 'settings-people', 'settings-teams', 'settings-reviews'].includes(anchor) && anchor !== currentSettingsAnchor) {
    currentSettingsAnchor = anchor;
    requestAnimationFrame(() => {
      const target = container.querySelector(`#${anchor}`);
      if (currentRoute().focus !== anchor || !target?.isConnected) return;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    });
  } else {
    if (settingsAction) container.querySelector(settingsAction)?.focus({ preventScroll: true });
    else if (focusedHeading) {
      const target = container.querySelector(`#${CSS.escape(focusedHeading)}`);
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    }
    if (!anchor) currentSettingsAnchor = undefined;
  }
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
    const lostAccess = data.role !== updated.role || data.teams.some(team => !updated.teams.some(current => current.id === team.id));
    if (!lostAccess && !writePending) {
      syncComposerIntake(updated.intakeForms);
      syncComposerTemplates(updated);
    }
    const previousLanding = teamIssueLanding(currentRoute());
    const nextLanding = teamIssueLanding(currentRoute(), updated);
    const lostDefaultView = previousLanding?.view && !updated.views.some(view => view.id === previousLanding.view.id);
    const lostTeamAdministration = formDialog.open && editing?.teamAdminId
      && !updated.teams.some(team => team.id === editing.teamAdminId && team.can_manage_team);
    const lostSearchDocument = searchDialog.open && [...searchDialog.querySelectorAll('[data-search-document]')]
      .some(result => !updated.documents.some(item => item.id === result.dataset.searchDocument));
    const currentDocumentId = context().page === 'documents' ? context().id : null;
    const lostDocument = currentDocumentId && get('documents', currentDocumentId) && !updated.documents.some(item => item.id === currentDocumentId);
    const homeDocumentPicker = formDialog.open && ['home-resource', 'remove-home-resource'].includes(editing?.kind);
    const lostHomeDocument = homeDocumentPicker && (editing.homeResourceDocument ? [editing.homeResourceDocument]
      : [...formDialog.querySelectorAll('[data-home-kind="document"] option[value]:not([value=""])')].map(option => option.value))
      .some(id => !updated.documents.some(item => item.id === id && item.published_at && !item.effectively_archived));
    const lostHomeLayout = formDialog.open && editing?.kind === 'home-layout' && (editing.teamId
      ? updated.role === 'guest' || !updated.teams.some(team => team.id === editing.teamId && team.is_team_member) : updated.role !== 'owner');
    const lostCycleAssignment = formDialog.open && editing?.kind === 'cycle-issues-add'
      && (!updated.cycles.some(cycle => cycle.id === editing.id && !cycle.archived_at)
        || !rolloverFor(editing.id) && updated.cycleRollovers.some(rollover => rollover.cycle_id === editing.id));
    const projectEditor = main.querySelector('#project-inline-editor');
    const projectDocumentPicker = formDialog.open && ['link-project-document', 'unlink-project-document'].includes(editing?.kind);
    const projectPickerOpen = projectDocumentPicker || formDialog.open && ['project-initiatives', 'project-labels', 'project-view-order', 'upload-project-file', 'remove-project-file', 'project'].includes(editing?.kind) && editing.id;
    const projectEditId = projectEditor?.dataset.id || (projectPickerOpen && editing.id);
    const lostProjectEdit = projectEditId && !updated.projects.some(project => project.id === projectEditId && project.can_edit);
    const lostOwnership = formDialog.open && editing?.kind === 'transfer-project-ownership'
      && !updated.projects.some(project => project.id === editing.id && project.can_transfer_ownership);
    const lostProjectDocument = projectDocumentPicker && (editing.documentId ? [editing.documentId]
      : [...formDialog.querySelectorAll('input[name="document_id"]')].map(field => field.value))
      .some(id => !updated.documents.some(item => item.id === id && item.published_at && !item.effectively_archived));
    const lostProjectFile = formDialog.open && editing?.fileId && !updated.projectFiles.some(file => file.id === editing.fileId);
    const orderingTabs = formDialog.open && editing?.kind === 'project-view-order';
    const lostProjectTab = orderingTabs && [...formDialog.querySelectorAll('[data-project-tab]')].some(row =>
      !updated.views.some(view => view.id === row.dataset.projectTab && view.config.attached && view.config.scope === `projects/${editing.id}`));
    const dependencyPicker = formDialog.open && editing?.kind === 'add-project-dependency';
    const pickedProject = dependencyPicker && formDialog.querySelector('#editor-form')?.elements.project?.value;
    const editableProject = id => updated.projects.some(project => project.id === id && project.can_edit);
    const lostSchedule = formDialog.open && editing?.kind === 'project-schedule' && (!editableProject(editing.id)
      || editing.schedulePreview?.changes.some(change => !editableProject(change.id))
      || editing.schedulePreview?.warnings.some(warning => !updated.projects.some(project => project.id === warning.id)));
    const hasDependency = (blocking, blocked) => updated.projectDependencies.some(link => link.blocking_id === blocking && link.blocked_id === blocked);
    const connectorMenu = main.querySelector('#roadmap-dependency-menu:popover-open');
    const lostConnectorMenu = connectorMenu && (!hasDependency(connectorMenu.dataset.blocking, connectorMenu.dataset.blocked)
      || (connectorMenu.dataset.editable === 'true') !== (editableProject(connectorMenu.dataset.blocking) && editableProject(connectorMenu.dataset.blocked)));
    const viewingDependency = formDialog.open && editing?.kind === 'view-project-dependency';
    const lostDependency = (viewingDependency && (!hasDependency(editing.id, editing.blocked)
      || editing.canEdit && (!editableProject(editing.id) || !editableProject(editing.blocked))))
      || (dependencyPicker && (!editableProject(editing.id) || pickedProject && !editableProject(pickedProject)));
    const lostConnection = dependencyDrag && (!editableProject(dependencyDrag.handle.dataset.id)
      || dependencyDrag.target && !editableProject(dependencyDrag.target.dataset.roadmapProject));
    const currentView = savedView();
    const currentViewId = currentView?.id;
    const nextView = currentViewId && updated.views.find(view => view.id === currentViewId);
    const dialogView = formDialog.open && ['share-view', 'view-access', 'remove-view', 'detach-project-view', 'view'].includes(editing?.kind) && (editing?.id || editing?.view?.id);
    const lostView = currentView && !nextView || dialogView && !updated.views.some(view => view.id === dialogView);
    const noticeId = scope === 'inbox' && currentRoute().notice;
    const lostNotice = noticeId && findInboxNotice(noticeId) && !updated.inbox.some(notice => inboxNoticeId(notice) === noticeId);
    const focused = document.activeElement;
    if (!lostAccess && !lostDefaultView && !lostTeamAdministration && !lostDocument && !lostSearchDocument && !lostHomeDocument && !lostHomeLayout && !lostCycleAssignment && !lostNotice && !lostView && !lostProjectEdit && !lostOwnership && !lostProjectDocument && !lostProjectFile && !lostProjectTab && !lostDependency && !lostConnection && !lostConnectorMenu && !lostSchedule && (writePending || formDialog.open || searchDialog.open || dragged || scheduleDrag || dependencyDrag || projectEditor || connectorMenu || commentableSelection() || document.querySelector('#inline-issue-form, #initiative-summary-form, .queue-resizing, #row-issue-actions:popover-open, .reaction-picker:popover-open, [data-uploading]') || focused?.matches('input, textarea, select, [contenteditable]'))) {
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
      projectSelection.clear();
      quickIssue = undefined;
      selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
    }
    if (lostCycleAssignment && formDialog.open) {
      formDialog.close();
      toast('The cycle changed. Reopen it to review available issues.');
    }
    if (lostDocument) {
      if ((editing?.kind.startsWith('document-') || editing?.kind === 'page-comment') && (!writePending || editing.autosave)) {
        editing.autosave?.dispose();
        formDialog.close();
        formDialog.replaceChildren();
      }
      documentLoad = undefined;
    }
    if (lostProjectEdit && projectPickerOpen) formDialog.close();
    if (lostProjectDocument || lostProjectFile || lostOwnership || projectDocumentPicker && (lostAccess || lostProjectEdit) || lostProjectEdit && editing?.kind === 'project') {
      formDialog.close();
      formDialog.replaceChildren();
    }
    if (lostHomeDocument || lostHomeLayout || homeDocumentPicker && lostAccess) {
      formDialog.close();
      formDialog.replaceChildren();
    }
    if (lostDependency || lostSchedule || lostProjectTab || orderingTabs && (lostAccess || lostProjectEdit)) {
      formDialog.close();
      formDialog.replaceChildren();
    }
    if (lostNotice) inboxDocumentLoad = undefined;
    if (lostView) {
      issueDisplayDraft = undefined;
      formDialog.close();
      searchDialog.close();
      initiativePreviewId = initiativePreviewOrigin = undefined;
      initiativeViewDraft = projectViewDraft = undefined;
    }
    const changedSharedView = nextView && ((!nextView.can_manage && JSON.stringify(currentView?.config) !== JSON.stringify(nextView.config))
      || (lostAccess && nextView.config.attached));
    if (changedSharedView) {
      issueDisplayDraft = undefined;
      filters = { ...nextView.config.filters };
      tab = nextView.config.tab || 'all';
      layout = nextView.config.layout || 'list';
      initiativeViewDraft = projectViewDraft = undefined;
    }
    if (projectViewDraft && nextView && projectViewDraft.id === nextView.id && projectViewScope(nextView.config.scope)
        && (projectViewDraft.status || '') === (currentView.config.filters.status || '')) {
      projectViewDraft.status = nextView.config.filters.status || '';
    }
    if (projectViewDraft && nextView && projectViewDraft.id === nextView.id && JSON.stringify(projectViewDraft.rules) === JSON.stringify(currentView.config.filters.rules)) {
      projectViewDraft.rules = nextView.config.filters.rules;
    }
    const savedStatus = savedView()?.config.filters.status;
    if (nextLanding && JSON.stringify(previousLanding.config) !== JSON.stringify(nextLanding.config)
      && (lostDefaultView || lostAccess || tab === previousLanding.config.tab && layout === previousLanding.config.layout
        && JSON.stringify(filters) === JSON.stringify(previousLanding.config.filters))) {
      applyIssueRouteConfig(nextLanding.config);
    }
    data = updated;
    if (lostTeamAdministration) {
      formDialog.close();
      formDialog.replaceChildren();
    }
    if (lostSearchDocument && searchDialog.open) searchResults(searchDialog.querySelector('#workspace-search').value);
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
    const automationAction = focused?.closest('.automations-page button[data-action]')?.dataset;
    render();
    if (automationAction) main.querySelector(`.automations-page [data-action="${automationAction.action}"][data-id="${CSS.escape(automationAction.id)}"]`)?.focus({ preventScroll: true });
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
  projectSelection.clear();
  projectViewDraft = undefined;
  initiativeFilters = {};
  initiativeViewDraft = undefined;
  initiativePreviewId = initiativePreviewOrigin = undefined;
  documentLoad = lastDocumentVisit = undefined;
  inboxDocumentLoad = lastPageFocus = undefined;
  intakeRequest = intakeManagement = undefined;
  customerPage = undefined;
  publicFollowup = customerMessage = undefined;
  Object.assign(customerFilters, noCustomerFilters);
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
      openResolved.clear();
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
    if (!location.hash && homeLayoutFor(null).landing === 'home') history.replaceState(null, '', '#home');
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
  const day = cycleCalendarDay(Date.now(), cycle.timezone || get('teams', cycle.team_id)?.cycle_timezone);
  if (day < cycle.start_date) return 'Upcoming';
  return day <= cycle.end_date ? 'Current' : 'Past';
}

function projectRows(collection) {
  const teamProjects = collection.team && new Set(data.projectTeams.filter(link => link.team_id === collection.team.id).map(link => link.project_id));
  const initiatives = new Map(data.initiatives.filter(item => !item.archived_at).map(item => [item.id, item]));
  const projectInitiatives = Map.groupBy(data.initiativeProjects.filter(link => initiatives.has(link.initiative_id)), link => link.project_id);
  const visibleIssues = Map.groupBy(data.issues.filter(issue => issue.project_id && !issue.archived_at), issue => issue.project_id);
  const milestones = Map.groupBy(data.milestones, item => item.project_id);
  const memberLinks = Map.groupBy(data.projectMembers, link => link.project_id);
  const recentUpdates = Map.groupBy(data.projectUpdates, update => update.project_id);
  const dependencies = projectDependencyIndex(data);
  return data.projects.filter(project => !project.archived_at && (!teamProjects || teamProjects.has(project.id))).map(project => {
    const issueList = visibleIssues.get(project.id) || [];
    const byMilestone = Map.groupBy(issueList, issue => issue.milestone_id);
    const milestone = milestones.get(project.id)?.find(item => {
      const linked = byMilestone.get(item.id) || [];
      return !linked.length || countComplete(linked) < linked.length;
    });
    const latest = recentUpdates.get(project.id)?.[0];
    return {
      project, customers: projectCustomers(data).get(project.id), issues: issueList.length, complete: countComplete(issueList),
      health: latest?.health || '', latest, milestone,
      dependencies: dependencies.get(project.id) || [],
      lead: get('people', project.lead_id),
      members: (memberLinks.get(project.id) || []).map(link => get('people', link.person_id)).filter(Boolean),
      initiatives: (projectInitiatives.get(project.id) || []).map(link => initiatives.get(link.initiative_id)),
      assignees: [...new Set(issueList.map(issue => issue.assignee_id).filter(Boolean))].map(id => get('people', id)).filter(Boolean),
    };
  });
}

function matchingProjects(rows, state, rules = state.rules) {
  const teams = Map.groupBy(data.projectTeams, link => link.project_id);
  const day = today();
  const person = value => resolvePersonFilter(value, data.viewer);
  const tests = {
    status: ({ project }, value) => project.status === value,
    health: (row, value) => (row.health || 'none') === value,
    priority: ({ project }, value) => project.priority === Number(value),
    label: ({ project }, value) => value === 'none' ? !project.label_ids.length : matchesProjectLabel(project, value),
    dependency: (row, value) => matchesProjectDependency(row.dependencies, value),
    initiative: (row, value) => value === 'none' ? !row.initiatives.length : row.initiatives.some(item => item.id === value),
    lead: ({ project }, value) => (project.lead_id || 'none') === person(value),
    member: (row, value) => value === 'none' ? !row.members.length : row.members.some(member => member.id === person(value)),
    team: ({ project }, value) => Boolean(teams.get(project.id)?.some(link => link.team_id === value)),
    target: ({ project }, value) => matchesTargetDate(project.target_date, value, day, get('projectStatuses', project.status)?.category !== 'completed'),
    ...Object.fromEntries(Object.entries(customerFilterTests(projectCustomers(data))).map(([field, test]) => [field, ({ project }, value) => test(project.id, value)])),
  };
  const quick = projectViewFilters.filter(key => state[key]);
  return rows.filter(row => quick.every(key => tests[key](row, state[key])) && (!rules || matchesFilterRules(rules, (field, value) => tests[field](row, value))));
}

function projectFilterChoices(rows, state) {
  const initiatives = new Map(data.initiatives.filter(item => !item.archived_at).map(item => [item.id, item]));
  const leadIds = new Set(rows.map(row => row.project.lead_id));
  return [
    ['status', 'Status', projectStatusOptions(undefined, true)],
    ['health', 'Health', [...Object.entries(projectHealth).map(([id, { label }]) => ({ id, name: label })), { id: 'none', name: 'No updates' }]],
    ['priority', 'Priority', priorityNames.map((name, id) => ({ id, name }))],
    ['dependency', 'Dependencies', projectDependencyFilters],
    ...(data.projectLabels.length || data.projectLabelGroups.length ? [['label', 'Project label', projectLabelFilterOptions()]] : []),
    ['lead', 'Lead', [{ id: currentUserFilter, name: 'Me' }, { id: 'none', name: 'Unassigned' },
      ...data.people.filter(person => leadIds.has(person.id) || person.id === state.lead),
      ...(state.lead && ![currentUserFilter, 'none'].includes(state.lead) && !get('people', state.lead) ? [{ id: state.lead, name: 'Unavailable lead' }] : [])]],
    ...(initiatives.size || state.initiative ? [['initiative', 'Initiative', [...initiatives.values(),
      ...(state.initiative && !initiatives.has(state.initiative) ? [{ id: state.initiative, name: 'Unavailable initiative' }] : [])]]] : []),
  ];
}

// Nested conditions offer the quick filters plus members, teams, and target dates.
function projectRuleFields(rows) {
  const fields = Object.fromEntries(projectFilterChoices(rows, {}).map(([key, label, items]) => [key, [label, items]]));
  const people = none => [{ id: currentUserFilter, name: 'Me' }, { id: 'none', name: none }, ...data.people];
  return { ...fields, lead: ['Lead', people('Unassigned')], member: ['Member', people('No members')], team: ['Team', data.teams], target: ['Target date', targetDateFilters],
    ...(offersCustomerFilters() ? { customer: ['Customer', data.customers], customerRequest: ['Customer requests', customerRequestFilters], ...customerDetailFields() } : {}),
    ...(fields.label ? { label: ['Project label', [{ id: 'none', name: 'No label' }, ...fields.label[1]]] } : {}),
    ...(fields.initiative ? { initiative: ['Initiative', [{ id: 'none', name: 'No initiative' }, ...fields.initiative[1]]] } : {}) };
}

function projectDirectory(collection) {
  const state = projectDisplay(collection);
  const rows = projectRows(collection);
  const lead = resolvePersonFilter(state.lead, data.viewer);
  const filtered = matchingProjects(rows, state);
  const order = {
    name: row => row.project.name, priority: row => row.project.priority || priorityNames.length,
    lead: row => row.lead?.name || '', target: row => row.project.target_date || '',
    issues: row => row.issues, status: row => get('projectStatuses', row.project.status)?.position ?? 0,
    customers: row => -(row.customers?.customers.size || 0), revenue: row => -(row.customers?.revenue || 0),
  }[state.sort];
  filtered.sort((a, b) => {
    const left = order(a);
    const right = order(b);
    if (left === '' || right === '') return Number(left === '') - Number(right === '') || a.project.name.localeCompare(b.project.name);
    const compared = typeof left === 'number' ? left - right : left.localeCompare(right);
    return (state.descending ? -compared : compared) || a.project.name.localeCompare(b.project.name);
  });

  const filterChoices = projectFilterChoices(rows, state);
  const activeFilters = filterChoices.filter(([key]) => state[key]).length + Number(Boolean(state.rules));
  const filteredProjects = filtered.map(row => row.project);
  const results = filtered.length
    ? collection.timeline ? projectRoadmap(data, filteredProjects, state, avatar, { teamId: collection.team?.id, groups: timelineProjectGroups(filtered, state, lead) })
      : state.layout === 'board' ? projectBoard(filtered, state, lead)
        : state.layout === 'cards' ? projectCards(filtered) : projectTable(filtered, state, lead)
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
    ${filterChoices.map(([key, label, choices]) => `<label><span>${label}</span><select class="filter-select" data-project-filter="${key}">${placeholder('Any', choices, state[key])}</select></label>`).join('')}</div><button type="button" class="button compact advanced-filter" data-action="edit-filter-rules">Advanced filter…</button></section>
    <button type="button" class="view-control" popovertarget="project-display" aria-label="Project display" title="Project display"><span class="display-glyph" aria-hidden="true"></span></button>
    <section class="toolbar-popover" id="project-display" popover aria-label="Project display options"><div class="popover-header"><strong>Display</strong></div><div class="filter-fields">
    ${!collection.timeline || collection.view ? `<label><span>Layout</span><select id="project-list-layout" class="filter-select">${options([{ id: 'list', name: 'List' }, { id: 'cards', name: 'Cards' }, { id: 'board', name: 'Board' }, ...(collection.view ? [{ id: 'timeline', name: 'Timeline' }] : [])], state.layout)}</select></label>` : ''}
    ${!collection.timeline && state.layout === 'board' ? `<label><span>Group by</span><select id="project-board-group" class="filter-select">${options(projectGroupOptions(), state.group)}</select></label>
    <label><span>Show empty lanes</span><input type="checkbox" id="project-board-empty" ${state.showEmpty ? 'checked' : ''}></label>` : ''}
    ${!collection.timeline && state.layout === 'list' ? projectListDisplay(state) : ''}
    <label><span>Sort by</span><select id="project-order" class="filter-select">${options(projectSorts.filter(item => data.role !== 'guest' || !customerSorts.includes(item.id)), state.sort)}</select></label>
    <label><span>Descending</span><input type="checkbox" id="project-descending" ${state.descending ? 'checked' : ''}></label></div></section>
    ${planningViewMenu('project', collection.view)}
    </div></div>${planningRulesChip()}
    ${collection.timeline ? `<div class="roadmap-toolbar project-timeline-toolbar">${roadmapControls(state, projectGroupOptions())}</div>` : ''}${results}`;
}

function projectListDisplay(state) {
  const columns = Object.entries(projectListColumns).filter(([key]) => key !== 'customers' || projectCustomers(data).size);
  return `<label><span>Group by</span><select id="project-list-group" class="filter-select">${options([{ id: 'none', name: 'None' }, ...projectGroupOptions()], state.listGroup)}</select></label>
    <fieldset class="display-fields project-column-options"><legend>Columns</legend>
      <div class="project-column-option project-column-labels" aria-hidden="true"><span></span><span>Show</span><span>Pin</span></div>
      ${columns.map(([key, { name }]) => `<div class="project-column-option"><span>${name}</span><input type="checkbox" id="project-show-${key}" data-project-column="${key}" aria-label="Show ${name}" ${state.hidden.includes(key) ? '' : 'checked'} ${key === 'name' ? 'disabled' : ''}>
      <input type="checkbox" id="project-pin-${key}" data-project-pin="${key}" aria-label="Pin ${name}" ${state.pinned.includes(key) ? 'checked' : ''} ${state.hidden.includes(key) ? 'disabled' : ''}></div>`).join('')}
    </fieldset>
    ${data.projectLabelGroups.length ? `<fieldset class="display-fields"><legend>Label group columns</legend>
      ${data.projectLabelGroups.map(group => `<label>${escape(projectLabelGroupOption(group).name)}<input type="checkbox" data-project-group-column="${escape(group.id)}" ${state.labelColumns.includes(group.id) ? 'checked' : ''}></label>`).join('')}</fieldset>` : ''}`;
}

function projectGroupOptions() {
  return [...projectBoardGroups, ...data.projectLabelGroups.map(projectLabelGroupOption)];
}

function projectTable(rows, state, lead) {
  const selectable = rows.some(({ project }) => project.can_edit);
  const dynamic = state.labelColumns.map(id => get('projectLabelGroups', id)).filter(Boolean);
  const groupFields = Object.fromEntries(dynamic.map(group => [projectLabelGroupKey(group.id), { name: projectLabelGroupOption(group).name }]));
  const shown = [...Object.keys(projectListColumns).filter(key => !state.hidden.includes(key) && (key !== 'customers' || projectCustomers(data).size)), ...Object.keys(groupFields)];
  const pinned = state.pinned.filter(key => shown.includes(key));
  const columns = [...pinned, ...shown.filter(key => !pinned.includes(key))];
  const flexible = columns.includes('name') && !pinned.includes('name') ? 'name' : columns.find(key => !pinned.includes(key));
  const cells = columns.map(key => {
    const field = projectListColumns[key] || groupFields[key];
    const pin = pinned.indexOf(key);
    const attributes = `data-project-field="${key}"${pin >= 0 ? ` data-pinned="${pin ? 'stacked' : 'first'}"` : ''}`;
    return { key, field, attributes };
  });
  const groups = state.listGroup === 'none' ? [{ rows }] : projectGroups(rows, state.listGroup, projectGroupingSelection(state, state.listGroup, lead));
  const colSpan = columns.length + Number(selectable) + 1;
  return `<div class="project-table-scroll" data-table-key="${escape(state.id)}" tabindex="0" role="region" aria-label="Project list"><table class="project-table" aria-label="Projects"${flexible ? '' : ' data-all-pinned'}>
    <colgroup>${selectable ? '<col class="project-select-column">' : ''}${columns.map(key => `<col data-project-column-width="${key}" ${key === flexible ? 'data-flexible' : ''}>`).join('')}<col class="project-menu-column"></colgroup>
    <thead><tr>${selectable ? '<th scope="col" class="project-select-cell"><input type="checkbox" id="project-select-all" aria-label="Select all editable projects in this list"></th>' : ''}${cells.map(({ key, field, attributes }) => {
      const sorted = key === state.sort;
      const sort = sorted ? `aria-sort="${state.descending ? 'descending' : 'ascending'}"` : '';
      return `<th scope="col" ${attributes} ${sort}>${field.sortable ? `<button type="button" class="text-button" data-action="sort-projects" data-sort="${key}">${field.name}${sorted ? ` <span aria-hidden="true">${state.descending ? '↓' : '↑'}</span>` : ''}</button>` : escape(field.name)}</th>`;
    }).join('')}<th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>${groups.map(group => `<tbody data-project-group="${escape(group.id || '')}">${group.name ? `<tr class="project-list-group"><th colspan="${colSpan}" scope="rowgroup"><span>${group.glyph}${escape(group.name)} <span class="lane-count">${group.rows.length}</span></span></th></tr>` : ''}${group.rows.map(({ project, health, latest, milestone, lead, members, initiatives, issues, complete, assignees, dependencies, customers }) => {
      const initiative = initiatives[0];
      const percent = issues ? Math.round(complete / issues * 100) : 0;
      const dash = '<span class="muted">—</span>';
      const values = {
        name: `<a class="project-table-link" href="#projects/${project.id}">${projectMarker(project)}<span title="${escape(project.name)}">${escape(project.name)}</span></a>`,
        health: `<div class="project-health-cell"><span class="project-table-health ${health}">${projectHealthIcon(health)}${projectHealth[health]?.label || 'No updates'}</span>
          ${latest ? `<a class="project-column-meta" href="${projectUpdateLink(latest)}"><time datetime="${escape(latest.created_at)}" title="${escape(timestamp(latest.created_at))}">${escape(relativeAge(latest.created_at))}</time></a>` : ''}</div>`,
        milestone: milestone ? `<div class="project-milestone-cell"><a href="#projects/${escape(project.id)}/issues?milestone=${escape(milestone.id)}" title="${escape(milestone.name)}">${escape(milestone.name)}</a>
          ${milestone.target_date ? `<time class="project-column-meta" datetime="${escape(milestone.target_date)}">${dateLabel(milestone.target_date)}</time>` : ''}</div>` : dash,
        initiatives: initiative ? `<span class="project-table-initiative"><a href="#initiatives/${initiative.id}" title="${escape(initiative.name)}"><span aria-hidden="true">◈</span><span>${escape(initiative.name)}</span></a>${initiatives.length > 1 ? `<span class="muted" title="${escape(initiatives.slice(1).map(item => item.name).join(', '))}">+${initiatives.length - 1}</span>` : ''}</span>` : dash,
        priority: priorityIcon(project.priority), lead: avatar(lead),
        members: projectPeopleStack(members) || dash, assignees: projectPeopleStack(assignees) || dash,
        target: project.target_date ? `<time datetime="${escape(project.target_date)}">${dateLabel(project.target_date)}</time>` : dash,
        issues, status: `<span class="project-table-status" title="${complete} of ${issues} issues done">${projectStatusIcon(project.status)}${percent}%</span>`,
        dependencies: projectDependencyBadges(project, dependencies) || dash, customers: customerBadge(customers) || dash,
      };
      const id = escape(project.id);
      const menu = `project-menu-${id}${state.listGroup === 'label' || projectLabelGroupId(state.listGroup) ? `-${escape(group.id)}` : ''}`;
      return `<tr data-project-row="${id}">${selectable ? `<td class="project-select-cell">${project.can_edit ? `<input type="checkbox" data-project-check="${id}" aria-label="Select ${escape(project.name)}">` : ''}</td>` : ''}
        ${cells.map(({ key, attributes }) => `<td ${attributes}>${values[key] ?? (projectLabelTags(projectLabelsInGroup(project, projectLabelGroupId(key))) || dash)}</td>`).join('')}
        <td class="project-menu-cell"><button type="button" class="icon-button" data-project-menu="${id}" popovertarget="${menu}" aria-label="Actions for ${escape(project.name)}">⋯</button>
          <div class="toolbar-popover saved-view-menu" id="${menu}" popover>
            <button class="button compact" type="button" data-action="copy-project-link" data-id="${id}">Copy project link</button>
            ${project.can_edit ? `<button class="button compact" type="button" data-action="edit-project" data-id="${id}">Edit project</button>
            <button class="button compact" type="button" data-action="manage-project-members" data-id="${id}">Manage members</button>
            <button class="button compact" type="button" data-action="project-list-change" data-property="status" data-id="${id}">Change status</button>
            <button class="button compact" type="button" data-action="project-list-change" data-property="priority" data-id="${id}">Change priority</button>` : ''}
          </div></td></tr>`;
    }).join('')}</tbody>`).join('')}</table></div>
    <div class="bulk-actions project-bulk-actions" role="group" aria-label="Selected projects" hidden><strong id="project-selection-count" role="status"></strong>
      <button type="button" class="button compact" data-action="project-list-change" data-property="status">Change status</button>
      <button type="button" class="button compact" data-action="project-list-change" data-property="priority">Change priority</button>
      <button type="button" class="text-button" data-action="clear-project-selection">Clear</button></div>`;
}

function projectPeopleStack(people) {
  if (!people.length) return '';
  const more = people.slice(4);
  return `<span class="project-assignees">${people.slice(0, 4).map(person => avatar(person)).join('')}${more.length ? `<span class="muted" title="${escape(more.map(person => person.name).join(', '))}">+${more.length}</span>` : ''}</span>`;
}

function sizeProjectTable(table) {
  const selectionWidth = table.querySelector('.project-select-column') ? 36 : 0;
  let minWidth = selectionWidth + 42;
  for (const column of table.querySelectorAll('col[data-project-column-width]')) {
    const width = projectListColumns[column.dataset.projectColumnWidth]?.width ?? 152;
    if (!column.hasAttribute('data-flexible')) column.style.setProperty('--column-width', `${width}px`);
    minWidth += width;
  }
  table.style.setProperty('--project-table-width', `${minWidth}px`);
  let offset = selectionWidth;
  for (const header of table.querySelectorAll('thead [data-pinned]')) {
    const key = header.dataset.projectField;
    for (const cell of table.querySelectorAll(`[data-project-field="${key}"]`)) cell.style.setProperty('--pin-start', `${offset}px`);
    offset += projectListColumns[key].width;
  }
}

function renderProjectSelection() {
  const boxes = [...main.querySelectorAll('[data-project-check]')];
  const visible = new Set(boxes.map(box => box.dataset.projectCheck));
  for (const id of projectSelection) if (!visible.has(id)) projectSelection.delete(id);
  for (const box of boxes) {
    box.checked = projectSelection.has(box.dataset.projectCheck);
    box.closest('tr').classList.toggle('project-row-selected', box.checked);
  }
  const all = main.querySelector('#project-select-all');
  const count = projectSelection.size;
  if (all) {
    all.checked = visible.size > 0 && count === visible.size;
    all.indeterminate = count > 0 && count < visible.size;
  }
  main.querySelector('.project-bulk-actions').hidden = count === 0;
  main.querySelector('#project-selection-count').textContent = `${count} selected`;
}

function projectCards(rows) {
  return `<div class="directory project-cards">${rows.map(({ project, dependencies }) => {
    const issues = data.issues.filter(issue => !issue.archived_at && issue.project_id === project.id);
    const latest = updatesFor(project.id)[0];
    return `<a href="#projects/${project.id}" class="directory-card">
      <div class="card-heading"><span class="project-marker-tile">${projectMarker(project)}</span><div class="project-badges">${latest ? healthBadge(latest.health) : ''}<span class="subtle-tag">${escape(projectStatusName(project.status))}</span></div></div>
      <h2>${escape(project.name)}</h2><p>${escape(project.summary || project.description)}</p>${progress(issues, null, data.projectTeams.filter(link => link.project_id === project.id).map(link => link.team_id))}
      ${projectDependencyBadges(project, dependencies, false)}
      <div class="card-foot">${avatar(get('people', project.lead_id))}<span>${project.target_date ? `Target ${dateLabel(project.target_date)}` : 'No target date'}</span></div></a>`;
  }).join('')}</div>`;
}

function projectGroupingSelection(state, group, lead) {
  if (group === 'lead') return lead;
  if (group === 'label' && projectLabelGroupId(state.label)) return '';
  return state[group];
}

function timelineProjectGroups(rows, state, lead) {
  const group = state.timelineGroup;
  if (!projectGroupOptions().some(option => option.id === group)) return undefined;
  return projectGroups(rows, group, projectGroupingSelection(state, group, lead))
    .map(({ name, rows }) => ({ name, projects: rows.map(({ project }) => project) }));
}

function projectGroups(rows, group, selected, showEmpty = false) {
  const groupId = projectLabelGroupId(group);
  if (group === 'label' || groupId) {
    const selectedLabel = selected && get('projectLabels', selected);
    const selectedKey = selectedLabel && projectLabelChoiceKey(selectedLabel);
    const labels = new Map(data.projectLabels.map(label => [label.id, label]));
    const memberships = rows.flatMap(row => {
      const assignments = groupId ? projectLabelsInGroup(row.project, groupId)
        : row.project.label_ids.map(id => labels.get(id)).filter(Boolean);
      const keys = [...new Set(assignments.map(projectLabelChoiceKey))];
      return (keys.length ? keys : ['none']).map(key => ({ key, row }));
    });
    const byLabel = Map.groupBy(memberships, membership => membership.key);
    const available = data.projectLabels.filter(label => (!groupId || label.group_id === groupId)
      && (byLabel.has(projectLabelChoiceKey(label)) || showEmpty && !label.archived_at && !get('projectLabelGroups', label.group_id)?.archived_at));
    const choices = [...Map.groupBy(available, projectLabelChoiceKey)].map(([key, matches]) => {
      const label = matches[0];
      return { key, id: label.id, name: groupId || matches.length > 1 ? label.name : projectLabelOption(label).name };
    });
    return [...choices, { key: 'none', id: 'none', name: 'No labels' }]
      .filter(({ key }) => (!selected || key === selectedKey) && (showEmpty || byLabel.has(key)))
      .map(({ key, id, name }) => ({ id, name, glyph: '', rows: (byLabel.get(key) || []).map(({ row }) => row) }));
  }
  const byGroup = Map.groupBy(rows, ({ project, health }) => ({ status: project.status, health: health || 'none',
    priority: String(project.priority), lead: project.lead_id || 'none' })[group]);
  const laneDefinitions = {
    status: data.projectStatuses.filter(status => !status.archived_at || byGroup.has(status.id)).map(({ id, name }) => [id, name, projectStatusIcon(id)]),
    health: [...Object.entries(projectHealth).map(([id, item]) => [id, item.label, projectHealthIcon(id)]), ['none', 'No updates', projectHealthIcon('')]],
    priority: [1, 2, 3, 4, 0].map(priority => [String(priority), priorityNames[priority], priorityIcon(priority)]),
    lead: [...byGroup.keys()].map(id => [id, get('people', id)?.name || (id === 'none' ? 'Unassigned' : 'Unavailable lead'), avatar(get('people', id))])
      .sort((a, b) => a[1].localeCompare(b[1])),
  }[group];
  return laneDefinitions.filter(([id]) => (!selected || id === selected) && (showEmpty || byGroup.has(id)))
    .map(([id, name, glyph]) => ({ id, name, glyph, rows: byGroup.get(id) || [] }));
}

function projectBoard(rows, state, lead) {
  const group = state.group;
  const lanes = projectGroups(rows, group, projectGroupingSelection(state, group, lead), state.showEmpty);
  const boardKey = `${state.id}/${group}`;
  return `<div class="board project-board" data-board-key="${escape(boardKey)}" tabindex="0" role="region" aria-label="Project board">
    ${lanes.map(({ name, glyph, rows: items }, index) => {
      return `<section class="board-lane" aria-labelledby="project-lane-${index}"><header class="lane-title">${glyph}<h2 id="project-lane-${index}">${escape(name)}</h2><span class="lane-count">${items.length}</span></header>
        <ul class="lane-issues project-board-items">${items.map(({ project, health, lead, issues, complete, dependencies }) => `<li class="project-board-card">
          <a class="project-board-link" href="#projects/${escape(project.id)}">${projectMarker(project)}<strong>${escape(project.name)}</strong></a>
          <div class="project-board-meta">${group === 'priority' ? '' : priorityIcon(project.priority)}${group === 'health' || !health ? '' : healthBadge(health)}
          <span>${complete} of ${issues} done</span>${project.target_date ? `<time datetime="${escape(project.target_date)}" title="Target date">${dateLabel(project.target_date)}</time>` : ''}${group === 'lead' ? '' : avatar(lead)}</div>
          ${projectDependencyBadges(project, dependencies)}
          ${project.can_edit ? `<label class="project-board-status"><span>Status</span><select class="filter-select" data-project-board-status="${escape(project.id)}" aria-label="Status for ${escape(project.name)}">${options(projectStatusOptions(project.status), project.status)}</select></label>`
          : `<div class="project-board-status">${projectStatusIcon(project.status)}${escape(projectStatusName(project.status))}</div>`}</li>`).join('') || '<li class="project-board-empty">No projects</li>'}</ul></section>`;
    }).join('')}</div>`;
}

function healthBadge(status) {
  const health = projectHealth[status];
  return `<span class="tag ${health.color}">${health.label}</span>`;
}

function projectDependencyBadges(project, links, linked = true) {
  if (!links.length) return '';
  const badges = [
    ['Blocked by', 'blocked', links.filter(link => link.direction === 'blocked').map(link => link.blocking.name)],
    ['Blocks', 'blocking', links.filter(link => link.direction === 'blocking').map(link => link.blocked.name)],
    ['Dates overlap', 'conflict', links.filter(link => link.conflict).map(link => link.direction === 'blocked' ? link.blocking.name : link.blocked.name)],
  ].filter(([, , names]) => names.length).map(([label, kind, names]) => {
    const attributes = `class="project-dependency-badge ${kind}" title="${escape(`${label} · ${names.join(', ')}`)}"`;
    const content = `${label} <span>${names.length}</span>`;
    return linked ? `<a ${attributes} href="#projects/${escape(project.id)}?focus=project-dependencies" data-dependency-badge>${content}</a>`
      : `<span ${attributes}>${content}</span>`;
  });
  return `<span class="project-dependency-badges">${badges.join('')}</span>`;
}

function projectDependencies(project, links) {
  const canAdd = project.can_edit && data.projects.some(other => other.can_edit && other.id !== project.id);
  if (!links.length && !canAdd) return '';
  return `<section class="settings-section project-dependencies" aria-labelledby="project-dependencies"><header><h2 id="project-dependencies" tabindex="-1">Dependencies</h2>
    <div class="settings-actions">${project.can_edit ? `<button type="button" class="button compact" data-action="edit-roadmap-dates" data-id="${escape(project.id)}">Schedule</button>` : ''}
    ${canAdd ? '<button type="button" class="button compact" data-action="add-project-dependency">+ Add dependency</button>' : ''}</div></header>
    ${links.length ? links.map(({ blocking, blocked, direction, conflict }) => {
      const outgoing = direction === 'blocking';
      const related = outgoing ? blocked : blocking;
      return `<div class="project-dependency-row"><span class="muted">${outgoing ? 'Blocks' : 'Blocked by'}</span><a href="#projects/${related.id}">${escape(related.name)}</a>
        ${conflict ? '<span class="dependency-conflict">Dates overlap</span>' : ''}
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
  const day = today();
  return `<section class="settings-section project-milestones" aria-labelledby="project-milestones"><header><h2 id="project-milestones">Milestones</h2>
    ${project.can_edit ? '<button class="button compact" data-action="new-milestone">+ Add milestone</button>' : ''}</header>
    ${milestones.length ? `<ul class="settings-list">${milestones.map((milestone, index) => {
      const linked = issues.filter(issue => issue.milestone_id === milestone.id);
      const completed = linked.length > 0 && countComplete(linked) === linked.length;
      const overdue = !completed && milestone.target_date && milestone.target_date < day;
      const menu = `milestone-menu-${milestone.id}`;
      return `<li class="milestone-row" data-milestone-id="${milestone.id}"><div class="milestone-name"><a class="text-button" href="#projects/${project.id}/issues?milestone=${milestone.id}">${escape(milestone.name)}</a>
        ${milestone.description ? `<p>${escape(milestone.description)}</p>` : ''}</div>
        <div class="milestone-date">${milestone.target_date ? `<time datetime="${milestone.target_date}">${dateLabel(milestone.target_date, true)}</time>` : 'No target date'}
          ${completed ? '<span class="milestone-state complete">Complete</span>' : overdue ? '<span class="milestone-state overdue">Overdue</span>' : ''}</div>
        ${linked.length ? progress(linked) : '<span class="milestone-date">No issues</span>'}
        ${project.can_edit ? `<div class="settings-actions"><button type="button" class="icon-button" popovertarget="${menu}" aria-label="Actions for ${escape(milestone.name)}" title="Milestone actions">${icon('overflow')}</button>
          <div class="resource-action-popover" id="${menu}" popover aria-label="Milestone actions">
            <button type="button" class="button compact" data-action="add-milestone-issue" data-id="${milestone.id}">Add issue</button>
            <button type="button" class="button compact" data-action="edit-milestone" data-id="${milestone.id}">Edit milestone</button>
            <button type="button" class="button compact" data-action="move-milestone" data-id="${milestone.id}" data-direction="earlier" ${index === 0 ? 'disabled' : ''}>Move earlier</button>
            <button type="button" class="button compact" data-action="move-milestone" data-id="${milestone.id}" data-direction="later" ${index === milestones.length - 1 ? 'disabled' : ''}>Move later</button>
            <button type="button" class="button compact" data-action="remove-milestone" data-id="${milestone.id}">Remove milestone</button>
          </div></div>` : ''}</li>`;
    }).join('')}</ul>` : `<p class="milestone-empty">${project.can_edit ? 'Add a milestone to group work and track a delivery date.' : 'This project has no milestones.'}</p>`}</section>`;
}

function projectTabs(projectId) {
  return data.views.filter(view => view.config.attached && view.config.scope === `projects/${projectId}`)
    .sort((a, b) => a.project_position - b.project_position);
}

function projectDiscussion(project) {
  const comments = data.projectComments.filter(comment => comment.project_id === project.id);
  const ids = new Set(comments.map(comment => comment.id));
  return { comments, reactions: data.projectCommentReactions.filter(reaction => ids.has(reaction.comment_id)), can_comment: project.can_comment };
}

// The open document or project, with the comments under it.
function discussedPage() {
  const { page, item } = context();
  if (!item) return null;
  if (page === 'documents') return documentLoad?.id === item.id && documentLoad.detail ? { page, item, ...documentLoad.detail } : null;
  if (page !== 'projects') return null;
  const teams = data.projectTeams.filter(link => link.project_id === item.id).map(link => link.team_id);
  const members = new Set(teams.flatMap(team => data.mentionable[team] || []));
  return { page, item, ...projectDiscussion(item), mentionable: data.people.filter(person => person.id !== data.viewer && members.has(person.id)) };
}

function renderProject(container, project, section, view) {
  const page = view || section === 'views' ? 'views' : ['issues', 'activity'].includes(section) ? section : 'overview';
  const route = `#projects/${project.id}`;
  const attached = projectTabs(project.id);
  const issues = baseIssues();
  const teams = data.projectTeams.filter(link => link.project_id === project.id).map(link => get('teams', link.team_id)).filter(Boolean);
  const dependencies = projectDependencyIndex(data).get(project.id) || [];
  const properties = projectProperties(project, teams, issues, dependencies);
  container.classList.add('project-detail-page');
  container.innerHTML = `<div class="tracker-bar project-detail-nav">
    <nav class="tabs initiative-tabs" aria-label="Project sections">${[['overview', 'Overview'], ['issues', 'Issues'], ['activity', 'Activity']].map(([value, label]) =>
      `<a class="tab ${value === page ? 'current' : ''}" href="${route}${value === 'overview' ? '' : '/' + value}" ${value === page ? 'aria-current="page"' : ''}>${label}</a>`).join('')}
      ${attached.map(item => `<a class="tab ${view?.id === item.id ? 'current' : ''}" href="${savedViewRoute(item)}" ${view?.id === item.id ? 'aria-current="page"' : ''}>${escape(item.name)}</a>`).join('')}
      ${project.can_edit && attached.length > 1 ? '<button type="button" class="view-control" data-action="manage-project-view-order" title="Reorder project tabs" aria-label="Reorder project tabs"><span class="display-glyph" aria-hidden="true"></span></button>' : ''}
      ${project.can_edit ? '<button type="button" class="view-control" data-action="add-project-view" title="Add project view" aria-label="Add project view">+</button>' : ''}</nav>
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
  </div>${page === 'overview' ? `<div class="project-overview-title">
    ${project.can_edit ? `<button class="icon-button project-appearance-control" type="button" data-action="edit-project-property" data-field="appearance" aria-label="Change project icon and color" title="Change project icon and color">${projectMarker(project)}</button>` : projectMarker(project)}
    <h2>${escape(project.name)}</h2></div><div id="project-appearance-content"></div>` : ''}
  <div class="project-detail-grid ${page === 'issues' || view ? 'project-detail-tracker' : ''}">
    <div class="project-detail-body">${page === 'overview' ? `<section class="project-description project-summary"><header><h3>Summary</h3>
      ${project.can_edit ? `<button class="text-button" type="button" data-action="edit-project-property" data-field="summary">${project.summary ? 'Edit summary' : 'Add summary'}</button>` : ''}</header>
      <div id="project-summary-content"><p class="${project.summary ? '' : 'muted'}">${escape(project.summary || 'No summary yet.')}</p></div></section>
      <section class="project-description"><header><h3>Description</h3>
      ${project.can_edit ? `<button class="text-button" type="button" data-action="edit-project-property" data-field="description">${project.description ? 'Edit description' : 'Add description'}</button>` : ''}</header>
      <div id="project-description-content" class="markdown-content ${project.description ? '' : 'muted'}">${renderMarkdown(project.description || 'No description yet.')}</div></section>
      ${projectUpdates(project)}${resourceLinks('project', project)}${data.role === 'guest' ? '' : customerSection('project', project, data, { editable: canEditNeeds('project', project), renderMarkdown })}${documentGroup(data, 'project', project.id, project.can_edit)}${projectMilestones(project, issues)}${projectDependencies(project, dependencies)}${pageDiscussion(projectDiscussion(project), data, commentReactions, openResolved)}`
    : page === 'activity' ? projectUpdates(project, true) + projectIssueActivity(project) : page === 'views' && !view ? empty('Project view unavailable', 'This tab may have been removed or your access may have changed.') : ''}</div>
    ${properties}
  </div>`;
  if (page === 'overview') {
    markQuotes(container.querySelector('#project-description-content'), projectDiscussion(project).comments, container);
    focusLinkedComment(container);
  }
  if (page === 'issues' || view) renderIssuePage(container.querySelector('.project-detail-body'), view?.name || project.name, view, true);
}

function canEditResourceLinks(kind, item) {
  if (!item) return false;
  if (kind === 'issue') return !issueReadOnly(item);
  return kind === 'project' ? item.can_edit : item.can_manage && !item.archived_at;
}

function resourceLinks(kind, item) {
  const resources = data[kind + 'Resources'].filter(link => link[kind + '_id'] === item.id);
  const documents = kind === 'project' ? data.projectDocumentLinks.filter(link => link.project_id === item.id)
    .map(link => get('documents', link.document_id)).filter(Boolean) : [];
  const files = kind === 'project' ? data.projectFiles.filter(file => file.project_id === item.id) : [];
  const editable = canEditResourceLinks(kind, item);
  const heading = kind === 'issue' ? 'h3' : 'h2';
  if (!resources.length && !documents.length && !files.length && !editable) return '';
  return `<section class="${kind === 'issue' ? 'detail-section issue-resources' : 'settings-section project-resources'}" aria-labelledby="${kind}-resources"><header class="${kind === 'issue' ? 'detail-section-heading' : ''}"><${heading} id="${kind}-resources">${kind === 'issue' ? 'Links' : 'Resources'}</${heading}>
    ${editable ? `<div class="settings-actions"><button class="button compact" type="button" data-action="add-${kind}-resource">+ Add link</button>
      ${kind === 'project' ? '<button type="button" class="button compact" data-action="link-project-document">Link document</button><button type="button" class="button compact" data-action="upload-project-file">Upload file</button>' : ''}</div>` : ''}</header>
    ${resources.length || documents.length || files.length ? `<ul class="settings-list">${resources.map((resource, index) => {
      const menu = `resource-link-menu-${resource.id}`;
      const host = new URL(resource.url).hostname;
      return `<li data-resource-link="${resource.id}">
        <div class="project-resource-name"><a href="${escape(resource.url)}" target="_blank" rel="noopener noreferrer">${escape(resource.name)} <span aria-hidden="true">↗</span><span class="visually-hidden"> (opens in a new tab)</span></a>
          <span class="muted" title="${escape(resource.url)}">${escape(host)} · Updated <time datetime="${escape(resource.updated_at)}">${dateLabel(resource.updated_at, true)}</time></span></div>
        <div class="settings-actions"><button type="button" class="icon-button" popovertarget="${menu}" aria-label="Actions for ${escape(resource.name)}" title="Link actions">${icon('overflow')}</button>
          <div class="resource-action-popover" id="${menu}" popover aria-label="Link actions">
            <button type="button" class="button compact" data-action="copy-resource-link" data-kind="${kind}" data-id="${resource.id}">Copy link</button>
            ${editable ? `<button type="button" class="button compact" data-action="edit-${kind}-resource" data-id="${resource.id}">Edit link</button>
              ${kind === 'project' ? `<button type="button" class="button compact" data-action="move-project-resource" data-id="${resource.id}" data-direction="earlier" ${index === 0 ? 'disabled' : ''}>Move earlier</button>
                <button type="button" class="button compact" data-action="move-project-resource" data-id="${resource.id}" data-direction="later" ${index === resources.length - 1 ? 'disabled' : ''}>Move later</button>` : ''}
              <button type="button" class="button compact delete-issue-action" data-action="remove-${kind}-resource" data-id="${resource.id}">Remove link</button>` : ''}
          </div></div></li>`;
    }).join('')}${documents.map(document => `<li data-project-document="${escape(document.id)}">
      <div class="project-resource-name"><a href="#documents/${escape(document.id)}">${escape(document.title)}</a>
        <span class="muted">Document · ${escape(documentScopeName(data, document))}</span></div>
      ${editable ? `<button type="button" class="icon-button" data-action="unlink-project-document" data-id="${escape(document.id)}" aria-label="Unlink ${escape(document.title)}" title="Unlink document">${icon('close')}</button>` : ''}</li>`).join('')}
    ${files.map(file => projectFileRow(file, editable)).join('')}</ul>`
      : kind === 'issue' ? '' : '<p class="milestone-empty">No resources yet.</p>'}</section>`;
}

function projectFileRow(file, editable) {
  const path = attachmentPath(file.id);
  const name = escape(file.name);
  const size = new Intl.NumberFormat('en', { style: 'unit', unit: file.size < 1024 ? 'byte' : 'kilobyte', maximumFractionDigits: 1 })
    .format(file.size < 1024 ? file.size : file.size / 1024);
  return `<li data-project-file="${file.id}"><div class="project-resource-name">
    ${file.preview_type ? `<button type="button" class="text-button project-file-name" data-action="preview-project-file" data-id="${file.id}">${name}</button>`
      : `<a href="${path}?download">${name}</a>`}
    <span class="muted">${escape(size)}</span></div><div class="settings-actions">
    ${file.preview_type ? `<a class="button compact" href="${path}?download" aria-label="Download ${name}">Download</a>` : ''}
    ${editable ? `<button type="button" class="icon-button" data-action="remove-project-file" data-id="${file.id}" aria-label="Remove ${name}" title="Remove file">${icon('close')}</button>` : ''}</div></li>`;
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

function projectProperties(project, teams, issues, dependencies) {
  const lead = get('people', project.lead_id);
  const owner = get('people', project.owner_id);
  const members = data.projectMembers.filter(link => link.project_id === project.id).map(link => get('people', link.person_id)).filter(Boolean);
  const initiatives = data.initiativeProjects.filter(link => link.project_id === project.id)
    .map(link => get('initiatives', link.initiative_id)).filter(item => item && !item.archived_at);
  const canManageInitiatives = project.can_edit && data.initiatives.some(item => item.can_manage && !item.archived_at);
  const labels = project.label_ids.map(id => get('projectLabels', id)).filter(Boolean);
  const date = value => value ? `<time datetime="${escape(value)}">${dateLabel(value, true)}</time>` : '<span class="muted">Not set</span>';
  const property = (label, value, name) => `<div><dt>${label}</dt><dd>${project.can_edit && name
    ? `<button type="button" class="project-property-control" data-action="edit-project-property" data-field="${name}" aria-label="Edit ${label.toLowerCase()}">${value}</button>` : value}</dd></div>`;
  return `<aside id="project-properties" class="project-properties-panel" aria-labelledby="project-properties-title" ${showProjectProperties ? '' : 'hidden'}>
    <h3 id="project-properties-title">Properties</h3><dl>
    ${property('Status', `${projectStatusIcon(project.status)} ${escape(projectStatusName(project.status))}`, 'status')}
    ${property('Priority', `${priorityIcon(project.priority)} ${priorityNames[project.priority]}`, 'priority')}
    ${property('Lead', `${avatar(lead)} ${escape(lead?.name || 'No lead')}`, 'lead_id')}
    <div><dt>Owner</dt><dd data-project-owner tabindex="-1">${owner ? `${avatar(owner)} ${escape(owner.name)}${project.owner_eligible ? '' : ' <span class="subtle-tag">Needs reassignment</span>'}` : '<span class="muted">No owner</span>'}
      ${project.can_transfer_ownership ? '<button type="button" class="text-button" data-action="transfer-project-ownership">Transfer ownership</button>' : ''}</dd></div>
    <div><dt>Members</dt><dd>${projectPeopleStack(members) || '<span class="muted">No members</span>'}
      ${project.can_edit ? `<button class="text-button" type="button" data-action="manage-project-members" data-id="${escape(project.id)}">Manage</button>` : ''}</dd></div>
    ${property('Start date', date(project.start_date), 'start_date')}
    ${property('Target date', date(project.target_date), 'target_date')}
    ${dependencies.length ? property('Dependencies', projectDependencyBadges(project, dependencies)) : ''}
    <div><dt>Project ID</dt><dd><button class="text-button project-id-copy" type="button" data-action="copy-project-id" data-id="${escape(project.id)}" aria-label="Copy project ID" title="${escape(project.id)}">${icon('link')}<code>${escape(project.id)}</code></button></dd></div>
    ${teams.length ? property('Teams', `${teams.map(team => `<a href="#team/${team.id}/projects" class="tag blue">${escape(team.name)}</a>`).join(' ')}
      ${project.can_edit ? '<button class="text-button" type="button" data-action="manage-project-teams" aria-label="Manage project teams">Manage</button>' : ''}`) : ''}
    ${labels.length || project.can_edit ? property('Labels', `${projectLabelTags(labels) || '<span class="muted">None</span>'}
      ${project.can_edit ? '<button class="text-button" type="button" data-action="manage-project-labels" aria-label="Manage project labels">Manage</button>' : ''}`) : ''}
    ${initiatives.length || canManageInitiatives ? property('Initiatives', `${initiatives.map(item => `<a href="#initiatives/${item.id}">${escape(item.name)}</a>`).join(' ') || '<span class="muted">None</span>'}
      ${canManageInitiatives ? '<button class="text-button" type="button" data-action="manage-project-initiatives" aria-label="Manage project initiatives">Manage</button>' : ''}`) : ''}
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
  const card = (label, route, glyph, detail) => `<a class="directory-card home-card" href="#${escape(route)}"><span class="home-card-icon" aria-hidden="true">${glyph}</span>
    <div><h3>${escape(label)}</h3><span>${escape(detail)}</span></div><span class="home-card-arrow" aria-hidden="true">›</span></a>`;
  const layout = homeLayoutFor(team?.id);
  const sections = {
    summary: () => summary(issues),
    resources: () => homeResourcesSection(team),
    shortcuts: () => `<section class="directory-section home-section" aria-labelledby="home-work-title"><h2 id="home-work-title">${team ? 'Team work' : 'Workspace work'}</h2><div class="directory">
    ${card('Issues', teamRoute || 'issues', icon('issues'), `${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`)}
    ${card('Projects', team ? `${teamRoute}/projects` : 'projects', icon('project'), `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`)}
    ${card('Documents', team ? `${teamRoute}/documents` : 'documents', icon('document'), 'Browse documents')}
    ${card('Views', team ? `${teamRoute}/views` : 'views', icon('views'), `${views.length} saved`)}
    ${team?.can_triage ? card('Triage', `triage/${team.id}`, icon('triage'), `${teamQueue(team.id).filter(issue => !isSnoozed(issue.triage_snoozed_until)).length} awaiting review`) : ''}
    ${!team && data.role !== 'guest' ? card('Initiatives', 'initiatives', icon('initiative'), `${data.initiatives.filter(item => !item.archived_at).length} initiatives`) : ''}
    </div></section>`,
    cycles: () => `<section class="directory-section home-section" aria-labelledby="home-cycles-title"><h2 id="home-cycles-title">Cycles</h2><div class="directory">
      ${card('Current', `${teamRoute}/cycles/current`, icon('cycle'), current?.name || 'No current cycle')}
      ${card('Upcoming', `${teamRoute}/cycles/upcoming`, icon('cycle'), upcoming?.name || 'No upcoming cycle')}
    </div></section>`,
    roster: () => homeRoster(team),
    teams: () => data.teams.length ? `<section class="directory-section home-section" aria-labelledby="home-teams-title"><h2 id="home-teams-title">Your teams</h2><div class="directory">
      ${activeTeams().map(group => card(group.name, `team/${group.id}/home`, group.visibility === 'private' ? icon('lock') : icon('team'), group.code)).join('')}
    </div></section>` : '',
  };
  const visibleSections = layout.order.filter(section => !layout.hidden.includes(section))
    .map(section => [section, sections[section]()]).filter(([, html]) => html);
  const actions = !team?.retired_at && canManageHome(team) ? '<button type="button" class="button compact" data-action="edit-home-layout">Customize Home</button>' : '';
  const welcome = layout.title || layout.message ? `<section class="home-welcome${layout.title ? '' : ' untitled'}" aria-label="Welcome">
    ${layout.title ? `<h2>${escape(layout.title)}</h2>` : ''}${layout.message ? `<p>${escape(layout.message)}</p>` : ''}</section>` : '';
  return heading(team?.name || data.workspace.name, team ? `${team.code} · ${team.retired_at ? 'Retired team' : team.visibility === 'private' ? 'Private team' : 'Workspace team'}` : '', actions)
    + (team?.description ? `<p class="team-home-description">${escape(team.description)}</p>` : '')
    + welcome + visibleSections.map(([section, html]) => `<div data-home-section="${section}">${html}</div>`).join('')
    + (!welcome && !visibleSections.length ? empty('Home is empty', actions ? 'Customize Home to show a section.' : 'No sections are available here.') : '');
}

function homeLayoutFor(teamId = null) {
  return data.homeLayouts.find(layout => layout.team_id === teamId) || { ...defaultHomeLayout(teamId), version: 0 };
}

function canManageHome(team) {
  return team ? !team.retired_at && data.role !== 'guest' && team.is_team_member : data.role === 'owner';
}

function homeResourcesSection(team) {
  const manageable = canManageHome(team);
  const resources = data.homeResources.filter(resource => resource.team_id === (team?.id ?? null));
  if (!team && data.role === 'guest') return '';
  const rows = resources.map(resource => {
    const issue = get('issues', resource.issue_id);
    const project = get('projects', resource.project_id);
    const doc = get('documents', resource.document_id);
    const external = Boolean(resource.url);
    const domain = external ? new URL(resource.url).hostname : '';
    const name = issue?.title ?? project?.name ?? doc?.title ?? (resource.name || domain);
    const detail = issue?.identifier ?? (project ? 'Project' : doc ? 'Document' : domain);
    const href = issue ? issueLink(issue, 'issues') : project ? `#projects/${project.id}` : doc ? `#documents/${doc.id}` : resource.url;
    const symbol = issue ? icon('issues') : project ? icon('project') : doc ? icon('document') : '↗';
    const pinAction = resource.pinned ? 'Unpin' : 'Pin';
    return `<li class="home-resource" data-home-resource="${resource.id}"><a class="home-resource-link" href="${escape(href)}" ${external ? 'target="_blank" rel="noopener noreferrer"' : ''}>
      <span class="home-card-icon" aria-hidden="true">${symbol}</span>
      <span class="home-resource-title"><strong title="${escape(name)}">${escape(name)}</strong><span>${escape(detail)}</span></span>
    </a>${manageable ? `<div class="home-resource-actions">
      <button type="button" class="icon-button home-resource-pin" data-action="toggle-home-pin" data-id="${resource.id}" aria-label="Pin ${escape(name)}" aria-pressed="${Boolean(resource.pinned)}" title="${pinAction}">${resource.pinned ? '★' : '☆'}</button>
      <button type="button" class="icon-button" popovertarget="home-resource-menu-${resource.id}" aria-label="Actions for ${escape(name)}" title="Resource actions">⋯</button>
      <div class="resource-action-popover" id="home-resource-menu-${resource.id}" popover>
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
      ${roster.length ? `<ul class="team-roster">${roster.map(({ role, person, is_team_owner }) => `<li>${avatar(person)}<div><strong>${escape(person.name)}</strong><span>${is_team_owner ? 'Team owner' : roleNames[role]}</span></div></li>`).join('')}</ul>`
    : '<p class="muted">No members assigned to this team yet.</p>'}
    </section>`;
}

function showTeamAdministration(container, team) {
  if (!team?.can_manage_team) {
    container.innerHTML = empty('Team settings unavailable', 'Workspace owners and team owners can manage active teams.');
    return;
  }
  container.innerHTML = heading(team.name, 'Team settings', `<a class="button compact" href="#team/${escape(team.id)}/home">Team Home</a>`)
    + '<div class="settings-stack" data-team-administration aria-busy="true"><p class="muted">Loading team settings…</p></div>';
  const panel = container.querySelector('[data-team-administration]');
  const id = escape(team.id);
  api(`/api/team-settings/${encodeURIComponent(team.id)}`).then(({ team, people, defaultView, views }) => {
    if (!panel.isConnected) return;
    const members = people.filter(person => person.is_member);
    panel.innerHTML = `<section class="settings-section" aria-labelledby="team-details-title"><header>
      <h2 id="team-details-title">Details</h2><button type="button" class="button compact" data-action="admin-team-details" data-id="${id}">Edit details</button></header>
      <div class="team-home-description"><p>${escape(team.code)} · ${team.visibility === 'private' ? 'Private team' : 'Visible to workspace members'}</p>
      ${team.description ? `<p>${escape(team.description)}</p>` : ''}</div></section>
      <section class="settings-section" aria-labelledby="team-default-issues-title"><header>
        <h2 id="team-default-issues-title">Default issue view</h2>
        <button type="button" class="button compact" data-action="admin-team-default-view" data-id="${id}">Edit default</button></header>
        <p class="team-home-description">${escape(views.find(view => view.id === defaultView.view_id)?.name
          || `${teamIssueTabs.find(tab => tab.id === defaultView.tab).name} · ${defaultView.layout === 'board' ? 'Board' : 'List'}`)}</p></section>
      <section class="settings-section" aria-labelledby="team-members-title"><header>
        <h2 id="team-members-title">Members</h2><button type="button" class="button compact" data-action="admin-team-access" data-id="${id}">Manage access</button></header>
        ${members.length ? `<ul class="settings-list">${members.map(person => `<li>${avatar(person)}
          <div class="settings-identity"><strong>${escape(person.name)}</strong></div>
          <span class="subtle-tag">${person.is_team_owner ? 'Team owner' : person.role === 'owner' ? 'Workspace owner' : roleNames[person.role]}</span>
          ${data.role === 'owner' && person.role === 'member' ? `<button type="button" class="button compact" data-action="admin-team-owner"
            data-id="${id}" data-person="${escape(person.id)}" aria-label="${person.is_team_owner ? 'Remove team owner role from' : 'Make team owner'} ${escape(person.name)}">${person.is_team_owner ? 'Remove owner role' : 'Make owner'}</button>` : ''}</li>`).join('')}</ul>`
          : '<p class="team-home-description">No explicit team members yet.</p>'}</section>`;
    panel.setAttribute('aria-busy', 'false');
  }).catch(error => {
    if (!panel.isConnected) return;
    panel.setAttribute('aria-busy', 'false');
    panel.innerHTML = `<p role="alert">${escape(error.message)}</p>`;
  });
}

async function openTeamAdministration(action, id, personId) {
  const locationBefore = location.hash;
  const { team, people, defaultView, views } = await api(`/api/team-settings/${encodeURIComponent(id)}`);
  if (location.hash !== locationBefore || !get('teams', id)?.can_manage_team) return;
  if (action === 'admin-team-details') return workspaceTeamForm(team, true);
  if (action === 'admin-team-access') return teamAccessForm(team, people);
  if (action === 'admin-team-default-view') return teamDefaultViewForm(team, defaultView, views);
  const person = people.find(item => item.id === personId && item.is_member && item.role === 'member');
  if (!person) return toast('Refresh team settings before changing this role');
  const owner = !person.is_team_owner;
  openForm(owner ? 'Assign team owner' : 'Remove team owner role', 'team-owner-role', `<p class="form-context">${escape(person.name)} · ${escape(team.name)}</p>
    <p>${owner ? 'This person can edit team details and manage team membership.'
      : 'This person keeps team access as a member and loses team administration permissions.'}</p>`, owner ? 'Make owner' : 'Remove owner role', id);
  Object.assign(editing, { teamAdminId: id, personId, owner });
}

const teamIssueTabs = [{ id: 'all', name: 'All issues' }, { id: 'active', name: 'Active' }, { id: 'backlog', name: 'Backlog' }];

function teamDefaultViewForm(team, preference, views) {
  openForm('Edit default issue view', 'team-default-view', `<p class="form-context">${escape(team.name)}</p>
    ${field('view_id', 'Saved view', views, preference.view_id, 'Standard issue view')}
    <p class="field-hint">Use a shared issue view scoped to this team. People without access use the tab and layout below.</p>
    ${field('tab', 'Standard tab', teamIssueTabs, preference.tab, null)}
    ${field('layout', 'Standard layout', [{ id: 'list', name: 'List' }, { id: 'board', name: 'Board' }], preference.layout, null)}`,
  'Save default', team.id);
  Object.assign(editing, { teamAdminId: team.id, version: preference.version });
}

async function submitTeamDefaultView(form) {
  const { teamAdminId, version } = editing;
  const values = Object.fromEntries(new FormData(form));
  await api(`/api/team-settings/${encodeURIComponent(teamAdminId)}/default-view`, 'PATCH',
    { ...values, view_id: values.view_id || null, version });
  formDialog.close();
  await refreshQueueState();
  toast('Default issue view saved');
}

async function submitTeamOwner() {
  const { teamAdminId, personId, owner } = editing;
  await api(`/api/team-settings/${encodeURIComponent(teamAdminId)}/owners/${encodeURIComponent(personId)}`, 'PATCH', { owner, if_owner: !owner });
  formDialog.close();
  await refreshQueueState();
  toast(owner ? 'Team owner added' : 'Team owner role removed');
}

function focusCalendarToday() {
  const today = [...main.querySelectorAll('.cycle-calendar-view [aria-current=date]')].find(day => day.getClientRects().length);
  today?.focus({ preventScroll: true });
  today?.scrollIntoView({ block: 'nearest' });
}

function cycleNavigation(team, cycle, calendar = false) {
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
    ${calendar ? `<a class="button compact" href="${route}">Cycle list</a>`
      : `<a class="button compact" href="${cycleCalendarLink(team.id, cycle?.start_date.slice(0, 7))}">Calendar</a>`}
    <a class="button compact" href="#archive/cycles?team=${escape(team.id)}">Cycle archive</a>
    ${data.role === 'guest' ? '' : `<a class="button compact" href="${cycleCapacityLink(team.id, cycle?.id)}">Cycle capacity</a>`}
  </nav>`;
}

function cycleDirectory(team) {
  const teams = team ? [team] : data.teams;
  if (!teams.some(group => cyclesFor(group.id).length)) return empty('No cycles yet', 'Scheduled cycles will appear here.');
  return teams.map(group => `<section class="directory-section">${team ? '' : `<h2><a href="#team/${group.id}/cycles">${escape(group.name)}</a></h2>`}<div class="directory">${cyclesFor(group.id).map(cycle => {
    const issues = issuesInCycle(cycle.id);
    return `<a href="#cycles/${cycle.id}" class="directory-card cycle-card"><div class="card-heading"><span class="project-icon ${escape(group.color)}" aria-hidden="true">${icon('cycle')}</span><span class="subtle-tag">${cycleState(cycle)}</span></div>
      <h3>${escape(cycle.name)}</h3><p>${dateLabel(cycle.start_date)} – ${dateLabel(cycle.end_date, true)}</p>${progress(issues, rolloverFor(cycle.id), [group.id])}${cycleCapacity(cycle, issues)}</a>`;
  }).join('')}</div></section>`).join('');
}

function issuesInCycle(id) {
  const archived = get('cycles', id)?.archived_at;
  return data.issues.filter(issue => (archived || !issue.archived_at) && issue.cycle_id === id);
}

function cycleCapacity(cycle, issues) {
  if (cycleState(cycle) !== 'Upcoming') return '';
  const scaleKey = pointsScaleKey(get('teams', cycle.team_id));
  const unit = scaleKey ? 'points' : 'issues';
  const history = comparableCycles(cycle, data.cycleForecastHistory, unit, scaleKey);
  const capacity = averageCompleted(history, unit);
  if (capacity === null) return '';
  const planned = scaleKey ? issueEffort(issues).total : issues.length;
  return `<div class="cycle-capacity ${planned > capacity ? 'over-capacity' : ''}" title="Average completed ${unit} across ${history.length} comparable ${history.length === 1 ? 'cycle' : 'cycles'}">
    <span>Capacity forecast</span><span>${planned} / ${capacity} ${unit}</span></div>`;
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
  return { sort: ['owner', 'manual'].includes(saved?.sort) ? saved.sort : 'name', descending: saved?.descending === true,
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
  if (view.config.attached) return 'People with project access';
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
  if (catalog.sort !== 'manual') views.sort((a, b) => {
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
  const row = (view, index, peers) => {
    const id = escape(view.id);
    const name = escape(view.name);
    const move = (neighbor, direction, label) => `<button type="button" class="button compact" data-action="move-saved-view" data-id="${id}" data-anchor="${escape(neighbor?.id || '')}" data-direction="${direction}" ${neighbor ? '' : 'disabled'}>${label}</button>`;
    return `<tr class="saved-view-row">
      <td><a class="saved-view-link" href="${savedViewRoute(view)}">${icon('views')}<span><strong>${name}</strong><small>${viewTypes[viewTypeOf(view.config.scope)]}${catalog.grouped ? '' : ` · ${escape(view.group.name)}`}${view.visibility === 'private' && !view.config.attached ? '' : ` · ${escape(viewVisibilityLabel(view))}`}</small></span></a></td>
      ${catalog.owner ? `<td><span class="saved-view-owner"><span aria-hidden="true">${avatar(view.owner)}</span><span>${escape(view.owner?.name || 'Unknown')}</span></span></td>` : ''}
      <td><div class="saved-view-actions">${favoriteControl('view', view.id, view.name)}<button type="button" class="icon-button" popovertarget="saved-view-actions-${id}" aria-label="Actions for ${name}" title="Actions for ${name}">⋯</button>
      <div class="toolbar-popover saved-view-menu" id="saved-view-actions-${id}" popover><button type="button" class="button compact" data-action="share-view" data-id="${id}">${view.can_manage && data.role !== 'guest' ? 'Share view' : 'View access'}</button>
      ${view.can_manage ? '' : savedViewFollowButton(view)}
      <button type="button" class="button compact" data-action="duplicate-catalog-view" data-id="${id}">Duplicate view</button>
      ${catalog.sort === 'manual' ? `${move(peers[index - 1], 'before', 'Move up')}${move(peers[index + 1], 'after', 'Move down')}` : ''}
      ${view.can_manage ? `<button type="button" class="button compact" data-action="delete-view" data-id="${id}">Remove view</button>` : ''}</div></div></td>
    </tr>`;
  };
  const body = [...groups.values()].sort((a, b) => Number(b.id === initialGroup.id) - Number(a.id === initialGroup.id) || compareName(a, b))
    .map(group => `<tbody>${catalog.grouped ? `<tr class="saved-view-scope"><th colspan="${columns}" scope="rowgroup"><div>${icon(group.icon)}<span>${escape(group.name)}</span>${add(group)}</div></th></tr>` : ''}${group.views.map(row).join('')}${!group.views.length ? `<tr><td class="saved-view-empty" colspan="${columns}">No saved views in this scope.</td></tr>` : ''}</tbody>`).join('');
  return `<div class="tracker-bar view-catalog-toolbar"><nav class="tabs" aria-label="Saved view types">${types.map(({ id, name }) => `<a class="tab ${id === selected ? 'current' : ''}" href="#${route}${id ? `?type=${id}` : ''}" ${id === selected ? 'aria-current="page"' : ''}>${name}</a>`).join('')}</nav>
    <button type="button" class="view-control" popovertarget="view-catalog-display" aria-label="Saved views display" title="Saved views display"><span class="display-glyph" aria-hidden="true"></span></button>
    <section class="toolbar-popover" id="view-catalog-display" popover aria-label="Saved views display"><div class="filter-fields">
    <label><span>Order</span><select id="view-catalog-order" class="filter-select">${options([{ id: 'name', name: 'Name' }, ...(catalog.owner ? [{ id: 'owner', name: 'Owner' }] : []), { id: 'manual', name: 'Manual' }], catalog.sort)}</select></label>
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
  const projectTeam = projectIssueTeam();
  const activity = page === 'mine' && tab === 'activity' ? latestPersonalActivity() : null;
  const archiveTeam = page === 'archive' && get('teams', currentRoute().team);
  return data.issues.filter(issue => {
    if (page === 'archive') return issue.archived_at && (!archiveTeam || archiveTeam.id === issue.team_id);
    if (page === 'cycles' && item?.archived_at) return issue.cycle_id === id;
    if (issue.archived_at) return false;
    if (issueInRetiredTeam(issue) && ['issues', 'mine'].includes(page)) return false;
    if (page === 'mine') {
      if (activity) return activity.has(issue.id);
      if (tab === 'subscribed') return data.subscriptions.includes(issue.id);
      return tab === 'created' ? issue.creator_id === data.viewer : issue.assignee_id === data.viewer;
    }
    if (page === 'team') return issue.team_id === id;
    if (page === 'projects') return issue.project_id === id && (!projectTeam || issue.team_id === projectTeam);
    if (page === 'cycles') return issue.cycle_id === id;
    return true;
  });
}

function projectIssueTeam() {
  const { page, id, section } = context();
  const view = savedView();
  if (page !== 'projects' || !id || (section !== 'issues' && !view)) return undefined;
  const selected = currentRoute().team || view?.config.filters.projectTeam;
  return selected && selected !== 'all' ? selected : '';
}

function projectIssueTeams(project) {
  return data.projectTeams.filter(link => link.project_id === project).map(link => get('teams', link.team_id)).filter(Boolean);
}

function projectIssueTeamTabs(teams, team) {
  const choices = [{ id: '', name: 'All teams' }, ...teams];
  return `<nav class="tabs project-issue-team-tabs" aria-label="Project issue teams">${choices.map(choice =>
    `<a class="tab ${choice.id === team ? 'current' : ''}" href="${escape(routeWithParameter('team', choice.id || 'all', 'issue'))}"
      ${choice.id === team ? 'aria-current="page"' : ''}>${escape(choice.name)}</a>`).join('')}</nav>`;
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

// One test per field, used by quick filters and by nested conditions.
function issueFilterTests(issueDependencies) {
  const day = today();
  const endOfWeek = new Date(Date.parse(day) + 7 * 86_400_000).toISOString().slice(0, 10);
  const severalTeams = trackerTeamIds().length > 1;
  const person = value => resolvePersonFilter(value, data.viewer);
  const labels = new Map();
  const projects = new Map();
  const remember = (cache, value, find) => {
    if (!cache.has(value)) cache.set(value, find(value));
    return cache.get(value);
  };
  const sharedLabelName = value => {
    const label = get('labels', value);
    return label && !label.archived_at && severalTeams ? label.name.toLowerCase() : null;
  };
  const labeledProjects = value => new Set(data.projects.filter(project => matchesProjectLabel(project, value)).map(project => project.id));
  return {
    status: (issue, value) => statusMatchesFilter(get('statuses', issue.status_id), value),
    priority: (issue, value) => value === 'high' ? [1, 2].includes(issue.priority) : issue.priority === Number(value),
    assignee: (issue, value) => (issue.assignee_id || 'none') === person(value),
    creator: (issue, value) => issue.creator_id === person(value),
    label: (issue, value) => {
      if (value === 'none') return !labelsFor(issue).length;
      const shared = remember(labels, value, sharedLabelName);
      return labelsFor(issue).some(label => label.id === value || shared && !label.archived_at && label.name.toLowerCase() === shared);
    },
    team: (issue, value) => issue.team_id === value,
    project: (issue, value) => (issue.project_id || 'none') === value,
    projectLabel: (issue, value) => remember(projects, value, labeledProjects).has(issue.project_id),
    milestone: (issue, value) => (issue.milestone_id || 'none') === value,
    cycle: (issue, value) => (issue.cycle_id || 'none') === value,
    template: (issue, value) => issue.template_id === value,
    estimate: (issue, value) => Boolean(get('teams', issue.team_id)?.estimate_enabled)
      && (value === 'none' ? issue.estimate === null : issue.estimate === Number(value)),
    due: (issue, value) => value === 'overdue' ? Boolean(overdue(issue, day))
      : value === 'week' ? isOpen(issue) && issue.due_date >= day && issue.due_date <= endOfWeek : !issue.due_date,
    dependency: (issue, value) => issueDependencies[value].has(issue.id),
    ...Object.fromEntries(Object.entries(customerFilterTests(issueCustomers(data))).map(([field, test]) => [field, (issue, value) => test(issue.id, value)])),
  };
}

function shownIssues(issueDependencies = dependencies(), rules = filters.rules) {
  const day = today();
  const advanced = filters.query && filters.querySyntax === 'operators' ? workspaceSearchQuery(filters.query) : null;
  const tests = issueFilterTests(issueDependencies);
  const quick = Object.keys(tests).filter(field => filters[field]);
  return baseIssues().filter(issue => {
    const status = get('statuses', issue.status_id);
    return (tab !== 'active' || activeStatus(status))
      && (tab !== 'backlog' || status.category === 'backlog')
      && quick.every(field => tests[field](issue, filters[field]))
      && (!rules || matchesFilterRules(rules, (field, value) => tests[field](issue, value)))
      && (!filters.query || (advanced ? matchesSearchProperties('issues', issue, advanced.operators, day)
        && matchesTerms(issueSearchText(issue), advanced.terms) : matchesSearch(issue, filters.query)));
  }).sort(issueComparator());
}

function issueOrdering() {
  return filters.sort || (tab === 'activity' ? 'activity' : layout === 'board' ? 'manual' : 'priority');
}

function issueComparator() {
  const sort = issueOrdering();
  const direction = filters.sortDirection === 'reverse' ? -1 : 1;
  if (sort === 'manual') return (a, b) => a.manual_rank - b.manual_rank;
  if (sort === 'activity' && tab === 'activity') {
    const activity = latestPersonalActivity();
    return (a, b) => direction * activityOrder(activity.get(a.id), activity.get(b.id));
  }
  const status = sort === 'status' ? new Map(data.statuses.map(item => [item.id, item])) : null;
  const requests = issueCustomers(data);
  const links = new Map();
  if (sort === 'links') {
    for (const { source_id, target_id } of data.issueRelations) {
      if (!links.has(source_id)) links.set(source_id, new Set());
      if (!links.has(target_id)) links.set(target_id, new Set());
      links.get(source_id).add(target_id);
      links.get(target_id).add(source_id);
    }
  }
  const updated = (a, b) => b.updated_at.localeCompare(a.updated_at);
  const priority = (a, b) => a.priority - b.priority;
  const title = (a, b) => a.title.localeCompare(b.title);
  const comparators = {
    updated, priority, title,
    newest: (a, b) => b.created_at.localeCompare(a.created_at),
    due: (a, b) => (a.due_date || '').localeCompare(b.due_date || ''),
    status: (a, b) => sortStatuses(status.get(a.status_id), status.get(b.status_id)),
    links: (a, b) => (links.get(b.id)?.size || 0) - (links.get(a.id)?.size || 0),
    customers: (a, b) => (requests.get(b.id)?.customers.size || 0) - (requests.get(a.id)?.customers.size || 0),
    revenue: (a, b) => (requests.get(b.id)?.revenue || 0) - (requests.get(a.id)?.revenue || 0),
  };
  const compare = Object.hasOwn(comparators, sort) ? comparators[sort] : priority;
  return (a, b) => {
    if (sort === 'due') {
      const unset = Number(!a.due_date) - Number(!b.due_date);
      if (unset) return unset;
    }
    if (compare === priority) {
      const unset = Number(!a.priority) - Number(!b.priority);
      if (unset) return unset;
    }
    return direction * compare(a, b) || (sort === 'due' ? title(a, b) : 0) || updated(a, b) || a.identifier.localeCompare(b.identifier);
  };
}

function canReorderIssue(issue) {
  return issueOrdering() === 'manual' && context().page !== 'archive' && !issueReadOnly(issue);
}

function trackerTeamIds() {
  const { page, id, item } = context();
  const team = projectIssueTeam();
  return page === 'team' ? [id] : page === 'cycles' && item ? [item.team_id]
    : page === 'projects' ? projectIssueTeams(id).filter(candidate => !team || candidate.id === team).map(candidate => candidate.id) : data.teams.map(team => team.id);
}

function statusMatchesFilter(status, value = filters.status) {
  return !value || status.name === value || `id:${status.id}` === value;
}

function lanes() {
  const teamIds = trackerTeamIds();
  const relevant = data.statuses.filter(status => teamIds.includes(status.team_id) && (status.category !== 'triage' || get('teams', status.team_id)?.triage_enabled));
  return [...new Map(relevant.map(status => [statusLaneKey(status), status])).values()].sort(sortStatuses);
}

function renderIssuePage(container, title, view, projectTracker = false) {
  const { page, id, item } = context();
  const team = projectIssueTeam();
  const projectTeams = team !== undefined ? projectIssueTeams(id) : [];
  const missingTeam = team && !projectTeams.some(candidate => candidate.id === team);
  const teamTabs = projectTeams.length > 1 || missingTeam ? projectIssueTeamTabs(projectTeams, team) : '';
  if (missingTeam) {
    container.innerHTML = teamTabs + empty('Team unavailable', 'Choose a team you can access or open All teams.');
    return;
  }
  if (team === undefined && filters.status && trackerTeamIds().length === 1) {
    const status = lanes().find(statusMatchesFilter);
    filters.status = status ? `id:${status.id}` : '';
  }
  const issues = baseIssues();
  const subtitle = item?.description || (page === 'cycles' && item ? `${get('teams', item.team_id).name} · ${dateLabel(item.start_date)} – ${dateLabel(item.end_date, true)}` : '');
  const retired = Boolean(page === 'team' && item?.retired_at || page === 'cycles' && get('teams', item?.team_id)?.retired_at);
  const tabs = page === 'mine' ? personalTabs
    : page === 'archive' ? [] : [['active', 'Active'], ['backlog', 'Backlog'], ['all', 'All issues']];
  const cycleActions = !view && page === 'cycles' && item ? `<div class="cycle-heading-actions">${cycleNavigation(get('teams', item.team_id), item)}
    ${item.archived_at ? '<span class="subtle-tag">Archived</span>' : ''}
    ${data.role !== 'guest' && !retired && !item.archived_at ? '<button class="button compact" data-action="edit-cycle">Edit cycle</button>' : ''}
    ${!retired && !item.archived_at ? '<button type="button" class="button compact" data-action="add-issues-to-cycle">Add issues</button>' : ''}
    ${data.role !== 'guest' && !retired && cycleState(item) === 'Upcoming' ? '<button class="button compact" type="button" data-action="remove-cycle">Remove cycle</button>' : ''}
    ${data.role !== 'guest' && !retired && cycleState(item) === 'Past' ? `<button type="button" class="button compact" data-action="${item.archived_at ? 'restore-cycle' : 'archive-cycle'}"
      data-id="${escape(item.id)}">${item.archived_at ? 'Restore cycle' : 'Archive cycle'}</button>` : ''}</div>` : '';
  const rollover = !view && page === 'cycles' && item && rolloverFor(item.id);
  const cycleHistory = rollover ? `<section class="cycle-history" aria-label="Cycle results">${progress(issues, rollover)}<span>${rollover.carried} carried to <a href="#cycles/${rollover.next_cycle_id}">${escape(get('cycles', rollover.next_cycle_id)?.name || 'the next cycle')}</a>${rollover.effort_carried === null ? '' : ` · ${rollover.effort_carried} points`}</span></section>` : '';
  const workList = projectTracker || !['projects', 'cycles'].includes(page);
  container.classList.toggle('work-list-page', workList);
  const overview = page === 'archive' ? '' : summary(issues, workList);
  const pageHeader = workList ? '' : `${heading(title, subtitle, cycleActions)}<div id="planning-progress"></div>${cycleHistory || overview}`;
  const landing = !view && teamIssueLanding(currentRoute());
  const landingActions = landing?.preference ? landing.standard
    ? `<a class="button compact" href="#${escape(scope)}">Use team default</a>`
    : `${landing.view ? `<a class="button compact" href="${savedViewRoute(landing.view)}" title="Open saved view">${escape(landing.view.name)}</a>` : ''}
      <a class="button compact" href="${escape(routeWithParameter('standard', '1'))}">Standard issues</a>`
    : '';
  container.innerHTML = `${pageHeader}${teamTabs}${retired ? '<p class="team-home-description">Retired team · Read only</p>' : ''}
    <section class="tracker" aria-label="Issue tracker">
      <div class="tracker-bar">
        ${page === 'archive' ? archiveNavigation(false) : `<div class="tabs" aria-label="Issue scope">${tabs.map(([value, label]) => `<button data-tab="${value}" class="tab ${tab === value ? 'current' : ''}" aria-pressed="${tab === value}">${label}</button>`).join('')}</div>`}
        <div class="tracker-actions">
          ${landingActions}
          ${view?.can_manage ? `<button class="button compact" data-action="delete-view">Remove view</button><button class="button compact" data-action="save-view">Update view</button>` : ''}
          ${view && !view.can_manage ? '<button class="button compact" data-action="duplicate-planning-view">Duplicate view</button>' : ''}
          <button type="button" class="view-control" data-action="find-in-view" aria-label="Find in view" aria-expanded="${viewSearchOpen}" aria-controls="issue-search-bar" title="Find in view"><span class="search-icon" aria-hidden="true"></span></button>
          <button type="button" class="view-control" popovertarget="property-filters" aria-label="Filters" title="Filters"><span class="filter-glyph" aria-hidden="true"></span><span id="filter-count" class="count-badge" hidden></span></button>
          <section class="toolbar-popover" id="property-filters" popover aria-label="Issue filters"><div class="popover-header"><strong>Filters</strong><button data-action="clear-filters" class="text-button" id="clear-filters">Clear all</button></div>
            <div class="filter-fields">${Object.entries(filterDefinitions()).map(([key, [name, items]]) => filterField(key, name, items, 'Any')).join('')}</div>
            <button type="button" class="button compact advanced-filter" data-action="edit-filter-rules">Advanced filter…</button></section>
          <button type="button" class="view-control" popovertarget="display-options" aria-label="Display" title="Display"><span class="display-glyph" aria-hidden="true"></span></button>
          <section class="toolbar-popover" id="display-options" popover aria-label="Display options"><div class="popover-header"><strong>Display</strong></div><div class="filter-fields">
            <div class="segmented" aria-label="Layout"><button title="List layout" aria-pressed="${layout === 'list'}" data-layout="list"><span aria-hidden="true">▤</span> List</button><button title="Board layout" aria-pressed="${layout === 'board'}" data-layout="board"><span aria-hidden="true">▥</span> Board</button></div>
            ${filterField('group', 'Group by', [...issueGroupOptions(), { id: 'none', name: 'None' }], tab === 'activity' ? 'None (default)' : 'Status (default)')}
            ${layout === 'board' ? swimlaneField() : ''}
            ${filterField('sort', 'Sort by', issueSortFields.filter(item => data.role !== 'guest' || !customerSorts.includes(item.id)),
              tab === 'activity' ? 'My latest activity' : layout === 'board' ? 'Manual (default)' : 'Priority (default)')}
            <label><span>Sort direction</span><select data-filter="sortDirection" class="filter-select" ${issueOrdering() === 'manual' ? 'disabled' : ''}>
              ${placeholder('Default', [{ id: 'reverse', name: 'Reverse' }], filters.sortDirection || '')}</select></label>
            ${displayFields()}
            ${layout === 'board' && (issueGrouping() !== 'none' || issueSwimlane())
              ? '<button type="button" class="button compact" data-action="arrange-issue-lanes">Arrange lanes</button>' : ''}
            ${workList ? overview : ''}
            ${!view ? '<button class="button compact" data-action="save-view">Save view</button>' : ''}
            ${view ? '<button type="button" class="button compact" data-action="reset-issue-view">Reset to saved settings</button>' : ''}
          </div></section>
          <button type="button" class="view-control" data-action="toggle-preview" aria-label="Preview issue" aria-expanded="false" aria-controls="issue-preview" title="Preview issue (Space)"><span class="preview-glyph" aria-hidden="true"></span></button>
        </div>
      </div>
      <div class="filter-bar" id="issue-search-bar" ${viewSearchOpen ? '' : 'hidden'}>
        <label class="filter-query"><span class="search-icon" aria-hidden="true"></span><span class="visually-hidden">Find in view</span><input id="issue-query" type="search" placeholder="Find in view…" maxlength="160" value="${escape(filters.query || '')}"></label>
        <label class="issue-query-mode"><span class="visually-hidden">Find in view mode</span><select id="issue-query-mode" class="filter-select">${options([
          { id: '', name: 'Text' }, { id: 'operators', name: 'Operators' },
        ], filters.querySyntax || '')}</select></label>
        <button type="button" class="button compact" popovertarget="issue-query-syntax">Syntax</button>
        <div id="issue-query-syntax" popover><p><code>status:todo status:"In progress" -label:bug</code></p><p><code>due:overdue</code>, <code>due:week</code>, <code>due:2026-12-30</code>, <code>-has:assignee</code>, <code>priority:urgent</code> and <code>assignee:me</code> work in Operators mode. Repeat a field to match any of its values.</p></div>
        <span class="result-count" id="result-count" aria-live="polite"></span>
      </div>
      <div id="active-filters" class="active-filters" hidden></div>
      <div class="tracker-content"><div id="issue-results"></div><aside class="issue-preview" id="issue-preview" aria-label="Issue preview" hidden></aside></div>
      <section id="row-issue-actions" class="issue-actions-menu" popover aria-label="Issue actions"></section>
      <div id="bulk-actions" class="bulk-actions" role="group" aria-label="Selected issue actions" hidden><label class="result-selection" hidden><input id="select-all" type="checkbox"><span class="visually-hidden">Select all matching issues</span></label><div class="bulk-controls"></div></div>
    </section>`;
  renderResults();
}

function issueDisplayConfig() {
  const config = savedView()?.config || teamIssueLanding(currentRoute())?.view?.config;
  return config?.layout ? config : null;
}

function displayPreferences() {
  if (issueDisplayDraft) return issueDisplayDraft;
  const config = issueDisplayConfig();
  if (config?.display) return config.display;
  try {
    return issueDisplaySettings(JSON.parse(localStorage.getItem(`relay-display:${data.viewer}:${scope}`)));
  } catch { return {}; }
}

function saveIssueDisplay(preferences) {
  const display = issueDisplaySettings(preferences);
  if (issueDisplayConfig()) issueDisplayDraft = display;
  else localStorage.setItem(`relay-display:${data.viewer}:${scope}`, JSON.stringify(display));
}

function issuePropertyVisible(fields, key) {
  if (key === 'status') return fields.status ?? (issueGrouping() !== 'status' && issueSwimlane() !== 'status');
  return fields[key] ?? (key !== 'cycle' && key !== 'milestone');
}

function displayFields() {
  const fields = displayPreferences();
  const properties = Object.entries(issueDisplayProperties).filter(([key]) => (layout === 'board' || !boardOnlyProperties.includes(key))
    && (key !== 'estimate' || trackerTeamIds().some(id => get('teams', id)?.estimate_enabled)));
  return `<fieldset class="display-fields"><legend>Properties</legend>${properties.map(([key, name]) => `<label>${name}<input type="checkbox" data-display="${key}" ${issuePropertyVisible(fields, key) ? 'checked' : ''}></label>`).join('')}</fieldset>
    <label class="display-empty">Show empty groups<input type="checkbox" data-display="empty" ${(fields.empty ?? layout === 'board') ? 'checked' : ''}></label>`;
}

function arrangeIssueLanes() {
  const display = displayPreferences();
  const columns = issueGrouping();
  const swimlanes = issueSwimlane();
  const axes = [
    ['columnOrder', 'Columns', columns === 'none' ? '' : columns],
    ['swimlaneOrder', 'Swimlanes', swimlanes],
  ].filter(([, , group]) => group).map(([key, label, group]) =>
    ({ key, label, group, lanes: orderIssueLanes(groupedIssues([], group), display[key]?.[group]) }));
  openForm('Arrange lanes', 'issue-lane-order', '<div data-lane-order></div>', 'Apply order');
  editing.laneAxes = axes;
  editing.laneOrderChanged = new Set();
  renderLaneOrder();
}

function renderLaneOrder(focus) {
  const panel = formDialog.querySelector('[data-lane-order]');
  panel.innerHTML = editing.laneAxes.map(({ key, label, lanes }) => `<section aria-label="${label}"><h3>${label}</h3>
    <ol class="settings-list issue-lane-order">${lanes.map((lane, index) => `<li>
      <span>${escape(lane.name)}</span><div class="settings-actions">${[-1, 1].map(step => `<button type="button" class="button compact"
        data-action="shift-issue-lane" data-axis="${key}" data-key="${escape(lane.key)}" data-step="${step}"
        aria-label="Move ${escape(lane.name)} ${step < 0 ? 'earlier' : 'later'}" ${!lanes[index + step] ? 'disabled' : ''}>${step < 0 ? 'Earlier' : 'Later'}</button>`).join('')}</div></li>`).join('')}</ol>
    <button type="button" class="text-button" data-action="reset-issue-lanes" data-axis="${key}">Reset ${label.toLowerCase()}</button></section>`).join('');
  if (!focus) return;
  const buttons = [...panel.querySelectorAll('button')].filter(button => !button.disabled && button.dataset.axis === focus.axis);
  (buttons.find(button => button.dataset.key === focus.key && button.dataset.step === focus.step)
    || buttons.find(button => button.dataset.key === focus.key) || buttons.at(-1))?.focus();
}

function shiftIssueLane(control) {
  const axis = editing.laneAxes.find(axis => axis.key === control.dataset.axis);
  if (!axis) return;
  const reset = control.dataset.action === 'reset-issue-lanes';
  if (reset) axis.lanes = groupedIssues([], axis.group);
  else {
    const index = axis.lanes.findIndex(lane => lane.key === control.dataset.key);
    const to = index + Number(control.dataset.step);
    if (index < 0 || !axis.lanes[to]) return;
    [axis.lanes[index], axis.lanes[to]] = [axis.lanes[to], axis.lanes[index]];
  }
  axis.reset = reset;
  editing.laneOrderChanged.add(axis.key);
  renderLaneOrder(control.dataset);
}

function submitIssueLaneOrder() {
  const display = { ...displayPreferences() };
  for (const { key, group, lanes, reset } of editing.laneAxes) {
    if (!editing.laneOrderChanged.has(key)) continue;
    const orders = { ...display[key] };
    if (reset) delete orders[group];
    else {
      const known = new Set(lanes.flatMap(lane => lane.orderKeys || [lane.key]));
      const next = lanes.flatMap(lane => lane.orderKeys || [lane.key]);
      const prior = orders[group] || [];
      const replacements = next.filter(id => prior.includes(id));
      // Preserve positions for lanes omitted by the active filters.
      const merged = prior.map(id => known.has(id) ? replacements.shift() : id);
      for (const id of next) {
        if (merged.includes(id)) continue;
        const later = next.slice(next.indexOf(id) + 1).find(key => merged.includes(key));
        merged.splice(later ? merged.indexOf(later) : merged.length, 0, id);
      }
      orders[group] = merged;
    }
    display[key] = orders;
  }
  saveIssueDisplay(display);
  formDialog.close();
  renderResults();
  main.querySelector('[popovertarget="display-options"]')?.focus();
}

function filterDefinitions() {
  const teams = trackerTeamIds();
  const singleTeam = teams.length === 1;
  const statusOptions = [...new Map(lanes().map(status => {
    const id = singleTeam && filters.status !== status.name ? `id:${status.id}` : status.name;
    return [id, { id, name: status.name }];
  })).values()];
  const specificStatus = !singleTeam && filters.status?.startsWith('id:') && get('statuses', filters.status.slice(3));
  if (specificStatus) statusOptions.push({ id: filters.status, name: `${specificStatus.name} · ${get('teams', specificStatus.team_id).name}` });
  if (filters.status && !statusOptions.some(option => option.id === filters.status)) {
    const status = filters.status.startsWith('id:') && get('statuses', filters.status.slice(3));
    statusOptions.push({ id: filters.status, name: status ? `${status.name} · ${get('teams', status.team_id)?.name || 'Team'}` : 'Unavailable status' });
  }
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
    assignee: ['Assignee', [{ id: currentUserFilter, name: 'Me' }, { id: 'none', name: 'Unassigned' }, ...data.people]],
    label: ['Label', [...labelOptions.values()]], project: ['Project', data.projects],
    ...(data.projectLabels.length || data.projectLabelGroups.length || filters.projectLabel ? { projectLabel: ['Project label', projectLabelFilterOptions()] } : {}),
    milestone: ['Milestone', data.milestones.filter(item => context().page !== 'projects' || !context().id || item.project_id === context().id)
      .map(item => ({ ...item, name: `${get('projects', item.project_id).name} · ${item.name}` }))],
    cycle: ['Cycle', data.cycles.map(cycle => ({ ...cycle, name: `${get('teams', cycle.team_id).code} · ${cycle.name}` }))],
    ...(data.issueTemplates.length || filters.template ? { template: ['Template', data.issueTemplates.map(template => ({
      id: template.id, name: `${template.name}${template.team_id ? ` · ${get('teams', template.team_id).code}` : ''}${template.archived_at ? ' (archived)' : ''}`,
    }))] } : {}),
    ...(estimatedTeams.length || filters.estimate ? { estimate: ['Estimate', [{ id: 'none', name: 'No estimate' }, ...[...estimates].sort((a, b) => a - b).map(id => ({ id, name: pointLabel(id) }))]] } : {}),
    due: ['Due date', dueOptions],
    dependency: ['Dependency', dependencyOptions],
    ...(offersCustomerFilters() || filters.customer || filters.customerRequest ? { customer: ['Customer', data.customers], customerRequest: ['Customer requests', customerRequestFilters] } : {}),
  };
}

function customerDetailFields() {
  return { customerStatus: ['Customer status', customerStatuses], customerTier: ['Customer tier', customerTiers(data.customers)] };
}

function offersCustomerFilters() {
  return data.role !== 'guest' && data.customers.length > 0;
}

function filterField(key, name, items, fallback) {
  return `<label><span>${name}</span><select data-filter="${key}" class="filter-select">${placeholder(fallback, items, filters[key] || '')}</select></label>`;
}

function renderFilterChips() {
  const active = Object.entries(filterDefinitions()).filter(([key]) => filters[key]);
  const count = document.querySelector('#filter-count');
  const chips = document.querySelector('#active-filters');
  const total = active.length + Number(Boolean(filters.query)) + Number(Boolean(filters.rules));
  count.hidden = !total;
  count.textContent = total;
  chips.hidden = !total;
  chips.innerHTML = active.map(([key, [name, items]]) => {
    const value = items.find(item => String(item.id) === filters[key])?.name || filters[key];
    return `<button class="filter-chip" data-action="remove-filter" data-key="${key}" aria-label="Remove ${escape(name.toLowerCase())} filter"><span>${name}</span> ${escape(value)} <span aria-hidden="true">×</span></button>`;
  }).join('');
  if (filters.query) chips.insertAdjacentHTML('beforeend', `<button class="filter-chip" data-action="remove-filter" data-key="query" aria-label="Remove search filter" title="${escape(filters.query)}"><span>${filters.querySyntax === 'operators' ? 'Operators' : 'Search'}</span> <span class="filter-query-value">${escape(filters.query)}</span> <span aria-hidden="true">×</span></button>`);
  if (filters.rules) chips.insertAdjacentHTML('beforeend', filterRulesChip(filterTarget()));
  document.querySelector('#clear-filters').hidden = !total;
}

function filterRulesChip({ rules, labels, valueName }) {
  const text = describeFilterRules(rules, valueName, labels);
  return `<span class="filter-chip filter-rules-chip"><button type="button" data-action="edit-filter-rules" aria-label="Edit advanced filter: ${escape(text)}" title="${escape(text)}">${escape(text)}</button>
      <button type="button" data-action="remove-filter-rules" aria-label="Remove advanced filter">×</button></span>`;
}

function planningRulesChip() {
  const target = filterTarget();
  return target?.rules ? `<div class="active-filters">${filterRulesChip(target)}</div>` : '';
}

// Quick filter fields plus the ones only nested conditions offer.
function filterRuleFields() {
  const fields = filterDefinitions();
  const teams = trackerTeamIds();
  const none = name => ({ id: 'none', name });
  return { ...fields, creator: ['Creator', [{ id: currentUserFilter, name: 'Me' }, ...data.people]],
    label: ['Label', [none('No label'), ...fields.label[1]]], milestone: ['Milestone', [none('No milestone'), ...fields.milestone[1]]],
    project: ['Project', [none('No project'), ...fields.project[1]]], cycle: ['Cycle', [none('No cycle'), ...fields.cycle[1]]],
    ...(teams.length > 1 ? { team: ['Team', data.teams.filter(team => teams.includes(team.id))] } : {}),
    ...(offersCustomerFilters() ? customerDetailFields() : {}) };
}

function filterValueNames(fields, labels = issueFilterFields, collections = { label: 'labels', team: 'teams', customer: 'customers' }) {
  const names = new Map(Object.entries(fields).map(([field, [, items]]) => [field, new Map(items.map(item => [String(item.id), item.name]))]));
  return (field, value) => {
    const name = names.get(field)?.get(value);
    if (name) return name;
    if (field === 'status' && labels === issueFilterFields) {
      const status = value.startsWith('id:') ? get('statuses', value.slice(3)) : { name: value };
      if (status) return status.name;
    }
    return get(collections[field] || 'projects', value)?.name || `Unavailable ${labels[field].toLowerCase()}`;
  };
}

// The page's nested filter: its conditions, the choices to offer, and how to count and apply matches.
function filterTarget() {
  const collection = projectCollection();
  if (collection) {
    const state = projectDisplay(collection);
    const rows = projectRows(collection);
    const fields = projectRuleFields(rows);
    return { noun: 'project', labels: projectFilterFields, fields, rules: state.rules, others: projectViewFilters.some(key => state[key]),
      valueName: filterValueNames(fields, projectFilterFields, { status: 'projectStatuses', lead: 'people', member: 'people', team: 'teams', label: 'projectLabels', initiative: 'initiatives', customer: 'customers' }),
      count: rules => matchingProjects(rows, state, rules).length,
      apply: rules => { state.rules = rules ?? undefined; render(); }, control: '[popovertarget="project-filters"]' };
  }
  const { page, id } = context();
  if (page === 'initiatives' && !id) {
    const current = currentInitiativeFilters();
    const fields = initiativeRuleFields(data);
    return { noun: 'initiative', labels: initiativeFilterFields, fields, rules: current.rules, others: Object.keys(current).some(key => key !== 'rules' && current[key]),
      valueName: filterValueNames(fields, initiativeFilterFields, { owner: 'people', team: 'teams', label: 'labels' }),
      count: rules => matchingInitiatives(data, initiativeDisplay().tab, current, rules).items.length,
      apply: rules => { if (rules) current.rules = rules; else delete current.rules; render(); }, control: '[popovertarget="initiative-filters"]' };
  }
  if (!main.querySelector('#issue-results')) return null;
  const fields = filterRuleFields();
  const issueDependencies = dependencies();
  return { noun: 'issue', labels: issueFilterFields, fields, rules: filters.rules, others: Object.keys(filterDefinitions()).some(key => filters[key]) || filters.query,
    valueName: filterValueNames(fields), count: rules => shownIssues(issueDependencies, rules).length,
    apply: rules => {
      const { rules: _previous, ...rest } = filters;
      filters = rules ? { ...rest, rules } : rest;
      renderResults();
    }, control: '[popovertarget="property-filters"]' };
}

function filterRulesForm() {
  const target = filterTarget();
  if (!target) return;
  openForm('Advanced filter', 'filter-rules', `<div id="filter-rules-editor"></div>
    ${target.others ? `<p class="field-hint">Your other filters stay on. ${target.noun[0].toUpperCase()}${target.noun.slice(1)}s must match those too.</p>` : ''}<p class="filter-match" role="status"></p>`, 'Apply filter');
  formDialog.classList.add('filter-dialog');
  const editor = connectFilterEditor(formDialog.querySelector('#filter-rules-editor'), target.rules, {
    fields: target.fields, labels: target.labels, valueName: target.valueName,
    onChange: () => {
      const count = target.count(editor.value());
      formDialog.querySelector('.filter-match').textContent = `${count} matching ${target.noun}${count === 1 ? '' : 's'}`;
    },
  });
  editing.rules = editor;
}

function setFilterRules(rules) {
  const target = filterTarget();
  target?.apply(rules);
  if (target) main.querySelector(target.control)?.focus();
}

function issueGroupOptions() {
  const { page, id } = context();
  return [{ id: 'status', name: 'Status' }, { id: 'assignee', name: 'Assignee' }, { id: 'priority', name: 'Priority' }, { id: 'team', name: 'Team' },
    { id: 'project', name: 'Project' }, { id: 'cycle', name: 'Cycle' },
    ...(page === 'projects' && id ? [{ id: 'milestone', name: 'Milestone' }] : [])];
}

function swimlaneField() {
  const group = issueGrouping();
  const options = issueGroupOptions().filter(option => option.id !== group);
  return filterField('swimlane', 'Swimlanes', options, 'No swimlanes');
}

function issueSwimlane() {
  return layout === 'board' && filters.swimlane !== issueGrouping() && issueGroupOptions().some(group => group.id === filters.swimlane)
    ? filters.swimlane : '';
}

function groupedIssues(issues, group = issueGrouping()) {
  if (group === 'none') return [{ key: 'all', name: 'Issues', issues }];
  if (group === 'status') {
    const teamIds = new Set(trackerTeamIds());
    const statusKeys = Map.groupBy(data.statuses.filter(item => teamIds.has(item.team_id)), statusLaneKey);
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
      return { key, name, orderKeys: statusKeys.get(key).map(item => item.id),
        category: status.category, icon: statusIcon(status), issues: issues.filter(issue => statusLaneKey(get('statuses', issue.status_id)) === key) };
    });
  }
  if (group === 'assignee') {
    const assignee = resolvePersonFilter(filters.assignee, data.viewer);
    return [...data.people, { id: 'none', name: 'Unassigned' }].filter(person => !assignee || person.id === assignee)
      .map(person => ({ key: person.id, name: person.name, icon: avatar(get('people', person.id)), issues: issues.filter(issue => (issue.assignee_id || 'none') === person.id) }));
  }
  if (group === 'priority') {
    return [1, 2, 3, 4, 0].filter(priority => !filters.priority || filters.priority === String(priority) || filters.priority === 'high' && priority <= 2 && priority > 0)
      .map(priority => ({ key: String(priority), name: priorityNames[priority], icon: priorityIcon(priority), issues: issues.filter(issue => issue.priority === priority) }));
  }
  if (group === 'milestone') {
    const milestones = [...milestonesFor(context().id), { id: 'none', name: 'No milestone' }];
    const byMilestone = Map.groupBy(issues, issue => issue.milestone_id || 'none');
    return milestones.filter(milestone => !filters.milestone || milestone.id === filters.milestone)
      .map(milestone => ({ key: milestone.id, name: milestone.name, target: milestone.target_date, issues: byMilestone.get(milestone.id) || [] }));
  }
  if (group === 'project' || group === 'cycle') {
    const field = `${group}_id`;
    const members = Map.groupBy(issues, issue => issue[field] || 'none');
    const teams = new Set(trackerTeamIds());
    const { page, id } = context();
    const forced = page === (group === 'project' ? 'projects' : 'cycles') ? id : null;
    const selected = forced || filters[group];
    const projectIds = group === 'project' && new Set(data.projectTeams.filter(link => teams.has(link.team_id)).map(link => link.project_id));
    const pool = group === 'cycle' ? data.cycles.filter(cycle => teams.has(cycle.team_id)) : data.projects.filter(project => projectIds.has(project.id));
    const included = pool.filter(item => (!selected || item.id === selected) && (!item.archived_at || item.id === selected || members.has(item.id)));
    if (group === 'project') included.sort((a, b) => a.name.localeCompare(b.name));
    else included.sort((a, b) => b.start_date.localeCompare(a.start_date) || a.name.localeCompare(b.name));
    const names = Map.groupBy(included, item => item.name);
    return [...included, ...(!selected ? [{ id: 'none', name: `No ${group}` }] : [])].map(item => ({
      key: item.id, name: group === 'cycle' && names.get(item.name)?.length > 1
        ? `${item.name} · ${get('teams', item.team_id)?.name || ''}` : item.name,
      issues: members.get(item.id) || [],
    }));
  }
  return data.teams.map(team => ({ key: team.id, name: team.name, issues: issues.filter(issue => issue.team_id === team.id) }));
}

function renderSelection(issues, redraw = false) {
  const bulk = document.querySelector('#bulk-actions');
  const selectAll = document.querySelector('#select-all');
  const chosen = issues.filter(issue => selection.has(issue.id));
  const checkboxes = chosen.length || redraw ? main.querySelectorAll('[data-select-issue-group]') : [];
  if (checkboxes.length) {
    const groups = chosen.length ? new Map(groupedIssues(issues, issueSwimlane() || issueGrouping()).map(group => [group.key, group.issues])) : null;
    for (const input of checkboxes) {
      const members = groups?.get(input.value) || [];
      const count = members.filter(issue => selection.has(issue.id)).length;
      input.checked = Boolean(members.length && count === members.length);
      input.indeterminate = count > 0 && count < members.length;
      const summary = input.closest('.issue-group-selection').querySelector('.group-selection-count');
      summary.textContent = count ? `${count} selected` : '';
    }
  }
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
  const visible = new Set(visibleIssueLinks().map(link => link.dataset.issueLink));
  const collapsed = chosen.filter(issue => !visible.has(issue.id)).length;
  const statuses = lanes().filter(status => status.category !== 'triage' && chosen.every(issue => !issue.is_duplicate && !awaitingTriage(issue)
    && statusesFor(issue.team_id).some(candidate => statusLaneKey(candidate) === statusLaneKey(status))));
  const assignees = data.people.filter(person => chosen.every(issue => data.assignable[issue.team_id]?.includes(person.id)));
  const cycles = cyclesFor(chosen[0].team_id).filter(cycle => chosen.every(issue => cycleAssignmentAllowed(issue, cycle)));
  const cycleChoices = [...(chosen.some(issue => issue.cycle_id) ? [{ id: 'none', name: 'No cycle' }] : []), ...cycles];
  const archive = context().page === 'archive';
  bulk.querySelector('.bulk-controls').innerHTML = `<strong role="status">${chosen.length} selected${collapsed ? ` <span class="muted">· ${collapsed} collapsed</span>` : ''}</strong>
    ${collapsed ? '<button type="button" class="text-button" data-action="clear-collapsed-selection">Deselect collapsed</button>' : ''}${archive ? '' : `
    ${statuses.length ? `<select data-bulk="status" aria-label="Change status of selected issues">${placeholder('Status', statuses.map(status => ({ id: status.name, name: status.name })))}</select>` : ''}
    <select data-bulk="priority" aria-label="Change priority of selected issues">${placeholder('Priority', priorityNames.map((name, id) => ({ id, name })))}</select>
    <select data-bulk="assignee_id" aria-label="Assign selected issues">${placeholder('Assignee', [{ id: 'none', name: 'Unassigned' }, ...assignees])}</select>
    ${cycleChoices.length ? `<select data-bulk="cycle_id" aria-label="Change cycle of selected issues">${placeholder('Cycle', cycleChoices)}</select>` : ''}
    ${chosen.every(issue => !issueReadOnly(issue)) ? '<button type="button" class="button compact" data-action="edit-selected-issues">Edit properties</button>' : ''}
    ${moveDestinations(chosen).length ? '<button type="button" class="button compact" data-action="move-selected-issues">Move</button>' : ''}`}
    <button type="button" class="button compact" data-action="bulk-issue-subscription" data-subscribed="true" ${chosen.every(issue => data.subscriptions.includes(issue.id)) ? 'disabled' : ''}>Subscribe</button>
    <button type="button" class="button compact" data-action="bulk-issue-subscription" data-subscribed="false" ${chosen.every(issue => !data.subscriptions.includes(issue.id)) ? 'disabled' : ''}>Unsubscribe</button>
    <button class="button compact" data-action="bulk-archive">${archive ? 'Restore' : 'Archive'}</button>
    ${data.role !== 'guest' && chosen.every(issue => !issueInRetiredTeam(issue)) ? '<button type="button" class="button compact delete-issue-action" data-action="delete-selected-issues">Delete</button>' : ''}
    <button class="text-button" data-action="clear-selection">Clear selection</button>`;
}

function renderResults() {
  const results = document.querySelector('#issue-results');
  if (!results) return displayQueue();
  const previousBoard = results.querySelector('.board');
  const focusedBoard = previousBoard === document.activeElement;
  const scrollLeft = previousBoard?.scrollLeft;
  const scrollTop = previousBoard?.scrollTop;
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
  for (const key of Object.keys(issueDisplayProperties)) results.classList.toggle(`hide-${key}`, display[key] === false);
  const showEmpty = display.empty ?? board;
  if (!issues.length && !showEmpty && !quickIssue) {
    const unfilteredActivity = tab === 'activity' && !Object.entries(filters).some(([key, value]) => !['sort', 'sortDirection', 'group', 'swimlane', 'querySyntax'].includes(key) && value);
    results.innerHTML = unfilteredActivity ? empty('No issue activity yet', 'Issues you create, update, or comment on will appear here.')
      : empty('No issues found', context().page === 'archive' ? 'Archived issues will appear here.' : 'Adjust your filters or create a new issue.');
    renderSelection(issues);
    renderPreview();
    return;
  }
  const groupType = issueGrouping();
  const eligible = groupedIssues(issues).filter(group => showEmpty || group.issues.length || quickIssue?.key === group.key);
  const groups = board ? orderIssueLanes(eligible, display.columnOrder?.[groupType]) : eligible;
  const swimlane = issueSwimlane();
  const canDrop = board && [groupType, swimlane].some(type => ['status', 'assignee', 'priority', 'milestone', 'project', 'cycle'].includes(type))
    && (groupType !== 'milestone' || !context().item?.archived_at);
  const view = { groupType, swimlane, canDrop, board, display, blocked: issueDependencies.blocked };
  if (!groups.length) results.innerHTML = empty('No matching groups', 'Adjust your filters to show issues.');
  else if (swimlane) results.innerHTML = renderIssueSwimlanes(issues, groups, view, showEmpty);
  else results.innerHTML = `<div class="${board ? 'board' : 'issue-list'}" data-grouping="${groupType}" ${board ? 'role="region" tabindex="0" aria-label="Issue board"' : ''}>
    ${groups.map(group => renderIssueLane(group, view)).join('')}</div>`;
  const nextBoard = board ? results.querySelector('.board') : null;
  if (nextBoard) nextBoard.dataset.boardScope = scope;
  if (nextBoard?.dataset.columnCount) nextBoard.style.setProperty('--issue-board-columns', nextBoard.dataset.columnCount);
  if (nextBoard && previousBoard?.dataset.grouping === groupType && (previousBoard.dataset.swimlaneGroup || '') === swimlane) {
    nextBoard.scrollLeft = scrollLeft;
    nextBoard.scrollTop = scrollTop;
    if (focusedBoard) nextBoard.focus({ preventScroll: true });
  }
  renderSelection(issues);
  renderPreview();
}

function renderIssueLane(group, view, row) {
  const { groupType, swimlane, canDrop, board, display, blocked } = view;
  const rowKey = row?.key ?? '';
  const collapsed = !board && collapsedGroups.has(JSON.stringify([scope, groupType, group.key]));
  const title = row ? '' : board ? `<h2>${escape(group.name)}</h2><span class="lane-count">${group.issues.length}</span>`
    : `<h2><button type="button" class="lane-toggle" data-action="toggle-group" data-key="${escape(group.key)}" aria-expanded="${!collapsed}"><span aria-hidden="true" class="lane-chevron"></span>${group.icon || ''}<span>${escape(group.name)}</span><span class="lane-count">${group.issues.length}</span></button></h2>`;
  const teams = ['milestone', 'project', 'cycle'].includes(groupType) || groupType === 'status' && group.category !== 'triage'
    ? quickIssueTeams(group.key, rowKey) : [];
  const add = teams.length > 0;
  const inline = add && quickIssue?.key === group.key && (quickIssue.rowKey ?? '') === rowKey ? quickIssueForm(group, teams) : '';
  const anchor = inline && group.issues.some(issue => issue.id === quickIssue.after) ? quickIssue.after : null;
  const quickAttributes = `data-key="${escape(group.key)}" data-swimlane-key="${escape(rowKey)}"`;
  return `<section class="lane ${board ? 'board-lane' : ''}" data-issue-lane ${canDrop ? `data-lane="${escape(group.key)}" data-swimlane-key="${escape(rowKey)}"` : ''}
    ${row ? `aria-label="${escape(row.name)} · ${escape(group.name)}"` : ''}>
    ${row || groupType === 'none' && !board ? '' : `<div class="lane-title">${issueGroupSelection(group)}${board ? group.icon || '' : ''}${title}
      ${group.target ? `<time class="milestone-date" datetime="${escape(group.target)}" title="Target ${dateLabel(group.target, true)}">${dateLabel(group.target)}</time>` : ''}
      ${add ? `<button type="button" class="lane-add" data-action="${board ? 'add-to-group' : 'quick-add-issue'}" ${quickAttributes} aria-label="Add issue to ${escape(group.name)}" title="Add issue">${icon('plus')}</button>` : ''}</div>`}
    <div class="lane-issues" ${collapsed ? 'hidden' : ''}>${group.issues.map(issue => {
      const card = board ? boardCard(issue, canDrop, blocked.has(issue.id), display) : issueRow(issue, blocked.has(issue.id));
      return card + (issue.id === anchor ? inline : '');
    }).join('')}${!group.issues.length && !inline && !swimlane ? '<p class="empty-lane">No issues</p>' : ''}
    ${inline && !anchor ? inline : ''}
    ${add && !inline && (board || !group.issues.length) ? `<button type="button" class="lane-quick-add" data-action="quick-add-issue" ${quickAttributes}
      aria-label="Quick add issue to ${escape(group.name)}${row ? ` · ${escape(row.name)}` : ''}">${icon('plus')}<span>Add issue</span></button>` : ''}</div></section>`;
}

function issueGroupSelection(group) {
  if (!group.issues.length) return '';
  return `<label class="issue-group-selection"><input type="checkbox" data-select-issue-group value="${escape(group.key)}" aria-label="Select issues in ${escape(group.name)}">
    <span class="group-selection-count muted" aria-hidden="true"></span></label>`;
}

function issueSwimlaneStorageKey(type, key) {
  return JSON.stringify([scope, 'swimlane', type, key]);
}

function renderIssueSwimlanes(issues, columns, view, showEmpty) {
  const rows = orderIssueLanes(groupedIssues(issues, view.swimlane).filter(row => showEmpty || row.issues.length || quickIssue?.rowKey === row.key),
    view.display.swimlaneOrder?.[view.swimlane]);
  if (!rows.length) return empty('No matching swimlanes', 'Adjust your filters to show issues.');
  return `<div class="board board-swimlanes" role="region" tabindex="0" aria-label="Issue board with swimlanes"
    data-grouping="${view.groupType}" data-swimlane-group="${view.swimlane}" data-column-count="${columns.length}">
    ${columns.map(column => `<div class="lane-title swimlane-column-title">${column.icon || ''}<h2>${escape(column.name)}</h2>
      <span class="lane-count">${column.issues.length}</span></div>`).join('')}
    ${rows.map(row => {
      const collapsed = collapsedGroups.has(issueSwimlaneStorageKey(view.swimlane, row.key));
      const members = new Set(row.issues.map(issue => issue.id));
      return `<div class="swimlane-title"><div class="swimlane-heading">${issueGroupSelection(row)}<h2><button type="button" class="lane-toggle" data-action="toggle-issue-swimlane" data-key="${escape(row.key)}"
        aria-expanded="${!collapsed}"><span class="lane-chevron" aria-hidden="true"></span>${row.icon || ''}<span>${escape(row.name)}</span>
        <span class="lane-count">${row.issues.length}</span></button></h2></div></div>${collapsed ? '' : columns.map(column =>
        renderIssueLane({ ...column, issues: column.issues.filter(issue => members.has(issue.id)) }, view, row)).join('')}`;
    }).join('')}</div>`;
}

function quickIssueTeams(key, rowKey = '') {
  const { page, item } = context();
  if (page === 'archive' || ['projects', 'cycles'].includes(page) && item?.archived_at) return [];
  const secondary = rowKey ? issueSwimlane() : '';
  const fits = (team, group, value) => {
    if (group === 'team') return team.id === value;
    if (group === 'assignee') return value === 'none' || data.assignable[team.id]?.includes(value);
    if (group === 'status') return statusesFor(team.id).some(status => status.category !== 'triage' && statusLaneKey(status) === value);
    if (group === 'project') return value === 'none' || projectsFor(team.id).some(project => project.id === value);
    if (group === 'cycle') return value === 'none' || cyclesFor(team.id).some(cycle => cycle.id === value && !rolloverFor(cycle.id));
    return true;
  };
  return trackerTeamIds().map(id => get('teams', id)).filter(team => team && !team.retired_at
    && fits(team, issueGrouping(), key) && fits(team, secondary, rowKey));
}

function quickIssueContext(key, rowKey, id) {
  const preferred = id || (rowKey ? quickIssueTeams(key, rowKey)[0]?.id : undefined);
  const draft = issueCreationContext(null, key, preferred);
  const group = rowKey ? issueSwimlane() : '';
  for (const [dimension, value] of [[issueGrouping(), key], [group, rowKey]]) {
    if (dimension === 'project' || dimension === 'cycle') {
      draft[`${dimension}_id`] = value === 'none' ? null : value;
    }
  }
  if (group === 'priority') draft.priority = Number(rowKey);
  if (group === 'assignee') draft.assignee_id = rowKey === 'none' ? null : rowKey;
  if (group === 'status') draft.status_id = statusesFor(draft.team_id).find(status => statusLaneKey(status) === rowKey)?.id;
  if (group === 'milestone') draft.milestone_id = rowKey === 'none' ? null : rowKey;
  return draft;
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

function startQuickIssue(key, rowKey) {
  if (writePending || !quickIssueTeams(key, rowKey).length) return;
  quickIssue = { key, rowKey, title: '', teamId: quickIssueContext(key, rowKey).team_id };
  renderResults();
  main.querySelector('#quick-issue-form input[name="title"]')?.focus();
}

function cancelQuickIssue() {
  if (!quickIssue || writePending) return;
  const { key, rowKey } = quickIssue;
  quickIssue = undefined;
  renderResults();
  [...main.querySelectorAll('[data-action="quick-add-issue"]')].find(button => button.dataset.key === key && button.dataset.swimlaneKey === rowKey)?.focus();
}

async function submitQuickIssue(form) {
  const current = quickIssue;
  if (!current) return;
  const values = new FormData(form);
  const draft = quickIssueContext(current.key, current.rowKey, values.get('team_id'));
  const fields = Object.fromEntries(Object.entries(draft).filter(([, value]) => value != null));
  if (current.rowKey && issueSwimlane() === 'assignee') fields.assignee_id = draft.assignee_id;
  for (const dimension of [issueGrouping(), current.rowKey && issueSwimlane()]) {
    if (dimension === 'project' || dimension === 'cycle') fields[`${dimension}_id`] = draft[`${dimension}_id`];
  }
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
  const returnFocus = Boolean(document.activeElement?.closest('#bulk-actions'));
  const links = returnFocus ? visibleIssueLinks() : [];
  const anchor = links.find(link => link.dataset.issueLink === selectionAnchor) || links.find(link => selection.has(link.dataset.issueLink));
  selection.clear();
  selectionAnchor = rangeBase = undefined;
  renderSelection(shownIssues(), true);
  if (returnFocus) (anchor || main.querySelector('#issue-results .lane-toggle, #issue-results .board') || main.querySelector('[data-action="find-in-view"]'))?.focus({ preventScroll: true });
}

function setIssueSelection(issues, ids, checked, anchor) {
  selectionAnchor = anchor;
  rangeBase = undefined;
  for (const id of ids) {
    if (checked) selection.add(id);
    else selection.delete(id);
  }
  renderSelection(issues, true);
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
    <a class="issue-link" data-issue-link="${issue.id}" href="${issueLink(issue)}" ${canReorderIssue(issue) ? `draggable="true" data-drag="${escape(issue.id)}"` : ''}><span class="issue-id">${escape(issue.identifier)}</span><span class="issue-name">${issueStatusIcon(issue)}${blockedMark(blocked)}<span title="${escape(issue.title)}">${escape(issue.title)}</span></span><span class="row-labels">${issueLabels(issue)}${estimateBadge(issue)}</span></a>
    <div class="row-properties">${customerBadge(issueCustomers(data).get(issue.id))}<span class="row-project">${project ? `<span class="project-pill">${escape(project.name)}</span>` : ''}</span><span class="row-owner">${rowAssignee(issue)}</span>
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
  const canMove = data.role !== 'guest' && activeTeams().some(team => team.id !== issue.team_id);
  const neighbors = manualIssueNeighbors(issue);
  menu.dataset.issue = issue.id;
  menu.setAttribute('aria-label', `Actions for ${issue.identifier}`);
  menu.innerHTML = `<a class="button compact" href="${issueLink(issue)}" autofocus>${icon('external')}Open issue</a>
    <button type="button" class="button compact" data-action="row-preview-issue" data-id="${id}">${icon('views')}Preview issue</button>
    <button type="button" class="button compact" data-action="copy-issue" data-id="${id}">${icon('link')}Copy link</button>
    <button type="button" class="button compact" data-action="copy-issue-branch" data-id="${id}">${icon('reviews')}Copy branch name</button>
    ${Object.entries(neighbors).map(([direction, anchor]) => `<button type="button" class="button compact"
      data-action="reorder-issue" data-id="${id}" data-anchor="${escape(anchor.id)}" data-direction="${direction}">${direction === 'before' ? 'Move up' : 'Move down'}</button>`).join('')}
    ${issueReadOnly(issue) ? '' : `${control.closest('.board-item') && boardMoveAxes(issue).length
      ? `<button type="button" class="button compact" data-action="move-on-issue-board" data-id="${id}">${icon('external')}Move on board</button>` : ''}
      <div class="row-action-fields">
      ${awaitingTriage(issue) || issue.is_duplicate ? '' : field('status_id', 'Status', statusesFor(issue.team_id).filter(status => status.category !== 'triage'), issue.status_id, null)}
      ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), issue.priority, null)}
      ${field('assignee_id', 'Assignee', assigneesFor(issue.team_id, issue.assignee_id), issue.assignee_id, 'Unassigned')}
      ${cycleField(issue.team_id, issue.cycle_id, issue)}
    </div>${duplicateMenuActions(issue)}${canMove ? `<button type="button" class="button compact" data-action="move-issue" data-id="${id}">${icon('external')}Move to team</button>` : ''}`}
    ${issueInRetiredTeam(issue) ? '' : `<button type="button" class="button compact" data-action="archive-issue" data-id="${id}">${icon(issue.archived_at ? 'cycle' : 'archive')}${issue.archived_at ? 'Restore issue' : 'Archive issue'}</button>
    ${deleteIssueControl(issue)}`}`;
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
  main.querySelector(':is(.issue-row-actions, .board-touch-handle)[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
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
  if (issueReadOnly(issue)) return avatar(person);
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

function boardCard(issue, canDrag, blocked, display) {
  const project = get('projects', issue.project_id);
  const due = dateLabel(issue.due_date);
  const cycle = get('cycles', issue.cycle_id);
  const milestone = get('milestones', issue.milestone_id);
  const visible = key => issuePropertyVisible(display, key);
  const properties = `${visible('labels') ? issueLabels(issue) : ''}${visible('estimate') ? estimateBadge(issue) : ''}${visible('customers') ? customerBadge(issueCustomers(data).get(issue.id)) : ''}
    ${visible('project') && project ? `<span class="project-pill">${escape(project.name)}</span>` : ''}
    ${visible('cycle') && cycle ? `<span class="project-pill board-cycle">${escape(cycle.name)}</span>` : ''}
    ${visible('milestone') && milestone ? `<span class="project-pill board-milestone">${escape(milestone.name)}</span>` : ''}
    ${visible('due') && due ? `<span class="board-due ${overdue(issue, today()) ? 'overdue' : ''}">${due}</span>` : ''}
    ${tab === 'activity' ? activityDate(issue) : ''}`.trim();
  const assignee = visible('assignee') ? `<span class="row-owner">${avatar(get('people', issue.assignee_id))}</span>` : '';
  const movable = canReorderIssue(issue) || canDrag && !issueReadOnly(issue);
  return `<div class="board-item ${selection.has(issue.id) ? 'row-selected' : ''}">${selectionCheckbox(issue)}<a class="board-card" data-issue-link="${issue.id}" href="${issueLink(issue)}" ${movable ? `draggable="true" data-drag="${issue.id}"` : ''}>
    <div class="board-meta"><span class="issue-id">${escape(issue.identifier)} ${visible('status') || issue.is_duplicate && display.status !== false ? issueStatusIcon(issue) : ''}${blockedMark(blocked)}</span>${visible('priority') ? priorityIcon(issue.priority) : ''}</div>
    <strong>${escape(issue.title)}</strong>${properties || assignee ? `<div class="board-meta"><div>${properties}</div>${assignee}</div>` : ''}</a>${rowActionControl(issue)}
    ${movable ? `<button type="button" class="icon-button board-touch-handle" data-issue-touch-handle data-action="open-row-issue-actions"
      data-id="${escape(issue.id)}" aria-label="Drag or open actions for ${escape(issue.identifier)}" aria-controls="row-issue-actions" aria-expanded="false"><span aria-hidden="true">⠿</span></button>` : ''}</div>`;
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
  const focusedId = focused?.matches('.resolved-thread > summary') ? focused.closest('li').id : focused?.id;
  const focusedIssueResource = focused?.closest('.issue-resources [data-resource-link]')?.dataset.resourceLink;
  const focusedAddResource = focused?.matches('[data-action="add-issue-resource"]');
  const focusedSubIssue = focused?.matches('[data-action="move-sub-issue"]') && focused.closest('[data-child-issue]')?.dataset.childIssue;
  const focusedSubToggle = focused?.matches('[data-action="toggle-sub-issues"]');
  const focusedDueDateEdit = focused?.matches('[data-action="edit-issue-due-date"]');
  const focusedLabelEdit = focused?.matches('[data-action="edit-issue-labels"]');
  const focusedPropertySearch = focused?.matches('[data-action="search-issue-property"]') && focused.dataset.field;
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
    const children = childIssues(issue);
    const assignee = get('people', issue.assignee_id);
    const activities = data.activity.filter(entry => entry.issue_id === issue.id);
    const archiveAction = issue.archived_at ? 'Restore issue' : 'Archive issue';
    const subscribed = data.subscriptions.includes(issue.id);
    const canMove = !issueReadOnly(issue) && data.role !== 'guest' && activeTeams().some(item => item.id !== issue.team_id);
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
        <button class="button compact" data-action="copy-issue-branch">Copy branch name</button>
        ${issueReadOnly(issue) ? '' : '<button class="button compact" data-action="add-relation">Add relationship</button>'}
        ${issueInRetiredTeam(issue) ? '' : duplicateMenuActions(issue)}
        ${data.role !== 'guest' && !issueReadOnly(issue) ? '<button class="button compact" data-action="configure-recurrence">Repeat issue</button>' : ''}
        ${canMove ? '<button class="button compact" data-action="move-issue">Move to team</button>' : ''}${issueInRetiredTeam(issue) ? '' : deleteIssueControl(issue)}</div>${close}</div></header>
      <div class="detail-body">
        <div class="detail-title"><div class="title-content" id="title-content"><h2 id="issue-title" tabindex="-1">${issueReadOnly(issue) ? escape(issue.title) : `<button class="editable-text editable-title" data-action="edit-title" title="Edit title">${escape(issue.title)}</button>`}</h2></div>${issueReadOnly(issue) ? `<span class="subtle-tag">${team.retired_at ? 'Retired team' : 'Archived'}</span>` : '<button class="button compact" data-action="edit-issue">Edit issue</button>'}</div>
        ${parent ? `<div class="issue-parent"><a class="relation" href="${issueLink(parent)}">Parent · ${escape(parent.identifier)} ${escape(parent.title)}</a>
          ${issueReadOnly(issue) ? '' : `<button type="button" class="icon-button" data-action="unlink-parent" data-id="${issue.id}" aria-label="Remove parent" title="Remove parent">${icon('close')}</button>`}</div>` : ''}
        ${issue.is_duplicate ? duplicateBanner(issue) : ''}
        ${awaitingTriage(issue) && !issueReadOnly(issue) ? triageActions(issue, team) : ''}
        ${issueIntakeSource(issue)}
        <div class="detail-grid">
          <section class="detail-properties" aria-label="Issue properties"><h3>Properties</h3><dl class="properties">
            ${detailProperty(issue, 'status_id', 'Status', statusesFor(team.id).filter(item => item.category !== 'triage'), null, `${issueStatusIcon(issue)} ${issue.is_duplicate ? 'Duplicate' : escape(status.name)}`)}
            ${detailProperty(issue, 'priority', 'Priority', priorityNames.map((name, id) => ({ name, id })), null, `${priorityIcon(issue.priority)} ${priorityNames[issue.priority]}`)}
            ${team.estimate_enabled ? detailProperty(issue, 'estimate', 'Estimate', issueEstimateOptions(team, issue.estimate), 'No estimate', issue.estimate === null ? 'No estimate' : pointLabel(issue.estimate)) : ''}
            ${detailProperty(issue, 'assignee_id', 'Assignee', assigneesFor(team.id, issue.assignee_id), 'Unassigned', `${avatar(assignee)} ${escape(assignee?.name || 'Unassigned')}`)}
            ${detailProperty(issue, 'project_id', 'Project', projectsFor(team.id, issue.project_id), 'No project', project ? `<a href="#projects/${project.id}">${escape(project.name)}</a>` : 'No project')}
            ${project ? detailProperty(issue, 'milestone_id', 'Milestone', milestonesFor(project.id), 'No milestone', escape(milestone?.name || 'No milestone')) : ''}
            ${detailProperty(issue, 'cycle_id', 'Cycle', issueCycleChoices(issue), 'No cycle', cycle ? `<a href="#cycles/${cycle.id}">${escape(cycle.name)}</a>` : 'No cycle')}
            <div><dt>Due date</dt><dd>${issueReadOnly(issue) ? dateLabel(issue.due_date, true) || 'No due date' : `<input type="date" aria-label="Due date" data-property="due_date" value="${issue.due_date || ''}"><button type="button" class="button compact" data-action="edit-issue-due-date" aria-keyshortcuts="D" title="Choose date (D)">Choose date</button>`}</dd></div>
            ${template ? `<div><dt>Template</dt><dd>${escape(template.name)}</dd></div>` : ''}
            ${recurrenceProperty(issue)}
            <div><dt>Labels</dt><dd>${issueLabels(issue)}${issueReadOnly(issue) ? '' : '<button type="button" class="button compact" data-action="edit-issue-labels" aria-keyshortcuts="L" title="Edit labels (L)">Edit labels</button>'}</dd></div>
          </dl>${issueRelations(issue)}<p class="form-error" id="property-error" role="alert"></p>${issueInRetiredTeam(issue) ? '' : `<button class="button compact archive-action" data-action="archive-issue">${archiveAction}</button>`}</section>
          <div class="detail-main">
            <div class="detail-section-heading"><h3>Description</h3>${issue.description && !issueReadOnly(issue) ? '<button type="button" class="text-button" data-action="edit-description">Edit description</button>' : ''}</div>
            <div id="description-content" tabindex="-1" class="issue-description ${issue.description ? '' : 'muted'}">${issue.description || issueReadOnly(issue) ? `<div class="markdown-content">${renderMarkdown(issue.description || 'No description')}</div>` : '<button type="button" class="editable-text" data-action="edit-description">Add a description</button>'}</div>
            ${issueFileList(issue)}
            ${issuePullRequests(issue, data.pullRequests)}
            ${resourceLinks('issue', issue)}
            ${data.role === 'guest' ? '' : customerSection('issue', issue, data, { editable: canEditNeeds('issue', issue), renderMarkdown })}
            ${subIssuesSection(issue, children)}
            ${copies.length ? `<section class="detail-section issue-duplicates"><div class="detail-section-heading"><h3>Duplicates <span class="lane-count">${copies.length}</span></h3></div>
              ${copies.map(copy => `<a class="sub-issue" href="${issueLink(copy)}">${issueStatusIcon(copy)}<span class="issue-id">${escape(copy.identifier)}</span>${escape(copy.title)}</a>`).join('')}</section>` : ''}
            <section class="detail-section"><div class="detail-section-heading"><h3>Activity</h3><button class="button compact" data-action="issue-subscribers">Subscribers</button><button class="button compact" data-action="issue-subscription" aria-pressed="${subscribed}">${subscribed ? 'Unsubscribe' : 'Subscribe'}</button></div>
              <ol class="activity">${issueActivityRows(activities, { issue })}</ol>
              ${issueReadOnly(issue) ? '' : `<form id="comment-form">${markdownEditor({ name: 'body', id: 'comment-input', label: 'Comment', placeholder: 'Write a comment…', max: 5000, required: true, hiddenLabel: true, mentionTeam: issue.team_id, attachments: true })}
                <div class="detail-section-heading"><p class="form-error" role="alert"></p><button type="submit" class="button">Post comment</button></div></form>`}
            </section>
          </div>
        </div>
      </div>`;
  }
  if (issue?.description) markQuotes(issueDialog.querySelector('#description-content .markdown-content'), data.activity.filter(entry => entry.issue_id === issue.id && entry.quote), issueDialog);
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
  } else if (!openedDifferentIssue && /^(comment-\d+|description-content|issue-customers)$/.test(focusedId || '')) {
    (issueDialog.querySelector(`#${focusedId} > .activity-content > .resolved-thread > summary`) || issueDialog.querySelector(`#${focusedId}`))?.focus({ preventScroll: true });
  } else if (!openedDifferentIssue && reactionComment) {
    focusCommentReaction(reactionComment.id, focused.dataset.emoji);
  } else if (!openedDifferentIssue && (focusedIssueResource || focusedAddResource)) {
    focusResourceLink('issue', issue?.id, focusedIssueResource);
  } else if (!openedDifferentIssue && focusedSubIssue) {
    focusSubIssue(focusedSubIssue, focused.dataset.direction);
  } else if (!openedDifferentIssue && focusedDueDateEdit) {
    issueDialog.querySelector('[data-action="edit-issue-due-date"]')?.focus({ preventScroll: true });
  } else if (!openedDifferentIssue && focusedLabelEdit) {
    issueDialog.querySelector('[data-action="edit-issue-labels"]')?.focus({ preventScroll: true });
  } else if (!openedDifferentIssue && focusedPropertySearch) {
    issueDialog.querySelector(`[data-action="search-issue-property"][data-field="${focusedPropertySearch}"]`)?.focus({ preventScroll: true });
  } else if (!openedDifferentIssue && focusedSubToggle) {
    issueDialog.querySelector('[data-action="toggle-sub-issues"]')?.focus({ preventScroll: true });
  }
  detailAnchor = focus ? location.hash : undefined;
}

function duplicateBanner(issue) {
  const original = get('issues', issue.duplicate_of_id);
  return `<div class="issue-duplicate-summary">${issueStatusIcon(issue)}
    ${original ? `<a class="duplicate-relation" href="${issueLink(original)}">Duplicate of ${escape(original.identifier)} · ${escape(original.title)}</a>`
      : '<span>Marked as duplicate</span>'}
    ${issueReadOnly(issue) ? '' : '<button type="button" class="button compact" data-action="unlink-duplicate">Remove duplicate link</button>'}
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
  if (issueReadOnly(issue) || awaitingTriage(issue)) return '';
  const id = escape(issue.id);
  return `<button type="button" class="button compact" data-action="link-duplicate" data-id="${id}">${icon('views')}${issue.is_duplicate ? 'Change original issue' : 'Mark as duplicate'}</button>
    ${!issue.is_duplicate && data.role !== 'guest' ? `<button type="button" class="button compact" data-action="merge-issue" data-id="${id}">Merge into issue</button>` : ''}
    ${issue.is_duplicate ? `<button type="button" class="button compact" data-action="unlink-duplicate" data-id="${id}">${icon('close')}Remove duplicate link</button>` : ''}`;
}

function childIssues(parent) {
  return data.issues.filter(item => item.parent_id === parent.id && !item.archived_at)
    .sort((a, b) => (a.sub_issue_rank ?? 0) - (b.sub_issue_rank ?? 0));
}

function subIssueCollapseKey(issue) {
  return JSON.stringify(['sub-issues', issue.id]);
}

function subIssuesSection(issue, children) {
  if (issueReadOnly(issue) && !children.length) return '';
  const completed = countComplete(children);
  const collapsed = collapsedGroups.has(subIssueCollapseKey(issue));
  const movable = issueReadOnly(issue) ? [] : children.filter(child => !issueReadOnly(child));
  const count = children.length ? `<span class="lane-count" aria-label="${completed} of ${children.length} completed" title="${completed} of ${children.length} completed">${completed}/${children.length}</span>` : '';
  return `<section class="detail-section issue-sub-issues"><div class="detail-section-heading">
    <h3>${children.length ? `<button type="button" class="lane-toggle sub-issue-toggle" data-action="toggle-sub-issues" aria-expanded="${!collapsed}" aria-controls="issue-sub-issue-list"><span class="lane-chevron" aria-hidden="true"></span>Sub-issues ${count}</button>` : 'Sub-issues'}</h3>
    ${issueReadOnly(issue) ? '' : `<div class="sub-issue-actions">
      <button type="button" class="text-button" data-action="add-existing-child">Add existing</button>
      <button type="button" class="text-button" data-action="create-child">New sub-issue</button></div>`}
    </div><div id="issue-sub-issue-list" ${collapsed ? 'hidden' : ''}>${children.map(child => {
      const index = movable.indexOf(child);
      const order = index < 0 || movable.length < 2 ? '' : [['earlier', index === 0, '↑'], ['later', index === movable.length - 1, '↓']]
        .map(([direction, disabled, glyph]) => `<button type="button" class="icon-button" data-action="move-sub-issue" data-direction="${direction}" ${disabled ? 'disabled' : ''}
          aria-label="Move ${escape(child.identifier)} ${direction}" title="Move ${direction}">${glyph}</button>`).join('');
      return `<div class="sub-issue-line" data-child-issue="${escape(child.id)}">
      <a class="sub-issue" href="${issueLink(child)}">${issueStatusIcon(child)}<span class="issue-id">${escape(child.identifier)}</span><span class="relation-title">${escape(child.title)}</span></a>
      ${index < 0 ? '' : `${order}<button type="button" class="icon-button" data-action="unlink-parent" data-id="${escape(child.id)}" aria-label="Remove ${escape(child.identifier)} from sub-issues" title="Remove from sub-issues">${icon('close')}</button>`}
    </div>`;
    }).join('')}</div><p class="sub-issue-feedback muted" role="status"></p></section>`;
}

function focusSubIssue(childId, direction) {
  const row = issueDialog.querySelector(`[data-child-issue="${CSS.escape(childId)}"]`);
  (row?.querySelector(`[data-direction="${direction}"]:enabled`) || row?.querySelector('[data-action="move-sub-issue"]:enabled')
    || row?.querySelector('a') || issueDialog.querySelector('[data-action="toggle-sub-issues"]'))?.focus({ preventScroll: true });
}

async function moveSubIssue(parent, control) {
  const childId = control.closest('[data-child-issue]').dataset.childIssue;
  const direction = control.dataset.direction;
  const expected = childIssues(parent).filter(child => !issueReadOnly(child)).map(child => child.id);
  try {
    await api(`/api/issues/${parent.id}/sub-issues/order`, 'PATCH', { child_id: childId, direction, expected });
  } catch (error) {
    if (![404, 409].includes(error.status)) throw error;
    await refreshQueueState();
    if (openedIssue()?.id !== parent.id) return;
    focusSubIssue(childId, direction);
    const message = issueDialog.querySelector('.sub-issue-feedback');
    if (message) message.textContent = error.message;
    return;
  }
  await refreshQueueState();
  if (openedIssue()?.id === parent.id) {
    focusSubIssue(childId, direction);
    issueDialog.querySelector('.sub-issue-feedback').textContent = 'Sub-issue order saved';
  }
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
        ${children.length ? `<ol class="activity comment-replies">${children.map(child => activityItem(child, dateTime, issue, reactions.get(child.id), '', entry)).join('')}</ol>` : ''}
      </details>` : '';
    return activityItem(entry, dateTime, issue, reactions.get(entry.id), thread, null, children.find(child => child.id === entry.resolution_id));
  }).join('');
}

function activityItem(entry, dateTime, issue, reactions = [], thread = '', root = null, resolution = null) {
  const author = get('people', entry.actor_id);
  const isComment = entry.kind === 'comment';
  const writable = issue && !issueReadOnly(issue) && !entry.deleted_at;
  const content = entry.deleted_at ? '<span class="muted deleted-comment">Comment deleted</span>'
    : `<strong>${escape(author?.name || 'Workspace member')}</strong>
      ${isComment ? '' : `<span> ${escape(entry.body)}</span>`}<time datetime="${escape(entry.created_at)}">${escape(dateTime(entry.created_at))}</time>
      ${entry.edited_at ? `<time datetime="${escape(entry.edited_at)}" title="${escape(timestamp(entry.edited_at))}">Edited</time>` : ''}
      ${root?.resolution_id === entry.id ? '<span class="subtle-tag">Resolution</span>' : ''}${quoteBlock(entry)}
      ${isComment ? `<div class="activity-comment markdown-content">${renderMarkdown(entry.body)}</div>` : ''}`;
  const contents = `${content}${isComment && (writable || reactions.length) ? commentReactions(entry.id, reactions, writable) : ''}${thread}`;
  const key = issue && `${issue.id}/${entry.id}`;
  return `<li${isComment && issue ? ` id="comment-${entry.id}" tabindex="-1"` : ''}>${avatar(entry.deleted_at ? null : author)}
    <div class="activity-content">${issue && entry.resolved_at ? resolvedThread(entry, { contents, author: entry.deleted_at ? '' : author?.name,
    resolver: get('people', entry.resolved_by_id)?.name, time: dateTime(entry.resolved_at), open: openResolved.has(key), writable: !issueReadOnly(issue), key,
    resolution: resolution && { author: get('people', resolution.actor_id)?.name || 'Workspace member', body: resolution.body } }) : contents}</div>
    ${writable && isComment ? commentActions(entry, root) : ''}</li>`;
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
        <form class="reaction-form" data-id="${id}" data-resource="${action === 'react-page-comment' ? 'pages' : 'issues'}">
          <label><span class="visually-hidden">Custom emoji</span><input name="emoji" required maxlength="40" placeholder="Paste an emoji"></label>
          <button class="button compact" type="submit">Add</button>
          <p class="form-error" role="alert"></p>
        </form>
      </div>` : ''}</div>`;
}

function restoreCommentFocus(id) {
  const comment = id && document.activeElement === document.body && document.getElementById(id);
  if (comment) (comment.querySelector('.resolved-thread > summary') || comment).focus({ preventScroll: true });
}

function focusDiscussionTarget(target) {
  const resolved = target.closest('.resolved-thread') || target.querySelector('.resolved-thread');
  if (resolved) {
    openResolved.add(resolved.dataset.resolved);
    resolved.open = true;
  }
  const thread = target.closest('.comment-thread');
  if (thread) {
    openThreads.add(`${issueDialog.dataset.issue}/${thread.dataset.thread}`);
    thread.open = true;
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest' });
}

function rememberResolved(details) {
  const key = details.dataset.resolved;
  if (!details.open) openResolved.delete(key);
  else if (!openResolved.has(key)) {
    openResolved.add(key);
    const replies = details.querySelector('.comment-thread');
    if (replies?.querySelector('.comment-replies')) replies.open = true;
  }
}

async function setThreadResolved(id, resolved) {
  const issue = issueDialog.open && openedIssue();
  const discussed = !issue && discussedPage();
  if (!issue && !discussed) return;
  const comments = issue ? data.activity : discussed.comments;
  const comment = comments.find(entry => String(entry.id) === id);
  if (!comment) return;
  const root = comment.reply_to_id ?? comment.id;
  await api(`/api/${issue ? 'issues' : discussed.page}/${(issue || discussed.item).id}/comments/${id}/resolution`, 'PATCH', { resolved });
  openResolved.delete(issue ? `${issue.id}/${root}` : root);
  if (issue) await refreshQueueState();
  else {
    data = await api();
    await showDiscussionNow(discussed);
  }
  const target = issue ? issueDialog.querySelector(`#comment-${root}`) : main.querySelector(`#page-comment-${CSS.escape(root)}`);
  (target?.querySelector('.resolved-thread > summary') || target)?.focus({ preventScroll: true });
  toast(resolved ? 'Thread resolved' : 'Thread reopened');
}

function commentActions(entry, root) {
  const action = (name, label) => `<button type="button" class="button compact" data-action="${name}" data-id="${entry.id}">${label}</button>`;
  const actions = [!root && !entry.resolved_at && action('resolve-thread', 'Resolve thread'),
    root && root.resolution_id !== entry.id && action('resolve-thread', 'Resolve with this reply'),
    ...(entry.actor_id === data.viewer ? [action('edit-comment', 'Edit comment'), entry.revision > 1 && action('comment-history', 'View history'),
      action('delete-comment', 'Delete comment')] : [])].filter(Boolean);
  if (!actions.length) return '';
  return `<button type="button" class="icon-button comment-menu-button" popovertarget="comment-actions-${entry.id}" aria-label="Comment actions" title="Comment actions">${icon('overflow')}</button>
    <div class="issue-actions-menu comment-menu" id="comment-actions-${entry.id}" popover aria-label="Comment actions">${actions.join('')}</div>`;
}

function positionDiscussionMenu(event) {
  const menu = event.target;
  if (event.newState !== 'open' || !menu.matches('.comment-menu, .reaction-picker')) return;
  const anchor = event.currentTarget.querySelector(`[popovertarget="${menu.id}"]`).getBoundingClientRect();
  const size = menu.classList.contains('reaction-picker') ? { width: 260, height: 126 } : { width: 190, height: 12 + menu.childElementCount * 34 };
  const fitsBelow = innerHeight - anchor.bottom >= size.height || anchor.top < size.height;
  menu.style.right = `${Math.max(8, Math.min(innerWidth - anchor.right, innerWidth - size.width - 8))}px`;
  menu.style.top = fitsBelow ? `${anchor.bottom + 4}px` : 'auto';
  menu.style.bottom = fitsBelow ? 'auto' : `${innerHeight - anchor.top + 4}px`;
}
issueDialog.addEventListener('beforetoggle', positionDiscussionMenu, true);
main.addEventListener('beforetoggle', positionDiscussionMenu, true);
main.addEventListener('toggle', event => {
  if (event.target.matches('.resolved-thread')) rememberResolved(event.target);
  if (event.target.matches('.reaction-picker') && event.newState === 'closed') refreshLive();
}, true);

issueDialog.addEventListener('toggle', event => {
  const thread = event.target;
  if (thread.matches('.reaction-picker') && event.newState === 'closed') refreshLive();
  if (thread.matches('.resolved-thread')) rememberResolved(thread);
  if (!thread.matches('.comment-thread')) return;
  const id = Number(thread.dataset.thread);
  const key = `${issueDialog.dataset.issue}/${id}`;
  if (!thread.open) {
    openThreads.delete(key);
    return;
  }
  openThreads.add(key);
  const issue = openedIssue();
  if (!issue || issueReadOnly(issue) || thread.querySelector('.reply-form')) return;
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
      ${issueReadOnly(issue) ? '' : `<button type="button" class="icon-button" data-action="remove-relation" data-id="${relation.id}" aria-label="Remove relationship with ${escape(other.identifier)}" title="Remove relationship">×</button>`}</li>`);
  }
  const content = Object.entries(groups).filter(([, links]) => links.length).map(([kind, links]) => `<h4 class="relation-kind ${kind}">${relationNames[kind]}</h4><ul>${links.join('')}</ul>`).join('');
  if (!content && issueReadOnly(issue)) return '';
  return `<section class="detail-section issue-relations" aria-labelledby="issue-relations-title"><div class="detail-section-heading"><h3 id="issue-relations-title">Relationships</h3>
    ${issueReadOnly(issue) ? '' : '<button class="text-button" data-action="add-relation" aria-label="Add relationship">+ Add</button>'}</div>${content}</section>`;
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

const recentIssuesKey = () => `relay-recent-issues:${data.workspace.id}:${data.viewer}`;

function recentIssues() {
  try {
    const recent = JSON.parse(localStorage.getItem(recentIssuesKey()) || '[]');
    if (Array.isArray(recent)) return recent.filter(id => typeof id === 'string');
  } catch { /* A preference can be cleared without changing workspace data. */ }
  return [];
}

function rememberIssue(issue) {
  localStorage.setItem(recentIssuesKey(), JSON.stringify([issue.id, ...recentIssues().filter(id => id !== issue.id)].slice(0, 12)));
}

function detailProperty(issue, key, label, items, fallback, archived) {
  const selected = issue[key] ?? '';
  const keyShortcut = { status_id: 'S', assignee_id: 'A', priority: 'P', project_id: 'Shift+P', cycle_id: 'Shift+C' }[key];
  const choices = fallback === null ? options(items, selected) : placeholder(fallback, items, selected);
  const shortcut = key === 'status_id' ? `<span class="detail-status">${statusIcon(get('statuses', issue.status_id))}</span>` : '';
  return `<div><dt>${label}</dt><dd>${issueReadOnly(issue) || key === 'status_id' && (awaitingTriage(issue) || issue.is_duplicate) ? archived : `${shortcut}<select data-property="${key}" aria-label="${label}">${choices}</select><button type="button" class="icon-button" data-action="search-issue-property" data-field="${key}" ${keyShortcut ? `aria-keyshortcuts="${keyShortcut}"` : ''} aria-label="Search ${label.toLowerCase()}" title="Search ${label.toLowerCase()}${keyShortcut ? ` (${keyShortcut})` : ''}"><span class="search-icon" aria-hidden="true"></span></button>`}</dd></div>`;
}

function inlineIssueForm(issue, property) {
  if (!issue || issueReadOnly(issue) || document.querySelector('#inline-issue-form')) return;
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
  addComposerResources(values, body);
  addComposerRecurrence(form, body);
  return { ...body, label_ids: values.getAll('label_ids') };
}

function addComposerResources(values, body) {
  const names = values.getAll('resource_name');
  const resources = values.getAll('resource_url').map((url, index) => ({ url: url.trim(), name: names[index].trim() }))
    .filter(link => link.url || link.name);
  delete body.resource_url;
  delete body.resource_name;
  if (resources.length) body.resources = resources;
}

function composerResourceRow(link = {}) {
  return `<li class="composer-resource-row">${input('resource_url', 'URL', link.url, 'url', 'maxlength="2048" placeholder="https://"')}
    ${input('resource_name', 'Title (optional)', link.name, 'text', 'maxlength="100"')}
    <button type="button" class="icon-button" data-action="remove-composer-resource" aria-label="Remove link">${icon('close')}</button></li>`;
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

function guardedFormValues(form) {
  if (editing?.kind === 'issue-property-search') return JSON.stringify(editing.propertySelection);
  return JSON.stringify([...new FormData(form)].filter(([name]) => !name.endsWith('_query')));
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
  if (form && editing?.dismissBaseline !== undefined && guardedFormValues(form) !== editing.dismissBaseline) {
    let prompt = form.querySelector('.form-dismiss-confirmation');
    if (!prompt) {
      form.querySelector('.form-footer').insertAdjacentHTML('beforebegin', `<div class="form-dismiss-confirmation" role="group" aria-label="Unsaved changes"><p>Discard unsaved changes?</p><button type="button" class="button compact" data-action="keep-form-editing">Keep editing</button><button type="button" class="button compact" data-action="discard-form-changes">Discard changes</button></div>`);
      prompt = form.querySelector('.form-dismiss-confirmation');
    }
    editing.dismissFocus = document.activeElement;
    prompt.hidden = false;
    prompt.querySelector('button').focus();
    return;
  }
  formDialog.close();
  formDialog.replaceChildren();
}

function issueCreationContext(parent, groupStatus, preferredTeam) {
  const { page, item } = context();
  const milestoneLane = groupStatus && issueGrouping() === 'milestone';
  const projectTeams = page === 'projects' && item ? data.projectTeams.filter(link => link.project_id === item.id).map(link => link.team_id) : [];
  const projectTeam = projectIssueTeam();
  const suggestedTeam = parent?.team_id || (['team', 'triage'].includes(page) ? item?.id : page === 'cycles' ? item?.team_id
    : projectTeams.includes(projectTeam) ? projectTeam : null);
  const groupTeam = groupStatus && !milestoneLane && data.teams.find(team => (!projectTeams.length || projectTeams.includes(team.id))
    && statusesFor(team.id).some(status => statusLaneKey(status) === groupStatus))?.id;
  const team = [preferredTeam, suggestedTeam, groupTeam, ...projectTeams].find(id => activeTeams().some(item => item.id === id)) || activeTeams()[0]?.id;
  const candidate = parent?.project_id || (page === 'projects' ? item?.id : null);
  const project = projectsFor(team).find(item => item.id === candidate);
  return {
    team_id: team,
    status_id: groupStatus && !milestoneLane ? statusesFor(team).find(status => statusLaneKey(status) === groupStatus)?.id : undefined,
    project_id: project?.id || null,
    milestone_id: project ? parent?.milestone_id || (milestoneLane ? groupStatus === 'none' ? null : groupStatus : page === 'projects' ? filters.milestone : null) : null,
    cycle_id: page === 'cycles' && !item?.archived_at ? item?.id : null,
    parent_id: parent?.id,
    assignee_id: page === 'mine' && tab === 'assigned' ? data.viewer : null,
  };
}

const composerLinkFields = ['team_id', 'title', 'description', 'template_id', 'project_id', 'status_id',
  'priority', 'assignee_id', 'cycle_id', 'milestone_id', 'due_date', 'label_ids'];

function openIssueFromLink(params) {
  const requestedTeam = params.get('team_id');
  const team = requestedTeam ? activeTeams().find(item => item.id === requestedTeam || item.code === requestedTeam.toUpperCase()) : activeTeams()[0];
  if (!team) return toast(requestedTeam ? 'The team in this issue link is unavailable' : 'Join a team to create an issue');
  const issue = { team_id: team.id };
  let skipped = false;
  const read = (key, accept) => {
    if (!params.has(key)) return;
    const value = params.get(key);
    if (accept(value)) issue[key] = value;
    else skipped = true;
  };
  read('title', value => value.length <= 200);
  read('description', value => value.length <= 20_000);
  read('template_id', value => templatesFor(team.id).some(item => item.id === value));
  read('project_id', value => !value || projectsFor(team.id).some(item => item.id === value));
  read('status_id', value => (!team.triage_enabled || team.can_triage)
    && statusesFor(team.id).some(item => item.id === value && item.category !== 'triage'));
  read('priority', value => /^[0-4]$/.test(value));
  read('assignee_id', value => !value || assigneesFor(team.id).some(item => item.id === value));
  const template = get('issueTemplates', issue.template_id || defaultIssueTemplateId(team.id))?.config;
  const templateStatus = statusesFor(team.id).find(item => item.category !== 'triage' && item.id === template?.status_id)?.id;
  const targetStatus = issue.status_id || templateStatus || defaultStatusFor(team.id);
  read('cycle_id', value => !value || cyclesFor(team.id).some(item => item.id === value
    && cycleAssignmentAllowed({ team_id: team.id, status_id: targetStatus }, item)));
  const templateProject = projectsFor(team.id).find(item => item.id === template?.project_id)?.id;
  read('milestone_id', value => !value || milestonesFor(issue.project_id ?? templateProject).some(item => item.id === value));
  read('due_date', value => !value || /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(dayValue(value)) && isoDay(dayValue(value)) === value);
  if (params.has('label_ids')) {
    const requested = new Set(params.getAll('label_ids'));
    issue.label_ids = data.labels.filter(label => requested.has(label.id) && !label.archived_at
      && (!label.team_id || label.team_id === team.id)).map(label => label.id);
    skipped ||= issue.label_ids.length !== requested.size;
  }
  issueForm(null, null, null, false, null, issue, { fromLink: true });
  if (skipped) formDialog.querySelector('.form-error').textContent = 'Some fields in this link are unavailable. Review the issue before creating it.';
}

function composerLink(form) {
  const values = new FormData(form);
  const params = new URLSearchParams();
  for (const name of composerLinkFields) {
    for (const value of values.getAll(name)) if (value) params.append(name, value);
  }
  return new URL(`#compose?${params}`, location.href);
}

function issueForm(existing = null, parent = null, groupStatus = null, pickTemplate = false, saved = null, prefill = null, { fromLink = false } = {}) {
  if (!activeTeams().length || existing && issueReadOnly(existing) || parent && issueReadOnly(parent)) return;
  const { page, item } = context();
  const draft = existing || (saved && restoredDraft(saved)) || { ...issueCreationContext(parent, groupStatus, prefill?.team_id), title: prefill?.title };
  if (fromLink) Object.assign(draft, prefill);
  else if (!existing && prefill) for (const key of ['status_id', 'priority', 'assignee_id', 'milestone_id', 'project_id', 'cycle_id']) {
    if (Object.hasOwn(prefill, key)) draft[key] = prefill[key];
  }
  if (prefill?.milestone_id && milestonesFor(draft.project_id).some(milestone => milestone.id === prefill.milestone_id)) draft.milestone_id = prefill.milestone_id;
  const triageRequest = saved ? Boolean(draft.intake) : !existing && !parent && page === 'triage' && item?.can_triage;
  const title = existing ? 'Edit issue' : parent ? 'New sub-issue' : triageRequest ? 'Submit to triage' : 'New issue';
  const team = get('teams', draft.team_id);
  if (team?.retired_at) return toast('Restore the team before submitting this draft');
  const teamField = existing || parent || triageRequest
    ? `<div class="form-field"><span class="field-name">Team</span><span class="form-static">${escape(team.name)}</span><input type="hidden" name="team_id" value="${escape(team.id)}"></div>`
    : field('team_id', 'Team', activeTeams(), draft.team_id, null, true);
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
      <details class="composer-resources"><summary>Links</summary><ul>${(draft.resources || []).map(composerResourceRow).join('')}</ul>
      <button type="button" class="button compact" data-action="add-composer-resource">Add link</button></details>
      <details class="composer-more"><summary aria-label="More properties" title="More properties">⋯</summary><div class="composer-extra form-grid">${extraFields}</div>
      <button type="button" class="button compact" data-action="copy-composer-link" title="Copy a link with the title, description, and issue properties">Copy prefilled link</button>
      <span class="composer-link-status muted" role="status"></span></details></div>
      ${triageRequest ? '<input type="hidden" name="intake" value="true">' : ''}`, triageRequest ? 'Submit issue' : 'Create issue', saved, resume, !parent && !draft.parent_id);
    const form = document.querySelector('#editor-form');
    if (fromLink) editing.templateOverrides = new Set(Object.keys(prefill));
    if (fromLink && draft.template_id) applyIssueTemplate(form, draft.template_id, false, prefill);
    else if (!saved) applyDefaultIssueTemplate(form, draft.team_id, !fromLink && Boolean(groupStatus || parent || prefill?.milestone_id), fromLink ? prefill : null);
    if (fromLink && prefill.milestone_id && form.elements.milestone_id) form.elements.milestone_id.value = prefill.milestone_id;
    updateComposerProperties(form);
    editing.baseline = JSON.stringify(draftValues(form));
    updateDraftResume(form);
    if (pickTemplate) form.querySelector('[popovertarget="composer-template-picker"]')?.click();
    return;
  }
  openForm(title, 'issue', `
    <input type="hidden" name="if_updated_at" value="${escape(existing.updated_at)}">
    ${input('title', 'Title', draft.title, 'text', 'required maxlength="200" autofocus')}
    ${markdownEditor({ name: 'description', label: 'Description', value: draft.description, mentionTeam: draft.team_id, attachments: true })}
    <div class="form-grid">${teamField}${primaryFields}${extraFields}</div><div id="issue-label-field">${labels}</div>`, 'Save changes', existing.id);
}

function availableIssueTemplates(teamId) {
  return data.issueTemplates.filter(template => !template.archived_at && (!template.team_id || template.team_id === teamId));
}

function templatesFor(teamId) {
  return availableIssueTemplates(teamId)
    .map(template => ({ id: template.id, name: `${template.name} · ${template.team_id ? 'Team' : 'Workspace'}` }));
}

function issueTemplateField(teamId, selected = '') {
  if (!templatesFor(teamId).length) return '';
  return `<input type="hidden" name="template_id" value="${escape(selected)}">
    <button type="button" class="button compact composer-template-toggle" popovertarget="composer-template-picker" aria-haspopup="listbox">Template</button>
    <div id="composer-template-picker" popover>
      <input type="search" role="combobox" aria-label="Search templates" aria-controls="composer-template-results" aria-expanded="true" aria-autocomplete="list" placeholder="Search templates…" maxlength="160" autocomplete="off">
      <div id="composer-template-results" role="listbox" aria-label="Issue templates"></div>
      <p class="composer-template-empty muted" role="status" hidden>No templates match your search.</p>
    </div>`;
}

function renderComposerTemplates(panel) {
  const search = panel.querySelector('input');
  const form = search.form;
  const team = get('teams', form.elements.team_id.value);
  const selected = form.elements.template_id.value;
  const terms = searchTerms(search.value);
  const templates = availableIssueTemplates(team.id);
  const option = (id, name, isDefault = false) => `<button id="composer-template-option-${escape(id || 'none')}" type="button" role="option" tabindex="-1" aria-selected="${selected === id}" data-action="select-issue-template" data-id="${escape(id)}"><span>${escape(name)}</span>${isDefault ? '<small>Default</small>' : ''}</button>`;
  const defaultId = defaultIssueTemplateId(team.id, Boolean(form.elements.intake));
  const groups = [[team.name, true], ['Workspace', false]].map(([label, teamScope]) => {
    const matching = templates.filter(template => Boolean(template.team_id) === teamScope && matchesTerms(`${template.name} ${label} ${teamScope ? 'team' : ''}`, terms));
    return matching.length ? `<div role="group" aria-label="${escape(label)}"><div aria-hidden="true" class="template-picker-group">${escape(label)}</div>
      ${matching.map(template => option(template.id, template.name, template.id === defaultId)).join('')}</div>` : '';
  });
  const list = panel.querySelector('[role="listbox"]');
  list.innerHTML = (selected && !terms.length ? option('', 'No template') : '') + groups.join('');
  panel.querySelector('.composer-template-empty').hidden = list.childElementCount > 0;
  search.removeAttribute('aria-activedescendant');
  list.scrollTop = 0;
}

function handleComposerTemplateKey(event, panel) {
  if (event.isComposing || !['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'].includes(event.key)) return;
  const search = panel.querySelector('input');
  const toggle = search.form.querySelector('[popovertarget="composer-template-picker"]');
  if (event.key !== 'Tab') event.preventDefault();
  if (['Escape', 'Tab'].includes(event.key)) {
    panel.hidePopover();
    toggle.focus();
    return;
  }
  const options = [...panel.querySelectorAll('[role="option"]')];
  const active = options.findIndex(item => item.id === search.getAttribute('aria-activedescendant'));
  if (event.key === 'Enter') {
    if (!event.altKey && !event.ctrlKey && !event.metaKey) (options[active] || options[0])?.click();
    return;
  }
  const direction = event.key === 'ArrowDown' ? 1 : -1;
  const next = options[active < 0 && direction < 0 ? options.length - 1 : Math.max(0, Math.min(active + direction, options.length - 1))];
  if (!next) return;
  options[active]?.classList.remove('active');
  next.classList.add('active');
  search.setAttribute('aria-activedescendant', next.id);
  next.scrollIntoView({ block: 'nearest' });
}

function syncComposerTemplates(updated) {
  const field = formDialog.open && formDialog.querySelector('#issue-template-field');
  if (!field || JSON.stringify(data.issueTemplates) === JSON.stringify(updated.issueTemplates)
    && JSON.stringify(data.issueTemplateDefaults) === JSON.stringify(updated.issueTemplateDefaults)) return;
  data.issueTemplates = updated.issueTemplates;
  data.issueTemplateDefaults = updated.issueTemplateDefaults;
  const form = field.closest('form');
  const available = availableIssueTemplates(form.elements.team_id.value);
  const selected = form.elements.template_id;
  if (selected?.value && !available.some(item => item.id === selected.value)) {
    selected.value = '';
    editing.template = undefined;
    form.querySelector('.form-error').textContent = 'The selected template is unavailable. Your issue fields are still here.';
  }
  if (Boolean(selected) !== Boolean(available.length)) {
    const focused = field.contains(document.activeElement);
    field.innerHTML = issueTemplateField(form.elements.team_id.value);
    if (focused) form.elements.title.focus();
  } else {
    const panel = field.querySelector(':popover-open');
    if (panel) renderComposerTemplates(panel);
  }
  updateComposerProperties(form);
  updateDraftResume(form);
}

function restoreTemplateFields(form) {
  const previous = editing.template;
  const changed = editing.templateOverrides ??= new Set();
  if (!previous) return changed;
  for (const [name, { before, value }] of Object.entries(previous.fields)) {
    const control = form.elements[name];
    if (control?.value === value) {
      if (name === 'description') resetEditorSource(control, before);
      else control.value = before;
    }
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

function applyIssueTemplate(form, templateId, keepContext = false, explicit = null) {
  const changed = restoreTemplateFields(form);
  const template = get('issueTemplates', templateId);
  if (!template) return;
  const fields = {};
  const milestone = form.elements.milestone_id?.value;
  const currentLabels = new FormData(form).getAll('label_ids');
  const teamId = form.elements.team_id.value;
  for (const [name, value] of Object.entries(template.config)) {
    if (name === 'label_ids' || value === null || value === '' || changed.has(name) || explicit && Object.hasOwn(explicit, name)) continue;
    const control = form.elements[name];
    if (!control || ['title', 'description'].includes(name) && control.value) continue;
    if (keepContext && ['status_id', 'project_id'].includes(name) && control.value) continue;
    if (control instanceof HTMLSelectElement && ![...control.options].some(option => option.value === String(value))) continue;
    fields[name] = { before: control.value, value: String(value) };
    if (name === 'description') resetEditorSource(control, String(value));
    else control.value = String(value);
  }
  if (fields.project_id) document.querySelector('#milestone-field').innerHTML = milestoneField(form.elements.project_id.value, milestone);
  const addedLabels = changed.has('label_ids') ? [] : template.config.label_ids.filter(id => !currentLabels.includes(id));
  const activeLabels = data.labels.filter(label => !label.archived_at && (!label.team_id || label.team_id === teamId)).map(label => label.id);
  const availableLabels = addedLabels.filter(id => activeLabels.includes(id));
  document.querySelector('#issue-label-field').innerHTML = issueLabelField(teamId, [...currentLabels, ...availableLabels]);
  editing.template = { fields, addedLabels: availableLabels, milestone };
}

function applyDefaultIssueTemplate(form, teamId, keepContext = false, explicit = null) {
  const selector = form.elements.template_id;
  if (!selector) return;
  const templateId = defaultIssueTemplateId(teamId, Boolean(form.elements.intake));
  if (templateId && templatesFor(teamId).some(template => template.id === templateId)) {
    selector.value = templateId;
    applyIssueTemplate(form, templateId, keepContext, explicit);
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

function cycleAssignmentAllowed(issue, cycle) {
  return issue.team_id === cycle.team_id && !issue.archived_at && !cycle.archived_at
    && (!rolloverFor(cycle.id) || !['unstarted', 'started'].includes(get('statuses', issue.status_id)?.category));
}

function issueCycleChoices(issue) {
  return cyclesFor(issue.team_id, issue.cycle_id).filter(cycle => cycle.id === issue.cycle_id || cycleAssignmentAllowed(issue, cycle));
}

function cycleField(team, selected, issue) {
  return field('cycle_id', 'Cycle', issue ? issueCycleChoices(issue) : cyclesFor(team, selected), selected, 'No cycle');
}

function parentField(team, selected, self) {
  const parents = data.issues.filter(candidate => candidate.id === selected || candidate.team_id === team && candidate.id !== self && !candidate.archived_at);
  return field('parent_id', 'Parent issue', parents.map(parent => ({ id: parent.id, name: `${parent.identifier} · ${parent.title}` })), selected, 'No parent');
}

function openForm(title, kind, body, submit, id) {
  editing = { kind, id };
  formDialog.classList.remove('issue-composer', 'composer-expanded', 'filter-dialog');
  formDialog.innerHTML = `<form id="editor-form"><header class="form-header"><h2 id="form-title">${title}</h2><button type="button" class="icon-button" data-action="close-form" aria-label="Close dialog">×</button></header>
    <div class="form-body">${body}</div><footer class="form-footer"><p class="form-error" role="alert"></p><button type="button" class="button" data-action="close-form">Cancel</button><button class="button primary" type="submit">${submit}</button></footer></form>`;
  if (!formDialog.open) formDialog.showModal();
  formDialog.querySelector('[autofocus], input:not([type=hidden])')?.focus();
  if (['issue-property-search', 'issue-labels', 'issue-due-date', 'issue-template',
    'project', 'initiative', 'project-update', 'initiative-update', 'profile', 'appearance', 'change-password'].includes(kind)) {
    const state = editing;
    queueMicrotask(() => {
      if (editing === state && state.dismissBaseline === undefined) state.dismissBaseline = guardedFormValues(formDialog.querySelector('#editor-form'));
    });
  }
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

function commentableText() {
  if (!data || formDialog.open || searchDialog.open) return null;
  if (issueDialog.open) {
    const issue = openedIssue();
    const container = issue?.description && !issueReadOnly(issue) && issueDialog.querySelector('#description-content .markdown-content');
    return container ? { container, issue } : null;
  }
  const discussed = discussedPage();
  const container = discussed?.can_comment && (discussed.page === 'documents' ? discussed.body && main.querySelector('#document-content')
    : discussed.item.description && main.querySelector('#project-description-content:not(:has(form))'));
  return container ? { container, item: discussed.item } : null;
}

function commentableSelection() {
  const target = commentableText();
  const selected = target && selectedQuote(target.container);
  return selected ? { ...target, ...selected } : null;
}

function showSelectionComment() {
  const selected = commentableSelection();
  let control = document.querySelector('#selection-comment');
  if (!selected) {
    if (!control) return;
    control.remove();
    refreshLive();
    return;
  }
  const host = issueDialog.open ? issueDialog : main;
  if (!control || !host.contains(control)) {
    control?.remove();
    host.insertAdjacentHTML('beforeend', `<button type="button" id="selection-comment" class="button compact" popover="manual" data-action="comment-on-selection"
      aria-keyshortcuts="Meta+Alt+M Control+Alt+M" title="Comment on selected text (${platformShortcut('Alt M')})">${icon('comment')}Comment</button>`);
    control = host.querySelector('#selection-comment');
    control.showPopover();
  }
  const { rect } = selected;
  const bounds = control.getBoundingClientRect();
  const above = rect.top - bounds.height - 6;
  control.style.left = `${Math.max(8, Math.min(innerWidth - bounds.width - 8, rect.left + rect.width / 2 - bounds.width / 2))}px`;
  control.style.top = `${above > 52 ? above : Math.min(innerHeight - bounds.height - 8, rect.bottom + 6)}px`;
}

function commentOnSelection() {
  const selected = commentableSelection();
  if (!selected) return false;
  const { issue, item, quote, quote_before } = selected;
  document.querySelector('#selection-comment')?.remove();
  getSelection().removeAllRanges();
  if (item) pageCommentForm(null, false, { quote, quote_before });
  else {
    openForm('Comment on selected text', 'text-comment', `<blockquote class="comment-quote">${escape(quote)}</blockquote>
      ${markdownEditor({ name: 'body', label: 'Comment', max: 5000, required: true, mentionTeam: issue.team_id, attachments: true })}`, 'Post comment', issue.id);
    editing.target = { quote, quote_before };
  }
  editing.dismissBaseline = guardedFormValues(formDialog.querySelector('#editor-form'));
  formDialog.querySelector('textarea')?.focus();
  return true;
}

let selectionTimer;
document.addEventListener('selectionchange', () => {
  clearTimeout(selectionTimer);
  selectionTimer = setTimeout(showSelectionComment, 180);
});
document.addEventListener('scroll', () => { if (document.querySelector('#selection-comment')) showSelectionComment(); }, { capture: true, passive: true });
// Pressing the button must not clear the selection it applies to.
document.addEventListener('pointerdown', event => { if (event.target.closest?.('#selection-comment')) event.preventDefault(); });
document.addEventListener('mousedown', event => { if (event.target.closest?.('#selection-comment')) event.preventDefault(); });

function pageCommentForm(comment, remove = false, target = {}) {
  const discussed = discussedPage();
  if (!discussed?.can_comment) return;
  openForm(remove ? 'Delete comment' : comment ? 'Edit comment' : target.reply_to_id ? 'Reply' : target.quote ? 'Comment on selected text' : 'Add comment', 'page-comment',
    remove ? '<p>Delete this comment?</p>' : (target.quote ? `<blockquote class="comment-quote">${escape(target.quote)}</blockquote>` : '') + markdownEditor({ name: 'body', label: 'Comment', value: comment?.body, required: true, max: 5000, mentionDocument: true }),
    remove ? 'Delete comment' : comment ? 'Save comment' : target.reply_to_id ? 'Post reply' : 'Post comment', discussed.item.id);
  editing.page = discussed.page;
  editing.target = target;
  editing.comment = comment;
  editing.remove = remove;
  editing.mentionable = discussed.mentionable;
  formDialog.querySelector(remove ? '[data-action="close-form"]' : 'textarea')?.focus();
}

async function submitPageComment(form) {
  const { page, id, comment, remove, target } = editing;
  await api(`/api/${page}/${id}/comments${comment ? `/${comment.id}` : ''}`, remove ? 'DELETE' : comment ? 'PATCH' : 'POST',
    { ...target, body: new FormData(form).get('body'), version: comment?.version });
  formDialog.close();
  await refreshQueueState();
}

async function submitDocumentForm(form) {
  const { kind, id, version, parentId } = editing;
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

function openIssueComposer(title, contextFields, body, submit, saved, resume, allowIntake) {
  editing = { kind: 'issue', draftId: saved?.id, draftVersion: saved?.version };
  formDialog.classList.add('issue-composer');
  formDialog.classList.remove('composer-expanded');
  formDialog.innerHTML = `<form id="editor-form">
    <header class="form-header composer-header"><h2 id="form-title" class="visually-hidden">${title}</h2>${contextFields}
      <div class="composer-actions">${resume ? `<button type="button" class="button compact composer-resume" data-action="open-draft" data-id="${escape(resume.id)}" title="${escape(resume.title || 'Untitled issue')}">Resume draft</button>` : ''}
      <button type="button" class="button compact" data-action="save-issue-draft">Save as draft</button><button type="button" class="icon-button composer-expand" data-action="expand-composer" aria-label="Expand composer" aria-pressed="false" title="Expand composer">⤢</button><button type="button" class="icon-button" data-action="close-form" aria-label="Close dialog">×</button></div></header>
    <div class="form-body composer-body">${body}</div>
    <footer class="form-footer composer-footer"><p class="form-error" role="alert"></p><button type="button" class="button compact" data-action="save-draft-copy" hidden>Save a copy</button>
      ${allowIntake ? '<button type="button" class="button compact composer-intake-entry" data-action="choose-composer-intake" hidden>Request forms</button>' : ''}
      <label class="composer-repeat"><input type="checkbox" name="create_more"> Create more</label><button type="submit" class="button primary">${submit}</button></footer>
    <div class="composer-dismiss" hidden><p>Save this issue as a draft?</p><button type="button" class="button compact" data-action="keep-composing">Keep editing</button><button type="button" class="button compact" data-action="discard-composer">Discard changes</button><button type="button" class="button compact primary" data-action="save-issue-draft">Save draft</button></div>
    </form>${allowIntake ? `<section class="composer-intake" hidden><header class="form-header">
      <button type="button" class="button compact" data-action="back-to-issue-composer">Back to issue</button><h2 id="composer-intake-title" tabindex="-1">Request forms</h2>
      <button type="button" class="button compact" data-action="choose-composer-intake" hidden>Choose form</button></header>
      <div data-composer-intake-content class="form-body"></div></section>` : ''}`;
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
  const reactions = issueDialog.querySelector(`#${CSS.escape(id)} .comment-reactions`);
  const chip = emoji && reactions?.querySelector(`.reaction-chip[data-emoji="${CSS.escape(emoji)}"]`);
  (chip || reactions?.querySelector('.add-reaction'))?.focus({ preventScroll: true });
}

async function changePageCommentReaction(commentId, emoji, active) {
  const discussed = discussedPage();
  if (!discussed) return;
  await api(`/api/${discussed.page}/${discussed.item.id}/comments/${commentId}/reaction`, 'PATCH', { emoji, active });
  data = await api();
  if (!await showDiscussionNow(discussed)) return;
  const comment = document.getElementById(`page-comment-${commentId}`);
  const chip = comment?.querySelector(`.reaction-chip[data-emoji="${CSS.escape(emoji.trim())}"]`);
  (chip || comment?.querySelector('.add-reaction'))?.focus({ preventScroll: true });
}

// Loads an open document before drawing, so focus can return to the comment that changed.
async function showDiscussionNow({ page, item: { id } }) {
  const item = get(page, id);
  if (page === 'documents' && item && scope === `documents/${id}`) {
    const detail = await api(`/api/documents/${id}`);
    if (scope === `documents/${id}`) documentLoad = { id, detail, version: item.version, updated: item.updated_at };
  }
  render();
  return Boolean(item) && scope === `${page}/${id}`;
}

function updateComposerProperties(form) {
  if (!formDialog.classList.contains('issue-composer')) return;
  const intake = form.querySelector('.composer-intake-entry');
  if (intake) intake.hidden = !composerIntakeForms(form).length;
  const templateToggle = form.querySelector('[popovertarget="composer-template-picker"]');
  if (templateToggle) {
    const template = get('issueTemplates', form.elements.template_id.value);
    templateToggle.textContent = template?.name || 'Template';
    templateToggle.title = template?.name || '';
    templateToggle.setAttribute('aria-label', template ? `Template: ${template.name}` : 'Template');
  }
  const count = new FormData(form).getAll('label_ids').length;
  form.querySelector('.composer-labels summary').textContent = count ? `Labels · ${count}` : 'Labels';
  const linkCount = Array.from(form.querySelectorAll('.composer-resource-row input[type="url"]')).filter(input => input.value.trim()).length;
  form.querySelector('.composer-resources summary').textContent = linkCount ? `Links · ${linkCount}` : 'Links';
  for (const select of form.querySelectorAll('.composer-properties select, .issue-composer-context select')) {
    select.title = select.selectedOptions[0]?.textContent || '';
  }
  const status = get('statuses', form.elements.status_id?.value);
  form.querySelector('#status-field').dataset.category = status?.category || 'triage';
}

function projectForm(project = null, focusField, initiative = null) {
  const currentTeam = projectCollection()?.team;
  const defaultTeam = activeTeams().find(team => team.id === (initiative?.team_id || currentTeam?.id))?.id;
  const teams = project ? data.projectTeams.filter(link => link.project_id === project.id).map(link => link.team_id)
    : defaultTeam ? [defaultTeam] : [];
  openForm(project ? 'Edit project' : 'New project', 'project', `<div id="project-edit-fields">${project ? `<input type="hidden" name="version" value="${project.version}">` : ''}
    ${initiative ? `<p class="form-context">Initiative · ${escape(initiative.name)}</p>` : ''}
    ${input('name', 'Name', project?.name, 'text', 'required maxlength="100" autofocus')}
    ${project ? '' : `<div id="project-template-field">${projectTemplateField(teams)}</div>`}
    ${input('summary', 'Summary', project?.summary, 'text', 'maxlength="240"')}
    ${markdownEditor({ name: 'description', label: 'Description', value: project?.description, max: 5000 })}
    <div class="form-grid project-form-properties">${field('status', 'Status', projectStatusOptions(project?.status), project?.status ?? defaultProjectStatus, null)}
      ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), project?.priority ?? 0, null)}
      ${field('lead_id', 'Lead', data.people, project ? project.lead_id ?? '' : data.viewer, 'No lead')}
      ${input('start_date', 'Start date', project?.start_date ?? '', 'date')}
      ${input('target_date', 'Target date', project?.target_date ?? '', 'date')}</div>
    ${checklist('team_ids', 'Teams', data.teams.filter(team => !team.retired_at || teams.includes(team.id)), teams)}
    <div id="project-label-fields">${projectLabelFields(teams, project?.label_ids || [], project?.label_ids)}</div>
    ${project ? '' : textArea('milestones', 'Milestones (one per line)', '', 2020)}</div>
    ${project ? '<section id="project-team-review" hidden aria-labelledby="project-team-review-title"></section>' : ''}`, project ? 'Save changes' : 'Create project', project?.id);
  editing.initiative = initiative;
  editing.projectTeams = teams;
  editing.manageTeams = focusField === 'team_ids';
  if (focusField) formDialog.querySelector(`[name="${CSS.escape(focusField)}"]`)?.focus();
}

async function reviewProjectTeams(form, fields) {
  const impact = await api(`/api/projects/${editing.id}/teams/preview`, 'POST', fields);
  if (!form.isConnected || !formDialog.open) return;
  const panel = form.querySelector('#project-team-review');
  const summarize = (label, entries) => entries.length ? `<p><strong>${label}</strong> ${entries.map(value => escape(value)).join(', ')}</p>` : '';
  const teamNames = ids => ids.map(id => get('teams', id)?.name || 'Unavailable team');
  const blockers = [];
  if (!impact.leadEligible) blockers.push('Choose a lead with access to at least one selected team, or clear the lead.');
  if (impact.issueCount) blockers.push(`Move or unlink ${impact.issueCount} ${impact.issueCount === 1 ? 'issue' : 'issues'} before removing the ${impact.remove.length === 1 ? 'team' : 'teams'}.`);
  panel.innerHTML = `<h3 id="project-team-review-title" tabindex="-1">Review team changes</h3>
    ${summarize('Teams gaining project access', teamNames(impact.add))}${summarize('Teams leaving the project', teamNames(impact.remove))}
    ${summarize('Labels added', impact.labelsAdded)}${summarize('Labels removed', impact.labelsRemoved)}
    ${impact.membersLosingAccess ? `<p>${impact.membersLosingAccess} ${impact.membersLosingAccess === 1 ? 'project member will' : 'project members will'} lose access through their teams.</p>` : ''}
    ${impact.ownerNeedsReassignment ? '<p>The project owner will need reassignment because they lack access to at least one selected team.</p>' : ''}
    ${blockers.map(message => `<p class="form-error">${escape(message)}</p>`).join('')}
    ${impact.examples.length ? `<ul>${impact.examples.map(issue => `<li>${escape(issue.identifier)}${issue.archived ? ' · Archived' : ''}</li>`).join('')}</ul>` : ''}
    <button class="button compact" type="button" data-action="back-project-team-review">Back to project fields</button>`;
  editing.teamReview = impact;
  form.querySelector('#project-edit-fields').hidden = true;
  panel.hidden = false;
  const submit = form.querySelector('[type="submit"]');
  submit.hidden = Boolean(blockers.length);
  submit.textContent = 'Apply team changes';
  panel.querySelector('h3').focus();
}

function resetProjectTeamReview(form) {
  editing.teamReview = undefined;
  form.querySelector('#project-team-review').hidden = true;
  form.querySelector('#project-edit-fields').hidden = false;
  const submit = form.querySelector('[type="submit"]');
  submit.textContent = 'Save changes';
  submit.hidden = false;
  form.querySelector('[name="team_ids"]')?.focus();
}

async function openProjectOwnership(project) {
  if (!project?.can_transfer_ownership) return;
  const ownership = await api(`/api/projects/${project.id}/ownership`);
  if (context().id !== project.id || formDialog.open) return;
  const choices = ownership.candidates.filter(person => person.id !== ownership.owner_id);
  openForm('Transfer project ownership', 'transfer-project-ownership', `<p class="form-context">${escape(project.name)}</p>
    ${choices.length ? `<div id="project-owner-picker">${input('project_owner_query', 'Search eligible members', '', 'search', 'maxlength="120" autofocus')}
      <fieldset class="checklist project-document-picker"><legend>New owner</legend><div>${choices.map(person =>
        `<label><input type="radio" name="owner_id" value="${escape(person.id)}" required><span>${escape(person.name)}</span></label>`).join('')}</div></fieldset>
      <p id="project-owner-empty" class="muted" hidden>No matching members.</p></div>` : '<p>No eligible replacement owners have access to every project team.</p>'}
    <section id="project-owner-review" hidden></section>`, 'Review transfer', project.id);
  editing.ownership = ownership;
  formDialog.querySelector('[type="submit"]').hidden = !choices.length;
}

async function submitProjectOwnership(form) {
  const { id, ownership } = editing;
  const person = ownership.candidates.find(candidate => candidate.id === form.elements.owner_id?.value);
  if (!person) return;
  if (!editing.confirmOwner) {
    form.querySelector('#project-owner-picker').hidden = true;
    const review = form.querySelector('#project-owner-review');
    review.hidden = false;
    review.innerHTML = `<h3 tabindex="-1">Transfer ownership to ${escape(person.name)}?</h3>
      <p>The new owner can transfer ownership. Team permissions govern project access.</p>
      <button type="button" class="button compact" data-action="back-project-ownership">Choose another owner</button>`;
    editing.confirmOwner = person.id;
    form.querySelector('[type="submit"]').textContent = 'Transfer ownership';
    review.querySelector('h3').focus();
    return;
  }
  await api(`/api/projects/${id}/ownership`, 'PATCH', { owner_id: editing.confirmOwner, version: ownership.version });
  formDialog.close();
  await refreshQueueState();
  if (context().id === id) (main.querySelector('[data-action="transfer-project-ownership"]')
    || main.querySelector('[data-project-owner]'))?.focus({ preventScroll: true });
  toast('Project ownership transferred');
}

function projectTemplateField(teams, selected) {
  const templates = data.projectTemplates.filter(item => !item.archived_at && (!item.team_id || teams.includes(item.team_id)))
    .map(item => ({ id: item.id, name: item.team_id ? `${item.name} · ${get('teams', item.team_id).name}` : item.name }));
  return templates.length ? field('template_id', 'Template', templates, selected, 'No template') : '';
}

function applyProjectTemplate(form, id) {
  const previous = editing.projectTemplate;
  if (id === previous?.id) return;
  const template = get('projectTemplates', id);
  const defaults = { name: '', summary: '', description: '', status: 'Planned', priority: 0, milestones: '' };
  const initial = previous?.values || defaults;
  const values = template ? { ...template.config, milestones: template.config.milestones.join('\n') } : defaults;
  if (get('projectStatuses', values.status)?.archived_at) values.status = defaultProjectStatus;
  for (const [key, value] of Object.entries(values)) {
    const control = form.elements[key];
    if (control.value !== String(initial[key])) continue;
    if (key === 'description') resetEditorSource(control, value);
    else control.value = String(value);
  }
  editing.projectTemplate = template && { id: template.id, version: template.version, values };
}

function projectLabelOption(label) {
  const scope = get('teams', label.team_id)?.name;
  const group = label.group_id && get('projectLabelGroups', label.group_id);
  return { id: label.id, name: [label.name, group?.name, scope, label.archived_at || group?.archived_at ? 'Archived' : null].filter(Boolean).join(' · ') };
}

function projectLabelGroupOption(group) {
  const { name } = projectLabelOption(group);
  return { id: projectLabelGroupKey(group.id), name };
}

function projectLabelTags(labels) {
  if (!labels.length) return '';
  const choices = [...Map.groupBy(labels, projectLabelChoiceKey).values()];
  return `<span class="project-label-tags">${choices.map(matches => {
    const label = matches[0];
    const title = matches.map(item => projectLabelOption(item).name).join(', ');
    return `<span class="tag ${label.color}" title="${escape(title)}">${escape(label.name)}</span>`;
  }).join('')}</span>`;
}

function projectLabelFilterOptions() {
  return [...data.projectLabelGroups.map(group => {
    const { id, name } = projectLabelGroupOption(group);
    return { id, name: `${name} · Any label` };
  }), ...data.projectLabels.map(projectLabelOption)];
}

function projectLabelsInGroup(project, groupId) {
  return project.label_ids.map(id => get('projectLabels', id)).filter(label => label?.group_id === groupId);
}

function matchesProjectLabel(project, value) {
  const groupId = projectLabelGroupId(value);
  return groupId ? projectLabelsInGroup(project, groupId).length > 0 : project.label_ids.includes(value);
}

function projectLabelTeams(teamIds) {
  return new Set(teamIds.flatMap(id => get('teams', id)?.project_label_team_ids || [id]));
}

function projectLabelFields(teams, selected, existing = []) {
  const scope = projectLabelTeams(teams);
  const labels = data.projectLabels.filter(label => (!label.team_id || scope.has(label.team_id))
    && (!(label.archived_at || get('projectLabelGroups', label.group_id)?.archived_at) || existing.includes(label.id)));
  const groups = Map.groupBy(labels, label => label.group_id);
  const ungrouped = groups.get(null);
  const selectedKeys = new Set(selected.map(id => get('projectLabels', id)).filter(Boolean).map(projectLabelChoiceKey));
  const ungroupedChoices = [...Map.groupBy(ungrouped || [], projectLabelChoiceKey)].map(([key, matches]) => {
    const label = matches[0];
    const name = matches.length === 1 ? projectLabelOption(label).name
      : `${label.name} · ${matches.map(item => get('teams', item.team_id)?.name).filter(Boolean).join(', ')}`;
    return { id: label.id, name, selected: selectedKeys.has(key) };
  });
  const grouped = data.projectLabelGroups.filter(group => groups.has(group.id)).map(group => {
    const hint = group.selection_mode === 'single' ? 'Choose one' : 'Choose any';
    return `<div data-project-label-mode="${group.selection_mode}">${checklist('label_ids',
      `${escape(projectLabelGroupOption(group).name)} · ${hint}`, groups.get(group.id).map(label => ({
        id: label.id, name: label.name + (label.archived_at ? ' · Archived' : ''),
      })), selected)}</div>`;
  }).join('');
  return (ungroupedChoices.length ? checklist('label_ids', 'Project labels', ungroupedChoices,
    ungroupedChoices.filter(label => label.selected).map(label => label.id)) : '') + grouped;
}

function projectLabelsForm(project) {
  if (!project?.can_edit) return;
  const teams = data.projectTeams.filter(link => link.project_id === project.id).map(link => link.team_id);
  const scope = projectLabelTeams(teams);
  const choices = projectLabelFields(teams, project.label_ids, project.label_ids);
  openForm('Manage project labels', 'project-labels', `<p class="form-context">${escape(project.name)}</p>
    ${choices ? `${input('project_label_query', 'Find project labels', '', 'search', 'autofocus')}
      <div id="project-label-fields">${choices}</div><p id="project-label-empty" role="status" hidden>No matching project labels.</p>`
    : '<p>No labels are available for this project.</p>'}
    ${data.role === 'owner' ? `<div class="settings-actions">
      <button type="button" class="text-button" data-action="toggle-project-label-create" aria-expanded="false" aria-controls="new-project-label">New label</button>
      <button type="button" class="text-button" data-action="project-label-settings">Project label settings</button></div>
      <fieldset id="new-project-label" class="new-project-label" hidden disabled><legend>New project label</legend>
        ${input('new_label_name', 'Name', '', 'text', 'required maxlength="60"')}
        ${field('new_label_team', 'Scope', data.teams.filter(team => scope.has(team.id)), '', 'Workspace')}
        <div id="new-project-label-group">${newProjectLabelGroupField(null)}</div>
        ${field('new_label_color', 'Color', workflowColors.filter(color => !['default', 'gray'].includes(color.id)), 'blue', null)}
        <p class="field-hint" id="new-project-label-hint" hidden>Saving replaces the current label from this single-select group.</p>
      </fieldset>` : ''}`, 'Save labels', project.id);
  editing.version = project.version;
  formDialog.querySelector('button[type="submit"]').disabled = !choices;
}

function newProjectLabelGroupField(teamId) {
  const groups = data.projectLabelGroups.filter(group => !group.archived_at && group.team_id === teamId);
  return field('new_label_group', 'Group', groups, '', 'No group');
}

async function submitProjectLabels(form) {
  const { id, version } = editing;
  const fields = new FormData(form);
  const value = fields.getAll('label_ids');
  const request = { property: 'labels', value, version };
  if (fields.has('new_label_name')) {
    const group = get('projectLabelGroups', fields.get('new_label_group'));
    if (group?.selection_mode === 'single') request.value = value.filter(label => get('projectLabels', label)?.group_id !== group.id);
    request.new_label = { name: fields.get('new_label_name'), color: fields.get('new_label_color'),
      team_id: fields.get('new_label_team') || null, group_id: group?.id ?? null };
  }
  const { updated, label_id: labelId } = await api(`/api/projects/${id}/property`, 'PATCH', request);
  formDialog.close();
  await refreshQueueState();
  main.querySelector('[data-action="manage-project-labels"]')?.focus({ preventScroll: true });
  if (updated) toast(labelId ? 'Project label created and applied' : 'Project labels saved');
}

function editProjectProperty(project, property, control) {
  if (!project?.can_edit) return;
  const existing = main.querySelector('#project-inline-editor');
  if (existing) { (existing.elements.value || existing.querySelector('input:checked'))?.focus(); return; }
  const value = project[property] ?? '';
  const teamIds = data.projectTeams.filter(link => link.project_id === project.id).map(link => link.team_id);
  const leads = data.people.filter(person => teamIds.some(id => data.assignable[id]?.includes(person.id)) || person.id === value);
  const editors = {
    status: () => field('value', 'Status', projectStatusOptions(value), value, null),
    priority: () => field('value', 'Priority', priorityNames.map((name, id) => ({ id, name })), value, null),
    lead_id: () => field('value', 'Lead', leads, value, 'No lead'),
    start_date: () => input('value', 'Start date', value, 'date'),
    target_date: () => input('value', 'Target date', value, 'date'),
    summary: () => input('value', 'Summary', value, 'text', 'maxlength="240"'),
    description: () => markdownEditor({ name: 'value', label: 'Description', value, max: 5000, rows: 6, hiddenLabel: true }),
    appearance: () => projectAppearancePicker(project),
  };
  if (!Object.hasOwn(editors, property)) return;
  const host = ['appearance', 'summary', 'description'].includes(property) ? main.querySelector(`#project-${property}-content`) : control.closest('dd');
  if (!host) return;
  if (property === 'summary') control.hidden = true;
  if (property === 'description') {
    control.hidden = true;
    host.classList.remove('markdown-content', 'muted');
  }
  host.innerHTML = `<form id="project-inline-editor" data-id="${escape(project.id)}" data-property="${property}" data-version="${project.version}">
    ${editors[property]()}<p class="form-error" role="alert"></p>
    <div class="settings-actions"><button type="submit" class="button primary compact">Save</button>
      <button type="button" class="button compact" data-action="cancel-project-property">Cancel</button></div>
  </form>`;
  const form = host.querySelector('form');
  (form.elements.value || form.querySelector('input:checked'))?.focus();
  form.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || form.querySelector(':popover-open') || writePending) return;
    event.preventDefault();
    event.stopPropagation();
    cancelProjectProperty();
  });
}

function projectAppearancePicker(project) {
  const radios = (name, choices, current, sample) => Object.entries(choices).map(([id, label]) => `<label class="project-appearance-choice" title="${label}">
    <input class="visually-hidden" type="radio" name="${name}" value="${id}" aria-label="${label}" ${id === current ? 'checked' : ''} required>${sample(id)}</label>`).join('');
  const currentIcon = Object.hasOwn(projectIconOptions, project.icon) ? project.icon : 'project';
  const currentColor = Object.hasOwn(projectColorOptions, project.color) ? project.color : 'gray';
  return `<fieldset class="project-appearance-options"><legend>Icon</legend>${radios('icon', projectIconOptions, currentIcon, id => projectMarker({ icon: id, color: currentColor }))}</fieldset>
    <fieldset class="project-appearance-options"><legend>Color</legend>${radios('color', projectColorOptions, currentColor, id => `<span class="project-color-swatch roadmap-project-icon ${id}" aria-hidden="true"></span>`)}</fieldset>`;
}

function focusProjectProperty(property) {
  main.querySelector(`[data-action="edit-project-property"][data-field="${CSS.escape(property)}"]`)?.focus({ preventScroll: true });
}

function cancelProjectProperty() {
  const editor = main.querySelector('#project-inline-editor');
  if (!editor || writePending) return;
  render();
  focusProjectProperty(editor.dataset.property);
  refreshLive();
}

async function submitProjectProperty(form) {
  const { id, property, version } = form.dataset;
  const fields = new FormData(form);
  const value = property === 'appearance' ? { icon: fields.get('icon'), color: fields.get('color') }
    : property === 'priority' ? Number(fields.get('value')) : fields.get('value');
  await api(`/api/projects/${id}/property`, 'PATCH', { property, value, version: Number(version) });
  await refreshQueueState();
  if (context().id === id) focusProjectProperty(property);
  toast('Project updated');
}

function projectListChangeForm(property, id) {
  const projects = (id ? [id] : [...projectSelection]).map(key => get('projects', key)).filter(project => project?.can_edit);
  if (!projects.length || !['status', 'priority'].includes(property)) return;
  const name = property === 'status' ? 'Status' : 'Priority';
  const choices = (property === 'status' ? projectStatusOptions()
    : priorityNames.map((label, value) => ({ id: value, name: label })));
  const selected = projects.every(project => project[property] === projects[0][property]) ? projects[0][property] : '';
  const description = projects.length === 1 ? projects[0].name : `${projects.length} selected projects`;
  openForm(`Change project ${property}`, 'project-list-change', `<p class="form-context">${escape(description)}</p>
    ${field('value', name, choices, selected, `Choose a ${property}`, true)}`, 'Apply');
  editing.projects = projects.map(({ id: projectId, version }) => ({ id: projectId, version }));
  editing.property = property;
  editing.rowId = id;
}

function projectMembersForm(project) {
  if (!project?.can_edit) return;
  const teamIds = data.projectTeams.filter(link => link.project_id === project.id).map(link => link.team_id);
  const candidates = new Set(teamIds.flatMap(id => data.projectMemberCandidates[id] || []));
  const people = data.people.filter(person => candidates.has(person.id));
  const selected = data.projectMembers.filter(link => link.project_id === project.id).map(link => link.person_id);
  openForm('Manage project members', 'project-members', `<p class="form-context">${escape(project.name)}</p>
    ${people.length ? `${input('project_member_query', 'Find members', '', 'search', 'autofocus')}
      <div id="project-member-options">${checklist('member_ids', 'Project members', people, selected)}</div><p id="project-member-empty" role="status" hidden>No matching members.</p>`
    : '<p>No workspace members have access through a project team.</p>'}`, 'Save members', project.id);
  editing.version = project.version;
}

async function submitProjectMembers(form) {
  const { id, version } = editing;
  await api(`/api/projects/${id}/members`, 'PATCH', { member_ids: new FormData(form).getAll('member_ids'), version });
  formDialog.close();
  await refreshQueueState();
  main.querySelector(`#project-properties [data-action="manage-project-members"], [data-project-menu="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  toast('Project members saved');
}

async function submitProjectListChange(form) {
  const { property, projects, rowId } = editing;
  const value = new FormData(form).get('value');
  const result = await api('/api/projects/bulk', 'PATCH', { projects, property, value: property === 'priority' ? Number(value) : value });
  for (const { id } of projects) projectSelection.delete(id);
  formDialog.close();
  await refreshQueueState();
  const rowMenu = rowId && main.querySelector(`[data-project-menu="${CSS.escape(rowId)}"]`);
  (rowMenu || main.querySelector('#project-select-all, .project-table-scroll') || main.querySelector('[popovertarget="project-filters"]'))?.focus({ preventScroll: true });
  toast(result.updated === 1 ? '1 project updated' : `${result.updated} projects updated`);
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

function projectDependencyForm(project, target, handle) {
  if (!project?.can_edit) return;
  const candidates = data.projects.filter(candidate => candidate.can_edit && candidate.id !== project.id);
  if (!candidates.length) return;
  openForm('Add dependency', 'add-project-dependency', `<p class="form-context">${escape(project.name)}</p>
    ${field('direction', 'Relationship', [{ id: 'blocks', name: 'Blocks' }, { id: 'blocked-by', name: 'Blocked by' }], 'blocks', null)}
    ${field('project', 'Project', candidates, target, 'Choose a project', true)}
    <p class="dependency-conflict" id="dependency-date-preview" role="status" hidden>The blocking project finishes after the dependent project starts.</p>`, 'Add dependency', project.id);
  editing.timelineHandle = Boolean(handle);
  const form = formDialog.querySelector('#editor-form');
  updateDependencyDatePreview(form);
  if (target) form.querySelector('button[type="submit"]').focus();
  else form.elements.project.focus();
}

function dependencyEndpoints(form, projectId) {
  const project = get('projects', projectId);
  const other = get('projects', form.elements.project.value);
  return form.elements.direction.value === 'blocks' ? [project, other] : [other, project];
}

function updateDependencyDatePreview(form) {
  const [blocking, blocked] = dependencyEndpoints(form, editing.id);
  form.querySelector('#dependency-date-preview').hidden = !blocking || !blocked || !dependencyConflict(blocking, blocked);
}

function roadmapConnector(blocking, blocked) {
  return main.querySelector(`.dependency-point[data-id="${CSS.escape(blocking)}"][data-target="${CSS.escape(blocked)}"]`);
}

function openRoadmapDependencyMenu(control) {
  const menu = main.querySelector('#roadmap-dependency-menu');
  const blocking = get('projects', control.dataset.id);
  const blocked = get('projects', control.dataset.target);
  if (!menu || !blocking || !blocked) return;
  if (menu.matches(':popover-open')) {
    const same = menu.dataset.blocking === blocking.id && menu.dataset.blocked === blocked.id;
    menu.hidePopover();
    if (same) return;
  }
  const editable = blocking.can_edit && blocked.can_edit;
  menu.dataset.blocking = blocking.id;
  menu.dataset.blocked = blocked.id;
  menu.dataset.editable = String(editable);
  const attributes = `data-id="${escape(blocking.id)}" data-target="${escape(blocked.id)}"`;
  menu.innerHTML = `<a class="button compact" href="#projects/${escape(blocking.id)}" autofocus>${icon('external')}Open blocking project</a>
    <a class="button compact" href="#projects/${escape(blocked.id)}">${icon('external')}Open dependent project</a>
    <button type="button" class="button compact" data-action="roadmap-dependency-details" ${attributes}>Dependency details</button>
    ${editable ? `<button type="button" class="button compact delete-issue-action" data-action="roadmap-dependency-remove" ${attributes}>Remove dependency</button>` : ''}`;
  control.focus({ preventScroll: true });
  control.setAttribute('aria-expanded', 'true');
  menu.showPopover({ source: control });
  const anchor = control.getBoundingClientRect();
  const { width, height } = menu.getBoundingClientRect();
  const y = anchor.bottom + height + 12 <= innerHeight ? anchor.bottom + 4 : anchor.top - height - 4;
  menu.style.left = `${Math.max(8, Math.min(anchor.left, innerWidth - width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`;
  menu.querySelector('[autofocus]').focus({ preventScroll: true });
}

main.addEventListener('beforetoggle', event => {
  const menu = event.target;
  if (menu.id !== 'roadmap-dependency-menu' || event.newState !== 'closed') return;
  roadmapConnector(menu.dataset.blocking, menu.dataset.blocked)?.setAttribute('aria-expanded', 'false');
  setTimeout(refreshLive, 0);
}, true);

main.addEventListener('scroll', event => {
  if (event.target.matches('.roadmap-viewport')) main.querySelector('#roadmap-dependency-menu:popover-open')?.hidePopover();
}, true);

function viewProjectDependency(blocking, blocked, { remove = true, connector = false } = {}) {
  if (!blocking || !blocked) return;
  const canEdit = remove && blocking.can_edit && blocked.can_edit;
  if (connector) roadmapConnector(blocking.id, blocked.id)?.focus({ preventScroll: true });
  openForm(canEdit && connector ? 'Remove dependency' : 'Project dependency', 'view-project-dependency', `<p><a class="dependency-project-link" href="#projects/${blocking.id}">${escape(blocking.name)}</a> blocks
    <a class="dependency-project-link" href="#projects/${blocked.id}">${escape(blocked.name)}</a>.</p>
    ${dependencyConflict(blocking, blocked) ? '<p class="dependency-conflict">The blocking project finishes after the dependent project starts.</p>' : ''}`,
    canEdit ? 'Remove dependency' : 'Done', blocking.id);
  editing.blocked = blocked.id;
  editing.canEdit = canEdit;
  editing.connector = connector;
  editing.dependencyVersions = { blocking_version: blocking.version, blocked_version: blocked.version };
}

function roadmapDatesForm(project, start = project?.start_date, target = project?.target_date, cascade = false) {
  if (!project?.can_edit) return;
  openForm('Schedule project', 'project-schedule', `<p class="form-context">${escape(project.name)}</p>
    <div class="form-grid">${input('start_date', 'Start date', start, 'date')}${input('target_date', 'Target date', target, 'date')}</div>
    <label class="setting-check"><input type="checkbox" name="cascade" ${cascade ? 'checked' : ''}> Adjust dependent projects</label>
    <p class="field-hint">Hold Shift while dragging a timeline bar to preview downstream changes.</p>
    <section id="project-schedule-preview" hidden aria-live="polite"></section>`,
    'Preview dates', project.id);
  editing.previousDates = project;
}

async function submitProjectSchedule(form) {
  const project = editing.previousDates;
  const values = new FormData(form);
  const fields = { start_date: values.get('start_date'), target_date: values.get('target_date'), cascade: values.has('cascade'), version: project.version };
  const endpoint = `/api/projects/${project.id}/schedule`;
  const panel = form.querySelector('#project-schedule-preview');
  const button = form.querySelector('button[type="submit"]');
  if (!editing.schedulePreview) {
    const preview = await api(`${endpoint}/preview`, 'POST', fields);
    if (!formDialog.open || !form.isConnected || fields.start_date !== form.elements.start_date.value
        || fields.target_date !== form.elements.target_date.value || fields.cascade !== form.elements.cascade.checked) return;
    editing.schedulePreview = preview;
    const range = dates => [dates.start_date, dates.target_date].filter(Boolean).map(value => escape(dateLabel(value, true))).join(' – ') || 'Unscheduled';
    panel.innerHTML = `<h3 tabindex="-1">Schedule preview</h3>${preview.changes.length ? `<ul>${preview.changes.map(change =>
      `<li><strong>${escape(change.name)}</strong><span>${range(change.before)} → ${range(change.after)}</span></li>`).join('')}</ul>` : '<p>No dates would change.</p>'}
      ${preview.warnings.map(warning => `<p>${escape(warning.name)} will keep its dates. ${warning.reason === 'unscheduled' ? 'It is unscheduled.' : 'You cannot edit its schedule.'}</p>`).join('')}`;
    panel.hidden = false;
    panel.querySelector('h3').focus();
    button.textContent = preview.changes.length ? 'Apply dates' : 'Done';
    return;
  }
  const preview = editing.schedulePreview;
  if (!preview.changes.length) { formDialog.close(); return; }
  const result = await api(`${endpoint}/apply`, 'POST', { ...fields, preview }).catch(error => {
    if (error.status === 409 && form.isConnected) {
      editing.schedulePreview = undefined;
      panel.hidden = true;
      button.textContent = 'Preview dates';
    }
    throw error;
  });
  formDialog.close();
  await refreshQueueState();
  (main.querySelector(`[data-action="edit-roadmap-dates"][data-id="${CSS.escape(project.id)}"]`)
    || main.querySelector('#roadmap-schedule, .roadmap-viewport'))?.focus({ preventScroll: true });
  toast(result.changes.length === 1 ? 'Project dates saved' : `Dates saved for ${result.changes.length} projects`, async () => {
    await api(`${endpoint}/undo`, 'POST', { changes: result.changes.map(change => ({ id: change.id, version: change.version + 1, ...change.before })) });
    await refreshQueueState();
    toast('Schedule changes undone');
  });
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
  openForm('Manage initiative projects', 'initiative-projects', planningLinkFields(item.name, projects.sort(sort), available, 'projects'), 'Save projects', item.id);
  editing.projectIds = selected;
  editing.version = item.version;
  formDialog.querySelector('button[type="submit"]').disabled = !projects.length && !available.length;
}

function planningLinkFields(name, linked, available, kind) {
  const fieldName = kind === 'projects' ? 'project_ids' : 'initiative_ids';
  return `<p class="form-context">${escape(name)}</p>
    <div id="initiative-project-picker">
      ${linked.length || available.length ? `${input('initiative_project_query', `Search ${kind}`, '', 'search', 'maxlength="120" autofocus')}
        ${linked.length ? checklist(fieldName, 'Directly linked', linked, linked.map(item => item.id)) : ''}
        ${available.length ? checklist(fieldName, `Available ${kind}`, available, []) : ''}
        <p class="muted" id="initiative-project-no-matches" role="status" hidden>No ${kind} match your search.</p>` : '<p class="muted">Create a project to link it here.</p>'}
    </div>
    <section id="initiative-project-review" hidden aria-labelledby="initiative-project-review-title">
      <h3 id="initiative-project-review-title" tabindex="-1">Unlink ${kind}?</h3>
      <p>${kind === 'projects' ? 'These projects will be removed from this initiative’s direct links.' : 'This project will be removed from the initiatives below.'}</p>
      <ul></ul><button type="button" class="text-button" data-action="revise-initiative-projects">Back to ${kind === 'projects' ? 'project' : 'initiative'} selection</button>
    </section>`;
}

function projectInitiativesForm(project) {
  if (!project?.can_edit) return;
  const selected = new Set(data.initiativeProjects.filter(link => link.project_id === project.id).map(link => link.initiative_id));
  const candidates = data.initiatives.filter(item => item.can_manage && !item.archived_at).sort((a, b) => a.name.localeCompare(b.name));
  if (!candidates.length) return;
  const linked = candidates.filter(item => selected.has(item.id));
  const available = candidates.filter(item => !selected.has(item.id));
  openForm('Manage project initiatives', 'project-initiatives', planningLinkFields(project.name, linked, available, 'initiatives'), 'Save initiatives', project.id);
  editing.initiatives = candidates.map(({ id, version }) => ({ id, version, linked: selected.has(id) }));
}

function reviewPlanningUnlinks(form, names) {
  const review = form.querySelector('#initiative-project-review');
  if (!names.length || !review.hidden) return false;
  review.querySelector('ul').innerHTML = names.map(name => `<li>${escape(name)}</li>`).join('');
  form.querySelector('#initiative-project-picker').hidden = true;
  review.hidden = false;
  form.querySelector('button[type="submit"]').textContent = 'Confirm changes';
  review.querySelector('h3').focus();
  return true;
}

async function submitProjectInitiatives(form) {
  const { id, initiatives } = editing;
  const selected = new Set(new FormData(form).getAll('initiative_ids'));
  const changes = initiatives.filter(item => item.linked !== selected.has(item.id)).map(item => ({ ...item, linked: selected.has(item.id) }));
  if (reviewPlanningUnlinks(form, changes.filter(item => !item.linked).map(item => get('initiatives', item.id)?.name || 'Initiative'))) return;
  const endpoint = `/api/projects/${id}/initiatives`;
  const result = changes.length ? await api(endpoint, 'PATCH', { changes }) : { changes: [] };
  formDialog.close();
  await refreshQueueState();
  main.querySelector('[data-action="manage-project-initiatives"]')?.focus({ preventScroll: true });
  if (result.changes.length) toast('Project initiatives updated', async () => {
    await api(endpoint, 'PATCH', { changes: result.changes.map(item => ({ ...item, linked: !item.linked })) });
    await refreshQueueState();
    toast('Project initiative changes undone');
  });
}

async function submitInitiativeProjects(form) {
  const { id, projectIds, version } = editing;
  const selected = new FormData(form).getAll('project_ids');
  const linkIds = selected.filter(projectId => !projectIds.includes(projectId));
  const unlinkIds = projectIds.filter(projectId => !selected.includes(projectId));
  if (reviewPlanningUnlinks(form, unlinkIds.map(projectId => get('projects', projectId)?.name || 'Project'))) return;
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
  const team = cycle ? `<div class="form-field">Team <span class="form-static">${escape(get('teams', cycle.team_id).name)}</span><input type="hidden" name="team_id" value="${cycle.team_id}"></div>` : field('team_id', 'Team', activeTeams(), contextTeam, null, true);
  const fixed = cycle && (cycle.has_final_report || rolloverFor(cycle.id));
  const dateConstraints = fixed ? 'readonly' : 'required';
  openForm(cycle ? 'Edit cycle' : 'New cycle', 'cycle', `${cycle ? `<input type="hidden" name="version" value="${cycle.version}">` : ''}
    ${input('name', 'Name', cycle?.name, 'text', 'required maxlength="100" autofocus')}${team}
    <div class="form-grid">${input('start_date', 'Start date', cycle?.start_date, 'date', dateConstraints)}${input('end_date', 'End date', cycle?.end_date, 'date', dateConstraints)}</div>
    ${fixed ? '<p class="field-hint">Cycle dates are fixed after the final totals are recorded.</p>' : ''}`, cycle ? 'Save changes' : 'Create cycle', cycle?.id);
}

async function removeCycleForm(cycle) {
  const removal = await api(`/api/cycles/${cycle.id}/removal`);
  if (context().item?.id !== cycle.id) return;
  const blocked = removal.issues || removal.referenced;
  openForm('Remove upcoming cycle', 'remove-cycle', `<p><strong>${escape(removal.name)}</strong></p>
    ${removal.issues ? `<p>Move ${removal.issues} linked ${removal.issues === 1 ? 'issue' : 'issues'} out of this cycle before removing it.</p>` : ''}
    ${removal.referenced ? '<p>This cycle is still referenced by saved work or history.</p>' : ''}
    ${blocked ? '' : '<p>This cycle will be removed from the team calendar.</p>'}
    ${removal.willGenerate ? '<p>Automatic generation may create a replacement cycle. Pause generation in cycle settings to leave the slot open.</p>' : ''}`,
  'Remove cycle', removal.id);
  editing.version = removal.version;
  editing.teamId = removal.team_id;
  if (blocked) {
    formDialog.querySelector('[type=submit]').remove();
    formDialog.querySelector('.form-footer [data-action=close-form]').textContent = 'Close';
  }
}

function cycleIssuesForm(cycle) {
  const candidates = data.issues.filter(issue => issue.cycle_id !== cycle.id && cycleAssignmentAllowed(issue, cycle));
  const cycleNames = new Map(data.cycles.map(item => [item.id, item.name]));
  const selected = new Set();
  openForm('Add issues to cycle', 'cycle-issues-add', `<p class="form-context">${escape(cycle.name)}</p>
    ${input('cycle_issue_query', 'Find an issue by title or ID', '', 'search', 'maxlength="160" autofocus')}
    <label class="setting-check"><input type="checkbox" name="cycle_issues_selected"> Show selected only</label>
    <div class="cycle-issue-results" role="group" aria-label="Available issues"></div>
    <p class="cycle-issue-count field-hint" role="status"></p>
    <p class="field-hint">Issues already assigned to another cycle will move here.</p>`, 'Add issues', cycle.id);
  const form = formDialog.querySelector('form');
  const results = form.querySelector('.cycle-issue-results');
  Object.assign(editing, { selected, candidates });
  function updateCount() {
    form.querySelector('.cycle-issue-count').textContent = `${selected.size} selected`;
    form.querySelector('[type=submit]').disabled = selected.size === 0;
  }
  function renderChoices() {
    const query = form.elements.cycle_issue_query.value.trim().toLocaleLowerCase();
    const words = query.split(/\s+/);
    const onlySelected = form.elements.cycle_issues_selected.checked;
    const matches = candidates.filter(issue => {
      if (onlySelected && !selected.has(issue.id)) return false;
      const searchable = [issue.identifier, ...aliasIds(issue), issue.title].join(' ').toLocaleLowerCase();
      return words.every(word => searchable.includes(word));
    });
    results.innerHTML = matches.length ? matches.slice(0, 100).map(issue => `<label class="cycle-issue-choice">
      <input type="checkbox" value="${escape(issue.id)}" ${selected.has(issue.id) ? 'checked' : ''}>
      <span><strong>${escape(issue.identifier)} · ${escape(issue.title)}</strong>
        <small>${escape(cycleNames.get(issue.cycle_id) || 'No cycle')}</small></span>
    </label>`).join('') + (matches.length > 100 ? '<p class="field-hint">Showing the first 100 matches. Search to narrow the list.</p>' : '')
      : '<p class="field-hint">No matching issues.</p>';
  }
  form.elements.cycle_issue_query.addEventListener('input', renderChoices);
  form.elements.cycle_issues_selected.addEventListener('change', renderChoices);
  results.addEventListener('change', event => {
    const checkbox = event.target;
    if (checkbox.checked && selected.size >= 500) {
      checkbox.checked = false;
      toast('Select up to 500 issues');
      return;
    }
    if (checkbox.checked) selected.add(checkbox.value);
    else selected.delete(checkbox.value);
    updateCount();
    if (form.elements.cycle_issues_selected.checked) {
      renderChoices();
      (results.querySelector('input') || form.elements.cycle_issues_selected).focus();
    }
  });
  renderChoices();
  updateCount();
}

async function submitCycleIssues() {
  const { id, candidates, selected } = editing;
  const issues = candidates.filter(issue => selected.has(issue.id));
  if (!issues.length) return;
  const { count } = await api('/api/issues/bulk', 'PATCH', issueBulkUpdate(issues, 'cycle_id', id));
  formDialog.close();
  await refreshQueueState();
  main.querySelector('[data-action="add-issues-to-cycle"]')?.focus({ preventScroll: true });
  toast(`${count} ${count === 1 ? 'issue' : 'issues'} added to cycle`);
}

function viewForm(duplicate = false, view = savedView()) {
  if (view && !duplicate && !view.can_manage) return;
  const initiatives = context().page === 'initiatives';
  const title = duplicate ? 'Duplicate view' : view ? 'Update saved view' : initiatives ? 'Save initiative view' : projectCollection() ? 'Save project view' : 'Save issue view';
  const name = duplicate ? `${view.name.slice(0, 53)} (copy)` : view?.name;
  openForm(title, 'view', input('name', 'View name', name, 'text', 'required maxlength="60" autofocus'), 'Save view', duplicate ? undefined : view?.id);
  if (duplicate && view !== savedView()) {
    const { attached, ...config } = view.config;
    editing.viewConfig = config;
  }
  if (view && !duplicate) editing.viewVersion = view.version;
}

function projectViewForm(project) {
  if (!project?.can_edit) return;
  const fromIssues = context().section === 'issues' || Boolean(savedView());
  openForm('Add project view', 'view', `${input('name', 'View name', '', 'text', 'required maxlength="60" autofocus')}
    <p class="field-hint">This tab is available to people with access to the project and the resources in its filters.</p>`, 'Add tab');
  editing.viewConfig = { scope: `projects/${project.id}`, attached: true,
    tab: fromIssues ? tab : 'all', layout: fromIssues ? layout : 'list', filters: fromIssues ? issueViewFilters() : {},
    ...(fromIssues ? { display: displayPreferences() } : {}) };
}

function issueViewFilters() {
  const { projectTeam: _previous, ...settings } = filters;
  const team = projectIssueTeam();
  return team ? { ...settings, projectTeam: team } : settings;
}

function projectTabOrderRows(views) {
  return views.map((view, index) => `<li data-project-tab="${escape(view.id)}"><strong>${escape(view.name)}</strong>
    <div class="settings-actions">${[['before', 'earlier', views[index - 1]], ['after', 'later', views[index + 1]]].map(([direction, word, anchor]) =>
      `<button type="button" class="button compact" data-action="move-project-tab" data-direction="${direction}" data-anchor="${escape(anchor?.id || '')}"
        aria-label="Move ${escape(view.name)} ${word}" ${anchor ? '' : 'disabled'}>${word === 'earlier' ? 'Move earlier' : 'Move later'}</button>`).join('')}</div></li>`).join('');
}

function projectTabOrderForm(project) {
  if (!project?.can_edit) return;
  const views = projectTabs(project.id);
  if (views.length < 2) return;
  openForm('Reorder project tabs', 'project-view-order', `<p class="form-context">${escape(project.name)}</p>
    <p class="field-hint">Changes apply to everyone with access to these tabs.</p>
    <ol id="project-tab-order" class="settings-list">${projectTabOrderRows(views)}</ol>`, 'Done', project.id);
}

async function changeProjectTabOrder(control) {
  const projectId = editing.id;
  const form = control.form;
  const list = form.querySelector('#project-tab-order');
  const expected = [...list.querySelectorAll('[data-project-tab]')].map(row => row.dataset.projectTab);
  const id = control.closest('[data-project-tab]').dataset.projectTab;
  const { anchor, direction } = control.dataset;
  const update = () => {
    list.innerHTML = projectTabOrderRows(projectTabs(projectId));
    const row = list.querySelector(`[data-project-tab="${CSS.escape(id)}"]`);
    (row?.querySelector(`[data-direction="${direction}"]:enabled`) || row?.querySelector('button:enabled') || form.querySelector('[data-action="close-form"]'))?.focus();
  };
  try {
    await api(`/api/projects/${projectId}/views/order`, 'PATCH', { id, anchor, direction, expected });
  } catch (error) {
    if (error.status !== 409 && error.status !== 404) throw error;
    await refreshQueueState();
    if (get('projects', projectId)?.can_edit && formDialog.open) update();
    else formDialog.close();
    throw error;
  }
  await refreshQueueState();
  if (formDialog.open) update();
}

function viewAccessForm(view) {
  const canShare = view.can_manage && !view.config.attached && data.role !== 'guest';
  const teams = data.teams.filter(team => data.role === 'owner' || team.is_team_member);
  const options = [{ id: 'private', name: 'Private' }, { id: 'workspace', name: 'Workspace members' },
    ...(teams.length ? [{ id: 'team', name: 'Team members' }] : [])];
  const sharing = canShare ? `${field('view_visibility', 'Visibility', options, view.visibility, null)}
    <div id="view-share-team" ${view.visibility === 'team' ? '' : 'hidden'}>${field('share_team_id', 'Team', teams, view.share_team_id, 'Choose a team')}</div>`
    : `<p>${escape(viewVisibilityLabel(view))}</p>`;
  openForm(canShare ? 'Share view' : 'View access', canShare ? 'share-view' : 'view-access', `<p class="form-context">${escape(view.name)}</p>
    ${sharing}${view.can_manage ? '' : `<p class="field-hint">Follow this view to get an Inbox notification when its owner changes the name or settings.</p><div class="settings-actions">${savedViewFollowButton(view)}</div>`}<div class="view-share-link">${input('view_link', 'Link', viewLink(view), 'url', 'readonly')}
    <button type="button" class="button compact" data-action="copy-view-link" data-id="${escape(view.id)}">Copy link</button></div>
    ${view.config.attached && view.can_manage ? `<button type="button" class="text-button" data-action="detach-project-view" data-id="${escape(view.id)}">Keep as private view</button>` : ''}`, canShare ? 'Save access' : 'Done', view.id);
  editing.viewVersion = view.version;
  if (canShare) updateViewTeamField(formDialog.querySelector('#editor-form'));
}

function savedViewFollowButton(view) {
  return `<button type="button" class="button compact" data-action="follow-saved-view" data-id="${escape(view.id)}">${view.subscribed ? 'Unfollow view' : 'Follow view'}</button>`;
}

function viewLink(view) {
  return new URL(savedViewRoute(view), location.href).href;
}

function savedViewRoute(view) {
  const parent = view.config.attached ? `${view.config.scope}/` : '';
  return `#${parent}views/${encodeURIComponent(view.id)}`;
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
    ${checklist('team_ids', 'Team access', settings.teams.filter(team => !team.retired_at), [])}
    <p class="field-hint">Members can access workspace teams. Guests can access the teams you select.</p>`, 'Create invitation');
}

function workspaceTeamForm(team, scoped = false) {
  const creating = !team;
  const colors = [{ id: 'blue', name: 'Blue' }, { id: 'green', name: 'Green' }, { id: 'gold', name: 'Gold' }];
  openForm(creating ? 'New team' : 'Edit team details', 'workspace-team', `
    ${input('name', 'Team name', team?.name, 'text', 'required maxlength="80" autofocus')}
    ${creating ? input('code', 'Issue identifier prefix', '', 'text', 'required minlength="2" maxlength="8" pattern="[A-Za-z][A-Za-z0-9]{1,7}"')
      : `<p class="field-hint">Issue identifier prefix · ${escape(team.code)}</p>`}
    ${textArea('description', 'Description', team?.description, 500)}
    ${field('color', 'Color', colors, team?.color || 'blue', null)}
    ${creating ? `${field('parent_id', 'Parent team', settings.teams.filter(item => !item.retired_at), '', 'No parent')}
      ${field('visibility', 'Visibility', [{ id: 'workspace', name: 'Workspace' }, { id: 'private', name: 'Private' }], 'workspace', null)}
      ${checklist('member_ids', 'Initial team members', settings.members.filter(member => !member.deactivated_at && member.role !== 'owner'), [])}
      <p class="field-hint">Guests can access the team when selected. A child of a private team must also be private.</p>` : ''}`,
  creating ? 'Create team' : 'Save details', team?.id);
  editing.version = team?.details_version;
  if (scoped) editing.teamAdminId = team.id;
  if (!creating) return;
  const form = formDialog.querySelector('form');
  form.elements.parent_id.addEventListener('change', () => {
    const parent = settings.teams.find(item => item.id === form.elements.parent_id.value);
    const restricted = parent?.visibility === 'private';
    form.elements.visibility.querySelector('[value=workspace]').disabled = restricted;
    if (restricted) form.elements.visibility.value = 'private';
  });
}

function teamRetirementForm(team) {
  const retired = !team.retired_at;
  const destinations = settings.teams.filter(item => item.id !== team.id && !item.retired_at)
    .map(item => ({ ...item, name: `Move to ${item.name} (${item.code})` }));
  openForm(retired ? 'Retire team' : 'Restore team', 'team-retirement', `<p class="form-context">${escape(team.name)}</p>
    <p>${retired ? 'The team will leave the sidebar. Completed, canceled, and archived issues will stay with the team.'
      : 'The team will return to the sidebar and can receive new work.'}</p>
    ${retired ? field('destination_id', 'Open issues', destinations, '', 'Keep as read-only history') : ''}
    <div data-retirement-impact hidden></div>`,
  'Review change', team.id);
  editing.retired = retired;
  const form = formDialog.querySelector('form');
  form.elements.destination_id?.addEventListener('change', () => resetRetirementReview(form, editing));
}

function showDeletedTeams(container) {
  container.innerHTML = heading('Recently deleted teams', 'Teams can be recovered for 30 days after deletion.',
    '<a class="button compact" href="#settings?focus=settings-teams">Teams and access</a>')
    + '<div class="settings-stack" data-deleted-teams aria-busy="true"><p class="muted">Loading deleted teams…</p></div>';
  const panel = container.querySelector('[data-deleted-teams]');
  api('/api/settings/deleted-teams').then(({ teams }) => {
    if (!panel.isConnected) return;
    panel.setAttribute('aria-busy', 'false');
    panel.innerHTML = teams.length ? `<section class="settings-section" aria-label="Recoverable teams"><ul class="settings-list">
      ${teams.map(team => `<li><div class="settings-identity"><strong>${escape(team.name)}</strong>
        <span>${escape(team.code)} · Recover until ${escape(new Date(team.recover_until).toLocaleDateString(undefined,
          { month: 'short', day: 'numeric', year: 'numeric' }))}</span></div>
        <button type="button" class="button compact" data-action="team-recover" data-id="${escape(team.id)}" data-name="${escape(team.name)}"
          aria-label="Recover ${escape(team.name)}">Recover team</button></li>`).join('')}</ul></section>`
      : empty('No recently deleted teams', 'Deleted teams appear here during the recovery period.');
  }).catch(error => {
    if (!panel.isConnected) return;
    panel.setAttribute('aria-busy', 'false');
    panel.innerHTML = `<p role="alert">${escape(error.message)}</p>`;
  });
}

function teamDeletionForm(id, name, deleted) {
  openForm(deleted ? 'Delete team' : 'Recover team', 'team-deletion', `<p class="form-context">${escape(name)}</p>
    <p>${deleted ? 'The team and its work will be hidden from the workspace. Recovery is available for 30 days before permanent removal.'
      : 'The team will return with its previous memberships and retirement status.'}</p>
    <div data-team-deletion-impact hidden></div>`, 'Review change', id);
  editing.deleted = deleted;
}

async function submitTeamDeletion(form) {
  const edit = editing;
  const path = `/api/settings/teams/${encodeURIComponent(edit.id)}/deletion`;
  const body = { deleted: edit.deleted };
  const panel = form.querySelector('[data-team-deletion-impact]');
  const submit = form.querySelector('[type=submit]');
  if (!edit.reviewed) {
    const impact = await api(path + '/preview', 'POST', body);
    if (editing !== edit || !formDialog.open) return;
    const blocker = edit.deleted && impact.children.length
      ? `<p>Move or delete these sub-teams first.</p><ul>${impact.children.map(team => `<li>${escape(team.name)}</li>`).join('')}</ul>`
      : !edit.deleted && impact.parent ? `<p>Recover ${escape(impact.parent)} first.</p>` : '';
    panel.hidden = false;
    const records = [
      ['Issues', impact.issues], ['Cycles', impact.cycles], ['Team document roots', impact.documents],
      ['Initiatives', impact.initiatives], ['Projects only in this team', impact.projects],
    ];
    panel.innerHTML = `<h3 tabindex="-1">${blocker ? 'Resolve before continuing' : 'Confirm change'}</h3>${blocker || (edit.deleted
      ? `<ul>${records.filter(([, count]) => count).map(([label, count]) => `<li>${label} · ${count}</li>`).join('')}</ul>
        ${impact.sharedProjects ? `<p>Projects linked to other teams · ${impact.sharedProjects}. They stay with those teams.</p>` : ''}
        ${input('confirmation', `Enter ${escape(impact.code)} to confirm deletion`, '', 'text', 'required autocomplete="off"')}`
      : '')}`;
    if (!blocker) {
      edit.reviewed = impact;
      submit.textContent = edit.deleted ? 'Delete team' : 'Recover team';
    }
    panel.querySelector('h3').focus();
    return;
  }
  try {
    await api(path, 'PATCH', { ...body, reviewed: edit.reviewed, confirmation: form.elements.confirmation?.value });
  } catch (error) {
    if ([404, 409].includes(error.status) && editing === edit && formDialog.open) {
      edit.reviewed = null;
      panel.replaceChildren();
      panel.hidden = true;
      submit.textContent = 'Review change';
    }
    throw error;
  }
  formDialog.close();
  await refreshSettings();
  await refreshQueueState();
  toast(edit.deleted ? 'Team moved to Recently deleted teams' : 'Team recovered');
}

function resetRetirementReview(form, edit) {
  edit.reviewed = null;
  form.querySelector('[data-retirement-impact]').hidden = true;
  form.querySelector('[type=submit]').textContent = 'Review change';
}

function retirementIssueImpact(impact) {
  const count = impact.openIssues;
  if (!impact.transfer) return `<p>${count} open ${count === 1 ? 'issue will' : 'issues will'} remain as read-only history.</p>`;
  const move = impact.transfer;
  const properties = [
    [move.projects, 'Project links cleared'],
    [move.assignees, 'Assignees cleared'],
    [move.cycles, 'Cycle assignments cleared'],
    [move.estimates, 'Estimates cleared'],
  ].filter(([total]) => total);
  return `<p>${count} open ${count === 1 ? 'issue will' : 'issues will'} move to <strong>${escape(move.destination.name)}</strong>.
    Moved issues use the ${escape(move.destination.code)} prefix and follow the destination team’s access rules.</p>
    ${count && (move.gained || move.lost) ? `<p>Workspace accounts gaining access · ${move.gained}<br>Workspace accounts losing access · ${move.lost}</p>` : ''}
    ${properties.length ? `<ul>${properties.map(([total, label]) => `<li>${label} · ${total}</li>`).join('')}</ul>` : ''}`;
}

async function submitTeamRetirement(form) {
  const edit = editing;
  const path = `/api/settings/teams/${encodeURIComponent(edit.id)}/retirement`;
  const panel = form.querySelector('[data-retirement-impact]');
  const submit = form.querySelector('[type=submit]');
  const destination = () => form.elements.destination_id?.value || null;
  const body = { retired: edit.retired, destination_id: destination() };
  if (!edit.reviewed) {
    const impact = await api(path + '/preview', 'POST', body);
    if (editing !== edit || !formDialog.open || body.destination_id !== destination()) return;
    panel.hidden = false;
    const blocker = edit.retired && impact.activeChildren.length
      ? `<p>Move or retire these sub-teams first.</p><ul>${impact.activeChildren.map(team => `<li>${escape(team.name)}</li>`).join('')}</ul>`
      : !edit.retired && impact.parent ? `<p>Restore ${escape(impact.parent)} first.</p>` : '';
    panel.innerHTML = `<h3 tabindex="-1">${blocker ? 'Resolve before continuing' : 'Confirm change'}</h3>${blocker ||
      (edit.retired ? retirementIssueImpact(impact) : '')}`;
    if (!blocker) {
      edit.reviewed = impact;
      submit.textContent = edit.retired ? 'Retire team' : 'Restore team';
    }
    panel.querySelector('h3').focus();
    return;
  }
  let result;
  try {
    result = await api(path, 'PATCH', { ...body, reviewed: edit.reviewed });
  } catch (error) {
    if ([404, 409].includes(error.status) && editing === edit && formDialog.open) resetRetirementReview(form, edit);
    throw error;
  }
  formDialog.close();
  await refreshSettings();
  await refreshQueueState();
  main.querySelector(`[data-action="team-retirement"][data-id="${CSS.escape(edit.id)}"]`)?.focus({ preventScroll: true });
  toast(result.moved ? `Team retired · ${result.moved} ${result.moved === 1 ? 'issue' : 'issues'} moved`
    : edit.retired ? 'Team retired' : 'Team restored');
}

async function submitWorkspaceTeam(form) {
  const { id, version, teamAdminId } = editing;
  const values = new FormData(form);
  const body = Object.fromEntries(values);
  if (id) body.version = version;
  else {
    body.parent_id = body.parent_id || null;
    body.member_ids = values.getAll('member_ids');
  }
  const path = teamAdminId ? `/api/team-settings/${encodeURIComponent(id)}/details`
    : id ? `/api/settings/teams/${encodeURIComponent(id)}/details` : '/api/settings/teams';
  const team = await api(path, id ? 'PATCH' : 'POST', body);
  formDialog.close();
  if (!teamAdminId) await refreshSettings();
  await refreshQueueState();
  main.querySelector(`[data-action="edit-workspace-team"][data-id="${CSS.escape(team.id)}"]`)?.focus({ preventScroll: true });
  toast(id ? 'Team details saved' : 'Team created');
}

function teamAccessForm(team, scopedPeople) {
  const delegated = scopedPeople && data.role !== 'owner';
  const members = scopedPeople ? scopedPeople.filter(person => person.is_member).map(person => person.id)
    : settings.teamMembers.filter(link => link.team_id === team.id).map(link => link.person_id);
  const protectedMembers = delegated ? scopedPeople.filter(person => person.is_member && (person.role === 'owner' || person.is_team_owner)) : [];
  const people = (scopedPeople || settings.members).filter(person => person.role !== 'owner' && !person.deactivated_at && (!delegated || !person.is_team_owner));
  openForm('Team access', 'team-access', `<p class="form-context">${escape(team.name)}</p>
    ${delegated ? `<input type="hidden" name="visibility" value="${escape(team.visibility)}">
      <p class="field-hint">The workspace owner manages visibility and the membership of team owners.</p>
      ${protectedMembers.map(person => `<input type="hidden" name="member_ids" value="${escape(person.id)}">`).join('')}`
      : field('visibility', 'Visibility', [{ id: 'workspace', name: 'Workspace' }, { id: 'private', name: 'Private' }], team.visibility, null)}
    ${checklist('member_ids', 'People with team access', people, members)}
    <p class="field-hint">Private teams are limited to selected members and the workspace owner. Guests need explicit access for either visibility.</p>
    <div data-team-access-impact hidden></div>`, 'Review change', team.id);
  const form = formDialog.querySelector('form');
  if (scopedPeople) editing.teamAdminId = team.id;
  if (!delegated && data.teams.find(item => item.id === (team.parent_id || get('teams', team.id)?.parent_id))?.visibility === 'private') {
    form.elements.visibility.querySelector('[value=workspace]').disabled = true;
  }
  form.addEventListener('change', () => resetTeamAccessReview(form, editing));
}

function resetTeamAccessReview(form, edit) {
  edit.reviewed = null;
  form.querySelector('[data-team-access-impact]').hidden = true;
  form.querySelector('[type=submit]').textContent = 'Review change';
}

async function submitTeamAccess(form) {
  const edit = editing;
  const path = edit.teamAdminId ? `/api/team-settings/${encodeURIComponent(edit.id)}/access`
    : `/api/settings/teams/${encodeURIComponent(edit.id)}`;
  const access = () => {
    const values = new FormData(form);
    return { visibility: values.get('visibility'), member_ids: values.getAll('member_ids') };
  };
  const body = access();
  if (!edit.reviewed) {
    const impact = await api(path + (edit.teamAdminId ? '/preview' : '/access/preview'), 'POST', body);
    if (editing !== edit || !formDialog.open || JSON.stringify(access()) !== JSON.stringify(body)) return;
    edit.reviewed = impact.revision;
    const panel = form.querySelector('[data-team-access-impact]');
    const people = (members, title) => members.length
      ? `<p>${title}</p><ul>${members.map(member => `<li>${escape(member.name)}</li>`).join('')}</ul>` : '';
    panel.hidden = false;
    panel.innerHTML = `<h3 tabindex="-1">Review team access</h3>
      ${people(impact.lost, 'Lose access')}${people(impact.gained, 'Gain access')}
      ${people(impact.revokedOwners || [], 'Lose team owner role')}
      ${!impact.lost.length && !impact.gained.length ? '<p>Access stays the same for current workspace members.</p>' : ''}
      ${impact.added || impact.removed ? `<p>Team memberships added · ${impact.added} · Removed · ${impact.removed}</p>` : ''}
      <p>${impact.issues ? `${impact.issues} ${impact.issues === 1 ? 'issue will be' : 'issues will be'} unassigned.` : 'Issue assignments stay the same.'}</p>`;
    form.querySelector('[type=submit]').textContent = 'Save access';
    panel.querySelector('h3').focus();
    return;
  }
  try {
    await api(path, 'PATCH', { ...body, reviewed: edit.reviewed });
  } catch (error) {
    if (error.status === 409 && editing === edit && formDialog.open) resetTeamAccessReview(form, edit);
    throw error;
  }
  formDialog.close();
  if (!edit.teamAdminId) await refreshSettings();
  await refreshQueueState();
  main.querySelector(`[data-action="team-access"][data-id="${CSS.escape(edit.id)}"]`)?.focus({ preventScroll: true });
  toast('Team access updated');
}

function teamHierarchyForm(team) {
  const parents = data.teams.filter(candidate => !candidate.project_label_team_ids.includes(team.id)
    && (team.visibility === 'private' || candidate.visibility !== 'private'));
  openForm('Team hierarchy', 'team-hierarchy', `<p class="form-context">${escape(team.name)}</p>
    ${field('parent_id', 'Parent team', parents, team.parent_id || '', 'No parent team')}
    <p class="field-hint">Projects can use labels from this team and its ancestors. Changing the parent can remove inherited labels that are no longer available.</p>`, 'Save hierarchy', team.id);
  editing.parentId = team.parent_id;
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
  const completed = statusesFor(team.id).filter(status => status.category === 'completed');
  const started = statusesFor(team.id).filter(status => status.category === 'started');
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
    <section class="issue-rule-options" aria-label="Sub-issue completion">
      <label class="setting-check"><input type="checkbox" name="rule_complete_parent" ${rule.complete_parent ? 'checked' : ''}> Complete the parent when its sub-issues are closed</label>
      <label class="setting-check"><input type="checkbox" name="rule_complete_children" ${rule.complete_children ? 'checked' : ''}> Complete open sub-issues when the parent is completed</label>
      <div data-hierarchy-rule-status>${field('rule_completion_status', 'Completed status', completed, rule.completion_status_id || completed[0]?.id, null, true)}</div>
      <p class="field-hint">These rules run when an issue enters a completed status. They apply within this team and skip issues in Triage and requests with outstanding deadlines.</p>
    </section>
    <section class="issue-rule-options" aria-label="Pull requests">
      <label class="setting-check"><input type="checkbox" name="rule_pr_open" ${rule.pr_open_status_id ? 'checked' : ''}> Move an issue when its pull request opens</label>
      <fieldset class="form-grid" data-rule-fields="pr_open" ${rule.pr_open_status_id ? '' : 'disabled hidden'}>
        ${field('rule_pr_open_status', 'Move to', started, rule.pr_open_status_id || started[0]?.id, null, true)}
      </fieldset>
      <label class="setting-check"><input type="checkbox" name="rule_pr_merge" ${rule.pr_merge ? 'checked' : ''}> Move an issue when its pull request merges</label>
      <fieldset class="form-grid" data-rule-fields="pr_merge" ${rule.pr_merge ? '' : 'disabled hidden'}>
        ${field('rule_pr_merge_status', 'Move to', [...started, ...completed], rule.pr_merge_status_id || completed[0]?.id, null, true)}
      </fieldset>
      <p class="field-hint">These rules apply to connected GitHub repositories. An issue with several pull requests moves after the last one closes.</p>
    </section>
    <div class="issue-rules-preview">
      <button type="button" class="button compact" data-action="preview-issue-rules">Preview impact</button>
      <div id="issue-rules-impact" role="status"></div>
    </div>`, 'Save rules', team.id);
  editing.version = rule.version;
  updateIssueRuleFields(formDialog.querySelector('#editor-form'));
}

function issueRuleValues(form) {
  const fields = form.elements;
  return {
    close_days: fields.rule_close.checked ? Number(fields.rule_close_days.value) : null,
    close_status_id: fields.rule_close.checked ? fields.rule_close_status.value : null,
    archive_days: fields.rule_archive.checked ? Number(fields.rule_archive_days.value) : null,
    complete_parent: fields.rule_complete_parent.checked,
    complete_children: fields.rule_complete_children.checked,
    completion_status_id: fields.rule_complete_parent.checked || fields.rule_complete_children.checked ? fields.rule_completion_status.value : null,
    pr_open_status_id: fields.rule_pr_open.checked ? fields.rule_pr_open_status.value : null,
    pr_merge: fields.rule_pr_merge.checked,
    pr_merge_status_id: fields.rule_pr_merge.checked ? fields.rule_pr_merge_status.value : null,
  };
}

function updateIssueRuleFields(form) {
  for (const fields of form.querySelectorAll('[data-rule-fields]')) {
    fields.disabled = fields.hidden = !form.elements[`rule_${fields.dataset.ruleFields}`].checked;
  }
  const hierarchyEnabled = form.elements.rule_complete_parent.checked || form.elements.rule_complete_children.checked;
  form.querySelector('[data-hierarchy-rule-status]').hidden = form.elements.rule_completion_status.disabled = !hierarchyEnabled;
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

function labelsPage(team, projects = false) {
  const labels = (projects ? data.projectLabels : data.labels).filter(label => label.team_id === (team?.id ?? null));
  const catalog = projects ? 'project-labels' : 'labels';
  const noun = projects ? 'project' : 'issue';
  return `<div class="settings-stack">${projects ? projectLabelGroupsPage(team) : ''}<section class="settings-section" aria-label="Manage ${noun} labels"><header><h2>Labels</h2>
    <button class="button compact" data-action="add-label" data-catalog="${catalog}" data-team="${team?.id ?? ''}">+ Add label</button></header>
    ${labels.length ? `<ul class="settings-list">${labels.map(label => `<li class="label-row">
      <div class="settings-identity"><strong><span class="tag ${label.color}" title="${escape(label.name)}">${escape(label.name)}</span>${label.archived_at ? ' <span class="subtle-tag">Archived</span>' : ''}</strong>
      ${label.group_id ? `<span>${escape(get('projectLabelGroups', label.group_id)?.name || '')}</span>` : ''}
      ${label.description ? `<span>${escape(label.description)}</span>` : ''}</div>
      <div class="workflow-actions"><button class="button compact" data-action="edit-label" data-catalog="${catalog}" data-id="${label.id}" aria-label="Edit ${escape(label.name)}">Edit</button>
      <button class="button compact" data-action="archive-label" data-catalog="${catalog}" data-id="${label.id}" aria-label="${label.archived_at ? 'Restore' : 'Archive'} ${escape(label.name)}">${label.archived_at ? 'Restore' : 'Archive'}</button></div></li>`).join('')}</ul>` : empty('No labels', `Add a label to categorize ${noun}s in this scope.`)}
    </section></div>`;
}

function projectLabelGroupsPage(team) {
  const groups = data.projectLabelGroups.filter(group => group.team_id === (team?.id ?? null));
  return `<section class="settings-section" aria-label="Manage project label groups"><header><h2>Label groups</h2>
    <button type="button" class="button compact" data-action="add-project-label-group" data-team="${team?.id ?? ''}">+ Add group</button></header>
    ${groups.length ? `<ul class="settings-list">${groups.map(group => `<li>
      <div class="settings-identity"><strong>${escape(group.name)}${group.archived_at ? ' <span class="subtle-tag">Archived</span>' : ''}</strong>
      <span>${group.selection_mode === 'single' ? 'Single select' : 'Multi-select'}</span></div>
      <div class="workflow-actions">
        <button type="button" class="button compact" data-action="edit-project-label-group" data-id="${escape(group.id)}">Edit</button>
        <button type="button" class="button compact" data-action="archive-project-label-group" data-id="${escape(group.id)}">${group.archived_at ? 'Restore' : 'Archive'}</button>
      </div></li>`).join('')}</ul>` : ''}</section>`;
}

function projectStatusesPage() {
  const active = data.projectStatuses.filter(status => !status.archived_at);
  return `<section class="settings-section" aria-label="Manage project statuses"><header><h2>Statuses</h2>
    <button type="button" class="button compact" data-action="add-project-status">+ Add status</button></header><ul class="settings-list">
    ${data.projectStatuses.map(item => {
      const index = active.indexOf(item);
      const name = escape(item.name);
      const id = escape(item.id);
      return `<li>${projectStatusIcon(item.id)}<div class="settings-identity"><strong>${name}</strong>
        <span>${projectStatusCategories[item.category]}${item.archived_at ? ' · Archived' : item.id === defaultProjectStatus ? ' · Default' : ''}</span></div>
        <div class="settings-actions">${item.archived_at ? '' : `<button type="button" class="button compact" data-action="edit-project-status" data-id="${id}" aria-label="Edit ${name}">Edit</button>
          <button type="button" class="button compact" data-action="move-project-status" data-id="${id}" data-direction="earlier" aria-label="Move ${name} earlier" ${index <= 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="button compact" data-action="move-project-status" data-id="${id}" data-direction="later" aria-label="Move ${name} later" ${index >= active.length - 1 ? 'disabled' : ''}>↓</button>`}
          ${item.id === defaultProjectStatus ? '' : `<button type="button" class="button compact" data-action="replace-project-status" data-id="${id}" aria-label="Replace ${name}">Replace</button>
            <button type="button" class="button compact" data-action="archive-project-status" data-id="${id}" aria-label="${item.archived_at ? 'Restore' : 'Archive'} ${name}">${item.archived_at ? 'Restore' : 'Archive'}</button>`}</div></li>`;
    }).join('')}</ul></section>`;
}

function projectStatusForm(item) {
  openForm(item ? 'Edit project status' : 'New project status', 'project-status', `
    ${input('name', 'Name', item?.name, 'text', 'required maxlength="60" autofocus')}
    ${item ? `<p class="form-context">${projectStatusCategories[item.category]}</p>` : field('category', 'Category', Object.entries(projectStatusCategories).map(([id, name]) => ({ id, name })), 'planned', null)}
    ${field('color', 'Color', Object.entries(projectColorOptions).map(([id, name]) => ({ id, name })), item?.color || 'gray', null)}
    ${input('description', 'Description', item?.description, 'text', 'maxlength="240"')}`, 'Save status', item?.id);
  editing.version = item?.version;
}

function updateProjectStatusSetting(id, body, action = 'edit-project-status') {
  return updateSettingsResource(`project-statuses${id ? '/' + encodeURIComponent(id) : ''}`, id ? 'PATCH' : 'POST', body,
    result => `[data-action="${action}"][data-id="${CSS.escape(result.id)}"]:not([disabled])`);
}

function replaceProjectStatusForm(item) {
  if (!item || item.id === defaultProjectStatus) return;
  openForm('Replace project status', 'replace-project-status', `<p class="form-context">${escape(item.name)}</p>
    ${field('replacement_id', 'Move to', projectStatusOptions().filter(status => status.id !== item.id), '', 'Choose a status', true)}
    <div id="project-status-replacement-impact" aria-live="polite"></div>`, 'Preview replacement', item.id);
  editing.version = item.version;
}

function resetProjectStatusReplacement(form) {
  editing.replacement = undefined;
  form.querySelector('#project-status-replacement-impact').replaceChildren();
  form.querySelector('[type="submit"]').textContent = 'Preview replacement';
}

async function submitProjectStatusReplacement(form) {
  const { id, version, replacement } = editing;
  const replacement_id = form.elements.replacement_id.value;
  const path = `project-statuses/${encodeURIComponent(id)}/replacement`;
  const body = { version, replacement_id };
  if (replacement) {
    try {
      await updateSettingsResource(path, 'PATCH', { ...body, revision: replacement.revision },
        `[data-action="archive-project-status"][data-id="${CSS.escape(id)}"]`);
      toast('Project status replaced');
    } catch (error) {
      if (form.isConnected && error.status === 409) resetProjectStatusReplacement(form);
      throw error;
    }
    return;
  }
  const result = await api(`/api/settings/${path}`, 'POST', body);
  if (!form.isConnected || !formDialog.open || form.elements.replacement_id.value !== replacement_id) return;
  editing.replacement = result;
  const target = form.querySelector('#project-status-replacement-impact');
  target.innerHTML = `<h3 tabindex="-1">Replace with ${escape(result.name)}</h3>
    <ul><li>Projects: ${result.projects}</li><li>Project templates: ${result.templates}</li><li>Saved project views: ${result.views}</li></ul>
    <p>The original status will be archived.${result.categoryChanged ? ' The new category affects project progress and lifecycle rules.' : ''}</p>`;
  form.querySelector('[type="submit"]').textContent = 'Replace and archive';
  target.querySelector('h3').focus();
}

function projectTemplatesPage(team) {
  const templates = data.projectTemplates.filter(item => item.team_id === (team?.id ?? null));
  return `<section class="settings-section" aria-label="Manage project templates"><header><h2>Templates</h2>
    <button type="button" class="button compact" data-action="add-project-template" data-team="${team?.id || ''}">+ Add template</button></header>
    ${templates.length ? `<ul class="settings-list">${templates.map(item => `<li><div class="settings-identity"><strong>${escape(item.name)}</strong>
      <span>${item.archived_at ? 'Archived' : escape(item.config.name || (team ? 'Team template' : 'Workspace template'))}</span></div><div class="settings-actions">
      ${item.archived_at ? '' : `<button type="button" class="button compact" data-action="edit-project-template" data-id="${item.id}" aria-label="Edit ${escape(item.name)}">Edit</button>`}
      <button type="button" class="button compact" data-action="archive-project-template" data-id="${item.id}">${item.archived_at ? 'Restore' : 'Archive'}</button></div></li>`).join('')}</ul>`
      : empty('No project templates yet', 'Add a template to reuse project descriptions, properties, and milestones.')}</section>`;
}

function projectTemplateForm(team, item) {
  const config = item?.config || {};
  openForm(item ? 'Edit project template' : 'New project template', 'project-template', `<p class="form-context">${escape(team?.name || data.workspace.name)}</p>
    ${input('name', 'Template name', item?.name, 'text', 'required maxlength="60" autofocus')}
    ${input('project_name', 'Project name (optional)', config.name, 'text', 'maxlength="100"')}
    ${input('summary', 'Summary', config.summary, 'text', 'maxlength="240"')}
    ${markdownEditor({ name: 'description', label: 'Description', value: config.description, max: 5000 })}
    <div class="form-grid">${field('status', 'Status', projectStatusOptions(config.status), config.status || defaultProjectStatus, null)}
    ${field('priority', 'Priority', priorityNames.map((name, id) => ({ id, name })), config.priority ?? 0, null)}</div>
    ${textArea('milestones', 'Milestones (one per line)', config.milestones?.join('\n') || '', 2020)}`, 'Save template', item?.id);
  editing.teamId = team?.id ?? null;
  editing.version = item?.version;
}

function readMilestoneNames(value) {
  return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

async function submitProjectTemplate(form) {
  const { id, teamId, version } = editing;
  const fields = Object.fromEntries(new FormData(form));
  await updateSettingsResource(`project-templates${id ? `/${id}` : ''}`, id ? 'PATCH' : 'POST', {
    ...fields, team_id: teamId, version, priority: Number(fields.priority), milestones: readMilestoneNames(fields.milestones),
  }, result => `[data-action="edit-project-template"][data-id="${result.id}"]`);
  toast('Project template saved');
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

function templateEditor(team, template, duplicate = false, draft = false) {
  const config = template?.config || {};
  const editingTemplate = template && !duplicate && !draft;
  const name = duplicate ? duplicateTemplateName(template) : template?.name;
  const labels = data.labels.filter(label => !label.archived_at && (!label.team_id || label.team_id === team?.id));
  const pendingEstimate = team?.estimate_enabled ? field('estimate', 'Estimate', estimateOptions(team), config.estimate ?? '', 'Keep issue default') : '';
  openForm(duplicate ? 'Duplicate issue template' : editingTemplate ? 'Edit issue template' : 'New issue template', 'issue-template', `
    ${editingTemplate ? `<p class="form-context">${escape(team?.name || data.workspace.name)}</p>` : field('template_scope', 'Location', data.teams.filter(item => !item.retired_at), team?.id || '', 'Workspace')}
    ${draft ? '<p class="form-context" role="status">Location changed. Team defaults were cleared. Review properties before saving.</p>' : ''}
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

function labelForm(team, label, projects) {
  const groups = projects ? data.projectLabelGroups.filter(group => group.team_id === (team?.id ?? null) && (!group.archived_at || group.id === label?.group_id)) : [];
  openForm(`${label ? 'Edit' : 'Add'} ${projects ? 'project ' : ''}label`, 'label', `<p class="form-context">${escape(team?.name || data.workspace.name)}</p>
    ${input('name', 'Name', label?.name, 'text', 'required maxlength="60" autofocus')}
    ${groups.length ? field('group_id', 'Group', groups, label?.group_id, 'No group') : ''}
    ${field('color', 'Color', workflowColors.filter(color => !['default', 'gray'].includes(color.id)), label?.color ?? 'blue', null)}
    ${textArea('description', 'Description (optional)', label?.description, 240)}`, label ? 'Save label' : 'Add label', label?.id);
  editing.teamId = team?.id ?? null;
  editing.catalog = projects ? 'project-labels' : 'labels';
}

function projectLabelGroupForm(team, group) {
  openForm(group ? 'Edit project label group' : 'New project label group', 'project-label-group', `<p class="form-context">${escape(team?.name || data.workspace.name)}</p>
    ${input('name', 'Name', group?.name, 'text', 'required maxlength="60" autofocus')}
    ${field('selection_mode', 'Selection', [{ id: 'single', name: 'Single select' }, { id: 'multiple', name: 'Multi-select' }], group?.selection_mode || 'single', null)}`,
  group ? 'Save group' : 'Create group', group?.id);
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
  const zones = [...new Set(['UTC', team.cycle_timezone, Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...(Intl.supportedValuesOf?.('timeZone') || [])])].filter(Boolean);
  const modes = [{ id: 'enabled', name: 'Generate automatically' }, { id: 'paused', name: 'Pause generation' },
    { id: 'disabled', name: 'Turn off generation' }];
  const weekdays = [{ id: '', name: 'Follow the previous cycle' },
    ...['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((name, index) => ({ id: index + 1, name }))];
  const mode = team.duration_weeks ? team.schedule_paused ? 'paused' : 'enabled' : 'disabled';
  openForm('Cycle settings', 'rollover-settings', `<p class="form-context">${escape(team.name)}</p>
    ${input('timezone', 'Cycle time zone', team.cycle_timezone || 'UTC', 'text', 'required maxlength="100" list="cycle-timezones"')}
    <datalist id="cycle-timezones">${zones.map(zone => `<option value="${escape(zone)}"></option>`).join('')}</datalist>
    <p class="field-hint">Changes apply to open and upcoming cycles. Past cycles keep their original time zone.</p>
    ${field('schedule_mode', 'Automatic generation', modes, mode, null)}
    <p class="field-hint">Pausing saves the schedule for later. Turning it off clears the schedule. Both keep existing cycles and issue assignments.</p>
    <fieldset class="cycle-schedule-fields" ${mode === 'disabled' ? 'disabled' : ''}><legend>Schedule</legend><div class="form-grid">
      ${field('start_weekday', 'Start weekday', weekdays, team.start_weekday ?? '', null)}
      ${input('duration_weeks', 'Duration (weeks)', team.duration_weeks ?? 2, 'number', 'min="1" max="8" required')}
      ${input('cooldown_weeks', 'Break between cycles (weeks)', team.cooldown_weeks ?? 0, 'number', 'min="0" max="4" required')}
      ${input('upcoming_count', 'Upcoming cycles', team.upcoming_count ?? 2, 'number', 'min="1" max="15" required')}</div>
      <p class="field-hint">New cycles start on the chosen weekday after the previous cycle and any break. Resuming fills future slots without creating cycles for the pause.</p></fieldset>
    <label class="setting-check"><input type="checkbox" name="enabled" ${team.rollover_enabled ? 'checked' : ''}> Carry active issues into the next cycle</label>
    <p class="field-hint">Rollover runs after the previous cycle ends and the next cycle starts. It applies to cycles ending on or after the local date you enable it.</p>
    <button type="button" class="button compact" data-action="preview-cycle-schedule">Preview generation</button>
    <div class="cycle-schedule-preview" role="status" aria-live="polite"></div>`, 'Save cycle settings', team.id);
  const form = formDialog.querySelector('form');
  form.addEventListener('input', () => {
    form.querySelector('.cycle-schedule-fields').disabled = form.elements.schedule_mode.value === 'disabled';
    form.querySelector('.cycle-schedule-preview').replaceChildren();
  });
}

function cycleScheduleInput(values) {
  const mode = values.get('schedule_mode');
  const start = values.get('start_weekday');
  const schedule = mode === 'disabled' ? null : {
    duration_weeks: Number(values.get('duration_weeks')), cooldown_weeks: Number(values.get('cooldown_weeks')),
    upcoming_count: Number(values.get('upcoming_count')), start_weekday: start ? Number(start) : null, paused: mode === 'paused',
  };
  return { enabled: values.has('enabled'), schedule, timezone: values.get('timezone') };
}

async function previewCycleGeneration(form) {
  const body = cycleScheduleInput(new FormData(form));
  const preview = await api(`/api/settings/teams/${editing.id}/rollover/preview`, 'POST', body);
  if (!form.isConnected || JSON.stringify(body) !== JSON.stringify(cycleScheduleInput(new FormData(form)))) return;
  const rows = preview.dates.slice(0, 6);
  form.querySelector('.cycle-schedule-preview').innerHTML = `<p>${preview.upcoming} upcoming ${preview.upcoming === 1 ? 'cycle' : 'cycles'} already scheduled.
    ${preview.status === 'disabled' ? 'Automatic generation will be off.' : preview.status === 'paused' ? 'Automatic generation will stay paused.'
      : preview.dates.length ? `${preview.dates.length} ${preview.dates.length === 1 ? 'cycle is' : 'cycles are'} ready to generate.` : 'No cycles are ready to generate.'}</p>
    ${rows.length ? `<ul>${rows.map(row => `<li><strong>${escape(row.name)}</strong><span>${row.start_date} – ${row.end_date}</span></li>`).join('')}</ul>` : ''}
    ${preview.dates.length > rows.length ? `<p>Showing the first ${rows.length} cycles.</p>` : ''}`;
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
  const editable = canEditResourceLinks(kind, item);
  if (!editable || resource && item.id !== resource[kind + '_id']) return;
  const version = resource ? `<input type="hidden" name="if_updated_at" value="${escape(resource.updated_at)}">` : '';
  const title = remove ? `Remove ${kind} link` : resource ? `Edit ${kind} link` : `Add ${kind} link`;
  openForm(title, 'resource-link',
    `<p class="form-context">${escape(kind === 'issue' ? item.identifier : item.name)}</p>${version}${remove ? `<p>Remove “${escape(resource.name)}”?</p>` : `
    ${input('url', 'URL', resource?.url, 'url', 'required maxlength="2048" autofocus placeholder="https://"')}
    ${input('name', 'Title (optional)', resource?.name, 'text', 'maxlength="100"')}`}`,
    remove ? 'Remove link' : resource ? 'Save link' : 'Add link', resource?.id);
  Object.assign(editing, { resourceKind: kind, parentId: item.id, remove });
}

function homeResourcePath(teamId, id) {
  return `/api/home${teamId ? `/teams/${teamId}` : ''}/resources${id ? `/${id}` : ''}`;
}

function homeLayoutRows(teamId, order, hidden) {
  const names = homeSections(teamId);
  return order.map((id, index) => `<li data-home-layout-section="${id}">
    <label><input type="checkbox" name="shown" value="${id}" ${hidden.includes(id) ? '' : 'checked'}> ${names[id]}</label>
    <div class="settings-actions">${[['earlier', index === 0], ['later', index === order.length - 1]].map(([direction, disabled]) =>
      `<button type="button" class="button compact" data-action="move-home-section" data-direction="${direction}" ${disabled ? 'disabled' : ''}
        aria-label="Move ${names[id]} ${direction}">${direction === 'earlier' ? '↑' : '↓'}</button>`).join('')}</div></li>`).join('');
}

function homeLayoutForm(team) {
  if (!canManageHome(team)) return;
  const teamId = team?.id ?? null;
  const layout = homeLayoutFor(teamId);
  openForm('Customize Home', 'home-layout', `<p class="form-context">${escape(team?.name || data.workspace.name)}</p>
    ${input('title', 'Welcome title', layout.title, 'text', 'maxlength="100" autofocus')}
    ${textArea('message', 'Welcome message', layout.message, 1200)}
    ${team ? '' : field('landing', 'Default landing page', [{ id: 'issues', name: 'All issues' }, { id: 'home', name: 'Workspace Home' }], layout.landing, null)}
    <fieldset class="home-layout-sections"><legend>Sections</legend><ol class="settings-list">${homeLayoutRows(teamId, layout.order, layout.hidden)}</ol></fieldset>
    <button type="button" class="button compact home-layout-reset" data-action="reset-home-layout">Restore defaults</button>`, 'Save layout');
  Object.assign(editing, { teamId, version: layout.version, order: [...layout.order] });
}

function moveHomeSection(control) {
  const form = control.form;
  const section = control.closest('[data-home-layout-section]').dataset.homeLayoutSection;
  const { teamId, order } = editing;
  const shown = new Set(new FormData(form).getAll('shown'));
  const position = order.indexOf(section);
  const destination = position + (control.dataset.direction === 'earlier' ? -1 : 1);
  if (destination < 0 || destination >= order.length) return;
  [order[position], order[destination]] = [order[destination], order[position]];
  form.querySelector('.home-layout-sections ol').innerHTML = homeLayoutRows(teamId, order, order.filter(id => !shown.has(id)));
  const row = form.querySelector(`[data-home-layout-section="${CSS.escape(section)}"]`);
  (row.querySelector(`[data-direction="${control.dataset.direction}"]:not([disabled])`) || row.querySelector('input')).focus();
}

function resetHomeLayout(form) {
  const { teamId } = editing;
  const defaults = defaultHomeLayout(teamId);
  const { elements } = form;
  elements.title.value = defaults.title;
  elements.message.value = defaults.message;
  if (elements.landing) elements.landing.value = defaults.landing;
  editing.order = defaults.order;
  form.querySelector('.home-layout-sections ol').innerHTML = homeLayoutRows(teamId, defaults.order, defaults.hidden);
}

async function submitHomeLayout(form) {
  const { teamId, order, version } = editing;
  const values = new FormData(form);
  const shown = new Set(values.getAll('shown'));
  await api(`/api/home${teamId ? `/teams/${teamId}` : ''}/layout`, 'PATCH', {
    version, title: values.get('title'), message: values.get('message'), order, hidden: order.filter(section => !shown.has(section)),
    ...(teamId ? {} : { landing: values.get('landing') }),
  });
  formDialog.close();
  await refreshQueueState();
  main.querySelector('[data-action="edit-home-layout"]')?.focus({ preventScroll: true });
  toast('Home layout saved');
}

function homeResourceForm(resource, remove = false) {
  const { page, item } = context();
  const team = page === 'team' ? item : null;
  if (!canManageHome(team) || resource && resource.team_id !== (team?.id ?? null)) return;
  const name = resource?.name || get('issues', resource?.issue_id)?.title || get('projects', resource?.project_id)?.name || get('documents', resource?.document_id)?.title || resource?.url;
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
    const scopedProjects = new Set(team ? data.projectTeams.filter(link => link.team_id === team.id).map(link => link.project_id) : []);
    const documents = data.documents.filter(doc => doc.published_at && !doc.effectively_archived && (!team || doc.scope_kind === 'workspace'
      || doc.scope_kind === 'team' && doc.scope_id === team.id || doc.scope_kind === 'project' && scopedProjects.has(doc.scope_id)
      || doc.scope_kind === 'initiative' && get('initiatives', doc.scope_id)?.team_id === team.id))
      .map(doc => ({ id: doc.id, name: `${doc.title} · ${documentScopeName(data, doc)}` }));
    const kinds = [{ id: 'link', name: 'Link' }, { id: 'issue', name: 'Issue' }, { id: 'project', name: 'Project' }, { id: 'document', name: 'Document' }];
    openForm('Add resource', 'home-resource', `<p class="form-context">${scopeName}</p>
      ${field('kind', 'Resource type', kinds, 'link', null)}
      <fieldset class="home-resource-fields" data-home-kind="link">${linkFields}</fieldset>
      <fieldset class="home-resource-fields" data-home-kind="issue" disabled hidden>${field('target_id', 'Issue', issues, '', 'Choose an issue', true)}</fieldset>
      <fieldset class="home-resource-fields" data-home-kind="project" disabled hidden>${field('target_id', 'Project', projects, '', 'Choose a project', true)}</fieldset>
      <fieldset class="home-resource-fields" data-home-kind="document" disabled hidden>${field('target_id', 'Document', documents, '', documents.length ? 'Choose a document' : 'No available documents', true)}</fieldset>
      <label class="setting-check"><input type="checkbox" name="pinned" checked> Pin on Home</label>`, 'Add resource');
    formDialog.querySelector('[name="kind"]').focus();
  }
  editing.teamId = team?.id ?? null;
  editing.homeResourceDocument = resource?.document_id;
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
  const result = await api(`/api/${resourceKind}s/${parentId}/resources${id ? `/${id}` : ''}`,
    remove ? 'DELETE' : id ? 'PATCH' : 'POST', Object.fromEntries(new FormData(form)));
  formDialog.close();
  await refreshQueueState();
  focusResourceLink(resourceKind, parentId, remove ? undefined : result.id);
  toast(remove ? 'Link removed' : 'Link saved');
}

function focusResourceLink(kind, parentId, id) {
  const current = context();
  if (kind === 'issue' ? openedIssue()?.id !== parentId : current.page !== `${kind}s` || current.id !== parentId) return;
  const root = kind === 'issue' ? issueDialog : main;
  (root.querySelector(`[popovertarget="resource-link-menu-${CSS.escape(id || '')}"]`)
    || root.querySelector(`[data-action="add-${kind}-resource"]`))?.focus({ preventScroll: true });
}

function projectDocumentLinkForm(project, document) {
  if (!project?.can_edit) return;
  if (document) {
    openForm('Unlink document', 'unlink-project-document', `<p>Remove “${escape(document.title)}” from this project’s resources?</p>`, 'Unlink document', project.id);
    editing.documentId = document.id;
    return;
  }
  const linked = new Set(data.projectDocumentLinks.filter(link => link.project_id === project.id).map(link => link.document_id));
  const candidates = data.documents.filter(item => item.published_at && !item.effectively_archived && !linked.has(item.id)
    && (item.scope_kind !== 'project' || item.scope_id !== project.id));
  openForm('Link existing document', 'link-project-document', `<p class="form-context">${escape(project.name)}</p>
    ${candidates.length ? `${input('project_document_query', 'Search documents', '', 'search', 'maxlength="160" autofocus')}
      <fieldset class="checklist project-document-picker"><legend>Choose a document</legend><div>${candidates.map(item =>
        `<label><input type="radio" required name="document_id" value="${escape(item.id)}"><span>${escape(item.title)} <small>· ${escape(documentScopeName(data, item))}</small></span></label>`).join('')}</div></fieldset>
      <p id="project-document-empty" class="muted" hidden>No matching documents.</p>` : '<p>No documents are available to link.</p>'}
    <p class="field-hint">People need access to the document to see and open this link.</p>`, 'Link document', project.id);
  if (!candidates.length) formDialog.querySelector('[type=submit]').disabled = true;
}

async function submitProjectDocumentLink(form) {
  const { id, kind, documentId } = editing;
  const remove = kind === 'unlink-project-document';
  const document = remove ? documentId : form.elements.document_id?.value;
  if (!document) return;
  await api(`/api/projects/${id}/documents/${document}`, remove ? 'DELETE' : 'PUT', {});
  formDialog.close();
  await refreshQueueState();
  if (context().page === 'projects' && context().id === id) {
    const row = !remove && main.querySelector(`[data-project-document="${CSS.escape(document)}"] a`);
    (row || main.querySelector('[data-action="link-project-document"]'))?.focus({ preventScroll: true });
  }
  toast(remove ? 'Document unlinked' : 'Document linked');
}

function projectFileForm(project, action, file) {
  if (action !== 'preview-project-file' && !project?.can_edit) return;
  if (action === 'preview-project-file') {
    if (!file?.preview_type) return;
    const path = attachmentPath(file.id);
    openForm('File preview', action, `<figure class="project-file-preview"><img src="${path}" alt="${escape(file.name)}">
      <figcaption>${escape(file.name)}</figcaption></figure>`, 'Done', project.id);
    formDialog.querySelector('.form-footer').innerHTML = `<a class="button" href="${path}?download">Download file</a>
      <button type="button" class="button primary" data-action="close-form">Done</button>`;
    formDialog.querySelector('[data-action="close-form"]').focus();
  } else if (action === 'remove-project-file') {
    openForm('Remove file', action, `<p>Remove “${escape(file.name)}” from this project?</p>`, 'Remove file', project.id);
  } else {
    openForm('Upload project file', action, `<p class="form-context">${escape(project.name)}</p>
      ${input('file', 'File', '', 'file', 'required autofocus')}<p class="field-hint">Up to 10 MB.</p>`, 'Upload file', project.id);
  }
  editing.fileId = file?.id;
}

async function submitProjectFile(form) {
  const { id, kind, fileId } = editing;
  const path = `/api/projects/${id}/files`;
  const remove = kind === 'remove-project-file';
  const result = remove ? await api(`${path}/${fileId}`, 'DELETE', {}) : await uploadFile(form.elements.file.files[0], path);
  formDialog.close();
  await refreshQueueState();
  if (context().page === 'projects' && context().id === id) {
    const row = !remove && main.querySelector(`[data-project-file="${CSS.escape(result.id)}"]`);
    (row?.querySelector('button, a') || main.querySelector('[data-action="upload-project-file"]'))?.focus({ preventScroll: true });
  }
  toast(remove ? 'File removed' : 'File uploaded');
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

function focusMilestone(projectId, id) {
  if (context().id !== projectId) return;
  (main.querySelector(`[popovertarget="milestone-menu-${CSS.escape(id || '')}"]`)
    || main.querySelector(`[data-milestone-id="${CSS.escape(id || '')}"] .milestone-name a`)
    || main.querySelector('[data-action="new-milestone"]'))?.focus({ preventScroll: true });
}

async function reorderMilestone(project, id, direction) {
  const expected = milestonesFor(project.id).map(milestone => milestone.id);
  try {
    await api(`/api/projects/${project.id}/milestones/order`, 'PATCH', { id, direction, expected });
    await refreshQueueState();
  } catch (error) {
    if (error.status === 409 || error.status === 404) await refreshQueueState();
    throw error;
  } finally {
    focusMilestone(project.id, id);
  }
}

async function submitMilestone(form) {
  const { kind, id } = editing;
  const project = context().item;
  const path = `/api/projects/${project.id}/milestones${id ? `/${id}` : ''}`;
  let saved;
  if (kind === 'remove-milestone') {
    await api(path, 'DELETE', {});
    if (filters.milestone === id) {
      delete filters.milestone;
      replaceRouteParameter('milestone');
    }
  } else {
    saved = await api(path, id ? 'PATCH' : 'POST', Object.fromEntries(new FormData(form)));
  }
  formDialog.close();
  await refreshQueueState();
  focusMilestone(project.id, saved?.id);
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
  if (!issue || issueReadOnly(issue) || !awaitingTriage(issue) || !get('teams', issue.team_id)?.can_triage) return;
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
  if (!issue || issueReadOnly(issue)) return;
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
  if (!issue || issueReadOnly(issue) || awaitingTriage(issue)) return;
  document.querySelector('#issue-actions:popover-open')?.hidePopover();
  const title = remove ? 'Remove duplicate link' : issue.is_duplicate ? 'Change original issue' : 'Mark as duplicate';
  const fields = remove
    ? '<p>The issue will return to its previous status if that status is available.</p>'
    : duplicatePicker();
  openForm(title, 'issue-duplicate', `<p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>${fields}`, title, issue.id);
  editing.version = issue.updated_at;
  if (!remove) updateRelationPicker('');
}

function issueMergeForm(issue) {
  if (!issue || issueReadOnly(issue) || awaitingTriage(issue) || issue.is_duplicate || data.role === 'guest') return;
  openForm('Merge into issue', 'issue-merge', `<p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>
    ${issuePicker('merge_target_id', 'Destination issue')}<div class="issue-picker-preview" hidden></div>
    <div class="issue-merge-review" role="status"></div>`, 'Review merge', issue.id);
  editing.mergeTeam = issue.team_id;
  updateRelationPicker('');
}

async function submitIssueMerge(form) {
  const source = editing.id;
  const target = form.elements.merge_target_id.value;
  const path = `/api/issues/${source}/merge`;
  if (editing.mergeReview?.target === target) {
    try {
      const result = await api(path, 'POST', { target_id: target, review: editing.mergeReview.review });
      formDialog.close();
      await refreshQueueState();
      const merged = get('issues', result.id);
      if (merged) location.hash = issueLink(merged);
      toast(`Merged into ${result.identifier}`);
    } catch (error) {
      if (error.status === 409 || error.status === 404) clearIssueMergeReview(form);
      throw error;
    }
    return;
  }
  const review = await api(`${path}/preview`, 'POST', { target_id: target });
  if (!form.isConnected || form.elements.merge_target_id.value !== target) return;
  editing.mergeReview = { target, review };
  const summary = form.querySelector('.issue-merge-review');
  summary.innerHTML = `<p>Copy ${review.files.length} ${review.files.length === 1 ? 'attachment' : 'attachments'} and ${review.links.length} ${review.links.length === 1 ? 'link' : 'links'} to the destination.</p>
    ${review.files.length || review.links.length ? `<ul>${[...review.files, ...review.links].map(item => `<li>${escape(item.name)}</li>`).join('')}</ul>` : ''}
    <p>The source becomes a duplicate and keeps its discussion. Requests tracking the source follow the destination. Copies stay on the destination if you later remove the duplicate link.</p>`;
  form.querySelector('[type="submit"]').textContent = 'Merge issues';
}

function clearIssueMergeReview(form) {
  editing.mergeReview = undefined;
  form.querySelector('.issue-merge-review').replaceChildren();
  form.querySelector('[type="submit"]').textContent = 'Review merge';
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
  if (!issue || issueReadOnly(issue)) return;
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
  const merge = picker.name === 'merge_target_id';
  const duplicate = picker.name === 'duplicate_of_id' || merge;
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
    && (!merge || issue.team_id === editing.mergeTeam && !awaitingTriage(issue))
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
  if (merge && editing.mergeReview?.target !== picker.value) clearIssueMergeReview(picker.form);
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
  if (!issue || issueReadOnly(issue) || data.role === 'guest') return;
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
  if (!issues.length || data.role === 'guest' || issues.some(issueReadOnly)) return [];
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

function bulkMilestoneField(project) {
  return field('milestone_id', 'Milestone', [{ id: 'none', name: 'Clear milestone' }, ...milestonesFor(project)], '', 'Keep current');
}

function editSelectedIssuesForm() {
  const issues = shownIssues().filter(issue => selection.has(issue.id));
  if (!issues.length || issues.some(issueReadOnly)) return;
  if (issues.length > 500) return toast('Select up to 500 issues.');
  const teams = [...new Set(issues.map(issue => issue.team_id))];
  const projects = projectsFor(teams[0]).filter(project => teams.every(team => data.projectTeams.some(link => link.team_id === team && link.project_id === project.id)));
  const project = issues.every(issue => issue.project_id === issues[0].project_id) ? projects.find(item => item.id === issues[0].project_id)?.id : null;
  const scales = teams.map(id => estimateOptions(get('teams', id)));
  const estimates = scales[0].filter(option => scales.every(scale => scale.some(item => item.id === option.id)));
  const commonEstimates = estimates.map(option => ({ ...option, name: scales.every(scale => scale.some(item => item.id === option.id && item.name === option.name)) ? option.name : pointLabel(option.id) }));
  const add = data.labels.filter(label => !label.archived_at && (!label.team_id || teams.every(team => team === label.team_id)));
  const issueIds = new Set(issues.map(issue => issue.id));
  const assigned = new Set(data.issueLabels.filter(link => issueIds.has(link.issue_id)).map(link => link.label_id));
  const remove = data.labels.filter(label => assigned.has(label.id));
  const labelChoices = labels => labels.map(label => ({ ...label, name: label.team_id ? `${label.name} · ${get('teams', label.team_id).code}` : label.name }));
  openForm('Edit selected issues', 'edit-selected-issues', `<p class="form-context">${issues.length === 1 ? escape(issues[0].identifier) : `${issues.length} selected issues`}</p>
    <div class="form-grid">
      ${field('project_id', 'Project', [{ id: 'none', name: 'Clear project' }, ...projects], '', 'Keep current')}
      <div data-bulk-milestones>${bulkMilestoneField(project)}</div>
      ${commonEstimates.length || issues.some(issue => issue.estimate !== null) ? field('estimate', 'Estimate', [{ id: 'none', name: 'Clear estimate' }, ...commonEstimates], '', 'Keep current') : ''}
      ${field('due_action', 'Due date', [{ id: 'set', name: 'Set due date' }, { id: 'none', name: 'Clear due date' }], '', 'Keep current')}
      <div data-bulk-due-date hidden>${input('due_date', 'New due date', '', 'date', 'disabled')}</div>
    </div>
    ${add.length ? checklist('add_labels', 'Add labels', labelChoices(add), []) : ''}
    ${remove.length ? checklist('remove_labels', 'Remove labels', labelChoices(remove), []) : ''}`, 'Apply changes',
    issues.map(({ id, updated_at }) => ({ id, updated_at })));
  editing.commonProject = project;
  formDialog.querySelector('[name="project_id"]').focus();
}

async function submitSelectedIssueProperties(form) {
  const values = new FormData(form);
  const value = {};
  for (const key of ['project_id', 'milestone_id', 'estimate']) {
    const next = values.get(key);
    if (next) value[key] = next === 'none' ? null : key === 'estimate' ? Number(next) : next;
  }
  const due = values.get('due_action');
  if (due) value.due_date = due === 'none' ? null : values.get('due_date');
  for (const key of ['add_labels', 'remove_labels']) {
    const labels = values.getAll(key);
    if (labels.length) value[key] = labels;
  }
  if (!Object.keys(value).length) throw new Error('Choose at least one change.');
  const result = await api('/api/issues/bulk', 'PATCH', issueBulkUpdate(editing.id, 'properties', value));
  selection.clear();
  selectionAnchor = rangeBase = undefined;
  formDialog.close();
  await refreshQueueState();
  main.querySelector('[data-action="find-in-view"]')?.focus({ preventScroll: true });
  toast(result.count ? `Updated ${result.count} ${result.count === 1 ? 'issue' : 'issues'}` : 'No changes needed');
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

function selectedIssueLifecycleForm(deleted) {
  const issues = deleted ? shownIssues().filter(issue => selection.has(issue.id))
    : data.deletedIssues.filter(issue => deletedIssueSelection.has(issue.id));
  if (data.role === 'guest' || !issues.length || issues.some(issueInRetiredTeam)) return;
  if (issues.length > 500) return toast('Select up to 500 issues.');
  const verb = deleted ? 'Delete' : 'Recover';
  const noun = issues.length === 1 ? 'issue' : 'issues';
  const visible = new Set(visibleIssueLinks().map(link => link.dataset.issueLink));
  const collapsed = deleted ? issues.filter(issue => !visible.has(issue.id)).length : 0;
  openForm(`${verb} selected issues`, 'selected-issue-lifecycle', `<p>${verb} ${issues.length} ${noun}?${collapsed ? ` ${collapsed} selected ${collapsed === 1 ? 'issue is' : 'issues are'} in collapsed groups.` : ''}</p>
    <ul class="issue-lifecycle-review">${issues.slice(0, 8).map(issue => `<li><span class="issue-id">${escape(issue.identifier)}</span> ${escape(issue.title)}</li>`).join('')}</ul>
    ${issues.length > 8 ? `<p class="muted">${issues.length - 8} more selected</p>` : ''}
    ${deleted ? '<p class="muted">You can recover these issues from Recently deleted for 30 days.</p>' : ''}`, `${verb} ${noun}`,
    issues.map(({ id, updated_at }) => ({ id, updated_at })));
  editing.deleted = deleted;
  formDialog.querySelector('.form-footer [data-action="close-form"]').focus();
}

async function changeSelectedIssuesDeleted(issues, deleted) {
  const result = await api('/api/issues/bulk-deleted', 'PATCH', { issues, deleted });
  for (const issue of result.issues) {
    selection.delete(issue.id);
    deletedIssueSelection.delete(issue.id);
  }
  if (deleted) selectionAnchor = rangeBase = undefined;
  await refreshQueueState();
  const count = result.issues.length;
  toast(`${count} ${count === 1 ? 'issue' : 'issues'} ${deleted ? 'deleted' : 'recovered'}`, deleted ? () => changeSelectedIssuesDeleted(result.issues, false) : undefined);
}

async function submitSelectedIssueLifecycle() {
  const { id, deleted } = editing;
  await changeSelectedIssuesDeleted(id, deleted);
  formDialog.close();
  const focus = deleted ? visibleIssueLinks()[0] || main.querySelector('[data-action="find-in-view"]')
    : main.querySelector('#select-deleted-issues, [data-archive-team]');
  (focus || main).focus({ preventScroll: true });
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
    await api(`/api/settings/teams/${id}/rollover`, 'PATCH', cycleScheduleInput(values));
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
  } else if (kind === 'team-hierarchy') {
    await api(`/api/settings/teams/${id}/hierarchy`, 'PATCH', { parent_id: values.get('parent_id') || null, if_parent_id: editing.parentId });
    await refreshSettings();
    await refreshQueueState();
    formDialog.close();
    main.querySelector(`[data-action="team-hierarchy"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    toast('Team hierarchy saved');
  }
}

function workspaceMemberRoleForm(member) {
  const next = member.role === 'guest' ? 'member' : 'guest';
  openForm('Change workspace role', 'workspace-member-role', `<p class="form-context">${escape(member.name)}</p>
    <p>Current role · ${roleNames[member.role]}</p>
    <p>New role · ${roleNames[next]}</p>
    <p class="field-hint">${next === 'guest' ? 'Guests see only teams they belong to. Existing team memberships are kept.' : 'Members gain access to teams visible to the workspace.'}</p>
    <div data-member-role-impact hidden></div>`, 'Review change', member.id);
  Object.assign(editing, { role: next, version: member.role_version });
}

function workspaceMemberAccessForm(member) {
  const deactivated = !member.deactivated_at;
  openForm(deactivated ? 'Deactivate member' : 'Reactivate member', 'workspace-member-access', `<p class="form-context">${escape(member.name)}</p>
    <p>${deactivated ? 'This person will be signed out and lose access. Their issue and comment history and team memberships are kept.'
      : 'This person can sign in again with their existing role and team memberships.'}</p>
    <div data-member-role-impact hidden></div>`, 'Review change', member.id);
  Object.assign(editing, { deactivated, version: member.role_version });
}

async function submitWorkspaceMemberChange(form) {
  const edit = editing;
  const { id, role, deactivated, version, reviewed } = edit;
  const roleChange = edit.kind === 'workspace-member-role';
  const body = roleChange ? { role, version } : { deactivated, version };
  const path = `/api/settings/members/${encodeURIComponent(id)}/${roleChange ? 'role' : 'access'}`;
  if (!reviewed) {
    const impact = await api(path + '/preview', 'POST', body);
    if (editing !== edit || !formDialog.open) return;
    edit.reviewed = impact;
    const panel = form.querySelector('[data-member-role-impact]');
    const teamList = (teams, title) => teams.length
      ? `<p>${title}</p><ul>${teams.map(team => `<li>${escape(team.name)}</li>`).join('')}</ul>` : '';
    panel.hidden = false;
    panel.innerHTML = `<h3 tabindex="-1">Review access changes</h3>
      ${roleChange ? teamList(impact.lost, 'Loses team access') + teamList(impact.gained, 'Gains team access')
        + (impact.lost.length || impact.gained.length ? '' : '<p>Team access stays the same.</p>') : ''}
      ${teamList(impact.ownerships || [], 'Team owner roles revoked')}
      ${impact.issues ? `<p>${impact.issues} ${impact.issues === 1 ? 'issue will be' : 'issues will be'} unassigned.</p>` : ''}`;
    form.querySelector('[type=submit]').textContent = roleChange ? 'Confirm role change' : deactivated ? 'Deactivate member' : 'Reactivate member';
    panel.querySelector('h3').focus();
    return;
  }
  try {
    await api(path, 'PATCH', { ...body, reviewed });
  } catch (error) {
    if (error.status === 409 && editing === edit && formDialog.open) {
      delete edit.reviewed;
      form.querySelector('[data-member-role-impact]').hidden = true;
      form.querySelector('[type=submit]').textContent = 'Review change';
    }
    throw error;
  }
  formDialog.close();
  await refreshSettings();
  main.querySelector(`[data-action="${edit.kind}"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  toast(roleChange ? 'Workspace role updated' : deactivated ? 'Member deactivated' : 'Member reactivated');
}

const searchEntities = { issues: 'Issues', projects: 'Projects', initiatives: 'Initiatives', documents: 'Documents', cycles: 'Cycles', views: 'Saved views', teams: 'Teams' };

function search(mode = 'search') {
  if (searchDialog.open && searchDialog.dataset.mode === mode) return;
  if (!searchDialog.open) {
    const trigger = document.activeElement;
    const issueLink = trigger.closest('[data-issue-link]');
    searchDialog.dataset.originIssue = issueLink?.dataset.issueLink || previewId || '';
    const action = trigger.dataset.action;
    searchFocusOrigin = {
      route: location.hash, trigger,
      selector: issueLink ? `[data-issue-link="${CSS.escape(issueLink.dataset.issueLink)}"]`
        : trigger.id ? `#${CSS.escape(trigger.id)}`
          : action ? `[data-action="${CSS.escape(action)}"]${trigger.dataset.id ? `[data-id="${CSS.escape(trigger.dataset.id)}"]` : ''}` : null,
    };
  }
  searchDialog.dataset.mode = mode;
  const commands = mode === 'commands';
  searchDialog.setAttribute('aria-label', commands ? 'Command menu' : mode === 'help' ? 'Keyboard shortcuts' : 'Search the workspace');
  const close = '<button class="icon-button" data-action="close-search" aria-label="Close dialog">×</button>';
  if (mode === 'help') {
    clearTimeout(documentSearchTimer);
    searchDialog.innerHTML = `<div class="search-head"><h2>Keyboard shortcuts</h2>${close}</div>${shortcutHelp()}<footer class="search-footer"><button type="button" class="button compact" data-action="open-command-menu">Command menu</button></footer>`;
    if (!searchDialog.open) searchDialog.showModal();
    searchDialog.querySelector('[data-action="close-search"]').focus();
    return;
  }
  searchDialog.innerHTML = `<div class="search-head"><span class="search-icon" aria-hidden="true"></span><input id="workspace-search" type="search" placeholder="${commands ? 'Find a command…' : 'Search the workspace…'}" aria-label="${commands ? 'Find a command' : 'Search the workspace'}" autofocus maxlength="160">${close}</div>
    ${commands ? '' : `
    <div class="search-filters"><select id="search-entity" aria-label="Result type">${placeholder('All types', [...Object.entries(searchEntities).map(([id, name]) => ({ id, name })), { id: 'commands', name: 'Commands' }])}</select>
    <select id="search-team" aria-label="Search team">${placeholder('All teams', data.teams)}</select>
    <button type="button" class="button compact" popovertarget="workspace-search-syntax">Syntax</button>
    <div id="workspace-search-syntax" popover><p><code>type:issue team:PRD is:open</code></p>
    <p>Use <code>status:</code>, <code>assignee:</code>, <code>label:</code>, or <code>project:</code> for issues. Quote names with spaces and use a minus sign to exclude a value.</p></div></div>`}
    <div class="search-results" id="search-results"></div><footer class="search-footer">${hint('Up and down arrows', '↑ ↓')} Navigate ${hint('Enter', 'Enter')} Open
    <button type="button" class="text-button" data-action="${commands ? 'open-global-search' : 'open-command-menu'}">${commands ? 'Search' : 'Commands'}</button>
    <button type="button" class="text-button" data-action="shortcut-help">Shortcuts</button></footer>`;
  searchResults('');
  if (!searchDialog.open) searchDialog.showModal();
  searchDialog.querySelector('#workspace-search').focus();
}

function restoreSearchFocus(origin) {
  if (!origin || location.hash !== origin.route || searchDialog.open || formDialog.open) return;
  const focused = document.activeElement;
  if (focused !== document.body && focused !== document.documentElement && !searchDialog.contains(focused)) return;
  const root = issueDialog.open ? issueDialog : document;
  const firstVisible = selector => [...root.querySelectorAll(selector)].find(item => item.getClientRects().length && !item.disabled);
  const original = origin.trigger.isConnected && root.contains(origin.trigger) && origin.trigger.getClientRects().length && !origin.trigger.disabled ? origin.trigger : null;
  (original || (origin.selector && firstVisible(origin.selector)) || firstVisible(issueDialog.open ? '#issue-title' : '[data-action="search"]'))?.focus({ preventScroll: true });
}

const platformShortcut = keys => `${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} ${keys}`;

function workspaceCommands() {
  const row = get('issues', searchDialog.dataset.originIssue);
  const issue = issueDialog.open ? openedIssue() : null;
  const project = context().page === 'projects' && context().item;
  const click = (root, selector) => () => root.querySelector(selector)?.click();
  const control = (key, label, root, selector, shortcut, unavailable) => ({ key, label, shortcut,
    run: root.querySelector(selector) ? click(root, selector) : null, unavailable });
  const navigate = [
    ['Inbox', 'inbox'], ['All issues', 'issues'], ['My issues', 'mine'], ['Home', 'home'],
    ['Projects', 'projects'], ['Documents', 'documents'], ['Cycles', 'cycles'], ['Releases', 'releases'], ['Saved views', 'views'], ['Archive', 'archive'],
    ...(data.intakeForms.length ? [['Request forms', 'intake']] : []), ['Customer requests', 'requests'],
    ...(data.role === 'guest' ? [] : [['Initiatives', 'initiatives'], ['Reviews', 'reviews'], ['Insights', 'insights']]),
    ...(automationTeams().length ? [['Automations', 'automations']] : []), ...(data.role === 'owner' ? [['Workspace settings', 'settings']] : []),
  ].map(([label, route]) => ({ key: route, label, shortcut: pageShortcut(route), run: () => { location.hash = route; } }));
  const create = [{ key: 'new-issue', label: 'New issue', shortcut: 'C', run: activeTeams().length ? () => issueForm() : null, unavailable: 'A team is required.' }];
  if (data.role !== 'guest') create.push({ key: 'new-project', label: 'New project', run: data.teams.length ? () => projectForm() : null, unavailable: 'A team is required.' },
    { key: 'new-initiative', label: 'New initiative', run: () => initiativeForm() }, { key: 'new-document', label: 'New document', run: () => documentForm() });
  const work = [
    { key: 'open-issue', label: 'Open highlighted issue', shortcut: 'Enter', run: row && !issue ? () => { location.hash = issueLink(row); } : null, unavailable: 'Focus an issue row first.' },
    control('move-issue', 'Move open issue', issueDialog, '[data-action="move-issue"]', platformShortcut('Shift M'), 'Open an editable issue.'),
    control('copy-issue-branch', 'Copy branch name', issueDialog, '[data-action="copy-issue-branch"]', platformShortcut('Shift .'), 'Open an issue.'),
    { key: 'add-relation', label: 'Add issue relationship', run: (issue || row) && !(issue || row).archived_at ? () => relationForm(issue || row) : null, unavailable: 'Open or focus an active issue.' },
    control('move-selection', 'Move selected issues', main, '#bulk-actions:not([hidden]) [data-action="move-selected-issues"]', '', 'Select movable issues first.'),
    { key: 'edit-project', label: 'Edit project', run: project?.can_edit ? () => projectForm(project) : null, unavailable: project ? 'You need edit access to this project.' : 'Open a project first.' },
  ];
  if (!issue) work[1].run = null;
  const favorite = currentFavoriteControl();
  const display = [
    control('find', 'Find in issue view', main, '[data-action="find-in-view"]', platformShortcut('F'), 'Open an issue view first.'),
    control('filter-rules', 'Advanced filter', main, '[data-action="edit-filter-rules"]', 'Shift F', 'Open a list of issues, projects, or initiatives first.'),
    control('layout', layout === 'board' ? 'Switch to issue list' : 'Switch to issue board', main, `[data-layout="${layout === 'board' ? 'list' : 'board'}"]`, platformShortcut('B'), 'Open an issue view first.'),
    control('properties', 'Toggle project properties', main, '[data-action="project-properties"]', platformShortcut('I'), 'Open a project first.'),
    { key: 'favorite', label: favorite?.title || 'Toggle favorite', shortcut: 'Alt F', run: favorite ? () => currentFavoriteControl()?.click() : null, unavailable: 'Open an item that supports favorites.' },
    { key: 'help', label: 'Keyboard shortcuts', shortcut: '?', run: () => search('help'), keepOpen: true },
  ];
  if (issueDialog.open) display.slice(0, 3).forEach(command => { command.run = null; command.unavailable = 'Close the issue detail first.'; });
  return { Navigate: navigate, Create: create, 'Current work': work, 'View and help': display };
}

function shortcutHelp() {
  const groups = {
    Workspace: [['Search', platformShortcut('K') + ' or /'], ['Command menu', platformShortcut('Shift K')], ['Keyboard shortcuts', '?'], ['New issue', 'C'], ['New issue from template', 'Alt C'], ['Toggle favorite', 'Alt F']],
    'Go to a page': [['Inbox', 'inbox'], ['All issues', 'issues'], ['My issues', 'mine'], ['Home', 'home'], ['Projects', 'projects'], ['Documents', 'documents'],
      ['Cycles', 'cycles'], ['Saved views', 'views'], ['Releases', 'releases'], ...(data.role === 'owner' ? [['Workspace settings', 'settings']] : [])].map(([label, page]) => [label, pageShortcut(page)]),
    'Issue views': [['Find in view', platformShortcut('F')], ['Switch list or board', platformShortcut('B')], ['Display options', 'Shift V'], ['Advanced filter', 'Shift F'], ['Navigate rows', 'J / K or ↑ / ↓'], ['Select range', 'Shift + navigation'], ['Select visible issues', platformShortcut('A')], ['Select focused issue', 'X'], ['Preview focused issue', 'Space'], ['Open row menu', 'Shift F10'], ['Clear preview or selection', 'Esc']],
    'Issue detail and composer': [['Previous or next issue', 'K / J'], ['Change status', 'S'], ['Change assignee', 'A'], ['Change priority', 'P'], ['Edit labels', 'L'], ['Choose due date', 'D'], ['Change project', 'Shift P'], ['Change cycle', 'Shift C'], ['Move issue', platformShortcut('Shift M')], ['Copy branch name', platformShortcut('Shift .')], ['Comment on selected text', platformShortcut('Alt M')], ['Focus estimate', 'Shift E'], ['Follow issue', 'Shift S'], ['Add relationship', 'M then R'], ['Set blocked by', 'M then B'], ['Set blocks', 'M then X'], ['Submit composer', platformShortcut('Enter')]],
    'Inbox and Triage': [['Navigate queue', 'J / K or ↑ / ↓'], ['Toggle Inbox read state', 'U'], ['Snooze', 'H'], ['Accept / decline / duplicate Triage', '1 / 2 / 3'], ['Close preview', 'Esc']],
    'Projects and initiatives': [['Advanced filter', 'Shift F'], ['Toggle project properties', platformShortcut('I')]],
    Documents: [['Comment on selected text', platformShortcut('Alt M')]],
  };
  return `<div class="search-results shortcut-help">${Object.entries(groups).map(([label, entries]) => `<section><h3 class="search-group">${label}</h3><dl>${entries.map(([action, keys]) => `<div><dt>${action}</dt><dd>${hint(keys, keys)}</dd></div>`).join('')}</dl></section>`).join('')}</div>`;
}

function searchHighlight(text, terms) {
  const tokens = [...new Set(terms.filter(term => !term.exclude).map(term => term.value))].sort((a, b) => b.length - a.length);
  if (!tokens.length) return escape(text);
  const pattern = new RegExp(tokens.map(token => RegExp.escape(token)).join('|'), 'giu');
  let start = 0;
  let html = '';
  for (const match of text.matchAll(pattern)) {
    html += escape(text.slice(start, match.index)) + '<mark>' + escape(match[0]) + '</mark>';
    start = match.index + match[0].length;
  }
  return html + escape(text.slice(start));
}

function searchTeamMatch(kind, item, team) {
  if (!team) return true;
  if (kind === 'teams') return item.id === team;
  if (kind === 'projects') return data.projectTeams.some(link => link.project_id === item.id && link.team_id === team);
  if (kind === 'views') {
    const [scope, id] = item.config.scope.split('/');
    if (scope === 'projects' && id) return searchTeamMatch('projects', { id }, team);
    return scope === 'team' && id === team || scope === 'cycles' && get('cycles', id)?.team_id === team;
  }
  if (kind === 'documents') {
    if (item.scope_kind === 'project') return searchTeamMatch('projects', { id: item.scope_id }, team);
    return item.scope_kind === 'team' && item.scope_id === team
      || item.scope_kind === 'initiative' && get('initiatives', item.scope_id)?.team_id === team;
  }
  return item.team_id === team;
}

function issueSearchText(issue, comments = []) {
  return [issue.title, ...[issue.identifier, ...aliasIds(issue)].flatMap(id => [id, id.replace('-', '')]), issue.description,
    ...comments.map(entry => entry.body)].join(' ');
}

function matchesSearchProperties(kind, item, operators, day) {
  if (!operators.size) return true;
  const archived = item.archived_at || item.effectively_archived || item.retired_at;
  const properties = {
    type: [kind, kind.slice(0, -1)],
    is: [archived ? 'archived' : 'active'],
  };
  if (operators.has('team')) properties.team = data.teams.filter(team => searchTeamMatch(kind, item, team.id))
    .flatMap(team => [team.id, team.code, team.name]);
  if (kind === 'issues') {
    const status = get('statuses', item.status_id);
    const person = get('people', item.assignee_id);
    const project = get('projects', item.project_id);
    properties.is.push(['completed', 'canceled'].includes(status?.category) || archived ? 'closed' : 'open');
    properties.status = [status?.name, status?.category, status?.id];
    properties.assignee = [person?.name, person?.id, item.assignee_id === data.viewer ? 'me' : undefined, !item.assignee_id ? 'unassigned' : undefined];
    properties.project = [project?.name, project?.id];
    if (operators.has('label')) properties.label = labelsFor(item).flatMap(label => [label.name, label.id]);
    if (operators.has('priority')) properties.priority = [item.priority, priorityNames[item.priority]];
    if (operators.has('has')) properties.has = Object.entries({
      'due-date': item.due_date, assignee: item.assignee_id, project: item.project_id, cycle: item.cycle_id,
      milestone: item.milestone_id, estimate: item.estimate != null, label: labelsFor(item).length, description: item.description?.trim(),
    }).filter(([, present]) => present).map(([field]) => field);
    if (operators.has('due')) {
      const endOfWeek = new Date(Date.parse(day) + 7 * 86_400_000).toISOString().slice(0, 10);
      properties.due = [item.due_date || 'none', ...(overdue(item, day) ? ['overdue'] : []),
        ...(item.due_date && isOpen(item) && item.due_date >= day && item.due_date <= endOfWeek ? ['week'] : [])];
    }
  }
  return matchesWorkspaceSearch(operators, properties);
}

function searchResults(query) {
  clearTimeout(documentSearchTimer);
  const type = searchDialog.querySelector('#search-entity')?.value || '';
  const team = searchDialog.querySelector('#search-team')?.value || '';
  const commandMode = searchDialog.dataset.mode === 'commands';
  const { terms, operators } = commandMode ? { terms: searchTerms(query), operators: new Map() } : workspaceSearchQuery(query);
  const hasText = terms.length > 0 || operators.size > 0;
  const show = kind => (!type || kind === type) && matchesSearchOperator(operators, 'type', [kind, kind.slice(0, -1)]);
  const titleRank = title => !hasText ? 0 : matchesTerms(title, terms) ? 0 : 1;
  const group = (label, results) => results.length ? `<div class="search-group">${label}</div>${results.join('')}` : '';
  const highlight = value => searchHighlight(value, terms);
  const result = (kind, item, route, title, context) => `<a class="search-result" href="${escape(route)}" ${kind === 'documents' ? `data-search-document="${escape(item.id)}"` : ''}>
    <span class="search-result-copy"><span>${highlight(title)}</span>${context ? `<small>${highlight(context)}</small>` : ''}</span>
    ${item.archived_at || item.effectively_archived ? '<span class="subtle-tag">Archived</span>' : ''}</a>`;
  const commandGroups = workspaceCommands();
  const commandRow = command => `<button type="button" class="search-result" data-action="run-workspace-command" data-id="${command.key}" ${command.run ? '' : 'aria-disabled="true"'}>
    <span class="search-result-copy"><span>${highlight(command.label)}</span>${command.run ? '' : `<small>${escape(command.unavailable)}</small>`}</span>
    ${command.shortcut ? hint(command.shortcut, command.shortcut) : ''}</button>`;
  if (commandMode) {
    document.querySelector('#search-results').innerHTML = Object.entries(commandGroups).map(([label, items]) =>
      group(label, items.filter(command => matchesTerms(`${command.label} ${label} ${command.shortcut || ''}`, terms)).map(commandRow))).join('')
      || empty('No commands found', 'Try a different command name.');
    return;
  }
  const commands = !team && show('commands') && matchesSearchProperties('commands', {}, operators) ? group('Commands', Object.values(commandGroups).flat()
    .filter(command => command.run && matchesTerms(command.label, terms)).map(commandRow)) : '';
  const issueResults = show('issues') ? (() => {
    const comments = hasText ? Map.groupBy(data.activity.filter(entry => entry.kind === 'comment' && !entry.deleted_at), entry => entry.issue_id) : new Map();
    const ids = issue => [issue.identifier, ...aliasIds(issue)];
    const exact = issue => terms.length === 1 && !terms[0].exclude
      && ids(issue).some(id => id.toLowerCase().replace('-', '') === terms[0].value.replace('-', ''));
    const recent = recentIssues().map(id => get('issues', id)).filter(issue => issue && !issue.archived_at && searchTeamMatch('issues', issue, team));
    const day = today();
    const items = hasText ? data.issues.filter(issue => searchTeamMatch('issues', issue, team) && matchesSearchProperties('issues', issue, operators, day)
      && (exact(issue) || matchesTerms(issueSearchText(issue, comments.get(issue.id)), terms)))
      .sort((a, b) => Number(exact(b)) - Number(exact(a)) || titleRank(a.title) - titleRank(b.title)
        || Number(Boolean(a.archived_at)) - Number(Boolean(b.archived_at)) || b.updated_at.localeCompare(a.updated_at))
      : recent.length ? recent : data.issues.filter(issue => !issue.archived_at && searchTeamMatch('issues', issue, team)).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return group(hasText || !recent.length ? 'Issues' : 'Recent issues', items.slice(0, hasText ? 8 : 5).map(issue =>
      result('issues', issue, issueLink(issue, issue.archived_at ? 'archive' : 'issues'), issue.title,
        [issue.identifier, exact(issue) && aliasIds(issue).find(id => id.toLowerCase().replace('-', '') === terms[0].value.replace('-', '')),
          get('teams', issue.team_id)?.name, get('projects', issue.project_id)?.name].filter(Boolean).join(' · '))));
  })() : '';
  const otherResults = Object.entries(searchEntities).filter(([kind]) => !['issues', 'documents'].includes(kind) && show(kind) && (hasText || type || team)).map(([kind, label]) => {
    const items = data[kind].filter(item => searchTeamMatch(kind, item, team) && matchesSearchProperties(kind, item, operators) && matchesTerms([item.name, item.description, item.summary, item.code].join(' '), terms))
      .sort((a, b) => titleRank(a.name) - titleRank(b.name) || a.name.localeCompare(b.name)).slice(0, type ? 12 : 4);
    return group(label, items.map(item => result(kind, item, kind === 'views' ? savedViewRoute(item) : `#${kind === 'teams' ? 'team' : kind}/${item.id}`,
      item.name, kind === 'teams' ? item.code : kind === 'views' ? viewScopeGroup(item.config.scope).name : get('teams', item.team_id)?.name)));
  }).join('');
  const docRows = items => group('Documents', items.map(item => result('documents', item, `#documents/${item.id}`, item.title, documentScopeName(data, item))));
  const recentDocs = !hasText && show('documents') ? data.documents.filter(item => searchTeamMatch('documents', item, team)
    && (type || team || item.visited_at)).sort((a, b) => (b.visited_at || '').localeCompare(a.visited_at || '') || b.updated_at.localeCompare(a.updated_at)).slice(0, 6) : [];
  const remote = hasText && show('documents');
  const local = issueResults + otherResults + docRows(recentDocs) + commands;
  const noMatches = () => empty('No matches', 'Try another search or change the filters.');
  document.querySelector('#search-results').innerHTML = local + (remote ? '<div id="search-document-results"><p class="search-loading" role="status">Searching documents…</p></div>' : local ? '' : noMatches());
  if (remote) {
    const target = searchDialog.querySelector('#search-document-results');
    documentSearchTimer = setTimeout(async () => {
      try {
        const results = await api(`/api/documents/search?${new URLSearchParams({ q: query.trim(), syntax: 'workspace', ...(team ? { team } : {}) })}`);
        if (!searchDialog.open || !target.isConnected) return;
        target.innerHTML = docRows(results.map(item => get('documents', item.id)).filter(Boolean)) || (local ? '' : noMatches());
      } catch {
        if (searchDialog.open && target.isConnected) target.textContent = 'Document search is unavailable. Try again.';
      }
    }, 160);
  }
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

function favoriteMenuFocus(key, folder = false) {
  const selector = folder ? `[data-favorite-folder="${CSS.escape(key)}"] > button` : `[data-favorite-entry="${CSS.escape(key)}"] > button`;
  const trigger = sidebar.querySelector(selector);
  if (trigger && !trigger.getClientRects().length) {
    const section = trigger.closest('details[data-nav-group]');
    if (section) section.open = true;
  }
  (trigger || sidebar.querySelector('[data-action="add-favorite-folder"]'))?.focus({ preventScroll: true });
}

function favoriteFolderForm(action, folder) {
  const remove = action === 'remove-favorite-folder';
  openForm(remove ? 'Delete favorite folder' : folder ? 'Rename favorite folder' : 'New favorite folder', 'favorite-folder', remove
    ? `<p>Move favorites in “${escape(folder.name)}” to the main Favorites list and delete the folder?</p>`
    : input('name', 'Folder name', folder?.name, 'text', 'required maxlength="60" autofocus'), remove ? 'Delete folder' : 'Save folder', folder?.id);
  editing.folder = folder;
  editing.remove = remove;
}

async function submitFavoriteFolder(form) {
  const { folder, remove } = editing;
  const path = `/api/favorites/folders${folder ? '/' + folder.id : ''}`;
  const result = await api(path, remove ? 'DELETE' : folder ? 'PATCH' : 'POST', {
    name: form.elements.name?.value, version: folder?.version,
  });
  formDialog.close();
  await refreshQueueState();
  favoriteMenuFocus(result.id, true);
  toast(remove ? 'Folder deleted' : folder ? 'Folder renamed' : 'Favorite folder created');
}

function moveFavoriteForm(item) {
  openForm('Move favorite', 'move-favorite', field('folder_id', 'Destination', data.favoriteFolders, item.folder_id, 'Main Favorites list'), 'Move favorite');
  editing.favorite = item;
}

async function updateFavoritePlacement(item, fields, form) {
  const key = favoriteKey(item);
  try {
    await api('/api/favorites/placement', 'PATCH', { kind: item.kind, resource_id: item.resource_id, ...fields });
  } catch (error) {
    if (!form && (error.status === 409 || error.status === 404)) {
      await refreshQueueState();
      favoriteMenuFocus(key);
    }
    throw error;
  }
  if (form) formDialog.close();
  await refreshQueueState();
  favoriteMenuFocus(key);
  if (form) toast('Favorite moved');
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
    addComposerResources(values, body);
    addComposerRecurrence(form, body);
    body.priority = Number(body.priority);
    if (!body.template_id) delete body.template_id;
    if (values.has('estimate')) body.estimate = body.estimate === '' ? null : Number(body.estimate);
    body.label_ids = values.getAll('label_ids');
    if (values.has('intake')) body.intake = true;
  }
  if (kind === 'project') {
    body.team_ids = values.getAll('team_ids');
    body.label_ids = values.getAll('label_ids');
    if (id) {
      body.version = Number(body.version);
      const changed = body.team_ids.length !== editing.projectTeams.length || editing.projectTeams.some(team => !body.team_ids.includes(team));
      if (changed && !editing.teamReview) return reviewProjectTeams(form, body);
      if (changed) body.team_review = editing.teamReview;
    }
    else {
      body.milestones = readMilestoneNames(body.milestones);
      if (editing.projectTemplate) body.template_version = editing.projectTemplate.version;
      else delete body.template_id;
    }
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
      body.config = {
        scope: collection.route, display: projectDirectorySettings({ ...state, layout: collection.timeline ? 'timeline' : state.layout }),
        filters: Object.fromEntries([...projectViewFilters, 'rules'].filter(key => state[key]).map(key => [key, state[key]])),
      };
    } else body.config = current.page === 'initiatives' ? { scope: 'initiatives', display: initiativeDisplay(), filters: currentInitiativeFilters() }
      : { scope: current.id ? `${current.page}/${current.id}` : current.page, tab, layout, filters: issueViewFilters(), display: displayPreferences(),
        ...(id && savedView()?.config.attached ? { attached: true } : {}) };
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
    if (kind === 'project' && body.team_review && error.status === 409 && form.isConnected && formDialog.open) resetProjectTeamReview(form);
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
    const resources = form.querySelector('.composer-resources');
    resources.querySelector('ul').replaceChildren();
    resources.open = false;
    updateComposerProperties(form);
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
  if (kind === 'view' && body.config.layout) issueDisplayDraft = undefined;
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
    if (kind === 'project' && editing.manageTeams) main.querySelector('[data-action="manage-project-teams"]')?.focus({ preventScroll: true });
  } else if (kind === 'view' && body.config.attached) {
    const route = savedViewRoute({ ...updated, config: body.config });
    if (location.hash === route) render();
    else location.hash = route;
  } else {
    location.hash = `#${kind}s/${updated.id}`;
  }
  toast(kind === 'issue' ? `${updated.identifier} ${id ? 'updated' : 'created'}` : `${kind[0].toUpperCase()}${kind.slice(1)} saved`);
}

function issueBulkUpdate(issues, property, value) {
  return { ids: issues.map(issue => issue.id), property, value,
    versions: Object.fromEntries(issues.map(issue => [issue.id, issue.updated_at])) };
}

async function applySelection(property, value) {
  const update = property === 'cycle_id' ? issueBulkUpdate(shownIssues().filter(issue => selection.has(issue.id)), property, value)
    : { ids: [...selection], property, value };
  if (!update.ids.length) return;
  await write(async () => {
    const { count } = await api('/api/issues/bulk', 'PATCH', update);
    data = await api();
    selection.clear();
    selectionAnchor = rangeBase = undefined;
    render();
    toast(`${count} ${count === 1 ? 'issue' : 'issues'} ${property === 'archived' ? value ? 'archived' : 'restored' : 'updated'}`);
  });
}

main.addEventListener('pointerdown', event => {
  draggedRoadmapLink = undefined;
  draggedDependencyHandle = undefined;
  const handle = event.target.closest('.roadmap-connect');
  if (handle && !dependencyDrag && !scheduleDrag && !writePending && event.button === 0 && event.pointerType !== 'touch') {
    const bounds = handle.getBoundingClientRect();
    dependencyDrag = { handle, viewport: handle.closest('.roadmap-viewport'), pointer: event.pointerId,
      x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, downX: event.clientX, downY: event.clientY };
    handle.setPointerCapture(event.pointerId);
    return;
  }
  const bar = event.target.closest('[data-roadmap-project]');
  if (!bar || scheduleDrag || dependencyDrag || writePending || event.button !== 0 || event.pointerType === 'touch' || event.altKey || event.metaKey || event.ctrlKey) return;
  const project = get('projects', bar.dataset.roadmapProject);
  if (!project?.can_edit) return;
  if (event.shiftKey) event.preventDefault();
  const viewport = bar.closest('.roadmap-viewport');
  scheduleDrag = {
    bar, viewport, project, pointer: event.pointerId, x: event.clientX, scroll: viewport.scrollLeft, edge: event.target.dataset.roadmapEdge,
    start: dayValue(project.start_date), target: dayValue(project.target_date), cascade: event.shiftKey,
  };
  bar.setPointerCapture(event.pointerId);
});

main.addEventListener('pointermove', event => {
  if (dependencyDrag?.pointer === event.pointerId) {
    moveRoadmapConnection(event);
    return;
  }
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

function dependencyDropTarget(drag, event) {
  const bar = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-roadmap-project]');
  if (bar && bar.dataset.roadmapProject !== drag.handle.dataset.id && bar.closest('.roadmap-viewport') === drag.viewport) return bar;
}

function moveRoadmapConnection(event) {
  const drag = dependencyDrag;
  if (!drag.preview) {
    if (Math.hypot(event.clientX - drag.downX, event.clientY - drag.downY) < 5) return;
    drag.preview = document.createElement('span');
    drag.preview.className = 'roadmap-connection-preview';
    drag.preview.setAttribute('aria-hidden', 'true');
    document.body.append(drag.preview);
    drag.handle.classList.add('connecting');
  }
  const target = dependencyDropTarget(drag, event);
  if (target !== drag.target) {
    drag.target?.classList.remove('dependency-target');
    target?.classList.add('dependency-target');
    drag.target = target;
  }
  const end = target?.getBoundingClientRect();
  const dx = (end?.left ?? event.clientX) - drag.x;
  const dy = (end ? end.y + end.height / 2 : event.clientY) - drag.y;
  drag.preview.style.setProperty('--connection-x', `${drag.x}px`);
  drag.preview.style.setProperty('--connection-y', `${drag.y}px`);
  drag.preview.style.setProperty('--connection-length', `${Math.hypot(dx, dy)}px`);
  drag.preview.style.setProperty('--connection-angle', `${Math.atan2(dy, dx)}rad`);
}

function clearRoadmapConnection() {
  if (!dependencyDrag) return;
  const { handle, pointer, preview, target } = dependencyDrag;
  dependencyDrag = undefined;
  handle.classList.remove('connecting');
  target?.classList.remove('dependency-target');
  preview?.remove();
  if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
}

function finishRoadmapConnection(event) {
  if (dependencyDrag?.pointer !== event.pointerId) return;
  const drag = dependencyDrag;
  const target = drag.preview && event.type === 'pointerup' && dependencyDropTarget(drag, event);
  if (drag.preview) draggedDependencyHandle = drag.handle;
  clearRoadmapConnection();
  if (target && drag.handle.isConnected) {
    projectDependencyForm(get('projects', drag.handle.dataset.id), target.dataset.roadmapProject, drag.handle);
  } else refreshLive();
}

function finishScheduleDrag(event) {
  if (scheduleDrag?.pointer !== event.pointerId) return;
  const { bar, active, project, dates, cascade } = scheduleDrag;
  scheduleDrag = undefined;
  if (active && event.type === 'pointerup') draggedRoadmapLink = bar;
  bar.classList.remove('schedule-dragging');
  bar.style.removeProperty('--schedule-left');
  bar.style.removeProperty('--schedule-width');
  bar.querySelector('span').textContent = project.name;
  if (bar.isConnected && event.type === 'pointerup' && dates && (dates[0] !== project.start_date || dates[1] !== project.target_date)) {
    if (cascade || event.shiftKey) {
      roadmapDatesForm(project, ...dates, true);
      return;
    }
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

for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  main.addEventListener(event, finishScheduleDrag);
  main.addEventListener(event, finishRoadmapConnection);
}

document.addEventListener('click', event => {
  const todayControl = event.target.closest('a[data-calendar-control="today"]');
  if (todayControl && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
    if (todayControl.hash === location.hash) {
      event.preventDefault();
      focusCalendarToday();
    } else cycleTodayDestination = todayControl.hash;
  }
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
  const request = requestControl && requestState(requestControl);
  if (request && activeIntakeRequest(request) && !writePending) {
    if (requestControl.hasAttribute('data-intake-another')) {
      Object.assign(request, { requestId: crypto.randomUUID(), followupKey: request.publicLink ? crypto.randomUUID() : undefined,
        config: undefined, result: undefined, values: undefined, error: undefined, conflict: false });
    } else {
      request.config = undefined;
      request.error = undefined;
      request.conflict = false;
    }
    renderIntakeRequest(request);
    loadIntakeRequest(request);
    return;
  }
  if (event.detail && event.target.closest('.roadmap-bar') === draggedRoadmapLink) {
    draggedRoadmapLink = undefined;
    event.preventDefault();
    return;
  }
  if (event.target.closest('.dependency-project-link')) formDialog.close();
  const dependencyBadge = event.target.closest('[data-dependency-badge]');
  if (dependencyBadge?.hash === location.hash && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    main.querySelector('#project-dependencies')?.focus();
    return;
  }
  const control = event.target.closest('button[data-action], mark[data-action], button[data-tab], button[data-layout], button[data-queue-tab]');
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
    if (planningRow && !event.target.closest('a, button, input, select, label, .project-select-cell, .project-menu-cell') && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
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
    if (nextLayout !== layout && quickIssue?.rowKey) quickIssue = undefined;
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
      const account = get('customers', control.dataset.id);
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
    case 'merge-customer-account': {
      const customer = get('customers', control.dataset.id);
      if (customer) customerMergeForm(customer);
      break;
    }
    case 'add-customer-need':
      if (control.dataset.kind === 'project') customerNeedForm('project', context().item);
      else customerNeedForm('issue', openedIssue());
      break;
    case 'edit-customer-need':
    case 'remove-customer-need': {
      const need = get('customerNeeds', control.dataset.id);
      if (need) customerNeedForm(need.project_id ? 'project' : 'issue', get(need.project_id ? 'projects' : 'issues', need.project_id || need.issue_id), need, action === 'remove-customer-need');
      break;
    }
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
    case 'toggle-favorite':
      control.closest(':popover-open')?.hidePopover();
      write(() => toggleFavorite(control));
      break;
    case 'add-favorite-folder': favoriteFolderForm(action); break;
    case 'rename-favorite-folder':
    case 'remove-favorite-folder':
    case 'reorder-favorite-folder': {
      const folder = get('favoriteFolders', control.dataset.id);
      if (!folder) break;
      control.closest(':popover-open')?.hidePopover();
      favoriteMenuFocus(folder.id, true);
      if (action === 'reorder-favorite-folder') write(async () => {
        try {
          await api(`/api/favorites/folders/${folder.id}`, 'PATCH', { direction: control.dataset.direction, version: folder.version });
        } finally {
          await refreshQueueState();
          favoriteMenuFocus(folder.id, true);
        }
      });
      else favoriteFolderForm(action, folder);
      break;
    }
    case 'move-favorite':
    case 'reorder-favorite': {
      const item = data.favorites.find(item => item.kind === control.dataset.kind && item.resource_id === control.dataset.id);
      if (!item) break;
      control.closest(':popover-open')?.hidePopover();
      favoriteMenuFocus(favoriteKey(item));
      if (action === 'move-favorite') moveFavoriteForm(item);
      else {
        const expected = data.favorites.filter(favorite => favorite.folder_id === item.folder_id).map(favoriteKey);
        write(() => updateFavoritePlacement(item, { direction: control.dataset.direction, expected }));
      }
      break;
    }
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
    case 'add-label': labelForm(get('teams', control.dataset.team), undefined, control.dataset.catalog === 'project-labels'); break;
    case 'add-project-label-group': projectLabelGroupForm(get('teams', control.dataset.team)); break;
    case 'edit-project-label-group': {
      const group = get('projectLabelGroups', control.dataset.id);
      if (group) projectLabelGroupForm(get('teams', group.team_id), group);
      break;
    }
    case 'archive-project-label-group': {
      const group = get('projectLabelGroups', control.dataset.id);
      if (group) write(() => updateSettingsResource(`project-label-groups/${group.id}`, 'PATCH', { archived: !group.archived_at },
        `[data-action="archive-project-label-group"][data-id="${group.id}"]`));
      break;
    }
    case 'add-template': templateEditor(get('teams', control.dataset.team)); break;
    case 'add-project-template': projectTemplateForm(get('teams', control.dataset.team)); break;
    case 'add-project-status': projectStatusForm(); break;
    case 'replace-project-status': replaceProjectStatusForm(get('projectStatuses', control.dataset.id)); break;
    case 'edit-project-status': {
      const item = get('projectStatuses', control.dataset.id);
      if (item) projectStatusForm(item);
      break;
    }
    case 'move-project-status':
    case 'archive-project-status': {
      const item = get('projectStatuses', control.dataset.id);
      if (item) write(() => updateProjectStatusSetting(item.id, action === 'move-project-status'
        ? { direction: control.dataset.direction, version: item.version } : { archived: !item.archived_at, version: item.version },
      action === 'move-project-status' ? 'edit-project-status' : action));
      break;
    }
    case 'edit-project-template': {
      const item = get('projectTemplates', control.dataset.id);
      if (item) projectTemplateForm(get('teams', item.team_id), item);
      break;
    }
    case 'archive-project-template': {
      const item = get('projectTemplates', control.dataset.id);
      if (item) write(() => updateSettingsResource(`project-templates/${item.id}`, 'PATCH', { archived: !item.archived_at, version: item.version },
        `[data-action="archive-project-template"][data-id="${item.id}"]`));
      break;
    }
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
      const projects = control.dataset.catalog === 'project-labels';
      const label = get(projects ? 'projectLabels' : 'labels', control.dataset.id);
      if (label) labelForm(get('teams', label.team_id), label, projects);
      break;
    }
    case 'archive-label': {
      const projects = control.dataset.catalog === 'project-labels';
      const label = get(projects ? 'projectLabels' : 'labels', control.dataset.id);
      if (label) write(() => updateSettingsResource(`${projects ? 'project-labels' : 'labels'}/${label.id}`, 'PATCH', { archived: !label.archived_at }, `[data-action="archive-label"][data-id="${label.id}"]`));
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
    case 'change-password':
      openForm('Change password', 'change-password', `<label>Current password<input name="current_password" type="password" autocomplete="current-password" required maxlength="256" autofocus></label>
        <label>New password<input name="new_password" type="password" autocomplete="new-password" required minlength="15" maxlength="256"></label>
        <label>Confirm new password<input name="confirm_password" type="password" autocomplete="new-password" required minlength="15" maxlength="256"></label>
        <p class="field-hint">Use 15 to 256 characters. Saving signs out your other sessions.</p>`, 'Change password');
      break;
    case 'account-sessions':
      write(async () => {
        const sessions = await api('/api/sessions');
        openForm('Account sessions', 'account-sessions', `<button type="button" class="button" data-action="change-password">Change password</button><p class="field-hint">Activity timestamps update at most once per minute.</p><ul class="settings-list">${sessions.map(session => `<li><div class="account-session-details"><strong>${session.current ? 'This session' : 'Other session'}</strong>
          <span>Signed in ${session.created_at ? escape(new Date(session.created_at).toLocaleString()) : 'at an unavailable time'}</span>
          <span>Recent activity ${session.last_active_at ? escape(new Date(session.last_active_at).toLocaleString()) : 'unavailable'}</span>
          <span>Expires ${escape(new Date(session.expires_at).toLocaleString())}</span>
          <details><summary>Browser-reported client</summary><p>${escape(session.user_agent || 'Unavailable for this session')}</p></details></div>
          ${session.current ? '' : `<button type="button" class="button compact" data-action="revoke-account-session" data-id="${session.id}">Sign out session</button>`}</li>`).join('')}</ul>
          ${sessions.some(session => !session.current) ? '<button type="button" class="button" data-action="revoke-account-session" data-id="other">Sign out all other sessions</button>' : ''}`, 'Done');
      });
      break;
    case 'revoke-account-session':
      openForm('Sign out sessions', 'revoke-account-session', `<p>${control.dataset.id === 'other' ? 'Sign out all other sessions for your account?' : 'Sign out this other session for your account?'}</p>`, 'Sign out', control.dataset.id);
      break;
    case 'appearance-preferences':
      openForm('Appearance', 'appearance', `${field('theme', 'Theme', [{ id: 'dark', name: 'Dark' }, { id: 'light', name: 'Light' }, { id: 'system', name: 'System' }], themePreference, null)}
        ${field('density', 'Spacing', [{ id: 'compact', name: 'Compact' }, { id: 'comfortable', name: 'Comfortable' }], densityPreference, null)}
        <label class="setting-check"><input name="single_key_shortcuts" type="checkbox" ${data.appearance?.single_key_shortcuts !== 0 ? 'checked' : ''}> Single-character workspace shortcuts</label>
        <p class="field-hint">Enable letter, number, and punctuation shortcuts for workspace actions.</p>
        <p class="field-hint">Follows your account. System theme uses each device’s appearance. Spacing changes issue rows and board cards.</p>`, 'Save appearance');
      editing.version = data.appearance?.version ?? 0;
      break;
    case 'toggle-theme':
      write(async () => {
        data.appearance = await api('/api/appearance', 'PATCH', { theme: darkTheme ? 'light' : 'dark', density: densityPreference, version: data.appearance?.version ?? 0 });
        renderSidebar();
        main.querySelector('[data-cycle-progress]')?.dispatchEvent(new Event('cycle-progress-theme'));
        sidebar.querySelector('[data-action="toggle-theme"]')?.focus();
      });
      break;
    case 'create-automation':
    case 'edit-automation': {
      const item = data.automations.find(entry => entry.id === control.dataset.id) || {};
      const teamId = item.team_id || automationTeams()[0].id;
      openForm(item.id ? 'Edit automation' : 'New automation', 'automation',
        automationFields(item, automationTeams(), teamId, data, assigneesFor(teamId, item.actions?.assignee_id)), item.id ? 'Save automation' : 'Create automation', item.id);
      editing.version = item.version;
      break;
    }
    case 'delete-automation': {
      const item = data.automations.find(entry => entry.id === control.dataset.id);
      openForm('Delete automation?', 'delete-automation', `<p>${escape(item.name)} and its run history will be permanently deleted. Issues it changed stay as they are.</p>`, 'Delete automation', item.id);
      editing.version = item.version;
      break;
    }
    case 'toggle-automation': {
      const item = data.automations.find(entry => entry.id === control.dataset.id);
      write(async () => {
        await api(`/api/automations/${item.id}`, 'PATCH', { enabled: !item.enabled, version: item.version });
        await refreshQueueState();
        toast(item.enabled ? 'Automation turned off' : 'Automation turned on');
      }).then(() => main.querySelector(`[data-action="toggle-automation"][data-id="${item.id}"]`)?.focus());
      break;
    }
    case 'import-issues':
      openForm('Import issues', 'import-issues', importFields(activeTeams()), 'Preview import');
      break;
    case 'create-release':
      openForm('New release', 'release', releaseFields({ name: '', version: '', notes: '' }, activeTeams()), 'Create release');
      break;
    case 'edit-release':
    case 'draft-release-notes':
    case 'release-issues':
    case 'delete-release': {
      const release = context().item;
      if (!release) break;
      if (action === 'release-issues') openForm('Choose issues', 'release-issues',
        releaseIssueFields(release, data.issues.filter(issue => !issue.archived_at && issue.team_id === release.team_id || release.issue_ids.includes(issue.id))), 'Save issues', release.id);
      else if (action === 'delete-release') openForm('Delete release?', 'delete-release',
        `<p>${escape(release.version)} · ${escape(release.name)} and its notes will be permanently deleted. Linked issues stay in the workspace.</p>`, 'Delete release', release.id);
      else {
        const drafted = action === 'draft-release-notes' && draftReleaseNotes(release, data);
        if (action === 'draft-release-notes' && !drafted) { toast('No completed issues in this release yet'); break; }
        openForm('Edit release', 'release', releaseFields({ ...release, notes: [release.notes, drafted].filter(Boolean).join('\n\n') }, []), 'Save release', release.id);
      }
      editing.revision = release.revision;
      break;
    }
    case 'review-navigation':
      write(async () => {
        const hidden = !data.reviewSetup.hidden;
        await api('/api/reviews/navigation', 'PATCH', { hidden });
        await refreshQueueState();
        toast(hidden ? 'Reviews moved to More' : 'Reviews shown in the sidebar');
      });
      break;
    case 'edit-workspace-identity':
      if (data.role === 'owner') {
        const workspace = data.workspace;
        openForm('Edit workspace identity', 'workspace-identity', `
          ${input('name', 'Workspace name', workspace.name, 'text', 'required maxlength="80" autofocus')}
          ${input('badge', 'Sidebar badge', workspace.badge ?? '', 'text', 'maxlength="12"')}
          <p class="field-hint">Enter up to three letters or digits, or leave the badge blank to use initials from the name.</p>`, 'Save identity');
        editing.version = workspace.identity_version;
      }
      break;
    case 'edit-cycle-availability':
      editCycleAvailability(control);
      break;
    case 'new-insight-dashboard':
      newInsightDashboardForm();
      break;
    case 'save-insight-chart':
      write(() => insightChartForm(control));
      break;
    case 'rename-insight-dashboard':
    case 'delete-insight-dashboard':
    case 'remove-insight-chart': {
      const id = new URLSearchParams(location.hash.split('?')[1]).get('dashboard');
      const board = data.insightDashboards.find(item => item.id === id && item.can_manage);
      if (!board) break;
      if (action === 'rename-insight-dashboard') openForm('Rename dashboard', 'insight-dashboard-rename',
        input('title', 'Title', board.title, 'text', 'required maxlength="100" autofocus'), 'Save', id);
      else if (action === 'delete-insight-dashboard') openForm('Delete dashboard', 'insight-dashboard-delete',
        `<p>Delete <strong>${escape(board.title)}</strong> and its saved charts?</p>`, 'Delete dashboard', id);
      else openForm('Remove chart', 'insight-chart-remove',
        `<p>Remove <strong>${escape(control.dataset.title)}</strong> from this dashboard?</p>`, 'Remove chart', id);
      editing.version = Number(control.closest('#insight-dashboard').dataset.version);
      if (action === 'remove-insight-chart') editing.chartId = control.dataset.id;
      break;
    }
    case 'move-insight-chart':
      write(async () => {
        const id = new URLSearchParams(location.hash.split('?')[1]).get('dashboard');
        await api(`/api/insights/dashboards/${id}`, 'PATCH', { action: 'move-chart', chart_id: control.dataset.id,
          direction: control.dataset.direction, version: Number(control.closest('#insight-dashboard').dataset.version) });
        focusInsightChart = { dashboard: id, chart: `chart-${control.dataset.id}` };
        await refreshQueueState();
      });
      break;
    case 'review-connection':
      write(async () => {
        const requested = data.reviewSetup.requested;
        await api('/api/reviews/connection-request', requested ? 'DELETE' : 'POST', {});
        await refreshQueueState();
        toast(requested ? 'Connection request canceled' : 'Connection request sent to the workspace owner');
      });
      break;
    case 'api-keys': write(showApiKeys); break;
    case 'create-api-key': openForm('New API key', 'create-api-key', apiKeyFields, 'Create key'); break;
    case 'revoke-api-key':
      openForm('Revoke API key?', 'revoke-api-key', `<p>Anything using <strong>${escape(control.dataset.name)}</strong> will stop working right away.</p>`, 'Revoke key', control.dataset.id);
      break;
    case 'create-webhook': openForm('New webhook', 'webhook', webhookFields({}, activeTeams()), 'Create webhook'); break;
    case 'edit-webhook':
    case 'webhook-secret':
    case 'remove-webhook': {
      const hook = developerSettings.webhooks.find(item => item.id === control.dataset.id);
      if (action === 'edit-webhook') openForm('Edit webhook', 'webhook', webhookFields(hook, data.teams), 'Save webhook', hook.id);
      else if (action === 'webhook-secret') openForm('Replace signing secret?', 'webhook-secret', `<p>Deliveries from ${escape(hook.name)} will use the new secret right away. The service that receives them will reject them until you update it there.</p>`, 'Replace secret', hook.id);
      else openForm('Delete webhook?', 'remove-webhook', `<p>${escape(hook.name)} and its delivery history will be permanently deleted.</p>`, 'Delete webhook', hook.id);
      editing.version = hook.version;
      break;
    }
    case 'test-webhook':
      write(async () => {
        const result = await api(`/api/webhooks/${control.dataset.id}/test`, 'POST', {});
        await showDeveloperSettings();
        main.querySelector(`[data-action="test-webhook"][data-id="${CSS.escape(control.dataset.id)}"]`)?.focus();
        toast(result.delivered ? 'Test delivered' : `Test failed. ${result.error}`);
      });
      break;
    case 'copy-secret': {
      const field = document.querySelector('#new-secret');
      const status = document.querySelector('#secret-copy-status');
      navigator.clipboard.writeText(field.value).then(() => { status.textContent = 'Copied'; }).catch(() => {
        field.select();
        status.textContent = 'The text is selected. Copy it with your keyboard.';
      });
      break;
    }
    case 'connect-repository':
      openForm('Connect a GitHub repository', 'connect-repository', connectRepositoryFields, 'Connect');
      break;
    case 'disconnect-repository': {
      const repository = data.github.repositories?.find(item => item.id === control.dataset.id);
      if (repository) openForm('Disconnect repository?', 'disconnect-repository',
        `<p>Pull requests from ${escape(repository.name)} will be removed from their issues, and merging them will no longer move issues. Issue statuses and GitHub stay as they are.</p>`, 'Disconnect', repository.id);
      break;
    }
    case 'review-dismiss':
      write(async () => {
        await api(`/api/reviews/connection-request/${encodeURIComponent(control.dataset.id)}`, 'DELETE', {});
        await refreshQueueState();
        toast('Connection request dismissed');
      });
      break;
    case 'notification-preferences':
      document.querySelector('#inbox-options:popover-open')?.hidePopover();
      write(openNotificationPreferences);
      break;
    case 'notification-pause': {
      const hours = Number(control.dataset.hours);
      control.form.elements.pause_until.value = hours ? localDateTime(Date.now() + hours * 3_600_000) : '';
      break;
    }
    case 'open-global-search': search(); break;
    case 'open-command-menu': {
      if (control.closest('#workspace-more')) {
        control.closest('#workspace-more').hidePopover();
        sidebar.querySelector('[popovertarget="workspace-more"]')?.focus({ preventScroll: true });
      }
      if (mobileNavigation) setMobileNavigation(false, true);
      search('commands');
      break;
    }
    case 'shortcut-help': search('help'); break;
    case 'run-workspace-command': {
      const command = Object.values(workspaceCommands()).flat().find(item => item.key === control.dataset.id);
      if (!command?.run) break;
      if (!command.keepOpen) searchDialog.close();
      command.run();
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
    case 'move-on-issue-board': boardMoveForm(issue); break;
    case 'arrange-issue-lanes':
      control.closest(':popover-open')?.hidePopover();
      arrangeIssueLanes();
      break;
    case 'shift-issue-lane':
    case 'reset-issue-lanes':
      shiftIssueLane(control);
      break;
    case 'reorder-issue': {
      const anchor = get('issues', control.dataset.anchor);
      if (issue && anchor) write(() => moveIssueInOrder(issue, anchor, control.dataset.direction));
      break;
    }
    case 'link-duplicate': duplicateForm(issue, false); break;
    case 'unlink-duplicate': duplicateForm(issue, true); break;
    case 'move-selected-issues': moveSelectedIssuesForm(); break;
    case 'edit-selected-issues': editSelectedIssuesForm(); break;
    case 'toggle-group':
    case 'toggle-issue-swimlane': {
      const key = action === 'toggle-group' ? JSON.stringify([scope, issueGrouping(), control.dataset.key])
        : issueSwimlaneStorageKey(issueSwimlane(), control.dataset.key);
      toggleCollapsedGroup(key);
      if (action === 'toggle-issue-swimlane' && quickIssue?.rowKey === control.dataset.key) quickIssue = undefined;
      renderResults();
      [...document.querySelectorAll(`[data-action="${action}"]`)].find(button => button.dataset.key === control.dataset.key)?.focus();
      break;
    }
    case 'add-to-group': {
      const { key, swimlaneKey } = control.dataset;
      const draft = quickIssueContext(key, swimlaneKey, quickIssueTeams(key, swimlaneKey)[0]?.id);
      issueForm(null, null, key, false, null, draft);
      break;
    }
    case 'quick-add-issue': startQuickIssue(control.dataset.key, control.dataset.swimlaneKey); break;
    case 'cancel-quick-issue': cancelQuickIssue(); break;
    case 'expand-quick-issue': {
      const form = main.querySelector('#quick-issue-form');
      if (!form || !quickIssue || writePending) break;
      const teamId = form.elements.team_id.value;
      const defaults = quickIssueContext(quickIssue.key, quickIssue.rowKey, teamId);
      issueForm(null, null, quickIssue.key, false, null, { ...defaults, title: form.elements.title.value });
      editing.quickIssue = quickIssue;
      break;
    }
    case 'keep-form-editing':
      formDialog.querySelector('.form-dismiss-confirmation').hidden = true;
      (editing.dismissFocus?.isConnected ? editing.dismissFocus : formDialog.querySelector('input, select, textarea'))?.focus();
      break;
    case 'discard-form-changes':
      if (!writePending) {
        formDialog.close();
        formDialog.replaceChildren();
      }
      break;
    case 'edit-profile': {
      const person = get('people', data.viewer);
      openForm('Your profile', 'profile', `${input('name', 'Display name', person.name, 'text', 'required maxlength="100" autofocus')}
        ${field('color', 'Avatar color', ['blue', 'purple', 'pink', 'orange', 'green', 'yellow', 'gray'].map(id => ({ id, name: id[0].toUpperCase() + id.slice(1) })), person.color, null)}`, 'Save profile');
      editing.previous = { previous_name: person.name, previous_color: person.color };
      break;
    }
    case 'close-form': dismissForm(); break;
    case 'select-issue-template': {
      const form = control.form;
      const id = control.dataset.id;
      if (writePending || id && !availableIssueTemplates(form.elements.team_id.value).some(item => item.id === id)) break;
      if (form.elements.template_id.value !== id) {
        form.elements.template_id.value = id;
        applyIssueTemplate(form, id);
        updateComposerProperties(form);
        updateDraftResume(form);
      }
      control.closest('#composer-template-picker').hidePopover();
      form.querySelector('[popovertarget="composer-template-picker"]').focus();
      break;
    }
    case 'add-composer-resource': {
      const list = control.closest('details').querySelector('ul');
      list.insertAdjacentHTML('beforeend', composerResourceRow());
      list.lastElementChild.querySelector('input').focus();
      break;
    }
    case 'remove-composer-resource': {
      const form = control.form;
      const row = control.closest('li');
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      (next?.querySelector('input') || form.querySelector('[data-action="add-composer-resource"]')).focus();
      updateComposerProperties(form);
      updateDraftResume(form);
      break;
    }
    case 'choose-composer-intake':
    case 'open-composer-intake':
      showComposerIntake(formDialog.querySelector('#editor-form'), control.dataset.id);
      break;
    case 'back-to-issue-composer': backToIssueComposer(); break;
    case 'copy-composer-link':
      write(async () => {
        await navigator.clipboard.writeText(composerLink(control.form).href);
        control.form.querySelector('.composer-link-status').textContent = 'Link copied';
      }, control.form);
      break;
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
    case 'react-page-comment':
      write(() => changePageCommentReaction(control.dataset.id, control.dataset.emoji, control.getAttribute('aria-pressed') !== 'true'));
      break;
    case 'add-page-comment': pageCommentForm(); break;
    case 'reply-page-comment': pageCommentForm(null, false, { reply_to_id: control.dataset.id }); break;
    case 'edit-page-comment':
    case 'delete-page-comment': {
      const comment = discussedPage()?.comments.find(entry => entry.id === control.dataset.id);
      if (comment) pageCommentForm(comment, action === 'delete-page-comment');
      break;
    }
    case 'comment-on-selection': commentOnSelection(); break;
    case 'show-quoted-text': showQuotedText(control.dataset.id); break;
    case 'open-quoted-comment': {
      if (!getSelection().isCollapsed) break;
      const comment = document.getElementById(`${issueDialog.open ? 'comment' : 'page-comment'}-${control.dataset.quote}`);
      if (comment) focusDiscussionTarget(comment);
      break;
    }
    case 'resolve-thread':
    case 'reopen-thread':
      control.closest('.comment-menu')?.hidePopover();
      write(() => setThreadResolved(control.dataset.id, action === 'resolve-thread'));
      break;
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
      if (currentRoute().page === 'compose') updateRoute();
      break;
    case 'sign-out':
      write(async () => {
        await api('/api/sign-out', 'POST', {});
        history.replaceState(null, '', '#issues');
        await initialize();
      });
      break;
    case 'invite': if (settings) invitationForm(); break;
    case 'workspace-member-role': {
      const member = settings?.members.find(person => person.id === control.dataset.id && person.role !== 'owner');
      if (member) workspaceMemberRoleForm(member);
      break;
    }
    case 'workspace-member-access': {
      const member = settings?.members.find(person => person.id === control.dataset.id && person.role !== 'owner');
      if (member) workspaceMemberAccessForm(member);
      break;
    }
    case 'team-access': {
      const team = settings?.teams.find(team => team.id === control.dataset.id);
      if (team) teamAccessForm(team);
      break;
    }
    case 'admin-team-details':
    case 'admin-team-access':
    case 'admin-team-default-view':
    case 'admin-team-owner':
      write(() => openTeamAdministration(control.dataset.action, control.dataset.id, control.dataset.person));
      break;
    case 'team-retirement': {
      const team = settings?.teams.find(item => item.id === control.dataset.id);
      if (team) teamRetirementForm(team);
      break;
    }
    case 'team-delete': {
      const team = settings?.teams.find(item => item.id === control.dataset.id);
      if (team) teamDeletionForm(team.id, team.name, true);
      break;
    }
    case 'team-recover':
      teamDeletionForm(control.dataset.id, control.dataset.name, false);
      break;
    case 'create-workspace-team':
      if (settings) workspaceTeamForm();
      break;
    case 'edit-workspace-team': {
      const team = settings?.teams.find(team => team.id === control.dataset.id);
      if (team) workspaceTeamForm(team);
      break;
    }
    case 'team-hierarchy': {
      const team = settings?.teams.find(team => team.id === control.dataset.id);
      if (team) teamHierarchyForm(team);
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
    case 'preview-cycle-schedule':
      if (control.form.reportValidity()) write(() => previewCycleGeneration(control.form), control.form);
      break;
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
    case 'add-issue-resource': resourceLinkForm('issue', openedIssue()); break;
    case 'link-project-document': projectDocumentLinkForm(context().item); break;
    case 'upload-project-file': projectFileForm(context().item, action); break;
    case 'preview-project-file':
    case 'remove-project-file': {
      const file = get('projectFiles', control.dataset.id);
      const project = context().item;
      if (file && project?.id === file.project_id) projectFileForm(project, action, file);
      break;
    }
    case 'unlink-project-document': {
      const item = get('documents', control.dataset.id);
      if (item) projectDocumentLinkForm(context().item, item);
      break;
    }
    case 'add-home-resource': homeResourceForm(); break;
    case 'edit-home-layout': {
      const { page, item } = context();
      homeLayoutForm(page === 'team' ? item : null);
      break;
    }
    case 'move-home-section': moveHomeSection(control); break;
    case 'reset-home-layout': resetHomeLayout(control.form); break;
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
    case 'remove-initiative-resource':
    case 'edit-issue-resource':
    case 'remove-issue-resource':
    case 'move-project-resource':
    case 'copy-resource-link': {
      const kind = action === 'copy-resource-link' ? control.dataset.kind : action.split('-')[1];
      const resource = get(kind + 'Resources', control.dataset.id);
      const item = kind === 'issue' ? openedIssue() : context().item;
      if (!resource || item?.id !== resource[kind + '_id']) break;
      control.closest(':popover-open')?.hidePopover();
      focusResourceLink(kind, item.id, resource.id);
      if (action === 'copy-resource-link') write(async () => {
        await navigator.clipboard.writeText(resource.url);
        toast('Link copied');
      });
      else if (action === 'move-project-resource' && item.can_edit) write(async () => {
        const expected = data.projectResources.filter(link => link.project_id === item.id).map(link => link.id);
        try {
          await api(`/api/projects/${item.id}/resources/order`, 'PATCH', { id: resource.id, direction: control.dataset.direction, expected });
          await refreshQueueState();
        } catch (error) {
          if (error.status === 409 || error.status === 404) await refreshQueueState();
          throw error;
        }
      });
      else resourceLinkForm(kind, item, resource, action.startsWith('remove-'));
      break;
    }
    case 'add-milestone-issue':
    case 'move-milestone':
    case 'edit-milestone':
    case 'remove-milestone': {
      const milestone = get('milestones', control.dataset.id);
      const project = context().item;
      if (!milestone || !project?.can_edit || milestone.project_id !== project.id) break;
      control.closest(':popover-open')?.hidePopover();
      focusMilestone(project.id, milestone.id);
      if (action === 'add-milestone-issue') issueForm(null, null, null, false, null, { milestone_id: milestone.id });
      else if (action === 'move-milestone') write(() => reorderMilestone(project, milestone.id, control.dataset.direction));
      else if (action === 'edit-milestone') milestoneForm(milestone);
      else openForm('Remove milestone', 'remove-milestone', `<p>Remove ${escape(milestone.name)}? Its issues will stay in the project.</p>`, 'Remove milestone', milestone.id);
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
    case 'edit-issue-due-date':
      if (issue && !issueReadOnly(issue)) {
        const day = today();
        const presets = [{ id: '', name: 'No due date' }, ...[[0, 'Today'], [1, 'Tomorrow'], [7, 'In one week']].map(([offset, name]) => ({
          id: new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10), name,
        }))];
        openForm('Issue due date', 'issue-due-date', `<label>Search dates<input name="issue_date_query" type="search" autocomplete="off" maxlength="160" autofocus></label>
          <div id="issue-date-presets">${presets.map(preset => `<button type="button" class="button compact" data-action="choose-issue-date" data-date="${preset.id}">${preset.name}${preset.id ? ` · ${preset.id}` : ''}</button>`).join('')}</div>
          <p id="issue-date-matches" role="status"></p>${input('due_date', 'Custom date', issue.due_date || '', 'date')}`, 'Save date', issue.id);
        editing.version = issue.updated_at;
      }
      break;
    case 'choose-issue-date':
      if (editing?.kind === 'issue-due-date') {
        formDialog.querySelector('[name="due_date"]').value = control.dataset.date;
        formDialog.querySelector('[name="due_date"]').focus();
      }
      break;
    case 'edit-issue-labels':
      if (issue && !issueReadOnly(issue)) {
        const selected = labelsFor(issue).map(label => label.id);
        openForm('Issue labels', 'issue-labels', `<label>Search labels<input name="issue_label_query" type="search" autocomplete="off" maxlength="160" autofocus></label>
          <div id="issue-label-choices">${issueLabelField(issue.team_id, selected) || '<p>No labels available</p>'}</div>
          <p id="issue-label-matches" role="status"></p><p id="issue-label-selection" role="status">${selected.length} selected</p>
          <button type="button" class="button compact" data-action="clear-issue-labels">Clear selection</button>`, 'Save labels', issue.id);
        editing.version = issue.updated_at;
      }
      break;
    case 'clear-issue-labels':
      if (editing?.kind === 'issue-labels') {
        formDialog.querySelectorAll('[name="label_ids"]').forEach(input => { input.checked = false; });
        formDialog.querySelector('#issue-label-selection').textContent = '0 selected';
      }
      break;
    case 'search-issue-property': {
      const field = control.dataset.field;
      const source = issueDialog.querySelector(`select[data-property="${field}"]`);
      if (!issue || !source || issueReadOnly(issue)) break;
      const label = source.getAttribute('aria-label');
      const choices = [...source.options].map(option => ({ id: option.value, name: option.textContent, disabled: option.disabled }));
      openForm(`Change ${label.toLowerCase()}`, 'issue-property-search', `<label>Search ${label.toLowerCase()}<input name="property_query" type="search" autocomplete="off" maxlength="160" autofocus></label>
        <label>${label}<select name="property_value" size="8" aria-describedby="property-match-count">${source.innerHTML}</select></label>
        <p id="property-match-count" role="status">${choices.length} choices</p>`, 'Save', issue.id);
      editing.field = field;
      editing.version = issue.updated_at;
      editing.choices = choices;
      editing.propertySelection = source.value;
      formDialog.querySelector('[name="property_value"]').value = source.value;
      break;
    }
    case 'issue-subscribers':
      if (issue) write(async () => {
        const people = await api(`/api/issues/${issue.id}/subscription`);
        openForm('Issue subscribers', 'issue-subscribers', `<ul>${people.filter(person => person.subscribed).map(person => `<li>${escape(person.name)}</li>`).join('') || '<li>No subscribers</li>'}</ul>
          ${data.role !== 'guest' ? `<label>Person<select name="person_id" required>${options(people, data.viewer)}</select></label><label>Subscription<select name="subscribed"><option value="true">Subscribe</option><option value="false">Unsubscribe</option></select></label>` : '<p>You can change your subscription from the issue activity header.</p>'}`,
          data.role === 'guest' ? 'Done' : 'Update subscription', issue.id);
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
      delete filters.rules;
      if (currentRoute().milestone) replaceRouteParameter('milestone');
      document.querySelector('#issue-query').value = '';
      document.querySelectorAll('#property-filters select').forEach(select => { select.value = ''; });
      renderResults();
      break;
    }
    case 'edit-filter-rules':
      filterRulesForm();
      break;
    case 'remove-filter-rules':
      setFilterRules(null);
      break;
    case 'remove-filter': {
      const key = control.dataset.key;
      filters[key] = '';
      if (key === 'milestone' && currentRoute().milestone) replaceRouteParameter('milestone');
      document.querySelector(key === 'query' ? '#issue-query' : `[data-filter="${key}"]`).value = '';
      renderResults();
      document.querySelector('[popovertarget="property-filters"]').focus();
      break;
    }
    case 'bulk-issue-subscription':
      write(async () => {
        const ids = shownIssues().filter(issue => selection.has(issue.id)).map(issue => issue.id);
        if (!ids.length) return;
        const subscribed = control.dataset.subscribed === 'true';
        const { count } = await api('/api/issues/bulk-subscription', 'PATCH', { ids, subscribed });
        data = await api();
        renderResults();
        (main.querySelector(`#bulk-actions:not([hidden]) [data-action="bulk-issue-subscription"][data-subscribed="${!subscribed}"]`)
          || main.querySelector('[popovertarget="property-filters"]'))?.focus();
        toast(`${subscribed ? 'Subscribed to' : 'Unsubscribed from'} ${count} ${count === 1 ? 'issue' : 'issues'}`);
      });
      break;
    case 'clear-selection': clearIssueSelection(); break;
    case 'clear-collapsed-selection': {
      const links = visibleIssueLinks();
      const visible = new Set(links.map(link => link.dataset.issueLink));
      const hidden = [...selection].filter(id => !visible.has(id));
      setIssueSelection(shownIssues(), hidden, false);
      (main.querySelector('#bulk-actions:not([hidden]) [data-action="clear-selection"]')
        || links[0] || main.querySelector('#issue-results .lane-toggle'))?.focus({ preventScroll: true });
      break;
    }
    case 'bulk-archive': applySelection('archived', context().page !== 'archive'); break;
    case 'delete-selected-issues': selectedIssueLifecycleForm(true); break;
    case 'recover-selected-issues': selectedIssueLifecycleForm(false); break;
    case 'create-issue':
      if (searchDialog.open) searchDialog.close();
      issueForm();
      break;
    case 'create-project': projectForm(); break;
    case 'manage-project-teams': {
      const project = context().item;
      if (project?.can_edit) projectForm(project, 'team_ids');
      break;
    }
    case 'transfer-project-ownership': write(() => openProjectOwnership(context().item)); break;
    case 'back-project-ownership': {
      const form = control.form;
      editing.confirmOwner = undefined;
      form.querySelector('#project-owner-review').hidden = true;
      form.querySelector('#project-owner-picker').hidden = false;
      form.querySelector('[type="submit"]').textContent = 'Review transfer';
      form.elements.project_owner_query.focus();
      break;
    }
    case 'back-project-team-review': resetProjectTeamReview(control.form); break;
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
    case 'manage-project-initiatives': projectInitiativesForm(context().item); break;
    case 'manage-project-labels': projectLabelsForm(context().item); break;
    case 'toggle-project-label-create': {
      const form = control.form;
      const fields = form.querySelector('#new-project-label');
      const open = fields.hidden;
      fields.hidden = fields.disabled = !open;
      control.setAttribute('aria-expanded', String(open));
      control.textContent = open ? 'Cancel new label' : 'New label';
      const submit = form.querySelector('button[type="submit"]');
      submit.textContent = open ? 'Create and save' : 'Save labels';
      submit.disabled = !open && !form.querySelector('#project-label-fields');
      if (open) form.elements.new_label_name.focus();
      break;
    }
    case 'project-label-settings':
      dismissForm();
      location.hash = '#settings/project-labels';
      break;
    case 'revise-initiative-projects': {
      const form = control.form;
      form.querySelector('#initiative-project-review').hidden = true;
      form.querySelector('#initiative-project-picker').hidden = false;
      form.querySelector('button[type="submit"]').textContent = editing.kind === 'project-initiatives' ? 'Save initiatives' : 'Save projects';
      form.elements.initiative_project_query.focus();
      break;
    }
    case 'post-initiative-update': if (context().item) initiativeUpdateForm(context().item); break;
    case 'initiative-subscribers':
      write(async () => {
        const result = await api(`/api/initiatives/${control.dataset.id}/subscription`);
        openForm('Initiative subscribers', 'initiative-subscribers', `<ul>${result.people.filter(person => person.subscribed).map(person => `<li>${escape(person.name)}</li>`).join('') || '<li>No subscribers</li>'}</ul>
          ${result.can_manage ? `<label>Person<select name="person_id" required>${options(result.people, data.viewer)}</select></label><label>Subscription<select name="subscribed"><option value="true">Subscribe</option><option value="false">Unsubscribe</option></select></label>` : '<p>You can manage your own subscription with Follow.</p>'}`,
          result.can_manage ? 'Update subscription' : 'Done', control.dataset.id);
        editing.canManage = result.can_manage;
      });
      break;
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
      for (const key of projectViewFilters) state[key] = '';
      delete state.rules;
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
    case 'roadmap-project-dates': {
      const { roadmapRow, roadmapGroup } = control.closest('[data-roadmap-row]').dataset;
      const collection = projectCollection();
      const state = collection ? projectDisplay(collection) : roadmap;
      state.pivot = Number(control.dataset.day);
      render();
      const bar = main.querySelector(`[data-roadmap-row="${CSS.escape(roadmapRow)}"][data-roadmap-group="${CSS.escape(roadmapGroup)}"] .roadmap-bar`);
      bar?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      (bar || main.querySelector('.roadmap-viewport'))?.focus({ preventScroll: true });
      break;
    }
    case 'roadmap-dependencies':
    case 'roadmap-cycles': {
      const collection = projectCollection();
      const state = collection ? projectDisplay(collection) : roadmap;
      if (action === 'roadmap-cycles') state.showCycles = !state.showCycles;
      else state.showDependencies = state.showDependencies === false;
      render();
      main.querySelector(`[data-action="${action}"]`)?.focus({ preventScroll: true });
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
    case 'edit-project': {
      const project = control.dataset.id ? get('projects', control.dataset.id) : context().item;
      control.closest(':popover-open')?.hidePopover();
      if (project?.can_edit) projectForm(project, control.dataset.field);
      break;
    }
    case 'edit-project-property': editProjectProperty(context().item, control.dataset.field, control); break;
    case 'cancel-project-property': cancelProjectProperty(); break;
    case 'copy-project-link': {
      const project = get('projects', control.dataset.id);
      control.closest(':popover-open')?.hidePopover();
      if (project) write(async () => {
        await navigator.clipboard.writeText(new URL(`#projects/${project.id}`, location.href).href);
        toast('Project link copied');
      });
      break;
    }
    case 'copy-project-id': {
      const project = get('projects', control.dataset.id);
      if (project) write(async () => {
        await navigator.clipboard.writeText(project.id);
        toast('Project ID copied');
      });
      break;
    }
    case 'project-list-change':
      control.closest(':popover-open')?.hidePopover();
      projectListChangeForm(control.dataset.property, control.dataset.id);
      break;
    case 'manage-project-members':
      control.closest(':popover-open')?.hidePopover();
      projectMembersForm(get('projects', control.dataset.id));
      break;
    case 'clear-project-selection':
      projectSelection.clear();
      renderProjectSelection();
      main.querySelector('#project-select-all')?.focus({ preventScroll: true });
      break;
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
    case 'connect-roadmap-project':
      if (!event.detail || control !== draggedDependencyHandle) projectDependencyForm(get('projects', control.dataset.id), undefined, control);
      break;
    case 'view-project-dependency': viewProjectDependency(get('projects', control.dataset.id), get('projects', control.dataset.target)); break;
    case 'roadmap-dependency-menu': openRoadmapDependencyMenu(control); break;
    case 'roadmap-dependency-details':
    case 'roadmap-dependency-remove':
      control.closest(':popover-open')?.hidePopover();
      viewProjectDependency(get('projects', control.dataset.id), get('projects', control.dataset.target),
        { connector: true, remove: action === 'roadmap-dependency-remove' });
      break;
    case 'edit-cycle': cycleForm(context().item); break;
    case 'add-issues-to-cycle': {
      const cycle = context().item;
      if (cycle && !cycle.archived_at) cycleIssuesForm(cycle);
      break;
    }
    case 'remove-cycle': {
      const cycle = context().item;
      if (cycle) write(() => removeCycleForm(cycle));
      break;
    }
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
    case 'copy-issue-branch':
      if (issue) write(async () => {
        await navigator.clipboard.writeText(branchName(issue));
        document.querySelector('#issue-actions:popover-open')?.hidePopover();
        toast('Branch name copied');
      });
      break;
    case 'copy-issue-id':
      if (issue) write(async () => {
        await navigator.clipboard.writeText(issue.identifier);
        toast(`${issue.identifier} copied`);
      });
      break;
    case 'merge-issue': issueMergeForm(issue); break;
    case 'create-child': if (issue) issueForm(null, issue); break;
    case 'toggle-sub-issues': {
      if (!issue) break;
      const collapsed = toggleCollapsedGroup(subIssueCollapseKey(issue));
      control.setAttribute('aria-expanded', String(!collapsed));
      issueDialog.querySelector('#issue-sub-issue-list').hidden = collapsed;
      break;
    }
    case 'move-sub-issue':
      if (issue && !issueReadOnly(issue)) write(() => moveSubIssue(issue, control));
      break;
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
    case 'add-project-view': projectViewForm(context().item); break;
    case 'manage-project-view-order': projectTabOrderForm(context().item); break;
    case 'move-project-tab': write(() => changeProjectTabOrder(control), control.form); break;
    case 'detach-project-view': {
      const view = get('views', control.dataset.id);
      if (!view?.config.attached || !view.can_manage) break;
      openForm('Keep as private view', 'detach-project-view', '<p>Remove this tab from the project and keep the view in your saved views?</p>', 'Make private', view.id);
      editing.view = view;
      break;
    }
    case 'create-view': catalogViewForm(control.dataset.scope); break;
    case 'share-view': {
      const view = control.dataset.id ? get('views', control.dataset.id) : savedView();
      control.closest(':popover-open')?.hidePopover();
      if (view) viewAccessForm(view);
      break;
    }
    case 'follow-saved-view': {
      const view = get('views', control.dataset.id);
      if (!view || view.can_manage) break;
      const inDialog = formDialog.contains(control);
      control.closest(':popover-open')?.hidePopover();
      write(async () => {
        const { subscribed } = await api(`/api/views/${view.id}/subscription`, 'PATCH', { subscribed: !view.subscribed });
        await refreshQueueState();
        const label = subscribed ? 'Unfollow view' : 'Follow view';
        if (inDialog && formDialog.open) control.textContent = label;
        else main.querySelector(`[popovertarget="saved-view-actions-${CSS.escape(view.id)}"]`)?.focus({ preventScroll: true });
        toast(subscribed ? 'Following view' : 'Unfollowed view');
      });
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
    case 'move-saved-view': {
      const { id, anchor, direction } = control.dataset;
      if (!anchor) break;
      control.closest(':popover-open')?.hidePopover();
      write(async () => {
        await api('/api/views/order', 'PATCH', { id, anchor, direction });
        await refreshQueueState();
        main.querySelector(`[popovertarget="saved-view-actions-${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
        toast('View moved');
      });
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
    case 'reset-issue-view': {
      const config = savedView()?.config;
      if (!config) break;
      applyIssueRouteConfig(config);
      selection.clear();
      selectionAnchor = rangeBase = previewId = highlightedIssueId = undefined;
      quickIssue = undefined;
      render();
      main.querySelector('[popovertarget="display-options"]')?.focus({ preventScroll: true });
      break;
    }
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
  if (event.target.name === 'issue_date_query' && editing?.kind === 'issue-due-date') {
    const words = event.target.value.trim().toLocaleLowerCase().split(/\s+/);
    const buttons = [...event.target.form.querySelectorAll('#issue-date-presets button')];
    for (const button of buttons) button.hidden = !words.every(word => button.textContent.toLocaleLowerCase().includes(word));
    event.target.form.querySelector('#issue-date-matches').textContent = buttons.some(button => !button.hidden) ? '' : 'No matching presets. Choose a custom date below.';
  }

  if (event.target.name === 'issue_label_query' && editing?.kind === 'issue-labels') {
    const words = event.target.value.trim().toLocaleLowerCase().split(/\s+/);
    const rows = [...event.target.form.querySelectorAll('#issue-label-choices label')];
    for (const row of rows) row.hidden = !words.every(word => row.textContent.toLocaleLowerCase().includes(word));
    const count = rows.filter(row => !row.hidden).length;
    event.target.form.querySelector('#issue-label-matches').textContent = count ? `${count} matching labels` : 'No matches';
  }
  if (event.target.name === 'label_ids' && editing?.kind === 'issue-labels') {
    event.target.form.querySelector('#issue-label-selection').textContent = `${new FormData(event.target.form).getAll('label_ids').length} selected`;
  }

  if (event.target.name === 'property_query' && editing?.kind === 'issue-property-search') {
    const form = event.target.form;
    const select = form.elements.property_value;
    const selected = select.value;
    const words = event.target.value.trim().toLocaleLowerCase().split(/\s+/);
    const choices = editing.choices.filter(choice => words.every(word => choice.name.toLocaleLowerCase().includes(word)));
    select.innerHTML = choices.map(choice => `<option value="${escape(choice.id)}" ${choice.disabled ? 'disabled' : ''}>${escape(choice.name)}</option>`).join('');
    if (choices.some(choice => choice.id === selected)) select.value = selected;
    else select.value = choices.find(choice => !choice.disabled)?.id ?? '';
    form.querySelector('#property-match-count').textContent = choices.length ? `${choices.length} choices` : 'No matches';
    form.querySelector('[type="submit"]').disabled = !choices.some(choice => !choice.disabled);
  }

  if (event.target.matches('#composer-template-picker input')) {
    renderComposerTemplates(event.target.closest('#composer-template-picker'));
    return;
  }
  if (event.target.name === 'project_label_query') {
    const query = event.target.value.trim().toLocaleLowerCase();
    const groups = [...event.target.form.querySelectorAll('#project-label-fields .checklist')];
    for (const group of groups) {
      const labels = [...group.querySelectorAll('label')];
      const matchesGroup = group.querySelector('legend').textContent.toLocaleLowerCase().includes(query);
      for (const label of labels) label.hidden = !matchesGroup && !label.textContent.toLocaleLowerCase().includes(query);
      group.hidden = labels.every(label => label.hidden);
    }
    event.target.form.querySelector('#project-label-empty').hidden = groups.some(group => !group.hidden);
  }
  if (event.target.name === 'project_member_query' && editing?.kind === 'project-members') {
    const query = event.target.value.trim().toLocaleLowerCase();
    const labels = [...event.target.form.querySelectorAll('#project-member-options label')];
    for (const label of labels) label.hidden = !label.textContent.toLocaleLowerCase().includes(query);
    event.target.form.querySelector('#project-member-empty').hidden = labels.some(label => !label.hidden);
  }
  if (event.target.name === 'initiative_hierarchy_query') {
    const query = event.target.value.trim().toLowerCase();
    for (const label of event.target.form.querySelectorAll('.checklist label')) label.hidden = !label.textContent.toLowerCase().includes(query);
  }
  if (['project_document_query', 'project_owner_query'].includes(event.target.name)) {
    const { form, value } = event.target;
    const query = value.trim().toLowerCase();
    const labels = [...form.querySelectorAll('.project-document-picker label')];
    for (const label of labels) {
      label.hidden = !label.textContent.toLowerCase().includes(query);
      if (label.hidden) label.querySelector('input').checked = false;
    }
    const visible = labels.some(label => !label.hidden);
    form.querySelector('#project-document-empty, #project-owner-empty').hidden = visible;
    form.querySelector('[type="submit"]').disabled = !visible;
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
  if (['query', 'accountQuery'].includes(event.target.dataset.requestFilter)) {
    customerFilters[event.target.dataset.requestFilter] = event.target.value;
    refreshCustomerRows();
  }
  if (event.target.name === 'tracking_query' && editing?.kind === 'customer-request') {
    const input = event.target;
    const select = input.form.elements.issue_id;
    select.innerHTML = trackingIssueOptions(editing.candidates, input.value, select.value, editing.request.linked_issue);
  }
  if (event.target.form?.matches('[data-intake-response]')) {
    const request = requestState(event.target.form);
    if (request?.config && activeIntakeRequest(request)) request.values = syncResponseFields(event.target.form, request.config);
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
  if (event.target.id === 'issue-query-mode') {
    filters.querySyntax = event.target.value;
    renderResults();
    return;
  }
  if (event.target.name === 'merge_target_id' && editing?.kind === 'issue-merge') {
    clearIssueMergeReview(event.target.form);
    updateIssuePickerPreview(event.target.value);
  }
  const bulkField = event.target;
  if (bulkField.form?.id === 'editor-form' && editing?.kind === 'edit-selected-issues') {
    const form = bulkField.form;
    if (bulkField.name === 'project_id') {
      form.querySelector('[data-bulk-milestones]').innerHTML = bulkField.value === 'none' ? '' : bulkMilestoneField(bulkField.value || editing.commonProject);
    }
    if (bulkField.name === 'due_action') {
      const showDate = bulkField.value === 'set';
      form.querySelector('[data-bulk-due-date]').hidden = form.elements.due_date.disabled = !showDate;
      form.elements.due_date.required = showDate;
    }
    if (bulkField.checked && ['add_labels', 'remove_labels'].includes(bulkField.name)) {
      const opposite = bulkField.name === 'add_labels' ? 'remove_labels' : 'add_labels';
      const matching = form.querySelector(`[name="${opposite}"][value="${CSS.escape(bulkField.value)}"]`);
      if (matching) matching.checked = false;
    }
  }
  if (['search-entity', 'search-team'].includes(event.target.id)) searchResults(searchDialog.querySelector('#workspace-search').value);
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
  if (requestFilter && !['query', 'accountQuery'].includes(requestFilter)) {
    customerFilters[requestFilter] = event.target.value;
    refreshCustomerRows();
  }
  if (event.target.form?.matches('[data-intake-response]')) {
    const request = requestState(event.target.form);
    if (request?.config && activeIntakeRequest(request)) request.values = syncResponseFields(event.target.form, request.config);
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
  if (event.target.matches('#select-deleted-issues, [data-select-deleted-issue]')) {
    const control = event.target;
    const checked = control.checked;
    const inputs = control.id === 'select-deleted-issues' ? main.querySelectorAll('[data-select-deleted-issue]') : [control];
    for (const input of inputs) {
      input.checked = checked;
      if (checked) deletedIssueSelection.add(input.value);
      else deletedIssueSelection.delete(input.value);
    }
    updateDeletedIssueSelection();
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
  if (editing?.kind === 'project-schedule' && target.form?.id === 'editor-form' && ['start_date', 'target_date', 'cascade'].includes(target.name)) {
    editing.schedulePreview = undefined;
    target.form.querySelector('#project-schedule-preview').hidden = true;
    target.form.querySelector('button[type="submit"]').textContent = 'Preview dates';
  }
  if (editing?.kind === 'add-project-dependency' && target.form?.id === 'editor-form' && ['project', 'direction'].includes(target.name)) {
    updateDependencyDatePreview(target.form);
  }
  if (target.id === 'project-select-all' || target.dataset.projectCheck) {
    if (target.id === 'project-select-all') {
      projectSelection.clear();
      const ids = [...new Set([...main.querySelectorAll('[data-project-check]')].map(box => box.dataset.projectCheck))];
      if (target.checked) for (const id of ids.slice(0, 500)) projectSelection.add(id);
      if (target.checked && ids.length > 500) toast('Selected the first 500 editable projects');
    } else if (!target.checked) projectSelection.delete(target.dataset.projectCheck);
    else if (projectSelection.size < 500) projectSelection.add(target.dataset.projectCheck);
    else toast('Select up to 500 projects');
    renderProjectSelection();
    return;
  }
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
  if (['view-catalog-grouped', 'view-catalog-owner', 'view-catalog-order'].includes(target.id)) {
    const key = target.id === 'view-catalog-grouped' ? 'grouped' : 'owner';
    const catalog = viewCatalogSettings();
    const updates = target.id === 'view-catalog-order' ? { sort: target.value, descending: false } : { [key]: target.checked };
    if (updates.owner === false && catalog.sort === 'owner') Object.assign(updates, { sort: 'name', descending: false });
    localStorage.setItem(viewCatalogKey(), JSON.stringify({ ...catalog, ...updates }));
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
  if (collection && target.dataset.projectBoardStatus) {
    const project = get('projects', target.dataset.projectBoardStatus);
    if (!project?.can_edit) return;
    const status = target.value;
    target.value = project.status;
    if (status === project.status) return;
    write(async () => {
      await api(`/api/projects/${project.id}/status`, 'PATCH', { status, version: project.version });
      await refreshQueueState();
      const next = main.querySelector(`[data-project-board-status="${CSS.escape(project.id)}"]`);
      const board = main.querySelector('.project-board');
      if (next) next.focus();
      else (board || main.querySelector('[popovertarget="project-filters"]'))?.focus({ preventScroll: true });
      toast(`${project.name} moved to ${projectStatusName(status)}`);
    });
    return;
  }
  if (collection && (target.dataset.projectFilter || target.dataset.projectColumn || target.dataset.projectPin || target.dataset.projectGroupColumn
      || ['project-list-layout', 'project-order', 'project-descending', 'project-board-group', 'project-board-empty', 'project-list-group'].includes(target.id))) {
    const state = projectDisplay(collection);
    const key = target.dataset.projectFilter;
    if (key) state[key] = target.value;
    else if (target.id === 'project-list-layout') state.layout = target.value;
    else if (target.id === 'project-board-group') state.group = target.value;
    else if (target.id === 'project-board-empty') state.showEmpty = target.checked;
    else if (target.id === 'project-list-group') state.listGroup = target.value;
    else if (target.dataset.projectGroupColumn) {
      const group = target.dataset.projectGroupColumn;
      state.labelColumns = target.checked ? [...state.labelColumns, group] : state.labelColumns.filter(id => id !== group);
    }
    else if (target.dataset.projectColumn) {
      const column = target.dataset.projectColumn;
      state.hidden = target.checked ? state.hidden.filter(key => key !== column) : [...state.hidden, column];
      if (!target.checked) state.pinned = state.pinned.filter(key => key !== column);
    } else if (target.dataset.projectPin) {
      const column = target.dataset.projectPin;
      state.pinned = target.checked ? [...state.pinned, column] : state.pinned.filter(key => key !== column);
    }
    else if (target.id === 'project-descending') state.descending = target.checked;
    else {
      state.sort = target.value;
      state.descending = false;
    }
    render();
    main.querySelector(`[popovertarget="${key ? 'project-filters' : 'project-display'}"]`)?.click();
    const field = key ? main.querySelector(`[data-project-filter="${key}"]`)
      : target.dataset.projectGroupColumn ? main.querySelector(`[data-project-group-column="${CSS.escape(target.dataset.projectGroupColumn)}"]`)
        : document.getElementById(target.id);
    field?.focus({ preventScroll: true });
    return;
  }
  const roadmapField = { 'roadmap-scale': 'zoom', 'roadmap-group': 'timelineGroup', 'roadmap-schedule': 'timelineSchedule', 'initiative-project-layout': 'layout', 'initiative-project-status': 'status',
    'initiative-project-link-scope': 'linkScope', 'initiative-project-dependency': 'dependency' }[target.id];
  if (roadmapField) {
    const state = collection ? projectDisplay(collection) : roadmap;
    const viewport = roadmapField === 'zoom' && main.querySelector('.roadmap-viewport');
    if (viewport) state.pivot = roadmapCenterDay(viewport);
    state[roadmapField] = target.value;
    render();
    document.getElementById(target.id)?.focus({ preventScroll: true });
  }
  if (target.name === 'team_id' && editing?.kind === 'initiative' && target.form?.id === 'editor-form') {
    document.querySelector('#initiative-owner-field').innerHTML = initiativeOwnerField(target.value, target.form.elements.owner_id.value);
    document.querySelector('#initiative-label-field').innerHTML = initiativeLabelField(target.value, new FormData(target.form).getAll('label_ids'));
  }
  if (target.name === 'team_ids' && editing?.kind === 'project' && target.form?.id === 'editor-form') {
    const fields = new FormData(target.form);
    target.form.querySelector('#project-label-fields').innerHTML = projectLabelFields(fields.getAll('team_ids'), fields.getAll('label_ids'), get('projects', editing.id)?.label_ids);
    const templateField = target.form.querySelector('#project-template-field');
    if (templateField) {
      const id = fields.get('template_id');
      templateField.innerHTML = projectTemplateField(fields.getAll('team_ids'), id);
      if (!target.form.elements.template_id?.value) applyProjectTemplate(target.form, '');
    }
  }
  if (target.name === 'template_id' && editing?.kind === 'project' && !editing.id) applyProjectTemplate(target.form, target.value);
  if (target.name === 'replacement_id' && editing?.kind === 'replace-project-status') resetProjectStatusReplacement(target.form);
  if (target.name === 'label_ids' && target.checked) {
    const group = target.closest('[data-project-label-mode="single"]');
    for (const checkbox of group?.querySelectorAll('input:checked') || []) if (checkbox !== target) checkbox.checked = false;
  }
  if (target.name === 'new_label_team' || target.name === 'new_label_group') {
    const form = target.form;
    if (target.name === 'new_label_team') form.querySelector('#new-project-label-group').innerHTML = newProjectLabelGroupField(target.value || null);
    const group = get('projectLabelGroups', form.elements.new_label_group.value);
    form.querySelector('#new-project-label-hint').hidden = group?.selection_mode !== 'single';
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
  if (target.name === 'estimate_enabled' && editing?.kind === 'estimate-settings') {
    target.form.querySelector('.estimate-settings-fields').disabled = !target.checked;
  }
  if (target.matches('input[data-select-issue], input[data-select-issue-group], #select-all')) {
    const issues = shownIssues();
    const group = target.matches('[data-select-issue-group]') && groupedIssues(issues, issueSwimlane() || issueGrouping()).find(group => group.key === target.value);
    const single = target.matches('[data-select-issue]');
    const ids = single ? [target.value] : (group?.issues || issues).map(issue => issue.id);
    if (single || group || target.id === 'select-all') setIssueSelection(issues, ids, target.checked, single ? target.value : undefined);
  }
  if (target.dataset.bulk && target.value) {
    const property = target.dataset.bulk;
    const value = property === 'priority' ? Number(target.value) : target.value === 'none' ? null : target.value;
    target.value = '';
    applySelection(property, value);
  }
  if (target.name === 'property_value' && editing?.kind === 'issue-property-search') editing.propertySelection = target.value;
  if (target.name === 'template_scope' && editing?.kind === 'issue-template' && !editing.id) {
    const values = new FormData(target.form);
    const team = get('teams', target.value);
    const labelIds = values.getAll('label_ids').filter(id => {
      const label = get('labels', id);
      return label && !label.archived_at && (!label.team_id || label.team_id === team?.id);
    });
    const draft = { name: values.get('name'), config: {
      title: values.get('title'), description: values.get('description'),
      priority: values.get('priority') === '' ? null : Number(values.get('priority')), label_ids: labelIds,
    } };
    const baseline = editing.dismissBaseline;
    templateEditor(team, draft, false, true);
    editing.dismissBaseline = baseline;
    formDialog.querySelector('[name="template_scope"]')?.focus();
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
    const key = target.dataset.filter;
    if (['group', 'swimlane'].includes(key) && filters[key] !== target.value) quickIssue = undefined;
    filters[key] = target.value;
    if (key === 'sort') document.querySelector('[data-filter="sortDirection"]').disabled = issueOrdering() === 'manual';
    if (key === 'group' && layout === 'board') {
      if (filters.swimlane === issueGrouping()) filters.swimlane = '';
      const laneControl = document.querySelector('[data-filter="swimlane"]');
      if (laneControl) laneControl.closest('label').outerHTML = swimlaneField();
    }
    if (target.dataset.filter === 'milestone' && context().section === 'issues') replaceRouteParameter('milestone', target.value);
    renderResults();
  }
  if (target.dataset.display) {
    saveIssueDisplay({ ...displayPreferences(), [target.dataset.display]: target.checked });
    renderResults();
  }
  if (target.name === 'team_id' && editing?.kind === 'issue' && target.closest('#editor-form')) {
    restoreTemplateFields(target.form);
    for (const key of ['status_id', 'project_id', 'assignee_id', 'estimate', 'label_ids']) editing.templateOverrides.delete(key);
    const selectedProject = target.form.elements.project_id.value;
    const project = context().page === 'projects' && projectsFor(target.value).some(item => item.id === selectedProject) ? selectedProject : '';
    const milestone = project && target.form.elements.milestone_id?.value;
    document.querySelector('#status-field').innerHTML = statusField(target.value, null, !editing.id);
    document.querySelector('#project-field').innerHTML = projectField(target.value, project);
    document.querySelector('#milestone-field').innerHTML = milestoneField(project, milestone);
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
      applyDefaultIssueTemplate(target.form, target.value, Boolean(project));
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
  if (form.id === 'audit-filters') {
    event.preventDefault();
    const params = new URLSearchParams([...new FormData(form)].filter(([, value]) => value.trim()));
    focusAuditResults = auditLink(params);
    if (location.hash === focusAuditResults) render();
    else location.hash = focusAuditResults;
    return;
  }
  if (form.id === 'cycle-capacity-filters') {
    event.preventDefault();
    const params = new URLSearchParams(new FormData(form));
    if (!params.get('unit')) params.delete('unit');
    focusInsightsReport = `#${scope}?${params}`;
    if (location.hash === focusInsightsReport) render();
    else location.hash = focusInsightsReport;
    return;
  }
  if (form.id === 'insights-filters') {
    event.preventDefault();
    const next = new URLSearchParams(insightsParams(form));
    const previous = new URLSearchParams(location.hash.split('?')[1]);
    for (const key of ['edit_dashboard', 'edit_chart', 'edit_version']) {
      if (previous.has(key)) next.set(key, previous.get(key));
    }
    focusInsightsReport = `#${scope}?${next}`;
    if (location.hash === focusInsightsReport) render();
    else location.hash = focusInsightsReport;
    return;
  }
  if (form.id === 'customer-message-form') {
    event.preventDefault();
    write(() => sendRequestMessage(form), form);
    return;
  }
  if (form.matches('[data-intake-response]')) {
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
  if (form.id === 'project-inline-editor') {
    event.preventDefault();
    write(() => submitProjectProperty(form), form);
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
      if (editing.kind === 'cycle-issues-add') return submitCycleIssues();
      if (editing.kind === 'remove-cycle') {
        const { id, version, teamId } = editing;
        await api(`/api/cycles/${id}/removal`, 'DELETE', { version });
        formDialog.close();
        data = await api();
        location.hash = `#team/${encodeURIComponent(teamId)}/cycles`;
        toast('Cycle removed');
        return;
      }
      if (editing.kind.startsWith('insight-')) return submitInsightDashboard(form);
      if (editing.kind === 'workspace-team') return submitWorkspaceTeam(form);
      if (editing.kind === 'team-owner-role') return submitTeamOwner();
      if (editing.kind === 'team-default-view') return submitTeamDefaultView(form);
      if (editing.kind === 'board-issue-move') return submitBoardMove(form);
      if (editing.kind === 'issue-lane-order') return submitIssueLaneOrder();
      if (['workspace-member-role', 'workspace-member-access'].includes(editing.kind)) return submitWorkspaceMemberChange(form);
      if (editing.kind === 'workspace-identity') {
        const fields = Object.fromEntries(new FormData(form));
        await api('/api/settings/identity', 'PATCH', { ...fields, version: editing.version });
        formDialog.close();
        await refreshQueueState();
        main.querySelector('[data-action="edit-workspace-identity"]')?.focus({ preventScroll: true });
        toast('Workspace identity saved');
        return;
      }
      if (editing.kind === 'cycle-availability') {
        const { id, personId, version } = editing;
        const values = new FormData(form);
        const origin = location.hash;
        await api(`/api/cycles/${encodeURIComponent(id)}/availability/${encodeURIComponent(personId)}`, 'PATCH', {
          version, workingDays: values.getAll('workingDays').map(Number),
          dailyMinutes: Math.round(Number(values.get('dailyHours')) * 60),
          daysOff: values.get('daysOff').split(/\s+/).filter(Boolean),
        });
        formDialog.close();
        if (location.hash === origin) focusCycleAvailability = { route: origin };
        await refreshQueueState();
        toast('Availability saved');
        return;
      }
      if (editing.kind === 'favorite-folder') return submitFavoriteFolder(form);
      if (editing.kind === 'move-favorite') return updateFavoritePlacement(editing.favorite, { folder_id: form.elements.folder_id.value || null }, form);
      if (editing.kind === 'delete-issue') return submitIssueDeletion();
      if (editing.kind === 'selected-issue-lifecycle') return submitSelectedIssueLifecycle();
      if (editing.kind === 'change-password') {
        if (form.elements.new_password.value !== form.elements.confirm_password.value) throw new Error('The new passwords must match.');
        await api('/api/account/password', 'POST', { current_password: form.elements.current_password.value, new_password: form.elements.new_password.value });
        formDialog.close();
        formDialog.replaceChildren();
        (sidebar.querySelector('.profile-trigger') || sidebar.querySelector('[data-action="appearance-preferences"]'))?.focus();
        toast('Password changed. Other sessions signed out.');
        return;
      }
      if (editing.kind === 'account-sessions') { formDialog.close(); return; }
      if (editing.kind === 'revoke-account-session') {
        await api(`/api/sessions/${editing.id}`, 'DELETE', {});
        formDialog.close();
        toast('Sessions signed out');
        (sidebar.querySelector('.profile-trigger') || sidebar.querySelector('[data-action="appearance-preferences"]'))?.focus();
        return;
      }
      if (editing.kind === 'appearance') {
        data.appearance = await api('/api/appearance', 'PATCH', {
          theme: form.elements.theme.value, density: form.elements.density.value, version: editing.version, single_key_shortcuts: form.elements.single_key_shortcuts.checked,
        });
        formDialog.close();
        renderSidebar();
        (sidebar.querySelector('.profile-trigger') || sidebar.querySelector('[data-action="appearance-preferences"]'))?.focus();
        main.querySelector('[data-cycle-progress]')?.dispatchEvent(new Event('cycle-progress-theme'));
        toast('Appearance saved');
        return;
      }
      if (editing.kind === 'profile') {
        await api('/api/profile', 'PATCH', { ...Object.fromEntries(new FormData(form)), ...editing.previous });
        formDialog.close();
        await refreshQueueState();
        sidebar.querySelector('.profile-trigger')?.focus();
        toast('Profile saved');
        return;
      }
      if (editing.kind === 'filter-rules') {
        const rules = editing.rules.value();
        formDialog.close();
        setFilterRules(rules);
        return;
      }
      if (['automation', 'delete-automation'].includes(editing.kind)) {
        const { id, kind, version } = editing;
        const remove = kind === 'delete-automation';
        await api(`/api/automations${id ? `/${id}` : ''}`, remove ? 'DELETE' : id ? 'PATCH' : 'POST', { ...(remove ? {} : automationInput(form)), version });
        formDialog.close();
        await refreshQueueState();
        toast(remove ? 'Automation deleted' : 'Automation saved');
        return;
      }
      if (editing.kind === 'api-keys') { formDialog.close(); return; }
      if (['create-api-key', 'revoke-api-key', 'webhook', 'webhook-secret', 'remove-webhook'].includes(editing.kind)) {
        const { id, kind, version } = editing;
        const values = new FormData(form);
        const onPage = currentRoute().page === 'settings/api';
        let result;
        if (kind === 'create-api-key') {
          result = await api('/api/api-keys', 'POST', Object.fromEntries(values));
          showSecret('API key ready', 'Use this key to sign in to the Relay API.', result.key);
        } else if (kind === 'revoke-api-key') {
          await api(`/api/api-keys/${id}`, 'DELETE', {});
          if (onPage) formDialog.close();
          else await showApiKeys();
          toast('API key revoked');
        } else if (kind === 'webhook') {
          result = await api(`/api/webhooks${id ? `/${id}` : ''}`, id ? 'PATCH' : 'POST', { name: values.get('name'), url: values.get('url'), team_id: values.get('team_id') || null,
            resources: values.getAll('resources'), ...(id ? { enabled: values.has('enabled'), version } : {}) });
          if (id) formDialog.close();
          else showSecret('Webhook ready', 'Use this secret to check that deliveries come from Relay.', result.secret);
          if (id) toast('Webhook saved');
        } else if (kind === 'webhook-secret') {
          result = await api(`/api/webhooks/${id}/secret`, 'POST', {});
          showSecret('New signing secret', 'Add this secret to the service that receives deliveries.', result.secret);
        } else {
          await api(`/api/webhooks/${id}`, 'DELETE', {});
          formDialog.close();
          toast('Webhook deleted');
        }
        if (onPage) {
          await showDeveloperSettings();
          if (!formDialog.open) main.querySelector(kind.includes('api-key') ? '#api-keys' : '#webhooks')?.focus({ preventScroll: true });
        }
        return;
      }
      if (['connect-repository', 'disconnect-repository'].includes(editing.kind)) {
        const { id } = editing;
        const result = await api(`/api/github/repositories${id ? `/${id}` : ''}`, id ? 'DELETE' : 'POST', id ? {} : { repository: form.elements.repository.value });
        formDialog.close();
        await refreshQueueState();
        main.querySelector('#repositories')?.focus({ preventScroll: true });
        toast(id ? 'Repository disconnected' : `${result.name} connected with ${result.linked} linked pull ${result.linked === 1 ? 'request' : 'requests'}`);
        return;
      }
      if (editing.kind === 'import-issues') {
        const state = editing;
        const team_id = form.elements.team_id.value;
        if (state.ready) {
          const { imported } = await api('/api/issues/import', 'POST', { ...state.ready, key: state.key });
          formDialog.close();
          await refreshQueueState();
          location.hash = `#team/${team_id}`;
          toast(`${imported} ${imported === 1 ? 'issue' : 'issues'} imported`);
          return;
        }
        const { rows, ignored } = readIssueCsv(await form.elements.file.files[0].text());
        const result = await api('/api/issues/import', 'POST', { team_id, rows, preview: true });
        if (editing !== state) return;
        form.querySelector('[data-import-preview]').innerHTML = importPreview(result, ignored);
        if (!result.invalid) {
          Object.assign(state, { ready: { team_id, rows }, key: crypto.randomUUID() });
          form.querySelector('[type=submit]').textContent = `Import ${rows.length} ${rows.length === 1 ? 'issue' : 'issues'}`;
        }
        return;
      }
      if (['release', 'release-issues', 'delete-release'].includes(editing.kind)) {
        const { id, kind, revision } = editing;
        const values = new FormData(form);
        const saved = await api(`/api/releases${id ? `/${id}` : ''}${kind === 'release-issues' ? '/issues' : ''}`,
          kind === 'delete-release' ? 'DELETE' : id ? 'PATCH' : 'POST',
          kind === 'release-issues' ? { issue_ids: values.getAll('issue_ids'), revision } : { ...Object.fromEntries(values), revision });
        formDialog.close();
        await refreshQueueState();
        if (kind === 'delete-release') location.hash = '#releases';
        else if (!id) location.hash = `#releases/${saved.id}`;
        toast(kind === 'delete-release' ? 'Release deleted' : 'Release saved');
        return;
      }
      if (editing.kind === 'project-list-change') return submitProjectListChange(form);
      if (editing.kind === 'project-members') return submitProjectMembers(form);
      if (editing.kind === 'project-initiatives') return submitProjectInitiatives(form);
      if (editing.kind === 'project-labels') return submitProjectLabels(form);
      if (editing.kind === 'project-template') return submitProjectTemplate(form);
      if (editing.kind === 'project-status') return updateProjectStatusSetting(editing.id, { ...Object.fromEntries(new FormData(form)), version: editing.version });
      if (editing.kind === 'transfer-project-ownership') return submitProjectOwnership(form);
      if (editing.kind === 'replace-project-status') return submitProjectStatusReplacement(form);
      if (['link-project-document', 'unlink-project-document'].includes(editing.kind)) return submitProjectDocumentLink(form);
      if (['upload-project-file', 'remove-project-file'].includes(editing.kind)) return submitProjectFile(form);
      if (editing.kind === 'document-delete') return changeDocumentState({ id: editing.id, version: editing.version }, 'delete');
      if (editing.kind === 'intake-builder' || editing.kind === 'intake-lifecycle') return updateIntakeManagement(form);
      if (editing.kind === 'response-target') return submitResponseTarget(form);
      if (editing.kind === 'notification-preferences') return submitNotificationPreferences(form);
      if (editing.kind === 'triage-routing') return submitTriageRouting(form);
      if (['customer-account', 'customer-account-lifecycle', 'customer-request', 'customer-followup'].includes(editing.kind)) return submitCustomerChange(form);
      if (editing.kind === 'customer-merge') return submitCustomerMerge(form);
      if (editing.kind === 'customer-need') return submitCustomerNeed(form);
      if (editing.kind === 'page-comment') return submitPageComment(form);
      if (editing.kind.startsWith('document-')) return submitDocumentForm(form);
      if (['delete-project', 'delete-initiative', 'archive-initiative'].includes(editing.kind)) {
        return changePlanningState({ id: editing.id, version: editing.version }, editing.kind);
      }
      if (editing.kind === 'team-issue-rules') return submitIssueRules(form);
      if (editing.kind === 'issue-due-date') {
        await api(`/api/issues/${editing.id}`, 'PATCH', {
          due_date: form.elements.due_date.value || null, if_updated_at: editing.version,
        });
        formDialog.close();
        await refreshQueueState();
        issueDialog.querySelector('[data-action="edit-issue-due-date"]')?.focus();
        return;
      }
      if (editing.kind === 'issue-labels') {
        await api(`/api/issues/${editing.id}`, 'PATCH', {
          label_ids: new FormData(form).getAll('label_ids'), if_updated_at: editing.version,
        });
        formDialog.close();
        await refreshQueueState();
        issueDialog.querySelector('[data-action="edit-issue-labels"]')?.focus();
        return;
      }
      if (editing.kind === 'issue-property-search') {
        const { id, field, version } = editing;
        const raw = form.elements.property_value.value;
        const value = field === 'priority' || field === 'estimate' && raw !== '' ? Number(raw) : raw || null;
        await api(`/api/issues/${id}`, 'PATCH', { [field]: value, if_updated_at: version });
        formDialog.close();
        await refreshQueueState();
        issueDialog.querySelector(`[data-action="search-issue-property"][data-field="${field}"]`)?.focus();
        return;
      }
      if (editing.kind === 'initiative-subscribers') {
        if (editing.canManage) await api(`/api/initiatives/${editing.id}/subscription`, 'PATCH', {
          person_id: form.elements.person_id.value, subscribed: form.elements.subscribed.value === 'true',
        });
        formDialog.close();
        await refreshQueueState();
        main.querySelector('[data-action="initiative-subscribers"]')?.focus();
        return;
      }
      if (editing.kind === 'issue-subscribers') {
        if (data.role !== 'guest') await api(`/api/issues/${editing.id}/subscription`, 'PATCH', {
          person_id: form.elements.person_id.value, subscribed: form.elements.subscribed.value === 'true',
        });
        formDialog.close();
        await refreshQueueState();
        issueDialog.querySelector('[data-action="issue-subscribers"]')?.focus();
        return;
      }
      if (editing.kind === 'issue-recurrence') return submitRecurrenceChange({ rule: recurrenceValues(form) });
      if (editing.kind === 'remove-recurrence') return submitRecurrenceChange({}, 'DELETE');
      if (['edit-comment', 'delete-comment'].includes(editing.kind)) return submitCommentChange(form);
      if (editing.kind === 'text-comment') {
        const { id, target } = editing;
        const posted = await api(`/api/issues/${id}/activity`, 'POST', { ...target, body: new FormData(form).get('body') });
        formDialog.close();
        await refreshQueueState();
        const comment = openedIssue()?.id === id && issueDialog.querySelector(`#comment-${posted.activity_id}`);
        if (comment) focusDiscussionTarget(comment);
        toast('Comment posted');
        return;
      }
      if (editing.kind === 'team-retirement') return submitTeamRetirement(form);
      if (editing.kind === 'team-deletion') return submitTeamDeletion(form);
      if (editing.kind === 'team-access') return submitTeamAccess(form);
      if (['invitation', 'team-hierarchy'].includes(editing.kind)) return submitSettings(form);
      if (['triage-settings', 'triage-action', 'inbox-snooze', 'inbox-bulk-snooze', 'rollover-settings'].includes(editing.kind)) return submitQueueForm(form);
      if (['milestone', 'remove-milestone'].includes(editing.kind)) return submitMilestone(form);
      if (['project-update', 'remove-project-update'].includes(editing.kind)) return submitProjectUpdate(form);
      if (editing.kind === 'project-cadence') return submitProjectCadence(form);
      if (editing.kind === 'resource-link') return submitResourceLink(form);
      if (['home-resource', 'remove-home-resource'].includes(editing.kind)) return submitHomeResource(form);
      if (editing.kind === 'home-layout') return submitHomeLayout(form);
      if (editing.kind === 'move-issue') return submitIssueMove(form);
      if (editing.kind === 'move-selected-issues') return submitSelectedIssuesMove(form);
      if (editing.kind === 'edit-selected-issues') return submitSelectedIssueProperties(form);
      if (editing.kind === 'estimate-settings') {
        const { id } = editing;
        const fields = form.elements;
        return updateSettingsResource(`teams/${id}/estimates`, 'PATCH', {
          enabled: fields.estimate_enabled.checked, scale: fields.scale.value, extended: fields.extended.checked,
          allow_zero: fields.allow_zero.checked, include_unestimated: fields.include_unestimated.checked,
        }, `[data-action="team-estimates"][data-id="${id}"]`);
      }
      if (editing.kind === 'issue-duplicate') return submitIssueDuplicate(form);
      if (editing.kind === 'issue-merge') return submitIssueMerge(form);
      if (editing.kind === 'existing-child') {
        const child = get('issues', new FormData(form).get('child_id'));
        if (!child) throw new Error('Choose an accessible issue.');
        return changeIssueParent(child, editing.id);
      }
      if (editing.kind === 'issue-relation') return changeRelation(editing.id, 'POST', Object.fromEntries(new FormData(form)));
      if (editing.kind === 'project-schedule') return submitProjectSchedule(form);
      if (['add-project-dependency', 'view-project-dependency'].includes(editing.kind)) {
        const { id, kind, blocked, canEdit, timelineHandle, connector, dependencyVersions } = editing;
        let dependencyAdded;
        let dependencyRemoved;
        if (kind === 'add-project-dependency') {
          const [source, target] = dependencyEndpoints(form, id);
          if (!source?.can_edit || !target?.can_edit) throw new Error('Choose an editable project.');
          const result = await api(`/api/projects/${source.id}/dependencies/${target.id}`, 'PATCH', {
            blocking_version: source.version, blocked_version: target.version,
          });
          dependencyAdded = result.updated;
        }
        if (kind === 'view-project-dependency' && canEdit) {
          const result = await api(`/api/projects/${id}/dependencies/${blocked}`, 'DELETE', dependencyVersions);
          dependencyRemoved = result.updated;
        }
        data = await api();
        formDialog.close();
        render();
        if (timelineHandle) {
          (main.querySelector(`.roadmap-connect[data-id="${CSS.escape(id)}"]`) || main.querySelector('.roadmap-viewport'))?.focus({ preventScroll: true });
        }
        if (connector) (roadmapConnector(id, blocked) || main.querySelector('.roadmap-viewport'))?.focus({ preventScroll: true });
        if (dependencyAdded !== undefined) toast(dependencyAdded ? 'Project dependency added' : 'Project dependency already exists');
        if (dependencyRemoved) toast('Project dependency removed');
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
        const { teamId, id, catalog } = editing;
        const values = { ...Object.fromEntries(new FormData(form)), team_id: teamId };
        return updateSettingsResource(id ? `${catalog}/${id}` : catalog, id ? 'PATCH' : 'POST', values, result => `[data-action="edit-label"][data-id="${result.id}"]`);
      }
      if (editing.kind === 'project-label-group') {
        const { teamId, id } = editing;
        const values = { ...Object.fromEntries(new FormData(form)), team_id: teamId };
        return updateSettingsResource(`project-label-groups${id ? `/${id}` : ''}`, id ? 'PATCH' : 'POST', values,
          result => `[data-action="edit-project-label-group"][data-id="${result.id}"]`);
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
      if (editing.kind === 'detach-project-view') {
        const { id, config, version } = editing.view;
        await api(`/api/views/${id}`, 'PATCH', { version, config: { ...config, attached: false } });
        data = await api();
        formDialog.close();
        if (location.hash === `#views/${id}`) render();
        else location.hash = `#views/${id}`;
        toast('View is now private');
        return;
      }
      if (editing.kind === 'project-view-order') {
        formDialog.close();
        main.querySelector('[data-action="manage-project-view-order"]')?.focus({ preventScroll: true });
        return;
      }
      if (editing.kind !== 'remove-view') return submitEditor(form);
      const viewConfig = savedView()?.config;
      const viewScope = viewConfig?.scope;
      const fromCatalog = editing.fromCatalog;
      await api(`/api/views/${editing.id}`, 'DELETE', { version: editing.viewVersion });
      data = await api();
      formDialog.close();
      if (fromCatalog) {
        render();
        main.querySelector('.topbar [data-action="create-view"]')?.focus({ preventScroll: true });
      } else location.hash = viewConfig?.attached ? `#${viewScope}/issues`
        : viewScope === 'initiatives' ? '#views?type=initiatives' : projectViewScope(viewScope) ? '#views?type=projects' : '#views';
    }, form);
  }
  if (form.matches('.reaction-form')) {
    event.preventDefault();
    if (form.dataset.resource === 'pages') {
      write(() => changePageCommentReaction(form.dataset.id, form.elements.emoji.value, true), form);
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
  if (data.appearance?.single_key_shortcuts === 0 && event.key.length === 1
      && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) return;
  const templatePicker = event.target.closest('#composer-template-picker:popover-open');
  if (templatePicker) {
    handleComposerTemplateKey(event, templatePicker);
    return;
  }
  if (event.target.matches?.('#issue-results .board') && !event.altKey && !event.metaKey && !event.ctrlKey) {
    const board = event.target;
    const pageStep = Math.max(48, board.clientHeight - 48);
    const movements = {
      ArrowDown: [0, 40], ArrowUp: [0, -40], ArrowLeft: [-40, 0], ArrowRight: [40, 0],
      PageDown: [0, pageStep], PageUp: [0, -pageStep], Home: [0, -board.scrollHeight], End: [0, board.scrollHeight],
    };
    if (Object.hasOwn(movements, event.key)) {
      event.preventDefault();
      board.scrollBy(...movements[event.key]);
      return;
    }
  }
  if (event.key === 'Escape' && cancelIssueTouchDrag()) {
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && dependencyDrag) {
    event.preventDefault();
    draggedDependencyHandle = dependencyDrag.handle;
    clearRoadmapConnection();
    refreshLive();
    return;
  }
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
  if (event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown'].includes(event.key)
    && !issueDialog.open && !formDialog.open && !searchDialog.open && !event.target.closest('input, select, textarea, [contenteditable]')) {
    const link = event.target.closest('[data-issue-link]') || event.target.closest('.issue-row, .board-item')?.querySelector('[data-issue-link]');
    const issue = link && get('issues', link.dataset.issueLink);
    const direction = event.key === 'ArrowUp' ? 'before' : 'after';
    const moving = issue && issuesToReorder(issue);
    const anchor = moving?.length && manualIssueNeighbors(issue, event.shiftKey, moving)[direction];
    if (anchor) {
      event.preventDefault();
      write(() => moveIssueInOrder(issue, anchor, direction, moving));
      return;
    }
  }
  if (!issueDialog.open && !formDialog.open && !searchDialog.open
      && (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey)) {
    const trigger = event.target.closest('.issue-row, .board-item')?.querySelector('.issue-row-actions');
    if (trigger) {
      event.preventDefault();
      openRowIssueActions(trigger);
      return;
    }
  }
  if (mobileNavigation && event.key === 'Escape' && !formDialog.open && !searchDialog.open && !sidebar.querySelector(':popover-open')) {
    event.preventDefault();
    setMobileNavigation(false, true);
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && formDialog.open && formDialog.classList.contains('issue-composer')) {
    event.preventDefault();
    const form = formDialog.querySelector('#editor-form');
    if (form.hidden) formDialog.querySelector('#composer-intake-response')?.requestSubmit();
    else if (form.querySelector('.composer-dismiss').hidden) form.requestSubmit();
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
  if ((event.metaKey || event.ctrlKey) && event.altKey && !event.shiftKey && event.code === 'KeyM') {
    if (commentOnSelection()) event.preventDefault();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.code === 'Period' && issueDialog.open && !formDialog.open && !searchDialog.open) {
    event.preventDefault();
    issueDialog.querySelector('[data-action="copy-issue-branch"]')?.click();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (!formDialog.open) search(event.shiftKey ? 'commands' : 'search');
    return;
  }
  if (searchDialog.open && event.target.matches('#workspace-search, .search-result') && ['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
    const results = [...searchDialog.querySelectorAll('.search-result')];
    const index = results.indexOf(document.activeElement);
    if (event.key === 'Enter' && index >= 0) return;
    event.preventDefault();
    if (event.key === 'Enter') results[0]?.click();
    if (event.key === 'ArrowDown') results[(index + 1) % results.length]?.focus();
    if (event.key === 'ArrowUp') results[index <= 0 ? results.length - 1 : index - 1]?.focus();
    return;
  }
  const selectionCheckbox = event.target.matches('input[data-select-issue], input[data-select-issue-group], #select-all');
  const typing = event.target.closest('input, textarea, select, [contenteditable]') && !selectionCheckbox;
  if (!typing && !issueDialog.open && !formDialog.open && !searchDialog.open && !document.querySelector(':popover-open')) {
    if (event.key === 'Escape' && (previewId || selection.size)) {
      event.preventDefault();
      if (previewId) {
        const current = visibleIssueLinks().find(link => link.dataset.issueLink === previewId);
        previewId = undefined;
        renderPreview();
        current?.focus({ preventScroll: true });
      } else clearIssueSelection();
      return;
    }
    if (event.key.toLowerCase() === 'a' && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey
        && event.target.closest('#issue-results, #bulk-actions')) {
      const issues = shownIssues();
      if (issues.length) {
        const fromToolbar = event.target.closest('#bulk-actions');
        event.preventDefault();
        setIssueSelection(issues, issues.map(issue => issue.id), true);
        if (fromToolbar) main.querySelector('#select-all')?.focus({ preventScroll: true });
      }
      return;
    }
  }
  if (event.target.closest('input, textarea, select, [contenteditable]') || event.ctrlKey || event.metaKey || event.altKey || formDialog.open || searchDialog.open) return;
  const key = event.key.toLowerCase();
  if (!issueDialog.open && !event.shiftKey) {
    if (key === 'g') { navigationPrefix = Date.now(); return; }
    const page = Date.now() - navigationPrefix < 900 && Object.hasOwn(pageShortcuts, key) && pageShortcuts[key];
    navigationPrefix = 0;
    if (page && (page !== 'settings' || data.role === 'owner')) {
      event.preventDefault();
      location.hash = `#${page}`;
      return;
    }
  }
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
    if (!issueDialog.querySelector(':popover-open')) {
      const field = event.shiftKey ? { p: 'project_id', c: 'cycle_id' }[key]
        : { s: 'status_id', a: 'assignee_id', p: 'priority' }[key];
      const property = field && issueDialog.querySelector(`[data-action="search-issue-property"][data-field="${field}"]`);
      const action = !event.shiftKey && { l: 'edit-issue-labels', d: 'edit-issue-due-date' }[key];
      const control = property || action && issueDialog.querySelector(`[data-action="${action}"]`);
      if (control) {
        event.preventDefault();
        if (!event.repeat) control.click();
        return;
      }
    }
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
  if (!issueDialog.open && event.shiftKey && key === 'f' && main.querySelector('[data-action="edit-filter-rules"]')) {
    event.preventDefault();
    filterRulesForm();
    return;
  }
  if (!issueDialog.open && document.querySelector('#issue-results')) {
    const openPopover = document.querySelector(':popover-open');
    if (event.shiftKey && key === 'v') {
      event.preventDefault();
      main.querySelector('[popovertarget="display-options"]')?.click();
      return;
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
  if (event.key === '?') { event.preventDefault(); search('help'); }
});

function boardDimensionChange(issue, group, key) {
  if (!group || !key || group === 'none') return {};
  if (group === 'team') return key === issue.team_id ? {} : null;
  if (group === 'assignee') {
    const assignee = key === 'none' ? null : key;
    if (assignee === issue.assignee_id) return {};
    return !assignee || data.assignable[issue.team_id]?.includes(assignee) ? { assignee_id: assignee } : null;
  }
  if (group === 'priority') {
    if (!/^[0-4]$/.test(key)) return null;
    return Number(key) !== issue.priority ? { priority: Number(key) } : {};
  }
  if (group === 'project') {
    const project = key === 'none' ? null : key;
    if (project === issue.project_id) return {};
    return !project || projectsFor(issue.team_id).some(item => item.id === project) ? { project_id: project } : null;
  }
  if (group === 'cycle') {
    const cycle = key === 'none' ? null : key;
    if (cycle === issue.cycle_id) return {};
    return !cycle || cyclesFor(issue.team_id).some(item => item.id === cycle) ? { cycle_id: cycle } : null;
  }
  if (group === 'milestone') {
    const milestone = key === 'none' ? null : key;
    if (milestone === issue.milestone_id) return {};
    return issue.project_id === context().id && (!milestone || milestonesFor(issue.project_id).some(item => item.id === milestone))
      ? { milestone_id: milestone } : null;
  }
  if (group !== 'status') return null;
  if (statusLaneKey(get('statuses', issue.status_id)) === key) return {};
  if (awaitingTriage(issue) || issue.is_duplicate) return null;
  const status = statusesFor(issue.team_id).find(item => statusLaneKey(item) === key);
  return status && status.category !== 'triage' ? { status_id: status.id } : null;
}

function boardMoveAxes(issue) {
  if (!issue || issueReadOnly(issue)) return [];
  return [['column', issueGrouping()], ['row', issueSwimlane()]].filter(([, group]) => group && !['none', 'team'].includes(group))
    .map(([axis, group]) => ({
      axis, group, name: issueGroupOptions().find(option => option.id === group).name,
      options: groupedIssues([], group).filter(item => {
        const change = boardDimensionChange(issue, group, item.key);
        return change && Object.keys(change).length && boardMoveAllowed(issue, change);
      }).map(item => ({ id: item.key, name: item.name })),
    }))
    .filter(({ options }) => options.length);
}

function boardMoveAllowed(issue, change) {
  if (change.cycle_id) {
    const cycle = get('cycles', change.cycle_id);
    if (!cycle || !cycleAssignmentAllowed({ ...issue, ...change }, cycle)) return false;
  }
  const project = Object.hasOwn(change, 'project_id') ? change.project_id : issue.project_id;
  return !change.milestone_id || milestonesFor(project).some(item => item.id === change.milestone_id);
}

function boardMoveForm(issue) {
  const axes = boardMoveAxes(issue);
  if (!axes.length) return;
  openForm('Move on board', 'board-issue-move', `<p class="form-context">${escape(issue.identifier)} · ${escape(issue.title)}</p>
    ${axes.map(({ axis, name, options }) => field(axis, `${axis === 'row' ? 'Swimlane' : 'Column'} · ${name}`, options, '', 'Keep current')).join('')}`,
  'Move issue', issue.id);
  editing.boardAxes = axes;
  editing.version = issue.updated_at;
}

async function submitBoardMove(form) {
  const issue = get('issues', editing.id);
  if (!issue || issueReadOnly(issue)) throw new Error('This issue is unavailable to move.');
  const change = {};
  for (const { axis, group } of editing.boardAxes) {
    const property = boardDimensionChange(issue, group, form.elements[axis].value);
    if (!property) throw new Error('This board position is no longer available.');
    Object.assign(change, property);
  }
  if (!Object.keys(change).length) throw new Error('Choose a different column or swimlane.');
  if (!boardMoveAllowed(issue, change)) throw new Error('These board positions cannot be combined.');
  await mutateRowIssue({ ...issue, updated_at: editing.version }, '', change);
  formDialog.close();
  (rowActionTrigger(issue.id) || main.querySelector('[popovertarget="display-options"]'))?.focus({ preventScroll: true });
  toast(`${issue.identifier} moved`);
}

function dropChange(lane) {
  if (!lane || !dragged || issueReadOnly(dragged)) return null;
  const column = boardDimensionChange(dragged, issueGrouping(), lane.dataset.lane);
  const row = boardDimensionChange(dragged, issueSwimlane(), lane.dataset.swimlaneKey);
  if (!column || !row) return null;
  const change = { ...column, ...row };
  return Object.keys(change).length && boardMoveAllowed(dragged, change) ? change : null;
}

function issueOrderLink(id) {
  return main.querySelector(`#issue-results [data-issue-link="${CSS.escape(id)}"]`);
}

function issuesToReorder(issue) {
  if (!canReorderIssue(issue)) return [];
  if (!selection.has(issue.id) || selection.size < 2) return [issue];
  const lane = issueOrderLink(issue.id)?.closest('[data-issue-lane]');
  const issues = [...selection].map(id => get('issues', id));
  return issues.every(peer => peer && !issueReadOnly(peer) && issueOrderLink(peer.id)?.closest('[data-issue-lane]') === lane) ? issues : [];
}

function manualIssueNeighbors(issue, edge = false, moving = [issue]) {
  if (!canReorderIssue(issue)) return {};
  const lane = issueOrderLink(issue.id)?.closest('[data-issue-lane]');
  if (!lane) return {};
  const peers = [...lane.querySelectorAll('[data-issue-link]')].map(link => get('issues', link.dataset.issueLink))
    .filter(peer => peer && !issueReadOnly(peer));
  const selected = new Set(moving.map(item => item.id));
  const first = peers.findIndex(peer => selected.has(peer.id));
  const last = peers.findLastIndex(peer => selected.has(peer.id));
  if (first < 0) return {};
  return {
    ...(first > 0 ? { before: peers[edge ? 0 : first - 1] } : {}),
    ...(last < peers.length - 1 ? { after: peers[edge ? peers.length - 1 : last + 1] } : {}),
  };
}

function manualOrderValues(issue, anchor, direction) {
  return { anchor_id: anchor.id, direction, version: issue.manual_version,
    anchor_version: anchor.manual_version, anchor_updated_at: anchor.updated_at };
}

async function moveIssueInOrder(issue, anchor, direction, moving = [issue]) {
  const order = manualOrderValues(issue, anchor, direction);
  if (moving.length === 1) await mutateRowIssue(issue, '', { manual_order: order });
  else {
    try {
      await api('/api/issues/order', 'POST', { ...order,
        issues: moving.map(item => ({ id: item.id, updated_at: item.updated_at, version: item.manual_version })),
      });
    } finally {
      data = await api();
      renderResults();
    }
  }
  issueOrderLink(issue.id)?.focus();
  toast(`${moving.length === 1 ? issue.identifier : `${moving.length} issues`} moved ${direction === 'before' ? 'up' : 'down'}`);
}

function issueDropIntent(target, pointerY) {
  if (!dragged) return null;
  const lane = target.closest('[data-issue-lane]');
  if (!lane) return null;
  const change = dropChange(lane.matches('[data-lane]') ? lane : null);
  const card = target.closest('.board-item, .issue-row');
  if (card && canReorderIssue(dragged)) {
    const link = card.querySelector('[data-issue-link]');
    const anchor = link && get('issues', link.dataset.issueLink);
    const sameLane = issueOrderLink(dragged.id)?.closest('[data-issue-lane]') === lane;
    const moving = issuesToReorder(dragged);
    if (anchor && !moving.some(issue => issue.id === anchor.id) && !issueReadOnly(anchor)
      && (sameLane && moving.length || change && moving.length === 1)) {
      const bounds = card.getBoundingClientRect();
      const direction = pointerY < bounds.top + bounds.height / 2 ? 'before' : 'after';
      return { lane, card, direction, anchor, moving, fields: { ...change, manual_order: manualOrderValues(dragged, anchor, direction) } };
    }
  }
  if (canReorderIssue(dragged) && selection.has(dragged.id) && selection.size > 1) return null;
  return change ? { lane, fields: change } : null;
}

function clearIssueDropMarkers() {
  main.querySelector('.drop-target')?.classList.remove('drop-target');
  main.querySelector('[data-order-drop]')?.removeAttribute('data-order-drop');
}

function markIssueDrop(target, pointerY) {
  const intent = target && issueDropIntent(target, pointerY);
  clearIssueDropMarkers();
  if (intent?.card) intent.card.dataset.orderDrop = intent.direction;
  else intent?.lane.classList.add('drop-target');
  return intent;
}

function finishIssueDrop(intent) {
  const issue = dragged;
  dragged = null;
  clearIssueDropMarkers();
  if (!intent || !issue) return refreshLive();
  write(async () => {
    if (intent.moving?.length > 1) return moveIssueInOrder(issue, intent.anchor, intent.direction, intent.moving);
    await mutateRowIssue(issue, '', intent.fields);
    toast(`${issue.identifier} updated`);
  });
}

const cancelIssueTouchDrag = connectIssueTouchDrag(main, {
  start(id) {
    if (dragged || writePending) return false;
    dragged = get('issues', id);
    return Boolean(dragged);
  },
  target: markIssueDrop,
  finish: finishIssueDrop,
});

document.addEventListener('dragstart', event => {
  const card = event.target.closest('[data-drag]');
  if (!card) return;
  dragged = get('issues', card.dataset.drag);
  event.dataTransfer.setData('text/plain', dragged.identifier);
  event.dataTransfer.effectAllowed = 'move';
});

document.addEventListener('dragover', event => {
  if (!dragged) return;
  const intent = markIssueDrop(event.target, event.clientY);
  if (!intent) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
});

document.addEventListener('dragend', () => {
  dragged = null;
  clearIssueDropMarkers();
  refreshLive();
});

document.addEventListener('drop', event => {
  const intent = issueDropIntent(event.target, event.clientY);
  if (!intent) return;
  event.preventDefault();
  finishIssueDrop(intent);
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
for (const dialog of [issueDialog, formDialog, searchDialog]) dialog.addEventListener('close', async () => {
  if (dialog === formDialog && !dialog.open) dialog.setAttribute('aria-labelledby', 'form-title');
  const origin = dialog === searchDialog && !dialog.open ? searchFocusOrigin : null;
  if (origin) searchFocusOrigin = undefined;
  const refreshed = refreshLive();
  if (data && currentRoute().page === 'compose') updateRoute();
  if (origin) {
    restoreSearchFocus(origin);
    await refreshed;
    if (!searchFocusOrigin) restoreSearchFocus(origin);
  }
});
formDialog.addEventListener('toggle', event => {
  if (event.newState !== 'open' || event.target.id !== 'composer-template-picker') return;
  const search = event.target.querySelector('input');
  search.value = '';
  renderComposerTemplates(event.target);
  search.focus();
}, true);
formDialog.addEventListener('invalid', event => {
  const links = event.target.closest('.composer-resources');
  if (links) links.open = true;
}, true);
formDialog.addEventListener('cancel', event => {
  if (editing?.dismissBaseline !== undefined) {
    event.preventDefault();
    const prompt = formDialog.querySelector('.form-dismiss-confirmation:not([hidden])');
    if (prompt) {
      prompt.hidden = true;
      (editing.dismissFocus?.isConnected ? editing.dismissFocus : formDialog.querySelector('input, select, textarea'))?.focus();
    } else dismissForm();
    return;
  }

  if (editing?.autosave) {
    event.preventDefault();
    dismissForm();
    return;
  }
  if (!formDialog.classList.contains('issue-composer')) return;
  event.preventDefault();
  if (formDialog.querySelector('.composer-intake:not([hidden])')) {
    backToIssueComposer();
    return;
  }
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

formDialog.addEventListener('change', event => {
  if (!event.target.matches('[data-automation-team]')) return;
  const { name, trigger, team_id: teamId, conditions, actions } = automationInput(event.target.form);
  formDialog.querySelector('.form-body').innerHTML = automationFields({ name, trigger,
    conditions: { priority: conditions.priority, title: conditions.title }, actions: { priority: actions.priority, comment: actions.comment } },
  automationTeams(), teamId, data, assigneesFor(teamId));
  formDialog.querySelector('[data-automation-team]').focus();
});

formDialog.addEventListener('change', event => {
  if (editing?.kind !== 'import-issues' || !event.target.matches('[name=file], [name=team_id]')) return;
  delete editing.ready;
  formDialog.querySelector('[data-import-preview]').replaceChildren();
  formDialog.querySelector('[type=submit]').textContent = 'Preview import';
});

formDialog.addEventListener('input', event => {
  if (!event.target.matches('[data-release-search]')) return;
  const query = event.target.value.trim().toLowerCase();
  for (const option of formDialog.querySelectorAll('[data-release-option]')) option.hidden = !option.dataset.releaseOption.includes(query);
});
