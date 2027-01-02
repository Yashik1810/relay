import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { collections, cycleDates, fetchWorkspace, loadWorkspace, nearestColor } from '../linear-import.mjs';

const childDocument = '6f1c2a34-5b6d-4e7f-8a90-b1c2d3e4f506';
const at = day => `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`;
const issue = (number, extra) => ({ id: `i${number}`, identifier: `ENG-${number}`, number, title: `Issue ${number}`, description: '', priority: 0, estimate: null, dueDate: null, createdAt: at(1), updatedAt: at(9),
  startedAt: null, completedAt: null, canceledAt: null, archivedAt: null, trashed: null, snoozedUntilAt: null, sortOrder: -number, subIssueSortOrder: null, labelIds: [], previousIdentifiers: [], team: { id: 't-eng' },
  state: { id: 's-todo' }, assignee: null, creator: { id: 'u-me' }, project: null, projectMilestone: null, cycle: null, parent: null, subscribers: [], ...extra });
const team = (id, key, extra) => ({ id, name: key, key, description: null, color: '#5e6ad2', visibility: 'public', timezone: 'Asia/Kolkata', retiredAt: null, archivedAt: null, triageEnabled: false, requirePriorityToLeaveTriage: false,
  issueEstimationType: 'notUsed', issueEstimationAllowZero: false, issueEstimationExtended: false, defaultIssueEstimate: 1, parent: null, defaultIssueState: null, members: [{ id: 'u-me' }, { id: 'u-asha' }], ...extra });
const state = (id, teamId, name, type, position) => ({ id, name, color: '#26b5ce', description: null, position, type, archivedAt: null, team: { id: teamId } });
const comment = (id, extra) => ({ id, body: `Comment ${id}`, createdAt: at(3), updatedAt: at(3), editedAt: null, archivedAt: null, issueId: null, parentId: null, user: { id: 'u-asha' }, externalUser: null, botActor: null, documentContent: null, ...extra });
const document = (id, extra) => ({ id, title: id, content: `# ${id}`, createdAt: at(2), updatedAt: at(2), archivedAt: null, trashed: null, creator: { id: 'u-asha' }, owner: null, project: null, initiative: null, team: null, issue: null, cycle: null, parentDocument: null, personalUser: null, ...extra });

