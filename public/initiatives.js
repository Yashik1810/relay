import { escape } from './accounts.js';

export const initiativeStatuses = ['Proposed', 'Planned', 'Active', 'Completed', 'Canceled'];
const projectStatuses = ['Planned', 'In progress', 'Done'];
const priorityNames = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];
const priorityGlyphs = ['···', '!', '▃', '▂', '▁'];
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
const dayLabel = day => formats.date.format(dateAt(day));
const dateLabel = value => value ? formats.full.format(new Date(value)) : '';
const byId = (items, id) => items.find(item => item.id === id);

export const roadmapScales = { week: [54, 42, 3], month: [17, 105, 14], quarter: [6, 230, 35], year: [2.65, 570, 90] };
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

function badge(kind) {
  const [icon, label] = health[kind] || ['·', 'No update'];
  return `<span class="roadmap-health ${kind || ''}" role="img" aria-label="${label}" title="${label}">${icon}</span>`;
}

function status(title) {
  const glyph = ({ 'In progress': '◐', Active: '◐', Done: '✓', Completed: '✓', Canceled: '×' })[title] || '○';
  return `<span class="roadmap-state" data-state="${escape(title)}" role="img" aria-label="${escape(title)}" title="${escape(title)}">${glyph}</span>`;
}

function priority(value) {
  return `<span class="roadmap-priority" role="img" aria-label="${priorityNames[value]}" title="${priorityNames[value]}">${priorityGlyphs[value]}</span>`;
}

function listTabs(current) {
  return `<div class="tracker-bar"><div class="tabs" aria-label="Initiative status">${['All initiatives', 'Active', 'Planned', 'Completed', 'Archived'].map(label => `<button type="button" class="tab ${current === label ? 'current' : ''}" data-action="filter-initiatives" data-value="${label}" aria-pressed="${current === label}">${label}</button>`).join('')}</div></div>`;
}

export function initiativeDirectory(data, current, avatar) {
  const rows = data.initiatives.filter(item => current === 'Archived' ? item.archived_at : !item.archived_at && (current === 'All initiatives' || item.status === current));
  return `${listTabs(current)}<div class="initiative-directory">${rows.length ? rows.map(item => {
    const projects = linkedProjects(data, item.id);
    const latest = data.initiativeActivity.find(update => update.initiative_id === item.id && update.health);
    const completed = projects.filter(project => project.status === 'Done').length;
    return `<a class="initiative-row" href="#initiatives/${item.id}"><span class="initiative-icon" aria-hidden="true">◈</span>
      <span class="initiative-row-name"><strong>${escape(item.name)}</strong>${item.summary ? `<small>${escape(item.summary)}</small>` : ''}</span>
      <span class="initiative-project-count">${completed} of ${projects.length} projects done</span>${badge(latest?.health)}${status(item.status)}${priority(item.priority)}${avatar(byId(data.people, item.owner_id))}</a>`;
  }).join('') : '<p class="initiative-empty">No initiatives in this view.</p>'}</div>`;
}

export function initiativeDetail(data, item, tab, state, avatar) {
  const projects = linkedProjects(data, item.id);
  const activity = data.initiativeActivity.filter(entry => entry.initiative_id === item.id);
  const latest = activity.find(entry => entry.health);
  const canPost = !item.archived_at && (item.can_manage || latest);
  const action = canPost ? '<button type="button" class="button compact" data-action="post-initiative-update">Post update</button>' : '';
  const body = tab === 'projects' ? projectView(data, item, projects, state, avatar) : tab === 'activity'
    ? `<section class="initiative-content initiative-activity" aria-label="Initiative activity"><header><h2>Activity</h2>${action}</header>${activity.map(entry => activityEntry(entry, data, avatar)).join('') || '<p class="muted">No activity yet.</p>'}</section>`
    : overview(data, item, projects, latest, action, avatar);
  return `<div class="tracker-bar initiative-tabs"><nav class="tabs" aria-label="Initiative sections">${tabNames.map(label => {
    const value = label.toLowerCase();
    return `<a class="tab ${tab === value ? 'current' : ''}" href="#initiatives/${item.id}${value === 'overview' ? '' : `/${value}`}" ${tab === value ? 'aria-current="page"' : ''}>${label}</a>`;
  }).join('')}</nav></div>${body}`;
}

function overview(data, item, projects, latest, action, avatar) {
  const owner = byId(data.people, item.owner_id);
  const team = byId(data.teams, item.team_id);
  const completed = projects.filter(project => project.status === 'Done').length;
  const progress = `<progress max="${projects.length || 1}" value="${completed}" aria-label="Completed projects"></progress>`;
  return `<div class="initiative-overview initiative-content"><div><div class="initiative-overview-title"><span class="initiative-icon" aria-hidden="true">◈</span><div><h2>${escape(item.name)}</h2>${item.summary ? `<p>${escape(item.summary)}</p>` : ''}</div></div>
    ${item.description ? `<p class="initiative-description">${escape(item.description)}</p>` : ''}
    <section class="initiative-section"><header><h3>Latest update</h3>${action}</header>${latest ? activityEntry(latest, data, avatar) : '<p class="muted">No updates yet.</p>'}</section>
    <section class="initiative-section"><header><h3>Projects</h3><a class="button compact" href="#initiatives/${item.id}/projects">View projects</a></header>
      <div class="initiative-progress">${progress}<span>${completed} of ${projects.length} projects done</span></div></section></div>
    <aside class="initiative-properties" aria-label="Initiative properties"><h3>Properties</h3><dl class="properties">
      <div><dt>Status</dt><dd>${status(item.status)} ${escape(item.status)}</dd></div><div><dt>Priority</dt><dd>${priority(item.priority)} ${priorityNames[item.priority]}</dd></div>
      <div><dt>Owner</dt><dd>${avatar(owner)} ${escape(owner?.name || 'Unassigned')}</dd></div><div><dt>Lead team</dt><dd>${escape(team?.name || 'Workspace')}</dd></div>
      <div><dt>Target date</dt><dd>${dateLabel(item.target_date) || 'No target date'}</dd></div></dl></aside></div>`;
}

