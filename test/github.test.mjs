import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.RELAY_DB = ':memory:';
process.env.PORT = '0';
delete process.env.RELAY_GITHUB_TOKEN;

const day = '2026-01-01T00:00:00Z';
const hour = 3_600_000;
const network = globalThis.fetch;
let pulls = [];
let failure = null;
let etag = null;
let requests = [];
let address;
let cookie;
let server;
let clock = Date.now();

async function fakeGitHub(url, options) {
  const { pathname, searchParams } = new URL(url);
  requests.push({ path: pathname, headers: options.headers });
  if (failure) return new Response('{}', failure);
  if (pathname === '/repos/acme/app') return Response.json({ full_name: 'Acme/app' });
  if (etag && options.headers['If-None-Match'] === etag) return new Response(null, { status: 304 });
  if (pathname !== '/repos/Acme/app/pulls') return new Response('{}', { status: 404 });
  const size = Number(searchParams.get('per_page'));
  const start = (Number(searchParams.get('page')) - 1) * size;
  return Response.json(pulls.toSorted((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)).slice(start, start + size), { headers: etag ? { ETag: etag } : {} });
}

function pull(number, values = {}) {
  pulls = pulls.filter(item => item.number !== number);
  clock += 1_000;
  pulls.push({ number, title: `Change ${number}`, body: null, head: { ref: `branch-${number}` }, user: { login: 'dev' }, state: 'open', draft: false,
    merged_at: null, updated_at: new Date(clock).toISOString(), ...values });
}
const merged = (values = {}) => ({ state: 'closed', merged_at: new Date(clock + 1_000).toISOString(), ...values });

async function api(path, method = 'GET', body, expected = 200) {
  const response = await network(address + path, { method, body: body && JSON.stringify(body),
    headers: { ...(body ? { 'Content-Type': 'application/json', Origin: address } : {}), ...(cookie ? { Cookie: cookie } : {}) } });
  cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  return result;
}

let checkTime = Date.now();
const sync = () => server.maintainRepositories(fakeGitHub, checkTime += 24 * hour);
const statusOf = async id => {
  const state = await api('/api/workspace');
  return state.statuses.find(status => status.id === state.issues.find(issue => issue.id === id).status_id).name;
};
const newIssue = (title, values = {}) => api('/api/issues', 'POST', { title, team_id: 'studio', ...values }, 201);

before(async () => {
  const log = console.log;
  const listening = new Promise(resolve => { console.log = message => resolve(String(message).match(/http:\S+/)[0]); });
  server = await import('../server.mjs');
  address = await listening;
  console.log = log;
  globalThis.fetch = (url, options) => String(url).startsWith('https://api.github.com/') ? fakeGitHub(url, options) : network(url, options);
  await api('/api/setup', 'POST', { workspace: 'Test', name: 'Owner', email: 'owner@example.com', password: 'correct horse battery' });
});
// The imported server keeps listening, so end this file's process once its results are reported.
after(() => { setTimeout(() => process.exit(), 200).unref(); });

test('issue IDs are read from branches, titles and magic words', async () => {
  const { issueReferences } = await import('../github.mjs');
  const read = (title, body = '', branch = 'main') => Object.fromEntries(issueReferences({ title, body, branch }));
  assert.deepEqual(read('Tidy', '', 'dev/eng-12-tidy-up'), { 'ENG-12': true });
  assert.deepEqual(read('ENG-1: Tidy', 'Mentions ENG-2 only.'), { 'ENG-1': true });
  assert.deepEqual(read('Tidy', 'Fixes ENG-1, ENG-2 and DES-3. Part of ENG-4'), { 'ENG-1': true, 'ENG-2': true, 'DES-3': true, 'ENG-4': false });
  assert.deepEqual(read('Tidy', 'part of ENG-12', 'eng-12-tidy'), { 'ENG-12': false });
  assert.deepEqual(read('Tidy', '<!-- Fixes ENG-1 --> Closes [ENG-2](https://linear.app/acme/issue/ENG-2/x)\nresolves https://linear.app/acme/issue/ENG-3/some-title'), { 'ENG-2': true, 'ENG-3': true });
  assert.deepEqual(read('Prefixes ENG', 'prefix ENG-1 and suffixes ENG-2'), {});
});

