import { all, one, run, transaction } from './db.mjs';
import { estimateSettings } from './estimates.mjs';
import { averageCompleted, comparableCycles, effortPoints, pointsScaleKey } from './public/estimation.js';
import { canSeeTeam } from './workspace.mjs';
import { assert } from './validation.mjs';
import { insightsTableCsv } from './insights.mjs';
import { cycleCalendarDay } from './public/cycle-calendar.js';
import { generateCycles, rollOverCycles } from './planning.mjs';
import { cycleAvailability } from './cycle-availability.mjs';

const delayed = (day, end) => Date.parse(day) - Date.parse(end) > 86_400_000;

const emptyWork = () => ({ planned: 0, completed: 0, open: 0 });

function cycleSummary(id, settings) {
  const byPerson = new Map();
  const issues = all(`SELECT issue.assignee_id, issue.estimate, status.category FROM issues AS issue
    JOIN statuses AS status ON status.id = issue.status_id
    WHERE issue.cycle_id = ? AND issue.deleted_at IS NULL AND issue.archived_at IS NULL`, id);
  const pointsKey = pointsScaleKey(settings);
  for (const issue of issues) {
    if (!byPerson.has(issue.assignee_id)) {
      byPerson.set(issue.assignee_id, { id: issue.assignee_id, issues: emptyWork(), points: pointsKey ? emptyWork() : null });
    }
    const row = byPerson.get(issue.assignee_id);
    const stage = issue.category === 'completed' ? 'completed' : issue.category === 'canceled' ? null : 'open';
    row.issues.planned += 1;
    if (stage) row.issues[stage] += 1;
    if (row.points) {
      const points = effortPoints(issue.estimate, settings);
      row.points.planned += points;
      if (stage) row.points[stage] += points;
    }
  }
  const people = [...byPerson.values()];
  function sum(unit) {
    return people.reduce((totals, person) => {
      totals.planned += person[unit].planned;
      totals.completed += person[unit].completed;
      totals.open += person[unit].open;
      return totals;
    }, emptyWork());
  }
  return { issues: sum('issues'), points: pointsKey ? sum('points') : null, pointsKey, people };
}

function writeCycleSnapshot(cycle, day, time) {
  const closed = cycle.end_date < day;
  const saved = run(`INSERT OR IGNORE INTO cycle_report_snapshots(cycle_id, day, recorded_at, closed, summary, timezone)
    VALUES (?, ?, ?, ?, ?, ?)`, cycle.id, day, new Date(time).toISOString(), Number(closed),
  JSON.stringify(cycleSummary(cycle.id, estimateSettings(cycle.team_id))), cycle.timezone);
  if (closed && saved.changes) run('UPDATE cycles SET timezone = ? WHERE id = ? AND timezone IS NULL', cycle.timezone, cycle.id);
  return saved.changes;
}

export function snapshotCycles(time = Date.now(), phase = 'all') {
  return transaction(() => {
    const affected = new Set();
    const zones = all('SELECT cycle_timezone AS timezone FROM teams UNION SELECT timezone FROM cycles WHERE timezone IS NOT NULL');
    const days = JSON.stringify(Object.fromEntries(zones.map(({ timezone }) => [timezone, cycleCalendarDay(time, timezone)])));
    const cycles = all(`SELECT cycle.id, cycle.team_id, cycle.end_date, calendar.key AS timezone, calendar.value AS day
      FROM cycles AS cycle JOIN teams AS team ON team.id = cycle.team_id
      JOIN json_each(?) AS calendar ON calendar.key = COALESCE(cycle.timezone, team.cycle_timezone)
      WHERE team.retired_at IS NULL AND team.deleted_at IS NULL AND cycle.start_date <= calendar.value AND cycle.end_date >= (SELECT tracking_from FROM cycle_reporting WHERE id = 1)
        AND (? = 'all' OR (cycle.end_date < calendar.value) = (? = 'closing'))
        AND NOT EXISTS (SELECT 1 FROM cycle_report_snapshots AS snapshot
          WHERE snapshot.cycle_id = cycle.id AND (snapshot.day = calendar.value OR snapshot.closed = 1))
        AND NOT EXISTS (SELECT 1 FROM cycle_rollovers AS rollover WHERE rollover.cycle_id = cycle.id)`, days, phase, phase);
    for (const cycle of cycles) {
      if (writeCycleSnapshot(cycle, cycle.day, time)) affected.add(cycle.team_id);
    }
    return [...affected];
  });
}

