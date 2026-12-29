import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { all, now, one, run, transaction } from './db.mjs';
import { assert } from './validation.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';
import { activeTeam, canSeeTeam } from './workspace.mjs';

function retirementTransfer(actor, team, destinationId, issues, issueMoveProperties) {
  assert(typeof destinationId === 'string' && destinationId !== team.id, 'Choose another active destination team.');
  const destination = one('SELECT id, name, code, visibility, retired_at FROM teams WHERE id = ?', destinationId);
  assert(destination && canSeeTeam(actor, destinationId), 'Destination team not found.', 404);
  assert(!destination.retired_at, 'Choose an active destination team.', 409);
  const plans = issues.map(issue => ({ issue, properties: issueMoveProperties(actor, issue, destination) }));
  const members = all('SELECT person_id AS id, role FROM active_workspace_members ORDER BY person_id');
  const source = new Set(members.filter(member => canSeeTeam(member, team.id)).map(member => member.id));
  const target = new Set(members.filter(member => canSeeTeam(member, destinationId)).map(member => member.id));
  const gained = [...target].filter(id => !source.has(id));
  const lost = [...source].filter(id => !target.has(id));
  const clears = key => plans.filter(({ issue, properties }) => issue[key] != null && properties[key] == null).length;
  const impact = {
    destination: { id: destination.id, name: destination.name, code: destination.code, visibility: destination.visibility },
    gained: gained.length, lost: lost.length, projects: clears('project_id'), assignees: clears('assignee_id'),
    cycles: clears('cycle_id'), estimates: clears('estimate'),
    revision: createHash('sha256').update(JSON.stringify([gained, lost,
      plans.map(({ issue, properties }) => [issue.id, issue.updated_at, properties])])).digest('hex'),
  };
  return { destination, plans, impact };
}

export function changeTeamRetirement(actor, id, input, apply, issueMoveProperties, moveIssueToTeam) {
  assert(actor.role === 'owner', 'Only the workspace owner can retire or restore teams.', 403);
  assert(typeof input.retired === 'boolean', 'Choose whether to retire or restore the team.');
  return transaction(() => {
    const team = one('SELECT id, name, parent_id, retired_at, retirement_version FROM teams WHERE id = ?', id);
    assert(team && canSeeTeam(actor, id), 'Team not found.', 404);
    assert(Boolean(team.retired_at) !== input.retired, 'The team’s retirement status changed. Refresh settings before continuing.', 409);
    const activeChildren = all('SELECT id, name FROM teams WHERE parent_id = ? AND retired_at IS NULL AND deleted_at IS NULL ORDER BY name, id', id);
    const open = all(`SELECT issue.* FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id
      WHERE issue.team_id = ? AND issue.deleted_at IS NULL AND issue.archived_at IS NULL
        AND status.category NOT IN ('completed', 'canceled') ORDER BY issue.created_at, issue.id`, id);
    const openIssues = open.length;
    const parent = team.parent_id && !activeTeam(team.parent_id) ? one('SELECT name FROM teams WHERE id = ?', team.parent_id)?.name : null;
    const destinationId = input.destination_id ?? null;
    assert(input.retired || destinationId === null, 'Restore the team before moving its issues.');
    const transfer = destinationId === null ? null : retirementTransfer(actor, team, destinationId, open, issueMoveProperties);
    const impact = { activeChildren, openIssues, parent, version: team.retirement_version, ...(transfer ? { transfer: transfer.impact } : {}) };
    if (!apply) return impact;
    assert(isDeepStrictEqual(input.reviewed, impact), 'The team’s retirement impact changed. Review it again.', 409);
    if (input.retired) assert(!activeChildren.length, 'Move or retire this team’s active sub-teams first.', 409);
    else assert(!parent, 'Restore the parent team first.', 409);
    if (transfer) for (const { issue, properties } of transfer.plans) moveIssueToTeam(actor, issue, transfer.destination, properties);
    const retiredAt = input.retired ? now() : null;
    run('UPDATE teams SET retired_at = ?, retirement_version = retirement_version + 1 WHERE id = ?', retiredAt, id);
    const detail = transfer ? `Team retired. Open issues moved to “${transfer.destination.name}” (${transfer.destination.code}): ${openIssues}.`
      : input.retired ? `Team retired with ${openIssues} open issues retained for reference.` : 'Team returned to active use.';
    recordWorkspaceAudit(actor, input.retired ? 'team_retired' : 'team_restored', team, detail);
    return { retired_at: retiredAt, ...(transfer ? { destination_id: destinationId, moved: openIssues } : {}) };
  });
}
