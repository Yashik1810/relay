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

test('triage routes outside requests, reviews them atomically, and preserves issue access', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const requester = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Triage Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'requester@example.test', role: 'member', team_ids: [] }, 201);
  await requester.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Requester', password });

  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: true });
  await requester.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: false, require_priority: false }, 403);
  const ownerWorkspace = await owner.request('/api/workspace');
  assert.equal(ownerWorkspace.teams.find(team => team.id === 'studio').can_triage, true);
  const requesterWorkspace = await requester.request('/api/workspace');
  assert.equal(requesterWorkspace.teams.find(team => team.id === 'studio').can_triage, false);
  assert.equal(requesterWorkspace.teams.some(team => team.id === 'platform'), false);

  const issue = await requester.request('/api/issues', 'POST', { title: 'Review this request', team_id: 'studio', status_id: 'studio-done' }, 201);
  const path = `/api/issues/${issue.id}`;
  assert.equal(issue.status_id, 'studio-triage');
  await requester.request(`${path}/triage`, 'PATCH', { action: 'accept', priority: 2 }, 403);
  await owner.request(path, 'PATCH', { status_id: 'studio-todo' }, 409);
  await owner.request(`${path}/triage`, 'PATCH', { action: 'accept', priority: 0 }, 400);
  await owner.request(`${path}/triage`, 'PATCH', { action: 'snooze', hours: 4 });
  const getIssue = async (user, id) => (await user.request('/api/workspace')).issues.find(item => item.id === id);
  assert.ok((await getIssue(owner, issue.id)).triage_snoozed_until > Date.now());
  await requester.request(`${path}/activity`, 'POST', { body: 'One more detail for the review.' }, 201);
  assert.equal((await getIssue(owner, issue.id)).triage_snoozed_until, null);
  await owner.request(`${path}/triage`, 'PATCH', { action: 'accept', status_id: 'studio-todo', priority: 2 });
  assert.equal((await getIssue(requester, issue.id)).status_id, 'studio-todo');
  assert.equal((await getIssue(requester, issue.id)).priority, 2);
  await owner.request(`${path}/triage`, 'PATCH', { action: 'decline' }, 409);

  const duplicate = await requester.request('/api/issues', 'POST', { title: 'Duplicate report', team_id: 'studio' }, 201);
  await owner.request(`/api/issues/${duplicate.id}/triage`, 'PATCH', { action: 'duplicate', duplicate_of_id: 'PLT-7' });
  assert.equal((await getIssue(owner, duplicate.id)).duplicate_of_id, 'PLT-7');
  assert.equal((await getIssue(requester, duplicate.id)).duplicate_of_id, null);
  assert.equal((await requester.request(`/api/issues/${duplicate.id}`, 'PATCH', { title: 'Edited duplicate report' })).duplicate_of_id, null);
  const declined = await requester.request('/api/issues', 'POST', { title: 'Declined request', team_id: 'studio' }, 201);
  await owner.request(`/api/issues/${declined.id}/triage`, 'PATCH', { action: 'decline', comment: 'This does not fit the release scope.' });
  assert.equal((await getIssue(requester, declined.id)).status_id, 'studio-canceled');
  assert.ok((await requester.request('/api/workspace')).activity.some(entry => entry.issue_id === declined.id && entry.kind === 'comment'));

  const queued = await owner.request('/api/issues', 'POST', { title: 'Submitted from the queue', team_id: 'studio', intake: true }, 201);
  await owner.request(`/api/issues/${queued.id}/triage`, 'PATCH', { action: 'snooze', hours: 1 });
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: false, require_priority: false });
  const migrated = await getIssue(owner, queued.id);
  assert.equal(migrated.identifier, queued.identifier);
  assert.equal(migrated.status_id, 'studio-backlog');
  assert.equal(migrated.triage_snoozed_until, null);
  const normal = await requester.request('/api/issues', 'POST', { title: 'Outside request without triage', team_id: 'studio' }, 201);
  assert.equal(normal.status_id, 'studio-backlog');
});

