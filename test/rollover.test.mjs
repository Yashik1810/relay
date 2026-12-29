import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.RELAY_DB = ':memory:';
const { all, one, run } = await import('../db.mjs');
const { configureRollover, generateCycles, previewCycleSchedule, rollOverCycles } = await import('../planning.mjs');

test('rollover waits for the next cycle, preserves completion totals, and handles catch-up once', () => {
  run("INSERT INTO cycle_rollover_settings VALUES ('studio', '2040-05-01')");
  run("INSERT INTO team_estimates VALUES ('studio', 1, 'fibonacci', 1, 1, 1)");
  for (const [id, start, end] of [
    ['old', '2040-04-16', '2040-04-30'], ['first', '2040-05-01', '2040-05-07'],
    ['second', '2040-05-10', '2040-05-16'], ['third', '2040-05-17', '2040-05-23'],
  ]) run("INSERT INTO cycles(id, team_id, name, start_date, end_date) VALUES (?, 'studio', ?, ?, ?)", id, id, start, end);
  run("UPDATE issues SET cycle_id = 'old' WHERE id = 'PRD-12'");
  run("UPDATE issues SET cycle_id = 'first' WHERE id IN ('PRD-18', 'PRD-17', 'PRD-16', 'PRD-15', 'PRD-11')");
  run("UPDATE issues SET archived_at = '2040-05-01T00:00:00Z' WHERE id = 'PRD-16'");
  for (const [id, estimate] of [['PRD-18', 8], ['PRD-17', 0], ['PRD-16', 13], ['PRD-11', 5]]) run('UPDATE issues SET estimate = ? WHERE id = ?', estimate, id);
  const cycle = id => one('SELECT cycle_id FROM issues WHERE id = ?', id).cycle_id;
  assert.deepEqual(rollOverCycles('2040-05-08'), []);
  assert.equal(cycle('PRD-18'), 'first');
  assert.deepEqual(rollOverCycles('2040-05-17'), ['studio']);
  assert.equal(cycle('PRD-18'), 'third');
  assert.equal(cycle('PRD-17'), 'third');
  assert.equal(cycle('PRD-11'), 'first');
  assert.equal(cycle('PRD-15'), 'first');
  assert.equal(cycle('PRD-16'), 'first');
  assert.equal(cycle('PRD-12'), 'old');
  assert.deepEqual({ ...one("SELECT total, completed, carried FROM cycle_rollovers WHERE cycle_id = 'first'") }, { total: 4, completed: 1, carried: 2 });
  assert.deepEqual({ ...one("SELECT effort_total, effort_completed, effort_carried FROM cycle_rollovers WHERE cycle_id = 'first'") }, { effort_total: 14, effort_completed: 5, effort_carried: 8 });
  run("UPDATE issues SET cycle_id = 'third', estimate = 1 WHERE id = 'PRD-11'");
  assert.equal(one("SELECT completed FROM cycle_rollovers WHERE cycle_id = 'first'").completed, 1);
  assert.equal(one("SELECT effort_completed FROM cycle_rollovers WHERE cycle_id = 'first'").effort_completed, 5);
  assert.deepEqual(rollOverCycles('2040-05-17'), []);
  assert.equal(one("SELECT count(*) AS count FROM activity WHERE actor_id = 'cycle-rollover'").count, 4);
});

test('recurring schedules respect pauses, maintain a future buffer, and preserve existing cycles', () => {
  run("INSERT INTO cycle_schedules(team_id, enabled_from, duration_weeks, cooldown_weeks, upcoming_count) VALUES ('platform', '2041-06-01', 2, 1, 2)");
  assert.deepEqual(generateCycles('2041-06-01'), ['platform']);
  const generated = () => all(`SELECT start_date, end_date FROM cycles WHERE team_id = 'platform'
    AND start_date >= '2041-06-01' ORDER BY start_date`);
  const initial = generated();
  assert.deepEqual(initial.map(row => [row.start_date, row.end_date]), [
    ['2041-06-01', '2041-06-14'], ['2041-06-22', '2041-07-05'], ['2041-07-13', '2041-07-26'],
  ]);
  assert.deepEqual(generateCycles('2041-06-02'), []);
  run("UPDATE cycle_schedules SET duration_weeks = 1, cooldown_weeks = 0 WHERE team_id = 'platform'");
  assert.deepEqual(generateCycles('2041-06-22'), ['platform']);
  assert.deepEqual(generated().slice(0, 3), initial.slice(0, 3));
  assert.deepEqual({ ...generated()[3] }, { start_date: '2041-07-27', end_date: '2041-08-02' });
  run("DELETE FROM cycle_schedules WHERE team_id = 'platform'");
  assert.deepEqual(generateCycles('2041-08-03'), []);
  assert.equal(one("SELECT count(*) AS count FROM cycles WHERE team_id = 'platform' AND start_date >= '2041-06-01'").count, 4);
});

test('weekday alignment honors the break, and resuming skips dates during the pause', () => {
  const schedule = { duration_weeks: 1, cooldown_weeks: 1, upcoming_count: 2, start_weekday: 3, paused: false };
  const settings = { enabled: false, schedule };
  configureRollover('studio', settings, '2050-01-01');
  const preview = previewCycleSchedule('studio', settings, '2050-01-01');
  assert.equal(preview.dates.length, 2);
  assert.ok(preview.dates.every(cycle => new Date(cycle.start_date).getUTCDay() === 3));
  assert.equal((Date.parse(preview.dates[1].start_date) - Date.parse(preview.dates[0].end_date)) / 86_400_000, 8);
  assert.deepEqual(generateCycles('2050-01-01'), ['studio']);
  const generated = () => all("SELECT name, start_date, end_date FROM cycles WHERE team_id = 'studio' AND start_date >= '2050-01-01' ORDER BY start_date").map(row => ({ ...row }));
  assert.deepEqual(generated(), preview.dates);
  configureRollover('studio', { ...settings, schedule: { ...schedule, paused: true } }, '2050-01-02');
  assert.equal(previewCycleSchedule('studio', { enabled: false }, '2050-04-01').status, 'paused');
  assert.deepEqual(generateCycles('2050-04-01'), []);
  assert.deepEqual(generated(), preview.dates);
  configureRollover('studio', settings, '2050-04-01');
  assert.deepEqual(generateCycles('2050-04-01'), ['studio']);
  assert.deepEqual(generated().slice(0, 2), preview.dates);
  assert.ok(generated().slice(2).every(cycle => cycle.start_date >= '2050-04-01' && new Date(cycle.start_date).getUTCDay() === 3));
});
