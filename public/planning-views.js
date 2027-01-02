export const initiativeDirectoryTabs = ['All initiatives', 'Active', 'Planned', 'Completed', 'Archived'];
export const initiativeDirectoryColumns = {
  name: 'Name', parents: 'Parent initiatives', status: 'Status', priority: 'Priority', owner: 'Owner',
  target: 'Target date', projects: 'Projects', health: 'Health', active: 'Active projects', labels: 'Labels',
};

export function initiativeDirectorySettings(saved = {}) {
  return {
    tab: initiativeDirectoryTabs.includes(saved?.tab) ? saved.tab : initiativeDirectoryTabs[0],
    order: Object.hasOwn(initiativeDirectoryColumns, saved?.order) ? saved.order : 'recent',
    descending: saved?.descending === true,
    flat: saved?.flat === true,
    summaries: saved?.summaries !== false,
    hidden: Array.isArray(saved?.hidden) ? [...new Set(saved.hidden.filter(key => key !== 'name' && Object.hasOwn(initiativeDirectoryColumns, key)))] : [],
  };
}

export const projectSorts = [
  { id: 'name', name: 'Name' }, { id: 'priority', name: 'Priority' }, { id: 'lead', name: 'Lead' },
  { id: 'target', name: 'Target date' }, { id: 'issues', name: 'Issues' }, { id: 'status', name: 'Status' },
  { id: 'customers', name: 'Customer count' }, { id: 'revenue', name: 'Customer revenue' },
];
export const projectStatusCategories = { planned: 'Planned', started: 'In progress', completed: 'Completed' };
export const defaultProjectStatus = 'Planned';
export const projectDependencyFilters = [
  { id: 'blocked', name: 'Blocked by' }, { id: 'blocking', name: 'Blocks' },
  { id: 'conflict', name: 'Dates overlap' }, { id: 'linked', name: 'Has dependencies' },
  { id: 'none', name: 'No dependencies' },
];
export const projectIconOptions = { project: 'Cube', initiative: 'Target', document: 'Document', cycle: 'Cycle', settings: 'Gear', views: 'Layers' };
export const projectColorOptions = { green: 'Green', blue: 'Blue', purple: 'Purple', gold: 'Gold', rose: 'Rose', gray: 'Gray' };
export const projectBoardGroups = [{ id: 'status', name: 'Status' }, { id: 'health', name: 'Health' },
  { id: 'priority', name: 'Priority' }, { id: 'lead', name: 'Lead' }, { id: 'label', name: 'Project label' }];
export const projectListColumns = {
  name: { name: 'Name', width: 200, sortable: true }, health: { name: 'Health', width: 158 }, milestone: { name: 'Next milestone', width: 150 },
  initiatives: { name: 'Initiatives', width: 132 }, priority: { name: 'Priority', width: 90, sortable: true },
  lead: { name: 'Lead', width: 64, sortable: true }, members: { name: 'Members', width: 98 }, assignees: { name: 'Assignees', width: 98 },
  target: { name: 'Target date', width: 104, sortable: true }, issues: { name: 'Issues', width: 65, sortable: true },
  status: { name: 'Status', width: 80, sortable: true }, dependencies: { name: 'Dependencies', width: 276 },
  customers: { name: 'Customers', width: 140, sortable: true },
};
export const projectViewFilters = ['status', 'priority', 'health', 'initiative', 'lead', 'label', 'dependency'];
export const projectLabelGroupKey = id => `group:${id}`;
export const projectLabelGroupId = value => typeof value === 'string' && /^group:[a-z0-9-]{1,64}$/.test(value) ? value.slice(6) : null;
export const projectLabelChoiceKey = label => label.team_id && !label.group_id && !label.archived_at
  ? `team-name:${label.name.toLowerCase()}` : `id:${label.id}`;
export const currentUserFilter = 'me';
export const resolvePersonFilter = (value, viewer) => value === currentUserFilter ? viewer : value;
export const roadmapScales = { week: [54, 42, 3], month: [17, 105, 14], quarter: [6, 230, 35], year: [2.65, 570, 90] };
export const roadmapScheduleModes = { all: 'All schedules', dated: 'With dates', unscheduled: 'Without dates' };

export function projectViewScope(scope) {
  return scope === 'projects' || typeof scope === 'string' && /^team\/[^/]+\/projects$/.test(scope);
}

export function projectDirectorySettings(saved = {}) {
  const columns = keys => [...new Set(keys.filter(key => typeof key === 'string' && Object.hasOwn(projectListColumns, key)))];
  const validGroup = key => projectBoardGroups.some(({ id }) => id === key) || Boolean(projectLabelGroupId(key));
  const hidden = Array.isArray(saved.hidden) ? columns(saved.hidden).filter(key => key !== 'name') : [];
  return {
    layout: ['list', 'cards', 'board', 'timeline'].includes(saved.layout) ? saved.layout : 'list',
    sort: projectSorts.some(({ id }) => id === saved.sort) ? saved.sort : 'priority',
    descending: saved.descending === true,
    zoom: Object.hasOwn(roadmapScales, saved.zoom) ? saved.zoom : 'year',
    group: validGroup(saved.group) ? saved.group : 'status',
    showEmpty: saved.showEmpty !== false,
    showDependencies: saved.showDependencies !== false,
    showCycles: saved.showCycles === true,
    listGroup: validGroup(saved.listGroup) ? saved.listGroup : 'none',
    timelineGroup: validGroup(saved.timelineGroup) ? saved.timelineGroup : 'none',
    timelineSchedule: Object.hasOwn(roadmapScheduleModes, saved.timelineSchedule) ? saved.timelineSchedule : 'all',
    hidden,
    labelColumns: Array.isArray(saved.labelColumns) ? [...new Set(saved.labelColumns.filter(key => typeof key === 'string' && projectLabelGroupId(projectLabelGroupKey(key))))] : [],
    pinned: Array.isArray(saved.pinned) ? columns(saved.pinned).filter(key => !hidden.includes(key)) : ['name'],
  };
}

export function planningViewMenu(kind, saved) {
  const label = kind === 'project' ? 'Project' : 'Initiative';
  return `<button type="button" class="view-control" popovertarget="planning-view-menu" aria-label="${label} view actions" title="${label} view actions"><span aria-hidden="true">⋯</span></button>
    <section class="toolbar-popover planning-view-menu" id="planning-view-menu" popover aria-label="${label} view actions">
      ${!saved || saved.can_manage ? `<button type="button" class="button compact" data-action="save-view">${saved ? 'Update view' : 'Save view'}</button>` : ''}
      ${saved ? `<button type="button" class="button compact" data-action="duplicate-planning-view">Duplicate view</button><button type="button" class="button compact" data-action="reset-planning-view">Reset changes</button>${saved.can_manage ? '<button type="button" class="button compact" data-action="delete-view">Remove view</button>' : ''}` : ''}
      <a class="button compact" href="#views?type=${kind}s">Saved ${kind} views</a>
    </section>`;
}
