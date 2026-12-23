export function assert(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

export function string(value, limit, field, required = true) {
  assert(typeof value === 'string' && value.trim().length <= limit, `${field} must be at most ${limit} characters.`);
  assert(!required || value.trim(), `${field} is required.`);
  return value.trim();
}

export function snoozeUntil(hours) {
  assert(Number.isInteger(hours) && hours > 0 && hours <= 720, 'Choose a snooze duration from 1 hour to 30 days.');
  return Date.now() + hours * 3_600_000;
}
