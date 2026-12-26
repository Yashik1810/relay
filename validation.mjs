export function assert(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

export function string(value, limit, field, required = true) {
  assert(typeof value === 'string' && value.trim().length <= limit, `${field} must be at most ${limit} characters.`);
  assert(!required || value.trim(), `${field} is required.`);
  return value.trim();
}

export function externalUrl(value) {
  const url = URL.parse(string(value, 2048, 'URL'));
  assert(url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.href.length <= 2048,
    'Enter an HTTP or HTTPS link without embedded credentials.');
  return url.href;
}

export function snoozeUntil(hours) {
  assert(Number.isInteger(hours) && hours > 0 && hours <= 720, 'Choose a snooze duration from 1 hour to 30 days.');
  return Date.now() + hours * 3_600_000;
}

export function snoozeDeadline(value) {
  const now = Date.now();
  assert(Number.isSafeInteger(value) && value > now && value <= now + 30 * 86_400_000, 'Choose a future date and time within 30 days.');
  return value;
}

export function reactionEmoji(input) {
  const emoji = typeof input.emoji === 'string' && input.emoji.trim();
  assert(emoji && /^\p{RGI_Emoji}$/v.test(emoji), 'Enter one emoji.');
  assert(typeof input.active === 'boolean', 'Choose whether to react.');
  return emoji;
}

export function date(value, field) {
  if (value === null || value === '') return null;
  assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), `${field} must be a valid date.`);
  const parsed = new Date(`${value}T00:00:00Z`);
  assert(Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value, `${field} must be a valid date.`);
  return value;
}