test('issue ID matching stays fast on hostile descriptions', async () => {
  const { issueReferences } = await import('../github.mjs');
  const started = performance.now();
  for (const piece of ['<!--', 'fixes ', 'fixes ENG-1 ,', '[a-1](', 'a-1 ', ' ']) issueReferences({ title: '', branch: '', body: piece.repeat(65_000 / piece.length) });
  assert.ok(performance.now() - started < 500);
});

test('a merged pull request moves its issue and history does not', async () => {
  const [old, active, partial, shared, parked] = await Promise.all(['Old', 'Active', 'Partial', 'Shared', 'Parked'].map(title => newIssue(title)));
  pull(1, { title: `${old.identifier} old work`, state: 'closed', merged_at: day, updated_at: day });
  pull(2, { title: 'Active work', head: { ref: `dev/${active.identifier.toLowerCase()}-active` } });
  await api('/api/github/repositories', 'POST', { repository: 'not a repository' }, 400);
  await api('/api/github/repositories', 'POST', { repository: '../user' }, 400);
  await api('/api/github/repositories', 'POST', { repository: 'acme/missing' }, 404);
  const { linked } = await api('/api/github/repositories', 'POST', { repository: 'https://github.com/acme/app.git' }, 201);
  assert.equal(linked, 2);
  await api('/api/github/repositories', 'POST', { repository: 'acme/app' }, 409);
  assert.equal(await statusOf(old.id), 'Backlog', 'pull requests merged before connecting change nothing');

  pull(2, merged({ title: 'Active work', head: { ref: `dev/${active.identifier.toLowerCase()}-active` } }));
  pull(3, merged({ body: `Part of ${partial.identifier}` }));
  pull(4, merged({ body: `Fixes ${shared.identifier}` }));
  pull(5, { body: `Refs ${shared.identifier}` });
  pull(6, { state: 'closed', body: `Fixes ${parked.identifier}` });
  pull(1, { title: `${old.identifier} old work`, state: 'closed', merged_at: day });
  assert.deepEqual(await sync(), ['studio']);
  assert.equal(await statusOf(active.id), 'Done');
  assert.equal(await statusOf(old.id), 'Backlog', 'a new comment on an old merge changes nothing');
  assert.equal(await statusOf(partial.id), 'Backlog');
  assert.equal(await statusOf(parked.id), 'Backlog', 'closing without merging changes nothing');
  assert.equal(await statusOf(shared.id), 'Backlog', 'another pull request is still open');
  let state = await api('/api/workspace');
  assert.ok(state.activity.some(entry => entry.issue_id === active.id && entry.body === 'automatically moved this issue to Done after Acme/app#2 was merged'));
  assert.deepEqual(state.pullRequests.filter(link => link.issue_id === active.id).map(({ url, state: status, closes }) => ({ url, status, closes })),
    [{ url: 'https://github.com/Acme/app/pull/2', status: 'merged', closes: 1 }]);

  pull(5, merged({ body: `Refs ${shared.identifier}` }));
  await sync();
  assert.equal(await statusOf(shared.id), 'Done', 'the last pull request releases the earlier merge');

  const backlog = state.statuses.find(status => status.team_id === 'studio' && status.name === 'Backlog').id;
  await api(`/api/issues/${shared.id}`, 'PATCH', { status_id: backlog });
  pull(4, merged({ body: `Fixes ${shared.identifier}`, title: 'Renamed' }));
  pull(7, merged({ body: `Refs ${shared.identifier}` }));
  await sync();
  assert.equal(await statusOf(shared.id), 'Backlog', 'a reopened issue stays open');
  state = await api('/api/workspace');
  assert.ok(state.pullRequests.some(link => link.title === 'Renamed'));
});

