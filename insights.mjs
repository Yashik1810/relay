import { Temporal } from '@js-temporal/polyfill';
import { all } from './db.mjs';
import { normalizeTimeZone, shiftTime } from './service-calendar.mjs';
import { assert, date } from './validation.mjs';
import { canSeeTeam, visibleTeams } from './workspace.mjs';
import { priorityNames } from './public/priority.js';

const hour = 3_600_000;
const metrics = ['created', 'completed', 'workload', 'status'];
const segments = ['day', 'team', 'priority', 'assignee', 'project', 'cycle', 'status', 'label', 'none'];

export function insightFilters(actor, params, now = Date.now()) {
  assert(actor.role !== 'guest', 'Insights are available to workspace members.', 403);
  const metric = params.get('metric') || 'created';
  const segment = params.get('segment') || (['created', 'completed'].includes(metric) ? 'day' : 'team');
  assert(metrics.includes(metric) && segments.includes(segment) && (segment !== 'day' || ['created', 'completed'].includes(metric)),
    'Choose a supported metric and breakdown.');
  const team = params.get('team');
  assert(!team || canSeeTeam(actor, team), 'Team not found.', 404);

  const timezone = normalizeTimeZone(params.get('timezone') || 'UTC');
  const today = localDate(now, timezone);
  const endDay = Temporal.PlainDate.from(date(params.get('end') || today, 'End date'));
  const startDay = Temporal.PlainDate.from(date(params.get('start') || endDay.subtract({ days: 29 }).toString(), 'Start date'));
  const dayCount = startDay.until(endDay).days + 1;
  assert(dayCount > 0 && dayCount <= 366 && Temporal.PlainDate.compare(endDay, today) <= 0, 'Choose up to 366 days ending today or earlier.');
  return { metric, segment, team, timezone, startDay, endDay, dayCount };
}

