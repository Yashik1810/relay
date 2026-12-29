import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { issueRetention } from './issue-retention.mjs';
import { purgeDocumentsInScope } from './documents.mjs';
import { assert, date, string } from './validation.mjs';
import { canEditProject, canSeeProject, canSeeTeam, nextIssueTimestamp } from './workspace.mjs';
import { notifyInitiativeUpdate } from './initiative-notifications.mjs';
import { initiativeProjectRollups, validateInitiativeHierarchy } from './initiative-hierarchy.mjs';
import { writeResourceLink } from './resource-links.mjs';
import { validateLabels } from './labels.mjs';

const statuses = ['Proposed', 'Planned', 'Active', 'Completed', 'Canceled'];

function canSeeScope(actor, initiative) {
  return Boolean(initiative && actor.role !== 'guest' && (!initiative.team_id || canSeeTeam(actor, initiative.team_id)));
}

export function canSeeInitiative(actor, initiative) {
  return canSeeScope(actor, initiative) && initiative.deleted_at === null;
}

function canManage(actor, initiative) {
  return [initiative.creator_id, initiative.owner_id].includes(actor.id) || actor.role === 'owner';
}

function accessibleInitiative(actor, id) {
  const initiative = one('SELECT * FROM initiatives WHERE id = ?', id);
  assert(canSeeInitiative(actor, initiative), 'Initiative not found.', 404);
  return initiative;
}

function recordChange(id, actor, body, timestamp = now()) {
  run('INSERT INTO initiative_activity(initiative_id, author_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', id, actor.id, body, timestamp, timestamp);
}

export function initiativeSnapshot(actor, visibleTeams, projects) {
  if (actor.role === 'guest') return { initiatives: [], initiativeProjects: [], initiativeActivity: [], initiativeSubscriptions: [],
    initiativeHierarchy: [], initiativeProjectRollups: [], initiativeResources: [] };
  const teams = new Set(visibleTeams.map(team => team.id));
  const projectIds = new Set(projects.map(project => project.id));
  const labels = Map.groupBy(all(`SELECT link.* FROM initiative_labels AS link JOIN labels AS label ON label.id = link.label_id
    JOIN initiatives AS initiative ON initiative.id = link.initiative_id
    WHERE initiative.deleted_at IS NULL AND (label.team_id IS NULL OR label.team_id = initiative.team_id)`), link => link.initiative_id);
  const initiatives = all('SELECT * FROM initiatives WHERE deleted_at IS NULL ORDER BY updated_at DESC, number DESC')
    .filter(initiative => !initiative.team_id || teams.has(initiative.team_id))
    .map(initiative => ({ ...initiative, can_manage: canManage(actor, initiative),
      label_ids: (labels.get(initiative.id) || []).map(link => link.label_id) }));
  const ids = new Set(initiatives.map(initiative => initiative.id));
  const hierarchy = all('SELECT parent_id, child_id FROM initiative_hierarchy ORDER BY parent_id, child_id')
    .filter(edge => ids.has(edge.parent_id) && ids.has(edge.child_id));
  const directProjects = all('SELECT * FROM initiative_projects ORDER BY rowid')
    .filter(link => ids.has(link.initiative_id) && projectIds.has(link.project_id));
  return {
    initiatives,
    initiativeSubscriptions: all('SELECT initiative_id FROM initiative_subscriptions WHERE person_id = ?', actor.id)
      .map(link => link.initiative_id).filter(id => ids.has(id)),
    initiativeHierarchy: hierarchy,
    initiativeResources: all('SELECT * FROM initiative_resources ORDER BY updated_at DESC, id').filter(link => ids.has(link.initiative_id)),
    initiativeProjects: directProjects,
    initiativeProjectRollups: initiativeProjectRollups(initiatives, hierarchy, directProjects),
    initiativeActivity: all('SELECT * FROM initiative_activity ORDER BY id DESC')
      .filter(entry => ids.has(entry.initiative_id) && (!entry.project_id || projectIds.has(entry.project_id))
        && (!entry.related_initiative_id || ids.has(entry.related_initiative_id))),
  };
}

