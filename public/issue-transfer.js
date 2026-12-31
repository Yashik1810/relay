import { escape } from './accounts.js';

export const importLimit = 500;
const columns = {
  title: ['title', 'name', 'summary'], description: ['description', 'body', 'details'], status: ['status', 'state'], priority: ['priority'],
  assignee: ['assignee', 'assigned to', 'owner'], labels: ['labels', 'label', 'tags'], due_date: ['due date', 'due'], estimate: ['estimate', 'points'],
};

export function parseCsv(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  const endCell = () => { rows.at(-1).push(cell); cell = ''; };
  const source = text.replace(/^\uFEFF/, '');
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character !== '"') cell += character;
      else if (source[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = false;
    } else if (character === '"' && !cell) quoted = true;
    else if (character === ',') endCell();
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      endCell();
      rows.push([]);
    } else cell += character;
  }
  if (quoted) throw new Error('A quoted value in this file is never closed.');
  endCell();
  return rows.filter(row => row.some(value => value.trim()));
}

// Exports put an apostrophe before text that a spreadsheet would run as a formula. Importing removes it again.
const cellText = value => value.trim().replace(/^'(?=\s*[=+@-])/, '');

export function readIssueCsv(text) {
  const [header = [], ...body] = parseCsv(text);
  const fields = header.map(name => Object.keys(columns).find(field => columns[field].includes(name.trim().toLowerCase())));
  if (!fields.includes('title')) throw new Error('Add a header row with a Title column.');
  if (new Set(fields.filter(Boolean)).size !== fields.filter(Boolean).length) throw new Error('Two columns in this file map to the same issue field.');
  if (!body.length) throw new Error('This file has no issues below the header row.');
  if (body.length > importLimit) throw new Error(`Import up to ${importLimit} issues at a time. This file has ${body.length}.`);
  return {
    ignored: header.filter((name, index) => !fields[index] && name.trim()),
    rows: body.map(row => Object.fromEntries(fields.flatMap((field, index) => field ? [[field, cellText(row[index] ?? '')]] : []))),
  };
}

export function importFields(teams) {
  return `<p class="field-hint">Use a CSV with a Title column. Description, Status, Priority, Assignee, Labels, Due date, and Estimate are optional. Assignees receive an Inbox notice.</p>
    <label class="form-field">Team<select name="team_id">${teams.map(team => `<option value="${escape(team.id)}">${escape(team.name)}</option>`).join('')}</select></label>
    <label class="form-field">CSV file<input name="file" type="file" accept=".csv,text/csv" required></label><div data-import-preview role="status"></div>`;
}

export function importPreview({ rows, invalid }, ignored) {
  const problems = rows.filter(row => row.error);
  return `<p><strong>${invalid ? `${invalid} of ${rows.length} rows need changes` : `${rows.length} ${rows.length === 1 ? 'issue' : 'issues'} ready to import`}</strong></p>
    ${ignored.length ? `<p class="field-hint">Columns not imported: ${escape(ignored.join(', '))}</p>` : ''}
    <ul class="import-rows">${(invalid ? problems : rows).slice(0, 50).map(row => `<li><span class="muted">Row ${row.line}</span><span>${escape(row.title || 'Untitled')}</span>${row.error ? `<span class="import-error">${escape(row.error)}</span>` : ''}</li>`).join('')}</ul>
    ${(invalid ? problems : rows).length > 50 ? '<p class="field-hint">Showing the first 50 rows.</p>' : ''}`;
}
