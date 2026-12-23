import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.RELAY_DB = ':memory:';
const { one, run } = await import('../db.mjs');
const { rollOverCycles } = await import('../planning.mjs');

test('rollover waits for the next cycle, preserves completion totals, and handles catch-up once', () => {
  run("INSERT INTO cycle_rollover_settings VALUES ('studio', '2040-05-01')");
  for (const [id, start, end] of [
    ['old', '2040-04-16', '2040-04-30'], ['first', '2040-05-01', '2040-05-07'],
    ['second', '2040-05-10', '2040-05-16'], ['third', '2040-05-17', '2040-05-23'],
  ]) run("INSERT INTO cycles VALUES (?, 'studio', ?, ?, ?)", id, id, start, end);
  run("UPDATE issues SET cycle_id = 'old' WHERE id = 'PRD-12'");
  run("UPDATE issues SET cycle_id = 'first' WHERE id IN ('PRD-18', 'PRD-17', 'PRD-16', 'PRD-15', 'PRD-11')");
  run("UPDATE issues SET archived_at = '2040-05-01T00:00:00Z' WHERE id = 'PRD-16'");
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
  run("UPDATE issues SET cycle_id = 'third' WHERE id = 'PRD-11'");
  assert.equal(one("SELECT completed FROM cycle_rollovers WHERE cycle_id = 'first'").completed, 1);
  assert.deepEqual(rollOverCycles('2040-05-17'), []);
  assert.equal(one("SELECT count(*) AS count FROM activity WHERE actor_id = 'cycle-rollover'").count, 4);
});
