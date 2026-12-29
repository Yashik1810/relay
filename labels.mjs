import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { projectLabelChoiceKey } from './public/planning-views.js';
import { canSeeTeam, requireActiveTeam, projectLabelTeamIds } from './workspace.mjs';
import { assert, string } from './validation.mjs';

const colors = ['blue', 'purple', 'green', 'gold', 'rose'];

function assertLabelNameAvailable(table, name, teamId, id = '') {
  assert(!one(`SELECT id FROM ${table} WHERE team_id IS ? AND name = ? COLLATE NOCASE AND archived_at IS NULL AND id <> ?`, teamId, name, id),
    'A label with that name already exists here.', 409);
}

function assertProjectLabelNameAvailable(name, teamId, groupId, id) {
  assert(!one(`SELECT id FROM project_labels WHERE team_id IS ? AND group_id IS ? AND name = ? COLLATE NOCASE
    AND archived_at IS NULL AND id <> ?`, teamId, groupId, name, id || ''),
  'A label with that name already exists here.', 409);
}

function assertSingleProjectLabelGroup(groupId, mode) {
  if (mode !== 'single') return;
  const conflict = one(`SELECT 1 FROM project_label_links AS link JOIN project_labels AS label ON label.id = link.label_id
    WHERE label.group_id = ? GROUP BY link.project_id HAVING COUNT(*) > 1 LIMIT 1`, groupId);
  assert(!conflict, 'Some projects already have multiple labels in this group. Remove the extra labels first.', 409);
}