test('Inbox is personal, keeps unread and snoozed state, and respects revoked access', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Inbox Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await guest.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Guest', password });
  const person = (await guest.request('/api/workspace')).viewer;
  const issue = await owner.request('/api/issues', 'POST', { title: 'Follow up on the report', team_id: 'studio', assignee_id: person }, 201);
  const path = `/api/issues/${issue.id}`;
  const inboxPath = `/api/inbox/${issue.id}`;
  const find = async user => (await user.request('/api/workspace')).inbox.find(item => item.issue_id === issue.id);

  assert.equal(await find(owner), undefined);
  assert.equal((await find(guest)).kind, 'assigned');
  assert.equal((await find(guest)).read_at, null);
  await owner.request(inboxPath, 'PATCH', { read: true }, 404);
  await guest.request(`${path}/activity`, 'POST', { body: 'I started the work.' }, 201);
  assert.equal((await find(owner)).kind, 'comment');
  assert.equal((await find(guest)).kind, 'assigned');
  await guest.request(inboxPath, 'PATCH', { read: true, snooze_hours: 1 });
  await owner.request(`${path}/activity`, 'POST', { body: 'Thanks for picking this up.' }, 201);
  assert.equal((await find(guest)).kind, 'comment');
  assert.ok((await find(guest)).snoozed_until > Date.now());
  await guest.request('/api/inbox/read-all', 'PATCH', {});
  assert.equal((await find(guest)).read_at, null);
  await guest.request(inboxPath, 'PATCH', { snooze_hours: null });
  await guest.request('/api/inbox/read-all', 'PATCH', {});
  assert.ok((await find(guest)).read_at);

  await guest.request(`${path}/subscription`, 'PATCH', { subscribed: false });
  await owner.request(path, 'PATCH', { status_id: 'studio-done' });
  assert.equal((await find(guest)).kind, 'comment');
  await guest.request(`${path}/subscription`, 'PATCH', { subscribed: true });
  await owner.request(path, 'PATCH', { status_id: 'studio-progress' });
  await owner.request(path, 'PATCH', { status_id: 'studio-done' });
  assert.equal((await find(guest)).kind, 'completed');
  assert.equal((await find(guest)).read_at, null);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'workspace', member_ids: [] });
  assert.equal(await find(guest), undefined);
  await guest.request(inboxPath, 'PATCH', { read: false }, 404);
  await guest.request(`${path}/subscription`, 'PATCH', { subscribed: true }, 404);
});

test('milestone assignment stays within its project and deletion preserves issues', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Planning Studio', password });
  const invitation = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await guest.request('/api/invitations/accept', 'POST', { token: invitation.token, name: 'Guest', password });
  const milestoneInput = { name: 'Pilot launch', description: 'Deliver the first release', target_date: '2040-05-03' };
  const url = '/api/projects/onboarding/milestones';
  const milestone = await owner.request(url, 'POST', milestoneInput, 201);
  const other = await owner.request('/api/projects/reliability/milestones', 'POST', { name: 'Internal milestone' }, 201);
  await guest.request(url, 'POST', milestoneInput, 404);
  await guest.request(`${url}/${milestone.id}`, 'PATCH', milestoneInput, 404);
  await owner.request(url, 'POST', { name: 'Invalid date', target_date: '2040-02-30' }, 400);
  assert.equal((await guest.request('/api/workspace')).milestones.some(row => row.id === other.id), false);

  const created = await owner.request('/api/issues', 'POST', { title: 'Build pilot flow', team_id: 'studio', project_id: 'onboarding', milestone_id: milestone.id }, 201);
  assert.equal(created.milestone_id, milestone.id);
  const path = `/api/issues/${created.id}`;
  await owner.request(path, 'PATCH', { milestone_id: other.id }, 400);
  assert.equal((await owner.request(path, 'PATCH', { project_id: 'library' })).milestone_id, null);
  await owner.request(path, 'PATCH', { project_id: 'onboarding', milestone_id: milestone.id, status_id: 'studio-done' });
  await owner.request(`${url}/${milestone.id}`, 'PATCH', { ...milestoneInput, name: 'Pilot ready' });
  assert.ok((await guest.request('/api/workspace')).milestones.some(item => item.name === 'Pilot ready'));
  await owner.request(`${url}/${milestone.id}`, 'DELETE', {});
  const result = await owner.request('/api/workspace');
  const preserved = result.issues.find(issue => issue.id === created.id);
  assert.equal(preserved.project_id, 'onboarding');
  assert.equal(preserved.milestone_id, null);
  assert.equal(preserved.identifier, created.identifier);
  assert.ok(result.activity.some(item => item.issue_id === created.id && item.body.includes('milestone when it was removed')));
  await owner.request('/api/settings/teams/studio/rollover', 'PATCH', { enabled: true });
  assert.equal((await owner.request('/api/workspace')).teams.find(team => team.id === 'studio').rollover_enabled, 1);
  await guest.request('/api/settings/teams/studio/rollover', 'PATCH', { enabled: false }, 403);
});

test('project updates preserve history and follow project access and authorship', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Updates Studio', password });
  for (const [user, role] of [[member, 'member'], [guest, 'guest']]) {
    const invitation = await owner.request('/api/settings/invitations', 'POST', { email: `${role}@example.test`, role, team_ids: ['studio'] }, 201);
    await user.request('/api/invitations/accept', 'POST', { token: invitation.token, name: role, password });
  }
  const path = '/api/projects/onboarding/updates';
  const draft = { health: 'on_track', body: 'Initial plan is on track.' };
  await member.request(path, 'POST', draft, 403);
  await owner.request(path, 'POST', { ...draft, health: 'unknown' }, 400);
  const first = await owner.request(path, 'POST', draft, 201);
  const second = await member.request(path, 'POST', { health: 'at_risk', body: 'Waiting for review.' }, 201);
  await member.request(`${path}/${first.id}`, 'PATCH', draft, 404);
  await guest.request(path, 'POST', draft, 404);
  const guestState = await guest.request('/api/workspace');
  assert.deepEqual(guestState.projectUpdates.map(update => update.id), [second.id, first.id]);
  const before = guestState.projectUpdates[0];
  await member.request(`${path}/${second.id}`, 'PATCH', { ...draft, if_updated_at: before.updated_at });
  await member.request(`${path}/${second.id}`, 'PATCH', { ...draft, if_updated_at: before.updated_at }, 409);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const hidden = await owner.request('/api/projects/reliability/updates', 'POST', { health: 'off_track', body: 'Private planning information.' }, 201);
  assert.equal((await member.request('/api/workspace')).projectUpdates.some(update => update.id === hidden.id), false);
  assert.equal((await guest.request('/api/workspace')).projectUpdates.some(update => update.id === hidden.id), false);
  await member.request(path, 'POST', draft, 404);
});

