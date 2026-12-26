import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeProjectCadence, projectCadenceWindow } from '../project-cadence.mjs';

test('project reminders retain their local time across daylight saving', () => {
  const rule = normalizeProjectCadence({ starts_on: '2026-03-01', at: '09:00', interval_weeks: 1, timezone: 'America/New_York' });
  assert.deepEqual(projectCadenceWindow(rule, Date.parse('2026-03-01T13:59:59Z')), {
    previous: null, current: null, next: Date.parse('2026-03-01T14:00:00Z'),
  });
  assert.deepEqual(projectCadenceWindow(rule, Date.parse('2026-03-08T13:00:00Z')), {
    previous: Date.parse('2026-03-01T14:00:00Z'), current: Date.parse('2026-03-08T13:00:00Z'), next: Date.parse('2026-03-15T13:00:00Z'),
  });
});
