import { Temporal } from '@js-temporal/polyfill';
import { assert, date } from './validation.mjs';
import { normalizeTimeZone, shiftTime } from './service-calendar.mjs';

export function normalizeCoverage(schedule, reviewers) {
  if (schedule == null) return null;
  assert(typeof schedule === 'object' && !Array.isArray(schedule), 'Choose a reviewer coverage schedule.');
  const { starts_on, handoff_time, timezone, interval_days, handoff_pending = false, absences = [] } = schedule;
  assert(date(starts_on, 'Rotation start date'), 'Choose a rotation start date.');
  assert(typeof handoff_time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(handoff_time), 'Choose a handoff time.');
  assert(Number.isInteger(interval_days) && interval_days >= 1 && interval_days <= 28, 'Set the rotation length from 1 to 28 days.');
  assert(typeof handoff_pending === 'boolean' && reviewers.length > 0, 'Select at least one reviewer for scheduled coverage.');
  assert(Array.isArray(absences) && absences.length <= 50, 'Use at most 50 coverage exceptions per rule.');
  const unavailable = absences.map(exception => {
    assert(exception && typeof exception === 'object' && reviewers.includes(exception.reviewer_id), 'Choose a reviewer in this rotation for each exception.');
    const from = date(exception.from, 'First day away');
    const through = date(exception.through, 'Last day away');
    assert(from && through && from <= through, 'Choose an absence end date on or after its start date.');
    return { reviewer_id: exception.reviewer_id, from, through };
  });
  return { starts_on, handoff_time, timezone: normalizeTimeZone(timezone), interval_days, handoff_pending, absences: unavailable };
}

export function scheduledReviewer(schedule, reviewers, available, time) {
  const { starts_on, handoff_time, timezone, interval_days, absences } = schedule;
  const anchor = Temporal.PlainDate.from(starts_on);
  const today = Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(timezone).toPlainDate();
  const elapsed = anchor.until(today).days;
  let shift = Math.floor(elapsed / interval_days);
  if (shift >= 0 && time < shiftTime(anchor.add({ days: shift * interval_days }), handoff_time, timezone)) shift -= 1;
  if (shift < 0) return { assignee: null, next_handoff_at: shiftTime(anchor, handoff_time, timezone) };
  const todayKey = today.toString();
  const unavailable = new Set(absences.filter(absence => absence.from <= todayKey && todayKey <= absence.through).map(absence => absence.reviewer_id));
  const start = shift % reviewers.length;
  const assignee = [...reviewers.slice(start), ...reviewers.slice(0, start)].find(id => available.has(id) && !unavailable.has(id)) ?? null;
  return { assignee, next_handoff_at: shiftTime(anchor.add({ days: (shift + 1) * interval_days }), handoff_time, timezone) };
}