test('saving recurring cycle settings creates upcoming cycles and rolls back invalid settings', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Cycle Studio', password });
  const path = '/api/settings/teams/studio/rollover';
  const schedule = { duration_weeks: 2, cooldown_weeks: 1, upcoming_count: 3 };
  await owner.request(path, 'PATCH', { enabled: true, schedule: { ...schedule, upcoming_count: 16 } }, 400);
  const initial = await owner.request('/api/workspace');
  assert.equal(initial.teams.find(team => team.id === 'studio').rollover_enabled, 0);
  const original = initial.cycles.filter(cycle => cycle.team_id === 'studio');
  await owner.request(path, 'PATCH', { enabled: true, schedule });
  const updated = (await owner.request('/api/workspace')).cycles.filter(cycle => cycle.team_id === 'studio');
  assert.equal(updated.length, original.length + 2);
  assert.ok(original.every(cycle => updated.some(item => item.id === cycle.id && item.start_date === cycle.start_date && item.end_date === cycle.end_date)));
  await owner.request(path, 'PATCH', { enabled: false, schedule: null });
  assert.equal((await owner.request('/api/workspace')).cycles.filter(cycle => cycle.team_id === 'studio').length, updated.length);
  assert.equal((await owner.request('/api/settings')).teams.find(team => team.id === 'studio').duration_weeks, null);
});

test('team moves remap workflow data and preserve only accessible aliases and related issues', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Handoff Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });

  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  const report = await owner.request('/api/issues', 'POST', { title: 'Support handoff', team_id: 'platform', status_id: 'platform-review' }, 201);
  const sent = await member.request(`/api/issues/${report.id}/move`, 'PATCH', { team_id: 'studio', if_updated_at: report.updated_at });
  assert.equal(sent.id, report.id);
  assert.equal(sent.status_id, 'studio-triage');
  await member.request(`/api/issues/${report.id}/move`, 'PATCH', { team_id: 'platform', if_updated_at: report.updated_at }, 409);
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: false, require_priority: false });

  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  await member.request('/api/issues/PRD-18/move', 'PATCH', { team_id: 'platform' }, 400);
  const before = await owner.request('/api/workspace');
  const original = before.issues.find(issue => issue.identifier === 'PRD-18');
  const moved = await owner.request('/api/issues/PRD-18/move', 'PATCH', { team_id: 'platform' });
  assert.match(moved.identifier, /^PLT-/);
  assert.equal(moved.status_id, 'platform-progress');
  assert.equal(moved.project_id, original.project_id);
  assert.equal(moved.cycle_id, 'platform-7');
  assert.equal(moved.priority, original.priority);
  const ownerState = await owner.request('/api/workspace');
  assert.ok(ownerState.issueAliases.some(alias => alias.identifier === 'PRD-18' && alias.issue_id === moved.id));
  assert.equal(ownerState.issues.find(issue => issue.identifier === 'PRD-11').parent_id, moved.id);
  assert.ok(ownerState.issueLabels.some(link => link.issue_id === moved.id));
  assert.ok(ownerState.activity.some(entry => entry.issue_id === moved.id && entry.kind === 'comment'));
  assert.ok(ownerState.subscriptions.includes(moved.id));
  const memberState = await member.request('/api/workspace');
  assert.equal(memberState.issues.find(issue => issue.identifier === 'PRD-11').parent_id, null);
  assert.equal(memberState.issueAliases.some(alias => alias.identifier === 'PRD-18'), false);
  await member.request('/api/issues/PRD-18', 'PATCH', { priority: 3 }, 404);
  await owner.request('/api/issues/prd-18/activity', 'POST', { body: 'Worked through an old link.' }, 201);

  const publicIssue = await owner.request('/api/issues/PLT-6/move', 'PATCH', { team_id: 'studio' });
  assert.equal(publicIssue.status_id, 'studio-progress');
  assert.equal(publicIssue.project_id, null);
  assert.equal(publicIssue.assignee_id, null);
  const publicState = await member.request('/api/workspace');
  assert.ok(publicState.issues.some(issue => issue.id === publicIssue.id));
  assert.equal(publicState.issueAliases.some(alias => alias.identifier === 'PLT-6'), false);
  const movedBack = await owner.request(`/api/issues/${moved.id}/move`, 'PATCH', { team_id: 'studio' });
  assert.equal(movedBack.id, moved.id);
  const returned = await member.request('/api/workspace');
  assert.ok(returned.issueAliases.some(alias => alias.identifier === 'PRD-18' && alias.issue_id === moved.id));
  assert.equal(returned.issueAliases.some(alias => alias.identifier === moved.identifier), false);
});

