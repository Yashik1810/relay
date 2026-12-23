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

export function date(value, field) {
  if (value === null || value === '') return null;
  assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), `${field} must be a valid date.`);
  const parsed = new Date(`${value}T00:00:00Z`);
  assert(Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value, `${field} must be a valid date.`);
  return value;
}