test('team rules, removed links and attached addresses are respected', async () => {
  const state = await api('/api/workspace');
  const find = name => state.statuses.find(status => status.team_id === 'studio' && status.name === name).id;
  const [opened, off, unlinked, attached] = await Promise.all(['Opened', 'Off', 'Unlinked', 'Attached'].map(title => newIssue(title)));
  const url = '/api/settings/teams/studio/issue-rules';
  const { version, pr_merge: merges } = await api(url);
  assert.equal(merges, 1);
  await api(url, 'PATCH', { pr_open_status_id: find('Done'), version }, 400);
  let rule = await api(url, 'PATCH', { pr_open_status_id: find('In progress'), version });
  pull(10, { title: opened.identifier });
  pull(11, { body: `Fixes ${unlinked.identifier}` });
  await sync();
  assert.equal(await statusOf(opened.id), 'In progress');
  pull(11, merged({ body: 'No issue any more' }));
  await api(`/api/issues/${attached.id}/resources`, 'POST', { url: 'https://github.com/acme/app/pull/12/files' }, 201);
  pull(12, merged());
  await sync();
  assert.equal(await statusOf(unlinked.id), 'In progress');
  assert.ok(!(await api('/api/workspace')).pullRequests.some(link => link.number === 11));
  assert.equal(await statusOf(attached.id), 'Done');
  rule = await api(url, 'PATCH', { pr_merge: false, version: rule.version });
  pull(13, merged({ title: off.identifier }));
  await sync();
  assert.equal(await statusOf(off.id), 'Backlog');
  await api(url, 'PATCH', { pr_merge: true, version: rule.version });
});

test('long gaps are read page by page and unchanged lists are skipped', async () => {
  const issues = [];
  for (let index = 0; index < 70; index += 1) {
    issues.push(await newIssue(`Batch ${index}`));
    pull(100 + index, merged({ title: issues[index].identifier }));
  }
  etag = '"first"';
  requests = [];
  await sync();
  assert.equal(requests.length, 3);
  assert.equal(await statusOf(issues[0].id), 'Done');
  assert.equal(await statusOf(issues[69].id), 'Done');
  requests = [];
  assert.deepEqual(await sync(), []);
  assert.equal(requests.length, 1);
  etag = null;
});

test('an issue in Triage stays there and says why', async () => {
  const issue = await newIssue('Needs review');
  const { db } = await import('../db.mjs');
  db.exec("INSERT INTO statuses(id, team_id, name, category, color, position) VALUES ('triage-test', 'studio', 'Triage', 'triage', 'gray', -1)");
  db.prepare("UPDATE issues SET status_id = 'triage-test' WHERE id = ?").run(issue.id);
  pull(30, merged({ title: issue.identifier }));
  await sync();
  assert.equal(await statusOf(issue.id), 'Triage');
  const { activity } = await api('/api/workspace');
  assert.ok(activity.some(entry => entry.issue_id === issue.id
    && entry.body === 'couldn’t move this issue after Acme/app#30 was merged. Accept or decline this issue from triage to change its status.'));
});

test('failures are shown, retried and cleared, and disconnecting removes links', async () => {
  const github = async () => (await api('/api/workspace')).github;
  failure = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil((Date.now() + hour / 2) / 1000)) } };
  await sync();
  assert.match((await github()).repositories[0].error, /request limit/);
  failure = null;
  const issue = await newIssue('Recovered');
  pull(20, merged({ title: issue.identifier }));
  await sync();
  assert.equal(await statusOf(issue.id), 'Done');
  assert.equal((await github()).repositories[0].error, null);
  assert.ok(requests.every(request => !request.headers.Authorization));
  requests = [];
  await server.maintainRepositories(fakeGitHub, Date.now());
  assert.equal(requests.length, 0, 'checks without a token are spaced out');
  const [{ id }] = (await github()).repositories;
  await api(`/api/github/repositories/${id}`, 'DELETE', {});
  const state = await api('/api/workspace');
  assert.deepEqual([state.pullRequests, state.github.repositories], [[], []]);
  assert.equal(await statusOf(issue.id), 'Done');
});
