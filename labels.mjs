import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { canSeeTeam } from './workspace.mjs';
import { assert, string } from './validation.mjs';

const colors = ['blue', 'purple', 'green', 'gold', 'rose'];

function assertLabelNameAvailable(name, teamId, id = '') {
  assert(!one('SELECT id FROM labels WHERE team_id IS ? AND name = ? COLLATE NOCASE AND archived_at IS NULL AND id <> ?', teamId, name, id),
    'A label with that name already exists here.', 409);
}

export function saveLabel(actor, input, id) {
  return transaction(() => {
    const current = id && one('SELECT * FROM labels WHERE id = ?', id);
    assert(!id || current, 'Label not found.', 404);
    const teamId = current ? current.team_id : input.team_id ?? null;
    assert(teamId === null || typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Team not found.', 404);
    if (Object.hasOwn(input, 'archived')) {
      assert(current && typeof input.archived === 'boolean', 'Choose whether to archive or restore the label.');
      if (!input.archived) assertLabelNameAvailable(current.name, teamId, id);
      if (input.archived !== Boolean(current.archived_at)) run('UPDATE labels SET archived_at = ? WHERE id = ?', input.archived ? now() : null, id);
      return { id, teamId };
    }
    assert(!current || !Object.hasOwn(input, 'team_id') || input.team_id === teamId, 'The label’s scope cannot change.');
    const name = string(input.name, 60, 'Name');
    const description = string(input.description ?? '', 240, 'Description', false);
    const color = input.color ?? 'blue';
    assert(colors.includes(color), 'Choose a label color.');
    if (!current?.archived_at) assertLabelNameAvailable(name, teamId, id);
    const labelId = id ?? randomUUID();
    if (id) run('UPDATE labels SET name = ?, color = ?, description = ? WHERE id = ?', name, color, description, id);
    else run('INSERT INTO labels(id, name, color, description, team_id) VALUES (?, ?, ?, ?, ?)', labelId, name, color, description, teamId);
    return { id: labelId, teamId };
  });
}

export function validateIssueLabels(value, teamId, previous = []) {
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
