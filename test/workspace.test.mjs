import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

async function startServer(t) {
  const directory = await mkdtemp(join(tmpdir(), 'relay-test-'));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, RELAY_DB: join(directory, 'workspace.sqlite'), PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await exited;
    await rm(directory, { recursive: true, force: true });
  });
  return Promise.race([
    once(child.stdout, 'data').then(([output]) => {
      const address = String(output).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      assert.ok(address, String(output));
      return address;
    }),
    exited.then(([code]) => { throw new Error(`Server exited with status ${code}`); }),
  ]);
}

function client(address) {
  let cookie;
  return {
    async request(path, method = 'GET', body, expected = 200) {
      const headers = cookie ? { Cookie: cookie } : {};
      if (body) Object.assign(headers, { 'Content-Type': 'application/json', Origin: address });
      const response = await fetch(address + path, { method, headers, body: body && JSON.stringify(body) });
      const payload = await response.json();
      assert.equal(response.status, expected, JSON.stringify(payload));
      const session = response.headers.get('set-cookie');
      if (session) cookie = session.split(';')[0];
      return payload;
    },
    async events(t) {
      const controller = new AbortController();
      t.after(() => controller.abort());
      const response = await fetch(address + '/api/events', { headers: { Cookie: cookie }, signal: controller.signal });
      assert.equal(response.status, 200);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      const messages = [];
      let buffer = '';
      const reading = (async () => {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const frames = buffer.split('\n\n');
          buffer = frames.pop();
          for (const frame of frames) {
            const event = frame.match(/^event: (.+)$/m)?.[1];
            if (event) messages.push(event);
          }
        }
      })();
      reading.catch(() => {});
      return { messages, close: () => controller.abort() };
    },
  };
}

async function waitFor(condition) {
  for (let attempts = 0; attempts < 100; attempts += 1) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail('Expected workspace event did not arrive');
}

const password = 'A local test passphrase';

test('members collaborate live and team access is enforced in payloads and writes', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  const anonymous = client(address);
  const newOwner = { email: 'owner@example.test', name: 'Owner Account', workspace: 'Shared Studio', password };

  await anonymous.request('/api/workspace', 'GET', undefined, 401);
  await anonymous.request('/api/events', 'GET', undefined, 401);
  await owner.request('/api/setup', 'POST', newOwner);
  await anonymous.request('/api/setup', 'POST', newOwner, 409);
  const original = await owner.request('/api/workspace');
  assert.equal(original.workspace.name, 'Shared Studio');
  assert.ok(original.issues.some(issue => issue.identifier === 'PRD-18' && issue.creator_id === original.viewer));

  const memberInvite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  const guestInvite = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: memberInvite.token, name: 'Member Account', password });
  await guest.request('/api/invitations/accept', 'POST', { token: guestInvite.token, name: 'Guest Account', password });
  await anonymous.request('/api/invitations/accept', 'POST', { token: guestInvite.token, name: 'Another Account', password }, 404);
  await member.request('/api/settings', 'GET', undefined, 403);
  const second = await member.request('/api/workspace');
  const guestState = await guest.request('/api/workspace');
  assert.equal(second.role, 'member');
  assert.equal(guestState.role, 'guest');

  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const restricted = await guest.request('/api/workspace');
  assert.deepEqual(restricted.teams.map(team => team.id), ['studio']);
  assert.ok(restricted.projects.some(project => project.id === 'onboarding' && !project.can_edit));
  assert.ok(restricted.projectTeams.every(team => team.team_id === 'studio'));
  assert.ok(restricted.issues.every(issue => issue.team_id === 'studio'));
  assert.ok(restricted.activity.every(event => restricted.issues.some(issue => issue.id === event.issue_id)));
  assert.ok((await member.request('/api/workspace')).issues.every(issue => issue.team_id === 'studio'));
  await guest.request('/api/issues/PLT-7', 'PATCH', { priority: 2 }, 404);
  await guest.request('/api/issues/PLT-7/activity', 'POST', { body: 'Guest comment' }, 404);
  await guest.request('/api/issues/bulk', 'PATCH', { ids: ['PRD-18', 'PLT-7'], property: 'priority', value: 4 }, 404);
  assert.equal((await owner.request('/api/workspace')).issues.find(issue => issue.id === 'PRD-18').priority, 2);
  await member.request('/api/projects/onboarding', 'PATCH', { name: 'Project', team_ids: ['studio'] }, 404);

  const streams = await Promise.all([owner.events(t), member.events(t), guest.events(t)]);
  const [ownerEvents, memberEvents, guestEvents] = streams.map(stream => stream.messages);
  await waitFor(() => streams.every(stream => stream.messages.includes('ready')));
  await owner.request('/api/issues/PLT-7', 'PATCH', { priority: 2 });
  await waitFor(() => ownerEvents.includes('workspace'));
  assert.deepEqual(memberEvents, ['ready']);
  assert.deepEqual(guestEvents, ['ready']);

  const issue = await owner.request('/api/issues', 'POST', { title: 'Shared workflow', team_id: 'studio', assignee_id: second.viewer }, 201);
  await waitFor(() => memberEvents.includes('workspace') && guestEvents.includes('workspace'));
  assert.equal((await member.request('/api/workspace')).issues.find(row => row.id === issue.id).assignee_id, second.viewer);
  await member.request(`/api/issues/${issue.id}`, 'PATCH', { status_id: 'studio-progress' });
  await member.request(`/api/issues/${issue.id}`, 'PATCH', { title: 'Stale edit', if_updated_at: issue.updated_at }, 409);
  await member.request(`/api/issues/${issue.id}/activity`, 'POST', { body: 'I started work.' }, 201);
  const shared = await owner.request('/api/workspace');
  assert.equal(shared.issues.find(row => row.id === issue.id).status_id, 'studio-progress');
  assert.equal(shared.activity.find(event => event.body === 'I started work.').actor_id, second.viewer);

  const eventCount = guestEvents.length;
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'workspace', member_ids: [] });
  await waitFor(() => guestEvents.length > eventCount);
  assert.deepEqual((await guest.request('/api/workspace')).issues, []);
  await guest.request(`/api/issues/${issue.id}`, 'PATCH', { priority: 3 }, 404);

  await member.request('/api/sign-out', 'POST', {});
  await member.request('/api/workspace', 'GET', undefined, 401);
  await member.request('/api/sign-in', 'POST', { email: 'member@example.test', password });
  assert.equal((await member.request('/api/workspace')).viewer, second.viewer);
  for (const stream of streams) stream.close();
});
