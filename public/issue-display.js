export const issueDisplayProperties = {
  labels: 'Labels',
  estimate: 'Estimate',
  customers: 'Customers',
  project: 'Project',
  assignee: 'Assignee',
  due: 'Due date',
  status: 'Status',
  priority: 'Priority',
  cycle: 'Cycle',
  milestone: 'Milestone',
};

export const boardOnlyProperties = ['status', 'priority', 'cycle', 'milestone'];
export const issueSortFields = [
  { id: 'manual', name: 'Manual' },
  { id: 'priority', name: 'Priority' },
  { id: 'status', name: 'Status' },
  { id: 'updated', name: 'Recently updated' },
  { id: 'newest', name: 'Newest' },
  { id: 'title', name: 'Title' },
  { id: 'due', name: 'Due date' },
  { id: 'links', name: 'Linked issues' },
  { id: 'customers', name: 'Customer count' },
  { id: 'revenue', name: 'Customer revenue' },
];
const laneGroups = ['status', 'assignee', 'priority', 'team', 'milestone', 'project', 'cycle'];

export function issueDisplaySettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const settings = {};
  for (const key of [...Object.keys(issueDisplayProperties), 'empty']) {
    if (typeof input[key] === 'boolean') settings[key] = input[key];
  }
  for (const axis of ['columnOrder', 'swimlaneOrder']) {
    const order = input[axis];
    if (!order || typeof order !== 'object' || Array.isArray(order)) continue;
    const groups = {};
    for (const group of laneGroups) {
      const keys = order[group];
      if (!Array.isArray(keys)) continue;
      groups[group] = [...new Set(keys.filter(key => typeof key === 'string' && /^[a-z0-9-]{1,128}$/i.test(key)))].slice(0, 500);
    }
    if (Object.keys(groups).length) settings[axis] = groups;
  }
  return settings;
}

export function orderIssueLanes(groups, order) {
  if (!order?.length) return groups;
  const ranks = new Map(order.map((key, index) => [key, index]));
  const rank = group => Math.min(...(group.orderKeys || [group.key]).map(key => ranks.get(key) ?? Infinity));
  return [...groups].sort((a, b) => {
    const first = rank(a);
    const second = rank(b);
    return first === second ? 0 : first - second;
  });
}
