import { all, one, run, transaction } from './db.mjs';
import { assert } from './validation.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';
import { canManageTeam, canReadSavedView, isTeamDefaultView } from './workspace.mjs';

export function teamAdministration(actor, id) {
  assert(canManageTeam(actor, id), 'Team settings are available to its owners.', 403);
  const team = one('SELECT id, name, code, description, color, visibility, details_version FROM teams WHERE id = ?', id);
  const people = all(`SELECT person.id, person.name, person.initials, person.color, member.role,
    team_member.person_id IS NOT NULL AS is_member, ownership.person_id IS NOT NULL AS is_team_owner
    FROM active_workspace_members AS member JOIN people AS person ON person.id = member.person_id
    LEFT JOIN team_members AS team_member ON team_member.team_id = ? AND team_member.person_id = person.id
    LEFT JOIN team_owners AS ownership ON ownership.team_id = ? AND ownership.person_id = person.id
    ORDER BY person.name COLLATE NOCASE, person.id`, id, id);
  const defaultView = one('SELECT view_id, tab, layout, version FROM team_issue_defaults WHERE team_id = ?', id)
    ?? { view_id: null, tab: 'all', layout: 'list', version: 0 };
  const views = all(`SELECT * FROM views WHERE json_extract(config, '$.scope') = ? ORDER BY name COLLATE NOCASE, id`, `team/${id}`)
    .filter(view => isTeamDefaultView(view, id) && canReadSavedView(actor, view))
    .map(({ id, name }) => ({ id, name }));
  if (defaultView.view_id && !views.some(view => view.id === defaultView.view_id)) defaultView.view_id = null;
  return { team, people, defaultView, views };
}

export function saveTeamIssueDefault(actor, id, input) {
  assert(canManageTeam(actor, id), 'Team settings are available to its owners.', 403);
  const { tab, layout, version } = input;
  const viewId = input.view_id ?? null;
  assert(['all', 'active', 'backlog'].includes(tab) && ['list', 'board'].includes(layout), 'Choose a default issue tab and layout.');
  assert(viewId === null || typeof viewId === 'string', 'Choose a shared team issue view.');
  return transaction(() => {
    const existing = one('SELECT view_id, tab, layout, version FROM team_issue_defaults WHERE team_id = ?', id);
    assert((existing?.version ?? 0) === version, 'The default issue view changed. Reopen settings before saving.', 409);
    const view = viewId && one('SELECT * FROM views WHERE id = ?', viewId);
    assert(viewId === null || view && isTeamDefaultView(view, id) && canReadSavedView(actor, view),
      'Choose a shared issue view scoped to this team.', 409);
    if (existing && existing.view_id === viewId && existing.tab === tab && existing.layout === layout) return { ...existing, changed: false };
    run(`INSERT INTO team_issue_defaults(team_id, view_id, tab, layout, version) VALUES (?, ?, ?, ?, 1)
      ON CONFLICT(team_id) DO UPDATE SET view_id = excluded.view_id, tab = excluded.tab, layout = excluded.layout, version = team_issue_defaults.version + 1`,
    id, viewId, tab, layout);
    recordWorkspaceAudit(actor, 'team_default_view', one('SELECT id, name FROM teams WHERE id = ?', id), view
      ? `Default issue view set to “${view.name}”. Fallback: ${tab}, ${layout}.`
      : `Default issue view set to the standard ${tab} tab in ${layout} layout.`);
    return { view_id: viewId, tab, layout, version: version + 1, changed: true };
  });
}

export function changeTeamOwner(actor, teamId, personId, input) {
  assert(actor.role === 'owner' && canManageTeam(actor, teamId), 'Only the workspace owner can change team owner roles.', 403);
  assert(typeof input.owner === 'boolean' && typeof input.if_owner === 'boolean', 'Choose a team owner role and its current state.');
  return transaction(() => {
    const team = one('SELECT id, name FROM teams WHERE id = ?', teamId);
    const person = one(`SELECT person.id, person.name, ownership.person_id IS NOT NULL AS is_team_owner
      FROM team_members AS member JOIN active_workspace_members AS account ON account.person_id = member.person_id
      JOIN people AS person ON person.id = member.person_id
      LEFT JOIN team_owners AS ownership ON ownership.team_id = member.team_id AND ownership.person_id = member.person_id
      WHERE member.team_id = ? AND member.person_id = ? AND account.role = 'member'`, teamId, personId);
    assert(person, 'Choose an active workspace member who belongs to this team.', 409);
    assert(Boolean(person.is_team_owner) === input.if_owner, 'The team owner role changed. Refresh team settings before continuing.', 409);
    if (input.owner === input.if_owner) return { owner: input.owner, updated: false };
    if (input.owner) run('INSERT INTO team_owners(team_id, person_id) VALUES (?, ?)', teamId, personId);
    else run('DELETE FROM team_owners WHERE team_id = ? AND person_id = ?', teamId, personId);
    recordWorkspaceAudit(actor, 'team_owner', team, `${person.name} ${input.owner ? 'became a team owner.' : 'returned to team member.'}`);
    return { owner: input.owner, updated: true };
  });
}
