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
];
export const projectStatuses = ['Planned', 'In progress', 'Done'];
export const roadmapScales = { week: [54, 42, 3], month: [17, 105, 14], quarter: [6, 230, 35], year: [2.65, 570, 90] };

export function projectViewScope(scope) {
  return scope === 'projects' || typeof scope === 'string' && /^team\/[^/]+\/projects$/.test(scope);
}

export function projectDirectorySettings(saved = {}) {
  return {
    layout: ['list', 'cards', 'timeline'].includes(saved.layout) ? saved.layout : 'list',
    sort: projectSorts.some(({ id }) => id === saved.sort) ? saved.sort : 'priority',
    descending: saved.descending === true,
    zoom: Object.hasOwn(roadmapScales, saved.zoom) ? saved.zoom : 'year',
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
