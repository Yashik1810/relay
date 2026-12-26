import { assert } from './validation.mjs';

export function validateInitiativeHierarchy(edges) {
  const children = Map.groupBy(edges, edge => edge.parent_id);
  const incoming = new Map();
  for (const { parent_id, child_id } of edges) {
    if (!incoming.has(parent_id)) incoming.set(parent_id, 0);
    incoming.set(child_id, (incoming.get(child_id) || 0) + 1);
  }
  const ready = [...incoming].filter(([, count]) => count === 0).map(([id]) => id);
  const levels = new Map();
  for (const id of ready) {
    const level = levels.get(id) || 1;
    assert(level <= 5, 'Initiative hierarchies can have up to five levels.', 409);
    for (const { child_id: child } of children.get(id) || []) {
      levels.set(child, Math.max(levels.get(child) || 1, level + 1));
      incoming.set(child, incoming.get(child) - 1);
      if (!incoming.get(child)) ready.push(child);
    }
  }
  assert(ready.length === incoming.size, 'Initiative links cannot form a cycle.', 409);
}

export function initiativeProjectRollups(initiatives, hierarchy, links) {
  const children = Map.groupBy(hierarchy, edge => edge.parent_id);
  const direct = Map.groupBy(links, link => link.initiative_id);
  const active = new Set(initiatives.filter(initiative => !initiative.archived_at).map(initiative => initiative.id));
  const rollups = new Map();
  function projectIds(id) {
    if (rollups.has(id)) return rollups.get(id);
    const projects = new Set((direct.get(id) || []).map(link => link.project_id));
    rollups.set(id, projects);
    if (active.has(id)) {
      for (const { child_id: child } of children.get(id) || []) {
        if (!active.has(child)) continue;
        for (const project of projectIds(child)) projects.add(project);
      }
    }
    return projects;
  }
  return initiatives.flatMap(({ id }) => {
    const directIds = new Set((direct.get(id) || []).map(link => link.project_id));
    return [...projectIds(id)].map(project => ({ initiative_id: id, project_id: project, direct: directIds.has(project) }));
  });
}
