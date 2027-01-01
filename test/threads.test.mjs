import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.RELAY_DB = ':memory:';
process.env.PORT = '0';

let address;
let db;
const password = 'correct horse battery';

function session() {
  let cookie;
  return async (path, method = 'GET', body, expected = method === 'POST' ? 201 : 200) => {
    const response = await fetch(address + path, { method, body: body && JSON.stringify(body),
      headers: { ...(body ? { 'Content-Type': 'application/json', Origin: address } : {}), ...(cookie ? { Cookie: cookie } : {}) } });
    cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  };
}

const owner = session();
const member = session();
let ownerId;
let memberId;

before(async () => {
  const log = console.log;
  const listening = new Promise(resolve => { console.log = message => resolve(String(message).match(/http:\S+/)[0]); });
  await import('../server.mjs');
  ({ db } = await import('../db.mjs'));
  address = await listening;
  console.log = log;
  await owner('/api/setup', 'POST', { workspace: 'Test', name: 'Owner', email: 'owner@example.com', password }, 200);
  const { token } = await owner('/api/settings/invitations', 'POST', { email: 'member@example.com', role: 'member', team_ids: [] });
  await member('/api/invitations/accept', 'POST', { token, name: 'Member', password }, 200);
  [ownerId, memberId] = await Promise.all([owner, member].map(async person => (await person('/api/workspace')).viewer));
});
// The imported server keeps listening, so end this file's process once its results are reported.
after(() => { setTimeout(() => process.exit(), 200).unref(); });

test('issue threads can be resolved, show the reply that settled them, and reopen', async () => {
  const issue = await owner('/api/issues', 'POST', { team_id: 'studio', title: 'Threads', description: 'Ship the export on Friday.' });
  const path = `/api/issues/${issue.id}`;
  const post = async (person, body) => (await person(`${path}/activity`, 'POST', body)).activity_id;
  const entry = async id => (await member('/api/workspace')).activity.find(item => item.id === id);
  const root = await post(owner, { body: 'Which export?', quote: ' the export ', quote_before: 'Ship ' });
  assert.deepEqual([(await entry(root)).quote, (await entry(root)).quote_before], ['the export', 'Ship ']);
  const reply = await post(member, { body: 'The CSV one.', reply_to_id: root });
  await owner(`${path}/activity`, 'POST', { body: 'No', reply_to_id: root, quote: 'Ship' }, 400);
  await owner(`${path}/activity`, 'POST', { body: 'No', quote: 'x'.repeat(1001) }, 400);
  await owner(`${path}/activity`, 'POST', { body: 'No', quote: 'Ship', quote_before: 'x'.repeat(41) }, 400);

  await member(`${path}/comments/${reply}/resolution`, 'PATCH', { resolved: true });
  let state = await entry(root);
  assert.ok(state.resolved_at);
  assert.deepEqual([state.resolved_by_id, state.resolution_id], [memberId, reply]);
  await owner(`${path}/comments/${root}/resolution`, 'PATCH', { resolved: 'yes' }, 400);
  await member(`${path}/comments/${reply}`, 'DELETE', { revision: 1 });
  state = await entry(root);
  assert.ok(state.resolved_at, 'the thread stays resolved when its answer is deleted');
  assert.equal(state.resolution_id, null);

  const followUp = await post(member, { body: 'Actually, both.', reply_to_id: root });
  assert.deepEqual([(await entry(root)).resolved_at, (await entry(root)).resolved_by_id], [null, null]);
  await owner(`${path}/comments/${root}/resolution`, 'PATCH', { resolved: true });
  await owner(`${path}/comments/${root}/resolution`, 'PATCH', { resolved: false });
  assert.equal((await entry(root)).resolved_at, null);

  await owner(`${path}/comments/${root}`, 'DELETE', { revision: 1 });
  state = await entry(root);
  assert.deepEqual([state.body, state.quote, state.quote_before], ['', null, null]);
  await member(`${path}/comments/${followUp}/resolution`, 'PATCH', { resolved: true });
  await owner(`/api/issues/PLT-7/comments/${root}/resolution`, 'PATCH', { resolved: true }, 404);
  await owner(`${path}/archive`, 'PATCH', { archived: true });
  await owner(`${path}/comments/${root}/resolution`, 'PATCH', { resolved: false }, 409);
});

