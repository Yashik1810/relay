import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, before, test } from 'node:test';

process.env.RELAY_DB = ':memory:';
process.env.PORT = '0';

const network = globalThis.fetch;
const minute = 60_000;
let address;
let server;
let db;
let failing = false;
let received = [];

async function receiver(url, options) {
  received.push({ url: String(url), headers: options.headers, raw: options.body, body: JSON.parse(options.body), redirect: options.redirect });
  return new Response(null, { status: failing ? 500 : 204 });
}

function session() {
  let cookie;
  return async (path, method = 'GET', body, expected = 200) => {
    const response = await network(address + path, { method, body: body && JSON.stringify(body),
      headers: { ...(body ? { 'Content-Type': 'application/json', Origin: address } : {}), ...(cookie ? { Cookie: cookie } : {}) } });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  };
}

const withKey = key => async (path, method = 'GET', body, expected = 200) => {
  const response = await network(`${address}/api/v1${path}`, { method, body: body && JSON.stringify(body),
    headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) } });
  const result = await response.json();
  assert.equal(response.status, expected, JSON.stringify(result));
  return result;
};

const owner = session();
const member = session();
let write;
let read;
const password = 'correct horse battery';
const deliver = time => server.maintainWebhooks(receiver, time);

before(async () => {
  const log = console.log;
  const listening = new Promise(resolve => { console.log = message => resolve(String(message).match(/http:\S+/)[0]); });
  globalThis.fetch = receiver;
  // The server's own timers would deliver webhooks between a test's steps.
  const { setInterval } = globalThis;
  globalThis.setInterval = () => ({ unref() {} });
  server = await import('../server.mjs');
  globalThis.setInterval = setInterval;
  ({ db } = await import('../db.mjs'));
  address = await listening;
  console.log = log;
  await owner('/api/setup', 'POST', { workspace: 'Test', name: 'Owner', email: 'owner@example.com', password });
  const { token } = await owner('/api/settings/invitations', 'POST', { email: 'member@example.com', role: 'member', team_ids: [] }, 201);
  await member('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  write = withKey((await owner('/api/api-keys', 'POST', { name: 'Writer', access: 'write' }, 201)).key);
  read = withKey((await owner('/api/api-keys', 'POST', { name: 'Reader', access: 'read' }, 201)).key);
});
// The imported server keeps listening, so end this file's process once its results are reported.
after(() => { setTimeout(() => process.exit(), 200).unref(); });

test('keys are required, limited, hidden and revocable', async () => {
  await withKey('relay_wrong')('/me', 'GET', undefined, 401);
  await withKey(`relay_${'a'.repeat(43)}`)('/me', 'GET', undefined, 401);
  await owner('/api/v1/me', 'GET', undefined, 401);
  assert.deepEqual((await read('/me')).data, { id: (await write('/me')).data.id, name: 'Owner', role: 'owner', access: 'read' });
  await read('/issues', 'POST', { team_id: 'PRD', title: 'No' }, 403);
  await read('/issues/PRD-11', 'DELETE', undefined, 403);
  await owner('/api/api-keys', 'POST', { name: 'Odd', access: 'admin' }, 400);
  const { key } = await member('/api/api-keys', 'POST', { name: 'Mine', access: 'write' }, 201);
  const [mine] = await member('/api/api-keys');
  assert.ok(!JSON.stringify(mine).includes(key));
  assert.ok(!db.prepare('SELECT * FROM api_keys').all().some(row => Object.values(row).includes(key)));
  assert.equal((await member('/api/api-keys')).length, 1);
  await member('/api/webhooks', 'GET', undefined, 403);
  const { keys } = await owner('/api/webhooks');
  await member(`/api/api-keys/${keys.find(item => item.name === 'Writer').id}`, 'DELETE', {}, 404);
  const memberApi = withKey(key);
  await memberApi('/me');
  const person = (await memberApi('/me')).data.id;
  db.prepare("UPDATE workspace_members SET role = 'guest' WHERE person_id = ?").run(person);
  await memberApi('/me', 'GET', undefined, 401);
  db.prepare("UPDATE workspace_members SET role = 'member' WHERE person_id = ?").run(person);
  await owner(`/api/api-keys/${mine.id}`, 'DELETE', {});
  await memberApi('/me', 'GET', undefined, 401);
});

test('issues can be created, changed, commented on, archived and deleted', async () => {
  const team = (await read('/teams')).data.find(item => item.key === 'PRD');
  const done = team.statuses.find(status => status.type === 'completed');
  const { data: label } = { data: (await read('/labels')).data[0] };
  const { data: issue } = await write('/issues', 'POST', { team_id: 'prd', title: 'From the API', priority: 2, label_ids: [label.id], parent_id: 'PRD-11' }, 201);
  assert.equal(issue.team.key, 'PRD');
  assert.equal(issue.parent.identifier, 'PRD-11');
  assert.deepEqual(issue.labels, [{ id: label.id, name: label.name }]);
  assert.equal(issue.url, `${address}/#issues?issue=${issue.identifier}`);
  const { data: changed } = await write(`/issues/${issue.identifier}`, 'PATCH', { status_id: done.id, parent_id: null, if_updated_at: issue.updated_at });
  assert.deepEqual([changed.status.type, changed.parent], ['completed', null]);
  await write(`/issues/${issue.id}`, 'PATCH', { title: 'Late', if_updated_at: issue.updated_at }, 409);
  assert.match((await write(`/issues/${issue.id}`, 'PATCH', { state: 'done' }, 400)).error, /“state” isn’t a field/);
  await write(`/issues/${issue.id}`, 'PATCH', {}, 400);
  await write('/issues', 'POST', { title: 'No team' }, 400);
  const { data: comment } = await write(`/issues/${issue.id}/comments`, 'POST', { body: 'Hello' }, 201);
  await write(`/issues/${issue.id}/comments`, 'POST', { body: 'Reply', reply_to_id: comment.id }, 201);
  assert.deepEqual((await read(`/issues/${issue.id}/comments`)).data.map(item => [item.body, item.reply_to_id, item.author.name]), [['Hello', null, 'Owner'], ['Reply', comment.id, 'Owner']]);
  assert.ok((await write(`/issues/${issue.id}`, 'PATCH', { archived: true })).data.archived_at);
  assert.equal((await read(`/issues?query=${issue.identifier}`)).data.length, 0);
  assert.equal((await read(`/issues?archived=true&query=${issue.identifier}`)).data.length, 1);
  await write(`/issues/${issue.id}`, 'PATCH', { archived: false });
  await write(`/issues/${issue.id}`, 'DELETE');
  await read(`/issues/${issue.id}`, 'GET', undefined, 404);
  await read('/nothing', 'GET', undefined, 404);
  await read('/issues/PRD-11/comments/extra', 'GET', undefined, 404);
});

test('project comments can be read and added', async () => {
  const project = (await read('/projects')).data[0];
  const { data: comment } = await write(`/projects/${project.id}/comments`, 'POST', { body: 'On track?' }, 201);
  const { data: reply } = await write(`/projects/${project.id}/comments`, 'POST', { body: 'Yes', reply_to_id: comment.id }, 201);
  assert.deepEqual([comment.project, reply.reply_to_id, comment.edited_at], [{ id: project.id, name: project.name }, comment.id, null]);
  assert.deepEqual((await read(`/projects/${project.id}/comments`)).data.map(item => item.body), ['On track?', 'Yes']);
  await write(`/projects/${project.id}/comments`, 'POST', { body: 'Hi', quote: 'x' }, 400);
  await write('/projects/missing/comments', 'POST', { body: 'Hi' }, 404);
});

test('lists are paged and filtered without gaps or repeats', async () => {
  const all = (await read('/issues?limit=100')).data;
  const seen = [];
  for (let cursor = ''; cursor !== null;) {
    const page = await read(`/issues?limit=3${cursor && `&cursor=${cursor}`}`);
    seen.push(...page.data.map(issue => issue.id));
    cursor = page.next_cursor;
  }
  assert.deepEqual(seen, all.map(issue => issue.id));
  assert.ok((await read('/issues?team=PLT')).data.every(issue => issue.team.key === 'PLT'));
  assert.ok((await read('/issues?status_type=started')).data.every(issue => issue.status.type === 'started'));
  assert.equal((await read('/issues?assignee=none')).data.length, all.filter(issue => !issue.assignee).length);
  assert.equal((await read('/issues?updated_since=2099-01-01T00:00:00Z')).data.length, 0);
  const projects = (await read('/projects')).data;
  const first = await read('/projects?limit=1');
  assert.deepEqual([...first.data, ...(await read(`/projects?cursor=${first.next_cursor}`)).data], projects);
  assert.deepEqual((await read(`/projects/${projects[0].id}`)).data, projects[0]);
  for (const query of ['limit=0', 'limit=500', 'cursor=x', 'status_type=x', 'updated_since=x', 'teams=PRD']) await read(`/issues?${query}`, 'GET', undefined, 400);
});

test('private teams stay hidden from keys and from workspace webhooks', async () => {
  const { key } = await member('/api/api-keys', 'POST', { name: 'Member', access: 'write' }, 201);
  const outsider = withKey(key);
  const all = await owner('/api/webhooks', 'POST', { name: 'All', url: 'https://hooks.test/all', resources: ['Issue', 'Comment'] }, 201);
  const only = await owner('/api/webhooks', 'POST', { name: 'Platform', url: 'https://hooks.test/platform', resources: ['Issue'], team_id: 'platform' }, 201);
  await owner('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  await deliver();
  received = [];
  assert.ok(!(await outsider('/teams')).data.some(team => team.key === 'PLT'));
  assert.ok(!(await outsider('/issues?limit=100')).data.some(issue => issue.team.key === 'PLT'));
  await outsider('/issues?team=PLT', 'GET', undefined, 404);
  await outsider('/issues/PLT-3', 'GET', undefined, 404);
  await outsider('/issues', 'POST', { team_id: 'PLT', title: 'No' }, 400);
  await write('/issues/PLT-3', 'PATCH', { title: 'Secret work' });
  await write('/issues/PLT-3/comments', 'POST', { body: 'Secret' }, 201);
  await deliver();
  assert.deepEqual(received.map(item => [item.url, item.body.data.title]), [['https://hooks.test/platform', 'Secret work']]);
  for (const hook of [all, only]) await owner(`/api/webhooks/${hook.id}`, 'DELETE', {});
});

test('webhooks are signed and describe each change once', async () => {
  for (const url of ['http://example.com/x', 'ftp://example.com', 'https://user:pass@example.com', 'nope']) await owner('/api/webhooks', 'POST', { name: 'Bad', url, resources: ['Issue'] }, 400);
  await owner('/api/webhooks', 'POST', { name: 'Bad', url: 'https://hooks.test', resources: [] }, 400);
  const { id, secret } = await owner('/api/webhooks', 'POST', { name: 'Hook', url: 'https://hooks.test/a', resources: ['Issue', 'Comment', 'Project'] }, 201);
  assert.ok(!JSON.stringify(await owner('/api/webhooks')).includes(secret));
  received = [];
  const labels = (await read('/labels')).data.slice(0, 2).map(label => label.id).sort();
  const { data: issue } = await write('/issues', 'POST', { team_id: 'PRD', title: 'Watched', label_ids: [labels[0]] }, 201);
  await deliver();
  assert.equal(received.length, 1);
  const [{ headers, raw, body, redirect }] = received;
  assert.equal(headers['Relay-Signature'], createHmac('sha256', secret).update(raw).digest('hex'));
  assert.equal(redirect, 'manual');
  assert.deepEqual([body.action, body.type, body.actor.name, body.webhook_id], ['create', 'Issue', 'Owner', id]);
  assert.deepEqual(body.data, (await read(`/issues/${issue.id}`)).data);
  assert.ok(Math.abs(Date.now() - body.webhook_timestamp) < minute);

  received = [];
  await write(`/issues/${issue.id}`, 'PATCH', { title: 'Renamed', label_ids: labels });
  await write(`/issues/${issue.id}`, 'PATCH', { priority: 1 });
  await deliver();
  assert.deepEqual(received.map(item => item.body.updated_from), [{ title: 'Watched', priority: 0, label_ids: [labels[0]] }]);
  received = [];
  await write(`/issues/${issue.id}`, 'PATCH', { title: 'Renamed' });
  await write(`/issues/${issue.id}`, 'PATCH', { priority: 2 });
  await write(`/issues/${issue.id}`, 'PATCH', { priority: 1 });
  await deliver();
  assert.equal(received.length, 0, 'a change that was undone is not sent');
  await write(`/issues/${issue.id}/comments`, 'POST', { body: 'Hi' }, 201);
  await write(`/issues/${issue.id}`, 'DELETE');
  await owner('/api/projects', 'POST', { name: 'Launch', team_ids: ['studio'] }, 201);
  await deliver();
  assert.deepEqual(received.map(item => `${item.body.type} ${item.body.action}`).sort(), ['Issue remove', 'Project create'], 'a comment on a deleted issue is not sent');
  received = [];
  const { data: thread } = await write('/issues/PRD-11/comments', 'POST', { body: 'Settled?' }, 201);
  await deliver();
  received = [];
  await owner(`/api/issues/PRD-11/comments/${thread.id}/resolution`, 'PATCH', { resolved: true });
  await deliver();
  assert.deepEqual(received.map(item => [item.body.type, item.body.action, item.body.updated_from, item.body.data.resolved_by.name]), [['Comment', 'update', { resolved_at: null }, 'Owner']]);
  received = [];
  db.prepare("UPDATE issues SET title = 'Automatic' WHERE identifier = 'PRD-11'").run();
  await deliver();
  assert.deepEqual([received[0].body.actor, received[0].body.data.title], [null, 'Automatic']);
  await owner(`/api/webhooks/${id}`, 'DELETE', {});
});

test('failed deliveries are retried on schedule, then the webhook stops until it is turned on', async () => {
  const { id } = await owner('/api/webhooks', 'POST', { name: 'Flaky', url: 'https://hooks.test/flaky', resources: ['Issue'] }, 201);
  const hook = async () => (await owner('/api/webhooks')).webhooks.find(item => item.id === id);
  failing = true;
  received = [];
  await write('/issues/PRD-12', 'PATCH', { title: 'First' });
  const start = Date.now() + 1_000;
  await deliver(start);
  await deliver(start + 30_000);
  assert.equal(received.length, 1);
  await deliver(start + minute);
  await deliver(start + 61 * minute);
  assert.deepEqual([(await hook()).enabled, received.length], [1, 3]);
  await deliver(start + 61 * minute + 6 * 60 * minute);
  assert.equal(new Set(received.map(item => item.headers['Relay-Delivery'])).size, 1);
  assert.equal(received.length, 4);
  let state = await hook();
  assert.deepEqual([state.enabled, state.stopped, state.deliveries[0].status, state.deliveries[0].error], [0, 1, 'failed', 'The address answered with 500.']);
  await write('/issues/PRD-12', 'PATCH', { title: 'While off' });
  failing = false;
  await owner(`/api/webhooks/${id}`, 'PATCH', { name: 'Flaky', url: 'https://hooks.test/flaky', resources: ['Issue'], enabled: true, version: 1 }, 409);
  await owner(`/api/webhooks/${id}`, 'PATCH', { name: 'Flaky', url: 'https://hooks.test/flaky', resources: ['Issue'], enabled: true, version: state.version });
  received = [];
  await deliver();
  assert.equal(received.length, 0);
  assert.deepEqual(await owner(`/api/webhooks/${id}/test`, 'POST', {}), { delivered: true, error: null });
  assert.equal(received[0].body.type, 'Webhook');
  state = await hook();
  assert.equal(state.stopped, 0);
  await owner(`/api/webhooks/${id}/secret`, 'POST', {});
  const { events } = await owner('/api/settings/audit');
  assert.ok(['webhook_created', 'webhook_changed'].every(action => events.some(event => event.action === action)));
});

test('customers and their requests are available to members through the API', async () => {
  const customer = await owner('/api/customer-accounts/workspace', 'POST', { name: 'Acme', tier: 'Gold' }, 201);
  const { data: issue } = await write('/issues', 'POST', { team_id: 'studio', title: 'Customer export' }, 201);
  const { data: listed } = await read('/customers');
  assert.deepEqual(listed.map(item => [item.id, item.name, item.tier, item.status]), [[customer.id, 'Acme', 'Gold', 'active']]);
  const { data: request } = await write(`/issues/${issue.identifier}/requests`, 'POST', { customer_id: customer.id, body: 'Weekly', important: true }, 201);
  assert.deepEqual([request.customer, request.body, request.important], [{ id: customer.id, name: 'Acme' }, 'Weekly', true]);
  assert.deepEqual((await read(`/issues/${issue.id}/requests`)).data, [request]);
  await read(`/issues/${issue.id}/requests`, 'POST', { customer_id: customer.id }, 403);
  await write(`/issues/${issue.id}/requests`, 'POST', { customer_id: customer.id, extra: 1 }, 400);
  const project = await owner('/api/projects', 'POST', { name: 'Customer exports', team_ids: ['studio'] }, 201);
  const { data: onProject } = await write(`/projects/${project.id}/requests`, 'POST', { customer_id: customer.id, body: 'Whole project' }, 201);
  assert.deepEqual((await read(`/projects/${project.id}/requests`)).data, [onProject]);
  await read('/projects/missing/requests', 'GET', undefined, 404);
});
