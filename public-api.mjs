import { all, one, transaction } from './db.mjs';
import { commentRecord, customerNeedRecord, customerRecord, issueRecord, personRecord, projectCommentRecord, projectRecord, projectVisible } from './api-records.mjs';
import { changeCustomerNeed, visibleCustomers } from './customers.mjs';
import { assert } from './validation.mjs';
import { openProject, projectDiscussion } from './project-comments.mjs';
import { projectTeamIds, visibleTeams } from './workspace.mjs';

const editable = ['title', 'description', 'status_id', 'priority', 'assignee_id', 'project_id', 'milestone_id', 'cycle_id', 'parent_id', 'due_date', 'estimate', 'label_ids'];
const statusTypes = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled'];

function only(input, fields) {
  const unknown = Object.keys(input).find(key => !fields.includes(key));
  assert(!unknown, `“${String(unknown).slice(0, 60)}” isn’t a field this request accepts. Use ${fields.join(', ')}.`);
}

function parameters(search, allowed) {
  for (const key of search.keys()) assert(allowed.includes(key), `“${key.slice(0, 60)}” isn’t a filter here. Use ${allowed.join(', ')}.`);
  const limit = Number(search.get('limit') ?? 50);
  assert(Number.isInteger(limit) && limit >= 1 && limit <= 100, 'Choose a limit from 1 to 100.');
  return { limit, value: name => search.get(name) || null };
}

function readCursor(value) {
  if (!value) return null;
  try {
    const cursor = JSON.parse(Buffer.from(value, 'base64url').toString());
    if (Array.isArray(cursor) && cursor.length === 2 && cursor.every(part => typeof part === 'string')) return cursor;
  } catch { /* Reported below. */ }
  return assert(false, 'Use the next_cursor value from the previous page.');
}

const nextCursor = (rows, limit) => rows.length > limit
  ? Buffer.from(JSON.stringify([rows[limit - 1].updated_at ?? '', rows[limit - 1].id])).toString('base64url') : null;

function listIssues(actor, teams, search, canSee) {
  const { limit, value } = parameters(search, ['team', 'status', 'status_type', 'assignee', 'project', 'label', 'query', 'updated_since', 'archived', 'limit', 'cursor']);
  const where = ['issue.deleted_at IS NULL', 'issue.team_id IN (SELECT value FROM json_each(?))'];
  const values = [];
  const filter = (condition, ...parameters) => { where.push(condition); values.push(...parameters); };
  const team = value('team') && teams.find(item => item.id === value('team') || item.code.toLowerCase() === value('team').toLowerCase());
  assert(!value('team') || team, 'Team not found.', 404);
  if (value('status')) filter('issue.status_id = ?', value('status'));
  if (value('status_type')) {
    assert(statusTypes.includes(value('status_type')), `Choose a status type: ${statusTypes.join(', ')}.`);
    filter('status.category = ?', value('status_type'));
  }
  if (value('assignee') === 'none') filter('issue.assignee_id IS NULL');
  else if (value('assignee')) filter('issue.assignee_id = ?', value('assignee') === 'me' ? actor.id : value('assignee'));
  if (value('project')) {
    assert(projectVisible(value('project'), canSee), 'Project not found.', 404);
    filter('issue.project_id = ?', value('project'));
  }
  if (value('label')) filter('EXISTS (SELECT 1 FROM issue_labels WHERE issue_id = issue.id AND label_id = ?)', value('label'));
  if (value('query')) filter('(instr(lower(issue.title), lower(?)) > 0 OR issue.identifier = ? COLLATE NOCASE)', value('query'), value('query'));
  if (value('updated_since')) {
    const since = Date.parse(value('updated_since'));
    assert(Number.isFinite(since), 'Send updated_since as a date and time such as 2026-01-31T09:00:00Z.');
    filter('issue.updated_at >= ?', new Date(since).toISOString());
  }
  const archived = value('archived') ?? 'false';
  assert(['true', 'false', 'all'].includes(archived), 'Send archived as true, false, or all.');
  if (archived !== 'all') filter(`issue.archived_at IS ${archived === 'true' ? 'NOT ' : ''}NULL`);
  const cursor = readCursor(value('cursor'));
  if (cursor) filter('(issue.updated_at, issue.id) < (?, ?)', ...cursor);
  const rows = all(`SELECT issue.* FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id
    WHERE ${where.join(' AND ')} ORDER BY issue.updated_at DESC, issue.id DESC LIMIT ?`,
  JSON.stringify(team ? [team.id] : teams.map(item => item.id)), ...values, limit + 1);
  return { data: rows.slice(0, limit).map(issue => issueRecord(issue, canSee)), next_cursor: nextCursor(rows, limit) };
}