test('issue relationships are reciprocal, survive team moves, and respect access to both endpoints', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delivery Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const events = await member.events(t);

  const blockers = '/api/issues/PRD-18/relations';
  const created = await owner.request(blockers, 'POST', { kind: 'blocked-by', target_id: 'PLT-7' }, 201);
  await waitFor(() => events.messages.includes('workspace'));
  assert.deepEqual((await member.request('/api/workspace')).issueRelations, [
    { id: created.id, source_id: 'PLT-7', target_id: 'PRD-18', kind: 'blocks' },
  ]);
  const reversed = await owner.request('/api/issues/PLT-7/relations', 'POST', { kind: 'blocks', target_id: 'PRD-18' });
  assert.equal(reversed.id, created.id);
  await owner.request(blockers, 'POST', { kind: 'blocks', target_id: 'PLT-7' }, 409);
  await owner.request(blockers, 'POST', { kind: 'related', target_id: 'PRD-18' }, 400);
  await owner.request('/api/views', 'POST', { name: 'Waiting on work', config: { scope: 'issues', tab: 'all', layout: 'list', filters: { dependency: 'blocked' } } }, 201);

  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.deepEqual((await member.request('/api/workspace')).issueRelations, []);
  assert.deepEqual(await member.request(`${blockers}/${created.id}`, 'DELETE', {}), { removed: false });
  await member.request(blockers, 'POST', { kind: 'related', target_id: 'PLT-7' }, 404);
  await member.request('/api/issues/PRD-17/activity', 'POST', { body: 'See PLT-7 and PRD-17.' }, 201);
  assert.equal((await owner.request('/api/workspace')).issueRelations.length, 1);

  const moved = await owner.request('/api/issues/PLT-7/move', 'PATCH', { team_id: 'studio' });
  assert.notEqual(moved.id, 'PLT-7');
  assert.deepEqual((await member.request('/api/workspace')).issueRelations, [
    { id: created.id, source_id: moved.id, target_id: 'PRD-18', kind: 'blocks' },
  ]);
  const mentioned = await owner.request('/api/issues', 'POST', { title: 'Coordinate rollout', team_id: 'studio', description: 'Follow up on PLT-7.' }, 201);
  const mentioning = `/api/issues/${mentioned.id}`;
  const fromDescription = (await owner.request('/api/workspace')).issueRelations.find(relation => relation.source_id === mentioned.id);
  assert.equal(fromDescription.kind, 'related');
  assert.equal(fromDescription.target_id, moved.id);
  await owner.request(`${mentioning}/relations/${fromDescription.id}`, 'DELETE', {});
  await owner.request(mentioning, 'PATCH', { description: 'Follow up on PLT-7 tomorrow and check PRD-16.' });
  await owner.request(`${mentioning}/activity`, 'POST', { body: 'Compare prd-16 with PRD-17.' }, 201);
  const related = (await owner.request('/api/workspace')).issueRelations.filter(relation => relation.source_id === mentioned.id);
  assert.deepEqual(related.map(relation => relation.target_id).sort(), ['PRD-16', 'PRD-17']);
  assert.ok(related.every(relation => relation.kind === 'related'));

  await owner.request(`/api/issues/${moved.id}/archive`, 'PATCH', { archived: true });
  await owner.request(blockers, 'POST', { kind: 'related', target_id: moved.id }, 409);
  assert.deepEqual(await member.request(`${blockers}/${created.id}`, 'DELETE', {}), { removed: true });
  assert.deepEqual(await member.request(`${blockers}/${created.id}`, 'DELETE', {}), { removed: false });
  assert.equal((await owner.request('/api/workspace')).issueRelations.some(relation => relation.id === created.id), false);
});

test('favorites are personal and follow issue moves and resource access', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delivery Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const star = (person, kind, resourceId, favorite = true, expected = 200) =>
    person.request('/api/favorites', 'PATCH', { kind, resource_id: resourceId, favorite }, expected);
  await star(member, 'view', 'high-priority', true, 404);

  const view = await member.request('/api/views', 'POST', { name: 'My view', config: { scope: 'issues', layout: 'list', tab: 'all', filters: {} } }, 201);
  const items = [['issue', 'PLT-7'], ['team', 'platform'], ['project', 'reliability'], ['cycle', 'platform-7'], ['view', view.id]];
  for (const [kind, id] of items) await star(member, kind, id);
  await star(member, 'issue', 'plt-7');
  assert.deepEqual((await member.request('/api/workspace')).favorites, items.map(([kind, resource_id]) => ({ kind, resource_id })));
  assert.deepEqual((await owner.request('/api/workspace')).favorites, []);

  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.deepEqual((await member.request('/api/workspace')).favorites, [{ kind: 'view', resource_id: view.id }]);
  await star(member, 'issue', 'PLT-7', true, 404);
  const moved = await owner.request('/api/issues/PLT-7/move', 'PATCH', { team_id: 'studio' });
  assert.deepEqual((await member.request('/api/workspace')).favorites, [{ kind: 'issue', resource_id: moved.id }, { kind: 'view', resource_id: view.id }]);
  await member.request(`/api/views/${view.id}`, 'DELETE', {});
  await star(member, 'issue', moved.id, false);
  await star(member, 'issue', moved.id, false);
  assert.deepEqual((await member.request('/api/workspace')).favorites, []);
});

