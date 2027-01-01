import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.RELAY_DB = ':memory:';
const { all, one, run } = await import('../db.mjs');
const { cycleCapacityReport, cycleForecastHistory, cycleReportCsv, runCycleMaintenance } = await import('../cycle-reports.mjs');

test('cycle scheduler recovers successive rollovers without inventing missed days or forecasting from late totals', () => {
  run("UPDATE cycle_reporting SET tracking_from = '2040-05-01'");
  run("UPDATE teams SET cycle_timezone = 'America/New_York' WHERE id = 'studio'");
  run("INSERT INTO cycle_rollover_settings VALUES ('studio', '2040-05-01')");
  for (const [id, start, end] of [
    ['recovery-first', '2040-05-01', '2040-05-07'],
    ['recovery-second', '2040-05-08', '2040-05-14'],
    ['recovery-third', '2040-05-15', '2040-05-21'],
  ]) run("INSERT INTO cycles(id, team_id, name, start_date, end_date) VALUES (?, 'studio', ?, ?, ?)", id, id, start, end);
  run("UPDATE issues SET cycle_id = 'recovery-first' WHERE id = 'PRD-18'");
  run("UPDATE issues SET cycle_id = 'recovery-second' WHERE id = 'PRD-11'");
  const before = Date.parse('2040-05-02T04:00:00Z');
  const returned = Date.parse('2040-05-15T04:00:00Z');
  runCycleMaintenance(before);
  assert.deepEqual(runCycleMaintenance(returned), ['studio']);
  assert.deepEqual(runCycleMaintenance(returned + 60_000), []);
  const actor = { id: 'mira', role: 'owner' };
  const get = (id) => cycleCapacityReport(actor, 'recovery-' + id, 'issues', returned);
  const first = get('first');
  const second = get('second');
  const third = get('third');
  assert.deepEqual(first.trend.map(row => [row.day, row.delayed]), [['2040-05-02', false], ['2040-05-15', true]]);
  assert.equal(first.recordedAt, '2040-05-15T04:00:00.000Z');
  assert.equal(first.carryover.issues, 1);
  assert.deepEqual(second.totals, { planned: 2, completed: 1, open: 1 });
  assert.equal(second.carryover.issues, 1);
  assert.deepEqual(third.trend.map(row => [row.day, row.planned]), [['2040-05-15', 1]]);
  assert.equal(third.forecast, 1);
  assert.deepEqual(third.sample.map(row => row.id), ['recovery-second']);
  assert.deepEqual(cycleForecastHistory([{ id: 'recovery-first' }, { id: 'recovery-second' }]).map(row => row.id), ['recovery-second']);
  assert.equal(one("SELECT cycle_id FROM issues WHERE id = 'PRD-18'").cycle_id, 'recovery-third');
  assert.equal(all("SELECT id FROM activity WHERE issue_id = 'PRD-18' AND actor_id = 'cycle-rollover'").length, 2);
  assert.match(cycleReportCsv(first), /"Late final"/);
});
