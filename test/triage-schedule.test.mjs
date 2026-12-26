import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeCoverage, scheduledReviewer } from '../triage-schedule.mjs';

test('coverage handoffs follow calendar days and local clock times across daylight saving', () => {
  const reviewers = ['Alice', 'Brian'];
  const schedule = normalizeCoverage({
    starts_on: '2026-03-01', handoff_time: '09:00', interval_days: 7, timezone: 'America/New_York',
    absences: [{ reviewer_id: 'Brian', from: '2026-03-09', through: '2026-03-10' }],
  }, reviewers);
  const assignee = (instant, eligible = reviewers) => scheduledReviewer(schedule, reviewers, new Set(eligible), Date.parse(instant));
  assert.deepEqual(assignee('2026-03-01T13:59:59Z'), { assignee: null, next_handoff_at: Date.parse('2026-03-01T14:00:00Z') });
  assert.deepEqual(assignee('2026-03-01T14:00:00Z'), { assignee: 'Alice', next_handoff_at: Date.parse('2026-03-08T13:00:00Z') });
  assert.equal(assignee('2026-03-08T12:59:59Z').assignee, 'Alice');
  assert.equal(assignee('2026-03-08T13:00:00Z').assignee, 'Brian');
  assert.equal(assignee('2026-03-09T04:00:00Z').assignee, 'Alice');
  assert.equal(assignee('2026-03-11T04:00:00Z').assignee, 'Brian');
  assert.equal(assignee('2026-03-09T04:00:00Z', ['Brian']).assignee, null);
  assert.equal(assignee('2026-03-15T13:00:00Z').assignee, 'Alice');
});

test('coverage validates dates, clock time, interval, and reviewer availability entries', () => {
  const reviewers = ['Alice'];
  const schedule = { starts_on: '2026-12-25', handoff_time: '08:30', interval_days: 7, timezone: 'UTC' };
  const validate = changes => normalizeCoverage({ ...schedule, ...changes }, reviewers);
  assert.throws(() => validate({ starts_on: '2026-02-31' }), /valid date/);
  assert.throws(() => validate({ handoff_time: '24:00' }), /handoff time/);
  assert.throws(() => validate({ interval_days: 0 }), /rotation length/);
  assert.throws(() => validate({ timezone: 'Unknown/Zone' }), /valid time zone/);
  assert.throws(() => validate({ absences: [{ reviewer_id: 'Brian', from: '2026-12-25', through: '2026-12-26' }] }), /reviewer in this rotation/);
  assert.throws(() => validate({ absences: [{ reviewer_id: 'Alice', from: '2026-12-25', through: '2026-12-24' }] }), /absence end date/);
});
