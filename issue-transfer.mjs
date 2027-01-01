import { all, now, one, run, transaction } from './db.mjs';
import { insightsTableCsv } from './insights.mjs';
import { importLimit } from './public/issue-transfer.js';
import { priorityNames } from './public/priority.js';
import { assert } from './validation.mjs';
import { canSeeTeam, requireActiveTeam } from './workspace.mjs';

export function issuesCsv(state) {
  const names = rows => new Map(rows.map(row => [row.id, row.name]));
  const [teams, statuses, people, projects, labels] = [state.teams, state.statuses, state.people, state.projects, state.labels].map(names);
  const issueLabels = Map.groupBy(all('SELECT issue_id, label_id FROM issue_labels'), link => link.issue_id);
  return insightsTableCsv([['ID', 'Title', 'Description', 'Team', 'Status', 'Priority', 'Assignee', 'Project', 'Labels', 'Due date', 'Estimate', 'Created', 'Updated', 'Archived'],
    ...state.issues.map(issue => [issue.identifier, issue.title, issue.description, teams.get(issue.team_id) ?? '', statuses.get(issue.status_id) ?? '',
      priorityNames[issue.priority], people.get(issue.assignee_id) ?? '', projects.get(issue.project_id) ?? '',
      (issueLabels.get(issue.id) || []).map(link => labels.get(link.label_id)).filter(Boolean).join(', '),
      issue.due_date ?? '', issue.estimate ?? '', issue.created_at, issue.updated_at, issue.archived_at ?? ''])]);
}

function rowReader(teamId, people) {
  const lookup = rows => Map.groupBy(rows, row => row.name.trim().toLowerCase());
  const statuses = lookup(all("SELECT id, name FROM statuses WHERE team_id = ? AND category <> 'triage'", teamId));
  const labels = lookup(all('SELECT id, name FROM labels WHERE (team_id IS NULL OR team_id = ?) AND archived_at IS NULL ORDER BY team_id IS NULL', teamId));
  const assignees = lookup(people);
  const pick = (options, value, message) => {
    const found = options.get(value.toLowerCase());
    assert(found, message);
    return found;
  };
  return row => {
    const text = field => { assert(row[field] === undefined || typeof row[field] === 'string', 'Every value must be text.'); return row[field]?.trim() || ''; };
    const [status, priority, assignee, estimate] = ['status', 'priority', 'assignee', 'estimate'].map(text);
    const input = { team_id: teamId, title: text('title'), description: text('description'), due_date: text('due_date') || null };
    if (status) input.status_id = pick(statuses, status, `This team has no status called “${status}”.`)[0].id;
    if (priority) {
      input.priority = priorityNames.findIndex(name => name.toLowerCase() === priority.toLowerCase());
      assert(input.priority >= 0, `Use ${priorityNames.join(', ')} for the priority.`);
    }
    if (assignee) {
      const matches = pick(assignees, assignee, `“${assignee}” can’t be assigned in this team.`);
      assert(matches.length === 1, `More than one person is called “${assignee}”.`);
      input.assignee_id = matches[0].id;
    }
    if (estimate) {
      input.estimate = Number(estimate);
      assert(Number.isFinite(input.estimate), 'The estimate must be a number.');
    }
    input.label_ids = text('labels').split(',').map(name => name.trim()).filter(Boolean)
      .map(name => pick(labels, name, `This team has no label called “${name}”.`)[0].id);
    return input;
  };
}

// Preview and import share one path. An import writes every row or none, and repeating its key returns the first result.
export function importIssues(actor, input, { people, check, insert }) {
  const { team_id: teamId, rows, key, preview } = input;
  assert(actor.role !== 'guest', 'Imports are available to workspace members.', 403);
  assert(typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Team not found.', 404);
  requireActiveTeam(teamId);
  assert(Array.isArray(rows) && rows.length && rows.length <= importLimit && rows.every(row => row && typeof row === 'object'), `Import between 1 and ${importLimit} issues.`);
  assert(preview === true || typeof key === 'string' && /^[0-9a-f-]{36}$/.test(key), 'Preview this import again.');
  return transaction(() => {
    const previous = !preview && one('SELECT person_id, issue_count FROM issue_imports WHERE id = ?', key);
    if (previous) {
      assert(previous.person_id === actor.id, 'Preview this import again.', 409);
      return { imported: previous.issue_count, repeated: true };
    }
    const read = rowReader(teamId, people(teamId));
    const results = rows.map((row, index) => {
      const result = { line: index + 2, title: typeof row.title === 'string' ? row.title.slice(0, 200) : '' };
      try {
        const values = read(row);
        check(values);
        return { ...result, values };
      } catch (error) {
        if (!error.status) throw error;
        return { ...result, error: error.message };
      }
    });
    const invalid = results.filter(row => row.error).length;
    if (preview) return { invalid, rows: results.map(({ values, ...row }) => row) };
    assert(!invalid, 'Some rows no longer match this team. Preview the file again.', 409);
    // New issues are listed newest first, so writing from the end keeps the order of the file.
    for (const { values } of results.toReversed()) insert(values);
    run('INSERT INTO issue_imports(id, person_id, issue_count, created_at) VALUES (?, ?, ?, ?)', key, actor.id, rows.length, now());
    return { imported: rows.length };
  });
}
