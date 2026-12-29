import { randomUUID } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import { all, one, run, transaction } from './db.mjs';
import { insightFilters, issueInsights } from './insights.mjs';
import { assert, string } from './validation.mjs';
import { canSeeTeam, teamReviewer, visibleTeams } from './workspace.mjs';

const maxCharts = 12;

function canManage(actor, dashboard) {
  if (dashboard.visibility === 'private') return dashboard.owner_id === actor.id;
  return dashboard.team_id ? teamReviewer(actor, dashboard.team_id) : actor.role === 'owner';
}

function metadata(actor, { charts, ...dashboard }) {
  return { ...dashboard, chart_count: JSON.parse(charts).length, can_manage: canManage(actor, dashboard) };
}

export function insightDashboards(actor, teams) {
  if (actor.role === 'guest') return [];
  const visible = new Set(teams.map(team => team.id));
  return all(`SELECT * FROM insight_dashboards WHERE visibility = 'shared' OR owner_id = ? ORDER BY title COLLATE NOCASE, id`, actor.id)
    .filter(dashboard => !dashboard.team_id || visible.has(dashboard.team_id))
    .map(dashboard => metadata(actor, dashboard));
}

function visibleDashboard(actor, id) {
  assert(actor.role !== 'guest', 'Insights are available to workspace members.', 403);
  const dashboard = one('SELECT * FROM insight_dashboards WHERE id = ?', id);
  assert(dashboard && (dashboard.visibility === 'shared' || dashboard.owner_id === actor.id)
    && (!dashboard.team_id || canSeeTeam(actor, dashboard.team_id)), 'Dashboard not found.', 404);
  return dashboard;
}

export function readInsightDashboard(actor, id) {
  const dashboard = visibleDashboard(actor, id);
  const now = Date.now();
  const accessible = new Set(visibleTeams(actor).map(team => team.id));
  const charts = JSON.parse(dashboard.charts).map(({ filters, ...chart }) => {
    const chartTeam = dashboard.team_id || filters.team;
    if (chartTeam && !accessible.has(chartTeam)) return { ...chart, unavailable: true };
    const query = new URLSearchParams(filters);
    if (dashboard.team_id) query.set('team', dashboard.team_id);
    if (chart.rangeDays) {
      const end = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(filters.timezone).toPlainDate();
      query.set('start', end.subtract({ days: chart.rangeDays - 1 }).toString());
      query.set('end', end.toString());
    }
    const { rows, total, ...details } = issueInsights(actor, query, now, false);
    return { ...chart, query: query.toString(), details, total, groupCount: rows.length,
      rows: details.segment === 'day' ? rows.slice(-7) : rows.slice(0, 7) };
  });
  return { ...metadata(actor, dashboard), charts };
}

function savedChart(actor, dashboard, input, id) {
  const title = string(input.title, 100, 'Chart title');
  const query = new URLSearchParams(string(input.query, 1000, 'Report filters'));
  const { metric, segment, team, timezone, startDay, endDay, dayCount } = insightFilters(actor, query);
  assert(!dashboard.team_id || dashboard.team_id === team, 'Use this dashboard’s team for the chart.');
  assert(dashboard.team_id || dashboard.visibility === 'private' || !team,
    'Use all visible teams for a shared workspace chart, or save it to a team dashboard.');
  assert(['fixed', 'rolling'].includes(input.range), 'Choose a date range.');
  const filters = { metric, segment, timezone, ...(!dashboard.team_id && team ? { team } : {}) };
  const rangeDays = metric !== 'workload' && input.range === 'rolling' ? dayCount : null;
  if (metric !== 'workload' && !rangeDays) {
    filters.start = startDay.toString();
    filters.end = endDay.toString();
  }
  return { id: id || randomUUID(), title, filters, rangeDays };
}

export function createInsightDashboard(actor, input) {
  assert(actor.role !== 'guest', 'Insights are available to workspace members.', 403);
  const title = string(input.title, 100, 'Dashboard title');
  const teamId = input.team_id || null;
  assert(!teamId || typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Team not found.', 404);
  assert(['private', 'shared'].includes(input.visibility), 'Choose dashboard visibility.');
  const dashboard = { id: randomUUID(), owner_id: actor.id, team_id: teamId, title, visibility: input.visibility };
  assert(canManage(actor, dashboard), 'You cannot publish a dashboard in this scope.', 403);
  const charts = JSON.stringify(input.chart ? [savedChart(actor, dashboard, input.chart)] : []);
  run('INSERT INTO insight_dashboards(id, owner_id, team_id, title, visibility, charts) VALUES (?, ?, ?, ?, ?, ?)',
    dashboard.id, actor.id, teamId, title, input.visibility, charts);
  return metadata(actor, { ...dashboard, version: 1, charts });
}

export function changeInsightDashboard(actor, id, input, remove) {
  return transaction(() => {
    const dashboard = visibleDashboard(actor, id);
    assert(canManage(actor, dashboard), 'You cannot edit this dashboard.', 403);
    assert(input.version === dashboard.version, 'This dashboard changed. Reopen it and try again.', 409);
    if (remove) {
      run('DELETE FROM insight_dashboards WHERE id = ?', id);
      return metadata(actor, dashboard);
    }
    const charts = JSON.parse(dashboard.charts);
    switch (input.action) {
      case 'rename':
        dashboard.title = string(input.title, 100, 'Dashboard title');
        break;
      case 'add-chart':
        assert(charts.length < maxCharts, `A dashboard can contain up to ${maxCharts} charts.`);
        charts.push(savedChart(actor, dashboard, input));
        break;
      case 'edit-chart':
      case 'remove-chart':
      case 'move-chart': {
        const index = charts.findIndex(chart => chart.id === input.chart_id);
        assert(index !== -1, 'Chart not found.', 404);
        if (input.action === 'edit-chart') charts[index] = savedChart(actor, dashboard, input, input.chart_id);
        else if (input.action === 'remove-chart') charts.splice(index, 1);
        else {
          assert(['up', 'down'].includes(input.direction), 'Choose a direction.');
          const neighbor = index + (input.direction === 'up' ? -1 : 1);
          assert(charts[neighbor], 'This chart is already at the edge of the dashboard.');
          [charts[index], charts[neighbor]] = [charts[neighbor], charts[index]];
        }
        break;
      }
      default:
        assert(false, 'Choose a dashboard action.');
    }
    dashboard.charts = JSON.stringify(charts);
    dashboard.version += 1;
    run('UPDATE insight_dashboards SET title = ?, charts = ?, version = ? WHERE id = ?',
      dashboard.title, dashboard.charts, dashboard.version, id);
    return metadata(actor, dashboard);
  });
}