function listProjects(teams, search, canSee) {
  const { limit, value } = parameters(search, ['archived', 'limit', 'cursor']);
  const archived = value('archived') ?? 'false';
  assert(['true', 'false', 'all'].includes(archived), 'Send archived as true, false, or all.');
  const cursor = readCursor(value('cursor')) ?? [null, null];
  const rows = all(`SELECT * FROM projects AS project WHERE deleted_at IS NULL ${archived === 'all' ? '' : `AND archived_at IS ${archived === 'true' ? 'NOT ' : ''}NULL`}
    AND EXISTS (SELECT 1 FROM project_teams WHERE project_id = project.id AND team_id IN (SELECT value FROM json_each(?)))
    AND (? IS NULL OR (COALESCE(updated_at, ''), id) < (?, ?)) ORDER BY COALESCE(updated_at, '') DESC, id DESC LIMIT ?`,
  JSON.stringify(teams.map(team => team.id)), cursor[0], ...cursor, limit + 1);
  return { data: rows.slice(0, limit).map(project => projectRecord(project, canSee)), next_cursor: nextCursor(rows, limit) };
}

// Changes run through the same functions as the app, so permissions, notifications, and automations match.
export function handlePublicApi({ actor, access }, method, path, search, input, issues) {
  assert(method === 'GET' || access === 'write', 'This API key can only read. Create one that can make changes.', 403);
  const teams = visibleTeams(actor);
  const ids = new Set(teams.map(team => team.id));
  const canSee = id => ids.has(id);
  const [, resource, id, child, extra] = path.match(/^\/api\/v1\/([a-z]+)(?:\/([A-Za-z0-9-]+)(?:\/([a-z]+)(\/.*)?)?)?$/) || [];
  const route = extra ? '' : `${method} ${resource}${id ? '/:id' : ''}${child ? `/${child}` : ''}`;
  const everything = rows => { parameters(search, []); return { data: rows }; };
  const issueResult = (issue, status = 200) => ({ status, body: { data: issueRecord(issue, canSee) }, teams: [issue.team_id] });
  const fields = () => ({ ...input, ...(input.parent_id ? { parent_id: issues.find(actor, String(input.parent_id)).id } : {}) });
  switch (route) {
    case 'GET me': return { body: { data: { ...personRecord(actor.id), role: actor.role, access } } };
    case 'GET teams': return { body: everything(teams.map(team => ({ id: team.id, key: team.code, name: team.name, private: team.visibility === 'private', retired: Boolean(team.retired_at),
      statuses: all('SELECT id, name, category AS type FROM statuses WHERE team_id = ? ORDER BY position', team.id) }))) };
    case 'GET users': return { body: everything(all(`SELECT person.id, person.name, member.role FROM active_workspace_members AS member
      JOIN people AS person ON person.id = member.person_id ORDER BY person.name`)) };
    case 'GET labels': return { body: everything(all('SELECT id, name, team_id FROM labels WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE')
      .filter(label => !label.team_id || canSee(label.team_id))) };
    case 'GET cycles': return { body: everything(all('SELECT id, name, team_id, start_date, end_date FROM cycles WHERE archived_at IS NULL ORDER BY start_date DESC')
      .filter(cycle => canSee(cycle.team_id))) };
    case 'GET projects': return { body: listProjects(teams, search, canSee) };
    case 'GET projects/:id': {
      assert(projectVisible(id, canSee), 'Project not found.', 404);
      return { body: { data: projectRecord(one('SELECT * FROM projects WHERE id = ?', id), canSee) } };
    }
    case 'GET projects/:id/comments': {
      assert(projectVisible(id, canSee), 'Project not found.', 404);
      return { body: everything(all('SELECT * FROM project_comments WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid', id).map(projectCommentRecord)) };
    }
    case 'POST projects/:id/comments': {
      only(input, ['body', 'reply_to_id']);
      const comment = projectDiscussion.change(actor, id, null, input);
      return { status: 201, body: { data: projectCommentRecord(one('SELECT * FROM project_comments WHERE id = ?', comment.id)) }, teams: projectTeamIds(id) };
    }
    case 'GET issues': return { body: listIssues(actor, teams, search, canSee) };
    case 'GET issues/:id': return { ...issueResult(issues.find(actor, id)), teams: [] };
    case 'POST issues': {
      only(input, ['team_id', ...editable]);
      const team = teams.find(item => item.id === input.team_id || item.code.toLowerCase() === String(input.team_id).toLowerCase());
      assert(team, 'Send team_id with a team’s ID or key.');
      return issueResult(issues.create(actor, { ...fields(), team_id: team.id }), 201);
    }
    case 'PATCH issues/:id': {
      only(input, [...editable, 'archived', 'if_updated_at']);
      assert(Object.keys(input).some(key => key !== 'if_updated_at'), 'Send at least one field to change.');
      if (!Object.hasOwn(input, 'archived')) return issueResult(issues.update(actor, id, fields()));
      assert(Object.keys(input).every(key => ['archived', 'if_updated_at'].includes(key)), 'Archive or restore an issue in a request of its own.');
      return issueResult(issues.archive(actor, id, input));
    }
    case 'DELETE issues/:id': {
      const issue = issues.find(actor, id);
      issues.remove(actor, issue.id, { deleted: true, if_updated_at: issue.updated_at });
      return { body: { data: { id: issue.id, deleted: true } }, teams: [issue.team_id] };
    }
    case 'GET issues/:id/comments': {
      const issue = issues.find(actor, id);
      return { body: everything(all("SELECT * FROM activity WHERE issue_id = ? AND kind = 'comment' AND deleted_at IS NULL ORDER BY id", issue.id).map(commentRecord)) };
    }
    case 'POST issues/:id/comments': {
      only(input, ['body', 'reply_to_id']);
      const { issue, activityId } = issues.comment(actor, id, input);
      return { status: 201, body: { data: commentRecord(one('SELECT * FROM activity WHERE id = ?', activityId)) }, teams: [issue.team_id] };
    }
    case 'GET customers': return { body: everything(visibleCustomers(actor).map(customerRecord)) };
    case 'GET issues/:id/requests':
    case 'GET projects/:id/requests': {
      assert(resource === 'issues' || projectVisible(id, canSee), 'Project not found.', 404);
      const item = resource === 'issues' ? issues.find(actor, id).id : id;
      const customers = new Set(actor.role === 'guest' ? [] : visibleCustomers(actor).map(customer => customer.id));
      return { body: everything(all(`SELECT * FROM customer_needs WHERE ${resource === 'issues' ? 'issue' : 'project'}_id = ? ORDER BY created_at, rowid`, item)
        .filter(need => customers.has(need.customer_id)).map(customerNeedRecord)) };
    }
    case 'POST issues/:id/requests':
    case 'POST projects/:id/requests': {
      only(input, ['customer_id', 'body', 'important']);
      return transaction(() => {
        const issue = resource === 'issues' && issues.active(actor, id);
        const created = issue ? changeCustomerNeed(actor, 'issue', issue, input) : changeCustomerNeed(actor, 'project', openProject(actor, id), input);
        return { status: 201, body: { data: customerNeedRecord(one('SELECT * FROM customer_needs WHERE id = ?', created)) }, teams: issue ? [issue.team_id] : projectTeamIds(id) };
      });
    }
    default: return assert(false, 'Not found. The API reference in API.md lists every address.', 404);
  }
}