export function issueInsights(actor, params, now = Date.now(), includeIssues = true) {
  const { metric, segment, team, timezone, startDay, endDay } = insightFilters(actor, params, now);
  const start = shiftTime(startDay, '00:00', timezone);
  const end = shiftTime(endDay.add({ days: 1 }), '00:00', timezone);

  const visible = visibleTeams(actor);
  const visibleIds = JSON.stringify(visible.map(item => item.id));
  const scope = visible.filter(item => !team || item.id === team);
  const teams = new Map(scope.map(item => [item.id, item.name]));
  const teamIds = JSON.stringify([...teams.keys()]);
  const issues = all(`SELECT issue.id, issue.identifier, issue.title, issue.team_id, issue.priority, issue.assignee_id, issue.created_at,
      issue.archived_at, issue.project_id, issue.cycle_id, issue.status_id, status.name AS status_name,
      person.name AS assignee_name, status.category FROM issues AS issue
      JOIN statuses AS status ON status.id = issue.status_id LEFT JOIN people AS person ON person.id = issue.assignee_id
      WHERE issue.deleted_at IS NULL AND issue.team_id IN (SELECT value FROM json_each(?)) ORDER BY issue.identifier`, teamIds);
  const issueById = new Map(issues.map(issue => [issue.id, issue]));
  const projects = segment === 'project' ? new Map(all(`SELECT project.id, project.name FROM projects AS project
    WHERE project.deleted_at IS NULL AND EXISTS (
      SELECT 1 FROM project_teams WHERE project_id = project.id AND team_id IN (SELECT value FROM json_each(?))
    )`, visibleIds).map(project => [project.id, project.name])) : null;
  const cycles = segment === 'cycle' ? new Map(all('SELECT id, name FROM cycles WHERE team_id IN (SELECT value FROM json_each(?))',
    teamIds).map(cycle => [cycle.id, cycle.name])) : null;
  const labels = segment === 'label' ? Map.groupBy(all(`SELECT link.issue_id, label.id, label.name, label.team_id
    FROM issue_labels AS link JOIN labels AS label ON label.id = link.label_id JOIN issues AS issue ON issue.id = link.issue_id
    WHERE issue.deleted_at IS NULL AND issue.team_id IN (SELECT value FROM json_each(?))
      AND (label.team_id IS NULL OR label.team_id IN (SELECT value FROM json_each(?)))`, teamIds, visibleIds), label => label.issue_id) : null;
  const teamNames = new Map(visible.map(item => [item.id, item.name]));
  const rows = new Map();
  let total = 0;
  const group = (key, label) => {
    if (!rows.has(key)) rows.set(key, { label, value: 0, issues: new Map() });
    return rows.get(key);
  };
  if (segment === 'day') {
    for (let day = startDay; Temporal.PlainDate.compare(day, endDay) <= 0; day = day.add({ days: 1 })) {
      group(day.toString(), day.toString());
    }
  }

  function breakdown(issue, time) {
    const scoped = name => teams.size > 1 ? `${name} (${teams.get(issue.team_id)})` : name;
    switch (segment) {
      case 'label': {
        const assigned = labels.get(issue.id);
        return assigned?.length ? assigned.map(label => [label.id, label.team_id && teams.size > 1
          ? `${label.name} (${teamNames.get(label.team_id)})` : label.name]) : [[null, 'No label']];
      }
      case 'day': {
        const day = localDate(time, timezone);
        return [[day, day]];
      }
      case 'team': return [[issue.team_id, teams.get(issue.team_id)]];
      case 'priority': return [[issue.priority, priorityNames[issue.priority]]];
      case 'assignee': return [[issue.assignee_id, issue.assignee_name || 'Unassigned']];
      case 'project': return [projects.has(issue.project_id) ? [issue.project_id, projects.get(issue.project_id)] : [null, 'No visible project']];
      case 'cycle': return [cycles.has(issue.cycle_id) ? [issue.cycle_id, scoped(cycles.get(issue.cycle_id))] : [null, 'No cycle']];
      case 'status': return [[issue.status_id, scoped(issue.status_name)]];
      default: return [[null, 'All issues']];
    }
  }

  function record(issue, time, amount, status) {
    total += amount;
    const statusLabel = status && (teams.size > 1 && segment !== 'team' ? `${status.name} (${teams.get(issue.team_id)})` : status.name);
    for (const [segmentId, segmentLabel] of breakdown(issue, time)) {
      const label = status ? (segment === 'none' ? statusLabel : `${statusLabel} · ${segmentLabel}`) : segmentLabel;
      const row = group(status ? JSON.stringify([status.id, segmentId]) : segmentId, label);
      row.value += amount;
      const item = row.issues.get(issue.id);
      if (item) item.value += amount;
      else row.issues.set(issue.id, { id: issue.id, identifier: issue.identifier, title: issue.title, value: amount });
    }
  }

  if (metric === 'created' || metric === 'workload') {
    for (const issue of issues) {
      if (metric === 'created') {
        const time = Date.parse(issue.created_at);
        if (time >= start && time < end) record(issue, time, 1);
      } else if (!issue.archived_at && !['completed', 'canceled'].includes(issue.category)) record(issue, now, 1);
    }
  } else if (metric === 'completed') {
    for (const event of all(`SELECT history.issue_id, history.team_id, history.occurred_at FROM issue_status_history AS history
      JOIN issues AS issue ON issue.id = history.issue_id AND issue.team_id = history.team_id
      WHERE issue.deleted_at IS NULL AND issue.team_id IN (SELECT value FROM json_each(?))
        AND history.completed = 1 AND history.occurred_at >= ? AND history.occurred_at < ?`, teamIds, start, end)) {
      record(issueById.get(event.issue_id), event.occurred_at, 1);
    }
  } else {
    const until = Math.min(now, end);
    const visits = all(`WITH history AS (
        SELECT entry.*, LEAD(entry.occurred_at, 1, ?) OVER (PARTITION BY entry.issue_id ORDER BY entry.occurred_at, entry.id) AS left_at
        FROM issue_status_history AS entry JOIN issues AS issue ON issue.id = entry.issue_id
        WHERE issue.deleted_at IS NULL AND issue.team_id IN (SELECT value FROM json_each(?)) AND entry.occurred_at < ?
      )
      SELECT history.*, COALESCE(status.name, history.status_name) AS name FROM history
      JOIN issues AS issue ON issue.id = history.issue_id AND issue.team_id = history.team_id
      LEFT JOIN statuses AS status ON status.id = history.status_id AND status.team_id = history.team_id
      WHERE left_at > ?`, until, teamIds, until, start);
    for (const visit of visits) {
      const duration = visit.left_at - Math.max(start, visit.occurred_at);
      if (duration > 0) record(issueById.get(visit.issue_id), visit.occurred_at, duration / hour, { id: visit.status_id, name: visit.name });
    }
  }

  const result = [...rows.values()].map(({ issues, ...row }) => ({
    ...row, issueCount: issues.size, ...(includeIssues ? { issues: [...issues.values()].slice(0, 100) } : {}),
  }));
  if (segment !== 'day') result.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  return { metric, segment, timezone, start: startDay.toString(), end: endDay.toString(), asOf: new Date(now).toISOString(), total, rows: result };
}

function localDate(time, timezone) {
  return Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(timezone).toPlainDate().toString();
}

export function insightsTableCsv(rows) {
  const cell = value => {
    const text = String(value);
    const safe = typeof value === 'string' && /^[\s\uFEFF]*[=+@\-\t\r\n]/u.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function insightsCsv(report) {
  const dates = report.metric === 'workload' ? ['', '', ''] : [report.start, report.end, report.timezone];
  const numeric = value => report.metric === 'status' ? Number(value.toFixed(4)) : value;
  return insightsTableCsv([['Group', 'Value', 'Unit', 'Unique issues', 'Metric', 'Start', 'End', 'Time zone', 'Reported at (UTC)', 'Breakdown', 'Report total'],
    ...report.rows.map(row => [row.label, numeric(row.value),
      report.metric === 'status' ? 'hours' : report.metric === 'completed' ? 'completions' : 'issues',
      row.issueCount, report.metric, ...dates, report.asOf, report.segment, numeric(report.total)]),
  ]);
}
