// Nested filters for issues, projects, and initiatives, shared by the browser and the server.
// A group is { match: 'all' | 'any', rules }. A condition is { field, op: 'is' | 'not', values }.
const customerFields = { customer: 'Customer', customerRequest: 'Customer requests', customerStatus: 'Customer status', customerTier: 'Customer tier' };
export const issueFilterFields = {
  status: 'Status', priority: 'Priority', assignee: 'Assignee', creator: 'Creator', label: 'Label', team: 'Team', project: 'Project',
  projectLabel: 'Project label', milestone: 'Milestone', cycle: 'Cycle', template: 'Template', estimate: 'Estimate', due: 'Due date', dependency: 'Dependency',
  ...customerFields,
};
export const projectFilterFields = {
  status: 'Status', health: 'Health', priority: 'Priority', lead: 'Lead', member: 'Member', team: 'Team', label: 'Project label',
  initiative: 'Initiative', dependency: 'Dependencies', target: 'Target date', ...customerFields,
};
export const initiativeFilterFields = {
  status: 'Status', health: 'Health', priority: 'Priority', owner: 'Owner', team: 'Lead team', label: 'Label', target: 'Target date', favorite: 'Favorites',
};
export const targetDateFilters = [{ id: 'overdue', name: 'Overdue' }, { id: 'month', name: 'Next 30 days' }, { id: 'none', name: 'No target date' }];
export const filterRuleLimits = { depth: 3, conditions: 50, values: 50 };

const planningValues = { health: /^(?:none|on_track|at_risk|off_track)$/, priority: /^[0-4]$/, target: /^(?:overdue|month|none)$/ };
const customerValues = { customerRequest: /^(?:any|important|none)$/, customerStatus: /^(?:prospect|active|churned|lost)$/ };
export const filterSchemas = {
  issue: { fields: issueFilterFields, values: {
    priority: /^(?:high|[0-4])$/, due: /^(?:overdue|week|none)$/, dependency: /^(?:blocked|blocking)$/, estimate: /^(?:none|[0-9]|[1-5][0-9]|6[0-4])$/,
    ...customerValues } },
  project: { fields: projectFilterFields, values: { ...planningValues, ...customerValues, dependency: /^(?:blocked|blocking|conflict|linked|none)$/ } },
  initiative: { fields: initiativeFilterFields, values: { ...planningValues, favorite: /^yes$/, status: /^(?:Proposed|Planned|Active|Completed|Canceled)$/ } },
};
const hasExactly = (value, keys) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

export function validFilterRules(input, { fields, values: fixedValues } = filterSchemas.issue) {
  let conditions = 0;
  const valid = (node, depth) => {
    if (hasExactly(node, ['match', 'rules'])) {
      return depth <= filterRuleLimits.depth && ['all', 'any'].includes(node.match) && Array.isArray(node.rules)
        && node.rules.length > 0 && node.rules.every(rule => valid(rule, depth + 1));
    }
    return depth > 1 && hasExactly(node, ['field', 'op', 'values']) && ++conditions <= filterRuleLimits.conditions
      && Object.hasOwn(fields, node.field) && ['is', 'not'].includes(node.op)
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

// Every value a set of filters uses for one field, from quick filters and nested rules.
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

export function matchesTargetDate(target, value, day, open) {
  if (value === 'none') return !target;
  if (!target || !open) return false;
  return value === 'overdue' ? target < day : target >= day && target <= new Date(Date.parse(day) + 30 * 86_400_000).toISOString().slice(0, 10);
}

export function describeFilterRules(node, valueName, fields = issueFilterFields, nested = false) {
  if (!node.rules) return `${fields[node.field]} is ${node.op === 'not' ? 'not ' : ''}${node.values.map(value => valueName(node.field, value)).join(' or ')}`;
  const text = node.rules.map(rule => describeFilterRules(rule, valueName, fields, true)).join(node.match === 'any' ? ', or ' : ', and ');
  return nested && node.rules.length > 1 ? `(${text})` : text;
}
