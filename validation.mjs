export function assert(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

export function string(value, limit, field, required = true) {
  assert(typeof value === 'string' && value.trim().length <= limit, `${field} must be at most ${limit} characters.`);
  assert(!required || value.trim(), `${field} is required.`);
  return value.trim();
}
