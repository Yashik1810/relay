import { all, one, run, transaction } from './db.mjs';
import { assert } from './validation.mjs';
import { afterQuietHours, nextDailyDelivery, normalizeTimeZone } from './service-calendar.mjs';
import { notificationEvents } from './public/notification-events.js';

const categories = new Set(notificationEvents.map(event => event.id));
const categoryByKind = new Map(notificationEvents.flatMap(event => event.kinds.map(kind => [kind, event.id])));
const wallTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function notificationPreferences(personId) {
  const row = one('SELECT muted_json, pause_until, quiet_json, digest_json, version FROM notification_preferences WHERE person_id = ?', personId);
  return { muted: JSON.parse(row?.muted_json ?? '[]'), pause_until: row?.pause_until ?? null,
    quiet_hours: JSON.parse(row?.quiet_json ?? 'null'), digest: JSON.parse(row?.digest_json ?? 'null'), version: row?.version ?? 0 };
}

function normalizeQuietHours(value) {
  if (value === null) return null;
  assert(value && typeof value === 'object' && !Array.isArray(value), 'Choose a quiet-hours schedule.');
  const { start, end, timezone } = value;
  assert(typeof start === 'string' && typeof end === 'string' && wallTime.test(start) && wallTime.test(end) && start !== end,
    'Choose different start and end times for quiet hours.');
  return { start, end, timezone: normalizeTimeZone(timezone) };
}

function normalizeDigest(value) {
  if (value === null) return null;
  assert(value && typeof value === 'object' && typeof value.at === 'string' && wallTime.test(value.at), 'Choose a daily digest time.');
  return { at: value.at, timezone: normalizeTimeZone(value.timezone) };
}

export function deliverInboxAt(preferences, kind, time, queuedAt = null) {
  if (preferences.muted.includes(categoryByKind.get(kind))) return null;
  const batch = preferences.digest && queuedAt !== null ? nextDailyDelivery(queuedAt, preferences.digest) : time;
  const earliest = Math.max(preferences.pause_until ?? time, time, batch);
  return preferences.quiet_hours ? afterQuietHours(earliest, preferences.quiet_hours) : earliest;
}

export function saveNotificationPreferences(actor, input, time = Date.now()) {
  return transaction(() => {
    const current = notificationPreferences(actor.id);
    assert(current.version === input.version, 'Notification settings changed. Reopen them before saving.', 409);
    const { muted = current.muted, pause_until = current.pause_until, quiet_hours = current.quiet_hours, digest = current.digest } = input;
    assert(Array.isArray(muted) && muted.length <= categories.size && muted.every(key => categories.has(key)), 'Choose supported notification events.');
    assert(pause_until === null || pause_until === current.pause_until
      || Number.isSafeInteger(pause_until) && pause_until > time && pause_until <= time + 30 * 86_400_000, 'Pause notifications for up to 30 days.');
    const next = { muted: [...new Set(muted)], pause_until: pause_until > time ? pause_until : null,
      quiet_hours: normalizeQuietHours(quiet_hours), digest: normalizeDigest(digest), version: current.version + 1 };
    run(`INSERT INTO notification_preferences(person_id, muted_json, pause_until, quiet_json, digest_json) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(person_id) DO UPDATE SET muted_json = excluded.muted_json, pause_until = excluded.pause_until,
        quiet_json = excluded.quiet_json, digest_json = excluded.digest_json, version = version + 1`, actor.id, JSON.stringify(next.muted), next.pause_until,
    next.quiet_hours && JSON.stringify(next.quiet_hours), next.digest && JSON.stringify(next.digest));
    for (const notice of all('SELECT notice_key, kind, queued_at FROM pending_inbox_notices WHERE person_id = ?', actor.id)) {
      const available = deliverInboxAt(next, notice.kind, time, notice.queued_at ?? time);
      if (available === null) run('DELETE FROM pending_inbox_notices WHERE person_id = ? AND notice_key = ?', actor.id, notice.notice_key);
      else run('UPDATE pending_inbox_notices SET available_at = ? WHERE person_id = ? AND notice_key = ?', available, actor.id, notice.notice_key);
    }
    return next;
  });
}
