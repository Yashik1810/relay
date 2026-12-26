import { Temporal } from '@js-temporal/polyfill';
import { assert } from './validation.mjs';

const hour = 3_600_000;
const wallTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export const shiftTime = (day, wall, zone) => day.toPlainDateTime(wall).toZonedDateTime(zone).epochMilliseconds;

export function normalizeTimeZone(timezone) {
  assert(typeof timezone === 'string' && timezone.length <= 100 && /^[A-Za-z][A-Za-z0-9_+/-]*$/.test(timezone), 'Choose a valid time zone.');
  try { return new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone; }
  catch { assert(false, 'Choose a valid time zone.'); }
}

export function normalizeBusinessSchedule(value) {
  if (value === null || value === undefined) return null;
  assert(typeof value === 'object' && !Array.isArray(value), 'Choose a business-hours schedule.');
  const { days, start, end, timezone } = value;
  assert(Array.isArray(days) && days.length > 0 && days.length <= 7
    && days.every(day => Number.isInteger(day) && day >= 1 && day <= 7), 'Select at least one working day.');
  assert(typeof start === 'string' && typeof end === 'string' && wallTime.test(start) && wallTime.test(end) && start < end,
    'Choose a working day start and a later end time.');
  const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  assert(minutes(end) - minutes(start) >= 60, 'Allow at least one hour per working day.');
  return { days: [...new Set(days)].sort(), start, end, timezone: normalizeTimeZone(timezone) };
}

export function deadlineInHours(start, hours, schedule) {
  if (!schedule) return start + hours * hour;
  const { days, timezone } = schedule;
  let day = Temporal.Instant.fromEpochMilliseconds(start).toZonedDateTimeISO(timezone).toPlainDate();
  let remaining = hours * hour;
  while (true) {
    if (days.includes(day.dayOfWeek)) {
      const open = shiftTime(day, schedule.start, timezone);
      const close = shiftTime(day, schedule.end, timezone);
      const first = Math.max(start, open);
      if (first < close) {
        const available = close - first;
        if (remaining <= available) return first + remaining;
        remaining -= available;
      }
    }
    day = day.add({ days: 1 });
  }
}

export function duringBusinessHours(time, schedule) {
  const { timezone } = schedule;
  const day = Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(timezone).toPlainDate();
  return schedule.days.includes(day.dayOfWeek) && time >= shiftTime(day, schedule.start, timezone)
    && time < shiftTime(day, schedule.end, timezone);
}

export function afterQuietHours(time, schedule) {
  const { start, end, timezone } = schedule;
  const today = Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(timezone).toPlainDate();
  const day = time < shiftTime(today, start, timezone) ? today.subtract({ days: 1 }) : today;
  const through = start < end ? day : day.add({ days: 1 });
  return Math.max(time, shiftTime(through, end, timezone));
}

export function nextDailyDelivery(time, schedule) {
  const { at, timezone } = schedule;
  const day = Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(timezone).toPlainDate();
  const today = shiftTime(day, at, timezone);
  return today > time ? today : shiftTime(day.add({ days: 1 }), at, timezone);
}
