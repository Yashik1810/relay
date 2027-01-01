import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { releaseStages } from './public/releases.js';
import { assert, date, string } from './validation.mjs';
import { canSeeTeam, requireActiveTeam } from './workspace.mjs';

function editableRelease(actor, id, revision) {
  const release = one('SELECT * FROM releases WHERE id = ?', id);
  assert(release && canSeeTeam(actor, release.team_id), 'Release not found.', 404);
  assert(actor.role !== 'guest', 'Releases can be changed by workspace members.', 403);
  requireActiveTeam(release.team_id);
  assert(release.revision === revision, 'This release changed. Reopen it and try again.', 409);
  return release;
}

export function releaseSnapshot(teams, issues) {
  const teamIds = new Set(teams.map(team => team.id));
  const issueIds = new Set(issues.map(issue => issue.id));
  const links = Map.groupBy(all('SELECT release_id, issue_id FROM release_issues ORDER BY rowid')
    .filter(link => issueIds.has(link.issue_id)), link => link.release_id);
  return all('SELECT * FROM releases ORDER BY created_at DESC, id').filter(release => teamIds.has(release.team_id))
    .map(release => ({ ...release, issue_ids: (links.get(release.id) || []).map(link => link.issue_id) }));
}

export function saveRelease(actor, input, id) {
  return transaction(() => {
    const current = id && editableRelease(actor, id, input.revision);
    const teamId = current ? current.team_id : input.team_id;
    if (!current) {
      assert(typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Team not found.', 404);
      assert(actor.role !== 'guest', 'Releases can be created by workspace members.', 403);
      requireActiveTeam(teamId);
    }
    const name = string(input.name, 100, 'Release name');
    const label = string(input.version, 40, 'Version');
    const notes = string(input.notes ?? '', 20_000, 'Release notes', false);
    const target = date(input.target_date ?? null, 'Target date');
    const { stage } = input;
    assert(releaseStages.some(option => option.id === stage), 'Choose a release stage.');
    assert(!one('SELECT id FROM releases WHERE team_id = ? AND version = ? COLLATE NOCASE AND id <> ?', teamId, label, id || ''),
      'This team already has a release with that version.', 409);
    const releasedAt = stage === 'released' ? current?.released_at || now() : null;
    const releaseId = id || randomUUID();
    if (current) run(`UPDATE releases SET name = ?, version = ?, stage = ?, target_date = ?, notes = ?, released_at = ?, revision = revision + 1
      WHERE id = ?`, name, label, stage, target, notes, releasedAt, id);
    else run(`INSERT INTO releases(id, team_id, name, version, stage, target_date, notes, released_at, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, releaseId, teamId, name, label, stage, target, notes, releasedAt, actor.id, now());
    return { id: releaseId, teamId };
  });
}

// Only links the actor can see are replaced, so an edit never drops an issue from a private team.
export function setReleaseIssues(actor, id, { issue_ids: issueIds, revision }) {
  return transaction(() => {
    const release = editableRelease(actor, id, revision);
    assert(Array.isArray(issueIds) && issueIds.length <= 500 && issueIds.every(issue => typeof issue === 'string'), 'Choose up to 500 issues.');
    const visible = issue => {
      const found = one('SELECT team_id, deleted_at FROM issues WHERE id = ?', issue);
      return Boolean(found && found.deleted_at == null && canSeeTeam(actor, found.team_id));
    };
    const selected = new Set(issueIds);
    assert([...selected].every(visible), 'Issue not found.', 404);
    const linked = all('SELECT issue_id FROM release_issues WHERE release_id = ?', id).map(link => link.issue_id);
    for (const issue of linked) if (!selected.has(issue) && visible(issue)) run('DELETE FROM release_issues WHERE release_id = ? AND issue_id = ?', id, issue);
    for (const issue of selected) run('INSERT OR IGNORE INTO release_issues(release_id, issue_id) VALUES (?, ?)', id, issue);
    run('UPDATE releases SET revision = revision + 1 WHERE id = ?', id);
    return { id, teamId: release.team_id };
  });
}

export function removeRelease(actor, id, { revision }) {
  return transaction(() => {
    const release = editableRelease(actor, id, revision);
    run('DELETE FROM releases WHERE id = ?', id);
    return { id, teamId: release.team_id };
  });
}
