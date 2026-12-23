import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { assert, date, string } from './validation.mjs';
import { canSeeProject, canSeeTeam } from './workspace.mjs';

const statuses = ['Proposed', 'Planned', 'Active', 'Completed', 'Canceled'];

export function canSeeInitiative(actor, initiative) {
  return Boolean(initiative && actor.role !== 'guest' && (!initiative.team_id || canSeeTeam(actor, initiative.team_id)));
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
  if (actor.role === 'guest') return { initiatives: [], initiativeProjects: [], initiativeActivity: [] };
  const teams = new Set(visibleTeams.map(team => team.id));
  const projectIds = new Set(projects.map(project => project.id));
  const initiatives = all('SELECT * FROM initiatives ORDER BY updated_at DESC, number DESC')
    .filter(initiative => !initiative.team_id || teams.has(initiative.team_id))
    .map(initiative => ({ ...initiative, can_manage: canManage(actor, initiative) }));
  const ids = new Set(initiatives.map(initiative => initiative.id));
  return {
    initiatives,
    initiativeProjects: all('SELECT * FROM initiative_projects ORDER BY rowid').filter(link => ids.has(link.initiative_id) && projectIds.has(link.project_id)),
    initiativeActivity: all('SELECT * FROM initiative_activity ORDER BY id DESC')
      .filter(entry => ids.has(entry.initiative_id) && (!entry.project_id || projectIds.has(entry.project_id))),
  };
}

export function saveInitiative(actor, input, id) {
  assert(actor.role !== 'guest', 'Initiatives are available to workspace members.', 403);
  return transaction(() => {
    const current = id ? accessibleInitiative(actor, id) : null;
    assert(!current || canManage(actor, current), 'Only an initiative owner or creator can edit it.', 403);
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
      const person = typeof owner === 'string' && one('SELECT person_id AS id, role FROM workspace_members WHERE person_id = ?', owner);
      assert(person && person.role !== 'guest' && (!teamId || canSeeTeam(person, teamId)), 'Choose a workspace member with access to the initiative.');
    }
    const archived = Object.hasOwn(input, 'archived') ? input.archived : Boolean(current?.archived_at);
    assert(typeof archived === 'boolean', 'Choose whether to archive the initiative.');
    const timestamp = now();
    const initiativeId = id || randomUUID();
    if (current) {
      run('UPDATE initiatives SET name = ?, summary = ?, description = ?, status = ?, priority = ?, owner_id = ?, target_date = ?, updated_at = ?, archived_at = ? WHERE id = ?',
        name, summary, description, status, priority, owner, target, timestamp, archived ? current.archived_at || timestamp : null, id);
      const event = archived !== Boolean(current.archived_at) ? archived ? 'Archived this initiative' : 'Restored this initiative' : 'Updated initiative details';
      recordChange(id, actor, event, timestamp);
    } else {
      const { number } = one('SELECT COALESCE(MAX(number), 0) + 1 AS number FROM initiatives');
      run('INSERT INTO initiatives VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        initiativeId, number, name, summary, description, status, priority, owner, teamId, target, actor.id, timestamp, timestamp, archived ? timestamp : null);
      recordChange(initiativeId, actor, 'Created this initiative', timestamp);
    }
    return { id: initiativeId, teamId };
  });
}

export function setInitiativeProjects(actor, id, { link_ids: linkIds, unlink_ids: unlinkIds }) {
  assert([linkIds, unlinkIds].every(ids => Array.isArray(ids) && ids.length <= 500 && ids.every(value => typeof value === 'string')), 'Choose up to 500 projects for each action.');
  return transaction(() => {
    const initiative = accessibleInitiative(actor, id);
    assert(canManage(actor, initiative), 'Only an initiative owner or creator can manage its projects.', 403);
    assert(!initiative.archived_at, 'Restore this initiative before changing its projects.', 409);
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
    return { changed, teamId: initiative.team_id };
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
    run('INSERT INTO initiative_activity(initiative_id, author_id, health, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', id, actor.id, input.health, body, timestamp, timestamp);
    run('UPDATE initiatives SET updated_at = ? WHERE id = ?', timestamp, id);
    return { teamId: initiative.team_id };
  });
}
