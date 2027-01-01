import { randomUUID } from 'node:crypto';
import { all, one, run, now, transaction } from './db.mjs';
import { canSeeProject, canSeeTeam, requireActiveTeam, nextIssueTimestamp, projectTeamIds, teamReviewer } from './workspace.mjs';
import { assert, externalUrl, string } from './validation.mjs';
import { canPinHomeDocument } from './documents.mjs';
import { homeSections } from './public/home-layout.js';

function assertHomeEditor(actor, teamId) {
  if (teamId) {
    assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
    requireActiveTeam(teamId);
    assert(actor.role !== 'guest' && teamReviewer(actor, teamId), 'Only team members can edit Team Home.', 403);
  } else assert(actor.role === 'owner', 'Only the workspace owner can edit Workspace Home.', 403);
}

export function homeLayouts(teams) {
  const visible = new Set(teams.map(team => team.id));
  return all('SELECT team_id, config, version FROM home_layouts').filter(layout => !layout.team_id || visible.has(layout.team_id))
    .map(({ team_id, config, version }) => ({ team_id, ...JSON.parse(config), version }));
}

export function saveHomeLayout(actor, teamId, input) {
  return transaction(() => {
    assertHomeEditor(actor, teamId);
    const scope = teamId ? `team/${teamId}` : 'workspace';
    const version = one('SELECT version FROM home_layouts WHERE scope = ?', scope)?.version ?? 0;
    assert(input.version === version, 'This layout changed. Reopen the editor before saving.', 409);
    const sections = homeSections(teamId);
    const { order, hidden } = input;
    const validSections = items => Array.isArray(items) && new Set(items).size === items.length && items.every(id => typeof id === 'string' && Object.hasOwn(sections, id));
    assert(validSections(order) && order.length === Object.keys(sections).length && validSections(hidden), 'Choose each available Home section once.');
    assert(teamId ? input.landing === undefined : ['issues', 'home'].includes(input.landing), 'Choose a supported workspace landing page.');
    const config = { title: string(input.title ?? '', 100, 'Welcome title', false),
      message: string(input.message ?? '', 1_200, 'Welcome message', false), order, hidden,
      ...(teamId ? {} : { landing: input.landing }) };
    run(`INSERT INTO home_layouts (scope, team_id, config) VALUES (?, ?, ?)
      ON CONFLICT(scope) DO UPDATE SET config = excluded.config, version = version + 1`, scope, teamId, JSON.stringify(config));
    return { ...config, version: version + 1 };
  });
}

function chooseResource(actor, teamId, input) {
  if (input.kind === 'link') return { url: externalUrl(input.url), name: string(input.name ?? '', 100, 'Name', false) };
  assert(['issue', 'project', 'document'].includes(input.kind) && typeof input.target_id === 'string', 'Choose a resource.');
  if (input.kind === 'document') {
    assert(canPinHomeDocument(actor, input.target_id, teamId), 'Document not found or access is limited.', 404);
    return { document_id: input.target_id };
  }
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
    assertHomeEditor(actor, teamId);

    const resourceId = id || randomUUID();
    const current = id && one('SELECT * FROM home_resources WHERE id = ? AND team_id IS ?', id, teamId);
    if (id) {
      assert(current, 'Resource not found.', 404);
      if (current.issue_id) chooseResource(actor, teamId, { kind: 'issue', target_id: current.issue_id });
      if (current.project_id) chooseResource(actor, teamId, { kind: 'project', target_id: current.project_id });
      if (current.document_id) chooseResource(actor, teamId, { kind: 'document', target_id: current.document_id });
      assert(input.if_updated_at === current.updated_at, 'This resource changed. Refresh Home and try again.', 409);
    }
    const { issue_id: issueId, project_id: projectId, document_id: documentId, url, name } = current || chooseResource(actor, teamId, input);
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
        assert(!one(`SELECT id FROM home_resources WHERE team_id IS ? AND (issue_id = ? OR project_id = ? OR document_id = ?)`,
          teamId, issueId ?? null, projectId ?? null, documentId ?? null), 'This item is already on Home.', 409);
        run(`INSERT INTO home_resources (id, team_id, issue_id, project_id, document_id, url, name, pinned, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          resourceId, teamId, issueId ?? null, projectId ?? null, documentId ?? null, url ?? null, name ?? null, Number(pinned), now());
      }
    }
    const issueTeam = issueId ? one('SELECT team_id FROM issues WHERE id = ?', issueId)?.team_id : null;
    return { id: resourceId, issueTeam, projectId, documentId };
  });
}