test('document comments have replies, resolutions and Inbox notices', async () => {
  const { id } = await owner('/api/documents', 'POST', { title: 'Plan', body: 'Launch in May. Launch quietly.', scope_kind: 'team', scope_id: 'studio', audience: 'scope' });
  const path = `/api/documents/${id}`;
  const post = async (person, body) => (await person(`${path}/comments`, 'POST', body)).id;
  const comments = async () => (await member(path)).comments;
  const find = async comment => (await comments()).find(item => item.id === comment);
  const notices = async person => (await person('/api/workspace')).inbox.filter(notice => notice.document_id === id).map(notice => [notice.kind, notice.comment_id]);
  const root = await post(owner, { body: 'Why quietly?', quote: 'Launch', quote_before: 'Launch in May. ' });
  const reply = await post(member, { body: 'Capacity.', reply_to_id: root });
  assert.deepEqual(await notices(owner), [['document_reply', reply]]);
  assert.deepEqual(await notices(member), []);
  await member(`${path}/comments`, 'POST', { body: 'Nested', reply_to_id: reply }, 400);
  await member(`${path}/comments`, 'POST', { body: 'Lost', reply_to_id: '00000000-0000-4000-8000-000000000000' }, 404);
  const mention = await post(owner, { body: `[@Member](#person/${memberId}) thanks`, reply_to_id: root });
  assert.deepEqual(await notices(member), [['document_comment_mention', mention]], 'a mention in a reply sends one notice');

  await owner(`${path}/comments/${reply}/resolution`, 'PATCH', { resolved: true });
  assert.deepEqual([(await find(root)).resolved_by_id, (await find(root)).resolution_id], [ownerId, reply]);
  const second = await post(member, { body: 'One more thing', reply_to_id: root });
  assert.equal((await find(root)).resolved_at, null);

  await owner(`${path}/comments/${root}`, 'DELETE', { version: 1 });
  assert.deepEqual([(await find(root)).body, (await find(root)).quote, (await comments()).length], ['', null, 4]);
  await owner(`${path}/comments/${root}`, 'PATCH', { version: 2, body: 'Back' }, 404);
  await owner(`${path}/comments/${root}/reaction`, 'PATCH', { emoji: '🎉', active: true }, 404);
  await member(`${path}/comments/${reply}`, 'DELETE', { version: 1 });
  await member(`${path}/comments/${second}`, 'DELETE', { version: 1 });
  await owner(`${path}/comments/${mention}`, 'DELETE', { version: 1 });
  assert.deepEqual(await comments(), [], 'a deleted comment goes once nothing depends on it');
  assert.deepEqual(await notices(owner), []);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);

  const hidden = (await owner('/api/documents', 'POST', { title: 'Private', body: 'Secret', scope_kind: 'workspace', audience: 'private' })).id;
  const secret = (await owner(`/api/documents/${hidden}/comments`, 'POST', { body: 'Hm' })).id;
  await member(`/api/documents/${hidden}/comments/${secret}/resolution`, 'PATCH', { resolved: true }, 404);
});

