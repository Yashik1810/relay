import { escape } from './accounts.js';

const metrics = {
  created: ['Issues created', 'Issues created during the selected dates, grouped by their current properties.'],
  completed: ['Completion events', 'Recorded entries into a completed status. A reopened issue can be completed again.'],
  workload: ['Open workload', 'Current open issues, including unassigned work. Archived issues are excluded.'],
  status: ['Time in status', 'Total hours across recorded visits in the selected dates. Existing issues start tracking from the workspace upgrade.'],
};
const segments = { day: 'Day', team: 'Team', priority: 'Priority', assignee: 'Assignee', project: 'Project',
  cycle: 'Cycle', status: 'Current status', label: 'Label', none: 'No breakdown' };
const labelBreakdownHelp = 'An issue with multiple labels appears in each label group. The total counts each contribution once.';
const daily = metric => ['created', 'completed'].includes(metric);
const options = (entries, selected) => entries.map(([value, label]) =>
  `<option value="${escape(value)}" ${value === selected ? 'selected' : ''}>${escape(label)}</option>`).join('');

export function insightsPage(teams, teamId, source) {
  const params = new URLSearchParams(source);
  const metric = Object.hasOwn(metrics, params.get('metric')) ? params.get('metric') : 'created';
  const segment = Object.hasOwn(segments, params.get('segment')) ? params.get('segment') : daily(metric) ? 'day' : 'team';
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const zone = params.get('timezone') || browserZone;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: browserZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const end = params.get('end') || today;
  const start = params.get('start') || new Date(Date.parse(today + 'T00:00:00Z') - 29 * 86_400_000).toISOString().slice(0, 10);
  const selectedTeam = teamId || params.get('team') || '';
  const teamOptions = selectedTeam && !teams.some(team => team.id === selectedTeam)
    ? [...teams, { id: selectedTeam, name: 'Unavailable team' }] : teams;
  return `<section class="insights-page" aria-label="Issue insights">
    <form id="insights-filters" class="insights-filters">
      <label class="form-field">Metric<select name="metric">${options(Object.entries(metrics).map(([id, [name]]) => [id, name]), metric)}</select></label>
      <label class="form-field">Breakdown<select name="segment">${options(Object.entries(segments), segment)}</select></label>
      ${teamId ? `<input type="hidden" name="team" value="${escape(teamId)}">` : `<label class="form-field">Team<select name="team">
        ${options([['', 'All visible teams'], ...teamOptions.map(team => [team.id, team.name])], selectedTeam)}</select></label>`}
      <label class="form-field insights-date">From<input name="start" type="date" value="${escape(start)}" required></label>
      <label class="form-field insights-date">Through<input name="end" type="date" value="${escape(end)}" required></label>
      <label class="form-field insights-date">Time zone<input name="timezone" value="${escape(zone)}" list="insights-time-zones" required maxlength="100"></label>
      <datalist id="insights-time-zones"><option value="UTC"></option>${browserZone === 'UTC' ? '' : `<option value="${escape(browserZone)}"></option>`}</datalist>
      <button type="submit" class="button primary">Run report</button>
    </form>
    <div id="insights-results" aria-busy="true"><p role="status" class="muted">Loading report…</p></div>
  </section>`;
}

export function syncInsightsFilters(form) {
  const metric = form.elements.metric.value;
  const segment = form.elements.segment;
  segment.querySelector('[value=day]').disabled = !daily(metric);
  if (!daily(metric) && segment.value === 'day') segment.value = 'team';
  for (const field of form.querySelectorAll('.insights-date')) {
    field.hidden = metric === 'workload';
    field.querySelector('input').disabled = field.hidden;
  }
}

export function insightsParams(form) {
  const params = new URLSearchParams(new FormData(form));
  if (!params.get('team')) params.delete('team');
  return params.toString();
}

