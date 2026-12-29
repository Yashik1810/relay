import { randomUUID } from 'node:crypto';
import { all, one, run, transaction } from './db.mjs';
import { assert, string } from './validation.mjs';
import { canManageTeam, canSeeTeam, requireActiveTeam, teamAncestorIds, teamParentIds } from './workspace.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';

function teamDetails(input) {
  const name = string(input.name, 80, 'Team name');
  const description = string(input.description ?? '', 500, 'Description', false);
  const color = input.color ?? 'blue';
  assert(['blue', 'green', 'gold'].includes(color), 'Choose a team color.');
  return { name, description, color };
}

export function createWorkspaceTeam(actor, input) {
  assert(actor.role === 'owner', 'Only the workspace owner can create teams.', 403);
  const details = teamDetails(input);
  const code = string(input.code, 8, 'Team identifier').toUpperCase();
  assert(/^[A-Z][A-Z0-9]{1,7}$/.test(code), 'Use two to eight letters or digits, starting with a letter.');
  const visibility = input.visibility;
  const parentId = input.parent_id ?? null;
  const members = input.member_ids ?? [];
  assert(['workspace', 'private'].includes(visibility), 'Choose a team visibility.');
  assert(Array.isArray(members) && members.length <= 500 && members.every(id => typeof id === 'string'), 'Choose up to 500 active workspace members.');
  return transaction(() => {
    assert(!one('SELECT 1 FROM teams WHERE code = ? COLLATE NOCASE', code), 'This team identifier is already used.', 409);
    assert(!one('SELECT 1 FROM teams WHERE name = ? COLLATE NOCASE', details.name), 'This team name is already used.', 409);
    let parent = null;
    if (parentId !== null) {
      assert(typeof parentId === 'string' && canSeeTeam(actor, parentId), 'Parent team not found.', 404);
      requireActiveTeam(parentId);
      parent = one('SELECT name, visibility FROM teams WHERE id = ?', parentId);
      assert(parent.visibility !== 'private' || visibility === 'private', 'A child team under a private parent must be private.', 409);
      assert(teamAncestorIds(parentId, teamParentIds()).length < 5, 'Team hierarchy supports up to five levels of nesting.', 409);
    }
    const active = new Set(all('SELECT person_id FROM active_workspace_members').map(member => member.person_id));
    assert(members.every(id => active.has(id)), 'Choose active workspace members.');
    const selected = new Set(members);
    selected.add(actor.id);
    const id = randomUUID();
    run('INSERT INTO teams(id, name, code, color, description, visibility, parent_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, details.name, code, details.color, details.description, visibility, parentId);
    for (const personId of selected) run('INSERT INTO team_members(team_id, person_id) VALUES (?, ?)', id, personId);
    const statuses = [['backlog', 'Backlog', 'backlog'], ['todo', 'Todo', 'unstarted'], ['progress', 'In progress', 'started'],
      ['done', 'Done', 'completed'], ['canceled', 'Canceled', 'canceled']];
    for (const [position, [key, name, category]] of statuses.entries()) {
      run('INSERT INTO statuses(id, team_id, name, category, position) VALUES (?, ?, ?, ?, ?)', `${id}-${key}`, id, name, category, position);
    }
    run('INSERT INTO team_workflows(team_id, default_status_id) VALUES (?, ?)', id, `${id}-backlog`);
    recordWorkspaceAudit(actor, 'team_created', { id, name: details.name },
      `Identifier: ${code}. Visibility: ${visibility}. Parent: ${parent?.name || 'No parent'}. Initial members: ${selected.size}.`);
    return { id, ...details, code, visibility, parent_id: parentId, details_version: 0 };
  });
}

export function updateWorkspaceTeam(actor, id, input) {
  const details = teamDetails(input);
  return transaction(() => {
    assert(canManageTeam(actor, id), 'Team settings are available to its owners.', 403);
    const team = one('SELECT id, name, code, color, description, details_version FROM teams WHERE id = ?', id);
    assert(team && canSeeTeam(actor, id), 'Team not found.', 404);
    assert(team.details_version === input.version, 'Team details changed. Reopen the editor before saving.', 409);
    const changed = Object.keys(details).filter(key => team[key] !== details[key]);
    if (!changed.length) return { team, changed: false };
    assert(team.name === details.name || !one('SELECT 1 FROM teams WHERE id <> ? AND name = ? COLLATE NOCASE', id, details.name),
      'This team name is already used.', 409);
    run('UPDATE teams SET name = ?, color = ?, description = ?, details_version = details_version + 1 WHERE id = ?',
      details.name, details.color, details.description, id);
    const updated = { ...team, ...details, details_version: team.details_version + 1 };
    recordWorkspaceAudit(actor, 'team_details', updated,
      changed.map(key => key === 'name' ? `Name changed from “${team.name}” to “${details.name}”.`
        : key === 'description' ? 'Description updated.' : `Color changed from ${team.color} to ${details.color}.`).join(' '));
    return { team: updated, changed: true };
  });
}