test('project comments have quotes, replies, resolutions and Inbox notices', async () => {
  const project = (await owner('/api/projects', 'POST', { name: 'Export', description: 'Ship the export on Friday.', team_ids: ['studio'] })).id;
  const path = `/api/projects/${project}`;
  const post = async (person, body) => (await person(`${path}/comments`, 'POST', body)).id;
  const find = async id => (await member('/api/workspace')).projectComments.find(comment => comment.id === id);
  const notices = async person => (await person('/api/workspace')).inbox.filter(notice => notice.project_comment_id).map(notice => [notice.kind, notice.project_comment_id]);
  const version = async () => (await owner('/api/workspace')).projects.find(item => item.id === project).version;
  const before = await version();

  const root = await post(owner, { body: 'Which export?', quote: 'the export', quote_before: 'Ship ' });
  assert.deepEqual([(await find(root)).quote, (await find(root)).author], ['the export', 'Owner']);
  assert.deepEqual(await notices(member), [], 'only followers hear about a comment');
  const reply = await post(member, { body: 'The CSV one.', reply_to_id: root });
  assert.deepEqual(await notices(owner), [['project_comment_reply', reply]]);
  await member(`${path}/comments`, 'POST', { body: 'Nested', reply_to_id: reply }, 400);
  await member(`${path}/comments`, 'POST', { body: ' ' }, 400);
  await member('/api/projects/reliability/comments', 'POST', { body: 'Lost', reply_to_id: root }, 404);
  await member(`${path}/comments/${root}`, 'PATCH', { version: 1, body: 'Mine now' }, 403);
  assert.equal(await version(), before, 'commenting does not interrupt someone editing the project');

  // A follower who is also mentioned gets one notice, and losing the mention on an edit removes it.
  await member(`${path}/subscription`, 'PATCH', { subscribed: true });
  const followed = await post(owner, { body: 'Any news?' });
  const mention = await post(owner, { body: `[@Member](#person/${memberId}) ready?` });
  assert.deepEqual((await notices(member)).sort(), [['project_comment', followed], ['project_comment_mention', mention]].sort());
  await owner(`${path}/comments/${mention}`, 'PATCH', { version: 1, body: 'Ready?' });
  assert.deepEqual(await notices(member), [['project_comment', followed]]);
  const notice = (await member('/api/workspace')).inbox.find(item => item.project_comment_id === followed);
  await member(`/api/inbox/${notice.id}`, 'PATCH', { read: true });
  assert.ok((await member('/api/workspace')).inbox.find(item => item.id === notice.id).read_at);
  await owner(`/api/inbox/${notice.id}`, 'PATCH', { read: true }, 404);

  await owner(`${path}/comments/${reply}/resolution`, 'PATCH', { resolved: true });
  assert.deepEqual([(await find(root)).resolved_by_id, (await find(root)).resolution_id], [ownerId, reply]);
  await member(`${path}/comments/${root}/reaction`, 'PATCH', { emoji: '🎉', active: true });
  assert.deepEqual((await owner('/api/workspace')).projectCommentReactions.map(reaction => [reaction.comment_id, reaction.emoji, reaction.name]), [[root, '🎉', 'Member']]);
  await owner(`${path}/comments/${root}`, 'DELETE', { version: 1 });
  assert.deepEqual([(await find(root)).body, (await find(root)).quote], ['', null]);
  await member(`${path}/comments/${reply}`, 'DELETE', { version: 1 });
  assert.equal(await find(root), undefined, 'a deleted comment goes once nothing depends on it');

  const archived = (await owner('/api/workspace')).projects.find(item => item.id === project);
  assert.equal(archived.can_comment, true);
  await owner(`${path}/archive`, 'PATCH', { archived: true, version: archived.version });
  await member(`${path}/comments`, 'POST', { body: 'Too late' }, 403);
  assert.equal((await member('/api/workspace')).projects.find(item => item.id === project).can_comment, false);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
});

test('project comments stay inside the teams that can open the project', async () => {
  const project = (await owner('/api/projects', 'POST', { name: 'Quiet', team_ids: ['platform'] })).id;
  const path = `/api/projects/${project}/comments`;
  await member(`/api/projects/${project}/subscription`, 'PATCH', { subscribed: true });
  const first = (await owner(path, 'POST', { body: 'Open for now' })).id;
  const seen = async () => {
    const state = await member('/api/workspace');
    return [state.projectComments.some(comment => comment.project_id === project), state.inbox.some(notice => notice.project_id === project)];
  };
  assert.deepEqual(await seen(), [true, true]);
  await owner('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  await owner(path, 'POST', { body: `[@Member](#person/${memberId}) hidden` });
  assert.deepEqual(await seen(), [false, false]);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM project_comment_notifications WHERE person_id = ?').get(memberId).count >= 1, true);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM project_comment_notifications WHERE person_id = ? AND kind = 'project_comment_mention' AND project_comment_id <> ?").get(memberId, first).count, 0);
  await member(path, 'POST', { body: 'Let me in' }, 404);
  await member(`${path}/${first}/resolution`, 'PATCH', { resolved: true }, 404);
  await owner('/api/settings/teams/platform', 'PATCH', { visibility: 'workspace', member_ids: [] });
});
