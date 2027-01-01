import { all, now, one, run, transaction } from './db.mjs';
import { updateProjectLabels } from './labels.mjs';
import { assert } from './validation.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';
import { canSeeTeam, requireActiveTeam, projectTeamIds, teamAncestorIds, teamParentIds } from './workspace.mjs';

export function changeTeamParent(actor, id, { parent_id: parentId, if_parent_id: expected }) {
  assert(parentId === null || typeof parentId === 'string' && parentId.length > 0, 'Choose a parent team.');
  return transaction(() => {
    const team = one('SELECT id, name, visibility, parent_id FROM teams WHERE id = ?', id);
    assert(team && canSeeTeam(actor, id), 'Team not found.', 404);
    requireActiveTeam(id);
    assert(team.parent_id === expected, 'The team hierarchy changed. Reopen the editor before saving.', 409);
    if (parentId === team.parent_id) return { updated: false, teams: [] };
    if (parentId) {
      const parent = one('SELECT visibility FROM teams WHERE id = ?', parentId);
      assert(parent && canSeeTeam(actor, parentId), 'Parent team not found.', 404);
      requireActiveTeam(parentId);
      assert(parent.visibility !== 'private' || team.visibility === 'private', 'A child team under a private parent must be private.', 409);
    }
    const parents = teamParentIds();
    const branch = new Set([...parents.keys()].filter(teamId => teamId === id || teamAncestorIds(teamId, parents).includes(id)));
    assert(!branch.has(parentId), 'A team cannot be its own ancestor.', 409);
    parents.set(id, parentId);
    assert([...branch].every(teamId => teamAncestorIds(teamId, parents).length <= 5), 'Team hierarchy supports up to five levels of nesting.', 409);
    run('UPDATE teams SET parent_id = ? WHERE id = ?', parentId, id);
    const projects = new Set(all('SELECT project_id, team_id FROM project_teams')
      .filter(link => branch.has(link.team_id)).map(link => link.project_id));
    for (const projectId of projects) {
      const teams = projectTeamIds(projectId);
      const changed = updateProjectLabels(actor, projectId, teams);
      if (changed) run('UPDATE projects SET version = version + 1, updated_at = ? WHERE id = ?', now(), projectId);
      else run('UPDATE projects SET version = version + 1 WHERE id = ?', projectId);
      for (const teamId of teams) branch.add(teamId);
    }
    const parentName = id => id ? one('SELECT name FROM teams WHERE id = ?', id)?.name || 'Unknown team' : 'No parent';
    recordWorkspaceAudit(actor, 'team_hierarchy', team,
      `Parent changed from “${parentName(team.parent_id)}” to “${parentName(parentId)}”.`);
    return { updated: true, teams: [...branch] };
  });
}
