import { randomUUID } from 'node:crypto';
import { all, one, run, transaction } from './db.mjs';
import { nextIssueTimestamp, recordActivity } from './workspace.mjs';
import { assert, string } from './validation.mjs';
import { replaceFilterValue } from './public/issue-filters.js';

const categories = ['backlog', 'unstarted', 'started', 'completed', 'canceled'];
const colors = ['default', 'gray', 'blue', 'purple', 'green', 'gold', 'rose'];

export function defaultIssueStatus(teamId) {
  return one(`SELECT status.* FROM statuses AS status LEFT JOIN team_workflows AS workflow ON workflow.team_id = status.team_id
    WHERE status.team_id = ? AND status.category IN ('backlog', 'unstarted')
    ORDER BY (status.id = workflow.default_status_id) DESC, (status.category = 'backlog') DESC, status.position, status.rowid LIMIT 1`, teamId);
}

function editableStatus(teamId, id) {
  const status = one('SELECT * FROM statuses WHERE team_id = ? AND id = ?', teamId, id);
  assert(status && categories.includes(status.category), 'Status not found.', 404);
  return status;
}

function writeDefault(teamId, id) {
  run(`INSERT INTO team_workflows(team_id, default_status_id) VALUES (?, ?)
    ON CONFLICT(team_id) DO UPDATE SET default_status_id = excluded.default_status_id`, teamId, id);
}

export function setWorkflowDefault(teamId, id) {
  assert(typeof id === 'string', 'Choose a default status.');
  return transaction(() => {
    const status = editableStatus(teamId, id);
    assert(['backlog', 'unstarted'].includes(status.category), 'Choose a backlog or unstarted status as the default.');
    writeDefault(teamId, status.id);
  });
}

export function saveWorkflowStatus(teamId, input, id) {
  const name = string(input.name, 60, 'Name');
  const description = string(input.description ?? '', 240, 'Description', false);
  const color = input.color ?? 'default';
  assert(colors.includes(color), 'Choose a status color.');
  assert(!['triage', 'duplicate'].includes(name.toLowerCase()), 'Choose a different name. This status name is reserved.');
  return transaction(() => {
    assert(one('SELECT id FROM teams WHERE id = ?', teamId), 'Team not found.', 404);
    const current = id ? editableStatus(teamId, id) : null;
    const category = current?.category ?? input.category;
    assert(categories.includes(category) && (input.category === undefined || input.category === category), 'Choose a valid status category.');
    assert(!one('SELECT id FROM statuses WHERE team_id = ? AND name = ? COLLATE NOCASE AND id <> ?', teamId, name, id ?? ''),
      'This team already has a status with that name.', 409);
    if (current) {
      run('UPDATE statuses SET name = ?, description = ?, color = ? WHERE id = ?', name, description, color, id);
      if (name !== current.name) remapStatusFilters(current, id);
      return id;
    }
    const position = one('SELECT COALESCE(MAX(position) + 1, 0) AS position FROM statuses WHERE team_id = ? AND category = ?', teamId, category).position;
    const newId = randomUUID();
    run('INSERT INTO statuses(id, team_id, name, category, position, color, description) VALUES (?, ?, ?, ?, ?, ?, ?)',
      newId, teamId, name, category, position, color, description);
    return newId;
  });
}

export function reorderWorkflowStatus(teamId, id, direction) {
  assert(['up', 'down'].includes(direction), 'Choose a direction.');
  return transaction(() => {
    const status = editableStatus(teamId, id);
    const siblings = all('SELECT id, position FROM statuses WHERE team_id = ? AND category = ? ORDER BY position, rowid', teamId, status.category);
    const index = siblings.findIndex(item => item.id === id);
    const neighbor = siblings[index + (direction === 'up' ? -1 : 1)];
    if (!neighbor) return false;
    if (status.category === 'backlog') writeDefault(teamId, defaultIssueStatus(teamId).id);
    run('UPDATE statuses SET position = ? WHERE id = ?', neighbor.position, id);
    run('UPDATE statuses SET position = ? WHERE id = ?', status.position, neighbor.id);
    return true;
  });
}

export function removeWorkflowStatus(actor, teamId, id, replacementId) {
  return transaction(() => {
    const status = editableStatus(teamId, id);
    const replacement = typeof replacementId === 'string' && one('SELECT * FROM statuses WHERE team_id = ? AND id = ?', teamId, replacementId);
    assert(replacement && replacement.id !== id && replacement.category === status.category,
      'Choose another status in the same category. Each category needs at least one status.');
    if (defaultIssueStatus(teamId)?.id === id) writeDefault(teamId, replacement.id);
    for (const issue of all('SELECT id, updated_at FROM issues WHERE status_id = ?', id)) {
      run('UPDATE issues SET status_id = ?, updated_at = ? WHERE id = ?', replacement.id, nextIssueTimestamp(issue), issue.id);
      recordActivity(issue.id, actor.id, `moved this issue to ${replacement.name} after a workflow change`);
    }
    remapStatusFilters(status, replacement.id);
    run('UPDATE team_issue_rules SET close_status_id = ?, version = version + 1 WHERE close_status_id = ?', replacement.id, id);
    run('UPDATE team_issue_rules SET completion_status_id = ?, version = version + 1 WHERE completion_status_id = ?', replacement.id, id);
    run('UPDATE team_issue_rules SET pr_merge_status_id = ?, version = version + 1 WHERE pr_merge_status_id = ?', replacement.id, id);
    run('UPDATE team_issue_rules SET pr_open_status_id = ?, version = version + 1 WHERE pr_open_status_id = ?', replacement.id, id);
    run('DELETE FROM statuses WHERE id = ?', id);
  });
}

function remapStatusFilters(status, replacementId) {
  run(`UPDATE views SET config = json_set(config, '$.filters.status', ?), version = version + 1
    WHERE json_extract(config, '$.filters.status') = ? OR (
      json_extract(config, '$.filters.status') = ? AND (
        json_extract(config, '$.scope') = 'team/' || ? OR
        json_extract(config, '$.scope') IN (SELECT 'cycles/' || id FROM cycles WHERE team_id = ?) OR
        json_extract(config, '$.scope') IN (SELECT 'projects/' || project_id FROM project_teams GROUP BY project_id HAVING COUNT(*) = 1 AND min(team_id) = ?)
      )
    )`, `id:${replacementId}`, `id:${status.id}`, status.name, status.team_id, status.team_id, status.team_id);
  const cycles = new Set(all('SELECT id FROM cycles WHERE team_id = ?', status.team_id).map(cycle => `cycles/${cycle.id}`));
  const projects = new Set(all(`SELECT project_id FROM project_teams GROUP BY project_id HAVING COUNT(*) = 1 AND min(team_id) = ?`, status.team_id)
    .map(project => `projects/${project.project_id}`));
  for (const view of all("SELECT id, config FROM views WHERE json_type(config, '$.filters.rules') = 'object'")) {
    const config = JSON.parse(view.config);
    const singleTeam = config.scope === `team/${status.team_id}` || cycles.has(config.scope) || projects.has(config.scope);
    const rules = replaceFilterValue(config.filters.rules, 'status', value => value === `id:${status.id}` || singleTeam && value === status.name, `id:${replacementId}`);
    if (JSON.stringify(rules) === JSON.stringify(config.filters.rules)) continue;
    run("UPDATE views SET config = json_set(config, '$.filters.rules', json(?)), version = version + 1 WHERE id = ?", JSON.stringify(rules), view.id);
  }
}