function activityEntry(entry, data, avatar) {
  const author = byId(data.people, entry.author_id);
  const project = byId(data.projects, entry.project_id);
  return `<article class="initiative-activity-entry"><header>${avatar(author)}<strong>${escape(author?.name || 'Workspace member')}</strong>
    ${entry.health ? `<span>${badge(entry.health)} ${health[entry.health][1]}</span>` : `<span>${escape(entry.body)}${project ? ` <a href="#projects/${project.id}">${escape(project.name)}</a>` : ''}</span>`}
    <time datetime="${escape(entry.created_at)}">${dateLabel(entry.created_at)}</time></header>${entry.health ? `<p>${escape(entry.body)}</p>` : ''}</article>`;
}

function projectView(data, item, projects, state, avatar) {
  const filtered = state.status ? projects.filter(project => project.status === state.status) : projects;
  const tools = `<div class="roadmap-toolbar"><div class="tracker-actions">
    <select id="initiative-project-status" aria-label="Filter projects by status"><option value="">All statuses</option>${projectStatuses.map(value => `<option ${value === state.status ? 'selected' : ''}>${value}</option>`).join('')}</select>
    <select id="initiative-project-layout" aria-label="Project layout"><option value="timeline" ${state.layout === 'timeline' ? 'selected' : ''}>Timeline</option><option value="list" ${state.layout === 'list' ? 'selected' : ''}>List</option></select>
    ${item.can_manage && !item.archived_at ? '<button type="button" class="button compact" data-action="manage-initiative-projects">Manage projects</button>' : ''}</div>
    ${state.layout === 'timeline' ? `<div class="tracker-actions"><button type="button" class="icon-button" data-action="roadmap-shift" data-step="-1" aria-label="Earlier dates">‹</button><button type="button" class="button compact" data-action="roadmap-today">Today</button>
      <button type="button" class="icon-button" data-action="roadmap-shift" data-step="1" aria-label="Later dates">›</button><select id="roadmap-scale" aria-label="Timeline scale">${Object.keys(roadmapScales).map(scale => `<option value="${scale}" ${scale === state.zoom ? 'selected' : ''}>${scale[0].toUpperCase()}${scale.slice(1)}</option>`).join('')}</select></div>` : ''}</div>`;
  if (!filtered.length) return `${tools}<p class="initiative-empty">${projects.length ? 'No projects match this filter.' : 'No projects linked to this initiative.'}</p>`;
  return tools + (state.layout === 'timeline' ? roadmap(data, item, filtered, state, avatar) : `<div class="roadmap-project-list">${filtered.map(project => projectLabel(data, project, avatar)).join('')}</div>`);
}

function projectLabel(data, project, avatar) {
  const current = data.projectUpdates.find(update => update.project_id === project.id);
  return `<a class="roadmap-project" href="#projects/${project.id}"><span class="roadmap-project-icon ${escape(project.color)}" aria-hidden="true">◇</span>
    <span class="roadmap-project-name" title="${escape(project.name)}">${escape(project.name)}</span>${badge(current?.health)}${status(project.status)}${priority(project.priority)}${avatar(byId(data.people, project.lead_id))}</a>`;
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

function roadmap(data, item, projects, state, avatar) {
  const [unit, days] = roadmapScales[state.zoom];
  const start = state.pivot - Math.floor(days / 2);
  const end = start + days;
  const today = todayDay();
  const target = dayValue(item.target_date);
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
  return `<div class="roadmap-viewport" tabindex="0" aria-label="Project timeline" data-roadmap-key="${item.id}:${state.zoom}:${state.pivot}" data-roadmap-center="${offset(state.pivot)}" data-roadmap-unit="${unit}" data-roadmap-start="${start}" data-roadmap-end="${end}">
    <div class="roadmap-table" data-roadmap-width="${offset(end)}"><div class="roadmap-lines" aria-hidden="true">${ticks.filter(tick => tick.major || state.zoom === 'week').map(tick => `<i data-roadmap-left="${offset(tick.day)}"></i>`).join('')}${marker(today, 'today')}${marker(target, 'target')}</div>
      <div class="roadmap-row roadmap-header"><span class="roadmap-column-title">Projects</span><div class="roadmap-track">${ticks.map(tick => `<span class="roadmap-tick ${tick.major ? 'major' : ''}" data-roadmap-left="${offset(tick.day)}">${tick.label}</span>`).join('')}${marker(today, 'today')}${marker(target, 'target')}</div></div>
      <div class="roadmap-dependencies">${dependencies}</div>
      ${[...rowsByProject.values()].map(({ project, first, last, intersects, left, width }) => {
        const label = [dateLabel(project.start_date), dateLabel(project.target_date)].filter(Boolean).join(' – ');
        const futureStart = intersects && project.status !== 'Done' && last > today ? offset(Math.max(left, today)) - offset(left) : null;
        const editable = project.can_edit && !item.archived_at;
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