const workspace = () => ({
  viewer: { id: 'u-me' }, organization: { id: 'o', name: 'Example' }, fetchedAt: at(20), truncated: [],
  users: [{ id: 'u-me', name: 'Me', active: true }, { id: 'u-asha', name: 'Asha Rao', active: true }, { id: 'u-gone', name: 'Gone', active: false }],
  teams: [team('t-eng', 'ENG', { issueEstimationType: 'linear', triageEnabled: true, defaultIssueState: { id: 's-todo' } }), team('t-pro', 'PRO', { parent: { id: 't-eng' } })],
  workflowStates: [state('s-done', 't-eng', 'Done', 'completed', 3), state('s-triage', 't-eng', 'Triage', 'triage', 0), state('s-todo', 't-eng', 'Todo', 'unstarted', 1),
    state('s-dup', 't-eng', 'Duplicate', 'duplicate', 5), state('p-back', 't-pro', 'Backlog', 'backlog', 0), state('p-triage', 't-pro', 'Triage', 'triage', 0)],
  projectStatuses: [{ id: 'ps-plan', name: 'planned', color: '#999999', position: 0, type: 'planned' }, { id: 'ps-pause', name: 'Paused', color: '#999999', position: 1, type: 'paused' }],
  projectLabels: [{ id: 'pg', name: 'Area', color: '#eb5757', isGroup: true, groupType: 'multiSelect', team: null, parent: null }, { id: 'pl', name: 'Web', color: '#eb5757', isGroup: false, team: null, parent: { id: 'pg' } }],
  projects: [{ id: 'pr-a', name: 'Launch', description: 'Short', content: 'Long text', color: '#f2c94c', priority: 2, startDate: '2026-11-01', targetDate: '2026-12-01', updatedAt: at(9), archivedAt: null, trashed: null, labelIds: ['pl'], sortOrder: 1,
    status: { id: 'ps-pause' }, lead: { id: 'u-asha' }, teams: [{ id: 't-eng' }], members: [{ id: 'u-asha' }], externalLinks: [{ id: 'x1', label: 'Brief', url: 'https://example.com/brief', sortOrder: 1 }, { id: 'x2', label: 'Bad', url: 'javascript:alert(1)', sortOrder: 2 }] },
  { id: 'pr-b', name: 'Next', description: '', content: null, color: '#999999', priority: 0, startDate: null, targetDate: null, updatedAt: at(9), archivedAt: null, trashed: null, labelIds: [], sortOrder: 2, status: { id: 'ps-plan' }, lead: null, teams: [{ id: 't-pro' }], members: [], externalLinks: [] }],
  projectMilestones: [{ id: 'm1', name: 'Beta', description: null, targetDate: '2026-11-20', sortOrder: 1, archivedAt: null, project: { id: 'pr-a' } }],
  projectUpdates: [{ id: 'pu', body: 'Going well', health: 'onTrack', createdAt: at(5), updatedAt: at(5), archivedAt: null, project: { id: 'pr-a' }, user: { id: 'u-gone' } }],
  projectRelations: [{ id: 'r', anchorType: 'end', relatedAnchorType: 'start', archivedAt: null, project: { id: 'pr-a' }, relatedProject: { id: 'pr-b' } }],
  cycles: [{ id: 'c2', number: 2, name: null, startsAt: '2026-11-15T18:30:00.000Z', endsAt: '2026-11-29T18:30:00.000Z', updatedAt: at(1), archivedAt: null, team: { id: 't-eng' } },
    { id: 'c1', number: 1, name: 'Kickoff', startsAt: '2026-11-01T18:30:00.000Z', endsAt: '2026-11-15T18:30:00.000Z', updatedAt: at(1), archivedAt: null, team: { id: 't-eng' } }],
  issueLabels: [{ id: 'g', name: 'Type', color: '#eb5757', isGroup: true, team: null, parent: null }, { id: 'l1', name: 'Bug', color: '#eb5757', isGroup: false, team: { id: 't-eng' }, parent: { id: 'g' } }],
  issues: [issue(1, { labelIds: ['l1', 'g'], assignee: { id: 'u-asha' }, project: { id: 'pr-a' }, projectMilestone: { id: 'm1' }, cycle: { id: 'c1' }, estimate: 3, priority: 1, state: { id: 's-done' }, completedAt: at(8), subscribers: [{ id: 'u-asha' }], previousIdentifiers: ['OLD-7'] }),
    issue(2, { parent: { id: 'i1' }, subIssueSortOrder: -3.5, archivedAt: at(9), creator: null }), issue(3, { state: { id: 's-dup' }, statusHistory: [{ stateId: 's-todo', at: at(1) }, { stateId: 's-deleted', at: at(2) }, { stateId: 's-done', at: at(3) }, { stateId: 's-dup', at: at(4) }] }), issue(4, { trashed: true, archivedAt: at(9) }),
    issue(9, { id: 'p1', identifier: 'PRO-9', team: { id: 't-pro' }, state: { id: 'p-back' }, project: { id: 'pr-a' } })],
  issueRelations: [{ id: 'ir1', type: 'related', archivedAt: null, issue: { id: 'i2' }, relatedIssue: { id: 'i1' } }, { id: 'ir2', type: 'blocks', archivedAt: null, issue: { id: 'i1' }, relatedIssue: { id: 'i2' } },
    { id: 'ir3', type: 'duplicate', archivedAt: null, issue: { id: 'i3' }, relatedIssue: { id: 'i1' } }, { id: 'ir4', type: 'blocks', archivedAt: null, issue: { id: 'i4' }, relatedIssue: { id: 'i1' } }],
  attachments: [{ id: 'a1', title: 'Pull request', url: 'https://example.com/pull/1', updatedAt: at(4), archivedAt: null, issue: { id: 'i1' } }],
  comments: [comment('k2', { issueId: 'i1', parentId: 'k1', createdAt: at(2) }), comment('k1', { issueId: 'i1' }), comment('k3', { issueId: 'i1', user: null, botActor: { name: 'GitHub' } }),
    comment('k4', { documentContent: { id: 'dc', document: { id: 'doc-a' } } }), comment('k5')],
  initiatives: [{ id: 'in1', name: 'Grow', description: 'Why', content: 'Body', status: 'Active', priority: 0, targetDate: null, createdAt: at(1), updatedAt: at(1), archivedAt: null, trashed: null, owner: { id: 'u-asha' }, creator: null, leadTeam: null, parentInitiative: null, links: [] }],
  initiativeToProjects: [{ id: 'ip', archivedAt: null, initiative: { id: 'in1' }, project: { id: 'pr-a' } }],
  initiativeUpdates: [{ id: 'iu', body: 'Risky', health: 'atRisk', createdAt: at(5), updatedAt: at(5), archivedAt: null, initiative: { id: 'in1' }, user: { id: 'u-asha' } }],
  customers: [{ id: 'cu1', name: 'Acme', domains: ['acme.example'], revenue: 900, size: 12, archivedAt: null, status: { name: 'Prospect' }, tier: { displayName: 'Gold' }, owner: { id: 'u-asha' } },
    { id: 'cu2', name: 'ACME', domains: [], revenue: null, size: null, archivedAt: null, status: { name: 'Active' }, tier: null, owner: null }],
  customerNeeds: [{ id: 'cn1', body: 'Exports', priority: 1, createdAt: at(4), updatedAt: at(4), archivedAt: null, customer: { id: 'cu1' }, issue: { id: 'i1' }, creator: null },
    { id: 'cn2', body: 'On a project', priority: 0, createdAt: at(4), updatedAt: at(4), archivedAt: null, customer: { id: 'cu1' }, issue: null, project: { id: 'pr-a' }, creator: null },
    { id: 'cn3', body: 'Nowhere', priority: 0, createdAt: at(4), updatedAt: at(4), archivedAt: null, customer: { id: 'cu1' }, issue: null, project: null, creator: null }],
  documents: [document(childDocument, { parentDocument: { id: 'doc-a' } }), document('doc-a', { project: { id: 'pr-a' } }), document('doc-c', { issue: { id: 'i1', team: { id: 't-eng' } } })],
});

