export function searchTerms(query) {
  return [...query.matchAll(/(-?)(?:"([^"]*)"|([^\s"]+))/gu)].flatMap(([, minus, phrase, word]) => {
    const value = (phrase ?? word).trim().toLowerCase();
    return value ? [{ value, exclude: minus === '-' }] : [];
  });
}

export function matchesTerms(text, terms) {
  const normalized = text.toLowerCase();
  return terms.every(({ value, exclude }) => normalized.includes(value) !== exclude);
}

const workspaceOperators = new Set(['type', 'team', 'is', 'status', 'assignee', 'label', 'project', 'priority', 'due', 'has']);

export function workspaceSearchQuery(query) {
  const terms = [];
  const operators = new Map();
  for (const [, minus, name, phrase, word] of query.matchAll(/(-?)(?:([a-z]+):(?="|[^\s"]+))?(?:"([^"]*)"|([^\s"]+))/giu)) {
    const field = name?.toLowerCase();
    const value = (phrase ?? word).trim().toLowerCase();
    if (!value) continue;
    if (!workspaceOperators.has(field)) {
      terms.push({ value: field ? `${field}:${value}` : value, exclude: minus === '-' });
      continue;
    }
    if (!operators.has(field)) operators.set(field, { include: [], exclude: [] });
    operators.get(field)[minus ? 'exclude' : 'include'].push(value);
  }
  return { terms, operators };
}

export function matchesSearchOperator(operators, field, candidates) {
  const filter = operators.get(field);
  if (!filter) return true;
  const values = candidates.filter(value => value !== undefined && value !== null).map(value => String(value).toLowerCase());
  return (!filter.include.length || filter.include.some(value => values.includes(value)))
    && !filter.exclude.some(value => values.includes(value));
}

export function matchesWorkspaceSearch(operators, properties) {
  return [...operators.keys()].every(field => matchesSearchOperator(operators, field, properties[field] || []));
}