export function insightsResults(report, query, issueLink, editingChart) {
  const [title, description] = metrics[report.metric];
  const max = report.rows.reduce((maximum, row) => Math.max(maximum, row.value), 1);
  const unit = report.metric === 'status' ? 'Hours' : report.metric === 'completed' ? 'Completions' : 'Issues';
  const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  return `<header class="insights-summary">
    <div><h2 tabindex="-1" id="insights-title">${title}</h2><p>${description}</p>
      ${report.segment === 'label' ? `<p>${format.format(report.total)} ${unit.toLowerCase()} total. ${labelBreakdownHelp}</p>` : ''}</div>
    <div class="insights-actions"><a class="button compact" href="/api/insights/export?${escape(query)}" download>Export CSV</a>
      <button type="button" class="button compact" data-action="save-insight-chart" data-query="${escape(query)}" data-title="${escape(title)}">${editingChart ? 'Save chart changes' : 'Save chart'}</button></div>
  </header>
  ${report.rows.some(row => row.value > 0) ? `<table class="insights-table" aria-labelledby="insights-title">
    <thead><tr><th scope="col">${report.metric === 'status' ? (report.segment === 'none' ? 'Status' : `Status and ${segments[report.segment].toLowerCase()}`) : report.segment === 'none' ? 'Scope' : segments[report.segment]}</th><th scope="col">${unit}</th></tr></thead>
    <tbody>${report.rows.map(row => `<tr><th scope="row">${row.issues.length ? `<details><summary>${escape(row.label)}</summary>
      <ul>${row.issues.map(issue => `<li><a href="${escape(issueLink(issue))}"><span>${escape(issue.identifier)}</span> ${escape(issue.title)}</a>
        <span class="insights-issue-value">${format.format(issue.value)}${report.metric === 'status' ? ' h' : ''}</span></li>`).join('')}</ul>
      ${row.issueCount > row.issues.length ? `<p>Showing ${row.issues.length} of ${row.issueCount} issues.</p>` : ''}</details>` : escape(row.label)}</th>
      <td><div class="insights-measure"><meter aria-hidden="true" min="0" max="${max}" value="${row.value}"></meter><span>${format.format(row.value)}</span></div></td></tr>`).join('')}</tbody></table>`
    : '<p class="insights-empty">No activity matches this report.</p>'}`;
}

export const insightPath = teamId => teamId ? `#team/${encodeURIComponent(teamId)}/insights` : '#insights';
export const dashboardLink = (teamId, id = 'all') => `${insightPath(teamId)}?dashboard=${encodeURIComponent(id)}`;

export function insightsNavigation(teamId, dashboard, returnTo, capacity) {
  return `<nav class="insights-nav tabs" aria-label="Insights">
    <a class="tab ${dashboard || capacity ? '' : 'current'}" href="${insightPath(teamId)}" ${dashboard || capacity ? '' : 'aria-current="page"'}>Reports</a>
    <a class="tab ${dashboard ? 'current' : ''}" href="${dashboardLink(teamId)}" ${dashboard ? 'aria-current="page"' : ''}>Dashboards</a>
    <a class="tab ${capacity ? 'current' : ''}" href="${insightPath(teamId)}?capacity=current" ${capacity ? 'aria-current="page"' : ''}>Cycle capacity</a>
    ${returnTo ? `<a class="tab" href="${escape(returnTo)}">Back to dashboard</a>` : ''}
  </nav>`;
}

export function insightDashboardList(boards, teamId) {
  return `<section class="insights-page">
    <header class="insights-summary"><h2>Dashboards</h2><button type="button" class="button primary" data-action="new-insight-dashboard">New dashboard</button></header>
    ${boards.length ? `<ul class="insights-dashboard-list">${boards.map(board => `<li><a href="${dashboardLink(teamId, board.id)}"><strong>${escape(board.title)}</strong>
      <span>${board.visibility === 'private' ? 'Personal' : teamId ? 'Shared with team viewers' : 'Shared with workspace members'}
      · ${board.chart_count} ${board.chart_count === 1 ? 'chart' : 'charts'}</span></a></li>`).join('')}</ul>`
    : '<p class="insights-empty">No dashboards in this scope. Create one, then save charts from Reports.</p>'}
  </section>`;
}

