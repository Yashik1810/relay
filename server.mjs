import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { all, one, run, now, viewer, snapshot, transaction } from './db.mjs';

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
const issueFields = ['title', 'description', 'status_id', 'priority', 'assignee_id', 'project_id', 'cycle_id', 'parent_id', 'due_date'];
const fieldNames = ['title', 'description', 'status', 'priority', 'assignee', 'project', 'cycle', 'parent issue', 'due date'];

function assert(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

function string(value, limit, field, required = true) {
  assert(typeof value === 'string' && value.trim().length <= limit, `${field} must be at most ${limit} characters.`);
  assert(!required || value.trim(), `${field} is required.`);
  return value.trim();
}

function date(value, field) {
  if (value === null || value === '') return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value, `${field} must be a valid date.`);
  return value;
}

function event(issueId, body, kind = 'event') {
  run('INSERT INTO activity(issue_id, actor_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?)', issueId, viewer, kind, body, now());
}

function findIssue(id) {
  const issue = one('SELECT * FROM issues WHERE id = ? OR identifier = ?', id, id);
  assert(issue, 'Issue not found.', 404);
  return issue;
}

function activeIssue(id) {
  const issue = findIssue(id);
  assert(!issue.archived_at, 'Restore the issue before making changes.', 409);
  return issue;
}

function validateLabels(value) {
  assert(Array.isArray(value) && value.every(id => typeof id === 'string' && one('SELECT id FROM labels WHERE id = ?', id)), 'Choose valid labels.');
  return [...new Set(value)].sort();
}

function writeLabels(issueId, labels) {
  run('DELETE FROM issue_labels WHERE issue_id = ?', issueId);
  for (const label of labels) run('INSERT INTO issue_labels VALUES (?, ?)', issueId, label);
}

