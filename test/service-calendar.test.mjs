import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterQuietHours, deadlineInHours, duringBusinessHours, nextDailyDelivery, normalizeBusinessSchedule } from '../service-calendar.mjs';

test('business deadlines skip closed hours and keep local shifts across daylight saving', () => {
  const schedule = normalizeBusinessSchedule({ days: [5, 1, 1], start: '09:00', end: '17:00', timezone: 'America/New_York' });
  assert.deepEqual(schedule.days, [1, 5]);
  const hours = (start, count, rule = schedule) => new Date(deadlineInHours(Date.parse(start), count, rule)).toISOString();
  assert.equal(hours('2026-03-06T21:00:00Z', 1), '2026-03-06T22:00:00.000Z');
  assert.equal(hours('2026-03-06T21:00:00Z', 2), '2026-03-09T14:00:00.000Z');
  assert.equal(hours('2026-03-07T15:00:00Z', 1), '2026-03-09T14:00:00.000Z');
  assert.equal(hours('2026-03-09T12:30:00Z', 1), '2026-03-09T14:00:00.000Z');
  assert.equal(hours('2026-03-06T21:00:00Z', 2, null), '2026-03-06T23:00:00.000Z');
});

test('business schedules reject unusable windows, weekdays and zones', () => {
  const schedule = { days: [1], start: '09:00', end: '17:00', timezone: 'UTC' };
  assert.equal(normalizeBusinessSchedule(null), null);
  assert.throws(() => normalizeBusinessSchedule({ ...schedule, days: [0] }), /working day/);
  assert.throws(() => normalizeBusinessSchedule({ ...schedule, end: '09:30' }), /one hour/);
  assert.throws(() => normalizeBusinessSchedule({ ...schedule, end: '08:59' }), /later end/);
  assert.throws(() => normalizeBusinessSchedule({ ...schedule, timezone: 'Bad\/Zone' }), /valid time zone/);
});

test('routing uses the same business-hours boundaries as deadlines', () => {
  const schedule = normalizeBusinessSchedule({ days: [7], start: '02:30', end: '05:00', timezone: 'America/New_York' });
  const time = value => Date.parse(value);
  assert.equal(duringBusinessHours(time('2026-03-08T07:29:59Z'), schedule), false);
  assert.equal(duringBusinessHours(time('2026-03-08T07:30:00Z'), schedule), true);
  assert.equal(duringBusinessHours(time('2026-03-08T09:00:00Z'), schedule), false);
  assert.equal(duringBusinessHours(time('2026-03-09T07:30:00Z'), schedule), false);
  assert.equal(deadlineInHours(time('2026-03-08T07:00:00Z'), 1, schedule), time('2026-03-08T08:30:00Z'));
});

test('daily quiet hours end at the next local boundary, including overnight shifts and daylight saving', () => {
  const timezone = 'America/New_York';
  const check = (start, end, time, result) => {
    assert.equal(afterQuietHours(Date.parse(time), { start, end, timezone }), Date.parse(result));
  };
  check('22:00', '08:00', '2026-03-08T02:59:59Z', '2026-03-08T02:59:59Z');
  check('22:00', '08:00', '2026-03-08T03:00:00Z', '2026-03-08T12:00:00Z');
  check('22:00', '08:00', '2026-03-08T11:59:59Z', '2026-03-08T12:00:00Z');
  check('22:00', '08:00', '2026-03-08T12:00:00Z', '2026-03-08T12:00:00Z');
  check('09:00', '11:00', '2026-03-08T13:01:00Z', '2026-03-08T15:00:00Z');
  check('09:00', '11:00', '2026-03-08T12:59:00Z', '2026-03-08T12:59:00Z');
});

test('daily digest delivery follows local clock time across daylight saving', () => {
  const digest = { at: '09:00', timezone: 'America/New_York' };
  assert.equal(nextDailyDelivery(Date.parse('2026-03-07T13:59:00Z'), digest), Date.parse('2026-03-07T14:00:00Z'));
  assert.equal(nextDailyDelivery(Date.parse('2026-03-07T14:00:00Z'), digest), Date.parse('2026-03-08T13:00:00Z'));
});