export function runCycleMaintenance(time = Date.now()) {
  const generated = generateCycles(time);
  const rolled = rollOverCycles(time, (cycle, instant) => {
    const tracking = one('SELECT tracking_from FROM cycle_reporting WHERE id = 1').tracking_from;
    if (cycle.end_date >= tracking && !one('SELECT 1 FROM cycle_report_snapshots WHERE cycle_id = ? AND closed = 1', cycle.id)) {
      writeCycleSnapshot(cycle, cycleCalendarDay(instant, cycle.timezone), instant);
    }
  });
  return [...new Set([...generated, ...rolled, ...snapshotCycles(time)])];
}

function readSnapshot(row) {
  return row && { day: row.day, timezone: row.timezone, recordedAt: row.recorded_at, closed: Boolean(row.closed), ...JSON.parse(row.summary) };
}

function rollup(entry) {
  return entry && { issues: { planned: entry.total, completed: entry.completed, open: entry.carried },
    points: entry.effort_total === null ? null : { planned: entry.effort_total, completed: entry.effort_completed, open: entry.effort_carried },
    pointsKey: null, people: [], recordedAt: entry.recorded_at };
}

const round = number => Math.round(number * 10) / 10;
export function cycleForecastHistory(cycles, includePeople = false) {
  const ids = JSON.stringify(cycles.map(cycle => cycle.id));
  return all(`SELECT cycle.id, cycle.name, cycle.team_id, cycle.start_date, cycle.end_date,
      snapshot.summary AS snapshot_summary, snapshot.day AS snapshot_day, rollover.total, rollover.completed, rollover.carried,
      rollover.effort_total, rollover.effort_completed, rollover.effort_carried, rollover.recorded_at
    FROM cycles AS cycle LEFT JOIN cycle_report_snapshots AS snapshot ON snapshot.cycle_id = cycle.id AND snapshot.closed = 1
    LEFT JOIN cycle_rollovers AS rollover ON rollover.cycle_id = cycle.id
    WHERE cycle.id IN (SELECT value FROM json_each(?)) AND (snapshot.cycle_id IS NOT NULL OR rollover.cycle_id IS NOT NULL)`, ids)
    .filter(row => !row.snapshot_day || !delayed(row.snapshot_day, row.end_date))
    .map(row => {
      const { id, name, team_id, start_date, end_date, snapshot_summary } = row;
      const { people, ...summary } = snapshot_summary ? JSON.parse(snapshot_summary) : rollup(row);
      return { id, name, team_id, start_date, end_date, ...summary, ...(includePeople ? { people, hasAssignments: Boolean(snapshot_summary) } : {}) };
    });
}

