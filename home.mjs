import { randomUUID } from 'node:crypto';
import { one, run, now, transaction } from './db.mjs';
import { canSeeProject, canSeeTeam, nextIssueTimestamp, projectTeamIds, teamReviewer } from './workspace.mjs';
import { assert, externalUrl, string } from './validation.mjs';

function chooseResource(actor, teamId, input) {
  if (input.kind === 'link') return { url: externalUrl(input.url), name: string(input.name ?? '', 100, 'Name', false) };
  assert(['issue', 'project'].includes(input.kind) && typeof input.target_id === 'string', 'Choose a resource.');
  if (input.kind === 'issue') {
    const issue = one('SELECT id, team_id FROM issues WHERE id = ? AND archived_at IS NULL AND deleted_at IS NULL', input.target_id);
    assert(issue && canSeeTeam(actor, issue.team_id) && (!teamId || issue.team_id === teamId), 'Issue not found or access is limited.', 404);
    return { issue_id: issue.id };
  }
  const visibleProject = canSeeProject(actor, input.target_id) && (!teamId || projectTeamIds(input.target_id).includes(teamId));
  assert(visibleProject, 'Project not found or access is limited.', 404);
  return { project_id: input.target_id };
}

export function changeHomeResource(actor, teamId, input, id, remove = false) {
  return transaction(() => {
    if (teamId) {
      assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
      assert(actor.role !== 'guest' && teamReviewer(actor, teamId), 'Only team members can manage these resources.', 403);
    } else assert(actor.role === 'owner', 'Only the workspace owner can manage these resources.', 403);

    const resourceId = id || randomUUID();
    const current = id && one('SELECT * FROM home_resources WHERE id = ? AND team_id IS ?', id, teamId);
    if (id) {
      assert(current, 'Resource not found.', 404);
      if (current.issue_id) chooseResource(actor, teamId, { kind: 'issue', target_id: current.issue_id });
      if (current.project_id) chooseResource(actor, teamId, { kind: 'project', target_id: current.project_id });
      assert(input.if_updated_at === current.updated_at, 'This resource changed. Refresh Home and try again.', 409);
    }
    const { issue_id: issueId, project_id: projectId, url, name } = current || chooseResource(actor, teamId, input);
    if (remove) {
      run('DELETE FROM home_resources WHERE id = ?', resourceId);
    } else {
      const pinned = Object.hasOwn(input, 'pinned') ? input.pinned : current ? Boolean(current.pinned) : true;
      assert(typeof pinned === 'boolean', 'Choose whether to pin this resource.');
      if (current) {
        const updatedUrl = url && Object.hasOwn(input, 'url') ? externalUrl(input.url) : url;
        const updatedName = url && Object.hasOwn(input, 'name') ? string(input.name, 100, 'Name', false) : name;
        run('UPDATE home_resources SET url = ?, name = ?, pinned = ?, updated_at = ? WHERE id = ?',
          updatedUrl, updatedName, Number(pinned), nextIssueTimestamp(current), resourceId);
      } else {
        assert(!one(`SELECT id FROM home_resources WHERE team_id IS ? AND (issue_id = ? OR project_id = ?)`,
          teamId, issueId ?? null, projectId ?? null), 'This item is already on Home.', 409);
        run('INSERT INTO home_resources VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          resourceId, teamId, issueId ?? null, projectId ?? null, url ?? null, name ?? null, Number(pinned), now());
      }
    }
    const issueTeam = issueId ? one('SELECT team_id FROM issues WHERE id = ?', issueId)?.team_id : null;
    return { id: resourceId, issueTeam, projectId };
  });
}