test('team workflows preserve defaults, issue history, and saved status filters through edits', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delivery Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });

  const path = '/api/settings/teams/studio/statuses';
  const workflow = '/api/settings/teams/studio/workflow';
  const draft = { name: 'Next up', category: 'unstarted', color: 'blue', description: 'Ready for scheduling' };
  await member.request(path, 'POST', draft, 403);
  await owner.request(path, 'POST', { ...draft, name: 'Triage' }, 400);
  await owner.request(path, 'POST', { ...draft, name: 'todo' }, 409);
  const status = await owner.request(path, 'POST', draft, 201);
  await owner.request(`${path}/${status.id}`, 'PATCH', { direction: 'up' });
  const studioStatuses = (await member.request('/api/workspace')).statuses.filter(item => item.team_id === 'studio' && item.category === 'unstarted');
  assert.deepEqual(studioStatuses.map(item => item.id), [status.id, 'studio-todo']);
  assert.equal(studioStatuses[0].color, 'blue');
  assert.equal(studioStatuses[0].description, draft.description);

  await owner.request(workflow, 'PATCH', { default_status_id: 'studio-progress' }, 400);
  await owner.request(workflow, 'PATCH', { default_status_id: status.id });
  const issue = await member.request('/api/issues', 'POST', { team_id: 'studio', title: 'Check configured default' }, 201);
  assert.equal(issue.status_id, status.id);
  const view = await member.request('/api/views', 'POST', { name: 'Next up', config: { scope: 'team/studio', layout: 'board', tab: 'all', filters: { status: 'Next up' } } }, 201);
  await owner.request(`${path}/${status.id}`, 'PATCH', { ...draft, name: 'Ready for work' });
  const state = await member.request('/api/workspace');
  assert.equal(state.views.find(item => item.id === view.id).config.filters.status, `id:${status.id}`);
  assert.equal(state.statuses.find(item => item.id === status.id).name, 'Ready for work');
  assert.equal(state.issues.find(item => item.id === issue.id).status_id, status.id);

  await owner.request(`${path}/${status.id}`, 'DELETE', { replacement_id: 'studio-done' }, 400);
  await owner.request(`${path}/${status.id}`, 'DELETE', { replacement_id: 'studio-todo' });
  const migrated = await member.request('/api/workspace');
  assert.equal(migrated.views.find(item => item.id === view.id).config.filters.status, 'id:studio-todo');
  assert.equal(migrated.teams.find(item => item.id === 'studio').default_status_id, 'studio-todo');
  assert.equal(migrated.issues.find(item => item.id === issue.id).status_id, 'studio-todo');
  assert.ok(migrated.activity.some(entry => entry.issue_id === issue.id && entry.body.includes('workflow change')));
  assert.ok(!migrated.statuses.some(item => item.id === status.id));
  await owner.request(`${path}/studio-todo`, 'DELETE', { replacement_id: 'platform-todo' }, 400);

  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  await owner.request(`${path}/studio-triage`, 'PATCH', { name: 'External requests' }, 404);
  const incoming = await member.request('/api/issues', 'POST', { team_id: 'studio', title: 'Check Triage stays available' }, 201);
  assert.equal(incoming.status_id, 'studio-triage');
  await owner.request(`/api/issues/${incoming.id}/triage`, 'PATCH', { action: 'accept' });
  assert.equal((await owner.request('/api/workspace')).issues.find(item => item.id === incoming.id).status_id, 'studio-todo');
});