export function recentlyDeletedInitiatives(actor, time = Date.now()) {
  if (actor.role === 'guest') return [];
  return all(`SELECT id, name, team_id, creator_id, owner_id, version, deleted_at, deleted_at + ? AS recover_until
    FROM initiatives WHERE deleted_at > ? ORDER BY deleted_at DESC, name`, issueRetention, time - issueRetention)
    .filter(item => canSeeScope(actor, item) && canManage(actor, item))
    .map(({ creator_id, owner_id, ...item }) => item);
}

export function changeInitiativeLifecycle(actor, id, field, input, time = Date.now()) {
  const archive = field === 'archive';
  const enable = input[archive ? 'archived' : 'deleted'];
  assert(actor.role !== 'guest', 'Only workspace members can manage initiatives.', 403);
  assert(typeof enable === 'boolean' && Number.isInteger(input.version), 'Choose an initiative and its current version.');
  return transaction(() => {
    const item = one('SELECT * FROM initiatives WHERE id = ?', id);
    assert(canSeeScope(actor, item) && (item.deleted_at === null || !archive && !enable && item.deleted_at + issueRetention > time),
      'Initiative not found.', 404);
    assert(canManage(actor, item), 'Only an initiative owner or creator can manage its lifecycle.', 403);
    assert(item.version === input.version && (archive ? item.archived_at !== null : item.deleted_at !== null) !== enable,
      'This initiative changed. Refresh it before trying again.', 409);
    const column = archive ? 'archived_at' : 'deleted_at';
    const timestamp = new Date(time).toISOString();
    run(`UPDATE initiatives SET ${column} = ?, updated_at = ?, version = version + 1 WHERE id = ?`, enable ? archive ? timestamp : time : null, timestamp, id);
    recordChange(id, actor, archive ? enable ? 'Archived this initiative' : 'Restored this initiative'
      : enable ? 'Deleted this initiative' : 'Recovered this initiative', timestamp);
    return { id, name: item.name, team_id: item.team_id, version: item.version + 1 };
  });
}

export function purgeInitiative(id) {
  purgeDocumentsInScope('initiative', id);
  run("DELETE FROM favorites WHERE kind = 'initiative' AND resource_id = ?", id);
  run('DELETE FROM initiative_activity WHERE initiative_id = ?', id);
  run('DELETE FROM initiative_projects WHERE initiative_id = ?', id);
  run('DELETE FROM initiatives WHERE id = ?', id);
}

export function purgeDeletedInitiatives(time = Date.now()) {
  return transaction(() => {
    const expired = all('SELECT id, team_id FROM initiatives WHERE deleted_at <= ? ORDER BY deleted_at LIMIT 100', time - issueRetention);
    for (const { id } of expired) purgeInitiative(id);
    return [...new Set(expired.map(item => item.team_id))];
  });
}

function editableOverview(actor, id) {
  const item = accessibleInitiative(actor, id);
  assert(canManage(actor, item), 'Only an initiative owner or creator can edit its overview.', 403);
  assert(!item.archived_at, 'Restore this initiative before editing its overview.', 409);
  return item;
}

export function saveInitiativeSummary(actor, id, input) {
  return transaction(() => {
    const item = editableOverview(actor, id);
    assert(input.version === item.version, 'This initiative changed. Reopen its summary before saving.', 409);
    const summary = string(input.summary, 240, 'Summary', false);
    if (summary !== item.summary) {
      const timestamp = nextIssueTimestamp(item);
      run('UPDATE initiatives SET summary = ?, updated_at = ?, version = version + 1 WHERE id = ?', summary, timestamp, id);
      recordChange(id, actor, 'Updated initiative summary', timestamp);
    }
    return { teamId: item.team_id, summary };
  });
}

export function changeInitiativeResource(actor, initiativeId, input, id, remove = false) {
  return transaction(() => {
    const item = editableOverview(actor, initiativeId);
    const resourceId = writeResourceLink('initiative', initiativeId, input, id, remove);
    const timestamp = nextIssueTimestamp(item);
    run('UPDATE initiatives SET updated_at = ?, version = version + 1 WHERE id = ?', timestamp, initiativeId);
    recordChange(initiativeId, actor, remove ? 'Removed a resource link' : id ? 'Edited a resource link' : 'Added a resource link', timestamp);
    return { id: resourceId, teamId: item.team_id };
  });
}