export function insightDashboardPage(board) {
  const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const id = escape(board.id);
  return `<section class="insights-page">
    <a class="text-button" href="${dashboardLink(board.team_id)}">All dashboards</a>
    <header class="insights-summary">
      <div><h2 id="insight-dashboard-title" tabindex="-1">${escape(board.title)}</h2>
        <p>${board.visibility === 'private' ? 'Personal dashboard' : board.team_id ? 'Team dashboard' : 'Workspace dashboard'}</p></div>
      ${board.can_manage ? `<div class="insights-actions">
        <button type="button" class="button compact" data-action="rename-insight-dashboard" data-id="${id}">Rename</button>
        <button type="button" class="button compact" data-action="delete-insight-dashboard" data-id="${id}">Delete dashboard</button></div>` : ''}
    </header>
    ${board.charts.length ? `<div class="insights-dashboard-grid">${board.charts.map((chart, index) => {
      const chartId = escape(chart.id);
      const details = chart.details;
      const max = chart.rows?.reduce((maximum, row) => Math.max(maximum, row.value), 1);
      const path = insightPath(board.team_id);
      const edit = new URLSearchParams(chart.query);
      edit.set('edit_dashboard', board.id);
      edit.set('edit_chart', chart.id);
      edit.set('edit_version', board.version);
      const controls = board.can_manage ? `<div class="insights-actions">
        <button type="button" class="button compact" data-action="move-insight-chart" data-id="${chartId}" data-direction="up" ${index === 0 ? 'disabled' : ''} aria-label="Move ${escape(chart.title)} earlier">↑</button>
        <button type="button" class="button compact" data-action="move-insight-chart" data-id="${chartId}" data-direction="down" ${index === board.charts.length - 1 ? 'disabled' : ''} aria-label="Move ${escape(chart.title)} later">↓</button>
        ${chart.unavailable ? '' : `<a class="button compact" href="${path}?${escape(edit.toString())}" aria-label="Edit ${escape(chart.title)}">Edit</a>`}
        <button type="button" class="button compact" data-action="remove-insight-chart" data-id="${chartId}" data-title="${escape(chart.title)}" aria-label="Remove ${escape(chart.title)}">Remove</button>
      </div>` : '';
      return `<article class="insights-chart" aria-labelledby="chart-${chartId}"><header><h3 id="chart-${chartId}" tabindex="-1">${escape(chart.title)}</h3>${controls}</header>
        ${chart.unavailable ? '<p>Report unavailable with your current team access.</p>' : `
          <p>${metrics[details.metric][0]}${details.metric === 'workload' ? '' : ` · ${details.start} to ${details.end} (${escape(details.timezone)})`}</p>
          <p class="insights-chart-total">${format.format(chart.total)}${details.metric === 'status' ? ' h' : ''}</p>
          ${details.segment === 'label' ? `<p>${labelBreakdownHelp}</p>` : ''}
          ${chart.total ? `<dl>${chart.rows.map(row => `<div><dt>${escape(row.label)}</dt><dd class="insights-measure"><meter aria-hidden="true" min="0" max="${max}" value="${row.value}"></meter><span>${format.format(row.value)}</span></dd></div>`).join('')}</dl>
            ${chart.groupCount > chart.rows.length ? `<p>${details.segment === 'day' ? 'Latest' : 'Top'} ${chart.rows.length} of ${chart.groupCount} groups</p>` : ''}`
            : '<p>No activity matches this chart.</p>'}
          <a class="button compact" href="${path}?${escape(chart.query)}" aria-label="Open report for ${escape(chart.title)}">Open report</a>`}
      </article>`;
    }).join('')}</div>` : `<p class="insights-empty">This dashboard has no charts. <a class="text-button" href="${insightPath(board.team_id)}">Open Reports</a> to save one.</p>`}
  </section>`;
}