export function cycleCapacityReport(actor, id, unit, time = Date.now()) {
  assert(actor.role !== 'guest', 'Insights are available to workspace members.', 403);
  const cycle = one(`SELECT cycle.id, cycle.name, cycle.team_id, cycle.start_date, cycle.end_date,
        COALESCE(cycle.timezone, team.cycle_timezone) AS timezone FROM cycles AS cycle
      JOIN teams AS team ON team.id = cycle.team_id WHERE cycle.id = ?`, id);
  assert(cycle && canSeeTeam(actor, cycle.team_id), 'Cycle not found.', 404);
  const day = cycleCalendarDay(time, cycle.timezone);
  const past = cycle.end_date < day;
  const rollover = one('SELECT * FROM cycle_rollovers WHERE cycle_id = ?', id);
  const recorded = all('SELECT * FROM cycle_report_snapshots WHERE cycle_id = ? ORDER BY day', id).map(readSnapshot);
  const final = recorded.find(snapshot => snapshot.closed);
  const current = past ? final || rollup(rollover) : cycleSummary(id, estimateSettings(cycle.team_id));
  unit ||= current?.points ? 'points' : 'issues';
  assert(['issues', 'points'].includes(unit), 'Choose issues or estimate points.');
  const totals = current?.[unit] ?? null;
  const previous = cycleForecastHistory(all('SELECT id FROM cycles WHERE team_id = ? AND end_date < ?', cycle.team_id, cycle.start_date), true);
  const recent = comparableCycles(cycle, previous, unit, current?.pointsKey);
  const forecast = averageCompleted(recent, unit);

  const personTotals = new Map();
  const detailedCycles = recent.filter(prior => prior.hasAssignments);
  for (const prior of detailedCycles) {
    for (const person of prior.people) {
      if (person.id) personTotals.set(person.id, (personTotals.get(person.id) ?? 0) + person[unit].completed);
    }
  }
  const assignments = new Map((current?.people ?? []).filter(person => person[unit]).map(person => [person.id, person]));
  if (!past && totals) {
    for (const { person_id } of all('SELECT person_id FROM team_members WHERE team_id = ?', cycle.team_id)) {
      if (personTotals.has(person_id) && !assignments.has(person_id)) assignments.set(person_id, { id: person_id, [unit]: emptyWork() });
    }
  }
  const people = [...assignments.values()].map(person => ({
    id: person.id,
    name: person.id ? one('SELECT name FROM people WHERE id = ?', person.id)?.name || 'Former assignee' : 'Unassigned',
    ...person[unit],
    forecast: person.id && personTotals.has(person.id) ? round(personTotals.get(person.id) / detailedCycles.length) : null,
  })).sort((a, b) => b.planned - a.planned || a.name.localeCompare(b.name));
  const pointsKey = current?.pointsKey ?? recorded.at(-1)?.pointsKey;
  const trend = recorded.filter(snapshot => snapshot[unit] && (unit !== 'points' || snapshot.pointsKey === pointsKey))
    .map(item => ({ day: item.day, timezone: item.timezone, recordedAt: item.recordedAt, closed: item.closed,
      delayed: item.closed && delayed(item.day, cycle.end_date), ...item[unit] }));
  if (!past && cycle.start_date <= day && totals) {
    const live = { day, timezone: cycle.timezone, recordedAt: new Date(time).toISOString(), closed: false, live: true, ...totals };
    if (trend.at(-1)?.day === day) trend[trend.length - 1] = live;
    else trend.push(live);
  }
  return { cycle, unit, totals, forecast, people, availability: cycleAvailability(actor, cycle, past),
    trend, detailedSampleCount: detailedCycles.length,
    recordedAt: current?.recordedAt ?? null, delayedFinal: Boolean(final && delayed(final.day, cycle.end_date)),
    carryover: rollover ? { into: rollover.next_cycle_id, issues: rollover.carried, points: rollover.effort_carried } : null,
    sample: recent.map(item => ({ id: item.id, name: item.name, end: item.end_date, completed: item[unit].completed })),
  };
}

export function cycleReportCsv(report) {
  const work = [
    [report.cycle.name, 'Team', '', report.totals?.planned ?? '', report.totals?.completed ?? '', report.totals?.open ?? '',
      report.forecast ?? '', report.unit, report.recordedAt ?? '', report.cycle.timezone, report.delayedFinal ? 'Late final' : ''],
    ...report.people.map(person => [report.cycle.name, 'Assignee', person.name, person.planned, person.completed, person.open,
      person.forecast ?? '', report.unit, report.recordedAt ?? '', report.cycle.timezone, report.delayedFinal ? 'Late final' : '']),
    ...report.trend.map(point => [report.cycle.name, 'Progress', point.day, point.planned, point.completed, point.open, '', report.unit,
      point.recordedAt, point.timezone, point.delayed ? 'Late final' : point.closed ? 'Final' : point.live ? 'Live' : 'Recorded']),
  ];
  const hours = minutes => minutes == null ? '' : Number((minutes / 60).toFixed(4));
  return insightsTableCsv([
    ['Cycle', 'Scope', 'Label', 'Planned', 'Completed', 'Open', 'Forecast', 'Unit', 'Recorded at (UTC)', 'Calendar time zone', 'Observation',
      'Scheduled hours', 'Time off hours', 'Available hours'],
    ...work.map(row => [...row, '', '', '']),
    ...report.availability.people.map(person => [report.cycle.name, 'Availability', person.name, '', '', '', '', 'hours', '',
      report.cycle.timezone, person.version ? 'Set' : 'Not set', hours(person.scheduledMinutes), hours(person.unavailableMinutes), hours(person.availableMinutes)]),
  ]);
}
