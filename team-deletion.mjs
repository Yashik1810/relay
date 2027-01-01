import { isDeepStrictEqual } from 'node:util';
import { all, one, run, transaction } from './db.mjs';
import { purgeDocumentsInScope } from './documents.mjs';
import { purgeInitiative } from './initiatives.mjs';
import { issueRetention, purgeIssue } from './issue-retention.mjs';
import { purgeProject } from './project-lifecycle.mjs';
import { assert } from './validation.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';
import { canSeeTeam } from './workspace.mjs';

function teamProjects(id) {
  return all(`SELECT link.project_id AS id, EXISTS(SELECT 1 FROM project_teams AS other
    WHERE other.project_id = link.project_id AND other.team_id <> link.team_id) AS shared
    FROM project_teams AS link WHERE link.team_id = ? ORDER BY link.project_id`, id);
}

export function deletedTeams(actor, time = Date.now()) {
  assert(actor.role === 'owner', 'Only the workspace owner can recover teams.', 403);
  return all(`SELECT id, name, code, deleted_at, deleted_at + ? AS recover_until
    FROM teams WHERE deleted_at > ? ORDER BY deleted_at DESC, name, id`, issueRetention, time - issueRetention);
}

export function changeTeamDeletion(actor, id, input, apply, time = Date.now()) {
  assert(actor.role === 'owner', 'Only the workspace owner can delete or recover teams.', 403);
  assert(typeof input.deleted === 'boolean', 'Choose whether to delete or recover the team.');
  return transaction(() => {
    const team = one('SELECT id, name, code, parent_id, retired_at, deleted_at, retirement_version FROM teams WHERE id = ?', id);
    assert(team && (team.deleted_at === null ? canSeeTeam(actor, id) : team.deleted_at + issueRetention > time), 'Team not found.', 404);
    assert((team.deleted_at !== null) !== input.deleted, 'The team’s deletion status changed. Refresh settings.', 409);
    const children = all('SELECT id, name FROM teams WHERE parent_id = ? AND deleted_at IS NULL ORDER BY name, id', id);
    const parent = team.parent_id ? one('SELECT name, deleted_at FROM teams WHERE id = ?', team.parent_id) : null;
    const projects = teamProjects(id);
    const stats = one(`SELECT
      (SELECT count(*) FROM issues WHERE team_id = ?) AS issues,
      (SELECT count(*) FROM cycles WHERE team_id = ?) AS cycles,
      (SELECT count(*) FROM documents WHERE scope_kind = 'team' AND scope_id = ?) AS documents,
      (SELECT count(*) FROM initiatives WHERE team_id = ?) AS initiatives`, id, id, id, id);
    const impact = { code: team.code, children, parent: parent?.deleted_at != null ? parent.name : null,
      ...stats, projects: projects.filter(project => !project.shared).length,
      sharedProjects: projects.filter(project => project.shared).length, version: team.retirement_version };
    if (!apply) return impact;
    assert(isDeepStrictEqual(input.reviewed, impact), 'The deletion impact changed. Review it again before confirming.', 409);
    if (input.deleted) {
      assert(!children.length, 'Move or delete this team’s sub-teams first.', 409);
      assert(input.confirmation === team.code, 'Enter the team identifier to confirm deletion.');
    } else assert(!impact.parent, 'Recover the parent team first.', 409);
    const removedAt = input.deleted ? time : null;
    run('UPDATE teams SET deleted_at = ?, retirement_version = retirement_version + 1 WHERE id = ?', removedAt, id);
    for (const project of projects) run('UPDATE projects SET version = version + 1 WHERE id = ?', project.id);
    recordWorkspaceAudit(actor, input.deleted ? 'team_deleted' : 'team_recovered', team, input.deleted
      ? `Team moved to Recently deleted teams. Issues in recovery: ${stats.issues}.` : 'Team recovered with its previous retirement status.');
    return { id, deleted_at: removedAt, recover_until: removedAt === null ? null : removedAt + issueRetention };
  });
}

export function purgeDeletedTeams(time = Date.now()) {
  return transaction(() => {
    const expired = all('SELECT id FROM teams WHERE deleted_at <= ? ORDER BY deleted_at, id LIMIT 10', time - issueRetention);
    const affected = new Set();
    for (const { id } of expired) {
      for (const issue of all('SELECT id, team_id FROM issues WHERE team_id = ? ORDER BY id', id)) purgeIssue(issue, affected);
      for (const project of teamProjects(id)) {
        if (project.shared) run('UPDATE projects SET version = version + 1 WHERE id = ?', project.id);
        else purgeProject(project.id, affected, time);
      }
      for (const initiative of all('SELECT id FROM initiatives WHERE team_id = ?', id)) purgeInitiative(initiative.id);
      purgeDocumentsInScope('team', id);
      run('DELETE FROM intake_submissions WHERE form_id IN (SELECT id FROM intake_forms WHERE team_id = ?)', id);
      run('DELETE FROM cycle_rollovers WHERE cycle_id IN (SELECT id FROM cycles WHERE team_id = ?)', id);
      run("DELETE FROM favorites WHERE (kind = 'team' AND resource_id = ?) OR (kind = 'cycle' AND resource_id IN (SELECT id FROM cycles WHERE team_id = ?))", id, id);
      const viewScope = "share_team_id = ? OR json_extract(config, '$.scope') GLOB ? OR json_extract(config, '$.scope') = ? OR json_extract(config, '$.scope') IN (SELECT 'cycles/' || id FROM cycles WHERE team_id = ?)";
      const viewArgs = [id, `team/${id}/*`, `team/${id}`, id];
      run(`DELETE FROM favorites WHERE kind = 'view' AND resource_id IN (SELECT id FROM views WHERE ${viewScope})`, ...viewArgs);
      run(`DELETE FROM views WHERE ${viewScope}`, ...viewArgs);
      run('DELETE FROM issue_labels WHERE label_id IN (SELECT id FROM labels WHERE team_id = ?)', id);
      run('UPDATE issues SET template_id = NULL WHERE template_id IN (SELECT id FROM issue_templates WHERE team_id = ?)', id);
      run('DELETE FROM issue_template_defaults WHERE template_id IN (SELECT id FROM issue_templates WHERE team_id = ?)', id);
      for (const table of ['issue_template_defaults', 'issue_templates', 'project_templates', 'issue_drafts', 'issue_aliases', 'invitation_teams',
        'team_members', 'team_estimates', 'team_triage', 'team_workflows', 'cycle_rollover_settings', 'cycle_schedules',
        'project_teams', 'statuses', 'cycles', 'labels']) {
        run(`DELETE FROM ${table} WHERE team_id = ?`, id);
      }
      run('DELETE FROM teams WHERE id = ?', id);
      affected.add(id);
    }
    return [...affected];
  });
}
