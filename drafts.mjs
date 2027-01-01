import { all, one, run, now, transaction } from './db.mjs';
import { assert } from './validation.mjs';
import { canSeeTeam } from './workspace.mjs';
import { removeDraftAttachments, saveDraftAttachments } from './attachments.mjs';
import { recurrenceRule } from './recurrences.mjs';
import { issueResourceValues } from './resource-links.mjs';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const references = ['status_id', 'assignee_id', 'project_id', 'milestone_id', 'cycle_id', 'parent_id', 'template_id'];

function draftValues(actor, input) {
  assert(input && typeof input === 'object' && !Array.isArray(input), 'Expected draft fields.');
  const { team_id: team, title = '', description = '', label_ids: labels = [] } = input;
  assert(typeof team === 'string' && canSeeTeam(actor, team), 'Choose an accessible team.', 404);
  assert(typeof title === 'string' && title.length <= 200, 'Title must be at most 200 characters.');
  assert(typeof description === 'string' && description.length <= 20_000, 'Description must be at most 20,000 characters.');
  assert(Array.isArray(labels) && labels.length <= 100 && labels.every(id => typeof id === 'string' && id.length <= 128), 'Invalid draft labels.');
  const values = { team_id: team, title, description, label_ids: [...new Set(labels)] };
  for (const key of references) {
    if (input[key] == null || input[key] === '') continue;
    assert(typeof input[key] === 'string' && input[key].length <= 128, 'Invalid draft issue properties.');
    values[key] = input[key];
  }
  for (const [key, limit] of [['priority', 4], ['estimate', 64]]) {
    if (input[key] == null || input[key] === '') continue;
    assert((typeof input[key] === 'string' || typeof input[key] === 'number') && /^[0-9]+$/.test(String(input[key]))
      && Number(input[key]) <= limit, 'Invalid draft issue properties.');
    values[key] = String(Number(input[key]));
  }
  if (input.due_date) {
    assert(typeof input.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.due_date), 'Invalid draft due date.');
    values.due_date = input.due_date;
  }
  if (input.intake === true || input.intake === 'true') values.intake = 'true';
  if (input.resources !== undefined) {
    const resources = issueResourceValues(input.resources);
    if (resources.length) values.resources = resources;
  }
  if (input.recurrence) {
    assert(actor.role !== 'guest', 'Only workspace members can manage recurring issues.', 403);
    values.recurrence = recurrenceRule(input.recurrence);
  }
  return values;
}

const findDraft = (actor, id) => one('SELECT * FROM issue_drafts WHERE owner_id = ? AND id = ?', actor.id, id);

function viewDraft(row) {
  return { id: row.id, version: row.version, updated_at: row.updated_at, values: JSON.parse(row.values_json) };
}

function ownedDraft(actor, id) {
  const row = findDraft(actor, id);
  assert(row && canSeeTeam(actor, row.team_id), 'Draft not found.', 404);
  return row;
}

export function readDraft(actor, id) {
  const row = ownedDraft(actor, id);
  assert(row.values_json, 'Draft not found.', 404);
  return viewDraft(row);
}

export function draftSummaries(actor, teamIds) {
  const placeholders = teamIds.map(() => '?').join(', ') || 'NULL';
  return all(`SELECT id, team_id, version, updated_at, json_extract(values_json, '$.title') AS title
    FROM issue_drafts WHERE owner_id = ? AND values_json IS NOT NULL AND team_id IN (${placeholders})
    ORDER BY updated_at DESC, id`, actor.id, ...teamIds);
}

export function createDraft(actor, { id, values: input }, importing = false) {
  assert(typeof id === 'string' && uuid.test(id), 'Choose a valid draft ID.');
  return transaction(() => {
    const existing = findDraft(actor, id);
    if (existing && importing) return { imported: false };
    const values = draftValues(actor, input);
    const json = JSON.stringify(values);
    if (existing) {
      assert(existing.values_json === json, 'This draft changed. Reopen it or save a copy.', 409);
      return viewDraft(existing);
    }
    run('INSERT INTO issue_drafts(id, owner_id, team_id, values_json, version, updated_at) VALUES (?, ?, ?, ?, 1, ?)',
      id, actor.id, values.team_id, json, now());
    saveDraftAttachments(actor, id, values.description);
    return importing ? { imported: true } : readDraft(actor, id);
  });
}

export function checkDraftVersion(row, version) {
  assert(Number.isInteger(version) && row.version === version, 'This draft changed or was removed. Reopen it or save a copy.', 409);
}

export function updateDraft(actor, id, { version, values: input }) {
  return transaction(() => {
    const row = ownedDraft(actor, id);
    assert(row.values_json, 'This draft was removed. Save a copy to keep your changes.', 409);
    const values = draftValues(actor, input);
    const json = JSON.stringify(values);
    if (row.version === version + 1 && row.values_json === json) return viewDraft(row);
    checkDraftVersion(row, version);
    run('UPDATE issue_drafts SET team_id = ?, values_json = ?, version = version + 1, updated_at = ? WHERE owner_id = ? AND id = ?',
      values.team_id, json, now(), actor.id, id);
    saveDraftAttachments(actor, id, values.description);
    return readDraft(actor, id);
  });
}

export function removeDraft(actor, id, version) {
  return transaction(() => {
    const row = ownedDraft(actor, id);
    checkDraftVersion(row, version);
    assert(row.values_json, 'Draft not found.', 404);
    retireDraft(actor, id);
  });
}

export function draftForSubmission(actor, id, version) {
  assert(typeof id === 'string' && uuid.test(id) && Number.isInteger(version), 'Choose a valid draft and version.');
  const row = ownedDraft(actor, id);
  if (row.submitted_issue_id) {
    checkDraftVersion(row, version + 1);
    return row;
  }
  checkDraftVersion(row, version);
  assert(row.values_json, 'This draft was removed. Save a copy to keep your changes.', 409);
  return row;
}

export function retireDraft(actor, id, submittedIssueId = null) {
  removeDraftAttachments(actor, id);
  run('UPDATE issue_drafts SET values_json = NULL, submitted_issue_id = ?, version = version + 1, updated_at = ? WHERE owner_id = ? AND id = ?',
    submittedIssueId, now(), actor.id, id);
}