export function saveProjectLabelGroup(actor, input, id) {
  return transaction(() => {
    const current = id && one('SELECT * FROM project_label_groups WHERE id = ?', id);
    assert(!id || current, 'Project label group not found.', 404);
    const teamId = current ? current.team_id : input.team_id ?? null;
    assert(teamId === null || typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Team not found.', 404);
    if (teamId) requireActiveTeam(teamId);
    assert(!current || !Object.hasOwn(input, 'team_id') || input.team_id === teamId, 'The group’s scope cannot change.');
    if (Object.hasOwn(input, 'archived')) {
      assert(current && typeof input.archived === 'boolean', 'Choose whether to archive or restore the group.');
      if (!input.archived) assertLabelNameAvailable('project_label_groups', current.name, teamId, id);
      if (input.archived !== Boolean(current.archived_at)) run('UPDATE project_label_groups SET archived_at = ? WHERE id = ?', input.archived ? now() : null, id);
      return { id, teamId };
    }
    const name = string(input.name, 60, 'Name');
    const mode = input.selection_mode ?? current?.selection_mode ?? 'single';
    assert(['single', 'multiple'].includes(mode), 'Choose a group selection mode.');
    const groupId = id || randomUUID();
    if (!current?.archived_at) assertLabelNameAvailable('project_label_groups', name, teamId, id);
    if (current) {
      assertSingleProjectLabelGroup(groupId, mode);
      run('UPDATE project_label_groups SET name = ?, selection_mode = ? WHERE id = ?', name, mode, groupId);
    } else run('INSERT INTO project_label_groups(id, name, team_id, selection_mode) VALUES (?, ?, ?, ?)', groupId, name, teamId, mode);
    return { id: groupId, teamId };
  });
}

export function saveLabel(actor, input, id, project = false) {
  return transaction(() => writeLabel(actor, input, id, project));
}

// Call inside a transaction when another write must succeed with the label.
export function writeLabel(actor, input, id, project = false) {
  const table = project ? 'project_labels' : 'labels';
  const current = id && one(`SELECT * FROM ${table} WHERE id = ?`, id);
  assert(!id || current, 'Label not found.', 404);
  const teamId = current ? current.team_id : input.team_id ?? null;
  assert(teamId === null || typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Team not found.', 404);
  if (teamId) requireActiveTeam(teamId);
  if (Object.hasOwn(input, 'archived')) {
    assert(current && typeof input.archived === 'boolean', 'Choose whether to archive or restore the label.');
    if (!input.archived) {
      if (project) assertProjectLabelNameAvailable(current.name, teamId, current.group_id, id);
      else assertLabelNameAvailable(table, current.name, teamId, id);
    }
    if (input.archived !== Boolean(current.archived_at)) run(`UPDATE ${table} SET archived_at = ? WHERE id = ?`, input.archived ? now() : null, id);
    return { id, teamId };
  }
  assert(!current || !Object.hasOwn(input, 'team_id') || input.team_id === teamId, 'The label’s scope cannot change.');
  const name = string(input.name, 60, 'Name');
  const description = string(input.description ?? '', 240, 'Description', false);
  const color = input.color ?? 'blue';
  assert(colors.includes(color), 'Choose a label color.');
  const labelId = id ?? randomUUID();
  if (project) {
    const groupId = Object.hasOwn(input, 'group_id') ? input.group_id || null : current?.group_id ?? null;
    const group = typeof groupId === 'string' && one('SELECT * FROM project_label_groups WHERE id = ?', groupId);
    assert(!groupId || group && group.team_id === teamId && (!group.archived_at || groupId === current?.group_id), 'Choose an available group in this label’s scope.');
    if (!current?.archived_at) assertProjectLabelNameAvailable(name, teamId, groupId, id);
    if (id) run('UPDATE project_labels SET name = ?, color = ?, description = ?, group_id = ? WHERE id = ?', name, color, description, groupId, id);
    else run('INSERT INTO project_labels(id, name, color, description, team_id, group_id) VALUES (?, ?, ?, ?, ?, ?)', labelId, name, color, description, teamId, groupId);
    if (group && groupId !== current?.group_id) assertSingleProjectLabelGroup(groupId, group.selection_mode);
    return { id: labelId, teamId };
  }
  if (!current?.archived_at) assertLabelNameAvailable(table, name, teamId, id);
  if (id) run(`UPDATE ${table} SET name = ?, color = ?, description = ? WHERE id = ?`, name, color, description, id);
  else run(`INSERT INTO ${table}(id, name, color, description, team_id) VALUES (?, ?, ?, ?, ?)`, labelId, name, color, description, teamId);
  return { id: labelId, teamId };
}

export function projectLabelChanges(actor, id, teamIds, requested) {
  const previous = all(`SELECT label.* FROM project_label_links AS link
    JOIN project_labels AS label ON label.id = link.label_id WHERE link.project_id = ? ORDER BY label.id`, id);
  const scope = new Set(projectLabelTeamIds(teamIds));
  const visible = new Set([...scope].filter(teamId => canSeeTeam(actor, teamId)));
  const allowed = label => !label.team_id || scope.has(label.team_id);
  const readable = label => !label.team_id || visible.has(label.team_id);
  const existing = new Set(previous.map(label => label.id));
  let chosen = previous.filter(label => allowed(label) || (label.team_id && !label.group_id && !label.archived_at));
  if (requested !== undefined) {
    assert(Array.isArray(requested) && requested.length <= 500 && requested.every(id => typeof id === 'string'), 'Choose up to 500 valid project labels.');
    const singles = new Set();
    chosen = [...new Set(requested)].map(labelId => {
      const label = one(`SELECT label.*, item.archived_at AS group_archived_at, item.selection_mode FROM project_labels AS label
        LEFT JOIN project_label_groups AS item ON item.id = label.group_id WHERE label.id = ?`, labelId);
      assert(label && readable(label) && (!(label.archived_at || label.group_archived_at) || existing.has(labelId)), 'Choose active project labels available to the project’s teams.');
      if (label.selection_mode === 'single') {
        assert(!singles.has(label.group_id), 'Choose only one label from each single-select group.');
        singles.add(label.group_id);
      }
      return label;
    });
  }
  const next = new Set(chosen.filter(allowed).map(label => label.id));
  const recoveringScope = new Set(projectLabelTeamIds(all(`SELECT link.team_id FROM project_teams AS link
    JOIN teams AS team ON team.id = link.team_id WHERE link.project_id = ? AND team.deleted_at IS NOT NULL`, id).map(link => link.team_id)));
  for (const label of previous) if (!allowed(label) && recoveringScope.has(label.team_id)) next.add(label.id);
  if (requested !== undefined) {
    for (const label of previous) if (allowed(label) && !readable(label)) next.add(label.id);
  }
  const teamNames = new Set(chosen.filter(label => (requested !== undefined || !allowed(label))
    && label.team_id && canSeeTeam(actor, label.team_id) && !label.group_id && !label.archived_at).map(projectLabelChoiceKey));
  if (teamNames.size && visible.size) {
    const matchingLabels = all(`SELECT * FROM project_labels WHERE team_id IN (${[...visible].map(() => '?').join(', ')})
      AND group_id IS NULL AND archived_at IS NULL`, ...visible);
    for (const label of matchingLabels) if (teamNames.has(projectLabelChoiceKey(label))) next.add(label.id);
  }
  assert(next.size <= 500, 'Choose up to 500 valid project labels.');
  return { remove: [...existing].filter(labelId => !next.has(labelId)), add: [...next].filter(labelId => !existing.has(labelId)) };
}

// Project saves and team changes call this within their existing transaction.
export function updateProjectLabels(actor, id, teamIds, requested) {
  const { remove, add } = projectLabelChanges(actor, id, teamIds, requested);
  for (const labelId of remove) run('DELETE FROM project_label_links WHERE project_id = ? AND label_id = ?', id, labelId);
  for (const labelId of add) run('INSERT INTO project_label_links VALUES (?, ?)', id, labelId);
  return Boolean(remove.length || add.length);
}

export function validateLabels(value, teamId, previous = []) {
  assert(Array.isArray(value) && value.every(id => typeof id === 'string'), 'Choose valid labels.');
  const ids = [...new Set(value)].sort();
  for (const id of ids) {
    const label = one('SELECT team_id, archived_at FROM labels WHERE id = ?', id);
    assert(label && (!label.team_id || label.team_id === teamId) && (!label.archived_at || previous.includes(id)), 'Choose active labels available to this team.');
  }
  return ids;
}

export function moveTeamLabels(issueId, destinationId) {
  const labels = all(`SELECT label.* FROM labels AS label JOIN issue_labels AS link ON link.label_id = label.id
    WHERE link.issue_id = ? AND label.team_id IS NOT NULL AND label.team_id <> ?`, issueId, destinationId);
  for (const label of labels) {
    const replacement = one('SELECT id FROM labels WHERE team_id = ? AND archived_at IS NULL AND name = ? COLLATE NOCASE', destinationId, label.name);
    run('DELETE FROM issue_labels WHERE issue_id = ? AND label_id = ?', issueId, label.id);
    if (replacement) run('INSERT OR IGNORE INTO issue_labels VALUES (?, ?)', issueId, replacement.id);
  }
}