test('issue labels respect team scope, keep archived assignments, and match destination labels on moves', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delivery Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });

  const labels = '/api/settings/labels';
  const draft = { name: 'Needs signoff', color: 'purple', description: 'Waiting for a reviewer' };
  await member.request(labels, 'POST', draft, 403);
  const workspaceLabel = await owner.request(labels, 'POST', { name: 'Customer-impacting', color: 'rose' }, 201);
  const studioLabel = await owner.request(labels, 'POST', { ...draft, team_id: 'studio' }, 201);
  const platformLabel = await owner.request(labels, 'POST', { ...draft, team_id: 'platform' }, 201);
  const privateLabel = await owner.request(labels, 'POST', { name: 'Internal plan', team_id: 'platform' }, 201);
  await owner.request(labels, 'POST', { ...draft, name: 'needs signoff', team_id: 'studio' }, 409);
  await owner.request(`${labels}/${studioLabel.id}`, 'PATCH', { ...draft, team_id: 'platform' }, 400);
  await owner.request(`${labels}/${workspaceLabel.id}`, 'PATCH', { name: 'Customer impact', color: 'gold', description: 'Affects customers' });

  await member.request('/api/issues', 'POST', { team_id: 'studio', title: 'Wrong label scope', label_ids: [platformLabel.id] }, 400);
  const issue = await member.request('/api/issues', 'POST', { team_id: 'platform', title: 'Plan engineering handoff', label_ids: [workspaceLabel.id, platformLabel.id, privateLabel.id] }, 201);
  const issuePath = `/api/issues/${issue.id}`;
  await owner.request(`${labels}/${platformLabel.id}`, 'PATCH', { archived: true });
  await member.request(issuePath, 'PATCH', { title: 'Update handoff', label_ids: [workspaceLabel.id, platformLabel.id, privateLabel.id] });
  await member.request('/api/issues', 'POST', { team_id: 'platform', title: 'Archived label', label_ids: [platformLabel.id] }, 400);

  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const hidden = await member.request('/api/workspace');
  assert.ok(!hidden.labels.some(label => [platformLabel.id, privateLabel.id].includes(label.id)));
  assert.ok(!hidden.issueLabels.some(link => link.issue_id === issue.id));
  const moved = await owner.request(`${issuePath}/move`, 'PATCH', { team_id: 'studio' });
  const visible = await member.request('/api/workspace');
  const applied = visible.issueLabels.filter(link => link.issue_id === moved.id).map(link => link.label_id).sort();
  assert.deepEqual(applied, [workspaceLabel.id, studioLabel.id].sort());
  assert.equal(visible.labels.find(label => label.id === workspaceLabel.id).name, 'Customer impact');
  await owner.request(`${labels}/${platformLabel.id}`, 'PATCH', { archived: false });
  assert.equal((await owner.request('/api/workspace')).labels.find(label => label.id === platformLabel.id).archived_at, null);
});

test('team estimates enforce scales, retain existing values, and carry compatible points between teams', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delivery Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const setting = team => `/api/settings/teams/${team}/estimates`;
  const config = { enabled: true, scale: 'fibonacci', extended: false, allow_zero: false, include_unestimated: true };
  const draft = { title: 'Estimate rollout work', team_id: 'studio' };

  await member.request(setting('studio'), 'PATCH', config, 403);
  await member.request('/api/issues', 'POST', { ...draft, estimate: 3 }, 400);
  await owner.request(setting('studio'), 'PATCH', { ...config, scale: 'constructor' }, 400);
  await owner.request(setting('studio'), 'PATCH', config);
  await member.request('/api/issues', 'POST', { ...draft, estimate: '3' }, 400);
  await member.request('/api/issues', 'POST', { ...draft, estimate: 0 }, 400);
  await member.request('/api/issues', 'POST', { ...draft, estimate: 13 }, 400);
  const issue = await member.request('/api/issues', 'POST', { ...draft, estimate: 3 }, 201);
  const path = `/api/issues/${issue.id}`;
  assert.equal(issue.estimate, 3);
  await owner.request(setting('studio'), 'PATCH', { ...config, scale: 'exponential', extended: true, allow_zero: true, include_unestimated: false });
  assert.equal((await member.request(path, 'PATCH', { title: 'Update scope' })).estimate, 3);
  await member.request(path, 'PATCH', { estimate: 5 }, 400);
  assert.equal((await member.request(path, 'PATCH', { estimate: 32 })).estimate, 32);
  assert.equal((await member.request(path, 'PATCH', { estimate: 0 })).estimate, 0);
  const view = { name: 'Zero effort', config: { scope: 'team/studio', tab: 'all', layout: 'list', filters: { estimate: '0' } } };
  await member.request('/api/views', 'POST', view, 201);
  await member.request('/api/views', 'POST', { ...view, config: { ...view.config, filters: { estimate: '65' } } }, 400);

  await owner.request(setting('studio'), 'PATCH', { ...config, enabled: false });
  assert.equal((await member.request(path, 'PATCH', { title: 'Still zero effort' })).estimate, 0);
  await member.request(path, 'PATCH', { estimate: 1 }, 400);
  const studio = (await member.request('/api/workspace')).teams.find(team => team.id === 'studio');
  assert.equal(studio.estimate_enabled, 0);
  await owner.request(setting('platform'), 'PATCH', { ...config, scale: 'sizes', allow_zero: true });
  assert.equal((await owner.request(`${path}/move`, 'PATCH', { team_id: 'platform' })).estimate, 0);
  await owner.request(path, 'PATCH', { estimate: 5 });
  assert.equal((await owner.request(`${path}/move`, 'PATCH', { team_id: 'studio' })).estimate, null);
  const updated = await member.request('/api/workspace');
  assert.ok(updated.activity.some(entry => entry.issue_id === issue.id && entry.body === 'cleared the estimate after a team move'));
});