test('cycles become whole days that never overlap, and colours map to Relay’s palette', () => {
  const cycles = [{ startsAt: '2026-03-08T08:00:00Z', endsAt: '2026-03-15T07:00:00Z' }, { startsAt: '2026-03-15T06:00:00Z', endsAt: '2026-03-22T07:00:00Z' }];
  assert.deepEqual(cycleDates(cycles, 'America/Los_Angeles').map(({ start, end }) => [start, end]), [['2026-03-08', '2026-03-14'], ['2026-03-15', '2026-03-21']]);
  assert.deepEqual(['#eb5757', '#f2c94c', '#4cb782', '#26b5ce', '#bb87fc', '#95a2b3'].map(hex => nearestColor(hex, ['gray', 'blue', 'purple', 'green', 'gold', 'rose'])), ['rose', 'gold', 'green', 'blue', 'purple', 'gray']);
  assert.equal(nearestColor('#eb5757', ['blue', 'green', 'gold']), 'gold');
});

test('fetching follows every page, waits when asked, and only sends queries', async () => {
  const sent = [];
  let limited = false;
  const waits = [];
  const request = async (url, { headers, body }) => {
    const { query, variables } = JSON.parse(body);
    sent.push([url, headers.Authorization, query]);
    if (!variables) return Response.json({ data: { viewer: { id: 'u' }, organization: { name: 'Example' } } });
    const name = collections.find(([collection]) => query.includes(`${collection}(first`) && query.trimStart().split('\n')[1].trim().startsWith(`${collection}(`))[0];
    if (name === 'issues' && variables.after && !limited) { limited = true; return Response.json({ errors: [{ message: 'slow down', extensions: { code: 'RATELIMITED' } }] }, { status: 400 }); }
    const more = name === 'issues' && !variables.after;
    const nodes = name === 'issues' ? [{ id: more ? 'a' : 'b', identifier: 'ENG-1', subscribers: { nodes: [{ id: 'u' }], pageInfo: { hasNextPage: more } } }] : [];
    return Response.json({ data: { [name]: { nodes, pageInfo: { hasNextPage: more, endCursor: 'next' } } } });
  };
  const result = await fetchWorkspace('secret', { request, wait: async ms => waits.push(ms) });
  assert.deepEqual(result.issues.map(row => [row.id, row.subscribers]), [['a', [{ id: 'u' }]], ['b', [{ id: 'u' }]]]);
  assert.deepEqual([waits, result.truncated], [[60_000], ['issues ENG-1: subscribers']]);
  assert.ok(sent.every(([url, key, query]) => url === 'https://api.linear.app/graphql' && key === 'secret' && !/mutation|subscription\s*[({]/.test(query)));
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  await assert.rejects(fetchWorkspace('bad', { request: async () => Response.json({ errors: [{ message: 'no' }] }, { status: 401 }) }), /did not accept that key/);
});

test('a Linear workspace loads into Relay, stays the same when loaded again, and opens in the app', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'relay-linear-'));
  const file = join(directory, 'workspace.sqlite');
  const child = spawn(process.execPath, ['server.mjs'], { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: file, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  t.after(async () => { child.kill(); await exited; await rm(directory, { recursive: true, force: true }); });
  const address = String((await once(child.stdout, 'data'))[0]).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  const one = (sql, ...values) => ({ ...db.prepare(sql).get(...values) });
  assert.throws(() => loadWorkspace(db, workspace()), /Set up the Relay workspace owner/);

  const password = 'a long enough test password';
  const setup = await fetch(`${address}/api/setup`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: address }, body: JSON.stringify({ name: 'Me', email: 'me@example.com', workspace: 'Example', password }) });
  assert.ok(setup.ok, await setup.text());
  const headers = { Cookie: setup.headers.get('set-cookie').split(';')[0] };
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'cycle_report%' AND name <> 'sessions'").all().map(row => row.name);
  const totals = () => Object.fromEntries(tables.map(name => [name, one(`SELECT count(*) AS n FROM "${name}"`).n]));

  const before = totals();
  loadWorkspace(db, workspace(), { dryRun: true });
  assert.deepEqual(totals(), before);
  const { imported, notes } = loadWorkspace(db, workspace());
  assert.deepEqual([imported.issues, imported.comments, imported['issue comments'], imported.documents, imported.people], [4, undefined, 3, 3, 3]);
  assert.equal(notes['issues in Linear’s trash, left out'], 1);
  assert.equal(notes['links Relay can’t open, left out'], 1);

  const owner = one("SELECT person_id AS id FROM workspace_members WHERE role = 'owner'").id;
  assert.deepEqual(one('SELECT identifier, status_id, priority, assignee_id, project_id, milestone_id, cycle_id, estimate, creator_id, created_at, updated_at FROM issues WHERE id = ?', 'i1'),
    { identifier: 'ENG-1', status_id: 's-done', priority: 1, assignee_id: 'u-asha', project_id: 'pr-a', milestone_id: 'm1', cycle_id: 'c1', estimate: 3, creator_id: owner, created_at: at(1), updated_at: at(9) });
  assert.deepEqual(one('SELECT completed_at FROM issue_resolution_times WHERE issue_id = ?', 'i1'), { completed_at: Date.parse(at(8)) });
  assert.deepEqual(one('SELECT count(*) AS n, min(occurred_at) AS time, max(completed) AS completed FROM issue_status_history WHERE issue_id = ?', 'i1'), { n: 1, time: Date.parse(at(8)), completed: 1 });
  assert.deepEqual(one("SELECT json_group_array(json_array(status_name, occurred_at, completed)) AS moves FROM (SELECT * FROM issue_status_history WHERE issue_id = 'i3' ORDER BY id)").moves,
    JSON.stringify([['Todo', Date.parse(at(1)), 0], ['Done', Date.parse(at(3)), 1], ['Duplicate', Date.parse(at(4)), 0]]));
  assert.deepEqual(one('SELECT parent_id, archived_at, sub_issue_position FROM issues WHERE id = ?', 'i2'), { parent_id: 'i1', archived_at: at(9), sub_issue_position: -3 });
  assert.deepEqual(one('SELECT duplicate_of_id FROM issues WHERE id = ?', 'i3'), { duplicate_of_id: 'i1' });
  assert.deepEqual(one('SELECT count(*) AS n, min(kind) AS kind, min(source_id) AS source FROM issue_relations WHERE target_id = ? OR source_id = ?', 'i1', 'i1'), { n: 1, kind: 'blocks', source: 'i1' });
  assert.deepEqual(one("SELECT name FROM labels WHERE id = 'l1'"), { name: 'Type: Bug' });
  assert.deepEqual(one("SELECT status, summary, description FROM projects WHERE id = 'pr-a'"), { status: 'ps-pause', summary: 'Short', description: 'Long text' });
  assert.deepEqual(one("SELECT status FROM projects WHERE id = 'pr-b'"), { status: 'Planned' });
  assert.deepEqual(one("SELECT start_date, end_date FROM cycles WHERE id = 'c1'"), { start_date: '2026-11-02', end_date: '2026-11-15' });
  assert.deepEqual(one("SELECT parent.body FROM activity AS reply JOIN activity AS parent ON parent.id = reply.reply_to_id WHERE reply.body = 'Comment k2'"), { body: 'Comment k1' });
  assert.deepEqual(one("SELECT person.name FROM activity JOIN people AS person ON person.id = actor_id WHERE body = 'Comment k3'"), { name: 'GitHub' });
  assert.deepEqual(one("SELECT sequence FROM teams WHERE id = 't-eng'"), { sequence: 4 });
  assert.equal(one("SELECT count(*) AS n FROM statuses WHERE team_id = 't-pro'").n, 1);
  assert.equal(one("SELECT count(*) AS n FROM accounts WHERE email LIKE '%@linear-import.invalid'").n, one('SELECT count(*) AS n FROM accounts').n - 1);

  assert.deepEqual(one("SELECT name, website, status, tier, revenue, size, owner_id, team_id FROM customer_accounts"),
    { name: 'Acme', website: 'https://acme.example/', status: 'prospect', tier: 'Gold', revenue: 900, size: 12, owner_id: 'u-asha', team_id: null });
  assert.deepEqual(one('SELECT count(*) AS n, min(issue_id) AS issue, min(project_id) AS project, max(important) AS important FROM customer_needs'), { n: 2, issue: 'i1', project: 'pr-a', important: 1 });
  assert.deepEqual([notes['customers with a name Relay already uses, left out'], notes['customer requests without an imported issue or project, left out']], [1, 1]);

  const loaded = totals();
  const changed = workspace();
  changed.issues[0].title = 'Renamed in Linear';
  changed.comments[1].body = 'Edited in Linear';
  loadWorkspace(db, changed);
  assert.deepEqual({ ...totals(), document_revisions: 0 }, { ...loaded, document_revisions: 0 });
  assert.equal(one("SELECT title FROM issues WHERE id = 'i1'").title, 'Renamed in Linear');
  assert.equal(one("SELECT count(*) AS n FROM activity WHERE body = 'Edited in Linear'").n, 1);

  const clash = workspace();
  clash.teams[0].id = 'another';
  assert.throws(() => loadWorkspace(db, clash), /different team using ENG/);
  assert.deepEqual({ ...totals(), document_revisions: 0 }, { ...loaded, document_revisions: 0 });

  const read = async path => { const response = await fetch(address + path, { headers }); assert.equal(response.status, 200, path); return response.json(); };
  const data = await read('/api/workspace');
  assert.ok(['ENG-1', 'ENG-3', 'PRO-9'].every(id => data.issues.some(entry => entry.identifier === id)));
  assert.ok(data.projects.some(project => project.id === 'pr-a') && data.initiatives.some(initiative => initiative.id === 'in1'));
  assert.ok(data.activity.some(entry => entry.issue_id === 'i1' && entry.body === 'Edited in Linear'));
  assert.equal((await read(`/api/documents/${childDocument}`)).body, `# ${childDocument}`);
});
