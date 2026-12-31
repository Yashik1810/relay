// Nested issue filters, shared by the browser and the server.
// A group is { match: 'all' | 'any', rules }. A condition is { field, op: 'is' | 'not', values }.
export const issueFilterFields = {
  status: 'Status', priority: 'Priority', assignee: 'Assignee', creator: 'Creator', label: 'Label', team: 'Team', project: 'Project',
  projectLabel: 'Project label', milestone: 'Milestone', cycle: 'Cycle', template: 'Template', estimate: 'Estimate', due: 'Due date', dependency: 'Dependency',
};
export const filterRuleLimits = { depth: 3, conditions: 50, values: 50 };

const fixedValues = {
  priority: /^(?:high|[0-4])$/, due: /^(?:overdue|week|none)$/, dependency: /^(?:blocked|blocking)$/,
  estimate: /^(?:none|[0-9]|[1-5][0-9]|6[0-4])$/,
};
const hasExactly = (value, keys) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

export function validFilterRules(input) {
  let conditions = 0;
  const valid = (node, depth) => {
    if (hasExactly(node, ['match', 'rules'])) {
      return depth <= filterRuleLimits.depth && ['all', 'any'].includes(node.match) && Array.isArray(node.rules)
        && node.rules.length > 0 && node.rules.every(rule => valid(rule, depth + 1));
    }
    return depth > 1 && hasExactly(node, ['field', 'op', 'values']) && ++conditions <= filterRuleLimits.conditions
      && Object.hasOwn(issueFilterFields, node.field) && ['is', 'not'].includes(node.op)
      && Array.isArray(node.values) && node.values.length > 0 && node.values.length <= filterRuleLimits.values
      && new Set(node.values).size === node.values.length
      && node.values.every(value => typeof value === 'string' && value.length > 0 && value.length <= 160
        && (!fixedValues[node.field] || fixedValues[node.field].test(value)));
  };
  return valid(input, 1);
}

// Drops unfinished conditions and the groups they leave empty.
export function compactFilterRules(node) {
  if (!node.rules) return node.values.length ? node : null;
  const rules = node.rules.map(compactFilterRules).filter(Boolean);
  return rules.length ? { match: node.match, rules } : null;
}

export function filterConditions(node) {
  if (!node) return [];
  return node.rules ? node.rules.flatMap(filterConditions) : [node];
}

// Every value a set of issue filters uses for one field, from quick filters and nested rules.
export function filterFieldValues(filters, field) {
  return [filters[field], ...filterConditions(filters.rules).filter(rule => rule.field === field).flatMap(rule => rule.values)].filter(Boolean);
}

export function replaceFilterValue(node, field, matches, replacement) {
  if (node.rules) return { ...node, rules: node.rules.map(rule => replaceFilterValue(rule, field, matches, replacement)) };
  if (node.field !== field || !node.values.some(matches)) return node;
  return { ...node, values: [...new Set(node.values.map(value => matches(value) ? replacement : value))] };
}

export function matchesFilterRules(node, test) {
  if (node.rules) return node.rules[node.match === 'any' ? 'some' : 'every'](rule => matchesFilterRules(rule, test));
  return node.values.some(value => test(node.field, value)) === (node.op === 'is');
}

export function describeFilterRules(node, valueName, nested = false) {
  if (!node.rules) return `${issueFilterFields[node.field]} is ${node.op === 'not' ? 'not ' : ''}${node.values.map(value => valueName(node.field, value)).join(' or ')}`;
  const text = node.rules.map(rule => describeFilterRules(rule, valueName, true)).join(node.match === 'any' ? ', or ' : ', and ');
  return nested && node.rules.length > 1 ? `(${text})` : text;
}