test('issue templates apply scoped defaults and retain provenance without leaking private templates', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delivery Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });

  const settings = '/api/settings/templates';
  const standard = { name: 'Bug report', title: 'Report a problem', description: 'Steps to reproduce', priority: 2, label_ids: ['bug'] };
  await member.request(settings, 'POST', standard, 403);
  await owner.request(settings, 'POST', { ...standard, status_id: 'studio-todo' }, 400);
  const workspaceTemplate = await owner.request(settings, 'POST', standard, 201);
  const teamTemplate = await owner.request(settings, 'POST', { ...standard, name: 'Review request', team_id: 'studio', status_id: 'studio-todo', project_id: 'onboarding' }, 201);
  const defaultPath = '/api/settings/teams/studio/template-defaults';
  await owner.request(defaultPath, 'PATCH', { member: teamTemplate.id, intake: workspaceTemplate.id });
  const defaults = (await member.request('/api/workspace')).issueTemplateDefaults;
  assert.deepEqual(defaults.map(row => [row.audience, row.template_id]).sort(), [['intake', workspaceTemplate.id], ['member', teamTemplate.id]]);
  await owner.request('/api/settings/teams/platform/template-defaults', 'PATCH', { member: teamTemplate.id }, 404);
  await member.request('/api/issues', 'POST', { team_id: 'platform', template_id: teamTemplate.id }, 404);

  const manual = await owner.request('/api/issues', 'POST', { team_id: 'studio', title: 'Manual issue' }, 201);
  assert.equal(manual.template_id, null);
  assert.equal(manual.status_id, 'studio-backlog');
  const issue = await owner.request('/api/issues', 'POST', { team_id: 'studio', template_id: teamTemplate.id, title: 'Review signup', priority: 0 }, 201);
  assert.equal(issue.title, 'Review signup');
  assert.equal(issue.description, standard.description);
  assert.equal(issue.priority, 0);
  assert.equal(issue.project_id, 'onboarding');
  assert.equal(issue.status_id, 'studio-todo');
  assert.equal(issue.template_id, teamTemplate.id);
  assert.ok((await owner.request('/api/workspace')).issueLabels.some(link => link.issue_id === issue.id && link.label_id === 'bug'));
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  const intake = await member.request('/api/issues', 'POST', { team_id: 'studio', template_id: teamTemplate.id }, 201);
  assert.equal(intake.status_id, 'studio-triage');

  await owner.request(`${settings}/${teamTemplate.id}`, 'PATCH', { archived: true });
  const archived = await owner.request('/api/workspace');
  assert.ok(archived.issueTemplates.find(item => item.id === teamTemplate.id).archived_at);
  assert.equal(archived.issues.find(item => item.id === issue.id).template_id, teamTemplate.id);
  assert.ok(!archived.issueTemplateDefaults.some(item => item.template_id === teamTemplate.id));
  await owner.request('/api/issues', 'POST', { team_id: 'studio', template_id: teamTemplate.id }, 404);
  await owner.request(`${settings}/${teamTemplate.id}`, 'PATCH', { archived: false });

  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  const moved = await owner.request(`/api/issues/${issue.id}/move`, 'PATCH', { team_id: 'platform' });
  assert.equal(moved.template_id, teamTemplate.id);
  const visible = await member.request('/api/workspace');
  assert.ok(!visible.issueTemplates.some(item => item.id === teamTemplate.id));
  assert.equal(visible.issues.find(item => item.id === issue.id).template_id, null);
  assert.equal((await member.request(`/api/issues/${issue.id}`, 'PATCH', { priority: 3 })).template_id, null);
});