export function saveInitiative(actor, input, id) {
  assert(actor.role !== 'guest', 'Initiatives are available to workspace members.', 403);
  return transaction(() => {
    const current = id ? accessibleInitiative(actor, id) : null;
    assert(!current || canManage(actor, current), 'Only an initiative owner or creator can edit it.', 403);
    assert(!current || !Object.hasOwn(input, 'version') || input.version === current.version,
      'This initiative changed. Reopen it before saving.', 409);
    assert(!current?.archived_at || input.archived === false && Object.keys(input).length === 1,
      'Restore this initiative before editing it.', 409);
    assert(!id || !Object.hasOwn(input, 'parent_ids'), 'Use the hierarchy settings to change parent initiatives.');
    const chosen = key => Object.hasOwn(input, key) ? input[key] : current?.[key];
    const teamId = chosen('team_id') || null;
    assert(!teamId || typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Choose an accessible lead team.');
    if (current) assert(teamId === current.team_id, 'Use an initiative with the intended team scope.');
    const name = string(chosen('name'), 100, 'Name');
    const summary = string(chosen('summary') ?? '', 240, 'Summary', false);
    const description = string(chosen('description') ?? '', 20_000, 'Description', false);
    const status = chosen('status') || 'Planned';
    const priority = chosen('priority') ?? 0;
    const owner = chosen('owner_id') || null;
    const target = date(chosen('target_date') ?? null, 'Target date');
    assert(statuses.includes(status), 'Choose a valid initiative status.');
    assert(Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid initiative priority.');
    if (owner) {
      const person = typeof owner === 'string' && one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', owner);
      assert(person && person.role !== 'guest' && (!teamId || canSeeTeam(person, teamId)), 'Choose a workspace member with access to the initiative.');
    }
    const archived = Object.hasOwn(input, 'archived') ? input.archived : Boolean(current?.archived_at);
    assert(typeof archived === 'boolean', 'Choose whether to archive the initiative.');
    const timestamp = now();
    const initiativeId = id || randomUUID();
    const labelIds = Object.hasOwn(input, 'label_ids') ? validateLabels(input.label_ids, teamId,
      id ? all('SELECT label_id FROM initiative_labels WHERE initiative_id = ?', id).map(link => link.label_id) : []) : null;
    if (current) {
      run('UPDATE initiatives SET name = ?, summary = ?, description = ?, status = ?, priority = ?, owner_id = ?, target_date = ?, updated_at = ?, archived_at = ?, version = version + 1 WHERE id = ?',
        name, summary, description, status, priority, owner, target, timestamp, archived ? current.archived_at || timestamp : null, id);
      const event = archived !== Boolean(current.archived_at) ? archived ? 'Archived this initiative' : 'Restored this initiative' : 'Updated initiative details';
      recordChange(id, actor, event, timestamp);
    } else {
      const { number } = one('UPDATE workspace SET last_initiative_number = last_initiative_number + 1 WHERE id = 1 RETURNING last_initiative_number AS number');
      run(`INSERT INTO initiatives (id, number, name, summary, description, status, priority, owner_id, team_id, target_date, creator_id, created_at, updated_at, archived_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        initiativeId, number, name, summary, description, status, priority, owner, teamId, target, actor.id, timestamp, timestamp, archived ? timestamp : null);
      recordChange(initiativeId, actor, 'Created this initiative', timestamp);
      if (Object.hasOwn(input, 'parent_ids')) {
        assert(!archived, 'Restore this initiative before setting its hierarchy.', 409);
        writeInitiativeHierarchy(actor, accessibleInitiative(actor, initiativeId), 'parents', input.parent_ids, [], timestamp);
      }
    }
    if (labelIds) {
      run('DELETE FROM initiative_labels WHERE initiative_id = ?', initiativeId);
      for (const labelId of labelIds) run('INSERT INTO initiative_labels VALUES (?, ?)', initiativeId, labelId);
    }
    return { id: initiativeId, teamId };
  });
}

function writeInitiativeHierarchy(actor, item, direction, additions, removals, timestamp = now()) {
  assert(['parents', 'children'].includes(direction), 'Choose parents or children.');
  assert([additions, removals].every(ids => Array.isArray(ids) && ids.length <= 500 && ids.every(id => typeof id === 'string')),
    'Choose initiative links to add or remove.');
  const updates = new Map(additions.map(id => [id, true]));
  for (const id of removals) {
    assert(updates.get(id) !== true, 'Choose one action per initiative.');
    updates.set(id, false);
  }
  const edges = new Map(all('SELECT * FROM initiative_hierarchy').map(edge => [`${edge.parent_id}/${edge.child_id}`, edge]));
  const changes = [];
  for (const [id, add] of updates) {
    assert(id !== item.id, 'An initiative cannot be its own parent or child.', 409);
    const other = accessibleInitiative(actor, id);
    assert(canManage(actor, other), 'Manage access is required for both initiatives.', 403);
    assert(!add || !other.archived_at, 'Restore the other initiative before linking it.', 409);
    const edge = direction === 'parents' ? { parent_id: id, child_id: item.id } : { parent_id: item.id, child_id: id };
    const key = `${edge.parent_id}/${edge.child_id}`;
    if (add === edges.has(key)) continue;
    if (add) edges.set(key, edge);
    else edges.delete(key);
    changes.push({ ...edge, add, other });
  }
  if (!changes.length) return [];
  validateInitiativeHierarchy([...edges.values()]);
  const teams = new Set([item.team_id]);
  const touched = new Set([item.id]);
  const activity = (id, other, label) => run(`INSERT INTO initiative_activity
    (initiative_id, author_id, body, created_at, updated_at, related_initiative_id) VALUES (?, ?, ?, ?, ?, ?)`,
  id, actor.id, label, timestamp, timestamp, other);
  for (const { parent_id, child_id, add, other } of changes) {
    if (add) run('INSERT INTO initiative_hierarchy VALUES (?, ?)', parent_id, child_id);
    else run('DELETE FROM initiative_hierarchy WHERE parent_id = ? AND child_id = ?', parent_id, child_id);
    activity(parent_id, child_id, add ? 'Linked child initiative' : 'Unlinked child initiative');
    activity(child_id, parent_id, add ? 'Linked parent initiative' : 'Unlinked parent initiative');
    teams.add(other.team_id);
    touched.add(other.id);
  }
  for (const id of touched) run('UPDATE initiatives SET version = version + 1 WHERE id = ?', id);
  return [...teams];
}

export function changeInitiativeHierarchy(actor, id, input) {
  return transaction(() => {
    const item = accessibleInitiative(actor, id);
    assert(canManage(actor, item), 'Only an initiative owner or creator can manage its hierarchy.', 403);
    assert(!item.archived_at, 'Restore this initiative before changing its hierarchy.', 409);
    assert(item.version === input.version, 'This initiative changed. Reopen its hierarchy before saving.', 409);
    return writeInitiativeHierarchy(actor, item, input.direction, input.link_ids, input.unlink_ids);
  });
}

// The caller owns the transaction so a newly created project can be linked atomically.
export function writeInitiativeProjectLinks(actor, id, { link_ids: linkIds, unlink_ids: unlinkIds, version }) {
  assert([linkIds, unlinkIds].every(ids => Array.isArray(ids) && ids.length <= 500 && ids.every(value => typeof value === 'string')), 'Choose up to 500 projects for each action.');
  const initiative = accessibleInitiative(actor, id);
  assert(canManage(actor, initiative), 'Only an initiative owner or creator can manage its projects.', 403);
  assert(!initiative.archived_at, 'Restore this initiative before changing its projects.', 409);
  assert(version === undefined || version === initiative.version, 'This initiative changed. Reopen it before changing its projects.', 409);
  const requested = new Map(linkIds.map(projectId => [projectId, true]));
  for (const projectId of unlinkIds) {
    assert(requested.get(projectId) !== true, 'Choose one action per project.');
    requested.set(projectId, false);
  }
  assert([...requested.keys()].every(projectId => canSeeProject(actor, projectId)), 'Project not found.', 404);
  const changed = [];
  const timestamp = now();
  for (const [projectId, linked] of requested) {
    const result = linked ? run('INSERT OR IGNORE INTO initiative_projects VALUES (?, ?)', id, projectId)
      : run('DELETE FROM initiative_projects WHERE initiative_id = ? AND project_id = ?', id, projectId);
    if (!result.changes) continue;
    run('INSERT INTO initiative_activity(initiative_id, author_id, body, created_at, updated_at, project_id) VALUES (?, ?, ?, ?, ?, ?)',
      id, actor.id, linked ? 'Linked project' : 'Unlinked project', timestamp, timestamp, projectId);
    changed.push(projectId);
  }
  if (changed.length) run('UPDATE initiatives SET updated_at = ?, version = version + 1 WHERE id = ?', timestamp, id);
  return { changed, teamId: initiative.team_id, version: initiative.version + Number(changed.length > 0) };
}

export function changeProjectInitiatives(actor, projectId, changes) {
  assert(Array.isArray(changes) && changes.length <= 500 && changes.every(change =>
    change && typeof change.id === 'string' && Number.isInteger(change.version) && typeof change.linked === 'boolean'),
  'Choose up to 500 initiatives with their current versions.');
  assert(new Set(changes.map(change => change.id)).size === changes.length, 'Choose one action per initiative.');
  return transaction(() => {
    assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
    return changes.flatMap(({ id, version, linked }) => {
      const result = writeInitiativeProjectLinks(actor, id, {
        link_ids: linked ? [projectId] : [], unlink_ids: linked ? [] : [projectId], version,
      });
      return result.changed.length ? [{ id, version: result.version, linked, teamId: result.teamId }] : [];
    });
  });
}

export function postInitiativeUpdate(actor, id, input) {
  const body = string(input.body, 20_000, 'Update');
  assert(['on_track', 'at_risk', 'off_track'].includes(input.health), 'Choose a health status.');
  return transaction(() => {
    const initiative = accessibleInitiative(actor, id);
    assert(!initiative.archived_at, 'Restore this initiative before posting an update.', 409);
    const first = !one('SELECT id FROM initiative_activity WHERE initiative_id = ? AND health IS NOT NULL', id);
    assert(!first || canManage(actor, initiative), 'The initiative owner or creator posts the first update.', 403);
    const timestamp = now();
    const key = randomUUID();
    run('INSERT INTO initiative_activity(initiative_id, author_id, health, body, created_at, updated_at, update_key) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, actor.id, input.health, body, timestamp, timestamp, key);
    notifyInitiativeUpdate(actor, initiative, key);
    run('UPDATE initiatives SET updated_at = ?, version = version + 1 WHERE id = ?', timestamp, id);
    return { teamId: initiative.team_id, key };
  });
}

export function changeInitiativeUpdate(actor, id, key, input, remove) {
  return transaction(() => {
    const initiative = accessibleInitiative(actor, id);
    assert(!initiative.archived_at, 'Restore this initiative before changing an update.', 409);
    const entry = one('SELECT * FROM initiative_activity WHERE initiative_id = ? AND update_key = ? AND health IS NOT NULL', id, key);
    assert(entry && (canManage(actor, initiative) || entry.author_id === actor.id), 'Update not found or access is limited.', 404);
    assert(entry.updated_at === input.if_updated_at, 'This update changed. Reopen it before saving.', 409);
    const timestamp = nextIssueTimestamp(entry);
    if (remove) run('DELETE FROM initiative_activity WHERE id = ?', entry.id);
    else {
      const body = string(input.body, 20_000, 'Update');
      assert(['on_track', 'at_risk', 'off_track'].includes(input.health), 'Choose a health status.');
      run('UPDATE initiative_activity SET body = ?, health = ?, updated_at = ? WHERE id = ?', body, input.health, timestamp, entry.id);
    }
    run('UPDATE initiatives SET updated_at = ?, version = version + 1 WHERE id = ?', timestamp, id);
    return { teamId: initiative.team_id };
  });
}
