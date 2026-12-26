export const intakeFieldTypes = [
  ['text', 'Short text'], ['long_text', 'Long text'], ['select', 'Dropdown'], ['multiple', 'Multiple choice'],
  ['checkbox', 'Checkbox'], ['number', 'Number'], ['date', 'Date'], ['url', 'URL'],
];

export function activeIntakeFields(fields, answers) {
  const active = new Set();
  for (const field of fields) {
    if (!field.condition) {
      active.add(field.id);
      continue;
    }
    const { field_id: source, equals } = field.condition;
    const answer = answers[source] ?? (typeof equals === 'boolean' ? false : undefined);
    if (active.has(source) && answer === equals) active.add(field.id);
  }
  return active;
}
