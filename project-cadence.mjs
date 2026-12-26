import { Temporal } from '@js-temporal/polyfill';
import { assert, date } from './validation.mjs';
import { normalizeTimeZone, shiftTime } from './service-calendar.mjs';

export function normalizeProjectCadence(value) {
  if (value === null) return null;
  assert(value && typeof value === 'object' && !Array.isArray(value), 'Choose an update schedule.');
  const { starts_on, at, interval_weeks, timezone, recipient_id = null } = value;
  assert(date(starts_on, 'First reminder date'), 'Choose the first reminder date.');
  assert(typeof at === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(at), 'Choose a reminder time.');
  assert([1, 2, 4].includes(interval_weeks), 'Choose a weekly, biweekly, or four-week schedule.');
  assert(recipient_id === null || typeof recipient_id === 'string' && recipient_id.length > 0, 'Choose a project update recipient.');
  return { starts_on, at, interval_weeks, timezone: normalizeTimeZone(timezone), recipient_id };
}

export function projectCadenceWindow(schedule, time) {
  const { starts_on, at, timezone, interval_weeks } = schedule;
  const anchor = Temporal.PlainDate.from(starts_on);
  const today = Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(timezone).toPlainDate();
  const interval = interval_weeks * 7;
  const due = index => shiftTime(anchor.add({ days: interval * index }), at, timezone);
  let index = Math.floor(anchor.until(today).days / interval);
  if (index >= 0 && due(index) > time) index--;
  if (index < 0) return { previous: null, current: null, next: due(0) };
  return { previous: index === 0 ? null : due(index - 1), current: due(index), next: due(index + 1) };
}
