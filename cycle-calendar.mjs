import { Temporal } from '@js-temporal/polyfill';
import { one } from './db.mjs';
import { shiftTime } from './service-calendar.mjs';

export const teamCycleTimezone = teamId => one('SELECT cycle_timezone FROM teams WHERE id = ?', teamId)?.cycle_timezone || 'UTC';

export function cycleClosingTime(end, timezone = 'UTC') {
  return shiftTime(Temporal.PlainDate.from(end).add({ days: 1 }), '00:00', timezone);
}