test('initiatives group projects, publish health updates, and respect team visibility', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Roadmap Studio', password });
  const memberInvite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  const guestInvite = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: memberInvite.token, name: 'Member', password });
  await guest.request('/api/invitations/accept', 'POST', { token: guestInvite.token, name: 'Guest', password });
  const events = await member.events(t);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });

  const draft = { name: 'Onboarding roadmap', status: 'Active', priority: 2, target_date: '2040-09-30' };
  await guest.request('/api/initiatives', 'POST', draft, 403);
  const initiative = await owner.request('/api/initiatives', 'POST', draft, 201);
  const secret = await owner.request('/api/initiatives', 'POST', { ...draft, name: 'Private roadmap', team_id: 'platform' }, 201);
  const path = `/api/initiatives/${initiative.id}`;
  await waitFor(() => events.messages.includes('workspace'));
  await owner.request(`${path}/projects`, 'PATCH', { link_ids: ['library', 'reliability'], unlink_ids: [] });
  assert.deepEqual(await owner.request(`${path}/projects`, 'PATCH', { link_ids: ['library'], unlink_ids: [] }), { updated: false });
  await owner.request(`${path}/projects`, 'PATCH', { link_ids: ['library'], unlink_ids: ['library'] }, 400);
  await member.request(`${path}/projects`, 'PATCH', { link_ids: [], unlink_ids: ['library'] }, 403);
  await member.request(`/api/initiatives/${secret.id}`, 'PATCH', { name: 'Hidden' }, 404);
  await member.request(`${path}/updates`, 'POST', { health: 'on_track', body: 'Too soon' }, 403);
  await owner.request(`${path}/updates`, 'POST', { health: 'on_track', body: 'Prep work is underway.' }, 201);
  await member.request(`${path}/updates`, 'POST', { health: 'at_risk', body: 'Review capacity next week.' }, 201);
  await member.request('/api/favorites', 'PATCH', { kind: 'initiative', resource_id: initiative.id, favorite: true });
  await member.request('/api/favorites', 'PATCH', { kind: 'initiative', resource_id: secret.id, favorite: true }, 404);

  const state = await member.request('/api/workspace');
  assert.deepEqual(state.initiatives.map(item => item.id), [initiative.id]);
  assert.equal(state.initiatives[0].number, 1);
  assert.equal(state.initiatives[0].can_manage, false);
  assert.deepEqual(state.initiativeProjects.map(link => link.project_id), ['library']);
  assert.ok(state.initiativeActivity.every(entry => entry.project_id !== 'reliability'));
  assert.deepEqual(state.initiativeActivity.filter(entry => entry.health).map(entry => entry.health), ['at_risk', 'on_track']);
  assert.ok(state.favorites.some(entry => entry.kind === 'initiative' && entry.resource_id === initiative.id));
  assert.deepEqual((await guest.request('/api/workspace')).initiatives, []);

  const project = { name: 'Scheduled project', team_ids: ['studio'], start_date: '2040-09-01', target_date: '2040-09-12', priority: 1 };
  await owner.request('/api/projects', 'POST', { ...project, start_date: '2040-10-01' }, 400);
  const created = await owner.request('/api/projects', 'POST', project, 201);
  await owner.request(`${path}/projects`, 'PATCH', { link_ids: [created.id], unlink_ids: ['library'] });
  const latest = await owner.request('/api/workspace');
  assert.deepEqual(latest.initiativeProjects.map(link => link.project_id), ['reliability', created.id]);
  const savedProject = latest.projects.find(item => item.id === created.id);
  assert.deepEqual([savedProject.start_date, savedProject.target_date, savedProject.priority], [project.start_date, project.target_date, 1]);
  await owner.request(path, 'PATCH', { archived: true });
  await owner.request(`${path}/updates`, 'POST', { health: 'on_track', body: 'Archived' }, 409);
  await owner.request(path, 'PATCH', { archived: false });
  assert.equal((await owner.request('/api/workspace')).initiatives.find(item => item.id === initiative.id).archived_at, null);
});

test('project dependencies cannot form cycles or disclose restricted projects, and scheduling checks for stale dates', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Planning Studio', password });
  const invitation = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invitation.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const { id } = await owner.request('/api/projects', 'POST', { name: 'Launch prep', team_ids: ['studio'], target_date: '2040-06-01' }, 201);
  const visibleLink = `/api/projects/library/dependencies/${id}`;
  const privateLink = '/api/projects/reliability/dependencies/library';
  const events = await member.events(t);
  assert.deepEqual(await owner.request(privateLink, 'PATCH', {}), { updated: true });
  assert.deepEqual(await owner.request(visibleLink, 'PATCH', {}), { updated: true });
  assert.deepEqual(await owner.request(visibleLink, 'PATCH', {}), { updated: false });
  await waitFor(() => events.messages.includes('workspace'));
  await owner.request(`/api/projects/${id}/dependencies/reliability`, 'PATCH', {}, 409);
  await owner.request(`/api/projects/${id}/dependencies/${id}`, 'PATCH', {}, 400);
  await member.request(privateLink, 'DELETE', {}, 404);
  assert.deepEqual((await member.request('/api/workspace')).projectDependencies, [{ blocking_id: 'library', blocked_id: id }]);
  assert.equal((await owner.request('/api/workspace')).projectDependencies.length, 2);

  const schedule = `/api/projects/${id}/schedule`;
  const dates = { previous_start_date: null, previous_target_date: '2040-06-01', start_date: '2040-06-08', target_date: '2040-06-15' };
  await member.request('/api/projects/onboarding/schedule', 'PATCH', dates, 404);
  await member.request(schedule, 'PATCH', { ...dates, start_date: '2040-06-16' }, 400);
  await member.request(schedule, 'PATCH', { ...dates, target_date: '2040-06-31' }, 400);
  assert.deepEqual(await member.request(schedule, 'PATCH', dates), { updated: true });
  assert.deepEqual(await member.request(schedule, 'PATCH', dates), { updated: false });
  await owner.request(schedule, 'PATCH', { ...dates, target_date: '2040-06-21' }, 409);
  const project = (await owner.request('/api/workspace')).projects.find(project => project.id === id);
  assert.equal(project.start_date, dates.start_date);
  assert.equal(project.target_date, dates.target_date);
  assert.equal(project.name, 'Launch prep');

  assert.deepEqual(await member.request(visibleLink, 'DELETE', {}), { updated: true });
  assert.deepEqual(await member.request(visibleLink, 'DELETE', {}), { updated: false });
  assert.deepEqual((await member.request('/api/workspace')).projectDependencies, []);
});