function issueValues(input, current) {
  const team = one('SELECT * FROM teams WHERE id = ?', current?.team_id || String(input.team_id ?? ''));
  assert(team, 'Choose a team.');
  const chosen = field => Object.hasOwn(input, field) ? input[field] : current?.[field];
  const title = string(chosen('title'), 200, 'Title');
  const description = string(chosen('description') ?? '', 20_000, 'Description', false);
  const defaultStatus = one("SELECT id FROM statuses WHERE team_id = ? AND category = 'backlog' ORDER BY position LIMIT 1", team.id);
  const status = String(chosen('status_id') ?? defaultStatus.id);
  const priority = chosen('priority') ?? 0;
  const assignee = chosen('assignee_id') || null;
  const project = chosen('project_id') || null;
  const cycle = chosen('cycle_id') || null;
  const parent = chosen('parent_id') || null;
  const due = date(chosen('due_date') ?? null, 'Due date');
  assert(one('SELECT id FROM statuses WHERE id = ? AND team_id = ?', status, team.id), 'Choose a status from this team.');
  assert(Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid priority.');
  assert(!assignee || typeof assignee === 'string' && one('SELECT id FROM people WHERE id = ?', assignee), 'Choose an assignee from this workspace.');
  assert(!project || typeof project === 'string' && one('SELECT project_id FROM project_teams WHERE project_id = ? AND team_id = ?', project, team.id), 'Choose a project that includes this team.');
  assert(!cycle || typeof cycle === 'string' && one('SELECT id FROM cycles WHERE id = ? AND team_id = ?', cycle, team.id), 'Choose a cycle from this team.');
  if (parent && parent !== current?.parent_id) {
    assert(typeof parent === 'string' && one('SELECT id FROM issues WHERE id = ? AND team_id = ? AND archived_at IS NULL', parent, team.id), 'Choose an active parent issue from this team.');
    const ancestors = all(`WITH RECURSIVE ancestors(id, parent_id) AS (
      SELECT id, parent_id FROM issues WHERE id = ?
      UNION SELECT issues.id, issues.parent_id FROM issues JOIN ancestors ON issues.id = ancestors.parent_id
    ) SELECT id FROM ancestors`, parent);
    assert(!ancestors.some(ancestor => ancestor.id === current?.id), 'An issue can’t be its own ancestor.');
  }
  return { team, fields: [title, description, status, priority, assignee, project, cycle, parent, due] };
}

function createIssue(input) {
  return transaction(() => {
    const { team, fields } = issueValues(input);
    const labels = validateLabels(input.label_ids ?? []);
    const { sequence } = one('UPDATE teams SET sequence = sequence + 1 WHERE id = ? RETURNING sequence', team.id);
    const id = randomUUID();
    const timestamp = now();
    run(`INSERT INTO issues(id, identifier, team_id, ${issueFields.join(', ')}, creator_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, `${team.code}-${sequence}`, team.id, ...fields, viewer, timestamp, timestamp);
    writeLabels(id, labels);
    event(id, 'created this issue');
    return findIssue(id);
  });
}

function editIssue(id, input) {
  return transaction(() => applyIssueEdit(activeIssue(id), input));
}

function applyIssueEdit(issue, input) {
  assert(!Object.hasOwn(input, 'team_id') || input.team_id === issue.team_id, 'Issue team changes are not supported.');
  const { fields } = issueValues(input, issue);
  const changed = issueFields.filter((field, index) => issue[field] !== fields[index]);
  const labels = Object.hasOwn(input, 'label_ids') ? validateLabels(input.label_ids) : null;
  const previousLabels = all('SELECT label_id FROM issue_labels WHERE issue_id = ? ORDER BY label_id', issue.id).map(row => row.label_id);
  const labelsChanged = labels && JSON.stringify(previousLabels) !== JSON.stringify(labels);
  if (!changed.length && !labelsChanged) return issue;
  run(`UPDATE issues SET ${issueFields.map(field => `${field} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...fields, now(), issue.id);
  if (labelsChanged) writeLabels(issue.id, labels);
  if (changed.includes('status_id')) {
    const next = one('SELECT name FROM statuses WHERE id = ?', fields[2]);
    event(issue.id, `moved this issue to ${next.name}`);
  }
  const properties = changed.filter(field => field !== 'status_id').map(field => fieldNames[issueFields.indexOf(field)]);
  if (labelsChanged) properties.push('labels');
  if (properties.length) event(issue.id, `updated ${new Intl.ListFormat('en').format(properties)}`);
  return findIssue(issue.id);
}

function archiveIssue(id, input) {
  assert(typeof input.archived === 'boolean', 'Specify whether to archive or restore the issue.');
  return transaction(() => setArchived(findIssue(id), input.archived));
}

function setArchived(issue, archived) {
  if (Boolean(issue.archived_at) === archived) return issue;
  run('UPDATE issues SET archived_at = ?, updated_at = ? WHERE id = ?', archived ? now() : null, now(), issue.id);
  event(issue.id, archived ? 'archived this issue' : 'restored this issue');
  return findIssue(issue.id);
}

function updateIssues({ ids, property, value }) {
  assert(Array.isArray(ids) && ids.length > 0 && ids.length <= 500 && ids.every(id => typeof id === 'string'), 'Select up to 500 issues.');
  assert(['status', 'priority', 'assignee_id', 'archived'].includes(property), 'Choose a supported issue property.');
  return transaction(() => {
    const resolved = ids.map(property === 'archived' ? findIssue : activeIssue);
    const issues = [...new Map(resolved.map(issue => [issue.id, issue])).values()];
    if (property === 'archived') assert(typeof value === 'boolean', 'Choose to archive or restore the selection.');
    for (const issue of issues) {
      if (property === 'archived') {
        setArchived(issue, value);
      } else if (property === 'status') {
        const status = typeof value === 'string' && one('SELECT id FROM statuses WHERE team_id = ? AND name = ?', issue.team_id, value);
        assert(status, `${issue.identifier} does not have that status.`);
        applyIssueEdit(issue, { status_id: status.id });
      } else {
        applyIssueEdit(issue, { [property]: value });
      }
    }
    return { count: issues.length };
  });
}

function comment(id, input) {
  const body = string(input.body, 5_000, 'Comment');
  return transaction(() => {
    const issue = activeIssue(id);
    event(issue.id, body, 'comment');
    run('UPDATE issues SET updated_at = ? WHERE id = ?', now(), issue.id);
    return findIssue(issue.id);
  });
}

function saveProject(input, id) {
  const name = string(input.name, 100, 'Name');
  const description = string(input.description ?? '', 5_000, 'Description', false);
  const teamIds = input.team_ids;
  const lead = input.lead_id || null;
  const status = input.status || 'Planned';
  const target = date(input.target_date ?? null, 'Target date');
  assert(Array.isArray(teamIds) && teamIds.length && teamIds.every(id => typeof id === 'string' && one('SELECT id FROM teams WHERE id = ?', id)), 'Choose at least one team.');
  assert(!lead || typeof lead === 'string' && one('SELECT id FROM people WHERE id = ?', lead), 'Choose a valid lead.');
  assert(['Planned', 'In progress', 'Done'].includes(status), 'Choose a valid project status.');
  return transaction(() => {
    const projectId = id || randomUUID();
    if (id) {
      assert(one('SELECT id FROM projects WHERE id = ?', id), 'Project not found.', 404);
      for (const { team_id: team } of all('SELECT team_id FROM project_teams WHERE project_id = ?', id)) {
        if (teamIds.includes(team)) continue;
        const linked = one('SELECT identifier FROM issues WHERE project_id = ? AND team_id = ? LIMIT 1', id, team);
        assert(!linked, linked && `Remove this project from ${linked.identifier} and the team’s other linked issues before removing the team.`, 409);
        run('DELETE FROM project_teams WHERE project_id = ? AND team_id = ?', id, team);
      }
      run('UPDATE projects SET name = ?, description = ?, status = ?, lead_id = ?, target_date = ? WHERE id = ?', name, description, status, lead, target, id);
    } else {
      run('INSERT INTO projects VALUES (?, ?, ?, ?, ?, ?, ?)', projectId, name, description, status, lead, target, 'green');
    }
    for (const team of new Set(teamIds)) run('INSERT OR IGNORE INTO project_teams VALUES (?, ?)', projectId, team);
    return { id: projectId };
  });
}

function saveCycle(input, id) {
  const name = string(input.name, 100, 'Name');
  const team = String(input.team_id ?? '');
  const start = date(input.start_date ?? null, 'Start date');
  const end = date(input.end_date ?? null, 'End date');
  assert(one('SELECT id FROM teams WHERE id = ?', team), 'Choose a team.');
  assert(start && end && start <= end, 'Choose a valid date range.');
  return transaction(() => {
    if (id) {
      const cycle = one('SELECT team_id FROM cycles WHERE id = ?', id);
      assert(cycle, 'Cycle not found.', 404);
      assert(cycle.team_id === team, 'Choose the existing team for this cycle.');
    }
    const cycleId = id || randomUUID();
    assert(!one('SELECT id FROM cycles WHERE id <> ? AND team_id = ? AND start_date <= ? AND end_date >= ?', cycleId, team, end, start), 'This cycle overlaps an existing cycle for the team.', 409);
    if (id) run('UPDATE cycles SET name = ?, start_date = ?, end_date = ? WHERE id = ?', name, start, end, id);
    else run('INSERT INTO cycles VALUES (?, ?, ?, ?, ?)', cycleId, team, name, start, end);
    return { id: cycleId };
  });
}

function saveView(input, id = randomUUID()) {
  const name = string(input.name, 60, 'Name');
  const { scope, layout, tab, filters } = input.config ?? {};
  const context = String(scope ?? '').split('/');
  const [kind, reference] = context;
  const validContext = context.length === 1 && ['issues', 'mine', 'archive'].includes(kind)
    || context.length === 2 && typeof reference === 'string' && (
      kind === 'team' && one('SELECT id FROM teams WHERE id = ?', reference)
      || kind === 'projects' && one('SELECT id FROM projects WHERE id = ?', reference)
      || kind === 'cycles' && one('SELECT id FROM cycles WHERE id = ?', reference)
    );
  assert(validContext && ['list', 'board'].includes(layout) && ['all', 'active', 'backlog', 'assigned', 'created'].includes(tab), 'Invalid view settings.');
  assert(filters && typeof filters === 'object' && !Array.isArray(filters), 'Invalid filters.');
  const allowed = ['query', 'status', 'priority', 'assignee', 'label', 'project', 'cycle', 'due', 'sort', 'group'];
  assert(Object.entries(filters).every(([key, value]) => allowed.includes(key) && typeof value === 'string' && value.length <= 160), 'Invalid filter values.');
  assert(!filters.group || ['status', 'assignee', 'priority', 'team', 'none'].includes(filters.group), 'Choose a valid grouping.');
  run('INSERT INTO views VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, config = excluded.config', id, name, JSON.stringify({ scope, layout, tab, filters }));
  return { id };
}

async function jsonBody(req) {
  assert(req.headers['content-type']?.split(';')[0] === 'application/json', 'Use an application/json request.', 415);
  assert(!req.headers.origin || req.headers.origin === `http://${req.headers.host}`, 'Origin is not allowed.', 403);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    assert(bytes <= 128 * 1024, 'Request is too large.', 413);
    chunks.push(chunk);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString()); } catch { assert(false, 'Invalid JSON.'); }
  assert(value && typeof value === 'object' && !Array.isArray(value), 'Expected an object.');
  return value;
}

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

const server = createServer(async (req, res) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const host = req.headers.host || '';
    assert(/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host), 'Use localhost to access this workspace.', 403);
    const path = new URL(req.url, 'http://localhost').pathname;
    const method = req.method;
    const asset = Object.hasOwn(assets, path) && assets[path];
    if (asset && ['GET', 'HEAD'].includes(method)) {
      const [file, type] = asset;
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      return res.end(method === 'HEAD' ? undefined : await readFile(new URL(`./public/${file}`, import.meta.url)));
    }
    if (method === 'GET' && path === '/api/workspace') return json(res, 200, snapshot());
    const issueRoute = path.match(/^\/api\/issues\/([a-z0-9-]+)(?:\/(activity|archive))?$/i);
    const viewRoute = path.match(/^\/api\/views\/([a-z0-9-]+)$/i);
    const planningRoute = path.match(/^\/api\/(projects|cycles)\/([a-z0-9-]+)$/i);
    if (method === 'POST' && path === '/api/issues') return json(res, 201, createIssue(await jsonBody(req)));
    if (method === 'PATCH' && path === '/api/issues/bulk') return json(res, 200, updateIssues(await jsonBody(req)));
    if (method === 'PATCH' && issueRoute && !issueRoute[2]) return json(res, 200, editIssue(issueRoute[1], await jsonBody(req)));
    if (method === 'PATCH' && issueRoute?.[2] === 'archive') return json(res, 200, archiveIssue(issueRoute[1], await jsonBody(req)));
    if (method === 'POST' && issueRoute?.[2] === 'activity') return json(res, 201, comment(issueRoute[1], await jsonBody(req)));
    if (method === 'POST' && path === '/api/projects') return json(res, 201, saveProject(await jsonBody(req)));
    if (method === 'POST' && path === '/api/cycles') return json(res, 201, saveCycle(await jsonBody(req)));
    if (method === 'PATCH' && planningRoute) {
      const save = planningRoute[1] === 'projects' ? saveProject : saveCycle;
      return json(res, 200, save(await jsonBody(req), planningRoute[2]));
    }
    if (method === 'POST' && path === '/api/views') return json(res, 201, saveView(await jsonBody(req)));
    if (method === 'PATCH' && viewRoute) {
      assert(one('SELECT id FROM views WHERE id = ?', viewRoute[1]), 'View not found.', 404);
      return json(res, 200, saveView(await jsonBody(req), viewRoute[1]));
    }
    if (method === 'DELETE' && viewRoute) {
      await jsonBody(req);
      return json(res, 200, { removed: Boolean(run('DELETE FROM views WHERE id = ?', viewRoute[1]).changes) });
    }
    json(res, 404, { error: 'Not found.' });
  } catch (error) {
    if (!error.status) console.error(error);
    if (res.headersSent) return res.destroy();
    json(res, error.status || 500, { error: error.status ? error.message : 'The workspace couldn’t complete the request.' });
  }
});

server.listen(Number(process.env.PORT || 4173), '127.0.0.1', () => {
  console.log(`Relay is running at http://127.0.0.1:${server.address().port}`);
});
