import { all, one, run, transaction } from './db.mjs';
import { issueRetention } from './issue-retention.mjs';
import { purgeDocumentsInScope } from './documents.mjs';
import { deleteOrphans } from './attachments.mjs';
import { assert } from './validation.mjs';
import { canManageProject, nextIssueTimestamp, projectTeamIds } from './workspace.mjs';
import { clearProjectReminder, restartProjectCadence } from './project-update-reminders.mjs';

export function recentlyDeletedProjects(actor, time = Date.now()) {
  if (actor.role === 'guest') return [];
  return all(`SELECT id, name, version, deleted_at, deleted_at + ? AS recover_until
    FROM projects WHERE deleted_at > ? ORDER BY deleted_at DESC, name`, issueRetention, time - issueRetention)
    .filter(project => canManageProject(actor, project.id))
    .map(project => ({ ...project, team_ids: projectTeamIds(project.id) }));
}

export function changeProjectLifecycle(actor, id, field, input, time = Date.now()) {
  const archive = field === 'archive';
  const enable = input[archive ? 'archived' : 'deleted'];
  assert(actor.role !== 'guest', 'Only workspace members can manage project lifecycle.', 403);
  assert(typeof enable === 'boolean' && Number.isInteger(input.version), 'Choose a project and its current version.');
  return transaction(() => {
    const project = one('SELECT * FROM projects WHERE id = ?', id);
    assert(project && canManageProject(actor, id) && (project.deleted_at === null
      || !archive && !enable && project.deleted_at + issueRetention > time), 'Project not found or access is limited.', 404);
    const current = archive ? project.archived_at !== null : project.deleted_at !== null;
    assert(project.version === input.version && current !== enable, 'This project changed. Refresh it before trying again.', 409);
    const column = archive ? 'archived_at' : 'deleted_at';
    const value = enable ? archive ? new Date(time).toISOString() : time : null;
    run(`UPDATE projects SET ${column} = ?, updated_at = ?, version = version + 1 WHERE id = ?`, value, new Date(time).toISOString(), id);
    clearProjectReminder(id);
    if (!enable) restartProjectCadence(id, time);
    return {
      id, name: project.name, version: project.version + 1, team_ids: projectTeamIds(id),
      archived_at: archive ? value : project.archived_at,
    };
  });
}

export function purgeProject(id, teams, time) {
  purgeDocumentsInScope('project', id);
  for (const team of projectTeamIds(id)) teams.add(team);
  for (const issue of all('SELECT id, updated_at FROM issues WHERE project_id = ?', id)) {
    run('UPDATE issues SET project_id = NULL, milestone_id = NULL, updated_at = ? WHERE id = ?', nextIssueTimestamp(issue, time), issue.id);
  }
  run('DELETE FROM initiative_activity WHERE project_id = ?', id);
  run("DELETE FROM favorites WHERE kind = 'project' AND resource_id = ?", id);
  run("DELETE FROM favorites WHERE kind = 'view' AND resource_id IN (SELECT id FROM views WHERE json_extract(config, '$.scope') = ?)", `projects/${id}`);
  run("DELETE FROM views WHERE json_extract(config, '$.scope') = ?", `projects/${id}`);
  for (const table of ['milestones', 'project_updates', 'initiative_projects', 'project_teams']) {
    run(`DELETE FROM ${table} WHERE project_id = ?`, id);
  }
  const files = all('SELECT attachment_id FROM project_files WHERE project_id = ?', id);
  run('DELETE FROM projects WHERE id = ?', id);
  deleteOrphans(files);
}

export function purgeDeletedProjects(time = Date.now()) {
  return transaction(() => {
    const expired = all('SELECT id FROM projects WHERE deleted_at <= ? ORDER BY deleted_at LIMIT 100', time - issueRetention);
    const teams = new Set();
    for (const { id } of expired) purgeProject(id, teams, time);
    return [...teams];
  });
}
