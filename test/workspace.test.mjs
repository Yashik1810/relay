import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { deadlineInHours } from '../service-calendar.mjs';

async function startServer(t, onDatabase) {
  const directory = await mkdtemp(join(tmpdir(), 'relay-test-'));
  const database = join(directory, 'workspace.sqlite');
  onDatabase?.(database);
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, RELAY_DB: database, PORT: '0' },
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
  async function send(path, method, headers = {}, body) {
    const response = await fetch(address + path, {
      method, headers: cookie ? { ...headers, Cookie: cookie } : headers, body,
    });
    const session = response.headers.get('set-cookie');
    if (session) cookie = session.split(';')[0];
    return response;
  }
  return {
    async request(path, method = 'GET', body, expected = 200) {
      const headers = body ? { 'Content-Type': 'application/json', Origin: address } : {};
      const response = await send(path, method, headers, body && JSON.stringify(body));
      const payload = await response.json();
      assert.equal(response.status, expected, JSON.stringify(payload));
      return payload;
    },
    file(path, method = 'GET') {
      return send(path, method);
    },
    async upload(name, body, expected = 201, origin = address, path = '/api/attachments') {
      const response = await send(path, 'POST', {
        'Content-Type': 'application/octet-stream', 'X-Relay-Filename': encodeURIComponent(name), Origin: origin,
      }, body);
      const payload = await response.json();
      assert.equal(response.status, expected, JSON.stringify(payload));
      return payload;
    },
    async checkUploadSize(bytes) {
      return new Promise((resolve, reject) => {
        const req = httpRequest(address + '/api/attachments', { method: 'POST', headers: {
          Cookie: cookie, 'Content-Type': 'application/octet-stream', 'Content-Length': bytes, 'X-Relay-Filename': 'large.txt',
        } }, res => {
          res.resume();
          res.once('end', () => {
            resolve(res.statusCode);
            req.destroy();
          });
        });
        req.once('error', reject);
        req.flushHeaders();
      });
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

test('cycle archives retain history and planning auto-archive respects time, linked work, and team rules', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delivery Studio', password });
  const workspace = () => owner.request('/api/workspace');
  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const makeCycle = (name, start, end) => owner.request('/api/cycles', 'POST',
    { name, team_id: 'studio', start_date: day(start), end_date: day(end) }, 201);
  const makeProject = (name, teams, status = 'Done') => owner.request('/api/projects', 'POST', { name, status, team_ids: teams }, 201);
  const makeIssue = (title, fields) => owner.request('/api/issues', 'POST',
    { title, team_id: 'studio', ...fields }, 201);
  const manual = await makeCycle('Historical cycle', -120, -115);
  const eligible = await makeCycle('Completed cycle', -100, -95);
  const blocked = await makeCycle('Cycle with active work', -80, -75);
  const finished = await makeProject('Completed project', ['studio']);
  const { id: delivered } = await owner.request('/api/settings/project-statuses', 'POST', { name: 'Delivered', category: 'completed' }, 201);
  const shared = await makeProject('Shared completed project', ['studio', 'platform'], delivered);
  await owner.request(`/api/settings/project-statuses/${delivered}`, 'PATCH', { archived: true, version: 1 });
  const recent = await makeProject('Recently updated project', ['studio']);
  const issue = await makeIssue('Original cycle issue', { cycle_id: manual.id, status_id: 'studio-done' });
  const done = await makeIssue('Archived work', { cycle_id: eligible.id, project_id: finished.id, status_id: 'studio-done' });
  await makeIssue('Work still under way', { cycle_id: blocked.id });
  await owner.request(`/api/issues/${done.id}/archive`, 'PATCH', { archived: true });
  const current = (await workspace()).cycles.find(item => item.team_id === 'studio' && item.end_date >= day(0));
  const cycleArchive = (cycle, archived, expected = 200) => owner.request(`/api/cycles/${cycle.id}/archive`, 'PATCH', { archived, version: cycle.version }, expected);
  await cycleArchive(current, true, 409);

  const db = new DatabaseSync(filename);
  const old = new Date(Date.now() - 70 * 86_400_000).toISOString();
  for (const cycle of [eligible, blocked]) db.prepare('UPDATE cycles SET updated_at = ? WHERE id = ?').run(old, cycle.id);
  for (const project of [finished, shared]) db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(old, project.id);
  db.prepare(`INSERT INTO cycle_rollovers(cycle_id, next_cycle_id, total, completed, carried, recorded_at)
    VALUES (?, ?, 1, 1, 0, ?)`).run(manual.id, eligible.id, old);
  db.close();
  const manualCycle = (await workspace()).cycles.find(item => item.id === manual.id);
  const archived = await cycleArchive(manualCycle, true);
  assert.ok(archived.archived_at);
  await owner.request(`/api/cycles/${manual.id}`, 'PATCH', {
    name: manualCycle.name, team_id: 'studio', start_date: manualCycle.start_date, end_date: manualCycle.end_date,
  }, 409);
  await owner.request('/api/issues', 'POST', { title: 'New allocation', team_id: 'studio', cycle_id: manual.id }, 400);
  const history = await workspace();
  assert.equal(history.issues.find(item => item.id === issue.id).cycle_id, manual.id);
  assert.equal(history.cycleRollovers.find(item => item.cycle_id === manual.id).completed, 1);
  await cycleArchive({ ...manualCycle, version: manualCycle.version }, false, 409);
  await cycleArchive(archived, false);

  const rules = '/api/settings/teams/studio/issue-rules';
  const input = { archive_days: 30, version: 0 };
  const preview = await owner.request(`${rules}/preview`, 'POST', input);
  assert.deepEqual(preview.cycles, { count: 1, names: ['Completed cycle'] });
  assert.deepEqual(preview.projects, { count: 1, names: ['Completed project'] });
  await owner.request(rules, 'PATCH', input);
  const runRules = () => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e',
      "import { applyIssueRules } from './issue-rules.mjs'; console.log(JSON.stringify(applyIssueRules()));"], {
      cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.deepEqual(runRules(), ['studio']);
  const after = await workspace();
  const autoCycle = after.cycles.find(item => item.id === eligible.id);
  const autoProject = after.projects.find(item => item.id === finished.id);
  assert.ok(autoCycle.archived_at);
  assert.ok(autoProject.archived_at);
  assert.equal(after.cycles.find(item => item.id === blocked.id).archived_at, null);
  assert.equal(after.cycles.find(item => item.id === manual.id).archived_at, null);
  assert.equal(after.projects.find(item => item.id === shared.id).archived_at, null);
  assert.equal(after.projects.find(item => item.id === recent.id).archived_at, null);
  assert.equal(after.issues.find(item => item.id === done.id).cycle_id, eligible.id);
  assert.equal(after.issues.find(item => item.id === done.id).project_id, finished.id);
  assert.deepEqual(runRules(), []);
  await cycleArchive(autoCycle, false);
  await owner.request(`/api/projects/${finished.id}/archive`, 'PATCH', { archived: false, version: autoProject.version });
  await owner.request('/api/settings/teams/platform/issue-rules', 'PATCH', input);
  assert.deepEqual(runRules().sort(), ['platform', 'studio']);
  const restored = await workspace();
  assert.equal(restored.cycles.find(item => item.id === eligible.id).archived_at, null);
  assert.equal(restored.projects.find(item => item.id === finished.id).archived_at, null);
  assert.ok(restored.projects.find(item => item.id === shared.id).archived_at);
});

test('project archive and recovery preserve linked work and expiry detaches surviving issues', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Portfolio Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const { id } = await owner.request('/api/projects', 'POST', {
    name: 'Launch review', description: 'Review the release.', team_ids: ['studio', 'platform'],
  }, 201);
  const path = `/api/projects/${id}`;
  const milestone = await owner.request(`${path}/milestones`, 'POST', { name: 'Pilot' }, 201);
  const resource = await owner.request(`${path}/resources`, 'POST', { name: 'Readiness plan', url: 'https://example.test/plan' }, 201);
  const file = await owner.upload('Readiness.txt', 'Readiness notes', 201, address, `${path}/files`);
  await owner.request(`${path}/updates`, 'POST', { body: 'Ready for the pilot.', health: 'on_track' }, 201);
  const issue = await owner.request('/api/issues', 'POST', {
    title: 'Confirm milestone', team_id: 'studio', project_id: id, milestone_id: milestone.id,
  }, 201);
  const { id: documentId } = await owner.request('/api/documents', 'POST', {
    title: 'Project handover', body: 'Handover notes.', scope_kind: 'project', scope_id: id,
  }, 201);
  await owner.request(`/api/projects/library/dependencies/${id}`, 'PATCH', {});
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.equal(await (await member.file(file.url)).text(), 'Readiness notes');
  await member.upload('No access.txt', 'No access', 404, address, `${path}/files`);
  await member.request(`${path}/files/${file.id}`, 'DELETE', {}, 404);
  await member.request('/api/issues', 'POST', { title: 'Reused file', team_id: 'studio', description: `[File](${file.url})` }, 422);
  const state = () => owner.request('/api/workspace');
  const project = async () => (await state()).projects.find(item => item.id === id);
  assert.equal((await member.request('/api/workspace')).projects.find(item => item.id === id).can_manage, false);
  const original = await project();
  await member.request(`${path}/status`, 'PATCH', { status: 'Done', version: original.version }, 404);
  await owner.request(`${path}/status`, 'PATCH', { status: 'Done', version: original.version - 1 }, 409);
  assert.deepEqual(await owner.request(`${path}/status`, 'PATCH', { status: 'Planned', version: original.version }), { updated: false });
  assert.deepEqual(await owner.request(`${path}/status`, 'PATCH', { status: 'In progress', version: original.version }), { updated: true });
  const started = await project();
  assert.equal(started.status, 'In progress');
  assert.ok(started.start_date);
  assert.deepEqual([started.description, started.priority, started.target_date], [original.description, original.priority, original.target_date]);
  const archive = (actor, archived, version, expected = 200) => actor.request(`${path}/archive`, 'PATCH', { archived, version }, expected);
  const remove = (actor, deleted, version, expected = 200) => actor.request(`${path}/deleted`, 'PATCH', { deleted, version }, expected);
  await archive(member, true, started.version, 404);
  await archive(owner, true, started.version + 1, 409);
  const archived = await archive(owner, true, started.version);
  assert.ok(archived.archived_at);
  assert.equal((await project()).can_edit, false);
  await owner.request(`${path}/status`, 'PATCH', { status: 'Done', version: archived.version }, 404);
  assert.equal((await owner.request(`/api/documents/${documentId}`)).can_edit, false);
  await owner.request(`${path}/resources`, 'POST', { name: 'Unavailable', url: 'https://example.test/new' }, 404);
  await owner.upload('Archived.txt', 'Archived', 404, address, `${path}/files`);
  assert.equal((await owner.file(file.url)).status, 200);
  await owner.request('/api/issues', 'POST', { title: 'New assignment', team_id: 'studio', project_id: id }, 400);
  const stillLinked = await owner.request(`/api/issues/${issue.id}`, 'PATCH', { title: 'Retitled while archived' });
  assert.equal(stillLinked.project_id, id);
  const deleted = await remove(owner, true, archived.version);
  const hidden = await state();
  assert.ok(!hidden.documents.some(item => item.id === documentId));
  await owner.request(`/api/documents/${documentId}`, 'GET', undefined, 404);
  assert.equal(hidden.projects.some(item => item.id === id), false);
  assert.equal(hidden.projectTeams.some(link => link.project_id === id), false);
  assert.equal(hidden.projectResources.some(item => item.project_id === id), false);
  assert.equal(hidden.projectFiles.some(item => item.id === file.id), false);
  assert.equal((await owner.file(file.url)).status, 404);
  assert.equal(hidden.projectUpdates.some(item => item.project_id === id), false);
  assert.equal(hidden.milestones.some(item => item.project_id === id), false);
  assert.equal(hidden.projectDependencies.some(item => item.blocked_id === id), false);
  assert.equal(hidden.issues.find(item => item.id === issue.id).project_id, null);
  assert.equal(hidden.deletedProjects.find(item => item.id === id).name, 'Launch review');
  assert.deepEqual((await member.request('/api/workspace')).deletedProjects, []);
  await remove(member, false, deleted.version, 404);
  await owner.request(`/api/issues/${issue.id}`, 'PATCH', { title: 'Retitled while deleted', project_id: null, milestone_id: null });
  await remove(owner, false, archived.version, 409);
  const recovered = await remove(owner, false, deleted.version);
  const visible = await state();
  assert.equal((await owner.request(`/api/documents/${documentId}`)).body, 'Handover notes.');
  assert.equal(recovered.archived_at, archived.archived_at);
  assert.equal(visible.issues.find(item => item.id === issue.id).milestone_id, milestone.id);
  assert.equal(visible.projectResources.find(item => item.id === resource.id).name, 'Readiness plan');
  assert.equal(visible.projectFiles.find(item => item.id === file.id).name, 'Readiness.txt');
  assert.ok(visible.projectUpdates.some(item => item.project_id === id && item.body === 'Ready for the pilot.'));
  assert.ok(visible.projectDependencies.some(item => item.blocked_id === id));
  const restored = await archive(owner, false, recovered.version);
  assert.equal((await project()).can_edit, true);
  await remove(owner, true, restored.version);

  const db = new DatabaseSync(filename);
  db.prepare('UPDATE projects SET deleted_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, id);
  assert.deepEqual((await state()).deletedProjects, []);
  const purge = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { purgeDeletedProjects } from './project-lifecycle.mjs'; purgeDeletedProjects();"], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
  });
  assert.equal(purge.status, 0, purge.stderr);
  assert.equal(db.prepare('SELECT id FROM projects WHERE id = ?').get(id), undefined);
  assert.equal(db.prepare('SELECT id FROM documents WHERE id = ?').get(documentId), undefined);
  assert.equal(db.prepare('SELECT id FROM attachments WHERE id = ?').get(file.id), undefined);
  assert.deepEqual({ ...db.prepare('SELECT title, project_id, milestone_id FROM issues WHERE id = ?').get(issue.id) },
    { title: 'Retitled while deleted', project_id: null, milestone_id: null });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});

test('team issue rules preview and apply closure and archive with lifecycle safeguards', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Issue Rules Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const api = '/api/settings/teams/studio/issue-rules';
  const statuses = '/api/settings/teams/studio/statuses';
  const status = await owner.request(statuses, 'POST', { name: 'Closed as stale', category: 'canceled', color: 'blue' }, 201);
  const initial = await owner.request(api);
  const rule = { close_days: 30, close_status_id: status.id, archive_days: 30, version: initial.version };
  await member.request(api, 'GET', undefined, 403);
  await member.request(`${api}/preview`, 'POST', rule, 403);
  await owner.request(api, 'PATCH', { ...rule, close_status_id: 'platform-canceled' }, 400);
  await owner.request(api, 'PATCH', { ...rule, close_days: 0 }, 400);
  assert.equal(initial.close_days, null);

  const create = (title, fields = {}) => owner.request('/api/issues', 'POST', { title, team_id: 'studio', ...fields }, 201);
  const stale = await create('Old issue');
  const parent = await create('Old parent');
  const child = await create('Old child', { parent_id: parent.id });
  const project = await create('Open project issue', { project_id: 'onboarding' });
  const done = await create('Closed project issue', { project_id: 'onboarding', status_id: 'studio-done' });
  const blocked = await create('Blocked parent');
  await create('Fresh child', { parent_id: blocked.id });
  const closedChild = await create('Closed child under open parent', { parent_id: blocked.id, status_id: 'studio-done' });
  const closedParent = await create('Closed parent with work left', { status_id: 'studio-done' });
  await create('Open child under closed parent', { parent_id: closedParent.id });
  const date = delta => new Date(Date.now() + delta * 86_400_000).toISOString().slice(0, 10);
  const future = await create('Issue due in the future', { due_date: date(10) });
  const before = await owner.request('/api/workspace');
  const cycle = before.cycles.find(item => item.team_id === 'studio' && item.end_date >= date(0));
  assert.ok(cycle);
  const cyclical = await create('Open issue in a cycle', { cycle_id: cycle.id });
  const closedCycle = await create('Closed issue in a cycle', { cycle_id: cycle.id, status_id: 'studio-done' });
  const db = new DatabaseSync(filename);
  const old = new Date(Date.now() - 60 * 86_400_000).toISOString();
  for (const issue of [stale, parent, child, project, done, blocked, closedChild, closedParent, future, cyclical, closedCycle]) {
    db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(old, issue.id);
  }
  db.close();
  const preview = await owner.request(`${api}/preview`, 'POST', rule);
  assert.deepEqual(preview.close.issues.map(issue => issue.identifier).sort(), [stale, parent, child].map(issue => issue.identifier).sort());
  assert.deepEqual(preview.archive.issues.map(issue => issue.identifier), [done.identifier]);
  assert.equal((await owner.request('/api/workspace')).issues.find(issue => issue.id === stale.id).status_id, stale.status_id);
  const saved = await owner.request(api, 'PATCH', rule);
  await owner.request(api, 'PATCH', rule, 409);

  const tick = time => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { applyIssueRules } from './issue-rules.mjs';
      console.log(JSON.stringify(applyIssueRules(${time})));
    `], { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const time = Date.now();
  assert.deepEqual(tick(time), ['studio']);
  assert.deepEqual(tick(time), []);
  const state = await owner.request('/api/workspace');
  for (const issue of [stale, parent, child]) {
    assert.equal(state.issues.find(item => item.id === issue.id).status_id, status.id);
    assert.ok(state.activity.some(item => item.issue_id === issue.id && item.actor_id === 'issue-rules' && item.body === 'automatically closed this issue'));
    assert.equal(state.inbox.find(item => item.issue_id === issue.id)?.kind, 'auto_closed');
  }
  assert.equal(state.inbox.find(item => item.issue_id === done.id)?.kind, 'auto_archived');
  assert.ok(state.issues.find(item => item.id === done.id).archived_at);
  for (const issue of [project, blocked, closedParent, closedChild, future, cyclical, closedCycle]) {
    const current = state.issues.find(item => item.id === issue.id);
    assert.equal(current.status_id, issue.status_id);
    assert.equal(current.archived_at, null);
  }
  assert.deepEqual((await member.request('/api/workspace')).inbox, []);
  assert.ok(!state.assignable.studio.includes('issue-rules'));
  await owner.request(`/api/issues/${done.id}/archive`, 'PATCH', { archived: false });
  assert.deepEqual(tick(time), []);
  await owner.request(`${statuses}/${status.id}`, 'DELETE', { replacement_id: 'studio-canceled' });
  const remapped = await owner.request(api);
  assert.equal(remapped.close_status_id, 'studio-canceled');
  assert.ok(remapped.version > saved.version);
  await owner.request(api, 'PATCH', { version: remapped.version, close_days: null, archive_days: null });
  assert.deepEqual(tick(time + 120 * 86_400_000), []);
});

test('recurring issues keep their local schedule and create each overdue occurrence once', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Planning Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await guest.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Guest', password });
  const rule = { frequency: 'month', interval: 1, start_date: '2040-01-31', local_time: '09:00', time_zone: 'America/New_York', max_runs: 3 };
  const expected = ['2040-01-31T14:00:00.000Z', '2040-02-29T14:00:00.000Z', '2040-03-31T13:00:00.000Z'];
  const preview = '/api/issue-recurrences/preview';
  const { dates } = await owner.request(preview, 'POST', { rule });
  assert.deepEqual(dates.map(at => new Date(at).toISOString()), expected);
  await owner.request(preview, 'POST', { rule: { ...rule, time_zone: 'Not/AZone' } }, 400);
  await owner.request(preview, 'POST', { rule: { ...rule, end_date: '2040-01-31' } }, 400);
  const end = await owner.request(preview, 'POST', { rule: { ...rule, max_runs: null, end_date: '2040-02-29' } });
  assert.deepEqual(end.dates, dates.slice(0, 2));
  const gap = await owner.request(preview, 'POST', {
    rule: { ...rule, frequency: 'day', start_date: '2040-03-11', local_time: '02:30', max_runs: 2 },
  });
  assert.deepEqual(gap.dates.map(at => new Date(at).toISOString()), ['2040-03-11T07:30:00.000Z', '2040-03-12T06:30:00.000Z']);
  const overlap = await owner.request(preview, 'POST', {
    rule: { ...rule, frequency: 'day', start_date: '2040-11-04', local_time: '01:30', max_runs: 2 },
  });
  assert.deepEqual(overlap.dates.map(at => new Date(at).toISOString()), ['2040-11-04T05:30:00.000Z', '2040-11-05T06:30:00.000Z']);

  const resources = [{ name: 'Review checklist', url: 'https://example.test/checklist' }];
  const values = { title: 'Check quarterly controls', team_id: 'studio', description: 'Inspect the checks.', recurrence: rule, resources };
  const saved = await owner.request('/api/drafts', 'POST', { id: randomUUID(), values }, 201);
  assert.deepEqual(saved.values.recurrence, { ...rule, end_date: null });
  await guest.request('/api/issues', 'POST', values, 403);
  const source = await owner.request('/api/issues', 'POST', { ...values, draft_id: saved.id, draft_version: saved.version }, 201);
  const path = `/api/issues/${source.id}`;
  const workspace = () => owner.request('/api/workspace');
  const recurrence = async () => (await workspace()).issueRecurrences.find(entry => entry.source_id === source.id);
  const first = await recurrence();
  assert.equal(first.next_run, dates[0]);
  assert.deepEqual((await guest.request('/api/workspace')).issueRecurrences, []);
  const patch = (body, expectedStatus = 200) => owner.request(`${path}/recurrence`, 'PATCH', body, expectedStatus);
  await patch({ paused: true, version: first.version + 1 }, 409);
  const paused = await patch({ paused: true, version: first.version });
  const runMaintenance = time => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { maintainIssueRecurrences } from './server.mjs';
      console.log(JSON.stringify(maintainIssueRecurrences(${time})));
      process.exit(0);
    `], { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename, PORT: '0' }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  assert.deepEqual(runMaintenance(dates[2] + 1000), []);
  assert.equal((await recurrence()).generated_count, 0);
  const resumed = await patch({ paused: false, version: paused.version });
  assert.equal(resumed.next_run, dates[0]);
  await owner.request(path, 'PATCH', { title: 'Check production controls', priority: 2 });
  assert.deepEqual(runMaintenance(dates[2] + 1000), ['studio']);
  assert.deepEqual(runMaintenance(dates[2] + 1000), []);
  const result = await workspace();
  const occurrences = result.issueOccurrences.filter(entry => entry.source_id === source.id);
  assert.deepEqual(occurrences.map(entry => entry.scheduled_at).sort((a, b) => a - b), dates);
  for (const entry of occurrences) {
    const issue = result.issues.find(row => row.id === entry.issue_id);
    assert.equal(issue.title, 'Check production controls');
    assert.equal(issue.priority, 2);
    assert.equal(issue.status_id, 'studio-backlog');
    assert.equal(issue.description, values.description);
    assert.deepEqual(result.issueResources.filter(link => link.issue_id === issue.id).map(({ name, url }) => ({ name, url })), resources);
  }
  const finished = await recurrence();
  assert.equal(finished.generated_count, 3);
  assert.equal(finished.next_run, null);
  await owner.request(`${path}/recurrence`, 'DELETE', { version: finished.version });
  assert.equal(await recurrence(), undefined);
  assert.equal((await workspace()).issueOccurrences.filter(entry => entry.source_id === source.id).length, 3);

  await patch({ rule });
  await owner.request(`${path}/archive`, 'PATCH', { archived: true });
  assert.equal((await recurrence()).paused, 1);
  await patch({ paused: false, version: (await recurrence()).version }, 409);
  await owner.request(`${path}/archive`, 'PATCH', { archived: false });
  await patch({ paused: false, version: (await recurrence()).version });
  await owner.request(`${path}/move`, 'PATCH', { team_id: 'platform' });
  assert.equal((await recurrence()).pause_reason, 'The source issue moved to a different team.');
});

test('team hierarchy completion rules apply to issue and bulk edits with scoped safeguards', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Hierarchy rules', password });
  const path = '/api/settings/teams/studio/issue-rules';
  const statuses = '/api/settings/teams/studio/statuses';
  const { id: complete } = await owner.request(statuses, 'POST', { name: 'Verified', category: 'completed', color: 'blue' }, 201);
  const make = (title, parent_id, status_id) => owner.request('/api/issues', 'POST', { title, parent_id, status_id, team_id: 'studio' }, 201);
  const edit = (issue, status_id) => owner.request(`/api/issues/${issue.id}`, 'PATCH', { status_id });
  const state = () => owner.request('/api/workspace');
  const statusFor = async issue => (await state()).issues.find(item => item.id === issue.id).status_id;
  const root = await make('Parent');
  const first = await make('First child', root.id);
  const last = await make('Last child', root.id);
  await edit(first, 'studio-done');
  assert.equal(await statusFor(root), 'studio-backlog');
  const rule = { version: 0, complete_parent: true, complete_children: false, completion_status_id: complete };
  await owner.request(path, 'PATCH', { ...rule, completion_status_id: 'studio-todo' }, 400);
  const enabled = await owner.request(path, 'PATCH', rule);
  await owner.request(path, 'PATCH', rule, 409);
  assert.equal(await statusFor(root), 'studio-backlog');
  await owner.request('/api/issues/bulk', 'PATCH', { ids: [last.id], property: 'status', value: 'Done' });
  assert.equal(await statusFor(root), complete);
  assert.ok((await state()).activity.some(entry => entry.issue_id === root.id && entry.actor_id === 'issue-rules'));

  const nextRule = await owner.request(path, 'PATCH', { ...rule, version: enabled.version, complete_children: true });
  const top = await make('Root with grandchildren');
  const child = await make('Open child', top.id);
  const grandchild = await make('Open grandchild', child.id);
  const canceled = await make('Canceled child', top.id, 'studio-canceled');
  const archived = await make('Archived child', top.id);
  await owner.request(`/api/issues/${archived.id}/archive`, 'PATCH', { archived: true });
  await edit(top, 'studio-done');
  assert.equal(await statusFor(top), 'studio-done');
  assert.equal(await statusFor(child), complete);
  assert.equal(await statusFor(grandchild), complete);
  assert.equal(await statusFor(canceled), 'studio-canceled');
  assert.equal(await statusFor(archived), 'studio-backlog');

  const mixed = await make('Cross-team parent');
  const local = await make('Local child', mixed.id);
  const moved = await make('Moved child', mixed.id);
  await owner.request(`/api/issues/${moved.id}/move`, 'PATCH', { team_id: 'platform' });
  await edit(local, 'studio-done');
  assert.equal(await statusFor(mixed), 'studio-backlog');
  await edit(mixed, 'studio-done');
  assert.equal(await statusFor(moved), 'platform-backlog');

  await owner.request(`${statuses}/${complete}`, 'DELETE', { replacement_id: 'studio-done' });
  const remapped = await owner.request(path);
  assert.equal(remapped.completion_status_id, 'studio-done');
  assert.equal(remapped.version, nextRule.version + 1);
  const compatible = await owner.request(path, 'PATCH', { version: remapped.version, archive_days: 90 });
  assert.equal(compatible.complete_parent, 1);
  assert.equal(compatible.complete_children, 1);
});

test('sub-issue order is shared without exposing private siblings or changing the issue list order', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Hierarchy', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const create = (title, parent_id) => owner.request('/api/issues', 'POST', { title, parent_id, team_id: 'studio' }, 201);
  const root = await create('Parent');
  const first = await create('First sub-issue', root.id);
  const restricted = await create('Private sub-issue', root.id);
  const last = await create('Last sub-issue', root.id);
  const other = await create('Another parent');
  await owner.request(`/api/issues/${restricted.id}/move`, 'PATCH', { team_id: 'platform' });
  const children = state => state.issues.filter(issue => issue.parent_id === root.id).sort((a, b) => a.sub_issue_rank - b.sub_issue_rank);
  const read = viewer => viewer.request('/api/workspace');
  const order = async viewer => children(await read(viewer)).map(issue => issue.id);
  const reorder = (viewer, child_id, direction, expected, status = 200) => viewer.request(`/api/issues/${root.id}/sub-issues/order`, 'PATCH', { child_id, direction, expected }, status);
  assert.deepEqual(await order(owner), [first.id, restricted.id, last.id]);
  const memberBefore = children(await read(member));
  assert.deepEqual(memberBefore.map(issue => [issue.id, issue.sub_issue_rank]), [[first.id, 0], [last.id, 1]]);
  assert.ok(memberBefore.every(issue => !Object.hasOwn(issue, 'sub_issue_position')));
  await reorder(member, restricted.id, 'earlier', [first.id, last.id], 404);
  assert.deepEqual(await reorder(member, last.id, 'earlier', [first.id, last.id]), { moved: true });
  assert.deepEqual(await order(owner), [last.id, restricted.id, first.id]);
  const memberAfter = children(await read(member));
  assert.deepEqual(memberAfter.map(issue => issue.id), [last.id, first.id]);
  assert.deepEqual(memberAfter.map(issue => [issue.manual_rank, issue.updated_at]), memberBefore.toReversed().map(issue => [issue.manual_rank, issue.updated_at]));
  await reorder(owner, last.id, 'later', [first.id, restricted.id, last.id], 409);
  await owner.request(`/api/issues/${last.id}`, 'PATCH', { parent_id: other.id });
  await reorder(member, first.id, 'earlier', [last.id, first.id], 409);
  await owner.request(`/api/issues/${last.id}`, 'PATCH', { parent_id: root.id });
  assert.deepEqual(await order(owner), [restricted.id, first.id, last.id]);
  await owner.request(`/api/issues/${root.id}/archive`, 'PATCH', { archived: true });
  await reorder(member, last.id, 'earlier', [first.id, last.id], 409);
});

test('bulk issue deletion and recovery are atomic across stale, restricted and expired issues', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Bulk recovery', password });
  for (const [viewer, role] of [[member, 'member'], [guest, 'guest']]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: `${role}@example.test`, role, team_ids: ['studio'] }, 201);
    await viewer.request('/api/invitations/accept', 'POST', { token: invite.token, name: role, password });
  }
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const make = (title, team_id) => owner.request('/api/issues', 'POST', { title, team_id }, 201);
  const first = await make('Public recovery', 'studio');
  const temporary = await make('Private recovery', 'platform');
  const archived = await owner.request(`/api/issues/${temporary.id}/archive`, 'PATCH', { archived: true });
  const bulk = (viewer, values, deleted, status = 200) => viewer.request('/api/issues/bulk-deleted', 'PATCH', {
    issues: values.map(({ id, updated_at }) => ({ id, updated_at })), deleted,
  }, status);
  const workspace = () => owner.request('/api/workspace');
  await bulk(guest, [first], true, 403);
  await bulk(member, [first, archived], true, 404);
  await bulk(owner, [first, first], true, 400);
  await bulk(owner, [first, temporary], true, 409);
  assert.deepEqual((await workspace()).deletedIssues, []);
  const removed = (await bulk(owner, [first, archived], true)).issues;
  assert.equal(removed.length, 2);
  assert.deepEqual((await member.request('/api/workspace')).deletedIssues.map(issue => issue.id), [first.id]);
  await bulk(member, removed, false, 404);
  await bulk(owner, [removed[0], archived], false, 409);
  assert.equal((await workspace()).deletedIssues.length, 2);
  const recovered = (await bulk(owner, removed, false)).issues;
  assert.equal(recovered[0].archived_at, null);
  assert.equal(recovered[1].archived_at, archived.archived_at);
  assert.deepEqual((await workspace()).deletedIssues, []);
  const again = (await bulk(owner, recovered, true)).issues;
  const db = new DatabaseSync(filename);
  try {
    db.prepare('UPDATE issues SET deleted_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, archived.id);
    await bulk(owner, again, false, 404);
    assert.deepEqual((await workspace()).deletedIssues.map(issue => issue.id), [first.id]);
  } finally { db.close(); }
});

test('deleted issues can be recovered for 30 days and expiry cleans up linked records', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const guest = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Recovery Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', {
    email: 'guest@example.test', role: 'guest', team_ids: ['studio'],
  }, 201);
  await guest.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Guest', password });
  const guestId = (await guest.request('/api/workspace')).viewer;
  const memberInvite = await owner.request('/api/settings/invitations', 'POST', {
    email: 'member@example.test', role: 'member', team_ids: [],
  }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: memberInvite.token, name: 'Member', password });
  const statuses = '/api/settings/teams/studio/statuses';
  const status = await owner.request(statuses, 'POST', { name: 'Ready for review', category: 'unstarted', color: 'blue' }, 201);
  const file = await owner.upload('Plan.txt', 'Rollout details');
  const resources = [{ name: 'Rollout guide', url: 'https://example.test/rollout' }];
  const issue = await owner.request('/api/issues', 'POST', {
    title: 'Plan the rollout', description: `[Plan](${file.url})`, team_id: 'studio', status_id: status.id, resources,
  }, 201);
  const path = `/api/issues/${issue.id}`;
  const child = await owner.request('/api/issues', 'POST', { title: 'Ship the rollout', team_id: 'studio', parent_id: issue.id }, 201);
  const duplicate = await owner.request('/api/issues', 'POST', { title: 'Extra rollout issue', team_id: 'studio' }, 201);
  await owner.request(`/api/issues/${duplicate.id}/duplicate`, 'PATCH', { duplicate_of_id: issue.id });
  await owner.request(`${path}/relations`, 'POST', { target_id: child.id, kind: 'related' }, 201);
  await owner.request(`${path}/activity`, 'POST', { body: 'Keep this discussion.' }, 201);
  const archived = await owner.request(`${path}/archive`, 'PATCH', { archived: true });
  const state = () => owner.request('/api/workspace');
  const setDeleted = (actor, deleted, if_updated_at, status = 200) => actor.request(`${path}/deleted`, 'PATCH', { deleted, if_updated_at }, status);
  await setDeleted(guest, true, archived.updated_at, 403);
  await setDeleted(owner, true, issue.updated_at, 409);
  const deleted = await setDeleted(owner, true, archived.updated_at);
  const snapshot = await state();
  const [entry] = snapshot.deletedIssues;
  assert.equal(entry.recover_until - entry.deleted_at, 30 * 86_400_000);
  assert.equal(entry.id, issue.id);
  assert.equal(Object.hasOwn(entry, 'description'), false);
  assert.equal(snapshot.issues.find(item => item.id === child.id).parent_id, null);
  assert.equal(snapshot.issues.find(item => item.id === duplicate.id).duplicate_of_id, null);
  assert.ok(!snapshot.activity.some(item => item.issue_id === issue.id));
  assert.ok(!snapshot.issueRelations.some(item => item.source_id === issue.id || item.target_id === issue.id));
  assert.ok(!snapshot.issueAttachments.some(item => item.id === file.id));
  assert.ok(!snapshot.issueResources.some(item => item.issue_id === issue.id));
  assert.equal((await owner.file(file.url)).status, 404);
  assert.deepEqual((await guest.request('/api/workspace')).deletedIssues, []);
  assert.equal((await member.request('/api/workspace')).deletedIssues[0].id, issue.id);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [guestId] });
  assert.deepEqual((await member.request('/api/workspace')).deletedIssues, []);
  await setDeleted(member, false, deleted.updated_at, 404);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'workspace', member_ids: [guestId] });
  await owner.request(path, 'PATCH', { title: 'Edit deleted issue' }, 404);
  await owner.request(`${path}/activity`, 'POST', { body: 'Post on deleted issue' }, 404);

  await setDeleted(owner, false, archived.updated_at, 409);
  await owner.request(`${statuses}/${status.id}`, 'DELETE', { replacement_id: 'studio-todo' });
  await setDeleted(owner, false, deleted.updated_at, 409);
  await setDeleted(owner, false, (await state()).deletedIssues[0].updated_at);
  const restored = await state();
  assert.equal(restored.issues.find(item => item.id === issue.id).archived_at, archived.archived_at);
  assert.equal(restored.issues.find(item => item.id === issue.id).status_id, 'studio-todo');
  assert.equal(restored.issues.find(item => item.id === child.id).parent_id, issue.id);
  assert.equal(restored.issues.find(item => item.id === duplicate.id).duplicate_of_id, issue.id);
  assert.ok(restored.activity.some(item => item.issue_id === issue.id && item.body === 'Keep this discussion.'));
  assert.equal(await (await guest.file(file.url)).text(), 'Rollout details');
  assert.deepEqual(restored.issueResources.filter(link => link.issue_id === issue.id).map(({ name, url }) => ({ name, url })), resources);
  const current = restored.issues.find(item => item.id === issue.id);
  const deletedAgain = await setDeleted(owner, true, current.updated_at);

  const db = new DatabaseSync(filename);
  db.prepare('UPDATE issues SET deleted_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, issue.id);
  assert.deepEqual((await state()).deletedIssues, []);
  await setDeleted(owner, false, deletedAgain.updated_at, 404);
  const purge = spawnSync(process.execPath, ['--input-type=module', '-e', "import { purgeDeletedIssues } from './issue-retention.mjs'; purgeDeletedIssues();"], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
  });
  assert.equal(purge.status, 0, purge.stderr);
  assert.equal(db.prepare('SELECT id FROM issues WHERE id = ?').get(issue.id), undefined);
  assert.equal(db.prepare('SELECT id FROM attachments WHERE id = ?').get(file.id), undefined);
  assert.equal(db.prepare('SELECT id FROM issue_resources WHERE issue_id = ?').get(issue.id), undefined);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
  const survivors = await state();
  assert.equal(survivors.issues.find(item => item.id === child.id).parent_id, null);
  assert.equal(survivors.issues.find(item => item.id === duplicate.id).status_id, duplicate.status_id);
});

test('attachments are private in drafts and follow issue and comment access after publication', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const stranger = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Attachment Studio', password });
  const invitation = await owner.request('/api/settings/invitations', 'POST', { email: 'reader@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invitation.token, name: 'Reader', password });
  await stranger.upload('test.txt', 'test', 401);
  await owner.upload('empty.txt', '', 400);
  await owner.upload('test.txt', 'test', 403, 'http://example.test');
  assert.equal(await owner.checkUploadSize(10 * 1024 * 1024 + 1), 413);
  const contents = 'Ready for review.\n';
  const file = await owner.upload('Résumé.txt', contents);
  const link = `[Résumé](${file.url})`;
  assert.equal(file.image, false);
  assert.equal(await (await owner.file(file.url)).text(), contents);
  assert.equal((await member.file(file.url)).status, 404);
  assert.equal((await stranger.file(file.url)).status, 401);
  assert.deepEqual((await owner.request('/api/workspace')).issueAttachments, []);
  await member.request('/api/issues', 'POST', { team_id: 'studio', title: 'Unavailable attachment', description: link }, 422);

  const draftId = randomUUID();
  const values = { title: 'Launch checklist', team_id: 'studio', description: link };
  const saved = await owner.request('/api/drafts', 'POST', { id: draftId, values }, 201);
  const secondSession = client(address);
  await secondSession.request('/api/sign-in', 'POST', { email: 'owner@example.test', password });
  assert.equal((await secondSession.request(`/api/drafts/${draftId}`)).values.description, link);
  assert.equal(await (await secondSession.file(file.url)).text(), contents);
  assert.equal((await member.file(file.url)).status, 404);
  const issue = await owner.request('/api/issues', 'POST', { ...values, draft_id: draftId, draft_version: saved.version }, 201);
  const path = `/api/issues/${issue.id}`;
  const download = await member.file(file.url);
  assert.equal(await download.text(), contents);
  assert.equal(download.headers.get('content-type'), 'application/octet-stream');
  assert.match(download.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''R%C3%A9sum%C3%A9\.txt$/);
  const head = await member.file(file.url, 'HEAD');
  assert.equal(Number(head.headers.get('content-length')), Buffer.byteLength(contents));
  assert.equal(await head.text(), '');
  assert.deepEqual((await member.request('/api/workspace')).issueAttachments, [{ issue_id: issue.id, id: file.id, name: file.name, size: file.size }]);

  const imageContents = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+l3ioAAAAASUVORK5CYII=', 'base64');
  const image = await owner.upload('Example.png', imageContents);
  const imageLink = `![Example](${image.url})`;
  const { activity_id: comment } = await owner.request(`${path}/activity`, 'POST', { body: imageLink }, 201);
  const preview = await member.file(image.url);
  assert.equal(preview.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), imageContents);
  assert.equal((await member.file(image.url + '?download=1')).headers.get('content-type'), 'application/octet-stream');
  await owner.request(`${path}/comments/${comment}`, 'PATCH', { body: 'Image was replaced.', revision: 1 });
  assert.equal((await member.file(image.url)).status, 404);
  assert.equal((await owner.file(image.url)).status, 200);
  await owner.request(`${path}/comments/${comment}`, 'PATCH', { body: imageLink, revision: 2 });
  assert.equal((await member.file(image.url)).status, 200);
  await owner.request(`${path}/comments/${comment}`, 'DELETE', { revision: 3 });
  assert.equal((await owner.file(image.url)).status, 404);

  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.equal((await member.file(file.url)).status, 404);
  assert.deepEqual((await member.request('/api/workspace')).issueAttachments, []);
  await owner.request(`${path}/move`, 'PATCH', { team_id: 'platform' });
  assert.equal(await (await member.file(file.url)).text(), contents);
  await owner.request(path, 'PATCH', { description: 'The checklist is ready.' });
  assert.equal((await owner.file(file.url)).status, 404);
});

test('threaded replies and reactions follow comment access and deletion', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Discussion Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const memberId = (await member.request('/api/workspace')).viewer;
  const issue = await owner.request('/api/issues', 'POST', { title: 'Review the rollout', team_id: 'studio' }, 201);
  const path = `/api/issues/${issue.id}`;
  const { activity_id: root } = await owner.request(`${path}/activity`, 'POST', { body: 'Can you verify the checklist?' }, 201);
  const { activity_id: reply } = await member.request(`${path}/activity`, 'POST', { body: '**Verified** in staging.', reply_to_id: root }, 201);
  const ownerState = await owner.request('/api/workspace');
  assert.ok(ownerState.activity.some(entry => entry.id === reply && entry.reply_to_id === root));
  const replyNotice = ownerState.inbox.find(entry => entry.issue_id === issue.id);
  assert.equal(replyNotice.kind, 'reply');
  assert.equal(replyNotice.activity_id, reply);
  await member.request(`${path}/activity`, 'POST', { body: 'Reply to a reply', reply_to_id: reply }, 400);
  await member.request('/api/issues/PLT-7/activity', 'POST', { body: 'Reply to a different issue', reply_to_id: root }, 404);

  const reaction = `${path}/comments/${root}/reaction`;
  await member.request(reaction, 'PATCH', { emoji: 'text', active: true }, 400);
  const react = (user, active) => user.request(reaction, 'PATCH', { emoji: '👍🏽', active });
  await Promise.all([react(member, true), react(member, true), react(owner, true)]);
  assert.equal((await member.request('/api/workspace')).commentReactions.filter(entry => entry.activity_id === root).length, 2);
  await react(owner, false);
  assert.deepEqual((await owner.request('/api/workspace')).commentReactions, [{ activity_id: root, person_id: memberId, emoji: '👍🏽' }]);
  assert.deepEqual((await owner.request('/api/workspace')).inbox.find(entry => entry.issue_id === issue.id), replyNotice);
  await owner.request(`${path}/comments/${reply}/reaction`, 'PATCH', { emoji: '🎉', active: true });
  await member.request(`${path}/comments/${reply}`, 'PATCH', { body: 'Verified in production.', revision: 1 });
  assert.equal((await member.request(`${path}/comments/${reply}/history`)).versions[0].body, '**Verified** in staging.');

  await owner.request(`${path}/archive`, 'PATCH', { archived: true });
  await member.request(`${path}/activity`, 'POST', { body: 'Archived reply', reply_to_id: root }, 409);
  await member.request(reaction, 'PATCH', { emoji: '👍🏽', active: false }, 409);
  await owner.request(`${path}/archive`, 'PATCH', { archived: false });
  await owner.request(`${path}/comments/${root}`, 'DELETE', { revision: 1 });
  const thread = (await member.request('/api/workspace')).activity.filter(entry => [root, reply].includes(entry.id));
  assert.deepEqual(thread.map(entry => entry.body), ['', 'Verified in production.']);
  assert.ok(thread[0].deleted_at);
  assert.equal((await member.request('/api/workspace')).commentReactions.some(entry => entry.activity_id === root), false);
  await member.request(reaction, 'PATCH', { emoji: '👍🏽', active: true }, 404);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  await member.request(`${path}/comments/${reply}/reaction`, 'PATCH', { emoji: '🎉', active: false }, 404);
  const restricted = await member.request('/api/workspace');
  assert.ok(!restricted.activity.some(entry => entry.issue_id === issue.id));
  assert.ok(!restricted.commentReactions.some(entry => [root, reply].includes(entry.activity_id)));
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'workspace', member_ids: [] });
  await member.request(`${path}/comments/${reply}`, 'DELETE', { revision: 2 });
  const cleared = await owner.request('/api/workspace');
  assert.ok(!cleared.activity.some(entry => [root, reply].includes(entry.id)));
  assert.ok(!cleared.inbox.some(entry => entry.issue_id === issue.id));
  await owner.request(`${path}/activity`, 'POST', { body: 'Empty thread reply', reply_to_id: root }, 404);
});

test('Markdown mentions notify eligible people and link to their source', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Discussion Studio', password });
  const addPerson = async (user, name, role, teams) => {
    const invite = await owner.request('/api/settings/invitations', 'POST', {
      email: `${name.toLowerCase()}@example.test`, role, team_ids: teams,
    }, 201);
    await user.request('/api/invitations/accept', 'POST', { token: invite.token, name, password });
    return (await user.request('/api/workspace')).viewer;
  };
  const memberId = await addPerson(member, 'Reader', 'member', []);
  const guestId = await addPerson(guest, 'Guest', 'guest', ['studio']);
  const ownerState = await owner.request('/api/workspace');
  assert.ok(ownerState.mentionable.studio.includes(guestId));
  assert.ok(ownerState.mentionable.platform.includes(memberId));
  assert.ok(!ownerState.mentionable.platform.includes(guestId));

  const reader = `[@Reader](#person/${memberId})`;
  const guestMention = `[@Guest](#person/${guestId})`;
  const self = `[@Owner](#person/${ownerState.viewer})`;
  const issue = await owner.request('/api/issues', 'POST', {
    title: 'Review project findings', team_id: 'platform', description: `Please review, ${reader} ${reader} ${guestMention} ${self}.`,
  }, 201);
  const path = `/api/issues/${issue.id}`;
  const inboxPath = `/api/inbox/${issue.id}`;
  const noticeFor = async user => (await user.request('/api/workspace')).inbox.find(entry => entry.issue_id === issue.id);
  assert.equal(await noticeFor(owner), undefined);
  assert.equal(await noticeFor(guest), undefined);
  const descriptionMention = await noticeFor(member);
  assert.equal(descriptionMention.kind, 'mention');
  assert.equal(descriptionMention.activity_id, null);
  await member.request(inboxPath, 'PATCH', { read: true });
  await owner.request(path, 'PATCH', { description: `When ready, ${reader}.` });
  assert.ok((await noticeFor(member)).read_at);
  await owner.request(`${path}/activity`, 'POST', { body: `Example: \`${reader}\`` }, 201);
  assert.equal((await noticeFor(member)).updated_at, descriptionMention.updated_at);

  await member.request(`${path}/subscription`, 'PATCH', { subscribed: true });
  await owner.request(`${path}/activity`, 'POST', { body: `Can you verify this, ${reader}?` }, 201);
  const mentioned = await noticeFor(member);
  assert.equal(mentioned.kind, 'mention');
  assert.equal(mentioned.read_at, null);
  const comment = (await member.request('/api/workspace')).activity.find(entry => entry.id === mentioned.activity_id);
  assert.equal(comment.body, `Can you verify this, ${reader}?`);
  await member.request(inboxPath, 'PATCH', { read: true });
  await owner.request(`${path}/comments/${comment.id}`, 'PATCH', { body: `Thanks, ${reader}.`, revision: 1 });
  assert.ok((await noticeFor(member)).read_at);
  await owner.request(`${path}/comments/${comment.id}`, 'DELETE', { revision: 2 });
  assert.equal(await noticeFor(member), undefined);

  await owner.request(`${path}/activity`, 'POST', { body: 'One more follow-up.' }, 201);
  const regular = await noticeFor(member);
  assert.equal(regular.kind, 'comment');
  const followUp = (await owner.request('/api/workspace')).activity.find(entry => entry.body === 'One more follow-up.');
  await owner.request(`${path}/comments/${followUp.id}`, 'PATCH', { body: `One more follow-up, ${reader}.`, revision: 1 });
  assert.equal((await noticeFor(member)).activity_id, followUp.id);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.equal(await noticeFor(member), undefined);
  await member.request(inboxPath, 'PATCH', { read: true }, 404);
});

test('comment authors can edit, restore a previous version, and delete their comments', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Discussion Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const issue = await owner.request('/api/issues', 'POST', { title: 'Review draft', team_id: 'studio' }, 201);
  const path = `/api/issues/${issue.id}`;
  await member.request(`${path}/subscription`, 'PATCH', { subscribed: true });
  await owner.request(`${path}/activity`, 'POST', { body: '**First draft**' }, 201);
  const originalWorkspace = await member.request('/api/workspace');
  assert.ok(originalWorkspace.inbox.some(entry => entry.issue_id === issue.id && entry.kind === 'comment'));
  const [original] = originalWorkspace.activity.filter(entry => entry.issue_id === issue.id && entry.kind === 'comment');
  assert.equal(original.revision, 1);
  const comment = `${path}/comments/${original.id}`;
  await member.request(comment, 'PATCH', { body: 'Reader edit', revision: 1 }, 403);
  await member.request(comment, 'DELETE', { revision: 1 }, 403);
  await member.request(`${comment}/history`, 'GET', undefined, 404);
  await owner.request(comment, 'PATCH', { body: '   ', revision: 1 }, 400);
  await owner.request(comment, 'PATCH', { body: '**Second draft**', revision: 1 });
  await owner.request(comment, 'PATCH', { body: 'Stale edit', revision: 1 }, 409);
  await owner.request(comment, 'DELETE', { revision: 1 }, 409);
  const changedWorkspace = await member.request('/api/workspace');
  const changed = changedWorkspace.activity.find(entry => entry.id === original.id);
  assert.equal(changed.body, '**Second draft**');
  assert.equal(changed.revision, 2);
  assert.ok(changed.edited_at);
  assert.deepEqual(changedWorkspace.inbox, originalWorkspace.inbox);
  const history = await owner.request(`${comment}/history`);
  assert.deepEqual(history.versions, [{ body: original.body, revision: 1, created_at: original.created_at }]);
  await owner.request(comment, 'PATCH', { body: history.versions[0].body, revision: history.revision });
  assert.deepEqual((await owner.request(`${comment}/history`)).versions.map(entry => entry.body), [changed.body, original.body]);
  await owner.request(comment, 'DELETE', { revision: 3 });
  assert.ok(!(await member.request('/api/workspace')).activity.some(entry => entry.id === original.id));
  await owner.request(`${comment}/history`, 'GET', undefined, 404);
  await owner.request(comment, 'PATCH', { body: 'Removed comment', revision: 3 }, 404);
});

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
  const deadline = Date.now() + 95 * 60_000;
  await requester.request(`${path}/triage`, 'PATCH', { action: 'snooze', snooze_until: deadline }, 403);
  await owner.request(`${path}/triage`, 'PATCH', { action: 'snooze', snooze_until: deadline + 30 * 86_400_000 }, 400);
  await owner.request(`${path}/triage`, 'PATCH', { action: 'snooze', hours: 4, snooze_until: deadline }, 400);
  await owner.request(`${path}/triage`, 'PATCH', { action: 'snooze', snooze_until: deadline });
  assert.equal((await getIssue(owner, issue.id)).triage_snoozed_until, deadline);
  await requester.request(`${path}/activity`, 'POST', { body: 'One more detail for the review.' }, 201);
  assert.equal((await getIssue(owner, issue.id)).triage_snoozed_until, null);
  await owner.request(`${path}/triage`, 'PATCH', { action: 'accept', status_id: 'studio-todo', priority: 2 });
  assert.equal((await getIssue(requester, issue.id)).status_id, 'studio-todo');
  assert.equal((await getIssue(requester, issue.id)).priority, 2);
  await owner.request(`${path}/triage`, 'PATCH', { action: 'decline' }, 409);

  const duplicate = await requester.request('/api/issues', 'POST', { title: 'Duplicate report', team_id: 'studio' }, 201);
  await owner.request(`/api/issues/${duplicate.id}/triage`, 'PATCH', { action: 'duplicate', duplicate_of_id: 'PLT-7', comment: 'Tracked under the existing report.' });
  assert.equal((await getIssue(owner, duplicate.id)).duplicate_of_id, 'PLT-7');
  assert.equal((await getIssue(requester, duplicate.id)).duplicate_of_id, null);
  assert.ok((await requester.request('/api/workspace')).activity.some(entry => entry.issue_id === duplicate.id && entry.body === 'Tracked under the existing report.'));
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

test('triage routing previews ordered rules and rotates eligible reviewers across intake sources', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const outside = client(address);
  const alice = client(address);
  const brian = client(address);
  const anonymous = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Routing Studio', password });
  const invite = async (account, name, team_ids) => {
    const reply = await owner.request('/api/settings/invitations', 'POST', {
      email: name.toLowerCase() + '@example.test', role: 'member', team_ids,
    }, 201);
    await account.request('/api/invitations/accept', 'POST', { token: reply.token, name, password });
    return (await account.request('/api/workspace')).viewer;
  };
  const alpha = await invite(alice, 'Alice', ['studio']);
  const beta = await invite(brian, 'Brian', ['studio']);
  const outsider = await invite(outside, 'Requester', []);
  const formPath = '/api/settings/teams/studio/intake-forms';
  const settings = '/api/settings/teams/studio/triage-routing';
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: true });
  const draft = await owner.request(formPath, 'POST', { config: { name: 'Triage example', fields: [] } }, 201);
  const saved = await owner.request(formPath + '/' + draft.id, 'PATCH', { action: 'publish', version: draft.version });
  await owner.request(formPath + '/' + draft.id, 'PATCH', { action: 'enable_link', version: saved.version });
  const publicKey = (await owner.request(formPath)).find(form => form.id === draft.id).link_token;
  const form = await outside.request('/api/intake/' + draft.id);
  const label = await owner.request('/api/settings/labels', 'POST', { name: 'Needs export', color: 'purple', team_id: 'studio' }, 201);
  const deadlineSettings = '/api/settings/teams/studio/response-target';
  await owner.request(deadlineSettings, 'PATCH', { version: 0,
    business_schedule: { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00', timezone: 'America/New_York' } });
  await alice.request(settings, 'GET', undefined, 403);
  await outside.request(settings, 'PATCH', { version: 0, rules: [] }, 403);
  const initial = await owner.request(settings);
  assert.equal(initial.version, 0);
  assert.ok(initial.reviewers.some(person => person.id === alpha));
  assert.ok(!initial.reviewers.some(person => person.id === outsider));
  const makeRule = rule => ({ id: randomUUID(), name: 'Rotate reviews', enabled: true, source: 'any',
    reviewer_ids: [alpha, beta], ...rule });
  const formRule = makeRule({ name: 'Form export requests', source: 'workspace_form', form_id: draft.id,
    title_contains: 'Export', match_priority: 0, set_priority: 2, label_id: label.id, reviewer_ids: [] });
  const sharedRule = makeRule({ name: 'Shared form requests', source: 'shared_link', form_id: draft.id, set_priority: 4 });
  const fallback = makeRule({});
  const rules = [formRule, sharedRule, fallback];
  const input = { version: 0, rules };
  const sample = { source: 'workspace_form', title: 'CSV EXPORT', form_id: draft.id, priority: 0 };
  const preview = async (request, config = input) => (await owner.request(settings + '/preview', 'POST', { ...config, request })).result;
  assert.equal((await preview(sample)).rule_id, formRule.id);
  assert.equal((await preview({ ...sample, priority: 3 })).assignee_id, alpha);
  assert.equal((await preview(sample, { version: 0, rules: [fallback, formRule] })).rule_id, fallback.id);
  assert.equal((await preview(sample, { version: 0, rules: [{ ...formRule, enabled: false }] })), null);
  await owner.request(settings, 'PATCH', { version: 0, rules: [makeRule({ reviewer_ids: [outsider] })] }, 400);
  await owner.request(settings, 'PATCH', { version: 0, rules: [makeRule({ form_id: randomUUID() })] }, 400);
  const scheduled = makeRule({ business_hours: 'open' });
  const scheduleInput = { version: 0, rules: [scheduled], request: { source: 'issue', title: 'Schedule', priority: 0 } };
  const scheduleResults = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { one } from './db.mjs'; import { previewTriageRouting } from './triage-routing.mjs';
    const actor = one("SELECT person_id AS id, role FROM workspace_members WHERE role = 'owner'");
    const input = JSON.parse(process.argv[1]);
    const preview = at => previewTriageRouting(actor, 'studio', input, Date.parse(at)).result;
    console.log(JSON.stringify([preview('2026-12-28T13:59:59Z'), preview('2026-12-28T14:00:00Z'), preview('2026-12-28T22:00:00Z')]));
  `, JSON.stringify(scheduleInput)], { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8' });
  assert.equal(scheduleResults.status, 0, scheduleResults.stderr);
  const [beforeHours, duringHours, afterHours] = JSON.parse(scheduleResults.stdout);
  assert.equal(beforeHours, null);
  assert.equal(duringHours.rule_id, scheduled.id);
  assert.equal(afterHours, null);
  const unassigned = await outside.request('/api/issues', 'POST', { team_id: 'studio', title: 'Claimable request' }, 201);
  const claimPath = '/api/issues/' + unassigned.id + '/triage';
  await outside.request(claimPath, 'PATCH', { action: 'claim' }, 403);
  await alice.request(claimPath, 'PATCH', { action: 'claim' });
  await alice.request(claimPath, 'PATCH', { action: 'claim' });
  await brian.request(claimPath, 'PATCH', { action: 'claim' }, 409);
  const claimed = await alice.request('/api/workspace');
  assert.equal(claimed.issues.find(item => item.id === unassigned.id).assignee_id, alpha);
  assert.ok(claimed.subscriptions.includes(unassigned.id));
  assert.equal(claimed.activity.filter(event => event.issue_id === unassigned.id && event.body === 'claimed this issue in triage').length, 1);
  const { version } = await owner.request(settings, 'PATCH', input);
  await owner.request(settings, 'PATCH', input, 409);

  const issueFor = async identifier => (await owner.request('/api/workspace')).issues.find(issue => issue.identifier === identifier);
  const newIssue = (actor, title, values = {}, status = 201) => actor.request('/api/issues', 'POST', { team_id: 'studio', title, ...values }, status);
  const normal = await newIssue(owner, 'Internal issue');
  assert.equal(normal.assignee_id, null);
  const explicit = await newIssue(outside, 'Keep my assignment', { assignee_id: beta, priority: 3 });
  assert.equal(explicit.assignee_id, beta);
  assert.equal(explicit.priority, 3);
  await newIssue(outside, 'Invalid cycle cannot consume the rotation', { cycle_id: 'missing' }, 400);
  const first = await newIssue(outside, 'First routed issue');
  assert.equal(first.assignee_id, alpha);
  const parallel = await Promise.all([newIssue(outside, 'Concurrent A'), newIssue(outside, 'Concurrent B')]);
  assert.deepEqual(parallel.map(item => item.assignee_id).sort(), [alpha, beta].sort());
  const allocation = (await alice.request('/api/workspace')).inbox.find(notice => notice.issue_id === first.id);
  assert.equal(allocation.kind, 'assigned');
  assert.ok((await owner.request('/api/workspace')).activity.some(event => event.issue_id === first.id && event.body === 'applied a triage routing rule'));

  const issueFromForm = await outside.request('/api/intake/' + draft.id, 'POST', {
    title: 'Monthly export', request_id: randomUUID(), version: form.version, answers: {},
  }, 201);
  const routedForm = await issueFor(issueFromForm.issue);
  assert.equal(routedForm.priority, 2);
  assert.equal(routedForm.assignee_id, null);
  assert.ok((await owner.request('/api/workspace')).issueLabels.some(link => link.issue_id === routedForm.id && link.label_id === label.id));
  const path = '/api/intake/public/' + publicKey;
  const submission = { title: 'Shared form request', request_id: randomUUID(), version: form.version, answers: {} };
  const receipt = await anonymous.request(path, 'POST', submission, 201);
  assert.equal((await anonymous.request(path, 'POST', submission)).receipt, receipt.receipt);
  const second = await anonymous.request(path, 'POST', { ...submission, request_id: randomUUID() }, 201);
  const detail = id => owner.request('/api/customer-requests/' + draft.id + '/' + id);
  const firstShared = await issueFor((await detail(receipt.receipt)).original.identifier);
  const secondShared = await issueFor((await detail(second.receipt)).original.identifier);
  assert.equal(firstShared.assignee_id, alpha);
  assert.equal(secondShared.assignee_id, beta);
  assert.equal(secondShared.priority, 4);
  const selfSubmitted = await newIssue(brian, 'Brian submits directly', { intake: true });
  assert.equal(selfSubmitted.assignee_id, alpha);

  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'workspace', member_ids: [beta] });
  const revoked = await newIssue(outside, 'Reviewer removed from pool');
  assert.equal(revoked.assignee_id, beta);
  assert.equal((await newIssue(brian, 'No reviewer remains', { intake: true })).assignee_id, null);
  const updated = await owner.request(settings, 'PATCH', { version, rules });
  assert.equal(updated.version, version + 1);
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: false, require_priority: false });
  assert.equal((await newIssue(outside, 'Triage turned off')).assignee_id, null);
  assert.equal((await owner.request(settings)).rules.length, rules.length);
});

test('scheduled Triage coverage hands off only opted-in automatic assignments', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const requester = client(address);
  const alice = client(address);
  const brian = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Coverage Studio', password });
  const lead = (await owner.request('/api/workspace')).viewer;
  const invite = async (account, name, team_ids) => {
    const reply = await owner.request('/api/settings/invitations', 'POST', {
      email: name.toLowerCase() + '@example.test', role: 'member', team_ids,
    }, 201);
    await account.request('/api/invitations/accept', 'POST', { token: reply.token, name, password });
    return (await account.request('/api/workspace')).viewer;
  };
  const first = await invite(alice, 'Alice', ['studio']);
  const second = await invite(brian, 'Brian', ['studio']);
  await invite(requester, 'Requester', []);
  const routingPath = '/api/settings/teams/studio/triage-routing';
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  const starts_on = new Date().toISOString().slice(0, 10);
  const anchor = Date.parse(starts_on + 'T00:00:00Z');
  const day = index => anchor + index * 86_400_000;
  const calendarDate = index => new Date(day(index)).toISOString().slice(0, 10);
  const coverage = {
    starts_on, handoff_time: '00:00', interval_days: 7, timezone: 'UTC', handoff_pending: true,
    absences: [{ reviewer_id: second, from: calendarDate(8), through: calendarDate(9) },
      ...[first, lead].map(reviewer_id => ({ reviewer_id, from: calendarDate(9), through: calendarDate(9) }))],
  };
  const scheduled = { id: randomUUID(), name: 'Scheduled coverage', enabled: true, source: 'any', reviewer_ids: [first, second, lead], coverage };
  const newOnly = { ...scheduled, id: randomUUID(), name: 'Initial assignment only', title_contains: 'initial only',
    coverage: { ...coverage, handoff_pending: false } };
  const rules = [newOnly, scheduled];
  await owner.request(routingPath, 'PATCH', { version: 0, rules });
  const preview = async at => (await owner.request(routingPath + '/preview', 'POST', {
    version: 1, rules, request: { title: 'Coverage preview', source: 'issue', priority: 0, at },
  })).result;
  assert.equal((await preview(day(7) - 1)).assignee_id, first);
  assert.equal((await preview(day(7))).assignee_id, second);
  assert.equal((await preview(day(8))).assignee_id, lead);
  assert.equal(await preview(day(9)), null);
  assert.equal((await preview(day(10))).assignee_id, second);
  await brian.request(routingPath, 'GET', undefined, 403);
  const coveragePath = '/api/triage/studio/coverage';
  await requester.request(coveragePath, 'GET', undefined, 403);
  const overview = await brian.request(coveragePath);
  assert.deepEqual(overview.map(rule => [rule.name, rule.current, rule.next, rule.timezone, rule.next_handoff_at]), [
    ['Initial assignment only', 'Alice', 'Brian', 'UTC', day(7)],
    ['Scheduled coverage', 'Alice', 'Brian', 'UTC', day(7)],
  ]);
  const submit = (title, extra = {}) => requester.request('/api/issues', 'POST', { team_id: 'studio', title, ...extra }, 201);
  const pending = await submit('Hand off this request');
  const manual = await submit('Manual reassignment');
  const accepted = await submit('Already reviewed');
  const initialOnly = await submit('Initial only fixture');
  const explicit = await submit('Explicit assignee', { assignee_id: first });
  assert.equal(pending.assignee_id, first);
  assert.equal(initialOnly.assignee_id, first);
  await owner.request('/api/issues/' + manual.id, 'PATCH', { assignee_id: lead });
  await owner.request('/api/issues/' + accepted.id + '/triage', 'PATCH', { action: 'accept', status_id: 'studio-todo' });
  await owner.request('/api/issues/' + pending.id + '/triage', 'PATCH', { action: 'snooze', hours: 4 });
  const issue = async id => (await owner.request('/api/workspace')).issues.find(item => item.id === id);
  const snooze = (await issue(pending.id)).triage_snoozed_until;
  const handoff = at => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e',
      "import { applyTriageHandoffs } from './triage-routing.mjs'; console.log(JSON.stringify(applyTriageHandoffs(Number(process.argv[1]))));",
      String(at)], { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.deepEqual(handoff(day(7) - 1), []);
  assert.deepEqual(handoff(day(7)), ['studio']);
  assert.deepEqual(handoff(day(7)), []);
  assert.equal((await issue(pending.id)).assignee_id, second);
  assert.equal((await issue(pending.id)).triage_snoozed_until, snooze);
  const moved = await brian.request('/api/workspace');
  assert.equal(moved.inbox.find(notice => notice.issue_id === pending.id)?.kind, 'assigned');
  assert.equal(moved.activity.filter(entry => entry.issue_id === pending.id && entry.body === 'handed off this issue to the reviewer on coverage').length, 1);
  assert.equal((await issue(manual.id)).assignee_id, lead);
  for (const existing of [accepted, initialOnly, explicit]) assert.equal((await issue(existing.id)).assignee_id, first);
  assert.deepEqual(handoff(day(8)), ['studio']);
  assert.equal((await issue(pending.id)).assignee_id, lead);
  assert.deepEqual(handoff(day(9)), ['studio']);
  assert.equal((await issue(pending.id)).assignee_id, null);
  assert.deepEqual(handoff(day(10)), ['studio']);
  assert.equal((await issue(pending.id)).assignee_id, second);

  const privatePending = await submit('Handoff after access removal');
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [second] });
  assert.equal((await issue(privatePending.id)).assignee_id, second);
  await alice.request(coveragePath, 'GET', undefined, 404);
  assert.ok(!(await alice.request('/api/workspace')).issues.some(item => item.id === privatePending.id));
  await owner.request(routingPath, 'PATCH', { version: 1, rules: [newOnly, { ...scheduled, enabled: false }] });
  assert.deepEqual(handoff(day(14)), []);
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
  const second = await owner.request('/api/issues', 'POST', { title: 'Review the report', team_id: 'studio', assignee_id: person }, 201);
  const ids = [issue.id, second.id];
  const bulk = '/api/inbox/bulk';
  const notices = async () => (await guest.request('/api/workspace')).inbox.filter(item => ids.includes(item.issue_id));
  await guest.request(bulk, 'PATCH', { ids: [...ids, 'missing'], read: true }, 404);
  assert.equal((await notices()).length, 2);
  assert.ok((await notices()).every(item => item.read_at === null));
  await guest.request(bulk, 'PATCH', { ids, snooze_hours: 0 }, 400);
  await guest.request(bulk, 'PATCH', { ids, read: true, snooze_hours: 4 });
  assert.ok((await notices()).every(item => item.read_at && item.snoozed_until > Date.now()));
  assert.equal((await find(owner)).read_at, null);
  await guest.request(bulk, 'PATCH', { ids: [...ids, second.id], read: false, snooze_hours: null });
  assert.ok((await notices()).every(item => item.read_at === null && item.snoozed_until === null));
  const deadline = Date.now() + 90 * 60_000;
  await guest.request(bulk, 'PATCH', { ids, snooze_until: deadline, snooze_hours: 4 }, 400);
  await guest.request(bulk, 'PATCH', { ids, snooze_until: deadline + 30 * 86_400_000 }, 400);
  await guest.request(inboxPath, 'PATCH', { snooze_until: Date.now() - 60_000 }, 400);
  await guest.request(inboxPath, 'PATCH', { snooze_until: String(deadline) }, 400);
  assert.ok((await notices()).every(item => item.snoozed_until === null));
  await guest.request(inboxPath, 'PATCH', { snooze_until: deadline });
  assert.equal((await find(guest)).snoozed_until, deadline);
  const later = deadline + 60_000;
  await guest.request(bulk, 'PATCH', { ids: [...ids, 'missing'], snooze_until: later }, 404);
  assert.equal((await find(guest)).snoozed_until, deadline);
  await guest.request(bulk, 'PATCH', { ids, snooze_until: later });
  assert.ok((await notices()).every(item => item.read_at === null && item.snoozed_until === later));
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'workspace', member_ids: [] });
  assert.equal(await find(guest), undefined);
  await guest.request(inboxPath, 'PATCH', { read: false }, 404);
  await guest.request(bulk, 'PATCH', { ids, read: true }, 404);
  await guest.request(`${path}/subscription`, 'PATCH', { subscribed: true }, 404);
});

test('personal notification preferences mute events and hold Inbox delivery until eligible', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Quiet Studio', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'reviewer@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Reviewer', password });
  const recipient = (await member.request('/api/workspace')).viewer;
  const preferences = '/api/notification-preferences';
  const defaults = { muted: [], pause_until: null, quiet_hours: null, digest: null, version: 0 };
  await client(address).request(preferences, 'GET', undefined, 401);
  assert.deepEqual(await member.request(preferences), defaults);
  const save = (version, changes, status = 200) => member.request(preferences, 'PATCH', { version, ...changes }, status);
  await save(0, { muted: ['unknown'] }, 400);
  await save(0, { quiet_hours: { start: '08:00', end: '08:00', timezone: 'UTC' } }, 400);
  const issue = (title, team = 'studio') => owner.request('/api/issues', 'POST', { title, team_id: team, assignee_id: recipient }, 201);
  const mention = `[@Reviewer](#person/${recipient})`;
  const doc = (title, body = mention, scope_id = 'studio') => owner.request('/api/documents', 'POST', { title, body, scope_kind: 'team', scope_id, audience: 'scope' }, 201);
  const inbox = async () => (await member.request('/api/workspace')).inbox;
  const original = await issue('Visible with read and snooze state');
  await member.request('/api/inbox/' + original.id, 'PATCH', { read: true, snooze_hours: 4 });
  const [established] = await inbox();
  const muted = await save(0, { muted: ['assignments', 'document_mentions'] });
  await save(0, { muted: [] }, 409);
  assert.deepEqual(await owner.request(preferences), defaults);
  const silent = await issue('Muted assignment');
  const mutedDocument = await doc('Muted document body');
  const comment = await owner.request('/api/documents/' + mutedDocument.id + '/comments', 'POST', { body: mention }, 201);
  assert.ok((await inbox()).some(item => item.comment_id === comment.id));
  assert.ok(!(await inbox()).some(item => item.issue_id === silent.id || item.document_id === mutedDocument.id && !item.comment_id));
  assert.ok((await member.request('/api/workspace')).subscriptions.includes(silent.id));

  const pauseUntil = Date.now() + 30 * 60_000;
  const paused = await save(muted.version, { muted: [], pause_until: pauseUntil });
  const held = await issue('Hold an assignment');
  const document = await doc('Hold a document mention');
  const removed = await doc('Remove a held mention');
  await owner.request('/api/documents/' + removed.id, 'PATCH', { version: removed.version, body: 'Revised without the mention.' });
  await owner.request('/api/issues/' + original.id + '/activity', 'POST', { body: 'Follow up while quiet.' }, 201);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [recipient] });
  const restricted = await doc('Held notice loses permission', mention, 'platform');
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const beforeDelivery = await inbox();
  assert.deepEqual(beforeDelivery.find(item => item.issue_id === original.id), established);
  assert.ok(!beforeDelivery.some(item => item.issue_id === held.id || item.document_id === document.id));

  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  await owner.request('/api/settings/teams/studio/response-target', 'PATCH', { version: 0, response_hours: 24, reminder_hours: 4 });
  const forms = '/api/settings/teams/studio/intake-forms';
  const draft = await owner.request(forms, 'POST', { config: { name: 'Held SLA', fields: [] } }, 201);
  const form = await owner.request(forms + '/' + draft.id, 'PATCH', { version: draft.version, action: 'publish' });
  const request = await member.request('/api/intake/' + draft.id, 'POST', {
    title: 'Request deadline during pause', request_id: randomUUID(), version: form.version, answers: {},
  }, 201);
  const detail = await owner.request('/api/customer-requests/' + draft.id + '/' + request.receipt);
  const reminder = await member.request('/api/intake/' + draft.id, 'POST', {
    title: 'Reminder expires during pause', request_id: randomUUID(), version: form.version, answers: {},
  }, 201);
  const reminderIssue = (await owner.request('/api/customer-requests/' + draft.id + '/' + reminder.receipt)).original;
  const db = new DatabaseSync(filename);
  t.after(() => db.close());
  const breach = Date.now() - 1000;
  db.prepare('UPDATE request_response_targets SET due_at = ?, remind_at = ? WHERE issue_id = ?').run(breach, breach - 1000, detail.original.id);
  db.prepare('UPDATE request_response_targets SET due_at = ?, remind_at = ? WHERE issue_id = ?')
    .run(pauseUntil - 60_000, breach - 1000, reminderIssue.id);
  const worker = (operation, time) => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { releaseInboxNotices } from './notifications.mjs';
      import { applyRequestResponseAlerts } from './request-sla.mjs';
      const operations = { releaseInboxNotices, applyRequestResponseAlerts };
      console.log(JSON.stringify(operations[process.argv[1]](Number(process.argv[2]))));
    `, operation, String(time)], { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  assert.equal(worker('applyRequestResponseAlerts', breach).length, 1);
  assert.ok(!(await inbox()).some(item => item.kind === 'response_overdue'));
  assert.deepEqual(worker('releaseInboxNotices', pauseUntil - 1), []);
  assert.deepEqual(worker('releaseInboxNotices', pauseUntil), [recipient]);
  assert.deepEqual(worker('releaseInboxNotices', pauseUntil + 1), []);
  const delivered = await inbox();
  assert.ok(delivered.some(item => item.issue_id === held.id && item.kind === 'assigned'));
  assert.ok(delivered.some(item => item.document_id === document.id && item.kind === 'document_mention'));
  assert.equal(delivered.filter(item => item.kind === 'response_overdue').length, 1);
  assert.ok(!delivered.some(item => item.issue_id === reminderIssue.id));
  assert.ok(!delivered.some(item => [removed.id, restricted.id].includes(item.document_id)));
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [recipient] });
  assert.ok(!(await inbox()).some(item => item.document_id === restricted.id));
  const arrived = delivered.find(item => item.issue_id === original.id);
  assert.equal(arrived.kind, 'comment');
  assert.equal(arrived.read_at, null);
  assert.equal(arrived.snoozed_until, established.snoozed_until);
  const selected = [held.id, document.id, detail.original.id].map(resource => delivered.find(item =>
    (item.issue_id || item.document_id) === resource));
  const selectedIds = selected.map(item => item.id || item.issue_id);
  const selectedNotices = async () => (await inbox()).filter(item => selectedIds.includes(item.id || item.issue_id));
  await member.request('/api/inbox/bulk', 'PATCH', { ids: [...selectedIds, 'missing'], dismissed: true }, 404);
  assert.ok((await selectedNotices()).every(item => item.dismissed_at === null));
  await member.request('/api/inbox/bulk', 'PATCH', { ids: selectedIds, dismissed: true });
  const [dismissed] = await selectedNotices();
  assert.ok(dismissed.dismissed_at);
  await member.request('/api/inbox/bulk', 'PATCH', { ids: selectedIds, dismissed: true });
  await member.request('/api/inbox/read-all', 'PATCH', {});
  assert.ok((await selectedNotices()).every(item => item.dismissed_at === dismissed.dismissed_at && item.read_at === null));
  await member.request('/api/inbox/bulk', 'PATCH', { ids: selectedIds, dismissed: false });
  assert.ok((await selectedNotices()).every(item => item.dismissed_at === null && item.read_at === null));

  const now = Date.now();
  const minute = 60_000;
  const utcClock = time => new Date(time).toISOString().slice(11, 16);
  const quiet = { start: utcClock(now - 5 * minute), end: utcClock(now + 10 * minute), timezone: 'UTC' };
  const quietPrefs = await save(paused.version, { pause_until: null, quiet_hours: quiet });
  const quietIssue = await issue('Wait for quiet hours to end');
  const dropped = await doc('Discard when event is muted');
  assert.ok(!(await inbox()).some(item => item.issue_id === quietIssue.id || item.document_id === dropped.id));
  const instant = await save(quietPrefs.version, { quiet_hours: null, muted: ['document_mentions'] });
  const resumed = await inbox();
  assert.ok(resumed.some(item => item.issue_id === quietIssue.id));
  assert.ok(!resumed.some(item => item.document_id === dropped.id));
  await member.request('/api/inbox/' + quietIssue.id, 'PATCH', { dismissed: true, snooze_hours: 4 });
  await owner.request('/api/issues/' + quietIssue.id + '/activity', 'POST', { body: 'A new update reopens this notice.' }, 201);
  const reopened = (await inbox()).find(item => item.issue_id === quietIssue.id);
  assert.equal(reopened.dismissed_at, null);
  assert.ok(reopened.snoozed_until > Date.now());
  await save(instant.version, { digest: { at: '26:00', timezone: 'UTC' } }, 400);
  const digestTime = Math.floor((now + 5 * minute) / minute) * minute;
  const quietEnd = digestTime + 5 * minute;
  const batching = await save(instant.version, { digest: { at: utcClock(digestTime), timezone: 'UTC' }, muted: [],
    quiet_hours: { start: utcClock(digestTime), end: utcClock(quietEnd), timezone: 'UTC' } });
  const batchIssue = await issue('Daily digest issue');
  const batchDocument = await doc('Daily digest mention');
  assert.deepEqual(worker('releaseInboxNotices', digestTime), []);
  assert.deepEqual(worker('releaseInboxNotices', quietEnd - 1), []);
  assert.deepEqual(worker('releaseInboxNotices', quietEnd), [recipient]);
  assert.deepEqual(worker('releaseInboxNotices', quietEnd + 1), []);
  const batch = (await inbox()).filter(item => item.digest_at === quietEnd);
  assert.equal(batch.length, 2);
  assert.ok(batch.some(item => item.issue_id === batchIssue.id));
  assert.ok(batch.some(item => item.document_id === batchDocument.id));
  const flush = await issue('Switch to immediate delivery');
  await save(batching.version, { digest: null, quiet_hours: null });
  assert.equal((await inbox()).find(item => item.issue_id === flush.id).digest_at, null);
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
  const review = await owner.request(url, 'POST', { name: 'Review', target_date: '2040-04-01' }, 201);
  const move = { id: milestone.id, direction: 'earlier', expected: [review.id, milestone.id] };
  await guest.request(`${url}/order`, 'PATCH', move, 404);
  await owner.request(`${url}/order`, 'PATCH', { ...move, id: other.id }, 404);
  assert.deepEqual(await owner.request(`${url}/order`, 'PATCH', move), { moved: true });
  await owner.request(`${url}/order`, 'PATCH', move, 409);
  assert.deepEqual(await owner.request(`${url}/order`, 'PATCH', { ...move, expected: [milestone.id, review.id] }), { moved: false });
  const guestMilestones = (await guest.request('/api/workspace')).milestones.filter(row => row.project_id === 'onboarding');
  assert.deepEqual(guestMilestones.map(row => [row.id, row.position]), [[review.id, 1], [milestone.id, 0]]);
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
  assert.equal((await owner.request('/api/workspace')).milestones.find(row => row.id === milestone.id).position, 0);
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
  const subscriptions = '/api/projects/onboarding/subscription';
  for (const user of [owner, member, guest]) await user.request(subscriptions, 'PATCH', { subscribed: true });
  const draft = { health: 'on_track', body: 'Initial plan is on track.' };
  await member.request(path, 'POST', draft, 403);
  await owner.request(path, 'POST', { ...draft, health: 'unknown' }, 400);
  const first = await owner.request(path, 'POST', draft, 201);
  const second = await member.request(path, 'POST', { health: 'at_risk', body: 'Waiting for review.' }, 201);
  await member.request(`${path}/${first.id}`, 'PATCH', draft, 404);
  await guest.request(path, 'POST', draft, 404);
  const guestState = await guest.request('/api/workspace');
  assert.deepEqual(guestState.projectUpdates.map(update => update.id), [second.id, first.id]);
  assert.deepEqual(guestState.projectSubscriptions, ['onboarding']);
  assert.deepEqual(guestState.inbox.map(notice => notice.project_update_id), [second.id, first.id]);
  const memberInbox = async () => (await member.request('/api/workspace')).inbox;
  assert.deepEqual((await memberInbox()).map(notice => notice.project_update_id), [first.id]);
  const guestNotice = '/api/inbox/project-update-' + second.id;
  await member.request(guestNotice, 'PATCH', { dismissed: true }, 404);
  await guest.request(guestNotice, 'PATCH', { dismissed: true, snooze_hours: 1 });
  const previouslyDelivered = (await guest.request('/api/workspace')).inbox.find(notice => notice.project_update_id === second.id);
  const before = guestState.projectUpdates[0];
  await member.request(`${path}/${second.id}`, 'PATCH', { ...draft, if_updated_at: before.updated_at });
  await member.request(`${path}/${second.id}`, 'PATCH', { ...draft, if_updated_at: before.updated_at }, 409);
  assert.deepEqual((await guest.request('/api/workspace')).inbox.find(notice => notice.project_update_id === second.id), previouslyDelivered);
  await member.request(`${path}/${second.id}`, 'DELETE', { if_updated_at: before.updated_at }, 409);
  const latest = (await member.request('/api/workspace')).projectUpdates.find(update => update.id === second.id);
  await member.request(`${path}/${second.id}`, 'DELETE', { if_updated_at: latest.updated_at });
  await guest.request(guestNotice, 'PATCH', { dismissed: false }, 404);
  await member.request('/api/notification-preferences', 'PATCH', { version: 0, pause_until: Date.now() + 60_000 });
  const deferred = await owner.request(path, 'POST', { ...draft, body: 'A held update.' }, 201);
  assert.ok(!(await memberInbox()).some(notice => notice.project_update_id === deferred.id));
  await member.request(subscriptions, 'PATCH', { subscribed: false });
  await member.request('/api/notification-preferences', 'PATCH', { version: 1, pause_until: null });
  assert.ok(!(await memberInbox()).some(notice => notice.project_update_id === deferred.id));
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const hidden = await owner.request('/api/projects/reliability/updates', 'POST', { health: 'off_track', body: 'Private planning information.' }, 201);
  assert.equal((await member.request('/api/workspace')).projectUpdates.some(update => update.id === hidden.id), false);
  assert.equal((await guest.request('/api/workspace')).projectUpdates.some(update => update.id === hidden.id), false);
  await member.request(path, 'POST', draft, 404);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  await guest.request(subscriptions, 'PATCH', { subscribed: true }, 404);
  assert.deepEqual((await guest.request('/api/workspace')).projectSubscriptions, []);
  await guest.request('/api/inbox/project-update-' + first.id, 'PATCH', { read: true }, 404);
});

test('project reminder cadence respects completed periods, Inbox holds, permissions, and project lifecycle', { timeout: 25_000 }, async t => {
  let database;
  const address = await startServer(t, file => { database = file; });
  const owner = client(address);
  const editor = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Reminders Studio', password });
  for (const [account, role] of [[editor, 'member'], [guest, 'guest']]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: role + '@example.test', role, team_ids: ['studio'] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token: invite.token, name: role, password });
  }
  const editorId = (await editor.request('/api/workspace')).viewer;
  const root = '/api/projects/onboarding';
  const path = root + '/update-reminders';
  const first = Math.floor((Date.now() + 2 * 3_600_000) / 60_000) * 60_000;
  const local = new Date(first).toISOString();
  const week = 7 * 86_400_000;
  const rule = { starts_on: local.slice(0, 10), at: local.slice(11, 16), timezone: 'UTC', interval_weeks: 1, recipient_id: editorId };
  const update = body => owner.request(root + '/updates', 'POST', { health: 'on_track', body }, 201);
  await guest.request(path, 'GET', undefined, 404);
  await owner.request(path, 'PATCH', { version: 0, schedule: rule }, 400);
  await update('Kickoff plan.');
  assert.deepEqual((await editor.request(path + '/preview', 'POST', { schedule: rule })).dates, [first, first + week, first + 2 * week]);
  const saved = await owner.request(path, 'PATCH', { version: 0, schedule: rule });
  assert.equal(saved.next_at, first);
  await editor.request(path, 'PATCH', { version: 0, schedule: null }, 409);
  await update('This period is covered.');
  const worker = (operation, time) => {
    const output = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { applyProjectUpdateReminders } from './project-update-reminders.mjs';
      import { releaseInboxNotices } from './notifications.mjs';
      console.log(JSON.stringify(({applyProjectUpdateReminders, releaseInboxNotices})[process.argv[1]](Number(process.argv[2]))));
    `, operation, String(time)], { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: database }, encoding: 'utf8' });
    assert.equal(output.status, 0, output.stderr);
    return JSON.parse(output.stdout);
  };
  const due = time => worker('applyProjectUpdateReminders', time);
  const release = time => worker('releaseInboxNotices', time);
  const reminders = async actor => (await actor.request('/api/workspace')).inbox.filter(item => item.project_reminder_id);
  assert.deepEqual(due(first - 1), []);
  assert.deepEqual(due(first), []);
  assert.equal((await owner.request(path)).next_at, first + week);
  const preferences = '/api/notification-preferences';
  const resumeAt = first + week + 3_600_000;
  await editor.request(preferences, 'PATCH', { version: 0, pause_until: resumeAt });
  assert.deepEqual(due(first + week), []);
  assert.deepEqual(await reminders(editor), []);
  await update('Posted while the reminder was held.');
  assert.deepEqual(release(resumeAt), []);
  await editor.request(preferences, 'PATCH', { version: 1, pause_until: null });
  assert.deepEqual(due(first + 2 * week), [editorId]);
  assert.deepEqual(due(first + 2 * week), []);
  const [notice] = await reminders(editor);
  assert.equal(notice.due_at, first + 2 * week);
  assert.equal(notice.project_id, 'onboarding');
  assert.deepEqual(await reminders(owner), []);
  await guest.request('/api/inbox/' + notice.id, 'PATCH', { read: true }, 404);
  await editor.request('/api/inbox/' + notice.id, 'PATCH', { read: true, dismissed: true });
  assert.ok((await reminders(editor))[0].dismissed_at);
  assert.deepEqual(due(first + 5 * week + 1000), [editorId]);
  assert.deepEqual((await reminders(editor)).map(item => item.due_at), [first + 5 * week]);
  const project = (await owner.request('/api/workspace')).projects.find(item => item.id === 'onboarding');
  const archived = await owner.request(root + '/archive', 'PATCH', { archived: true, version: project.version });
  assert.deepEqual(await reminders(editor), []);
  assert.deepEqual(due(first + 6 * week), []);
  await owner.request(root + '/archive', 'PATCH', { archived: false, version: archived.version });
  assert.equal((await owner.request(path)).next_at, first);
  await editor.request(preferences, 'PATCH', { version: 2, pause_until: resumeAt });
  assert.deepEqual(due(first), []);
  assert.deepEqual(release(resumeAt - 1), []);
  assert.deepEqual(release(resumeAt), [editorId]);
  assert.deepEqual(release(resumeAt), []);
  const [released] = await reminders(editor);
  assert.equal(released.due_at, first);
  assert.equal(released.updated_at, resumeAt);
  await owner.request(path, 'PATCH', { version: saved.version, schedule: null });
  assert.deepEqual(await reminders(editor), []);
  assert.deepEqual(due(first + 7 * week), []);
});

test('project statuses preserve active and completed semantics across rename and archive', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Status Studio', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const path = '/api/settings/project-statuses';
  const draft = { name: 'In delivery', category: 'started', color: 'purple', description: 'Work is underway.' };
  await member.request(path, 'POST', draft, 403);
  const { id } = await owner.request(path, 'POST', draft, 201);
  await owner.request(path, 'POST', { ...draft, name: 'in Delivery' }, 409);
  await owner.request(`${path}/${id}`, 'PATCH', { ...draft, category: 'completed', version: 1 }, 400);
  const { id: project } = await member.request('/api/projects', 'POST', { name: 'Delivery', status: id, team_ids: ['studio'] }, 201);
  const snapshot = () => member.request('/api/workspace');
  const state = await snapshot();
  assert.ok(state.projects.find(item => item.id === project).start_date);
  const view = await member.request('/api/views', 'POST', { name: 'Delivery board', config: { scope: 'projects', display: { layout: 'board' }, filters: { status: id } } }, 201);
  await owner.request(`${path}/${id}`, 'PATCH', { ...draft, name: 'Shipping', version: 1 });
  await owner.request(`${path}/${id}`, 'PATCH', { direction: 'earlier', version: 2 });
  assert.deepEqual((await snapshot()).projectStatuses.map(item => item.name), ['Planned', 'In progress', 'Shipping', 'Done']);
  await owner.request(`${path}/${id}`, 'PATCH', { archived: true, version: 3 });
  await owner.request(`${path}/Planned`, 'PATCH', { archived: true, version: 1 }, 400);
  await member.request('/api/projects', 'POST', { name: 'Blocked', status: id, team_ids: ['studio'] }, 400);
  await member.request(`/api/projects/${project}`, 'PATCH', { name: 'Existing project', status: id, team_ids: ['studio'] });
  const archived = await snapshot();
  assert.equal(archived.projects.find(item => item.id === project).status, id);
  assert.equal(archived.views.find(item => item.id === view.id).config.filters.status, id);
  await owner.request(`${path}/${id}`, 'PATCH', { archived: false, version: 3 }, 409);
  await owner.request(`${path}/${id}`, 'PATCH', { archived: false, version: 4 });
  const { id: done } = await owner.request(path, 'POST', { name: 'Delivered', category: 'completed', color: 'green' }, 201);
  const current = (await snapshot()).projects.find(item => item.id === project);
  await member.request(`/api/projects/${project}/status`, 'PATCH', { status: done, version: current.version });
  assert.equal((await snapshot()).projects.find(item => item.id === project).status, done);
  const { id: template } = await owner.request('/api/settings/project-templates', 'POST', { name: 'Shipping template', status: id }, 201);
  const { id: issueView } = await member.request('/api/views', 'POST', { name: 'Issue filters', config: { scope: 'issues', layout: 'list', tab: 'all', filters: { status: id } } }, 201);
  const replacement = `${path}/${id}/replacement`;
  const input = { replacement_id: done, version: 5 };
  await member.request(replacement, 'POST', input, 403);
  await owner.request(`${path}/Planned/replacement`, 'POST', { ...input, version: 1 }, 400);
  const beforeReplacement = await owner.request(replacement, 'POST', input);
  assert.deepEqual([beforeReplacement.projects, beforeReplacement.templates, beforeReplacement.views, beforeReplacement.categoryChanged], [0, 1, 1, true]);
  const newProject = await member.request('/api/projects', 'POST', { name: 'New shipment', status: id, team_ids: ['studio'] }, 201);
  await owner.request(replacement, 'PATCH', { ...input, revision: beforeReplacement.revision }, 409);
  assert.equal((await snapshot()).projects.find(item => item.id === newProject.id).status, id);
  const latest = await owner.request(replacement, 'POST', input);
  assert.equal(latest.projects, 1);
  await owner.request(replacement, 'PATCH', { ...input, revision: latest.revision });
  const afterReplacement = await snapshot();
  assert.equal(afterReplacement.projects.find(item => item.id === newProject.id).status, done);
  assert.equal(afterReplacement.projectTemplates.find(item => item.id === template).config.status, done);
  assert.equal(afterReplacement.views.find(item => item.id === view.id).config.filters.status, done);
  assert.equal(afterReplacement.views.find(item => item.id === issueView).config.filters.status, id);
  assert.ok(afterReplacement.projectStatuses.find(item => item.id === id).archived_at);
});

test('project templates apply scoped defaults and create editable milestones atomically', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Template Studio', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const path = '/api/settings/project-templates';
  const draft = { name: 'Launch plan', project_name: 'Default launch', summary: 'Launch summary', description: 'Pilot checklist', priority: 2, milestones: ['Review', 'Pilot'] };
  await member.request(path, 'POST', draft, 403);
  const { id } = await owner.request(path, 'POST', { ...draft, team_id: 'studio' }, 201);
  const { id: privateId } = await owner.request(path, 'POST', { ...draft, team_id: 'platform' }, 201);
  await owner.request(path, 'POST', { ...draft, name: 'launch Plan', team_id: 'studio' }, 409);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const snapshot = () => member.request('/api/workspace');
  assert.deepEqual((await snapshot()).projectTemplates.map(item => item.id), [id]);
  const project = { template_id: id, template_version: 1, team_ids: ['studio'] };
  await member.request('/api/projects', 'POST', { ...project, template_id: privateId }, 404);
  await member.request('/api/projects', 'POST', { ...project, template_version: 0 }, 409);
  await member.request('/api/projects', 'POST', { ...project, name: 'Invalid project', milestones: ['Review', 'review'] }, 400);
  assert.ok(!(await snapshot()).projects.some(item => item.name === 'Invalid project'));
  const created = await member.request('/api/projects', 'POST', { ...project, name: 'Summer launch', priority: 1 }, 201);
  const state = await snapshot();
  const saved = state.projects.find(item => item.id === created.id);
  assert.deepEqual([saved.name, saved.summary, saved.description, saved.priority], ['Summer launch', draft.summary, draft.description, 1]);
  assert.deepEqual(state.milestones.filter(item => item.project_id === created.id).map(item => [item.name, item.position]), [['Review', 0], ['Pilot', 1]]);
  await owner.request(`${path}/${id}`, 'PATCH', { archived: true, version: 1 });
  await owner.request(`${path}/${id}`, 'PATCH', { archived: false, version: 1 }, 409);
  await member.request('/api/projects', 'POST', project, 404);
  await owner.request(`${path}/${id}`, 'PATCH', { archived: false, version: 2 });
  const fresh = await member.request('/api/projects', 'POST', { ...project, template_version: 3, milestones: [] }, 201);
  const updated = await snapshot();
  assert.equal(updated.projects.find(item => item.id === fresh.id).name, draft.project_name);
  assert.ok(!updated.milestones.some(item => item.project_id === fresh.id));
});

test('project links enforce visibility, safe URLs, and versioned edits', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Resource Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });

  const path = '/api/projects/library/resources';
  const draft = { name: 'Launch brief', url: 'https://example.test/brief' };
  await member.request(path, 'POST', { ...draft, url: 'javascript:alert(0)' }, 400);
  await member.request(path, 'POST', { ...draft, url: 'https://someone:secret@example.test/' }, 400);
  const { id } = await member.request(path, 'POST', draft, 201);
  const { id: hidden } = await owner.request('/api/projects/reliability/resources', 'POST', draft, 201);
  const { projectResources } = await member.request('/api/workspace');
  assert.deepEqual(projectResources.map(link => link.id), [id]);
  const first = projectResources[0];
  await member.request(`/api/projects/reliability/resources/${hidden}`, 'DELETE', { if_updated_at: first.updated_at }, 404);
  await owner.request(`/api/projects/onboarding/resources/${id}`, 'PATCH', { ...draft, if_updated_at: first.updated_at }, 404);
  const linkPath = `${path}/${id}`;
  await owner.request(linkPath, 'PATCH', { ...draft, name: 'Updated launch brief', if_updated_at: first.updated_at });
  await member.request(linkPath, 'DELETE', { if_updated_at: first.updated_at }, 409);
  const current = (await member.request('/api/workspace')).projectResources[0];
  assert.equal(current.name, 'Updated launch brief');
  await member.request(linkPath, 'DELETE', { if_updated_at: current.updated_at });
  assert.deepEqual((await member.request('/api/workspace')).projectResources, []);
  assert.equal((await owner.request('/api/workspace')).projectResources[0].id, hidden);
  const { id: guide } = await member.request(path, 'POST', { url: 'https://guides.example.test/start' }, 201);
  const { id: notes } = await member.request(path, 'POST', draft, 201);
  const move = { id: notes, direction: 'earlier', expected: [guide, notes] };
  await member.request(`${path}/order`, 'PATCH', { ...move, id: hidden }, 404);
  await member.request('/api/projects/reliability/resources/order', 'PATCH', { ...move, id: hidden }, 404);
  assert.deepEqual(await member.request(`${path}/order`, 'PATCH', move), { moved: true });
  await member.request(`${path}/order`, 'PATCH', move, 409);
  assert.deepEqual((await member.request('/api/workspace')).projectResources.map(link => [link.id, link.name]),
    [[notes, 'Launch brief'], [guide, 'guides.example.test']]);
});

test('Home layouts preserve workspace defaults and enforce team permissions and versions', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Home Studio', password });
  for (const [actor, role] of [[member, 'member'], [guest, 'guest']]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST', { email: `${role}@example.test`, role, team_ids: ['studio'] }, 201);
    await actor.request('/api/invitations/accept', 'POST', { token, name: role, password });
  }
  const layout = { title: 'Welcome to Home', message: 'Weekly priorities', version: 0, landing: 'home',
    order: ['shortcuts', 'resources', 'teams', 'summary'], hidden: ['summary'] };
  const path = '/api/home/layout';
  const teamPath = '/api/home/teams/studio/layout';
  const team = { title: 'Studio welcome', message: '', version: 0, order: ['cycles', 'roster', 'shortcuts', 'summary', 'resources'], hidden: ['roster'] };
  assert.deepEqual((await member.request('/api/workspace')).homeLayouts, []);
  await member.request(path, 'PATCH', layout, 403);
  await guest.request(teamPath, 'PATCH', team, 403);
  await owner.request(path, 'PATCH', { ...layout, order: ['shortcuts', 'shortcuts', 'teams', 'summary'] }, 400);
  await owner.request(path, 'PATCH', { ...layout, landing: 'https://example.test' }, 400);
  await member.request(teamPath, 'PATCH', { ...team, landing: 'home' }, 400);
  await owner.request(path, 'PATCH', layout);
  await owner.request(path, 'PATCH', { ...layout, title: 'Stale' }, 409);
  await member.request(teamPath, 'PATCH', team);
  const layouts = (await guest.request('/api/workspace')).homeLayouts;
  assert.deepEqual(layouts.find(item => !item.team_id), { team_id: null, ...layout, version: 1 });
  assert.deepEqual(layouts.find(item => item.team_id === 'studio'), { team_id: 'studio', ...team, version: 1 });
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  await member.request(teamPath, 'PATCH', { ...team, version: 1 }, 404);
  assert.equal((await guest.request('/api/workspace')).homeLayouts.some(item => item.team_id === 'studio'), false);
});

test('Home resources and team rosters follow membership, resource visibility, and versioned edits', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const outsider = client(address);
  const guest = client(address);
  const setup = { email: 'owner@example.test', name: 'Owner', workspace: 'Home Studio', password };
  await owner.request('/api/setup', 'POST', setup);
  for (const [account, name, role, teams] of [
    [member, 'Member', 'member', ['studio']], [outsider, 'Outsider', 'member', []], [guest, 'Guest', 'guest', ['studio']],
  ]) {
    const invite = await owner.request('/api/settings/invitations', 'POST',
      { email: `${name.toLowerCase()}@example.test`, role, team_ids: teams }, 201);
    await account.request('/api/invitations/accept', 'POST', { token: invite.token, name, password });
  }
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const workspaceHome = '/api/home/resources';
  const studioHome = '/api/home/teams/studio/resources';
  const publicLink = { kind: 'link', name: 'Workspace guide', url: 'https://example.test/guide' };
  const { id: guide } = await owner.request(workspaceHome, 'POST', publicLink, 201);
  const { id: privateIssue } = await owner.request(workspaceHome, 'POST', { kind: 'issue', target_id: 'PLT-7' }, 201);
  const { id: privateTeam } = await owner.request('/api/home/teams/platform/resources', 'POST', publicLink, 201);
  await member.request(workspaceHome, 'POST', publicLink, 403);
  await outsider.request(studioHome, 'POST', publicLink, 403);
  await guest.request(studioHome, 'POST', publicLink, 403);
  await member.request('/api/home/teams/platform/resources', 'POST', publicLink, 404);
  await owner.request(studioHome, 'POST', { kind: 'project', target_id: 'reliability' }, 404);
  await member.request(studioHome, 'POST', { kind: 'link', url: 'file:///guide.txt' }, 400);
  const target = { kind: 'issue', target_id: 'PRD-17' };
  const { id: shared } = await member.request(studioHome, 'POST', target, 201);
  await member.request(studioHome, 'POST', target, 409);
  const { id: project } = await member.request(studioHome, 'POST', { kind: 'project', target_id: 'library' }, 201);

  const memberState = await member.request('/api/workspace');
  const memberResources = memberState.homeResources;
  assert.deepEqual(memberResources.map(item => item.id), [guide, shared, project]);
  assert.deepEqual((await guest.request('/api/workspace')).homeResources.map(item => item.id), [shared, project]);
  assert.equal((await owner.request('/api/workspace')).homeResources.length, 5);
  assert.ok(memberState.teamMembers.every(link => link.team_id === 'studio'));
  assert.deepEqual(memberState.teamMembers.map(link => memberState.people.find(person => person.id === link.person_id).name).sort(), ['Guest', 'Member']);
  assert.ok(memberState.teamMembers.every(link => !Object.hasOwn(link, 'email')));
  assert.equal(memberState.homeResources.some(item => [privateIssue, privateTeam].includes(item.id)), false);
  const saved = memberResources.find(item => item.id === shared);
  await owner.request(`${workspaceHome}/${shared}`, 'PATCH', { pinned: false, if_updated_at: saved.updated_at }, 404);
  await member.request(`${studioHome}/${shared}`, 'PATCH', { pinned: false, if_updated_at: saved.updated_at });
  await member.request(`${studioHome}/${shared}`, 'DELETE', { if_updated_at: saved.updated_at }, 409);
  assert.equal((await outsider.request('/api/workspace')).homeResources.find(item => item.id === shared).pinned, 0);
  await owner.request('/api/issues/PRD-17/move', 'PATCH', { team_id: 'platform' });
  assert.ok((await member.request('/api/workspace')).homeResources.every(item => item.id !== shared));
  const version = (await member.request('/api/workspace')).homeResources.find(item => item.id === project).updated_at;
  await member.request(`${studioHome}/${project}`, 'DELETE', { if_updated_at: version });
  assert.deepEqual((await guest.request('/api/workspace')).homeResources, []);

  const createDoc = fields => owner.request('/api/documents', 'POST', { title: 'Handoff notes', ...fields }, 201);
  const document = await createDoc({ scope_kind: 'project', scope_id: 'library' });
  const draft = await createDoc({ scope_kind: 'workspace', draft: true });
  const pin = { kind: 'document', target_id: document.id };
  await owner.request(workspaceHome, 'POST', { ...pin, target_id: draft.id }, 404);
  await owner.request('/api/home/teams/platform/resources', 'POST', pin, 404);
  await member.request(studioHome, 'POST', pin, 404);
  const { id: workspacePin } = await owner.request(workspaceHome, 'POST', pin, 201);
  const { id: teamPin } = await owner.request(studioHome, 'POST', pin, 201);
  await owner.request(studioHome, 'POST', pin, 409);
  const docPins = async account => (await account.request('/api/workspace')).homeResources.filter(item => item.document_id === document.id);
  assert.deepEqual((await docPins(owner)).map(item => item.id), [workspacePin, teamPin]);
  assert.deepEqual(await docPins(guest), []);
  const guestId = (await guest.request('/api/workspace')).viewer;
  const docPath = `/api/documents/${document.id}`;
  const granted = await owner.request(`${docPath}/access`, 'PATCH', { person_id: guestId, role: 'viewer', version: document.version });
  assert.deepEqual((await docPins(guest)).map(item => item.id), [teamPin]);
  const [pinned] = await docPins(guest);
  await guest.request(`${studioHome}/${teamPin}`, 'PATCH', { pinned: false, if_updated_at: pinned.updated_at }, 403);
  const archivedDoc = await owner.request(`${docPath}/archive`, 'PATCH', { archived: true, version: granted.version });
  assert.deepEqual(await docPins(guest), []);
  const restored = await owner.request(`${docPath}/archive`, 'PATCH', { archived: false, version: archivedDoc.version });
  assert.deepEqual((await docPins(guest)).map(item => item.id), [teamPin]);
  await owner.request(`${docPath}/access`, 'PATCH', { person_id: guestId, role: null, version: restored.version });
  assert.deepEqual(await docPins(guest), []);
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

test('bulk moves validate the entire selection and preserve issue links and history', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delivery Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await guest.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Guest', password });
  const parent = await owner.request('/api/issues', 'POST', { title: 'Review sign-in', team_id: 'studio', status_id: 'studio-progress' }, 201);
  const child = await owner.request('/api/issues', 'POST', { title: 'Record account states', team_id: 'studio', parent_id: parent.id }, 201);
  const issue = row => ({ id: row.id, updated_at: row.updated_at });
  const body = { team_id: 'platform', issues: [issue(parent), issue(child)] };
  const bulk = '/api/issues/bulk-move';
  await guest.request(bulk, 'PATCH', body, 403);
  await owner.request(bulk, 'PATCH', { ...body, team_id: 'studio' }, 400);
  await owner.request(bulk, 'PATCH', { ...body, issues: [issue(parent), issue(parent)] }, 400);
  await owner.request(`/api/issues/${child.id}/activity`, 'POST', { body: 'Checked empty account state.' }, 201);
  await owner.request(bulk, 'PATCH', body, 409);
  const before = await owner.request('/api/workspace');
  assert.equal(before.issues.find(row => row.id === parent.id).identifier, parent.identifier);
  assert.equal(before.issues.find(row => row.id === child.id).team_id, 'studio');
  const currentChild = before.issues.find(row => row.id === child.id);
  const result = await owner.request(bulk, 'PATCH', { ...body, issues: [issue(parent), issue(currentChild)] });
  assert.equal(result.count, 2);
  const after = await owner.request('/api/workspace');
  assert.equal(after.issues.find(row => row.id === parent.id).status_id, 'platform-progress');
  assert.equal(after.issues.find(row => row.id === child.id).parent_id, parent.id);
  assert.ok(after.issueAliases.some(alias => alias.identifier === parent.identifier && alias.issue_id === parent.id));
  assert.ok(after.issueAliases.some(alias => alias.identifier === child.identifier && alias.issue_id === child.id));
  assert.ok(after.activity.some(record => record.issue_id === child.id && record.body === 'Checked empty account state.'));
  const restricted = await guest.request('/api/workspace');
  assert.equal(restricted.issues.some(row => row.id === parent.id || row.id === child.id), false);
});

test('duplicates retain source history, resolve to visible originals, and restore the issue workflow', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delivery Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const source = await owner.request('/api/issues', 'POST', { title: 'Follow up on sign-in', team_id: 'studio', status_id: 'studio-progress' }, 201);
  const original = await owner.request('/api/issues', 'POST', { title: 'Review sign-in', team_id: 'studio' }, 201);
  const privateOriginal = await owner.request('/api/issues', 'POST', { title: 'Private investigation', team_id: 'platform' }, 201);
  const duplicatePath = issue => `/api/issues/${issue.id}/duplicate`;
  const duplicateSource = duplicatePath(source);
  await owner.request(`/api/issues/${source.id}/activity`, 'POST', { body: 'Existing follow-up notes.' }, 201);
  await owner.request(duplicateSource, 'PATCH', { duplicate_of_id: original.id, if_updated_at: source.updated_at }, 409);
  await member.request(duplicateSource, 'PATCH', { duplicate_of_id: privateOriginal.id }, 400);
  const marked = await owner.request(duplicateSource, 'PATCH', { duplicate_of_id: original.id, comment: 'Same sign-in issue.' });
  assert.equal(marked.status_id, 'studio-canceled');
  assert.equal(marked.duplicate_of_id, original.id);
  assert.equal(marked.is_duplicate, true);
  assert.equal(Object.hasOwn(marked, 'duplicate_previous_status_id'), false);
  await owner.request(duplicatePath(original), 'PATCH', { duplicate_of_id: source.id }, 400);
  await owner.request(`/api/issues/${source.id}`, 'PATCH', { status_id: 'studio-todo' }, 409);
  await owner.request(duplicatePath(original), 'PATCH', { duplicate_of_id: privateOriginal.id });
  const state = await owner.request('/api/workspace');
  assert.equal(state.issues.find(issue => issue.id === source.id).duplicate_of_id, privateOriginal.id);
  assert.ok(state.activity.some(entry => entry.issue_id === source.id && entry.body === 'Existing follow-up notes.'));
  assert.ok(state.activity.some(entry => entry.issue_id === source.id && entry.body === 'Same sign-in issue.'));
  const limited = await member.request('/api/workspace');
  assert.equal(limited.issues.find(issue => issue.id === source.id).duplicate_of_id, original.id);
  assert.equal(limited.issues.find(issue => issue.id === original.id).duplicate_of_id, null);
  assert.equal(limited.issues.find(issue => issue.id === original.id).is_duplicate, true);
  assert.equal(limited.issues.some(issue => issue.id === privateOriginal.id), false);
  const restored = await member.request(duplicateSource, 'PATCH', { duplicate_of_id: null, if_updated_at: marked.updated_at });
  assert.equal(restored.status_id, 'studio-progress');
  assert.equal(restored.duplicate_of_id, null);
  assert.equal(restored.is_duplicate, false);
  await owner.request(duplicateSource, 'PATCH', { duplicate_of_id: privateOriginal.id });
  const moved = await owner.request(`/api/issues/${source.id}/move`, 'PATCH', { team_id: 'platform' });
  assert.equal(moved.duplicate_of_id, privateOriginal.id);
  assert.equal(moved.is_duplicate, true);
  assert.equal((await owner.request(duplicateSource, 'PATCH', { duplicate_of_id: null })).status_id, 'platform-backlog');
});

test('favorite folders keep personal ordering across issue moves and permission changes', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Favorite Studio', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const folders = '/api/favorites/folders';
  const placement = '/api/favorites/placement';
  const { id: folder } = await member.request(folders, 'POST', { name: 'Planning' }, 201);
  const { id: other } = await member.request(folders, 'POST', { name: 'Reviews' }, 201);
  await member.request(folders, 'POST', { name: 'planning' }, 409);
  await owner.request(`${folders}/${folder}`, 'PATCH', { name: 'Denied', version: 1 }, 404);
  await member.request(`${folders}/${other}`, 'PATCH', { direction: 'earlier', version: 1 });
  const state = () => member.request('/api/workspace');
  assert.deepEqual((await state()).favoriteFolders.map(item => item.id), [other, folder]);
  assert.deepEqual((await owner.request('/api/workspace')).favoriteFolders, []);
  const doc = await member.request('/api/documents', 'POST', { title: 'Plans', scope_kind: 'workspace' }, 201);
  const issue = { kind: 'issue', resource_id: 'PLT-7' };
  const document = { kind: 'document', resource_id: doc.id };
  for (const item of [issue, document]) {
    await member.request('/api/favorites', 'PATCH', { ...item, favorite: true });
    await member.request(placement, 'PATCH', { ...item, folder_id: folder });
  }
  const order = await state();
  assert.deepEqual(order.favorites, [{ ...issue, folder_id: folder }, { ...document, folder_id: folder }]);
  const expected = ['issue:PLT-7', 'document:' + doc.id];
  await member.request(placement, 'PATCH', { ...document, direction: 'earlier', expected });
  await member.request(placement, 'PATCH', { ...document, direction: 'earlier', expected }, 409);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.deepEqual((await state()).favorites, [{ ...document, folder_id: folder }]);
  await member.request(placement, 'PATCH', { ...issue, folder_id: other }, 404);
  const moved = await owner.request('/api/issues/PLT-7/move', 'PATCH', { team_id: 'studio' });
  assert.deepEqual((await state()).favorites, [{ ...document, folder_id: folder }, { ...issue, resource_id: moved.id, folder_id: folder }]);
  await member.request(`${folders}/${folder}`, 'DELETE', { version: 2 });
  assert.deepEqual((await state()).favorites, [{ ...issue, resource_id: moved.id }, document]);
  await member.request(placement, 'PATCH', { ...document, folder_id: other });
  await member.request('/api/favorites', 'PATCH', { ...document, favorite: false });
  await member.request('/api/favorites', 'PATCH', { ...document, favorite: true });
  assert.ok(!(await state()).favorites.find(item => item.resource_id === doc.id).folder_id);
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
  const activityConfig = { scope: 'mine', layout: 'list', tab: 'activity', filters: {} };
  const activity = await member.request('/api/views', 'POST', { name: 'My activity', config: activityConfig }, 201);
  assert.deepEqual((await member.request('/api/workspace')).views.find(item => item.id === activity.id).config, activityConfig);
  assert.equal((await owner.request('/api/workspace')).views.some(item => item.id === activity.id), false);
  await member.request('/api/views', 'POST', { name: 'Team activity', config: { ...activityConfig, scope: 'team/studio' } }, 400);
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

test('saved initiative views keep personal settings and follow filtered team access', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Planning Studio', password });
  for (const [actor, role] of [[member, 'member'], [guest, 'guest']]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: `${role}@example.test`, role, team_ids: role === 'guest' ? ['studio'] : [] }, 201);
    await actor.request('/api/invitations/accept', 'POST', { token: invite.token, name: role, password });
  }
  const label = await owner.request('/api/settings/labels', 'POST', { name: 'Cross-team coordination', team_id: 'platform' }, 201);
  const display = { tab: 'Active', order: 'target', descending: true, flat: true, summaries: false, hidden: ['owner'] };
  const view = { name: 'Platform work', config: { scope: 'initiatives', display, filters: { team: 'platform', label: label.id, priority: '3' } } };
  await guest.request('/api/views', 'POST', view, 404);
  await member.request('/api/views', 'POST', { ...view, config: { ...view.config, display: { ...display, hidden: ['name'] } } }, 400);
  const saved = await member.request('/api/views', 'POST', view, 201);
  const labelOnly = await member.request('/api/views', 'POST', { ...view, config: { ...view.config, filters: { label: label.id } } }, 201);
  const path = `/api/views/${saved.id}`;
  const favorite = { kind: 'view', resource_id: saved.id, favorite: true };
  const snapshot = () => member.request('/api/workspace');
  assert.deepEqual((await snapshot()).views.find(item => item.id === saved.id).config, view.config);
  await owner.request(path, 'PATCH', view, 404);
  assert.equal((await owner.request('/api/workspace')).views.some(item => item.id === saved.id), false);
  await member.request('/api/favorites', 'PATCH', favorite);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const revoked = await snapshot();
  assert.equal(revoked.views.some(item => [saved.id, labelOnly.id].includes(item.id)), false);
  assert.equal(revoked.favorites.some(item => item.resource_id === saved.id), false);
  await member.request('/api/favorites', 'PATCH', favorite, 404);
  await member.request(path, 'PATCH', view, 404);
  await member.request('/api/views', 'POST', view, 404);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'workspace', member_ids: [] });
  assert.deepEqual((await snapshot()).views.find(item => item.id === saved.id).config, view.config);
  await member.request(path, 'PATCH', { ...view, name: 'Updated planning' });
  assert.equal((await snapshot()).views.find(item => item.id === saved.id).name, 'Updated planning');
  await member.request(path, 'DELETE', {});
  assert.equal((await snapshot()).favorites.some(item => item.resource_id === saved.id), false);
});

test('attached project issue views follow both project and filter access', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const guest = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Project tabs', password });
  for (const [account, role, team_ids] of [[guest, 'guest', ['studio']], [member, 'member', []]]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: `${role}@example.test`, role, team_ids }, 201);
    await account.request('/api/invitations/accept', 'POST', { token: invite.token, name: role, password });
  }
  const config = { scope: 'projects/onboarding', layout: 'board', tab: 'all', filters: { priority: '1' }, attached: true };
  const input = { name: 'Critical work', config };
  const tab = await owner.request('/api/views', 'POST', input, 201);
  const lookup = async (actor, id = tab.id) => (await actor.request('/api/workspace')).views.find(view => view.id === id);
  assert.deepEqual((await lookup(guest)).config, config);
  assert.equal((await lookup(guest)).can_manage, false);
  assert.equal((await lookup(owner)).can_manage, true);
  await guest.request('/api/views', 'POST', input, 403);
  await owner.request('/api/views', 'POST', { ...input, visibility: 'workspace' }, 400);
  await owner.request('/api/views', 'POST', { ...input, config: { ...config, scope: 'issues' } }, 400);
  await member.request(`/api/views/${tab.id}`, 'PATCH', { name: 'Denied' }, 404);
  const { id: restricted } = await owner.request('/api/settings/labels', 'POST', { name: 'Platform only', team_id: 'platform' }, 201);
  const withFilter = await owner.request('/api/views', 'POST', { ...input, config: { ...config, filters: { label: restricted } } }, 201);
  const second = await member.request('/api/views', 'POST', { ...input, name: 'Second public tab' }, 201);
  const order = async actor => (await actor.request('/api/workspace')).views.filter(view => view.config.attached && view.config.scope === config.scope)
    .sort((a, b) => a.project_position - b.project_position).map(view => [view.id, view.project_position]);
  const orderPath = '/api/projects/onboarding/views/order';
  const expected = [tab.id, withFilter.id, second.id];
  assert.deepEqual(await order(owner), expected.map((id, position) => [id, position]));
  const move = { id: second.id, anchor: tab.id, direction: 'before', expected };
  await guest.request(orderPath, 'PATCH', move, 404);
  await member.request('/api/projects/library/views/order', 'PATCH', move, 404);
  assert.deepEqual(await member.request(orderPath, 'PATCH', move), { moved: true });
  await owner.request(orderPath, 'PATCH', move, 409);
  assert.deepEqual(await order(guest), [[second.id, 0], [tab.id, 1]]);
  await guest.request('/api/views/order', 'PATCH', { ...move, direction: 'after' });
  assert.deepEqual(await order(guest), [[second.id, 0], [tab.id, 1]]);
  assert.equal(await lookup(guest, withFilter.id), undefined);
  assert.ok(await lookup(member, withFilter.id));
  const teamConfig = { ...config, filters: { projectTeam: 'platform' } };
  const teamTab = await owner.request('/api/views', 'POST', { name: 'Platform issues', config: teamConfig }, 201);
  assert.deepEqual((await lookup(member, teamTab.id)).config, teamConfig);
  assert.equal(await lookup(guest, teamTab.id), undefined);
  await owner.request('/api/views', 'POST', { ...input, config: { ...teamConfig, scope: 'projects/library' } }, 404);
  await owner.request('/api/views', 'POST', { ...input, config: { ...teamConfig, scope: 'issues', attached: false } }, 400);
  const milestoneConfig = { ...config, attached: false, filters: { group: 'milestone' } };
  const milestoneView = await owner.request('/api/views', 'POST', { name: 'Milestones', config: milestoneConfig }, 201);
  assert.equal((await lookup(owner, milestoneView.id)).config.filters.group, 'milestone');
  await owner.request('/api/views', 'POST', { ...input, config: { ...milestoneConfig, scope: 'issues' } }, 400);
  const memberId = (await member.request('/api/workspace')).viewer;
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.ok(await lookup(member));
  assert.equal(await lookup(member, withFilter.id), undefined);
  assert.equal(await lookup(member, teamTab.id), undefined);
  await member.request(orderPath, 'PATCH', { ...move, anchor: withFilter.id }, 404);
  assert.deepEqual(await order(member), [[second.id, 0], [tab.id, 1]]);
  await member.request('/api/views', 'POST', input, 403);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [memberId] });
  assert.ok(await lookup(member));
  assert.equal(await lookup(guest), undefined);
  await owner.request(`/api/views/${tab.id}`, 'PATCH', { version: tab.version, config: { ...config, attached: false } });
  assert.ok(await lookup(owner));
  assert.equal(await lookup(member), undefined);
});

test('saved project views distinguish collection scopes and protect private initiative filters', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Project Studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const initiative = await owner.request('/api/initiatives', 'POST', { name: 'Platform plan', team_id: 'platform' }, 201);
  const display = { layout: 'timeline', sort: 'target', descending: true, zoom: 'month', group: 'status', showEmpty: true,
    listGroup: 'none', timelineGroup: 'status', timelineSchedule: 'unscheduled', hidden: [], labelColumns: [], pinned: ['name'], showDependencies: true, showCycles: true };
  const filters = { status: 'In progress', health: 'on_track', priority: '2' };
  const config = { scope: 'projects', display, filters };
  const save = (name, config, status = 201) => member.request('/api/views', 'POST', { name, config }, status);
  const workspace = await save('Workspace schedule', config);
  const scopedConfig = { ...config, scope: 'team/platform/projects' };
  const scoped = await save('Platform schedule', scopedConfig);
  const filtered = await save('Platform initiative', { ...config, filters: { initiative: initiative.id } });
  await save('Invalid layout', { ...config, display: { ...display, layout: 'map' } }, 400);
  await save('Invalid cycle overlay', { ...config, display: { ...display, showCycles: 'true' } }, 400);
  await save('Invalid timeline grouping', { ...config, display: { ...display, timelineGroup: 'unknown' } }, 400);
  await save('Invalid timeline schedule', { ...config, display: { ...display, timelineSchedule: 'unknown' } }, 400);
  const { timelineSchedule, ...olderDisplay } = display;
  const older = await save('Older display', { ...config, display: olderDisplay });
  assert.equal((await member.request('/api/workspace')).views.find(item => item.id === older.id).config.display.timelineSchedule, 'all');
  const board = { ...config, display: { ...display, layout: 'board', group: 'health', showEmpty: false } };
  const boardView = await save('Health board', board);
  await save('Invalid grouping', { ...board, display: { ...board.display, group: 'unknown' } }, 400);
  const list = { ...config, display: { ...display, layout: 'list', listGroup: 'priority', hidden: ['assignees'], pinned: ['name', 'priority'] } };
  const listView = await save('Grouped list', list);
  await save('Hidden name', { ...list, display: { ...list.display, hidden: ['name'] } }, 400);
  await save('Hidden pinned column', { ...list, display: { ...list.display, pinned: ['name', 'assignees'] } }, 400);
  await save('Invalid status', { ...config, filters: { status: 'Closed' } }, 400);
  const state = () => member.request('/api/workspace');
  assert.deepEqual((await state()).views.find(item => item.id === scoped.id).config, scopedConfig);
  assert.deepEqual((await state()).views.find(item => item.id === boardView.id).config, board);
  assert.deepEqual((await state()).views.find(item => item.id === listView.id).config, list);
  await member.request('/api/favorites', 'PATCH', { kind: 'view', resource_id: filtered.id, favorite: true });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const revoked = await state();
  assert.equal(revoked.views.some(item => item.id === workspace.id), true);
  assert.equal(revoked.views.some(item => [scoped.id, filtered.id].includes(item.id)), false);
  assert.equal(revoked.favorites.some(item => item.resource_id === filtered.id), false);
  await save('Unavailable scope', scopedConfig, 404);
  await save('Unavailable initiative', { ...config, filters: { initiative: initiative.id } }, 404);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'workspace', member_ids: [] });
  assert.deepEqual((await state()).views.find(item => item.id === scoped.id).config, scopedConfig);
  assert.equal((await state()).favorites.some(item => item.resource_id === filtered.id), true);
});

test('shared saved views enforce audience, filter access, owner writes, and stale visibility changes', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const teammate = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'View sharing', password });
  for (const [actor, name, role, teams] of [[member, 'member', 'member', []], [teammate, 'teammate', 'member', ['studio']], [guest, 'guest', 'guest', ['studio']]]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: `${name}@example.test`, role, team_ids: teams }, 201);
    await actor.request('/api/invitations/accept', 'POST', { token: invite.token, name, password });
  }
  const issueConfig = { scope: 'issues', layout: 'list', tab: 'all', filters: { project: 'reliability' } };
  const personal = await owner.request('/api/views', 'POST', { name: 'Delivery', config: issueConfig }, 201);
  const path = `/api/views/${personal.id}`;
  const find = async (actor, id = personal.id) => (await actor.request('/api/workspace')).views.find(view => view.id === id);
  const favorite = { kind: 'view', resource_id: personal.id, favorite: true };
  assert.equal(await find(member), undefined);
  await guest.request('/api/views', 'POST', { name: 'Guest view', config: { ...issueConfig, filters: {} }, visibility: 'workspace' }, 403);
  await owner.request(path, 'PATCH', { visibility: 'team', share_team_id: 'unknown' }, 403);
  const workspace = await owner.request(path, 'PATCH', { visibility: 'workspace', version: personal.version });
  assert.equal((await find(member)).can_manage, false);
  assert.equal((await find(owner)).visibility, 'workspace');
  assert.equal(await find(guest), undefined);
  await member.request(path, 'PATCH', { name: 'Unauthorized' }, 404);
  assert.deepEqual(await member.request(path, 'DELETE', {}), { removed: false });
  await member.request('/api/favorites', 'PATCH', favorite);
  await owner.request(path, 'PATCH', { visibility: 'private', version: personal.version }, 409);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.equal(await find(member), undefined);
  assert.deepEqual((await member.request('/api/workspace')).favorites, []);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'workspace', member_ids: [] });
  assert.ok(await find(member));
  const teamView = await owner.request(path, 'PATCH', { config: { ...issueConfig, filters: { assignee: 'me', group: 'assignee' } }, visibility: 'team', share_team_id: 'studio', version: workspace.version });
  assert.equal(await find(member), undefined);
  assert.equal((await find(teammate)).share_team_id, 'studio');
  assert.equal((await find(guest)).can_manage, false);
  assert.equal((await find(guest)).config.filters.assignee, 'me');
  await guest.request('/api/favorites', 'PATCH', favorite);
  await owner.request(path, 'DELETE', { version: teamView.version });
  assert.deepEqual((await guest.request('/api/workspace')).favorites, []);
  assert.equal(await find(teammate), undefined);
});

test('saved view order is personal and survives share revocation, retries, and deletion', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'View ordering', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const config = { scope: 'issues', tab: 'all', layout: 'list', filters: {} };
  const create = (actor, name, visibility) => actor.request('/api/views', 'POST', { name, visibility, config }, 201);
  const first = await create(owner, 'Shared first', 'workspace');
  const second = await create(owner, 'Shared second', 'workspace');
  const personal = await create(member, 'Personal view', 'private');
  const order = async actor => (await actor.request('/api/workspace')).views.map(view => view.id).filter(id => id !== 'high-priority');
  const move = { id: personal.id, anchor: first.id, direction: 'before' };
  await member.request('/api/views/order', 'PATCH', move);
  await member.request('/api/views/order', 'PATCH', move);
  assert.deepEqual(await order(member), [personal.id, first.id, second.id]);
  assert.deepEqual(await order(owner), [first.id, second.id]);
  await owner.request('/api/views/order', 'PATCH', { id: second.id, anchor: personal.id, direction: 'before' }, 404);
  await owner.request(`/api/views/${first.id}`, 'PATCH', { visibility: 'private' });
  await member.request('/api/views/order', 'PATCH', move, 404);
  assert.deepEqual(await order(member), [personal.id, second.id]);
  await owner.request(`/api/views/${first.id}`, 'PATCH', { visibility: 'workspace' });
  assert.deepEqual(await order(member), [personal.id, first.id, second.id]);
  await owner.request(`/api/views/${first.id}`, 'DELETE', {});
  const added = await create(member, 'New view', 'private');
  assert.deepEqual(await order(member), [personal.id, second.id, added.id]);
});

test('saved view followers receive accessible changes through their Inbox preferences', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Follow views', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const config = { scope: 'issues', tab: 'all', layout: 'list', filters: {} };
  const { id } = await owner.request('/api/views', 'POST', { name: 'Personal', config }, 201);
  const path = `/api/views/${id}`;
  const follow = (subscribed, status = 200) => member.request(path + '/subscription', 'PATCH', { subscribed }, status);
  const snapshot = () => member.request('/api/workspace');
  const notices = async () => (await snapshot()).inbox.filter(item => item.view_id === id);
  await follow(true, 404);
  await owner.request(path, 'PATCH', { visibility: 'workspace' });
  await follow(true);
  await follow(true);
  assert.equal((await snapshot()).views.find(view => view.id === id).subscribed, true);
  await owner.request(path, 'PATCH', { name: 'Personal' });
  assert.deepEqual(await notices(), []);
  await owner.request(path, 'PATCH', { name: 'Delivery' });
  const [first] = await notices();
  assert.equal(first.kind, 'saved_view_change');
  assert.equal(first.view_change_reason, 'name');
  await member.request('/api/inbox/read-all', 'PATCH', {});
  assert.ok((await notices())[0].read_at);
  await member.request('/api/inbox/' + first.id, 'PATCH', { read: false, snooze_hours: 2 });
  assert.ok((await notices())[0].snoozed_until);
  await member.request('/api/notification-preferences', 'PATCH', { version: 0, pause_until: Date.now() + 60_000 });
  await owner.request(path, 'PATCH', { name: 'Queued then unfollowed' });
  await follow(false);
  await member.request('/api/notification-preferences', 'PATCH', { version: 1, pause_until: null });
  assert.equal((await notices()).length, 1);
  await follow(true);
  await member.request('/api/notification-preferences', 'PATCH', { version: 2, pause_until: Date.now() + 60_000 });
  await owner.request(path, 'PATCH', { name: 'Queued then private' });
  await owner.request(path, 'PATCH', { visibility: 'private' });
  await member.request('/api/inbox/' + first.id, 'PATCH', { read: true }, 404);
  await member.request('/api/notification-preferences', 'PATCH', { version: 3, pause_until: null });
  assert.deepEqual(await notices(), []);
  await owner.request(path, 'PATCH', { visibility: 'workspace' });
  assert.equal((await notices()).length, 1);
  await member.request('/api/notification-preferences', 'PATCH', { version: 4, muted: ['saved_view_changes'] });
  await owner.request(path, 'PATCH', { name: 'Muted change' });
  assert.equal((await notices()).length, 1);
  await member.request('/api/notification-preferences', 'PATCH', { version: 5, muted: [], pause_until: Date.now() + 60_000 });
  await owner.request(path, 'PATCH', { config: { ...config, layout: 'board' } });
  assert.equal((await notices()).length, 1);
  await member.request('/api/notification-preferences', 'PATCH', { version: 6, pause_until: null });
  assert.equal((await notices()).length, 2);
  assert.ok((await notices()).some(notice => notice.view_change_reason === 'settings'));
  await owner.request(path, 'PATCH', { name: 'Compact delivery', config });
  assert.ok((await notices()).some(notice => notice.view_change_reason === 'name_and_settings'));
  await owner.request(path, 'DELETE', {});
  assert.deepEqual(await notices(), []);
});

test('bulk project edits enforce access and versions atomically', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Project operations', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const current = async actor => (await actor.request('/api/workspace')).projects;
  const items = (await current(owner)).filter(project => ['library', 'onboarding'].includes(project.id));
  const projects = items.map(({ id, version }) => ({ id, version })).reverse();
  const batch = { projects, property: 'priority', value: 1 };
  const edit = (actor, input = batch, code = 200) => actor.request('/api/projects/bulk', 'PATCH', input, code);
  await edit(member, batch, 404);
  await edit(owner, { ...batch, projects: [projects[0], { ...projects[1], version: projects[1].version - 1 }] }, 409);
  assert.deepEqual((await current(owner)).filter(project => items.some(item => item.id === project.id)), items);
  await edit(owner, { ...batch, projects: [projects[0], projects[0]] }, 400);
  assert.deepEqual(await edit(owner), { updated: 2 });
  await edit(owner, batch, 409);
  const revised = (await current(owner)).filter(project => items.some(item => item.id === project.id));
  assert.ok(revised.every(project => project.priority === 1));
  assert.deepEqual(await edit(owner, { projects: revised.map(({ id, version }) => ({ id, version })), property: 'status', value: 'Done' }), { updated: 2 });
  assert.ok((await current(owner)).filter(project => items.some(item => item.id === project.id)).every(project => project.status === 'Done'));
  const library = (await current(owner)).find(project => project.id === 'library');
  const path = '/api/projects/library/property';
  const property = (field, value, revision = library.version, status = 200) => owner.request(path, 'PATCH', { property: field, value, version: revision }, status);
  await property('target_date', '2000-01-01', library.version, 400);
  await property('lead_id', 'unknown', library.version, 400);
  await property('team_ids', ['platform'], library.version, 400);
  await member.request('/api/projects/onboarding/property', 'PATCH', { property: 'description', value: 'Denied', version: library.version }, 404);
  assert.deepEqual(await property('target_date', null), { updated: true });
  await property('lead_id', null, library.version, 409);
  assert.deepEqual(await property('lead_id', null, library.version + 1), { updated: true });
  assert.deepEqual(await property('description', 'Updated **description**', library.version + 2), { updated: true });
  const changed = (await current(owner)).find(project => project.id === 'library');
  assert.deepEqual([changed.description, changed.lead_id, changed.target_date], ['Updated **description**', null, null]);
  assert.deepEqual([changed.name, changed.status, changed.start_date, changed.priority], [library.name, library.status, library.start_date, library.priority]);
  assert.equal(changed.summary, '');
  assert.equal(changed.icon, 'project');
  await property('summary', 'a'.repeat(241), changed.version, 400);
  await property('appearance', { icon: 'unknown', color: 'rose' }, changed.version, 400);
  await property('appearance', { icon: 'document', color: 'unknown' }, changed.version, 400);
  assert.deepEqual((await current(owner)).find(project => project.id === 'library'), changed);
  assert.deepEqual(await property('summary', '  A short project summary  ', changed.version), { updated: true });
  const appearance = { icon: 'document', color: 'rose' };
  await property('appearance', appearance, changed.version, 409);
  assert.deepEqual(await property('appearance', appearance, changed.version + 1), { updated: true });
  const saved = (await current(owner)).find(project => project.id === 'library');
  assert.deepEqual(saved, {
    ...changed, ...appearance, summary: 'A short project summary', version: changed.version + 2,
    updated_at: saved.updated_at,
  });
  assert.deepEqual(await property('appearance', appearance, saved.version), { updated: false });
  assert.deepEqual((await current(owner)).find(project => project.id === 'library'), saved);
});

test('project labels use a separate catalog and follow project team access', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Label workspace', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const issueLabel = await owner.request('/api/settings/labels', 'POST', { name: 'Launch' }, 201);
  const catalog = '/api/settings/project-labels';
  const publicLabel = await owner.request(catalog, 'POST', { name: 'Launch' }, 201);
  const privateLabel = await owner.request(catalog, 'POST', { name: 'Infrastructure', team_id: 'platform' }, 201);
  await member.request(catalog, 'POST', { name: 'Denied' }, 403);
  await owner.request(catalog, 'POST', { name: 'launch' }, 409);
  const draft = { name: 'Multi-team delivery', team_ids: ['studio', 'platform'], label_ids: [publicLabel.id, privateLabel.id, publicLabel.id] };
  await owner.request('/api/projects', 'POST', { ...draft, label_ids: [issueLabel.id] }, 400);
  await owner.request('/api/projects', 'POST', { ...draft, team_ids: ['studio'] }, 400);
  const { id } = await owner.request('/api/projects', 'POST', draft, 201);
  const path = `/api/projects/${id}`;
  const workspace = actor => actor.request('/api/workspace');
  const getProject = async actor => (await workspace(actor)).projects.find(project => project.id === id);
  let current = await getProject(owner);
  assert.deepEqual(current.label_ids, [privateLabel.id, publicLabel.id]);
  assert.deepEqual((await getProject(member)).label_ids, [publicLabel.id]);
  const visible = await workspace(member);
  assert.deepEqual(visible.projectLabels.map(label => label.id), [publicLabel.id]);
  assert.ok(visible.labels.some(label => label.id === issueLabel.id));
  const patchLabels = (actor, value, version, status = 200) => actor.request(`${path}/property`, 'PATCH', { property: 'labels', value, version }, status);
  await patchLabels(member, [], current.version, 404);
  await patchLabels(owner, [], current.version - 1, 409);
  const filterConfig = { scope: 'projects', filters: { label: privateLabel.id }, display: { group: 'label', listGroup: 'label' } };
  const saved = await owner.request('/api/views', 'POST', { name: 'Private work', config: filterConfig, visibility: 'workspace' }, 201);
  const grouped = (await workspace(owner)).views.find(view => view.id === saved.id);
  assert.deepEqual([grouped.config.display.group, grouped.config.display.listGroup], ['label', 'label']);
  assert.ok(!(await workspace(member)).views.some(view => view.id === saved.id));
  await member.request('/api/views', 'POST', { name: 'Unavailable label', config: filterConfig }, 404);
  const issueConfig = { scope: 'team/studio', filters: { projectLabel: privateLabel.id }, layout: 'list', tab: 'all' };
  const issueView = await owner.request('/api/views', 'POST', { name: 'Issues by private label', config: issueConfig, visibility: 'workspace' }, 201);
  assert.ok(!(await workspace(member)).views.some(view => view.id === issueView.id));
  await member.request('/api/views', 'POST', { name: 'Inaccessible filter', config: issueConfig }, 404);
  await member.request('/api/views', 'POST', { name: 'Wrong catalog', config: { ...issueConfig, filters: { projectLabel: issueLabel.id } } }, 404);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'workspace', member_ids: [] });
  assert.deepEqual((await workspace(member)).views.find(view => view.id === issueView.id)?.config, issueConfig);
  await member.request('/api/favorites', 'PATCH', { kind: 'view', resource_id: issueView.id, favorite: true });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const afterRevocation = await workspace(member);
  assert.ok(!afterRevocation.views.some(view => view.id === issueView.id));
  assert.ok(!afterRevocation.favorites.some(favorite => favorite.resource_id === issueView.id));
  await owner.request(`${catalog}/${publicLabel.id}`, 'PATCH', { archived: true });
  assert.deepEqual(await patchLabels(owner, current.label_ids, current.version), { updated: false });
  await owner.request('/api/projects', 'POST', { ...draft, label_ids: [publicLabel.id] }, 400);
  await owner.request(path, 'PATCH', { ...draft, team_ids: ['studio'], label_ids: [privateLabel.id], version: current.version }, 400);
  assert.deepEqual(await getProject(owner), current);
  const { label_ids: _labels, ...fullEdit } = draft;
  await owner.request(path, 'PATCH', { ...fullEdit, team_ids: ['studio'], version: current.version });
  current = await getProject(owner);
  assert.deepEqual(current.label_ids, [publicLabel.id]);
  await owner.request(path, 'PATCH', { ...fullEdit, version: current.version });
  current = await getProject(owner);
  assert.deepEqual(current.label_ids, [publicLabel.id]);
  assert.deepEqual(await patchLabels(owner, [], current.version), { updated: true });
  current = await getProject(owner);
  await patchLabels(owner, [publicLabel.id], current.version, 400);
  await owner.request(`${catalog}/${publicLabel.id}`, 'PATCH', { archived: false });
  assert.deepEqual(await patchLabels(owner, [publicLabel.id], current.version), { updated: true });
});

test('project label groups enforce scope and selection across assignments and saved displays', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Label groups', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const groups = '/api/settings/project-label-groups';
  const labels = '/api/settings/project-labels';
  const { id: group } = await owner.request(groups, 'POST', { name: 'Workstream' }, 201);
  const { id: restricted } = await owner.request(groups, 'POST', { name: 'Infrastructure', team_id: 'platform' }, 201);
  await member.request(groups, 'POST', { name: 'Unauthorized' }, 403);
  await owner.request(labels, 'POST', { name: 'Mismatched', group_id: restricted }, 400);
  const { id: first } = await owner.request(labels, 'POST', { name: 'Design', group_id: group }, 201);
  const { id: second } = await owner.request(labels, 'POST', { name: 'Engineering', group_id: group }, 201);
  const { id: ungrouped } = await owner.request(labels, 'POST', { name: 'Design' }, 201);
  await owner.request(labels, 'POST', { name: 'design', group_id: group }, 409);
  const draft = { name: 'Delivery', team_ids: ['studio', 'platform'], label_ids: [first, second] };
  await owner.request('/api/projects', 'POST', draft, 400);
  const { id } = await owner.request('/api/projects', 'POST', { ...draft, label_ids: [first, ungrouped] }, 201);
  await owner.request(`${labels}/${ungrouped}`, 'PATCH', { name: 'Different name', group_id: group }, 409);
  const state = () => owner.request('/api/workspace');
  assert.equal((await state()).projectLabels.find(label => label.id === ungrouped).group_id, null);
  const setLabels = async (value, status = 200) => {
    const { version } = (await state()).projects.find(project => project.id === id);
    return owner.request(`/api/projects/${id}/property`, 'PATCH', { property: 'labels', value, version }, status);
  };
  await setLabels([first, second], 400);
  await owner.request(`${groups}/${group}`, 'PATCH', { name: 'Workstream', selection_mode: 'multiple' });
  await setLabels([first, second]);
  await owner.request(`${groups}/${group}`, 'PATCH', { name: 'Invalid rename', selection_mode: 'single' }, 409);
  assert.equal((await state()).projectLabelGroups.find(item => item.id === group).name, 'Workstream');
  await owner.request(`${groups}/${group}`, 'PATCH', { archived: true });
  await setLabels([first]);
  await setLabels([first, second], 400);
  await owner.request(`${groups}/${group}`, 'PATCH', { archived: false });
  await owner.request(`${groups}/${group}`, 'PATCH', { name: 'Workstream', selection_mode: 'single' });
  const audience = { visibility: 'workspace' };
  const key = `group:${restricted}`;
  const config = { scope: 'projects', filters: {}, display: { group: key, listGroup: key, labelColumns: [restricted] } };
  const view = await owner.request('/api/views', 'POST', { name: 'Infrastructure board', ...audience, config }, 201);
  const issueConfig = { scope: 'issues', filters: { projectLabel: key }, layout: 'list', tab: 'all' };
  const issueView = await owner.request('/api/views', 'POST', { name: 'Infrastructure issues', ...audience, config: issueConfig }, 201);
  const saved = (await state()).views.find(item => item.id === view.id).config.display;
  assert.deepEqual([saved.group, saved.listGroup, saved.labelColumns], [key, key, [restricted]]);
  const visible = await member.request('/api/workspace');
  assert.deepEqual(visible.projectLabelGroups.map(item => item.id), [group]);
  assert.ok(!visible.views.some(item => [view.id, issueView.id].includes(item.id)));
  await member.request('/api/views', 'POST', { name: 'Hidden display', config }, 404);
  const privateTimeline = { ...config, display: { layout: 'timeline', timelineGroup: key } };
  await member.request('/api/views', 'POST', { name: 'Hidden timeline group', config: privateTimeline }, 404);
  await member.request('/api/views', 'POST', { name: 'Hidden filter', config: issueConfig }, 404);
  const before = (await state()).projects.find(project => project.id === id);
  const create = { property: 'labels', value: [], version: before.version, new_label: { name: 'Delivery', group_id: group, color: 'purple' } };
  const property = `/api/projects/${id}/property`;
  const library = (await state()).projects.find(project => project.id === 'library');
  await member.request('/api/projects/library/property', 'PATCH', { ...create, version: library.version }, 403);
  await owner.request('/api/projects/library/property', 'PATCH', {
    ...create, version: library.version, new_label: { name: 'Out of scope', team_id: 'platform' },
  }, 400);
  await owner.request(property, 'PATCH', { ...create, version: before.version - 1 }, 409);
  await owner.request(property, 'PATCH', { ...create, value: [first] }, 400);
  assert.ok(!(await state()).projectLabels.some(label => label.name === 'Delivery'));
  assert.deepEqual((await state()).projects.find(project => project.id === id), before);
  const created = await owner.request(property, 'PATCH', create);
  assert.equal(created.updated, true);
  const after = await state();
  assert.deepEqual(after.projects.find(project => project.id === id).label_ids, [created.label_id]);
  assert.equal(after.projectLabels.find(label => label.id === created.label_id).color, 'purple');
  await owner.request(property, 'PATCH', { ...create, version: before.version + 1 }, 409);
  assert.equal((await state()).projects.find(project => project.id === id).version, before.version + 1);
});

test('same-name team project labels share an assignment without merging their scopes', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Shared labels', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const label = values => owner.request('/api/settings/project-labels', 'POST', values, 201);
  const privateLabel = await label({ name: 'Launch', team_id: 'platform', color: 'rose' });
  const draft = { name: 'Shared readiness', team_ids: ['platform', 'studio'] };
  const initial = await owner.request('/api/projects', 'POST', { ...draft, label_ids: [privateLabel.id] }, 201);
  const publicLabel = await label({ name: 'launch', team_id: 'studio', color: 'green' });
  const workspaceLabel = await label({ name: 'Launch' });
  const group = await owner.request('/api/settings/project-label-groups', 'POST', { name: 'Stage', team_id: 'studio' }, 201);
  const grouped = await label({ name: 'Launch', team_id: 'studio', group_id: group.id });
  const other = await owner.request('/api/projects', 'POST', { ...draft, name: 'Joint release', label_ids: [publicLabel.id] }, 201);
  const project = async (actor, id) => (await actor.request('/api/workspace')).projects.find(item => item.id === id);
  assert.deepEqual(new Set((await project(owner, other.id)).label_ids), new Set([publicLabel.id, privateLabel.id]));
  assert.deepEqual((await project(member, other.id)).label_ids, [publicLabel.id]);
  assert.deepEqual((await project(member, initial.id)).label_ids, []);
  const before = await project(owner, initial.id);
  const initialPath = `/api/projects/${initial.id}`;
  await owner.request(initialPath, 'PATCH', { ...draft, team_ids: ['studio'], version: before.version });
  const moved = await project(owner, initial.id);
  assert.deepEqual(moved.label_ids, [publicLabel.id]);
  const change = (actor, version, value, status = 200) => actor.request(`${initialPath}/property`, 'PATCH', { property: 'labels', value, version }, status);
  await change(member, moved.version, [privateLabel.id], 400);
  await change(member, moved.version, [publicLabel.id, workspaceLabel.id, grouped.id]);
  const saved = await project(member, initial.id);
  assert.deepEqual(new Set(saved.label_ids), new Set([publicLabel.id, workspaceLabel.id, grouped.id]));
  await change(member, saved.version, [workspaceLabel.id, grouped.id]);
  assert.deepEqual(new Set((await project(owner, initial.id)).label_ids), new Set([workspaceLabel.id, grouped.id]));
  const version = (await project(owner, other.id)).version;
  await owner.request(`/api/projects/${other.id}/property`, 'PATCH', { property: 'labels', version, value: [] });
  assert.deepEqual((await project(owner, other.id)).label_ids, []);
});

test('project labels inherit through team ancestors while keeping private assignments scoped', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Team hierarchy', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const db = new DatabaseSync(filename);
  db.prepare("INSERT INTO teams(id, name, code, color) VALUES ('division', 'Division', 'DIV', 'blue')").run();
  const insert = db.prepare("INSERT INTO teams(id, name, code, color, parent_id) VALUES (?, ?, ?, 'blue', ?)");
  let above = null;
  for (let level = 1; level <= 4; level += 1) {
    const id = `level-${level}`;
    insert.run(id, `Level ${level}`, `L${level}`, above);
    above = id;
  }
  db.close();
  const state = actor => actor.request('/api/workspace');
  const memberId = (await state(member)).viewer;
  const parent = (actor, child, parent_id, if_parent_id, status = 200) => actor.request(`/api/settings/teams/${child}/hierarchy`, 'PATCH', { parent_id, if_parent_id }, status);
  const access = (team, visibility, member_ids, status = 200) => owner.request(`/api/settings/teams/${team}`, 'PATCH', { visibility, member_ids }, status);
  const label = values => owner.request('/api/settings/project-labels', 'POST', values, 201);
  const ancestor = await label({ name: 'Division objective', team_id: 'division' });
  const parentLabel = await label({ name: 'Parent objective', team_id: 'studio' });
  const publicLabel = await label({ name: 'Workspace objective' });
  const draft = { name: 'Child delivery', team_ids: ['platform'], label_ids: [ancestor.id, parentLabel.id] };
  await owner.request('/api/projects', 'POST', draft, 400);
  await parent(member, 'platform', 'studio', null, 403);
  await parent(owner, 'studio', 'division', null);
  await parent(owner, 'platform', 'studio', null);
  await parent(owner, 'division', 'platform', null, 409);
  await parent(owner, 'division', 'level-4', null, 409);
  await parent(owner, 'platform', null, null, 409);
  assert.deepEqual((await state(member)).teams.find(team => team.id === 'platform').project_label_team_ids, ['platform', 'studio', 'division']);
  const { id } = await owner.request('/api/projects', 'POST', draft, 201);
  const project = async actor => (await state(actor)).projects.find(item => item.id === id);
  assert.deepEqual(new Set((await project(member)).label_ids), new Set([ancestor.id, parentLabel.id]));
  await access('studio', 'private', [], 409);
  await access('platform', 'private', [memberId]);
  await access('studio', 'private', []);
  await access('platform', 'workspace', [], 409);
  const visible = await state(member);
  const child = visible.teams.find(team => team.id === 'platform');
  assert.equal(child.parent_id, null);
  assert.deepEqual(child.project_label_team_ids, ['platform', 'division']);
  assert.ok(!visible.projectLabels.some(label => label.id === parentLabel.id));
  const draftProperty = (version, value) => ({ property: 'labels', value, version });
  const path = `/api/projects/${id}/property`;
  const current = await project(member);
  assert.deepEqual(current.label_ids, [ancestor.id]);
  await member.request(path, 'PATCH', draftProperty(current.version, [parentLabel.id]), 400);
  await member.request(path, 'PATCH', draftProperty(current.version, [publicLabel.id]));
  assert.deepEqual(new Set((await project(owner)).label_ids), new Set([publicLabel.id, parentLabel.id]));
  const before = await project(owner);
  await parent(owner, 'platform', 'division', 'studio');
  const after = await project(owner);
  assert.deepEqual(after.label_ids, [publicLabel.id]);
  assert.equal(after.version, before.version + 1);
  await owner.request(path, 'PATCH', draftProperty(before.version, [ancestor.id]), 409);
  await owner.request(path, 'PATCH', draftProperty(after.version, [ancestor.id, publicLabel.id]));
  const detached = await parent(owner, 'platform', null, 'division');
  assert.deepEqual(detached, { updated: true });
  assert.deepEqual((await project(owner)).label_ids, [publicLabel.id]);
});

test('project ownership transfers require full team access and the current project version', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Ownership Studio', password });
  for (const [actor, role, team_ids] of [[member, 'member', []], [guest, 'guest', ['studio']]]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST', { email: role + '@example.test', role, team_ids }, 201);
    await actor.request('/api/invitations/accept', 'POST', { token, name: role, password });
  }
  const ownerId = (await owner.request('/api/workspace')).viewer;
  const memberId = (await member.request('/api/workspace')).viewer;
  const guestId = (await guest.request('/api/workspace')).viewer;
  const { id } = await member.request('/api/projects', 'POST', { name: 'Ownership test', team_ids: ['studio', 'platform'], lead_id: ownerId }, 201);
  const path = `/api/projects/${id}/ownership`;
  const lookup = async actor => (await actor.request('/api/workspace')).projects.find(item => item.id === id);
  const created = await lookup(member);
  assert.equal(created.owner_id, memberId);
  assert.equal(created.lead_id, ownerId);
  await guest.request(path, 'GET', undefined, 404);
  await member.request(path, 'PATCH', { owner_id: guestId, version: created.version }, 400);
  await member.request(path, 'PATCH', { owner_id: ownerId, version: created.version - 1 }, 409);
  await member.request(path, 'PATCH', { owner_id: ownerId, version: created.version });
  await member.request(path, 'GET', undefined, 404);
  assert.equal((await lookup(member)).can_edit, true);
  const transfer = await owner.request(path);
  assert.equal(transfer.owner_id, ownerId);
  await owner.request(path, 'PATCH', { owner_id: memberId, version: transfer.version });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  await member.request(path, 'PATCH', { owner_id: ownerId, version: transfer.version + 1 }, 404);
  const ineligible = await lookup(owner);
  assert.equal(ineligible.owner_eligible, false);
  assert.equal(ineligible.owner_id, memberId);
  assert.deepEqual((await owner.request(path)).candidates.map(person => person.id), [ownerId]);
  await owner.request(path, 'PATCH', { owner_id: ownerId, version: ineligible.version });
  assert.equal((await lookup(owner)).owner_eligible, true);
});

test('project team transfer previews labels, blocked issues, and access changes before applying', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Transfer Studio', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await guest.request('/api/invitations/accept', 'POST', { token, name: 'Guest', password });
  const guestId = (await guest.request('/api/workspace')).viewer;
  const { id: label } = await owner.request('/api/settings/project-labels', 'POST', { team_id: 'studio', name: 'Studio label' }, 201);
  const { id } = await owner.request('/api/projects', 'POST', { name: 'Move plan', team_ids: ['studio'], lead_id: guestId, label_ids: [label] }, 201);
  const path = `/api/projects/${id}`;
  const state = () => owner.request('/api/workspace');
  const version = async () => (await state()).projects.find(project => project.id === id).version;
  await owner.request(`${path}/members`, 'PATCH', { version: await version(), member_ids: [guestId] });
  const transfer = { name: 'Move plan', team_ids: ['platform'], version: await version(), lead_id: guestId };
  const preview = (input = transfer, actor = owner, code = 200) => actor.request(`${path}/teams/preview`, 'POST', input, code);
  await preview(transfer, guest, 404);
  await preview({ ...transfer, version: transfer.version - 1 }, owner, 409);
  const impact = await preview();
  assert.deepEqual(impact, { add: ['platform'], remove: ['studio'], leadEligible: false, issueCount: 0, examples: [],
    labelsAdded: [], labelsRemoved: ['Studio label'], membersLosingAccess: 1, ownerNeedsReassignment: false });
  assert.equal(await version(), transfer.version);
  const valid = { ...transfer, lead_id: null };
  const review = await preview(valid);
  const issue = await owner.request('/api/issues', 'POST', { team_id: 'studio', project_id: id, title: 'New blocker' }, 201);
  await owner.request(path, 'PATCH', { ...valid, team_review: review }, 409);
  assert.equal((await preview(valid)).examples[0].identifier, issue.identifier);
  assert.ok((await state()).projectTeams.some(link => link.project_id === id && link.team_id === 'studio'));
  await owner.request(`/api/issues/${issue.id}`, 'PATCH', { project_id: null });
  await owner.request(path, 'PATCH', { ...valid, team_review: await preview(valid) });
  const after = (await state()).projects.find(project => project.id === id);
  assert.deepEqual([after.lead_id, after.label_ids], [null, []]);
  assert.ok(!(await guest.request('/api/workspace')).projects.some(project => project.id === id));
});

test('project rosters are explicit, versioned, and scoped to visible project teams', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const restricted = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Project roster', password });
  for (const [actor, email, role, team_ids] of [[member, 'member', 'member', []], [restricted, 'restricted', 'guest', ['platform']]]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: `${email}@example.test`, role, team_ids }, 201);
    await actor.request('/api/invitations/accept', 'POST', { token: invite.token, name: email, password });
  }
  const workspace = actor => actor.request('/api/workspace');
  const memberId = (await workspace(member)).viewer;
  const guestId = (await workspace(restricted)).viewer;
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [guestId] });
  const { id } = await owner.request('/api/projects', 'POST', { name: 'Shared roadmap', team_ids: ['studio', 'platform'] }, 201);
  await owner.request('/api/issues', 'POST', { team_id: 'studio', title: 'Assigned work only', project_id: id, assignee_id: memberId }, 201);
  const members = async actor => (await workspace(actor)).projectMembers.filter(link => link.project_id === id).map(link => link.person_id);
  const version = async () => (await workspace(owner)).projects.find(project => project.id === id).version;
  const patch = (actor, member_ids, revision, status = 200) => actor.request(`/api/projects/${id}/members`, 'PATCH', { member_ids, version: revision }, status);
  assert.deepEqual(await members(owner), []);
  const start = await version();
  await patch(member, [memberId], start, 404);
  await patch(owner, [memberId, 'missing'], start, 400);
  assert.deepEqual(await members(owner), []);
  assert.deepEqual(await patch(owner, [guestId, memberId, memberId], start), { updated: true });
  assert.deepEqual(await members(owner), [guestId, memberId]);
  assert.deepEqual(await members(member), [memberId]);
  assert.deepEqual(await members(restricted), [guestId]);
  await patch(owner, [], start, 409);
  const current = await version();
  assert.deepEqual(await patch(owner, [guestId, memberId], current), { updated: false });
  assert.equal(await version(), current);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.deepEqual(await members(owner), [memberId]);
  assert.deepEqual(await members(restricted), []);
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

test('issue resource links follow issue access and publish atomically with drafts', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Links', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const draftId = randomUUID();
  const values = { team_id: 'studio', title: 'Review resource links', resources: [{ url: 'HTTPS://EXAMPLE.TEST' }] };
  const draft = await owner.request('/api/drafts', 'POST', { id: draftId, values }, 201);
  const expected = [{ name: 'example.test', url: 'https://example.test/' }];
  assert.deepEqual(draft.values.resources, expected);
  await member.request(`/api/drafts/${draftId}`, 'GET', undefined, 404);
  const payload = { ...values, draft_id: draftId, draft_version: draft.version };
  await owner.request('/api/issues', 'POST', { ...payload, resources: [...expected, { url: 'https://secret@example.test' }] }, 400);
  await owner.request('/api/issues', 'POST', { ...payload, resources: [...expected, { url: 'https://example.test' }] }, 400);
  const lookup = async (viewer, issueId) => (await viewer.request('/api/workspace')).issueResources.filter(link => link.issue_id === issueId);
  const unchanged = await owner.request('/api/workspace');
  assert.ok(!unchanged.issues.some(issue => issue.title === values.title));
  assert.equal((await owner.request(`/api/drafts/${draftId}`)).version, draft.version);
  const issue = await owner.request('/api/issues', 'POST', payload, 201);
  assert.equal((await owner.request('/api/issues', 'POST', payload, 201)).id, issue.id);
  const [link] = await lookup(member, issue.id);
  assert.deepEqual((await lookup(owner, issue.id)).map(({ name, url }) => ({ name, url })), expected);
  const path = `/api/issues/${issue.id}/resources`;
  await owner.request(path, 'POST', { url: 'https://example.test' }, 409);
  await owner.request(path, 'POST', { url: 'javascript:alert(1)' }, 400);
  const version = { if_updated_at: link.updated_at };
  await member.request(`${path}/${link.id}`, 'PATCH', { ...version, name: 'Design', url: 'https://example.test/design' });
  await owner.request(`${path}/${link.id}`, 'DELETE', version, 409);
  await owner.request(`/api/issues/${issue.id}/move`, 'PATCH', { team_id: 'platform' });
  assert.deepEqual(await lookup(member, issue.id), []);
  await member.request(path, 'POST', { url: 'https://example.test/other' }, 404);
  const [moved] = await lookup(owner, issue.id);
  assert.equal(moved.name, 'Design');
  await owner.request(`/api/issues/${issue.id}/archive`, 'PATCH', { archived: true });
  await owner.request(`${path}/${link.id}`, 'DELETE', { if_updated_at: moved.updated_at }, 409);
  await owner.request(`/api/issues/${issue.id}/archive`, 'PATCH', { archived: false });
  await owner.request(`${path}/${link.id}`, 'DELETE', { if_updated_at: moved.updated_at });
  assert.deepEqual(await lookup(owner, issue.id), []);
});

test('issue drafts sync privately, retain the latest revision, and are consumed with issue creation', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const ownerSecond = client(address);
  const member = client(address);
  const memberSecond = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Draft Studio', password });
  await ownerSecond.request('/api/sign-in', 'POST', { email: 'owner@example.test', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await memberSecond.request('/api/sign-in', 'POST', { email: 'member@example.test', password });
  const id = randomUUID();
  const values = { team_id: 'studio', title: 'Draft handoff', description: 'Notes under review', priority: '2', label_ids: ['bug'] };
  const path = `/api/drafts/${id}`;
  const running = await ownerSecond.events(t);
  const draft = await owner.request('/api/drafts', 'POST', { id, values }, 201);
  await waitFor(() => running.messages.includes('workspace'));
  assert.equal(draft.version, 1);
  assert.deepEqual((await ownerSecond.request('/api/workspace')).issueDrafts, [{
    id, team_id: 'studio', version: 1, updated_at: draft.updated_at, title: values.title,
  }]);
  assert.deepEqual((await ownerSecond.request(path)).values, values);
  assert.deepEqual((await member.request('/api/workspace')).issueDrafts, []);
  await member.request(path, 'GET', undefined, 404);
  await member.request(path, 'DELETE', { version: 1 }, 404);

  const revised = { ...values, title: 'Updated draft handoff' };
  const updated = await ownerSecond.request(path, 'PATCH', { version: 1, values: revised });
  assert.equal(updated.version, 2);
  assert.deepEqual(await ownerSecond.request(path, 'PATCH', { version: 1, values: revised }), updated);
  await owner.request(path, 'PATCH', { version: 1, values }, 409);
  await owner.request(path, 'DELETE', { version: 1 }, 409);
  const creation = { ...revised, priority: 2, draft_id: id, draft_version: 2 };
  await owner.request('/api/issues', 'POST', { ...creation, status_id: 'missing' }, 400);
  assert.equal((await owner.request(path)).version, 2);
  const issued = await owner.request('/api/issues', 'POST', creation, 201);
  assert.equal(issued.title, revised.title);
  await ownerSecond.request(path, 'GET', undefined, 404);
  assert.equal((await ownerSecond.request('/api/issues', 'POST', creation, 201)).id, issued.id);
  await ownerSecond.request('/api/issues', 'POST', { ...creation, draft_version: 1 }, 409);
  assert.equal((await owner.request('/api/workspace')).issues.filter(item => item.title === revised.title).length, 1);
  assert.deepEqual(await owner.request('/api/drafts/import', 'POST', { id, values }), { imported: false });

  const legacyId = randomUUID();
  const legacy = { id: legacyId, values: { team_id: 'platform', description: 'Saved on this browser' } };
  assert.deepEqual(await member.request('/api/drafts/import', 'POST', legacy), { imported: true });
  assert.deepEqual(await memberSecond.request('/api/drafts/import', 'POST', { ...legacy, values: { ...legacy.values, title: 'Older local copy' } }), { imported: false });
  const legacyPath = `/api/drafts/${legacyId}`;
  assert.equal((await memberSecond.request(legacyPath)).values.title, '');
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.deepEqual((await memberSecond.request('/api/workspace')).issueDrafts, []);
  await memberSecond.request(legacyPath, 'GET', undefined, 404);
  await memberSecond.request(legacyPath, 'PATCH', { version: 1, values }, 404);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'workspace', member_ids: [] });
  await memberSecond.request(legacyPath, 'DELETE', { version: 1 });
  assert.deepEqual(await member.request('/api/drafts/import', 'POST', legacy), { imported: false });
  await member.request(legacyPath, 'GET', undefined, 404);
});

test('initiatives group projects, publish health updates, and preserve access and history through recovery', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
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
  const { id: workspaceLabel } = await owner.request('/api/settings/labels', 'POST', { name: 'Strategic' }, 201);
  const { id: privateLabel } = await owner.request('/api/settings/labels', 'POST', { name: 'Restricted', team_id: 'platform' }, 201);
  await guest.request('/api/initiatives', 'POST', draft, 403);
  await owner.request('/api/initiatives', 'POST', { ...draft, label_ids: [privateLabel] }, 400);
  const initiative = await owner.request('/api/initiatives', 'POST', { ...draft, label_ids: [workspaceLabel, workspaceLabel] }, 201);
  const secret = await owner.request('/api/initiatives', 'POST', { ...draft, name: 'Private roadmap', team_id: 'platform', label_ids: [privateLabel] }, 201);
  const path = `/api/initiatives/${initiative.id}`;
  await member.request(path, 'PATCH', { label_ids: [] }, 403);
  await owner.request(`/api/settings/labels/${workspaceLabel}`, 'PATCH', { archived: true });
  await owner.request('/api/initiatives', 'POST', { ...draft, label_ids: [workspaceLabel] }, 400);
  await owner.request(path, 'PATCH', { label_ids: [workspaceLabel] });
  const subscription = path + '/subscription';
  await owner.request(subscription, 'PATCH', { subscribed: true });
  await member.request(subscription, 'PATCH', { subscribed: true });
  await guest.request(subscription, 'PATCH', { subscribed: true }, 404);
  await member.request(`/api/initiatives/${secret.id}/subscription`, 'PATCH', { subscribed: true }, 404);
  await waitFor(() => events.messages.includes('workspace'));
  await owner.request(`${path}/projects`, 'PATCH', { link_ids: ['library', 'reliability'], unlink_ids: [] });
  assert.deepEqual(await owner.request(`${path}/projects`, 'PATCH', { link_ids: ['library'], unlink_ids: [] }), { updated: false });
  const linkedVersion = (await owner.request('/api/workspace')).initiatives.find(item => item.id === initiative.id).version;
  const removed = await owner.request(`${path}/projects`, 'PATCH', { link_ids: [], unlink_ids: ['library'], version: linkedVersion });
  assert.deepEqual(removed, { updated: true, version: linkedVersion + 1 });
  const undo = { link_ids: ['library'], unlink_ids: [], version: removed.version };
  await owner.request(`${path}/projects`, 'PATCH', { ...undo, version: linkedVersion }, 409);
  assert.deepEqual((await member.request('/api/workspace')).initiativeProjects, []);
  assert.deepEqual(await owner.request(`${path}/projects`, 'PATCH', undo), { updated: true, version: removed.version + 1 });
  await owner.request(`${path}/projects`, 'PATCH', undo, 409);
  const projectInitiatives = '/api/projects/library/initiatives';
  const reverse = { id: initiative.id, version: removed.version + 1, linked: false };
  const addPrivate = { id: secret.id, version: 1, linked: true };
  await member.request(projectInitiatives, 'PATCH', { changes: [reverse] }, 403);
  await member.request(projectInitiatives, 'PATCH', { changes: [addPrivate] }, 404);
  await guest.request(projectInitiatives, 'PATCH', { changes: [reverse] }, 404);
  await owner.request(projectInitiatives, 'PATCH', { changes: [reverse, { ...addPrivate, version: 0 }] }, 409);
  const projectLinks = async actor => (await actor.request('/api/workspace')).initiativeProjects
    .filter(link => link.project_id === 'library').map(link => link.initiative_id);
  assert.deepEqual(await projectLinks(owner), [initiative.id]);
  const applied = await owner.request(projectInitiatives, 'PATCH', { changes: [reverse, addPrivate] });
  assert.deepEqual(applied.changes, [{ ...reverse, version: reverse.version + 1 }, { ...addPrivate, version: 2 }]);
  assert.deepEqual(await projectLinks(owner), [secret.id]);
  assert.deepEqual(await projectLinks(member), []);
  const inverse = applied.changes.map(change => ({ ...change, linked: !change.linked }));
  const undone = await owner.request(projectInitiatives, 'PATCH', { changes: inverse });
  await owner.request(projectInitiatives, 'PATCH', { changes: inverse }, 409);
  assert.deepEqual(await projectLinks(owner), [initiative.id]);
  await owner.request(`${path}/projects`, 'PATCH', { link_ids: ['library'], unlink_ids: ['library'] }, 400);
  await member.request(`${path}/projects`, 'PATCH', { link_ids: [], unlink_ids: ['library'] }, 403);
  await member.request(`/api/initiatives/${secret.id}`, 'PATCH', { name: 'Hidden' }, 404);
  await member.request(`${path}/updates`, 'POST', { health: 'on_track', body: 'Too soon' }, 403);
  const first = await owner.request(`${path}/updates`, 'POST', { health: 'on_track', body: 'Prep work is underway.' }, 201);
  const second = await member.request(`${path}/updates`, 'POST', { health: 'at_risk', body: 'Review capacity next week.' }, 201);
  await member.request('/api/favorites', 'PATCH', { kind: 'initiative', resource_id: initiative.id, favorite: true });
  await member.request('/api/favorites', 'PATCH', { kind: 'initiative', resource_id: secret.id, favorite: true }, 404);

  const state = await member.request('/api/workspace');
  assert.deepEqual(state.initiatives.map(item => item.id), [initiative.id]);
  assert.equal(state.initiatives[0].number, 1);
  assert.equal(state.initiatives[0].can_manage, false);
  assert.deepEqual(state.initiatives[0].label_ids, [workspaceLabel]);
  assert.deepEqual(state.initiativeSubscriptions, [initiative.id]);
  assert.deepEqual(state.initiativeProjects.map(link => link.project_id), ['library']);
  assert.ok(state.initiativeActivity.every(entry => entry.project_id !== 'reliability'));
  assert.deepEqual(state.initiativeActivity.filter(entry => entry.health).map(entry => entry.health), ['at_risk', 'on_track']);
  assert.ok(state.favorites.some(entry => entry.kind === 'initiative' && entry.resource_id === initiative.id));
  assert.deepEqual((await guest.request('/api/workspace')).initiatives, []);
  const inbox = async actor => (await actor.request('/api/workspace')).inbox.filter(notice => notice.initiative_id === initiative.id);
  assert.deepEqual((await inbox(member)).map(notice => notice.initiative_update_key), [first.update_key]);
  assert.deepEqual((await inbox(owner)).map(notice => notice.initiative_update_key), [second.update_key]);
  assert.deepEqual(await inbox(guest), []);
  const memberAlert = '/api/inbox/initiative-update-' + first.update_key;
  await owner.request(memberAlert, 'PATCH', { read: true }, 404);
  await member.request(memberAlert, 'PATCH', { dismissed: true, read: true });
  const [delivered] = await inbox(member);
  const firstEntry = state.initiativeActivity.find(entry => entry.update_key === first.update_key);
  const firstPath = `${path}/updates/${first.update_key}`;
  await member.request(firstPath, 'DELETE', { if_updated_at: firstEntry.updated_at }, 404);
  await owner.request(firstPath, 'PATCH', { if_updated_at: firstEntry.updated_at, body: 'Prep work has started.', health: 'on_track' });
  await owner.request(firstPath, 'DELETE', { if_updated_at: firstEntry.updated_at }, 409);
  assert.deepEqual((await inbox(member))[0], delivered);

  await member.request('/api/notification-preferences', 'PATCH', { version: 0, pause_until: Date.now() + 60_000 });
  const held = await owner.request(`${path}/updates`, 'POST', { health: 'on_track', body: 'This update is held.' }, 201);
  assert.equal((await inbox(member)).length, 1);
  await member.request(subscription, 'PATCH', { subscribed: false });
  await member.request('/api/notification-preferences', 'PATCH', { version: 1, pause_until: null });
  assert.equal((await inbox(member)).length, 1);
  await member.request(subscription, 'PATCH', { subscribed: true });
  const removable = await owner.request(`${path}/updates`, 'POST', { health: 'on_track', body: 'Remove this published update.' }, 201);
  const published = (await owner.request('/api/workspace')).initiativeActivity.find(entry => entry.update_key === removable.update_key);
  assert.ok((await inbox(member)).some(notice => notice.initiative_update_key === removable.update_key));
  await owner.request(`${path}/updates/${removable.update_key}`, 'DELETE', { if_updated_at: published.updated_at });
  await member.request('/api/inbox/initiative-update-' + removable.update_key, 'PATCH', { read: true }, 404);
  const heldEntry = (await owner.request('/api/workspace')).initiativeActivity.find(entry => entry.update_key === held.update_key);
  await owner.request(`${path}/updates/${held.update_key}`, 'DELETE', { if_updated_at: heldEntry.updated_at });

  const project = { name: 'Scheduled project', team_ids: ['studio'], start_date: '2040-09-01', target_date: '2040-09-12', priority: 1 };
  const initiativeVersion = (await owner.request('/api/workspace')).initiatives.find(item => item.id === initiative.id).version;
  const contextualProject = { ...project, initiative_id: initiative.id, initiative_version: initiativeVersion };
  await owner.request('/api/projects', 'POST', { ...contextualProject, start_date: '2040-10-01' }, 400);
  await member.request('/api/projects', 'POST', contextualProject, 403);
  await member.request('/api/projects', 'POST', { ...contextualProject, initiative_id: secret.id, initiative_version: 1 }, 404);
  const created = await owner.request('/api/projects', 'POST', contextualProject, 201);
  await owner.request('/api/projects', 'POST', contextualProject, 409);
  await owner.request(`${path}/projects`, 'PATCH', { link_ids: [], unlink_ids: ['library'] });
  const latest = await owner.request('/api/workspace');
  assert.deepEqual(latest.initiativeProjects.map(link => link.project_id), ['reliability', created.id]);
  assert.deepEqual(latest.projects.filter(item => item.name === project.name).map(item => item.id), [created.id]);
  const savedProject = latest.projects.find(item => item.id === created.id);
  assert.deepEqual([savedProject.start_date, savedProject.target_date, savedProject.priority], [project.start_date, project.target_date, 1]);
  await owner.request(path, 'PATCH', { archived: true });
  await owner.request(`${path}/updates`, 'POST', { health: 'on_track', body: 'Archived' }, 409);
  await owner.request(path, 'PATCH', { archived: false });
  const current = (await owner.request('/api/workspace')).initiatives.find(item => item.id === initiative.id);
  assert.equal(current.archived_at, null);

  await member.request(`${path}/archive`, 'PATCH', { archived: true, version: current.version }, 403);
  const archived = await owner.request(`${path}/archive`, 'PATCH', { archived: true, version: current.version });
  await owner.request(path, 'PATCH', { summary: 'Read-only' }, 409);
  await owner.request(`${path}/deleted`, 'PATCH', { deleted: true, version: current.version }, 409);
  const deleted = await owner.request(`${path}/deleted`, 'PATCH', { deleted: true, version: archived.version });
  const hidden = await owner.request('/api/workspace');
  assert.equal(hidden.initiatives.some(item => item.id === initiative.id), false);
  assert.equal(hidden.initiativeProjects.some(link => link.initiative_id === initiative.id), false);
  assert.equal(hidden.initiativeActivity.some(entry => entry.initiative_id === initiative.id), false);
  assert.deepEqual(await inbox(member), []);
  assert.ok(hidden.projects.some(item => item.id === created.id));
  assert.equal(hidden.deletedInitiatives.find(item => item.id === initiative.id).name, draft.name);
  assert.deepEqual((await member.request('/api/workspace')).deletedInitiatives, []);
  assert.deepEqual((await guest.request('/api/workspace')).deletedInitiatives, []);
  await member.request(`${path}/deleted`, 'PATCH', { deleted: false, version: deleted.version }, 403);
  await owner.request(path, 'PATCH', { archived: false }, 404);
  await owner.request('/api/favorites', 'PATCH', { kind: 'initiative', resource_id: initiative.id, favorite: true }, 404);

  const recovered = await owner.request(`${path}/deleted`, 'PATCH', { deleted: false, version: deleted.version });
  const visible = await member.request('/api/workspace');
  assert.ok(visible.initiatives.find(item => item.id === initiative.id).archived_at);
  assert.deepEqual(visible.initiatives.find(item => item.id === initiative.id).label_ids, [workspaceLabel]);
  assert.ok(visible.initiativeProjects.some(link => link.initiative_id === initiative.id && link.project_id === created.id));
  assert.ok(visible.initiativeActivity.some(entry => entry.update_key === first.update_key && entry.body === 'Prep work has started.'));
  assert.deepEqual((await inbox(member))[0], delivered);
  assert.ok(visible.favorites.some(entry => entry.resource_id === initiative.id));
  await owner.request(`${path}/archive`, 'PATCH', { archived: false, version: recovered.version });

  const secretPath = `/api/initiatives/${secret.id}/deleted`;
  const privateVersion = undone.changes.find(change => change.id === secret.id).version;
  const privateDeleted = await owner.request(secretPath, 'PATCH', { deleted: true, version: privateVersion });
  await member.request(secretPath, 'PATCH', { deleted: false, version: privateDeleted.version }, 404);
  const db = new DatabaseSync(filename);
  db.prepare('UPDATE initiatives SET deleted_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, secret.id);
  assert.deepEqual((await owner.request('/api/workspace')).deletedInitiatives, []);
  await owner.request(secretPath, 'PATCH', { deleted: false, version: privateDeleted.version }, 404);
  const purge = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { purgeDeletedInitiatives } from './initiatives.mjs'; purgeDeletedInitiatives();"], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
  });
  assert.equal(purge.status, 0, purge.stderr);
  assert.equal(db.prepare('SELECT id FROM initiatives WHERE id = ?').get(secret.id), undefined);
  assert.deepEqual(db.prepare('SELECT label_id FROM initiative_labels WHERE initiative_id = ?').all(secret.id), []);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
  const next = await owner.request('/api/initiatives', 'POST', { ...draft, name: 'Next roadmap' }, 201);
  assert.equal((await owner.request('/api/workspace')).initiatives.find(item => item.id === next.id).number, 3);
});

test('initiative summaries and resource links respect access, versions, and recovery', { timeout: 25_000 }, async t => {
  let database;
  const address = await startServer(t, file => { database = file; });
  const owner = client(address);
  const member = client(address);
  const reader = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Resource Studio', password });
  for (const [actor, name] of [[member, 'Manager'], [reader, 'Reader']]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: name.toLowerCase() + '@example.test', role: 'member', team_ids: [] }, 201);
    await actor.request('/api/invitations/accept', 'POST', { token: invite.token, name, password });
  }
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const made = await member.request('/api/initiatives', 'POST', { name: 'Team handbook', summary: 'Original summary', description: 'Full description stays in place.' }, 201);
  const secret = await owner.request('/api/initiatives', 'POST', { name: 'Private initiative', team_id: 'platform' }, 201);
  const path = '/api/initiatives/' + made.id;
  const summaryPath = path + '/summary';
  const resourcePath = path + '/resources';
  const snapshot = actor => actor.request('/api/workspace');
  const current = async () => (await snapshot(member)).initiatives.find(item => item.id === made.id);
  const initial = await current();
  await reader.request(summaryPath, 'PATCH', { summary: 'Forbidden', version: initial.version }, 403);
  await member.request(summaryPath, 'PATCH', { summary: 'x'.repeat(241), version: initial.version }, 400);
  await member.request(summaryPath, 'PATCH', { summary: 'New overview summary', version: initial.version });
  assert.equal((await current()).description, 'Full description stays in place.');
  const changed = await current();
  await member.request(summaryPath, 'PATCH', { summary: 'New overview summary', version: changed.version });
  assert.equal((await current()).version, changed.version);
  await member.request(summaryPath, 'PATCH', { summary: 'Stale', version: initial.version }, 409);
  await member.request(path, 'PATCH', { summary: 'From a stale edit dialog', version: initial.version }, 409);
  await member.request('/api/initiatives/' + secret.id + '/summary', 'PATCH', { summary: 'Hidden', version: 1 }, 404);

  const resource = { name: 'Read the handbook', url: 'https://example.com/handbook' };
  await reader.request(resourcePath, 'POST', resource, 403);
  await member.request(resourcePath, 'POST', { ...resource, url: 'javascript:alert(0)' }, 400);
  const link = await member.request(resourcePath, 'POST', resource, 201);
  const secretLink = await owner.request('/api/initiatives/' + secret.id + '/resources', 'POST', resource, 201);
  const linkPath = resourcePath + '/' + link.id;
  const first = (await snapshot(reader)).initiativeResources.find(item => item.id === link.id);
  assert.equal(first.initiative_id, made.id);
  assert.ok(!(await snapshot(reader)).initiativeResources.some(item => item.id === secretLink.id));
  await member.request(resourcePath + '/' + secretLink.id, 'PATCH', { ...resource, if_updated_at: first.updated_at }, 404);
  await member.request(linkPath, 'PATCH', { ...resource, name: 'Updated handbook link', if_updated_at: first.updated_at });
  await member.request(linkPath, 'DELETE', { if_updated_at: first.updated_at }, 409);
  await member.request(summaryPath, 'PATCH', { summary: 'Edited in another tab', version: changed.version }, 409);

  const archived = await member.request(path + '/archive', 'PATCH', { archived: true, version: (await current()).version });
  const latest = (await snapshot(reader)).initiativeResources.find(item => item.id === link.id);
  await member.request(linkPath, 'DELETE', { if_updated_at: latest.updated_at }, 409);
  await member.request(summaryPath, 'PATCH', { version: archived.version, summary: 'Archived write' }, 409);
  const deleted = await member.request(path + '/deleted', 'PATCH', { deleted: true, version: archived.version });
  assert.ok(!(await snapshot(reader)).initiativeResources.some(item => item.id === link.id));
  const recovered = await member.request(path + '/deleted', 'PATCH', { deleted: false, version: deleted.version });
  const restored = await member.request(path + '/archive', 'PATCH', { archived: false, version: recovered.version });
  assert.equal((await snapshot(reader)).initiativeResources.find(item => item.id === link.id).name, 'Updated handbook link');
  assert.equal((await current()).summary, 'New overview summary');
  await member.request(summaryPath, 'PATCH', { version: restored.version, summary: '' });
  assert.equal((await current()).summary, '');
  const removed = await member.request(resourcePath, 'POST', { name: 'Remove me', url: 'https://example.com/remove' }, 201);
  const removal = (await snapshot(member)).initiativeResources.find(item => item.id === removed.id);
  await member.request(resourcePath + '/' + removed.id, 'DELETE', { if_updated_at: removal.updated_at });
  assert.ok(!(await snapshot(reader)).initiativeResources.some(item => item.id === removed.id));
  assert.ok((await snapshot(reader)).initiativeActivity.some(entry => entry.initiative_id === made.id && entry.body === 'Removed a resource link'));

  await member.request(path + '/deleted', 'PATCH', { deleted: true, version: (await current()).version });
  const db = new DatabaseSync(database);
  t.after(() => db.close());
  db.prepare('UPDATE initiatives SET deleted_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, made.id);
  const purge = spawnSync(process.execPath, ['--input-type=module', '-e', "import { purgeDeletedInitiatives } from './initiatives.mjs'; purgeDeletedInitiatives();"],
    { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: database }, encoding: 'utf8' });
  assert.equal(purge.status, 0, purge.stderr);
  assert.equal(db.prepare('SELECT id FROM initiative_resources WHERE id = ?').get(link.id), undefined);
  assert.ok(db.prepare('SELECT id FROM initiative_resources WHERE id = ?').get(secretLink.id));
});

test('initiative hierarchy validates multiple parents and rolls up only accessible active branches', { timeout: 25_000 }, async t => {
  let database;
  const address = await startServer(t, file => { database = file; });
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Hierarchy Studio', password });
  for (const [account, role] of [[member, 'member'], [guest, 'guest']]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: role + '@example.test', role, team_ids: ['studio'] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token: invite.token, name: role, password });
  }
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const create = async (actor, name, parents = [], team_id = null, status = 201) =>
    (await actor.request('/api/initiatives', 'POST', { name, team_id, parent_ids: parents }, status)).id;
  const root = await create(owner, 'Roadmap root');
  const left = await create(owner, 'Product stream', [root]);
  const right = await create(owner, 'Delivery stream', [root]);
  const shared = await create(owner, 'Shared work', [left, right]);
  const lower = await create(owner, 'Work package', [shared]);
  const leaf = await create(owner, 'Level five', [lower]);
  await create(owner, 'Level six rejected', [leaf], null, 409);
  await create(member, 'Cannot create under an unmanaged parent', [root], null, 403);
  const memberInitiative = await create(member, 'Member initiative');
  const secret = await create(owner, 'Private branch', [root], 'platform');
  const publicBelowSecret = await create(owner, 'Visible through its own link only', [secret]);
  const snapshot = actor => actor.request('/api/workspace');
  const lookup = async (id, actor = owner) => (await snapshot(actor)).initiatives.find(item => item.id === id);
  const change = async (actor, id, direction, link_ids, unlink_ids, expected = 200, version) =>
    actor.request('/api/initiatives/' + id + '/hierarchy', 'PATCH',
      { direction, link_ids, unlink_ids, version: version ?? (await lookup(id, actor))?.version ?? 1 }, expected);
  const links = async (id, ...projectIds) => owner.request('/api/initiatives/' + id + '/projects', 'PATCH', { link_ids: projectIds, unlink_ids: [] });
  const sharedProject = 'onboarding';
  const leafProject = 'library';
  const isolated = await owner.request('/api/projects', 'POST', { name: 'Project behind private branch', team_ids: ['studio'] }, 201);
  await links(root, sharedProject);
  await links(left, sharedProject);
  await links(shared, sharedProject);
  await links(leaf, leafProject);
  await links(publicBelowSecret, isolated.id);
  const rows = (data, initiative) => data.initiativeProjectRollups.filter(link => link.initiative_id === initiative)
    .map(link => [link.project_id, link.direct]).sort();
  const session = await snapshot(member);
  assert.deepEqual(rows(session, root), [[leafProject, false], [sharedProject, true]]);
  assert.deepEqual(rows(session, shared), [[leafProject, false], [sharedProject, true]]);
  assert.deepEqual(rows(session, publicBelowSecret), [[isolated.id, true]]);
  assert.deepEqual(rows(await snapshot(owner), root), [[leafProject, false], [sharedProject, true], [isolated.id, false]].sort());
  assert.ok(!JSON.stringify(session.initiativeHierarchy).includes(secret));
  assert.ok(!JSON.stringify(session.initiativeActivity).includes(secret));
  assert.ok(!session.initiatives.some(item => item.name === 'Level six rejected'));
  assert.deepEqual((await snapshot(guest)).initiativeHierarchy, []);

  await change(owner, root, 'parents', [leaf], [], 409);
  await change(owner, root, 'children', [root], [], 409);
  await change(member, memberInitiative, 'parents', [secret], [], 404);
  await change(member, memberInitiative, 'parents', [root], [], 403);
  const previous = (await lookup(shared)).version;
  assert.deepEqual(await change(owner, shared, 'parents', [], [right]), { updated: true });
  await change(owner, shared, 'parents', [right], [], 409, previous);
  assert.deepEqual(await change(owner, shared, 'parents', [right], []), { updated: true });
  assert.deepEqual(await change(owner, shared, 'parents', [right], []), { updated: false });
  await change(owner, shared, 'parents', [leaf], [left], 409);
  assert.deepEqual((await snapshot(owner)).initiativeHierarchy.filter(edge => edge.child_id === shared)
    .map(edge => edge.parent_id).sort(), [left, right].sort());

  const lifecycle = async (id, field, enable) => owner.request('/api/initiatives/' + id + '/' + field, 'PATCH', {
    [field === 'archive' ? 'archived' : 'deleted']: enable,
    version: (await lookup(id))?.version ?? (await snapshot(owner)).deletedInitiatives.find(item => item.id === id).version,
  });
  await lifecycle(shared, 'archive', true);
  assert.deepEqual(rows(await snapshot(member), root), [[sharedProject, true]]);
  await change(owner, shared, 'parents', [], [right], 409);
  await lifecycle(shared, 'archive', false);
  assert.deepEqual(rows(await snapshot(member), root), [[leafProject, false], [sharedProject, true]]);
  await lifecycle(shared, 'deleted', true);
  assert.deepEqual(rows(await snapshot(member), root), [[sharedProject, true]]);
  await lifecycle(shared, 'deleted', false);
  assert.deepEqual(rows(await snapshot(member), root), [[leafProject, false], [sharedProject, true]]);

  await lifecycle(secret, 'deleted', true);
  const db = new DatabaseSync(database);
  t.after(() => db.close());
  db.prepare('UPDATE initiatives SET deleted_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, secret);
  const purge = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { purgeDeletedInitiatives } from './initiatives.mjs'; purgeDeletedInitiatives();"],
  { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: database }, encoding: 'utf8' });
  assert.equal(purge.status, 0, purge.stderr);
  assert.equal(db.prepare('SELECT count(*) AS count FROM initiative_hierarchy WHERE parent_id = ? OR child_id = ?').get(secret, secret).count, 0);
  assert.ok(await lookup(publicBelowSecret, member));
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
  const initialProjects = (await owner.request('/api/workspace')).projects;
  const blockingVersion = initialProjects.find(project => project.id === 'library').version;
  const blockedVersion = initialProjects.find(project => project.id === id).version;
  await owner.request(visibleLink, 'PATCH', { blocking_version: blockingVersion }, 400);
  await owner.request(visibleLink, 'PATCH', { blocking_version: blockingVersion - 1, blocked_version: blockedVersion }, 409);
  assert.deepEqual((await member.request('/api/workspace')).projectDependencies, []);
  assert.deepEqual(await owner.request(visibleLink, 'PATCH', { blocking_version: blockingVersion, blocked_version: blockedVersion }), { updated: true });
  assert.deepEqual(await owner.request(visibleLink, 'PATCH', {}), { updated: false });
  await waitFor(() => events.messages.includes('workspace'));
  await owner.request(`/api/projects/${id}/dependencies/reliability`, 'PATCH', {}, 409);
  await owner.request(`/api/projects/${id}/dependencies/${id}`, 'PATCH', {}, 400);
  await member.request(privateLink, 'DELETE', {}, 404);
  assert.deepEqual((await member.request('/api/workspace')).projectDependencies, [{ blocking_id: 'library', blocked_id: id }]);
  assert.equal((await owner.request('/api/workspace')).projectDependencies.length, 2);
  const view = { name: 'Overlapping projects', visibility: 'workspace',
    config: { scope: 'projects', display: { layout: 'timeline', showDependencies: false }, filters: { dependency: 'conflict' } } };
  const saved = await owner.request('/api/views', 'POST', view, 201);
  const readerConfig = (await member.request('/api/workspace')).views.find(view => view.id === saved.id).config;
  assert.equal(readerConfig.display.showDependencies, false);
  assert.deepEqual(readerConfig.filters, { dependency: 'conflict' });
  await owner.request('/api/views', 'POST', { ...view, config: { ...view.config, filters: { dependency: 'unknown' } } }, 400);
  await owner.request('/api/views', 'POST', { ...view, config: { ...view.config, display: { showDependencies: 'false' } } }, 400);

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

  const beforeRemoval = (await member.request('/api/workspace')).projects.find(project => project.id === 'library');
  await member.request(visibleLink, 'DELETE', { blocking_version: beforeRemoval.version, blocked_version: project.version - 1 }, 409);
  assert.deepEqual((await member.request('/api/workspace')).projectDependencies, [{ blocking_id: 'library', blocked_id: id }]);
  assert.deepEqual(await member.request(visibleLink, 'DELETE', { blocking_version: beforeRemoval.version, blocked_version: project.version }), { updated: true });
  assert.deepEqual(await member.request(visibleLink, 'DELETE', {}), { updated: false });
  assert.deepEqual((await member.request('/api/workspace')).projectDependencies, []);
});

test('schedule previews shift editable branches atomically and undo only unchanged dates', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Schedule studio', password });
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const make = async (name, start, target, team_ids = ['studio']) => (await owner.request('/api/projects', 'POST', {
    name, team_ids, start_date: start && `2040-06-${start}`, target_date: target && `2040-06-${target}`,
  }, 201)).id;
  const root = await make('Source', '01', '05');
  const left = await make('Left', '05', '07');
  const right = await make('Right', '07', '11');
  const sink = await make('Merge', '11', '14');
  const independent = await make('Independent blocker', '05', '16');
  const privateProject = await make('Private destination', '05', '07', ['platform']);
  const unscheduled = await make('Unscheduled', null, null);
  for (const [from, to] of [[root, left], [root, right], [root, privateProject], [root, unscheduled], [left, sink], [right, sink], [independent, sink]]) {
    await owner.request(`/api/projects/${from}/dependencies/${to}`, 'PATCH', {});
  }
  const path = `/api/projects/${root}/schedule`;
  const read = async (id, actor = member) => (await actor.request('/api/workspace')).projects.find(project => project.id === id);
  const fields = { start_date: '2040-06-01', target_date: '2040-06-10', cascade: true, version: (await read(root)).version };
  const preview = await member.request(`${path}/preview`, 'POST', fields);
  assert.deepEqual(preview.warnings, [{ id: unscheduled, name: 'Unscheduled', reason: 'unscheduled' }]);
  assert.deepEqual(Object.fromEntries(preview.changes.map(change => [change.id, Object.values(change.after)])), {
    [root]: ['2040-06-01', '2040-06-10'], [left]: ['2040-06-10', '2040-06-12'],
    [right]: ['2040-06-10', '2040-06-14'], [sink]: ['2040-06-16', '2040-06-19'],
  });
  assert.equal((await read(root)).target_date, '2040-06-05');
  await member.request(`${path}/apply`, 'POST', { ...fields, preview: { ...preview, changes: preview.changes.slice(0, -1) } }, 409);
  await member.request(`/api/projects/${left}/property`, 'PATCH', { property: 'summary', value: 'New context', version: (await read(left)).version });
  await member.request(`${path}/apply`, 'POST', { ...fields, preview }, 409);
  const updated = await member.request(`${path}/preview`, 'POST', fields);
  await member.request(`${path}/apply`, 'POST', { ...fields, preview: updated });
  assert.equal((await read(sink)).target_date, '2040-06-19');
  assert.equal((await read(privateProject, owner)).target_date, '2040-06-07');
  const changes = updated.changes.map(change => ({ id: change.id, version: change.version + 1, ...change.before }));
  await member.request(`${path}/undo`, 'POST', { changes: changes.map(change => change.id === sink ? { ...change, version: change.version - 1 } : change) }, 409);
  assert.equal((await read(root)).target_date, '2040-06-10');
  await member.request(`${path}/undo`, 'POST', { changes });
  assert.equal((await read(sink)).target_date, '2040-06-14');
  assert.equal((await read(root)).target_date, '2040-06-05');
  await member.request(`${path}/undo`, 'POST', { changes }, 409);
});

test('project document links follow access at both ends without moving or sharing the document', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Document links', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const memberId = (await member.request('/api/workspace')).viewer;
  const create = fields => owner.request('/api/documents', 'POST', { title: 'Resource', ...fields }, 201);
  const parent = await create({ scope_kind: 'workspace' });
  const child = await create({ parent_id: parent.id });
  const draft = await create({ scope_kind: 'workspace', draft: true });
  const native = await create({ scope_kind: 'project', scope_id: 'library' });
  const link = id => '/api/projects/library/documents/' + id;
  const root = '/api/documents/' + parent.id;
  const childPath = '/api/documents/' + child.id;
  const links = async account => (await account.request('/api/workspace')).projectDocumentLinks;
  const expected = [{ project_id: 'library', document_id: child.id }];
  await owner.request(link(draft.id), 'PUT', {}, 404);
  await owner.request(link(native.id), 'PUT', {}, 400);
  await member.request(link(child.id), 'PUT', {}, 404);
  assert.deepEqual(await owner.request(link(child.id), 'PUT', {}), { updated: true });
  assert.deepEqual(await owner.request(link(child.id), 'PUT', {}), { updated: false });
  assert.deepEqual(await links(owner), expected);
  assert.deepEqual(await links(member), []);
  await member.request(link(child.id), 'DELETE', {}, 404);
  await member.request(childPath, 'GET', undefined, 404);
  const grant = await owner.request(root + '/access', 'PATCH', { version: parent.version, person_id: memberId, role: 'viewer' });
  assert.deepEqual(await links(member), expected);
  assert.equal((await member.request(childPath)).parent_id, parent.id);
  const archived = await owner.request(root + '/archive', 'PATCH', { version: grant.version, archived: true });
  assert.deepEqual(await links(member), []);
  await owner.request(root + '/archive', 'PATCH', { version: archived.version, archived: false });
  assert.deepEqual(await links(member), expected);
  const project = (await owner.request('/api/workspace')).projects.find(item => item.id === 'library');
  await owner.request('/api/projects/library/archive', 'PATCH', { version: project.version, archived: true });
  await owner.request(link(child.id), 'DELETE', {}, 404);
  const readonly = (await owner.request('/api/workspace')).projects.find(item => item.id === 'library');
  await owner.request('/api/projects/library/archive', 'PATCH', { version: readonly.version, archived: false });
  assert.deepEqual(await member.request(link(child.id), 'DELETE', {}), { updated: true });
  assert.deepEqual(await links(owner), []);
  assert.equal((await member.request(childPath)).root_id, parent.id);
});

test('documents protect scoped drafts, inherited sharing, attachments and history through moves and recovery', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Document Studio', password });
  for (const [account, name, role, teams] of [[member, 'Member', 'member', []], [guest, 'Guest', 'guest', ['studio']]]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST',
      { email: name.toLowerCase() + '@example.test', role, team_ids: teams }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name, password });
  }
  const memberId = (await member.request('/api/workspace')).viewer;
  const guestId = (await guest.request('/api/workspace')).viewer;
  const file = await owner.upload('readiness.txt', 'Internal readiness sheet');
  const draftFile = await owner.upload('draft-only.txt', 'Private working notes');
  const body = `A unique body search term. [Readiness sheet](${file.url})`;
  const state = () => owner.request('/api/workspace');
  const create = (fields, account = owner, expected = 201) => account.request('/api/documents', 'POST', fields, expected);
  await create({ title: 'Disallowed', scope_kind: 'workspace' }, guest, 403);
  const draft = await create({ title: 'Delivery handbook', body: `${body}\n\n[Working notes](${draftFile.url})`,
    scope_kind: 'team', scope_id: 'studio', audience: 'scope', draft: true });
  const path = `/api/documents/${draft.id}`;
  const edit = (input, expected = 200, account = owner) => account.request(path, 'PATCH', input, expected);
  const find = () => owner.request(path);
  assert.equal((await find()).published_at, null);
  assert.ok((await state()).documents.some(item => item.id === draft.id));
  await member.request(path, 'GET', undefined, 404);
  await member.request(path + '/history/1', 'GET', undefined, 404);
  assert.deepEqual(await member.request('/api/documents/search?q=unique'), []);
  assert.equal((await member.file(file.url)).status, 404);

  await edit({ publish: true, body, version: draft.version });
  const published = await member.request(path);
  assert.equal(published.can_edit, true);
  assert.deepEqual(await member.request('/api/documents/search?q=unique'), [{ id: draft.id, title: 'Delivery handbook' }]);
  const search = (term, team, viewer = member) => viewer.request(`/api/documents/search?${new URLSearchParams({ q: term, team })}`);
  assert.deepEqual(await search('"unique body" handbook -missing', 'studio'), [{ id: draft.id, title: 'Delivery handbook' }]);
  assert.deepEqual(await search('"unique body" -handbook', 'studio'), []);
  assert.deepEqual(await search('"unique body"', 'platform'), []);
  assert.deepEqual(await search('"unique body"', 'studio', guest), []);
  const syntax = (q, viewer = member) => viewer.request(`/api/documents/search?${new URLSearchParams({ q, syntax: 'workspace' })}`);
  assert.deepEqual(await syntax('type:document team:"Product Studio" -team:platform "unique body" is:active'), [{ id: draft.id, title: 'Delivery handbook' }]);
  assert.deepEqual(await syntax('type:document team:platform "unique body"'), []);
  assert.deepEqual(await syntax('type:issue "unique body"'), []);
  assert.deepEqual(await syntax('is:archived "unique body"'), []);
  assert.deepEqual(await syntax('team:studio "unique body"', guest), []);
  assert.equal(await (await member.file(file.url)).text(), 'Internal readiness sheet');
  assert.equal((await member.file(draftFile.url)).status, 404);
  await member.request(path + '/history/1', 'GET', undefined, 404);
  assert.equal(await (await owner.file(draftFile.url)).text(), 'Private working notes');
  await member.request(path + '/visits', 'POST', {});
  assert.ok((await member.request('/api/workspace')).documents.find(item => item.id === draft.id).visited_at);
  const version = (await find()).version;
  const access = input => owner.request(path + '/access', 'PATCH', input);
  const shared = await access({ person_id: memberId, role: 'viewer', audience: 'private', version });
  await edit({ version: shared.version, title: 'Forbidden edit' }, 403, member);
  await guest.request(path, 'GET', undefined, 404);

  const comment = await member.request(path + '/comments', 'POST', { body: 'Review notes' }, 201);
  await owner.request(path + '/comments/' + comment.id, 'DELETE', { version: 1 }, 403);
  await member.request(path + '/comments/' + comment.id, 'PATCH', { body: 'Reviewed', version: 1 });
  assert.equal((await find()).comments[0].body, 'Reviewed');
  const granted = await access({ person_id: guestId, role: 'editor', version: shared.version });
  const edited = await edit({ version: granted.version, body: 'Updated text without the link.' }, 200, guest);
  await edit({ version: granted.version, title: 'Stale edit' }, 409);
  assert.equal(await (await guest.file(file.url)).text(), 'Internal readiness sheet');
  assert.equal((await guest.request(path + '/history/' + published.version)).body, body);
  const restored = await owner.request(path + '/history', 'PATCH', { version: edited.version, revision: published.version });
  assert.equal((await find()).body, body);

  const first = await create({ title: 'Implementation', parent_id: draft.id, body: 'Implementation notes' });
  const second = await create({ title: 'Details', parent_id: first.id });
  const hidden = await create({ title: 'Draft subpage', parent_id: draft.id, draft: true });
  assert.equal((await guest.request('/api/documents/' + second.id)).root_id, draft.id);
  await guest.request('/api/documents/' + hidden.id, 'GET', undefined, 404);
  await owner.request('/api/documents/' + first.id + '/move', 'PATCH', { parent_id: second.id, version: first.version }, 400);
  await owner.request('/api/documents/' + second.id + '/move', 'PATCH', { parent_id: draft.id, version: second.version });
  assert.equal((await member.request('/api/documents/' + second.id)).parent_id, draft.id);
  await owner.request('/api/favorites', 'PATCH', { kind: 'document', resource_id: draft.id, favorite: true });
  const archived = await owner.request(path + '/archive', 'PATCH', { archived: true, version: restored.version });
  assert.equal((await guest.request('/api/documents/' + first.id)).can_edit, false);
  await owner.request(path + '/comments', 'POST', { body: 'Cannot comment' }, 403);
  const deleted = await owner.request(path + '/deleted', 'PATCH', { deleted: true, version: archived.version });
  await member.request('/api/documents/' + first.id, 'GET', undefined, 404);
  assert.equal((await guest.file(file.url)).status, 404);
  assert.deepEqual((await member.request('/api/workspace')).deletedDocuments, []);
  assert.ok((await state()).deletedDocuments.some(item => item.id === draft.id));
  const recovered = await owner.request(path + '/deleted', 'PATCH', { deleted: false, version: deleted.version });
  assert.ok((await state()).favorites.some(item => item.kind === 'document' && item.resource_id === draft.id));
  assert.equal((await find()).effectively_archived, true);
  const active = await owner.request(path + '/archive', 'PATCH', { archived: false, version: recovered.version });

  const moved = await owner.request(path + '/move', 'PATCH', {
    scope_kind: 'project', scope_id: 'reliability', audience: 'private', version: active.version,
    source_root_version: active.version, confirm_access_change: true,
  });
  assert.equal((await find()).scope_id, 'reliability');
  await guest.request(path, 'GET', undefined, 404);
  assert.equal((await guest.file(file.url)).status, 404);
  const removed = await access({ person_id: memberId, role: null, version: moved.version });
  await member.request(path, 'GET', undefined, 404);
  await owner.request(path + '/deleted', 'PATCH', { deleted: true, version: removed.version });

  const db = new DatabaseSync(filename);
  db.prepare('UPDATE documents SET deleted_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, draft.id);
  assert.deepEqual((await state()).deletedDocuments, []);
  const purge = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { purgeDeletedDocuments } from './documents.mjs'; purgeDeletedDocuments();"], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
  });
  assert.equal(purge.status, 0, purge.stderr);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM documents').get().count, 0);
  assert.equal(db.prepare('SELECT id FROM attachments WHERE id = ?').get(file.id), undefined);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
});

test('moving a document tree checks source and destination versions and replaces inherited access atomically', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Moving Documents Studio', password });
  for (const [account, role] of [[member, 'member'], [guest, 'guest']]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST',
      { email: role + '@example.test', role, team_ids: role === 'guest' ? ['studio'] : [] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name: role, password });
  }
  const memberId = (await member.request('/api/workspace')).viewer;
  const guestId = (await guest.request('/api/workspace')).viewer;
  const create = (actor, fields) => actor.request('/api/documents', 'POST', { scope_kind: 'workspace', ...fields }, 201);
  const read = (actor, doc, expected = 200) => actor.request('/api/documents/' + doc.id, 'GET', undefined, expected);
  const changeAccess = (doc, personId, role, version) => owner.request('/api/documents/' + doc.id + '/access', 'PATCH', { person_id: personId, role, version });
  const move = (actor, doc, fields, expected = 200) => actor.request('/api/documents/' + doc.id + '/move', 'PATCH', fields, expected);

  const source = await create(owner, { title: 'Source tree' });
  const destination = await create(owner, { title: 'Destination tree' });
  const editedSource = await changeAccess(source, memberId, 'editor', source.version);
  const guestSource = await changeAccess(source, guestId, 'viewer', editedSource.version);
  const movedPage = await create(owner, { title: 'Branch', parent_id: source.id });
  const file = await owner.upload('reference.txt', 'Restricted file attached to a descendant');
  const leaf = await create(owner, { title: 'Leaf', parent_id: movedPage.id, body: `[Reference](${file.url})` });
  const collaboratorPage = await create(member, { title: 'Member’s subpage', parent_id: source.id });
  const editedDestination = await changeAccess(destination, memberId, 'editor', destination.version);
  const destinationParent = await create(owner, { title: 'Drop folder', parent_id: destination.id });
  const parent = {
    parent_id: destinationParent.id, parent_version: destinationParent.version,
    destination_root_version: editedDestination.version,
  };

  await move(member, collaboratorPage, { ...parent, version: collaboratorPage.version,
    source_root_version: guestSource.version, confirm_access_change: true }, 403);
  const sourceRestricted = await changeAccess(source, memberId, null, guestSource.version);
  assert.equal((await guest.file(file.url)).status, 200);
  await read(member, leaf, 404);
  await move(owner, movedPage, { ...parent, version: movedPage.version, source_root_version: sourceRestricted.version }, 400);
  await move(owner, movedPage, { ...parent, version: movedPage.version, source_root_version: guestSource.version, confirm_access_change: true }, 409);
  await move(owner, movedPage, { ...parent, destination_root_version: destination.version, version: movedPage.version,
    source_root_version: sourceRestricted.version, confirm_access_change: true }, 409);
  await move(owner, movedPage, { ...parent, parent_version: 0, version: movedPage.version,
    source_root_version: sourceRestricted.version, confirm_access_change: true }, 409);
  assert.equal((await read(owner, movedPage)).parent_id, source.id);

  const moved = await move(owner, movedPage, { ...parent, version: movedPage.version,
    source_root_version: sourceRestricted.version, confirm_access_change: true });
  assert.equal((await read(member, leaf)).root_id, destination.id);
  await read(guest, leaf, 404);
  assert.equal((await guest.file(file.url)).status, 404);
  assert.equal(await (await member.file(file.url)).text(), 'Restricted file attached to a descendant');
  await member.request('/api/documents/' + leaf.id, 'PATCH', { version: leaf.version, body: 'Stale client from before the move' }, 409);
  assert.equal((await read(member, movedPage)).parent_id, destinationParent.id);
  assert.equal((await member.request('/api/documents/' + leaf.id + '/history/1')).body, `[Reference](${file.url})`);

  const detached = await move(owner, movedPage, { scope_kind: 'workspace', audience: 'private', version: moved.version,
    source_root_version: editedDestination.version, confirm_access_change: true });
  assert.equal((await read(owner, leaf)).root_id, movedPage.id);
  await read(member, leaf, 404);
  const imported = await move(owner, source, { parent_id: movedPage.id, parent_version: detached.version,
    destination_root_version: detached.version, version: sourceRestricted.version, source_root_version: sourceRestricted.version, confirm_access_change: true });
  await read(guest, source, 404);
  const madeRoot = await move(owner, source, { scope_kind: 'workspace', audience: 'private', version: imported.version,
    source_root_version: detached.version, confirm_access_change: true });
  assert.equal((await owner.request('/api/documents/' + source.id + '/access')).version, madeRoot.version);
  assert.deepEqual((await owner.request('/api/documents/' + source.id + '/access')).shares, []);
  await read(guest, source, 404);
});

test('document mentions and reactions follow source access, publication, and personal Inbox state', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const outsider = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Document collaboration', password });
  for (const [account, name] of [[member, 'Reviewer'], [outsider, 'Other member']]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', {
      email: name.toLowerCase().replaceAll(' ', '-') + '@example.test', role: 'member', team_ids: [],
    }, 201);
    await account.request('/api/invitations/accept', 'POST', { token: invite.token, name, password });
  }
  const ownerId = (await owner.request('/api/workspace')).viewer;
  const memberId = (await member.request('/api/workspace')).viewer;
  const outsiderId = (await outsider.request('/api/workspace')).viewer;
  const mention = (id, name) => `[@${name}](#person/${id})`;
  const reviewer = mention(memberId, 'Reviewer');
  const wrongAudience = mention(outsiderId, 'Other member');
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [memberId] });
  const scope = { scope_kind: 'team', scope_id: 'platform', audience: 'scope' };
  assert.deepEqual(await owner.request('/api/documents/mentionable', 'POST', scope), [{ id: memberId, name: 'Reviewer' }]);
  await outsider.request('/api/documents/mentionable', 'POST', scope, 403);

  const body = `${reviewer} ${reviewer} ${wrongAudience} ${mention(ownerId, 'Owner')} \n\n` + '`' + wrongAudience + '`';
  const draft = await owner.request('/api/documents', 'POST', { ...scope, title: 'Release notes', body, draft: true }, 201);
  const path = '/api/documents/' + draft.id;
  assert.deepEqual((await owner.request(path)).mentionable, [{ id: memberId, name: 'Reviewer' }]);
  const inbox = async person => (await person.request('/api/workspace')).inbox;
  assert.deepEqual(await inbox(member), []);
  await member.request(path, 'GET', undefined, 404);
  const published = await owner.request(path, 'PATCH', { version: draft.version, publish: true });
  const [bodyNotice] = await inbox(member);
  assert.equal(bodyNotice.kind, 'document_mention');
  assert.equal(bodyNotice.document_id, draft.id);
  assert.equal(bodyNotice.comment_id, null);
  assert.equal(bodyNotice.read_at, null);
  assert.deepEqual(await inbox(owner), []);
  assert.deepEqual(await inbox(outsider), []);

  const noticePath = id => '/api/inbox/' + id;
  await member.request(noticePath(bodyNotice.id), 'PATCH', { read: true });
  await outsider.request(noticePath(bodyNotice.id), 'PATCH', { read: true }, 404);
  const revised = await owner.request(path, 'PATCH', { body: body + '\nEdited wording.', version: published.version });
  assert.ok((await inbox(member))[0].read_at);
  const issue = await owner.request('/api/issues', 'POST', { team_id: 'platform', title: 'Concurrent issue notice', assignee_id: memberId }, 201);
  const comment = await owner.request(path + '/comments', 'POST', { body: `Please check the dates, ${reviewer}.` }, 201);
  const notices = await inbox(member);
  const commentNotice = notices.find(item => item.comment_id === comment.id);
  assert.equal(commentNotice.kind, 'document_comment_mention');
  assert.equal(notices.find(item => item.issue_id === issue.id).kind, 'assigned');
  await member.request('/api/inbox/bulk', 'PATCH', { ids: [issue.id, commentNotice.id], read: false, snooze_hours: 2 });
  await member.request('/api/inbox/read-all', 'PATCH', {});
  assert.ok((await inbox(member)).find(item => item.id === commentNotice.id).snoozed_until);
  assert.equal((await inbox(member)).find(item => item.id === commentNotice.id).read_at, null);
  await member.request(noticePath(commentNotice.id), 'PATCH', { snooze_hours: null });
  await member.request('/api/inbox/read-all', 'PATCH', {});
  assert.ok((await inbox(member)).find(item => item.id === commentNotice.id).read_at);

  const reaction = path + '/comments/' + comment.id + '/reaction';
  await member.request(reaction, 'PATCH', { emoji: 'text', active: true }, 400);
  await outsider.request(reaction, 'PATCH', { emoji: '🎉', active: true }, 404);
  const results = await Promise.all(Array.from({ length: 2 }, () => member.request(reaction, 'PATCH', { emoji: '👍🏽', active: true })));
  assert.deepEqual(results.map(result => result.updated).sort(), [false, true]);
  await owner.request(reaction, 'PATCH', { emoji: '👍🏽', active: true });
  assert.equal((await member.request(path)).reactions.length, 2);
  await member.request(reaction, 'PATCH', { emoji: '👍🏽', active: false });
  assert.deepEqual((await owner.request(path)).reactions.map(item => item.person_id), [ownerId]);
  const archived = await owner.request(path + '/archive', 'PATCH', { archived: true, version: revised.version });
  await member.request(reaction, 'PATCH', { emoji: '🎉', active: true }, 403);
  const restored = await owner.request(path + '/archive', 'PATCH', { archived: false, version: archived.version });

  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.deepEqual(await inbox(member), []);
  await member.request(noticePath(commentNotice.id), 'PATCH', { read: false }, 404);
  await member.request(reaction, 'PATCH', { emoji: '🎉', active: true }, 404);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [memberId] });
  await owner.request(path + '/comments/' + comment.id, 'DELETE', { version: 1 });
  assert.ok(!(await inbox(member)).some(item => item.id === commentNotice.id));
  assert.deepEqual((await owner.request(path)).reactions, []);
  await owner.request(path, 'PATCH', { version: restored.version, body: 'The mention has been removed.' });
  assert.ok(!(await inbox(member)).some(item => item.id === bodyNotice.id));
});

test('request forms publish versioned fields, apply Triage defaults, and keep shared-link contact details scoped', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const member = client(address);
  const anonymous = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Request forms studio', password });
  const invitation = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invitation.token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const settings = team => '/api/settings/teams/' + team + '/intake-forms';
  const setTriage = (team, enabled) => owner.request('/api/settings/teams/' + team + '/triage', 'PATCH', { enabled, require_priority: true });
  const choice = randomUUID();
  const steps = randomUUID();
  const checked = randomUUID();
  const followup = randomUUID();
  const field = (id, type, label, extra = {}) => ({ id, type, label, required: true, ...extra });
  const { id: template } = await owner.request('/api/settings/templates', 'POST', {
    name: 'Intake issue defaults', team_id: 'studio', title: 'Template title', description: 'Collect enough detail to review.', priority: 2,
  }, 201);
  const config = { name: 'Report a problem', description: 'Help us understand the report.', title_label: 'What happened?', template_id: template, fields: [
    field(choice, 'select', 'Category', { options: ['Problem', 'Question'] }),
    field(steps, 'long_text', 'Steps to reproduce', { condition: { field_id: choice, equals: 'Problem' } }),
    field(checked, 'checkbox', 'Already contacted support', { required: false }),
    field(followup, 'text', 'Preferred follow-up', { condition: { field_id: checked, equals: false } }),
  ] };
  const created = await owner.request(settings('studio'), 'POST', { config }, 201);
  await member.request(settings('studio'), 'GET', undefined, 403);
  await owner.request(settings('studio') + '/' + created.id, 'PATCH', { version: created.version, action: 'publish' }, 409);
  await setTriage('studio', true);
  const path = '/api/intake/' + created.id;
  const admin = (body, expected = 200) => owner.request(settings('studio') + '/' + created.id, 'PATCH', body, expected);
  await owner.request(path, 'GET', undefined, 404);
  const published = await admin({ version: created.version, action: 'publish' });
  assert.ok((await member.request('/api/workspace')).intakeForms.some(form => form.id === created.id));
  assert.equal((await member.request(path)).version, published.version);
  await anonymous.request(path, 'GET', undefined, 401);

  const request = { title: 'Broken filter', answers: { [choice]: 'Problem', [steps]: 'Open the filter.', [checked]: true },
    request_id: randomUUID(), version: published.version, priority: 1 };
  await member.request(path, 'POST', { ...request, answers: { [choice]: 'Problem', [checked]: true } }, 400);
  await member.request(path, 'POST', { ...request, answers: { [choice]: 'Question' } }, 400);
  const sent = await member.request(path, 'POST', request, 201);
  assert.deepEqual(await member.request(path, 'POST', request), sent);
  const memberState = await member.request('/api/workspace');
  const issue = memberState.issues.find(issue => issue.identifier === sent.issue);
  assert.equal(issue.status_id, 'studio-triage');
  assert.equal(issue.priority, 2);
  assert.equal(issue.template_id, template);
  assert.match(issue.description, /Collect enough detail to review/);
  assert.match(issue.description, /Open the filter/);
  assert.ok(memberState.intakeSources.some(source => source.issue_id === issue.id && source.channel === 'workspace'));
  assert.deepEqual(await member.request('/api/issues/' + issue.id + '/intake-answers'), [
    { label: 'Category', type: 'select', value: 'Problem' }, { label: 'Steps to reproduce', type: 'long_text', value: 'Open the filter.' },
    { label: 'Already contacted support', type: 'checkbox', value: true },
  ]);

  await admin({ version: published.version, config: { ...config, fields: [config.fields[1], config.fields[0]] } }, 400);
  const saved = await admin({ version: published.version, config: { ...config, name: 'Report a bug' } });
  assert.equal((await member.request(path)).name, config.name);
  const changed = await admin({ version: saved.version, action: 'publish' });
  await member.request(path, 'POST', { ...request, request_id: randomUUID() }, 409);
  assert.equal((await member.request(path)).version, changed.version);
  const alternate = await member.request(path, 'POST', {
    ...request, request_id: randomUUID(), version: changed.version, answers: { [choice]: 'Question', [steps]: 'Do not store this hidden answer', [followup]: 'In-app' },
  }, 201);
  const alternateIssue = (await member.request('/api/workspace')).issues.find(issue => issue.identifier === alternate.issue);
  assert.ok(!alternateIssue.description.includes('hidden answer'));
  assert.match(alternateIssue.description, /Preferred follow/);

  await setTriage('platform', true);
  const privateForm = await owner.request(settings('platform'), 'POST', { config: { name: 'Private intake', title_label: 'Title', fields: [] } }, 201);
  const privateAdmin = (action, version) => owner.request(settings('platform') + '/' + privateForm.id, 'PATCH', { action, version });
  const privatePublished = await privateAdmin('publish', privateForm.version);
  await member.request('/api/intake/' + privateForm.id, 'GET', undefined, 404);
  const linked = await privateAdmin('enable_link', privatePublished.version);
  const privateList = await owner.request(settings('platform'));
  const token = privateList.find(item => item.id === privateForm.id).link_token;
  const publicPath = '/api/intake/public/' + token;
  const publicView = await anonymous.request(publicPath);
  assert.deepEqual(Object.keys(publicView).sort(), ['description', 'fields', 'name', 'title_label', 'version']);
  const publicInput = { title: 'Customer’s form request', version: publicView.version, request_id: randomUUID(),
    answers: {}, contact_name: 'Customer', contact_email: 'customer@example.test' };
  await anonymous.request(publicPath, 'POST', { ...publicInput, contact_email: '<invalid>' }, 400);
  const receipt = await anonymous.request(publicPath, 'POST', publicInput, 201);
  assert.deepEqual(receipt, { receipt: publicInput.request_id });
  assert.deepEqual(await anonymous.request(publicPath, 'POST', publicInput), receipt);
  assert.deepEqual(await member.request(publicPath, 'POST', publicInput), receipt);
  const ownerState = await owner.request('/api/workspace');
  const externalIssue = ownerState.issues.find(issue => issue.title === publicInput.title);
  assert.equal(externalIssue.creator_id, 'intake-forms');
  assert.ok(!ownerState.assignable.studio.includes('intake-forms'));
  assert.equal(externalIssue.status_id, 'platform-triage');
  assert.ok(!externalIssue.description.includes(publicInput.contact_email));
  assert.equal(ownerState.intakeSources.find(source => source.issue_id === externalIssue.id).contact_email, publicInput.contact_email);
  assert.deepEqual(await owner.request('/api/issues/' + externalIssue.id + '/intake-answers'), []);
  assert.ok(!(await member.request('/api/workspace')).intakeSources.some(source => source.issue_id === externalIssue.id));

  const moved = await owner.request('/api/issues/' + externalIssue.id + '/move', 'PATCH', { team_id: 'studio' });
  const afterMove = await member.request('/api/workspace');
  assert.ok(afterMove.issues.some(issue => issue.id === moved.id));
  assert.ok(!afterMove.intakeSources.some(source => source.issue_id === moved.id));
  await member.request('/api/issues/' + moved.id + '/intake-answers', 'GET', undefined, 404);
  await owner.request('/api/issues/' + moved.id + '/deleted', 'PATCH', { deleted: true, if_updated_at: moved.updated_at });
  const db = new DatabaseSync(filename);
  db.prepare('UPDATE issues SET deleted_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, moved.id);
  const purge = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { purgeDeletedIssues } from './issue-retention.mjs'; purgeDeletedIssues();"], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
  });
  assert.equal(purge.status, 0, purge.stderr);
  const retained = db.prepare('SELECT issue_id, contact_name, contact_email, answers_json FROM intake_submissions WHERE request_id = ?').get(publicInput.request_id);
  assert.deepEqual({ ...retained }, { issue_id: null, contact_name: null, contact_email: null, answers_json: '[]' });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();
  assert.deepEqual(await anonymous.request(publicPath, 'POST', publicInput), receipt);

  const revoked = await privateAdmin('revoke_link', linked.version);
  await anonymous.request(publicPath, 'GET', undefined, 404);
  await anonymous.request(publicPath, 'POST', publicInput, 404);
  const relinked = await privateAdmin('enable_link', revoked.version);
  const newToken = (await owner.request(settings('platform')))[0].link_token;
  assert.notEqual(newToken, token);
  await setTriage('platform', false);
  await anonymous.request('/api/intake/public/' + newToken, 'GET', undefined, 404);
  await setTriage('platform', true);
  await privateAdmin('archive', relinked.version);
  await owner.request('/api/intake/' + privateForm.id, 'GET', undefined, 404);
});

test('reviewed same-team merges copy current resources and preserve customer receipts', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Merge', password });
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  const admin = '/api/settings/teams/studio/intake-forms';
  const field = randomUUID();
  const form = await owner.request(admin, 'POST', { config: { name: 'Feedback', fields: [{ id: field, type: 'text', label: 'Details', required: true }] } }, 201);
  const published = await owner.request(`${admin}/${form.id}`, 'PATCH', { action: 'publish', version: form.version });
  const receipt = await owner.request(`/api/intake/${form.id}`, 'POST', { title: 'Merge source', answers: { [field]: 'Needs review' }, request_id: randomUUID(), version: published.version }, 201);
  const path = `/api/customer-requests/${form.id}/${receipt.receipt}`;
  const source = (await owner.request(path)).original;
  const target = await owner.request('/api/issues', 'POST', { title: 'Destination', team_id: 'studio' }, 201);
  const outside = await owner.request('/api/issues', 'POST', { title: 'Outside', team_id: 'platform' }, 201);
  const endpoint = `/api/issues/${source.id}/merge`;
  await owner.request(`${endpoint}/preview`, 'POST', { target_id: target.id }, 409);
  await owner.request(`/api/issues/${source.id}/triage`, 'PATCH', { action: 'accept' });
  const file = await owner.upload('Review.txt', 'Private source material');
  await owner.request(`/api/issues/${source.id}/activity`, 'POST', { body: `[Review](${file.url})` }, 201);
  await owner.request(`/api/issues/${source.id}/resources`, 'POST', { url: 'https://example.test/shared' }, 201);
  await owner.request(`/api/issues/${source.id}/resources`, 'POST', { url: 'https://example.test/new' }, 201);
  await owner.request(`/api/issues/${target.id}/resources`, 'POST', { url: 'https://example.test/shared' }, 201);
  await owner.request(`${endpoint}/preview`, 'POST', { target_id: outside.id }, 409);
  const preview = () => owner.request(`${endpoint}/preview`, 'POST', { target_id: target.id });
  const old = await preview();
  await owner.request(`/api/issues/${target.id}`, 'PATCH', { priority: 2 });
  await owner.request(endpoint, 'POST', { target_id: target.id, review: old }, 409);
  assert.equal((await owner.request(path)).resolution.id, source.id);
  const review = await preview();
  assert.deepEqual(review.files.map(item => item.id), [file.id]);
  assert.deepEqual(review.links.map(item => item.url), ['https://example.test/new']);
  assert.equal((await owner.request(endpoint, 'POST', { target_id: target.id, review })).id, target.id);
  const request = await owner.request(path);
  assert.equal(request.original.id, source.id);
  assert.equal(request.resolution.id, target.id);
  const state = await owner.request('/api/workspace');
  assert.equal(state.issueAttachments.filter(item => item.id === file.id).length, 2);
  assert.equal(state.issueResources.filter(item => item.issue_id === target.id).length, 2);
  assert.equal(state.issues.find(item => item.id === source.id).duplicate_of_id, target.id);
  assert.equal(await (await owner.file(file.url)).text(), 'Private source material');
  await owner.request(endpoint, 'POST', { target_id: target.id, review }, 409);
});

test('customer requests preserve separate submissions while following authorized tracking work', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Customer Studio', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  const field = randomUUID();
  const admin = '/api/settings/teams/studio/intake-forms';
  const form = await owner.request(admin, 'POST', { config: { name: 'Feedback', fields: [{ id: field, type: 'text', label: 'Details', required: true }] } }, 201);
  const published = await owner.request(admin + '/' + form.id, 'PATCH', { action: 'publish', version: form.version });
  const submit = (actor, title, detail) => actor.request('/api/intake/' + form.id, 'POST', {
    title, answers: { [field]: detail }, request_id: randomUUID(), version: published.version,
  }, 201);
  const mine = await submit(member, 'Missing export', 'Need a weekly export');
  const other = await submit(owner, 'Need a report', 'Need a monthly export');
  const path = receipt => '/api/customer-requests/' + form.id + '/' + receipt;
  const request = (actor, receipt) => actor.request(path(receipt));
  const list = actor => actor.request('/api/customer-requests');
  let allRequests = await list(owner);
  assert.equal(allRequests.requests.length, 2);
  assert.ok(allRequests.requests.every(item => item.status === 'new'));
  assert.deepEqual((await list(member)).requests.map(item => item.request_id), [mine.receipt]);
  await member.request(path(other.receipt), 'GET', undefined, 404);

  const accountPath = '/api/customer-accounts/studio';
  await member.request(accountPath, 'POST', { name: 'Forbidden' }, 403);
  const company = await owner.request(accountPath, 'POST', { name: 'Cedar Works', website: 'https://cedar.example', notes: 'Private account notes' }, 201);
  await owner.request(accountPath, 'POST', { name: 'cedar works' }, 409);
  await owner.request(accountPath + '/' + company.id, 'PATCH', { name: 'Cedar Works', version: 0 }, 409);
  const otherAccount = await owner.request('/api/customer-accounts/platform', 'POST', { name: 'Private Account' }, 201);
  await owner.request(path(mine.receipt), 'PATCH', { version: 0, customer_id: otherAccount.id }, 400);
  await member.request(path(mine.receipt), 'PATCH', { version: 0, customer_id: company.id }, 403);
  assert.deepEqual((await list(member)).customers, []);

  const tracking = await owner.request('/api/issues', 'POST', { team_id: 'studio', title: 'Implement scheduled export' }, 201);
  const hidden = await owner.request('/api/issues', 'POST', { team_id: 'platform', title: 'Private work' }, 201);
  const linked = await owner.request(path(mine.receipt), 'PATCH', { version: 0, customer_id: company.id, issue_id: tracking.id });
  const originalSecond = (await request(owner, other.receipt)).original;
  await owner.request('/api/issues/' + originalSecond.id + '/triage', 'PATCH', { action: 'duplicate', duplicate_of_id: tracking.id });
  const requesterView = await request(member, mine.receipt);
  assert.equal(requesterView.can_manage, false);
  assert.equal(requesterView.customer_id, undefined);
  assert.equal(requesterView.resolution.id, tracking.id);
  assert.equal(requesterView.answers[0].value, 'Need a weekly export');
  assert.equal((await request(owner, other.receipt)).answers[0].value, 'Need a monthly export');
  assert.equal((await request(owner, other.receipt)).resolution.id, tracking.id);
  await owner.request('/api/issues/' + tracking.id, 'PATCH', { status_id: 'studio-done' });
  allRequests = await list(owner);
  assert.ok(allRequests.requests.every(item => item.status === 'resolved'));
  assert.equal(allRequests.requests.find(item => item.request_id === mine.receipt).customer_id, company.id);

  const restricted = await owner.request(path(mine.receipt), 'PATCH', { version: linked.version, issue_id: hidden.id });
  await owner.request(path(mine.receipt), 'PATCH', { version: linked.version, issue_id: null }, 409);
  const unavailable = await request(member, mine.receipt);
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.resolution, null);
  assert.ok(!JSON.stringify(unavailable).includes(hidden.id));
  await owner.request(path(mine.receipt), 'PATCH', { version: restricted.version, issue_id: null });
  assert.equal((await request(member, mine.receipt)).status, 'new');

  const original = (await request(owner, mine.receipt)).original;
  await owner.request('/api/issues/' + original.id, 'PATCH', { title: 'Title edited after submission' });
  assert.equal((await request(member, mine.receipt)).title, 'Missing export');

  const companyPath = accountPath + '/' + company.id;
  await member.request(companyPath, 'PATCH', { version: company.version, archived: true }, 403);
  const archived = await owner.request(companyPath, 'PATCH', { version: company.version, archived: true });
  assert.ok((await list(owner)).customers.find(account => account.id === company.id).archived_at);
  assert.equal((await request(owner, mine.receipt)).customer_id, company.id);
  await owner.request(path(other.receipt), 'PATCH', { version: 0, customer_id: company.id }, 400);
  await owner.request(companyPath, 'PATCH', { version: company.version, archived: false }, 409);
  await owner.request(companyPath, 'PATCH', { version: archived.version, name: 'Changed' }, 409);
  const restored = await owner.request(companyPath, 'PATCH', { version: archived.version, archived: false });
  assert.equal(restored.version, archived.version + 1);
  assert.equal((await list(owner)).customers.find(account => account.id === company.id).archived_at, null);
  await owner.request(path(other.receipt), 'PATCH', { version: 0, customer_id: company.id });
  assert.equal((await request(owner, other.receipt)).customer_id, company.id);
});

test('workspace customers carry details and requests that stay hidden from guests', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const [owner, member, guest] = [client(address), client(address), client(address)];
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Customer details', password });
  const ids = {};
  for (const [name, role, actor] of [['member', 'member', member], ['guest', 'guest', guest]]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST', { email: `${name}@example.test`, role, team_ids: role === 'guest' ? ['studio'] : [] }, 201);
    await actor.request('/api/invitations/accept', 'POST', { token, name, password });
    ids[name] = (await actor.request('/api/workspace')).viewer;
  }
  const accounts = '/api/customer-accounts/workspace';
  const acme = await member.request(accounts, 'POST', { name: 'Acme', status: 'active', tier: 'Gold', revenue: 5000, size: 20, owner_id: ids.member, website: 'https://acme.example' }, 201);
  const beta = await owner.request(accounts, 'POST', { name: 'Beta', status: 'prospect' }, 201);
  await owner.request(accounts, 'POST', { name: 'ACME' }, 409);
  await guest.request(accounts, 'POST', { name: 'Guest customer' }, 403);
  for (const wrong of [{ status: 'gone' }, { revenue: -1 }, { size: 1.5 }, { owner_id: ids.guest }]) await owner.request(accounts, 'POST', { name: 'Wrong', ...wrong }, 400);
  await owner.request('/api/customer-accounts/platform', 'POST', { name: 'Acme' }, 201);
  await owner.request(`${accounts}/${acme.id}`, 'PATCH', { version: 1, tier: 'Silver' });
  const saved = (await member.request('/api/workspace')).customers.find(customer => customer.id === acme.id);
  assert.deepEqual([saved.tier, saved.revenue, saved.size, saved.owner_id, saved.version], ['Silver', 5000, 20, ids.member, 2]);

  const issue = await owner.request('/api/issues', 'POST', { team_id: 'studio', title: 'Weekly export' }, 201);
  const target = await owner.request('/api/issues', 'POST', { team_id: 'studio', title: 'All exports' }, 201);
  const path = `/api/issues/${issue.id}/customer-requests`;
  const need = await member.request(path, 'POST', { customer_id: acme.id, body: 'Every Monday', important: true }, 201);
  await member.request(path, 'POST', { customer_id: 'missing' }, 400);
  await guest.request(path, 'POST', { customer_id: acme.id }, 403);
  const inbox = (await owner.request('/api/workspace')).inbox;
  assert.ok(inbox.some(notice => notice.issue_id === issue.id && notice.kind === 'customer_request'));
  await owner.request(`${path}/${need.id}`, 'PATCH', { version: 0, body: 'Old' }, 409);
  await owner.request(`${path}/${need.id}`, 'PATCH', { version: 1, body: 'Every Friday' });
  const stored = (await owner.request('/api/workspace')).customerNeeds.find(item => item.id === need.id);
  assert.deepEqual([stored.body, stored.important, stored.customer_id, stored.creator_id, stored.version], ['Every Friday', 1, acme.id, ids.member, 2]);
  const hidden = await guest.request('/api/workspace');
  assert.ok(hidden.issues.some(item => item.id === issue.id));
  assert.deepEqual([hidden.customers, hidden.customerNeeds], [[], []]);

  await owner.request(`${accounts}/${beta.id}`, 'PATCH', { version: 1, archived: true });
  await owner.request(path, 'POST', { customer_id: beta.id }, 400);

  const share = (name, filters) => owner.request('/api/views', 'POST', { name, visibility: 'team', share_team_id: 'studio', config: { scope: 'team/studio', tab: 'all', layout: 'list', filters } }, 201);
  const condition = (field, value) => ({ rules: { match: 'all', rules: [{ field, op: 'is', values: [value] }] } });
  await share('Plain', {});
  for (const filters of [{ customer: acme.id }, { customerRequest: 'important' }, { sort: 'revenue' }, condition('customerStatus', 'active'), condition('customerTier', 'Gold')]) await share('Customers', filters);
  await owner.request('/api/views', 'POST', { name: 'Wrong', config: { scope: 'team/studio', tab: 'all', layout: 'list', filters: { customerRequest: 'sometimes' } } }, 400);
  assert.equal((await owner.request('/api/workspace')).views.filter(view => view.name === 'Customers').length, 5);
  const visibleNames = (await guest.request('/api/workspace')).views.map(view => view.name);
  assert.deepEqual([visibleNames.includes('Plain'), visibleNames.includes('Customers')], [true, false]);

  const merge = `/api/issues/${issue.id}/merge`;
  const review = await owner.request(`${merge}/preview`, 'POST', { target_id: target.id });
  await owner.request(merge, 'POST', { target_id: target.id, review });
  assert.equal((await owner.request('/api/workspace')).customerNeeds.find(item => item.id === need.id).issue_id, target.id);
  await owner.request(`/api/issues/${target.id}/customer-requests/${need.id}`, 'DELETE', { version: 2 });
  assert.deepEqual((await owner.request('/api/workspace')).customerNeeds, []);
});

test('customers take requests on projects, merge with duplicates, and export as CSV', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const [owner, guest] = [client(address), client(address)];
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Customer merging', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await guest.request('/api/invitations/accept', 'POST', { token, name: 'Guest', password });
  const accounts = '/api/customer-accounts/workspace';
  const keep = await owner.request(accounts, 'POST', { name: 'Acme', tier: 'Gold', notes: 'Main account' }, 201);
  const twin = await owner.request(accounts, 'POST', { name: '=Acme Ltd', tier: 'Silver', revenue: 700, notes: 'Second account' }, 201);
  const team = await owner.request('/api/customer-accounts/studio', 'POST', { name: 'Team customer' }, 201);
  const issue = await owner.request('/api/issues', 'POST', { team_id: 'studio', title: 'Weekly export' }, 201);
  const project = await owner.request('/api/projects', 'POST', { name: 'Exports', team_ids: ['studio'] }, 201);
  const path = `/api/projects/${project.id}/customer-requests`;
  const need = await owner.request(path, 'POST', { customer_id: twin.id, body: 'Exports, "soon"', important: true }, 201);
  await owner.request(`/api/issues/${issue.id}/customer-requests`, 'POST', { customer_id: twin.id, body: 'Mondays' }, 201);
  await guest.request(path, 'POST', { customer_id: twin.id }, 403);
  await owner.request(`/api/issues/${issue.id}/customer-requests/${need.id}`, 'PATCH', { version: 1, body: 'Wrong place' }, 404);
  await owner.request(`${path}/${need.id}`, 'PATCH', { version: 1, body: 'Exports, "now"' });
  const workspace = () => owner.request('/api/workspace');
  assert.deepEqual((await workspace()).customerNeeds.filter(item => item.project_id === project.id).map(item => [item.id, item.issue_id]), [[need.id, null]]);
  assert.deepEqual((await guest.request('/api/workspace')).customerNeeds, []);

  const shared = filters => owner.request('/api/views', 'POST', { name: 'By customer', visibility: 'team', share_team_id: 'studio', config: { scope: 'team/studio/projects', display: {}, filters } }, 201);
  const view = await shared({ rules: { match: 'all', rules: [{ field: 'customer', op: 'is', values: [twin.id] }] } });
  const sorted = await owner.request('/api/views', 'POST', { name: 'By revenue', visibility: 'team', share_team_id: 'studio', config: { scope: 'team/studio/projects', display: { sort: 'revenue' }, filters: {} } }, 201);
  await shared({});
  const guestViews = (await guest.request('/api/workspace')).views.map(item => item.id);
  assert.ok(guestViews.length && !guestViews.includes(view.id) && !guestViews.includes(sorted.id));

  const csv = async (query, status = 200) => { const response = await owner.file(query); assert.equal(response.status, status); return response.text(); };
  const exported = await csv(`/api/customer-needs/export?customer=${twin.id}`);
  assert.equal(exported.trim().split('\r\n').length, 3);
  assert.match(exported, /"'=Acme Ltd","Active","Silver","700","Exports, "{2}now"{2}","Yes","Project","","Exports"/);
  assert.equal((await csv(`/api/customer-needs/export?issue=${issue.id}`)).trim().split('\r\n').length, 2);
  await csv('/api/customer-needs/export?customer=missing', 404);
  assert.equal((await guest.file('/api/customers/export')).status, 403);
  assert.match(await csv('/api/customers/export'), /"Acme","Active","Gold",(?:"",){4}"All members","0","Main account",/);

  const merge = (from, input, status) => owner.request(`${accounts}/${from}/merge`, 'POST', input, status);
  await merge(twin.id, { target_id: keep.id, version: 9, target_version: 1 }, 409);
  await merge(twin.id, { target_id: twin.id, version: 1, target_version: 1 }, 400);
  await merge(twin.id, { target_id: team.id, version: 1, target_version: 1 }, 400);
  await guest.request(`${accounts}/${twin.id}/merge`, 'POST', { target_id: keep.id, version: 1, target_version: 1 }, 404);
  await merge(twin.id, { target_id: keep.id, version: 1, target_version: 1 });
  const merged = await workspace();
  const customer = merged.customers.find(item => item.id === keep.id);
  assert.deepEqual([customer.tier, customer.revenue, customer.notes, customer.version], ['Gold', 700, 'Main account\n\nSecond account', 2]);
  assert.ok(!merged.customers.some(item => item.id === twin.id));
  assert.deepEqual(merged.customerNeeds.map(item => item.customer_id), [keep.id, keep.id]);
  assert.deepEqual(merged.views.find(item => item.id === view.id).config.filters.rules.rules[0].values, [keep.id]);
  await owner.request(`${path}/${need.id}`, 'DELETE', { version: 3 });
  assert.equal((await workspace()).customerNeeds.length, 1);
});

test('shared-link follow-up is private, independent of the form, and supports retry-safe conversations', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const member = client(address);
  const anonymous = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Follow-up Studio', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  const forms = '/api/settings/teams/studio/intake-forms';
  const created = await owner.request(forms, 'POST', { config: { name: 'Help', fields: [] } }, 201);
  const formPath = forms + '/' + created.id;
  const published = await owner.request(formPath, 'PATCH', { action: 'publish', version: created.version });
  const linked = await owner.request(formPath, 'PATCH', { action: 'enable_link', version: published.version });
  const publicForm = '/api/intake/public/' + (await owner.request(forms))[0].link_token;
  const submission = { title: 'Original request', contact_email: 'private@example.test', version: published.version, answers: {},
    request_id: randomUUID(), followup_key: randomUUID() };
  const receipt = await anonymous.request(publicForm, 'POST', submission, 201);
  assert.ok(receipt.followup && receipt.followup !== receipt.receipt);
  assert.deepEqual(await anonymous.request(publicForm, 'POST', submission), receipt);
  assert.deepEqual(await anonymous.request(publicForm, 'POST', { ...submission, followup_key: randomUUID() }), { receipt: receipt.receipt });
  const path = '/api/customer-requests/' + created.id + '/' + receipt.receipt;
  const followupPath = token => '/api/customer-follow-up/' + token;
  const first = followupPath(receipt.followup);
  await anonymous.request(followupPath(receipt.receipt), 'GET', undefined, 404);
  await member.request(path, 'GET', undefined, 404);
  const publicDetail = await anonymous.request(first);
  assert.deepEqual(Object.keys(publicDetail).sort(), ['can_message', 'messages', 'status', 'submitted_at', 'title']);
  assert.equal(publicDetail.status, 'new');
  const internal = await owner.request(path);
  assert.equal(internal.followup_link, receipt.followup);
  const tracking = await owner.request('/api/issues', 'POST', { team_id: 'studio', title: 'Internal implementation title', status_id: 'studio-done' }, 201);
  await owner.request(path, 'PATCH', { issue_id: tracking.id, version: internal.version });
  assert.equal((await anonymous.request(first)).status, 'resolved');
  assert.ok(!JSON.stringify(await anonymous.request(first)).includes(tracking.id));

  const message = { body: 'Here are the steps.', message_key: randomUUID() };
  const posted = await anonymous.request(first + '/messages', 'POST', message, 201);
  assert.deepEqual(await anonymous.request(first + '/messages', 'POST', message), posted);
  await anonymous.request(first + '/messages', 'POST', { ...message, body: 'Changed retry' }, 409);
  const unread = async () => (await owner.request('/api/customer-requests')).requests.find(item => item.request_id === receipt.receipt).unread;
  assert.equal(await unread(), true);
  await owner.request(path + '/read', 'POST', { through: posted.id });
  assert.equal(await unread(), false);
  await owner.request(path + '/messages', 'POST', { body: 'Thanks, the fix is ready.', message_key: randomUUID() }, 201);
  assert.equal(await unread(), false);
  assert.deepEqual((await anonymous.request(first)).messages.map(message => [message.author_role, message.body]),
    [['requester', 'Here are the steps.'], ['reviewer', 'Thanks, the fix is ready.']]);
  assert.ok(!(await anonymous.request(first)).messages.some(message => Object.hasOwn(message, 'author_id')));

  await owner.request(formPath, 'PATCH', { action: 'unpublish', version: linked.version });
  await anonymous.request(publicForm, 'GET', undefined, 404);
  assert.equal((await anonymous.request(first)).messages.length, 2);
  const revoked = await owner.request(path + '/follow-up', 'PATCH', { enabled: false, version: 1 });
  await anonymous.request(first, 'GET', undefined, 404);
  await anonymous.request(first + '/messages', 'POST', { body: 'Closed link', message_key: randomUUID() }, 404);
  assert.equal((await owner.request(path)).messages.length, 2);
  await owner.request(path + '/follow-up', 'PATCH', { enabled: true, version: revoked.version });
  const fresh = (await owner.request(path)).followup_link;
  assert.notEqual(fresh, receipt.followup);
  assert.equal((await anonymous.request(followupPath(fresh))).messages.length, 2);

  const original = (await owner.request('/api/workspace')).issues.find(issue => issue.id === internal.original.id);
  await owner.request('/api/issues/' + original.id + '/deleted', 'PATCH', { deleted: true, if_updated_at: original.updated_at });
  await anonymous.request(followupPath(fresh), 'GET', undefined, 404);
  await owner.request(path, 'GET', undefined, 404);
  const db = new DatabaseSync(filename);
  db.prepare('UPDATE issues SET deleted_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, original.id);
  const purge = spawnSync(process.execPath, ['--input-type=module', '-e', "import { purgeDeletedIssues } from './issue-retention.mjs'; purgeDeletedIssues();"],
    { cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8' });
  assert.equal(purge.status, 0, purge.stderr);
  for (const table of ['customer_request_messages', 'customer_request_reads', 'customer_followup_links']) assert.equal(db.prepare(`SELECT count(*) AS total FROM ${table}`).get().total, 0);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.close();

  const form = (await owner.request(forms))[0];
  const publishedAgain = await owner.request(formPath, 'PATCH', { action: 'publish', version: form.version });
  const signed = await member.request('/api/intake/' + created.id, 'POST', {
    title: 'Signed-in follow-up', answers: {}, request_id: randomUUID(), version: publishedAgain.version,
  }, 201);
  assert.equal(signed.followup, undefined);
  const signedPath = '/api/customer-requests/' + created.id + '/' + signed.receipt;
  const signedMessage = await owner.request(signedPath + '/messages', 'POST', { body: 'What date do you need?', message_key: randomUUID() }, 201);
  const isUnread = async () => (await member.request('/api/customer-requests')).requests.find(item => item.request_id === signed.receipt).unread;
  assert.equal(await isUnread(), true);
  await member.request(signedPath + '/read', 'POST', { through: signedMessage.id });
  assert.equal(await isUnread(), false);
  await member.request(signedPath + '/messages', 'POST', { body: 'Next Tuesday.', message_key: randomUUID() }, 201);
  assert.deepEqual((await owner.request(signedPath)).messages.map(message => message.body), ['What date do you need?', 'Next Tuesday.']);
});

test('first response deadlines snapshot team rules, notify reviewers once, and protect unanswered requests', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Response targets', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: [] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const settings = '/api/settings/teams/studio/response-target';
  await member.request(settings, 'GET', undefined, 403);
  assert.equal((await owner.request(settings)).version, 0);
  await owner.request(settings, 'PATCH', { version: 0, response_hours: 24, reminder_hours: 24 }, 400);
  const rule = await owner.request(settings, 'PATCH', { version: 0, response_hours: 24, reminder_hours: 2 });
  await owner.request(settings, 'PATCH', { version: 0, response_hours: 10 }, 409);
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  const forms = '/api/settings/teams/studio/intake-forms';
  const draft = await owner.request(forms, 'POST', { config: { name: 'Report', fields: [] } }, 201);
  const form = await owner.request(forms + '/' + draft.id, 'PATCH', { action: 'publish', version: draft.version });
  const submit = (title, actor = member) => actor.request('/api/intake/' + draft.id, 'POST', {
    title, answers: {}, version: form.version, request_id: randomUUID(),
  }, 201);
  const requests = '/api/customer-requests/' + draft.id + '/';
  const { receipt } = await submit('With first-response target');
  const requestPath = requests + receipt;
  const detail = await owner.request(requestPath);
  const deadline = detail.response_target;
  assert.equal(deadline.due_at - Date.parse(detail.submitted_at), 24 * 3_600_000);
  assert.equal(deadline.due_at - deadline.remind_at, 2 * 3_600_000);
  assert.equal((await member.request(requestPath)).response_target, undefined);
  assert.ok(!(await member.request('/api/workspace')).intakeSources.some(source => source.response_target));
  await owner.request(settings, 'PATCH', { version: rule.version });
  const { receipt: untracked } = await submit('After disabling the rule');
  assert.equal((await owner.request(requests + untracked)).response_target, null);
  assert.deepEqual((await owner.request(requestPath)).response_target, deadline);

  function apply(time) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e',
      "import { applyRequestResponseAlerts } from './request-sla.mjs'; console.log(JSON.stringify(applyRequestResponseAlerts(Number(process.argv[1]))));", String(time)], {
      cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const inbox = async actor => (await actor.request('/api/workspace')).inbox.filter(notice => notice.kind.startsWith('response_'));
  assert.deepEqual(apply(deadline.remind_at - 1), []);
  assert.equal(apply(deadline.remind_at).length, 1);
  assert.deepEqual(apply(deadline.remind_at + 1), []);
  assert.equal((await inbox(owner))[0].kind, 'response_due_soon');
  assert.equal(apply(deadline.due_at).length, 1);
  assert.deepEqual(apply(deadline.due_at + 1), []);
  assert.deepEqual((await inbox(owner)).map(alert => alert.kind).sort(), ['response_due_soon', 'response_overdue']);
  assert.deepEqual(await inbox(member), []);
  const alert = (await inbox(owner)).find(row => row.kind === 'response_overdue');
  await member.request('/api/inbox/' + alert.id, 'PATCH', { read: true }, 404);
  await owner.request('/api/inbox/' + alert.id, 'PATCH', { read: true, snooze_hours: 1 });
  assert.ok((await inbox(owner)).find(row => row.id === alert.id).snoozed_until);

  const issuePath = '/api/issues/' + detail.original.id;
  await owner.request(issuePath + '/triage', 'PATCH', { action: 'accept', status_id: 'studio-todo' });
  const db = new DatabaseSync(filename);
  const stale = new Date(Date.now() - 10 * 86_400_000).toISOString();
  db.prepare('UPDATE issues SET updated_at = ? WHERE id = ?').run(stale, detail.original.id);
  const preview = '/api/settings/teams/studio/issue-rules/preview';
  const inactivity = { close_days: 3, close_status_id: 'studio-canceled' };
  assert.ok(!(await owner.request(preview, 'POST', inactivity)).close.issues.some(issue => issue.identifier === detail.original.identifier));
  const respond = (actor, body) => actor.request(requestPath + '/messages', 'POST', { body, message_key: randomUUID() }, 201);
  await respond(member, 'Here is more detail');
  assert.equal((await owner.request(requestPath)).response_target.responded_at, null);
  db.prepare('UPDATE request_response_targets SET due_at = ?, remind_at = NULL WHERE issue_id = ?').run(Date.now() - 1000, detail.original.id);
  await respond(owner, 'We are looking at the request');
  const replied = (await owner.request(requestPath)).response_target;
  assert.ok(replied.responded_at > replied.due_at);
  await respond(owner, 'A second reply');
  assert.equal((await owner.request(requestPath)).response_target.responded_at, replied.responded_at);
  assert.ok((await owner.request(preview, 'POST', inactivity)).close.issues.some(issue => issue.identifier === detail.original.identifier));
  db.close();
});

test('resolution targets use business hours, follow tracking work and protect it from auto-close', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  const reviewer = client(address);
  const requester = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Resolution targets', password });
  for (const [account, name, team_ids] of [[reviewer, 'Reviewer', ['studio']], [requester, 'Requester', []]]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST', { email: name.toLowerCase() + '@example.test', role: 'member', team_ids }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name, password });
  }
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const settings = '/api/settings/teams/studio/response-target';
  const calendar = { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00', timezone: 'America/New_York' };
  const rule = await owner.request(settings, 'PATCH', { version: 0, resolution_hours: 10, resolution_reminder_hours: 2, business_schedule: calendar });
  assert.deepEqual(rule.business_schedule, calendar);
  await owner.request(settings, 'PATCH', { version: rule.version, resolution_hours: 2 }, 400);
  await owner.request('/api/settings/teams/studio/triage', 'PATCH', { enabled: true, require_priority: false });
  const forms = '/api/settings/teams/studio/intake-forms';
  const draft = await owner.request(forms, 'POST', { config: { name: 'Resolution check', fields: [] } }, 201);
  const form = await owner.request(forms + '/' + draft.id, 'PATCH', { action: 'publish', version: draft.version });
  async function submit(title) {
    const { receipt } = await requester.request('/api/intake/' + draft.id, 'POST', {
      title, answers: {}, version: form.version, request_id: randomUUID(),
    }, 201);
    return '/api/customer-requests/' + draft.id + '/' + receipt;
  }
  const path = await submit('Track an export');
  const duplicatePath = await submit('Also needs export');
  const standalonePath = await submit('Independent work');
  const detail = await owner.request(path);
  const duplicate = await owner.request(duplicatePath);
  const standalone = await owner.request(standalonePath);
  const deadline = detail.resolution_target;
  assert.equal(detail.response_target, null);
  assert.equal(deadline.due_at, deadlineInHours(Date.parse(detail.submitted_at), 10, calendar));
  assert.equal(deadline.remind_at, deadlineInHours(Date.parse(detail.submitted_at), 8, calendar));
  assert.equal((await requester.request(path)).resolution_target, undefined);
  assert.ok(!(await requester.request('/api/workspace')).intakeSources.some(source => source.resolution_target));
  assert.ok((await reviewer.request('/api/workspace')).intakeSources.some(source => source.resolution_target));
  await owner.request(settings, 'PATCH', { version: rule.version, resolution_hours: null, resolution_reminder_hours: null, business_schedule: null });
  assert.equal((await owner.request(await submit('No target'))).resolution_target, null);
  assert.deepEqual((await owner.request(path)).resolution_target, deadline);

  const work = await owner.request('/api/issues', 'POST', { team_id: 'studio', title: 'Implement export', status_id: 'studio-todo' }, 201);
  const workPath = '/api/issues/' + work.id;
  const linked = await owner.request(path, 'PATCH', { version: detail.version, issue_id: work.id });
  await owner.request('/api/issues/' + duplicate.original.id + '/triage', 'PATCH', { action: 'duplicate', duplicate_of_id: work.id });
  const standaloneIssue = '/api/issues/' + standalone.original.id;
  await owner.request(standaloneIssue + '/triage', 'PATCH', { action: 'accept', status_id: 'studio-todo' });
  const db = new DatabaseSync(filename);
  t.after(() => db.close());
  const stale = new Date(Date.now() - 10 * 86_400_000).toISOString();
  db.prepare('UPDATE issues SET updated_at = ? WHERE id IN (?, ?)').run(stale, work.id, standalone.original.id);
  const preview = '/api/settings/teams/studio/issue-rules/preview';
  const inactivity = { close_days: 3, close_status_id: 'studio-canceled' };
  assert.ok(!(await owner.request(preview, 'POST', inactivity)).close.issues.some(issue =>
    [work.identifier, standalone.original.identifier].includes(issue.identifier)));

  const current = Date.now();
  db.prepare('UPDATE request_resolution_targets SET due_at = ?, remind_at = ? WHERE issue_id = ?').run(current + 600_000, current + 300_000, detail.original.id);
  db.prepare('UPDATE request_resolution_targets SET due_at = ?, remind_at = NULL WHERE issue_id = ?').run(current - 1000, duplicate.original.id);
  const apply = time => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e',
      "import { applyRequestResponseAlerts } from './request-sla.mjs'; console.log(JSON.stringify(applyRequestResponseAlerts(Number(process.argv[1]))));", String(time)], {
      cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const inbox = async (actor, issue) => (await actor.request('/api/workspace')).inbox.filter(notice =>
    notice.issue_id === issue && notice.kind.startsWith('resolution_'));
  assert.equal(apply(current).length, 2);
  assert.equal((await inbox(owner, duplicate.original.id))[0].kind, 'resolution_overdue');
  assert.deepEqual(apply(current + 299_999), []);
  assert.equal(apply(current + 300_000).length, 2);
  assert.deepEqual(apply(current + 300_001), []);
  assert.equal((await inbox(reviewer, detail.original.id))[0].kind, 'resolution_due_soon');
  assert.deepEqual(await inbox(requester, detail.original.id), []);

  const completed = await owner.request(workPath, 'PATCH', { status_id: 'studio-done' });
  for (const [request, late] of [[path, false], [duplicatePath, true]]) {
    const value = (await owner.request(request)).resolution_target;
    assert.equal(value.responded_at, Date.parse(completed.updated_at));
    assert.equal(value.responded_at > value.due_at, late);
  }
  await owner.request(workPath, 'PATCH', { title: 'Export updated' });
  assert.equal((await owner.request(path)).resolution_target.responded_at, Date.parse(completed.updated_at));
  assert.deepEqual(apply(current + 600_000), []);
  await owner.request(workPath, 'PATCH', { status_id: 'studio-todo' });
  assert.equal((await owner.request(path)).resolution_target.responded_at, null);
  assert.equal(apply(current + 600_000).length, 2);

  const hidden = await owner.request('/api/issues', 'POST', { team_id: 'platform', title: 'Restricted tracking work' }, 201);
  const restricted = await owner.request(path, 'PATCH', { version: linked.version, issue_id: hidden.id });
  assert.equal((await reviewer.request(path)).resolution_target.paused, true);
  assert.deepEqual(await inbox(reviewer, detail.original.id), []);
  await owner.request(workPath, 'PATCH', { status_id: 'studio-done' });
  const restored = await owner.request(path, 'PATCH', { version: restricted.version, issue_id: work.id });
  const linkedAt = db.prepare('SELECT target_linked_at FROM customer_request_links WHERE target_issue_id = ?').get(work.id).target_linked_at;
  assert.equal((await owner.request(path)).resolution_target.responded_at, linkedAt);
  const customer = await owner.request('/api/customer-accounts/studio', 'POST', { name: 'Cedar Works' }, 201);
  await owner.request(path, 'PATCH', { version: restored.version, customer_id: customer.id });
  assert.equal((await owner.request(path)).resolution_target.responded_at, linkedAt);
});

test('Reviews connection requests are private, retry-safe, and managed by the workspace owner', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const other = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Reviews test', password });
  for (const [account, name, role] of [[member, 'Reviewer', 'member'], [other, 'Teammate', 'member'], [guest, 'Guest', 'guest']]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST', { email: name.toLowerCase() + '@example.test', role, team_ids: ['studio'] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name, password });
  }
  const path = '/api/reviews/connection-request';
  const read = async actor => (await actor.request('/api/workspace')).reviewSetup;
  assert.equal(await read(guest), null);
  await guest.request(path, 'POST', {}, 403);
  await guest.request('/api/reviews/navigation', 'PATCH', { hidden: true }, 403);
  await owner.request(path, 'POST', {}, 403);
  await member.request('/api/reviews/navigation', 'PATCH', { hidden: 'yes' }, 400);
  await member.request('/api/reviews/navigation', 'PATCH', { hidden: true });
  assert.deepEqual(await read(member), { requested: false, hidden: true });
  assert.deepEqual(await read(other), { requested: false, hidden: false });

  await member.request(path, 'POST', {});
  const [request] = (await read(owner)).requests;
  assert.equal(request.name, 'Reviewer');
  await member.request(path, 'POST', {});
  assert.deepEqual((await read(owner)).requests, [request]);
  assert.deepEqual(await read(member), { requested: true, hidden: true });
  assert.deepEqual(await read(other), { requested: false, hidden: false });
  await other.request(path + '/' + request.id, 'DELETE', {}, 403);
  await member.request(path, 'DELETE', {});
  assert.deepEqual((await read(owner)).requests, []);

  await member.request(path, 'POST', {});
  await owner.request(path + '/' + request.id, 'DELETE', {});
  await owner.request(path + '/' + request.id, 'DELETE', {});
  assert.deepEqual(await read(member), { requested: false, hidden: true });
  await member.request('/api/reviews/navigation', 'PATCH', { hidden: false });
  assert.equal((await read(member)).hidden, false);
});

test('Insights report recorded status visits, throughput and workload within current team access', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, path => { filename = path; });
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Insights test', password });
  for (const [account, role] of [[member, 'member'], [guest, 'guest']]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST', { email: role + '@example.test', role, team_ids: ['studio'] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name: '=Reviewer', password });
  }
  const { viewer } = await member.request('/api/workspace');
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const create = (team, title, fields = {}) => owner.request('/api/issues', 'POST', { title, team_id: team, ...fields }, 201);
  const issue = await create('studio', 'Track status across spring forward', { assignee_id: viewer });
  const hidden = await create('platform', 'Restricted report data');
  await owner.request('/api/issues/' + issue.id, 'PATCH', { status_id: 'studio-done' });
  await owner.request('/api/issues/' + issue.id, 'PATCH', { status_id: 'studio-progress' });
  const db = new DatabaseSync(filename);
  try {
    const history = db.prepare('SELECT id, completed FROM issue_status_history WHERE issue_id = ? ORDER BY id').all(issue.id);
    assert.deepEqual(history.map(row => row.completed), [0, 1, 0]);
    const moments = ['2025-03-09T04:59:00.000Z', '2025-03-09T07:00:00.000Z', '2025-03-10T04:00:00.000Z'];
    const writeAt = db.prepare('UPDATE issue_status_history SET occurred_at = ? WHERE id = ?');
    history.forEach((row, index) => writeAt.run(Date.parse(moments[index]), row.id));
    const createdAt = db.prepare('UPDATE issues SET created_at = ? WHERE id = ?');
    createdAt.run(moments[0], issue.id);
    createdAt.run(moments[1], hidden.id);
  } finally {
    db.close();
  }

  const day = 'start=2025-03-09&end=2025-03-09&timezone=America%2FNew_York';
  const read = (actor, options, status = 200) => actor.request('/api/insights?' + options, 'GET', undefined, status);
  const time = await read(member, 'team=studio&metric=status&segment=none&' + day);
  assert.deepEqual(time.rows.map(({ value, issueCount }) => [value, issueCount]), [[21, 1], [2, 1]]);
  assert.ok(time.rows.every(row => row.issues[0].id === issue.id));
  const completed = await read(member, 'metric=completed&' + day);
  assert.deepEqual(completed.rows.map(row => [row.label, row.value]), [['2025-03-09', 1]]);
  const created = await read(member, day);
  assert.equal(created.rows[0].value, 0);
  assert.equal((await read(owner, day)).rows[0].value, 1);
  const utc = await read(member, day.replace('America%2FNew_York', 'UTC'));
  assert.equal(utc.rows[0].value, 1);
  assert.equal(utc.rows[0].issues[0].id, issue.id);

  const workload = await read(member, 'metric=workload&segment=assignee');
  assert.ok(workload.rows.some(row => row.label === '=Reviewer' && row.issues.some(item => item.id === issue.id)));
  assert.ok(workload.rows.every(row => row.issues.every(item => item.id !== hidden.id)));
  const csv = await member.file('/api/insights/export?metric=workload&segment=assignee');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /^text\/csv/);
  assert.ok((await csv.text()).includes("\"'=Reviewer\""));
  await read(member, 'team=platform', 404);
  await read(member, 'start=2025-03-10&end=2025-03-09', 400);
  await read(member, 'start=2025-01-01&end=2026-03-09', 400);
  await read(guest, '', 403);
});

test('saved charts use viewer access and dashboard changes require the current version', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Insights dashboards', password });
  for (const [account, role, team_ids] of [[member, 'member', ['studio']], [guest, 'guest', ['studio']]]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST', { email: role + '@example.test', role, team_ids }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name: role, password });
  }
  const catalog = '/api/insights/dashboards';
  const read = (actor, board, code = 200) => actor.request(catalog + '/' + board.id, 'GET', undefined, code);
  const create = (actor, fields, code = 201) => actor.request(catalog, 'POST', fields, code);
  const change = (actor, board, fields, code = 200) => actor.request(catalog + '/' + board.id, 'PATCH', { version: board.version, ...fields }, code);

  await create(member, { title: 'Unauthorized workspace dashboard', visibility: 'shared' }, 403);
  const team = await create(member, { title: 'Studio delivery', team_id: 'studio', visibility: 'shared' });
  const personal = await create(member, { title: 'Planning workload', visibility: 'private',
    chart: { title: 'Open work', query: 'metric=workload&segment=team&team=studio', range: 'fixed' } });
  assert.equal(personal.chart_count, 1);
  await read(owner, personal, 404);
  await read(guest, team, 403);

  let board = await create(owner, { title: 'Delivery overview', visibility: 'shared' });
  const workload = { action: 'add-chart', title: 'Current work', query: 'metric=workload&segment=team', range: 'fixed' };
  await change(owner, board, { ...workload, query: workload.query + '&team=studio' }, 400);
  const original = board;
  board = await change(owner, board, workload);
  await change(owner, original, workload, 409);
  await change(member, board, { action: 'rename', title: 'Unauthorized edit' }, 403);

  const rolling = { action: 'add-chart', title: 'Last three days', range: 'rolling',
    query: 'metric=created&segment=day&timezone=UTC&start=2025-03-07&end=2025-03-09' };
  board = await change(owner, board, rolling);
  const initial = await read(member, board);
  const [first, second] = initial.charts;
  assert.equal(initial.can_manage, false);
  assert.equal(second.rangeDays, 3);
  assert.equal(second.details.end, new Date().toISOString().slice(0, 10));
  assert.equal(second.groupCount, 3);
  assert.ok(first.rows.some(row => row.label === 'Platform'));
  assert.ok(first.rows.every(row => !Object.hasOwn(row, 'issues')));

  board = await change(owner, board, { action: 'move-chart', chart_id: second.id, direction: 'up' });
  board = await change(owner, board, { ...rolling, action: 'edit-chart', chart_id: second.id, title: 'March dates', range: 'fixed' });
  const edited = (await read(owner, board)).charts;
  assert.deepEqual(edited.map(chart => chart.title), ['March dates', 'Current work']);
  assert.equal(edited[0].details.end, '2025-03-09');

  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.ok((await read(member, board)).charts[1].rows.every(row => row.label !== 'Platform'));
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  await read(member, team, 404);
  assert.deepEqual((await read(member, personal)).charts.map(({ unavailable }) => unavailable), [true]);
  assert.ok((await member.request('/api/workspace')).insightDashboards.every(item => item.id !== team.id));

  board = await change(owner, board, { action: 'remove-chart', chart_id: first.id });
  assert.equal((await read(owner, board)).chart_count, 1);
  await owner.request(catalog + '/' + board.id, 'DELETE', { version: original.version }, 409);
  await owner.request(catalog + '/' + board.id, 'DELETE', { version: board.version });
  await read(member, board, 404);
});

test('cycle capacity freezes progress and forecasts comparable team and assignee workload', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, path => { filename = path; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Cycle capacity test', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Reviewer', password });
  const { viewer } = await member.request('/api/workspace');
  const day = offset => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const createCycle = (name, first, last) => owner.request('/api/cycles', 'POST', {
    name, team_id: 'studio', start_date: day(first), end_date: day(last),
  }, 201);
  const cycle = await createCycle('Recorded iteration', -100, -98);
  const followUp = await createCycle('Iteration receiving carryover', -97, -95);
  const candidate = await createCycle('Similar upcoming iteration', 100, 102);
  const different = await createCycle('Longer upcoming iteration', 110, 114);
  const unrecorded = await createCycle('Legacy cycle without history', -130, -128);
  const estimates = '/api/settings/teams/studio/estimates';
  const settings = { enabled: true, scale: 'fibonacci', extended: false, allow_zero: true, include_unestimated: true };
  await owner.request(estimates, 'PATCH', settings);

  const db = new DatabaseSync(filename);
  db.prepare('UPDATE cycle_reporting SET tracking_from = ?').run(day(-100));
  db.prepare('INSERT INTO cycle_rollover_settings(team_id, enabled_from) VALUES (?, ?)').run('studio', day(-100));
  db.close();
  function capture(offset, withRollover = false) {
    const task = withRollover
      ? "import { snapshotCycles } from './cycle-reports.mjs'; import { rollOverCycles } from './planning.mjs'; const day = process.argv[1]; console.log(JSON.stringify([...snapshotCycles(day, 'closing'), ...rollOverCycles(day), ...snapshotCycles(day, 'active')]));"
      : "import { snapshotCycles } from './cycle-reports.mjs'; console.log(JSON.stringify(snapshotCycles(process.argv[1])));";
    const result = spawnSync(process.execPath, ['--input-type=module', '-e',
      task, day(offset)], {
      cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const makeIssue = (title, cycleId, fields = {}) => owner.request('/api/issues', 'POST',
    { title, team_id: 'studio', cycle_id: cycleId, ...fields }, 201);
  const delivered = await makeIssue('Delivered', cycle.id, { assignee_id: viewer, status_id: 'studio-progress', estimate: 3 });
  assert.equal(capture(-100).includes('studio'), true);
  assert.deepEqual(capture(-100), []);
  await owner.request('/api/issues/' + delivered.id, 'PATCH', { status_id: 'studio-done' });
  const late = await makeIssue('Late work', cycle.id, { status_id: 'studio-progress' });
  assert.equal(capture(-98).includes('studio'), true);
  assert.equal(capture(-97, true).includes('studio'), true);
  assert.deepEqual(capture(-97, true), []);
  assert.equal((await owner.request('/api/workspace')).issues.find(issue => issue.id === late.id).cycle_id, followUp.id);
  await owner.request('/api/issues/' + delivered.id, 'PATCH', { cycle_id: null });
  const withoutAssignments = await member.request('/api/insights/capacity?cycle=' + candidate.id + '&unit=points');
  assert.ok(withoutAssignments.people.some(row => row.id === viewer && row.planned === 0 && row.forecast === 3));
  await makeIssue('Planned assignment', candidate.id, { assignee_id: viewer, estimate: 5 });

  const read = (actor, id, unit = 'issues', code = 200) => actor.request('/api/insights/capacity?cycle=' + id + '&unit=' + unit, 'GET', undefined, code);
  const history = await read(member, cycle.id, 'points');
  assert.deepEqual(history.totals, { planned: 4, completed: 3, open: 1 });
  assert.deepEqual(history.carryover, { into: followUp.id, issues: 1, points: 1 });
  const followUpReport = await read(member, followUp.id, 'points');
  assert.equal(followUpReport.trend[0].planned, 1);
  assert.deepEqual(history.trend.map(({ planned, completed, closed }) => [planned, completed, closed]), [[3, 0, false], [4, 3, false], [4, 3, true]]);
  await owner.request('/api/cycles/' + cycle.id, 'PATCH', { name: 'Recorded iteration', team_id: 'studio', start_date: day(-101), end_date: day(-98) }, 409);
  const planned = await read(member, candidate.id, 'points');
  assert.equal(planned.forecast, 3);
  assert.equal(planned.people.find(row => row.id === viewer).forecast, 3);
  assert.deepEqual(planned.totals, { planned: 5, completed: 0, open: 5 });
  assert.deepEqual(planned.sample.map(row => row.id), [cycle.id]);
  assert.equal((await read(member, unrecorded.id)).totals, null);
  assert.equal((await read(member, different.id, 'points')).forecast, null);
  await owner.request(estimates, 'PATCH', { ...settings, scale: 'sequential' });
  assert.equal((await read(member, candidate.id, 'points')).forecast, null);
  assert.equal((await read(member, candidate.id)).forecast, 1);

  const csv = await member.file('/api/insights/capacity/export?cycle=' + candidate.id);
  assert.equal(csv.status, 200);
  assert.match(await csv.text(), /"Assignee","Reviewer"/);
  await read(member, candidate.id, 'hours', 400);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  await read(member, candidate.id, 'points', 404);
  assert.ok((await member.request('/api/workspace')).cycleForecastHistory.every(row => row.team_id !== 'studio'));
});

test('cycle time zones govern independent rollover and reporting boundaries across daylight saving time', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, path => { filename = path; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Cycle zones', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const settings = team => '/api/settings/teams/' + team + '/rollover';
  const setZone = (actor, team, timezone, code = 200) => actor.request(settings(team), 'PATCH', { enabled: false, timezone }, code);
  assert.ok((await owner.request('/api/workspace')).teams.every(team => team.cycle_timezone === 'UTC'));
  await setZone(member, 'studio', 'Asia/Tokyo', 403);
  await setZone(owner, 'studio', 'Invalid/Timezone', 400);
  await setZone(owner, 'studio', 'America/New_York');
  await setZone(owner, 'platform', 'America/Los_Angeles');
  const [start, end, nextStart, nextEnd] = ['2025-03-08', '2025-03-09', '2025-03-10', '2025-03-11'];
  const cycles = [];
  for (const team of ['studio', 'platform']) {
    const create = (name, start_date, end_date) => owner.request('/api/cycles', 'POST', { team_id: team, name, start_date, end_date }, 201);
    const first = await create('March cycle', start, end);
    const next = await create('April planning cycle', nextStart, nextEnd);
    const issue = await owner.request('/api/issues', 'POST', { cycle_id: first.id, title: 'Work crossing local midnight',
      team_id: team, status_id: team + '-progress' }, 201);
    cycles.push({ team, first, next, issue });
  }
  const db = new DatabaseSync(filename);
  db.prepare('UPDATE cycle_reporting SET tracking_from = ?').run(start);
  for (const { team } of cycles) db.prepare('INSERT INTO cycle_rollover_settings(team_id, enabled_from) VALUES (?, ?)').run(team, start);
  db.prepare("UPDATE issues SET updated_at = '2025-03-01T00:00:00Z' WHERE id = ?").run(cycles[0].issue.id);
  db.close();
  const runAt = (instant, source) => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', source, instant], {
      cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: filename }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const maintenance = "import { snapshotCycles } from './cycle-reports.mjs'; import { rollOverCycles } from './planning.mjs'; const time=Date.parse(process.argv[1]); const closed=snapshotCycles(time,'closing'); const moved=rollOverCycles(time); snapshotCycles(time,'active'); console.log(JSON.stringify({closed,moved}));";
  const issueRule = "import { previewIssueRules } from './issue-rules.mjs'; const actor={id:'mira',role:'owner'}; const result=previewIssueRules(actor,'studio',{close_days:3,close_status_id:'studio-canceled'},Date.parse(process.argv[1])); console.log(JSON.stringify(result.close.count));";
  assert.equal(runAt(nextStart + 'T03:59:59Z', issueRule), 0);
  assert.equal(runAt(nextStart + 'T04:00:00Z', issueRule), 1);
  assert.deepEqual(runAt(nextStart + 'T03:59:59Z', maintenance), { closed: [], moved: [] });
  assert.deepEqual(runAt(nextStart + 'T04:00:00Z', maintenance), { closed: ['studio'], moved: ['studio'] });
  let state = await owner.request('/api/workspace');
  assert.equal(state.issues.find(issue => issue.id === cycles[0].issue.id).cycle_id, cycles[0].next.id);
  assert.equal(state.issues.find(issue => issue.id === cycles[1].issue.id).cycle_id, cycles[1].first.id);
  assert.deepEqual(runAt(nextStart + 'T07:00:00Z', maintenance), { closed: ['platform'], moved: ['platform'] });
  assert.deepEqual(runAt(nextStart + 'T07:00:00Z', maintenance), { closed: [], moved: [] });

  const historical = await owner.request('/api/insights/capacity?cycle=' + cycles[0].first.id);
  assert.equal(historical.cycle.timezone, 'America/New_York');
  assert.deepEqual(historical.trend.map(point => [point.day, point.timezone, point.closed]),
    [[end, 'America/New_York', false], [nextStart, 'America/New_York', true]]);
  await setZone(owner, 'studio', 'Asia/Tokyo');
  state = await owner.request('/api/workspace');
  assert.equal(state.teams.find(team => team.id === 'studio').cycle_timezone, 'Asia/Tokyo');
  assert.equal((await owner.request('/api/insights/capacity?cycle=' + cycles[0].first.id)).cycle.timezone, 'America/New_York');
  const data = (await owner.request('/api/settings')).teams;
  assert.equal(data.find(team => team.id === 'platform').cycle_timezone, 'America/Los_Angeles');
});

test('cycle preview and safe removal are independent of automatic generation and rollover', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Cycle scheduling', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await guest.request('/api/invitations/accept', 'POST', { token, name: 'Guest', password });
  const path = '/api/settings/teams/studio/rollover';
  const settings = { enabled: true, schedule: { duration_weeks: 1, cooldown_weeks: 0, upcoming_count: 3, start_weekday: 4 } };
  const cycles = async () => (await owner.request('/api/workspace')).cycles.filter(cycle => cycle.team_id === 'studio');
  const existing = await cycles();
  await guest.request(path + '/preview', 'POST', settings, 403);
  const preview = await owner.request(path + '/preview', 'POST', settings);
  assert.ok(preview.dates.length);
  assert.ok(preview.dates.every(cycle => new Date(cycle.start_date).getUTCDay() === 4));
  assert.deepEqual(await cycles(), existing);
  await owner.request(path, 'PATCH', { ...settings, schedule: { ...settings.schedule, start_weekday: 0 } }, 400);
  await owner.request(path, 'PATCH', settings);
  const generated = (await cycles()).filter(cycle => !existing.some(item => item.id === cycle.id));
  assert.deepEqual(generated.map(cycle => cycle.start_date).sort(), preview.dates.map(row => row.start_date));
  const upcoming = generated[0];
  const removal = '/api/cycles/' + upcoming.id + '/removal';
  const decision = await owner.request(removal);
  assert.equal(decision.willGenerate, true);
  await guest.request(removal, 'GET', undefined, 403);
  await owner.request(removal, 'DELETE', { version: decision.version + 1 }, 409);

  const issue = await owner.request('/api/issues', 'POST', { title: 'Plan upcoming work', team_id: 'studio', cycle_id: upcoming.id }, 201);
  await owner.request(removal, 'DELETE', { version: decision.version }, 409);
  assert.equal((await owner.request(removal)).issues, 1);
  await owner.request('/api/issues/' + issue.id, 'PATCH', { cycle_id: null });
  await owner.request(path, 'PATCH', { enabled: true, schedule: { ...settings.schedule, paused: true } });
  const studio = (await owner.request('/api/settings')).teams.find(team => team.id === 'studio');
  assert.equal(studio.schedule_paused, 1);
  assert.equal(studio.rollover_enabled, 1);
  assert.equal(studio.start_weekday, 4);
  assert.equal((await owner.request(removal)).willGenerate, false);
  await owner.request(removal, 'DELETE', { version: decision.version });
  await owner.request(removal, 'GET', undefined, 404);
  const remaining = await cycles();
  assert.equal(remaining.length, existing.length + generated.length - 1);
  await owner.request(path, 'PATCH', { enabled: true, schedule: null });
  assert.deepEqual(await cycles(), remaining);
  assert.equal((await owner.request('/api/settings')).teams.find(team => team.id === 'studio').duration_weeks, null);
});

test('bulk issue properties validate destinations, versions, and label changes atomically', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Bulk issue properties', password });
  const makeProject = (name, teams) => owner.request('/api/projects', 'POST', { name, team_ids: teams }, 201);
  const shared = await makeProject('Shared plan', ['studio', 'platform']);
  const studio = await makeProject('Studio plan', ['studio']);
  const milestone = await owner.request(`/api/projects/${shared.id}/milestones`, 'POST', { name: 'Launch' }, 201);
  const makeLabel = (name, team_id) => owner.request('/api/settings/labels', 'POST', { name, team_id }, 201);
  const sharedLabel = await makeLabel('Review', null);
  const localLabel = await makeLabel('Studio follow-up', 'studio');
  const makeIssue = (title, team_id, label_ids) => owner.request('/api/issues', 'POST', { title, team_id, label_ids }, 201);
  const first = await makeIssue('First change', 'studio', [localLabel.id]);
  const second = await makeIssue('Second change', 'platform', []);
  const ids = [first.id, second.id];
  const read = () => owner.request('/api/workspace');
  const versions = state => Object.fromEntries(state.issues.filter(issue => ids.includes(issue.id)).map(issue => [issue.id, issue.updated_at]));
  const bulk = (value, expectedVersions, status = 200) => owner.request('/api/issues/bulk', 'PATCH', {
    ids, property: 'properties', value, versions: expectedVersions,
  }, status);
  const before = await read();
  const date = '2099-01-31';
  const changes = { project_id: shared.id, milestone_id: milestone.id, due_date: date, add_labels: [sharedLabel.id], remove_labels: [localLabel.id] };
  await bulk({ ...changes, project_id: studio.id }, versions(before), 400);
  await bulk({ ...changes, add_labels: [localLabel.id], remove_labels: [] }, versions(before), 400);
  await bulk({ ...changes, estimate: 99 }, versions(before), 400);
  assert.deepEqual(versions(await read()), versions(before));
  await owner.request(`/api/issues/${second.id}`, 'PATCH', { priority: 3 });
  await bulk(changes, versions(before), 409);
  const review = await read();
  assert.equal(versions(review)[first.id], first.updated_at);
  assert.deepEqual(await bulk(changes, versions(review)), { count: 2 });
  const applied = await read();
  for (const issue of applied.issues.filter(issue => ids.includes(issue.id))) {
    assert.equal(issue.project_id, shared.id);
    assert.equal(issue.milestone_id, milestone.id);
    assert.equal(issue.due_date, date);
    assert.deepEqual(applied.issueLabels.filter(label => label.issue_id === issue.id).map(label => label.label_id), [sharedLabel.id]);
  }
  assert.deepEqual(await bulk(changes, versions(applied)), { count: 0 });
  assert.deepEqual(await bulk({ project_id: null, due_date: null, remove_labels: [sharedLabel.id] }, versions(applied)), { count: 2 });
  const cleared = await read();
  assert.ok(cleared.issues.filter(issue => ids.includes(issue.id)).every(issue => !issue.project_id && !issue.milestone_id && !issue.due_date));
  assert.ok(!cleared.issueLabels.some(label => ids.includes(label.issue_id)));
});

test('bulk cycle assignment is atomic and honors issue versions and cycle workflow', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, path => { filename = path; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Cycle assignment', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const createCycle = (name, first, last) => owner.request('/api/cycles', 'POST', {
    name, team_id: 'studio', start_date: first, end_date: last,
  }, 201);
  const from = await createCycle('Past window', '2025-04-01', '2025-04-06');
  const into = await createCycle('Next iteration', '2090-04-07', '2090-04-13');
  const archived = await createCycle('Archived window', '2025-03-01', '2025-03-06');
  await owner.request('/api/cycles/' + archived.id + '/archive', 'PATCH', { archived: true, version: 1 });
  const create = (actor, title, info = {}) => actor.request('/api/issues', 'POST', { title, team_id: 'studio', ...info }, 201);
  let first = await create(member, 'Move this issue', { cycle_id: from.id, status_id: 'studio-progress' });
  let second = await create(member, 'Schedule this work', { status_id: 'studio-todo' });
  const other = await create(owner, 'Another team', { team_id: 'platform' });
  const request = (actor, items, value, status = 200) => actor.request('/api/issues/bulk', 'PATCH', {
    ids: items.map(issue => issue.id), property: 'cycle_id', value,
    versions: Object.fromEntries(items.map(issue => [issue.id, issue.updated_at])),
  }, status);
  const read = async (id) => (await owner.request('/api/workspace')).issues.find(issue => issue.id === id);
  const original = { ...first };
  first = await member.request('/api/issues/' + first.id, 'PATCH', { title: 'Edited while selected' });
  await request(member, [second, original], into.id, 409);
  assert.equal((await read(second.id)).cycle_id, null);
  await request(owner, [second, other], into.id, 400);
  assert.equal((await read(second.id)).cycle_id, null);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  await request(member, [second, other], into.id, 404);
  assert.equal((await read(second.id)).cycle_id, null);
  await request(member, [first], archived.id, 400);

  assert.deepEqual(await request(member, [first, second], into.id), { count: 2 });
  assert.deepEqual(await request(member, [first, second], into.id), { count: 0 });
  first = await read(first.id);
  second = await read(second.id);
  assert.equal(first.cycle_id, into.id);
  assert.equal(second.cycle_id, into.id);
  assert.deepEqual(await request(member, [first], null), { count: 1 });
  assert.equal((await read(first.id)).cycle_id, null);

  const db = new DatabaseSync(filename);
  db.prepare('INSERT INTO cycle_rollovers(cycle_id, next_cycle_id, total, completed, carried, recorded_at) VALUES (?, ?, 1, 0, 1, ?)').run(from.id, into.id, new Date().toISOString());
  db.close();
  await request(member, [second], from.id, 400);
  assert.equal((await read(second.id)).cycle_id, into.id);
  const closed = await create(member, 'Work already completed', { status_id: 'studio-done' });
  assert.deepEqual(await request(member, [closed], from.id), { count: 1 });
  assert.equal((await read(closed.id)).cycle_id, from.id);
});

test('Insights groups by project, cycle, status and labels without leaking hidden names or inflating dashboard totals', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Insights breakdowns', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const { id: cycle } = await owner.request('/api/cycles', 'POST', { name: 'Release window', team_id: 'studio', start_date: '2090-04-07', end_date: '2090-04-13' }, 201);
  const issue = await owner.request('/api/issues', 'POST', { title: 'Work with two labels', team_id: 'studio',
    label_ids: ['bug', 'design'], cycle_id: cycle, status_id: 'studio-progress', project_id: 'library' }, 201);
  const view = (segment, actor = member) => actor.request('/api/insights?metric=workload&team=studio&segment=' + segment);
  for (const [segment, name] of [['project', 'Component library'], ['cycle', 'Release window'], ['status', 'In progress']]) {
    const report = await view(segment);
    assert.ok(report.rows.some(row => row.label === name && row.issues.some(item => item.id === issue.id)));
  }
  const labels = await view('label');
  assert.equal(labels.total, (await view('none')).total);
  assert.ok(labels.rows.reduce((sum, row) => sum + row.value, 0) > labels.total);
  assert.deepEqual(labels.rows.filter(row => row.issues.some(item => item.id === issue.id)).map(row => row.label).sort(), ['Bug', 'Design']);
  const paths = '/api/insights/dashboards';
  const board = await owner.request(paths, 'POST', { title: 'Studio work', team_id: 'studio', visibility: 'shared',
    chart: { title: 'By label', query: 'metric=workload&team=studio&segment=label', range: 'fixed' } }, 201);
  assert.equal((await member.request(paths + '/' + board.id)).charts[0].total, labels.total);

  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const workspaceProjectReport = await member.request('/api/insights?metric=workload&segment=project');
  assert.ok(workspaceProjectReport.rows.every(row => row.label !== 'Platform reliability'));
  const library = (await owner.request('/api/workspace')).projects.find(project => project.id === 'library');
  await owner.request('/api/projects/library/deleted', 'PATCH', { deleted: true, version: library.version });
  const privateProjection = await view('project');
  assert.ok(privateProjection.rows.some(row => row.label === 'No visible project' && row.issues.some(item => item.id === issue.id)));
  assert.ok(privateProjection.rows.every(row => row.label !== 'Platform reliability'));
  assert.ok(privateProjection.rows.every(row => row.label !== 'Component library'));
  const csv = await member.file('/api/insights/export?metric=workload&team=studio&segment=label');
  assert.match(await csv.text(), /"Breakdown","Report total"/);
});

test('cycle availability reports working hours with permission, private dates, and stale-write guards', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const other = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Availability', password });
  for (const [account, name] of [[member, 'Planner'], [other, 'Teammate']]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST', { email: name.toLowerCase() + '@example.test', role: 'member', team_ids: ['studio'] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name, password });
  }
  const { viewer } = await member.request('/api/workspace');
  const { id } = await owner.request('/api/cycles', 'POST', {
    name: 'Capacity planning', team_id: 'studio', start_date: '2090-04-03', end_date: '2090-04-16',
  }, 201);
  const read = async actor => (await actor.request('/api/insights/capacity?cycle=' + id)).availability;
  const path = '/api/cycles/' + id + '/availability/' + viewer;
  const entry = { version: 0, workingDays: [1, 2, 3, 4, 5], dailyMinutes: 450, daysOff: ['2090-04-03', '2090-04-10'] };
  assert.equal((await read(member)).configured, 0);
  await other.request(path, 'PATCH', entry, 403);
  await member.request(path, 'PATCH', { ...entry, daysOff: ['2090-04-17'] }, 400);
  assert.deepEqual(await member.request(path, 'PATCH', entry), { version: 1 });
  await member.request(path, 'PATCH', entry, 409);
  const { people, configured, availableMinutes } = await read(member);
  const count = entry.daysOff.filter(day => entry.workingDays.includes(new Date(day).getUTCDay() || 7)).length;
  assert.equal(configured, 1);
  assert.equal(availableMinutes, (10 - count) * 450);
  assert.deepEqual(people.find(person => person.id === viewer).daysOff, entry.daysOff);
  const publicEntry = (await read(other)).people.find(person => person.id === viewer);
  assert.equal(publicEntry.canEdit, false);
  assert.equal(Object.hasOwn(publicEntry, 'daysOff'), false);
  assert.equal(publicEntry.availableMinutes, availableMinutes);
  await owner.request(path, 'PATCH', { version: 1, workingDays: [], dailyMinutes: 0, daysOff: [] });
  assert.equal((await read(member)).configured, 1);
  assert.equal((await read(member)).availableMinutes, 0);
  const csv = await other.file('/api/insights/capacity/export?cycle=' + id);
  assert.match(await csv.text(), /"Availability","Planner"/);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  await member.request(path, 'PATCH', { ...entry, version: 2 }, 404);
  await member.request('/api/insights/capacity?cycle=' + id, 'GET', undefined, 404);
});

test('workspace identity changes preserve the workspace ID and enforce owner access and versioned writes', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Initial Space', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const path = '/api/settings/identity';
  const current = (await owner.request('/api/workspace')).workspace;
  assert.deepEqual(current, { id: 1, name: 'Initial Space', badge: null, identity_version: 0 });
  await member.request(path, 'PATCH', { name: 'Invalid rename', version: 0 }, 403);
  await owner.request(path, 'PATCH', { name: '  ', version: 0 }, 400);
  await owner.request(path, 'PATCH', { name: 'Changed', version: 0, badge: '<!>' }, 400);
  const result = await owner.request(path, 'PATCH', { name: '  Delivery & Planning  ', version: 0, badge: 'ｄ２' });
  assert.deepEqual(result, { id: current.id, name: 'Delivery & Planning', badge: 'D2', identity_version: 1 });
  assert.deepEqual((await member.request('/api/workspace')).workspace, result);
  await owner.request(path, 'PATCH', { name: 'Stale name', version: 0 }, 409);
  assert.deepEqual(await owner.request(path, 'PATCH', { name: result.name, version: 1, badge: 'D2' }), result);
  const reset = await owner.request(path, 'PATCH', { name: result.name, version: 1, badge: '' });
  assert.equal(reset.identity_version, 2);
  assert.equal(reset.badge, null);
});

test('workspace role changes review access and assignments and apply to existing sessions', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Role testing', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const original = await member.request('/api/workspace');
  const id = original.viewer;
  const path = '/api/settings/members/' + id + '/role';
  const preview = role => owner.request(path + '/preview', 'POST', role);
  const assign = (team_id, title) => owner.request('/api/issues', 'POST', { team_id, title, assignee_id: id }, 201);
  const studio = await assign('studio', 'Keep explicit team access');
  const platform = await assign('platform', 'Clear assignment after access changes');
  const request = { role: 'guest', version: 0 };
  await member.request(path + '/preview', 'POST', request, 403);
  await owner.request('/api/settings/members/mira/role/preview', 'POST', request, 409);
  await owner.request(path + '/preview', 'POST', { ...request, role: 'owner' }, 400);
  const reviewed = await preview(request);
  assert.deepEqual(reviewed, { lost: [{ id: 'platform', name: 'Platform' }], gained: [], issues: 1 });
  const fresh = await assign('platform', 'New assignment after review');
  await owner.request(path, 'PATCH', { ...request, reviewed }, 409);
  assert.equal((await member.request('/api/workspace')).role, 'member');

  const nextReview = await preview(request);
  assert.deepEqual(await owner.request(path, 'PATCH', { ...request, reviewed: nextReview }), { role: 'guest', role_version: 1 });
  const limited = await member.request('/api/workspace');
  assert.equal(limited.role, 'guest');
  assert.deepEqual(limited.teams.map(team => team.id), ['studio']);
  assert.equal(limited.issues.find(issue => issue.id === studio.id).assignee_id, id);
  assert.ok(limited.issues.every(issue => ![platform.id, fresh.id].includes(issue.id)));
  const full = await owner.request('/api/workspace');
  assert.ok([platform.id, fresh.id].every(issueId => full.issues.find(issue => issue.id === issueId).assignee_id === null));
  assert.equal(full.activity.filter(item => item.body.includes('after a workspace role change')).length, 2);
  await owner.request(path, 'PATCH', { ...request, reviewed: nextReview }, 409);

  const promote = { role: 'member', version: 1 };
  const regained = await preview(promote);
  assert.deepEqual(regained.gained, [{ id: 'platform', name: 'Platform' }]);
  await owner.request(path, 'PATCH', { ...promote, reviewed: regained });
  const restored = await member.request('/api/workspace');
  assert.equal(restored.role, 'member');
  assert.ok(restored.issues.some(issue => issue.id === platform.id && issue.assignee_id === null));
});

test('member deactivation revokes sessions and sign-in while retaining history and explicit team access for reactivation', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Account access', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const { viewer } = await member.request('/api/workspace');
  const signIn = (code = 200) => member.request('/api/sign-in', 'POST', { email: 'member@example.test', password }, code);
  const path = '/api/settings/members/' + viewer + '/access';
  const input = { version: 0, deactivated: true };
  const issue = await member.request('/api/issues', 'POST', { title: 'Historical work', team_id: 'studio', assignee_id: viewer }, 201);
  await member.request('/api/issues/' + issue.id + '/activity', 'POST', { body: 'Historical comment by the member' }, 201);
  const archived = await owner.request('/api/issues', 'POST', { title: 'Archived work', team_id: 'studio', assignee_id: viewer }, 201);
  await owner.request('/api/issues/' + archived.id + '/archive', 'PATCH', { archived: true });
  await member.request(path + '/preview', 'POST', input, 403);
  await owner.request('/api/settings/members/mira/access/preview', 'POST', input, 409);
  const reviewed = await owner.request(path + '/preview', 'POST', input);
  assert.equal(reviewed.issues, 1);
  await owner.request(path, 'PATCH', { ...input, reviewed: { issues: 0 } }, 409);
  const result = await owner.request(path, 'PATCH', { ...input, reviewed });
  assert.ok(result.deactivated_at);
  assert.equal(result.role_version, 1);
  await member.request('/api/workspace', 'GET', undefined, 401);
  await signIn(401);
  const data = await owner.request('/api/workspace');
  assert.equal(data.issues.find(item => item.id === issue.id).assignee_id, null);
  assert.ok(data.activity.some(item => item.actor_id === viewer && item.body === 'Historical comment by the member'));
  assert.ok(!data.assignable.studio.includes(viewer));
  assert.ok(!data.mentionable.studio.includes(viewer));
  const restoredIssue = await owner.request('/api/issues/' + archived.id + '/archive', 'PATCH', { archived: false });
  assert.equal(restoredIssue.assignee_id, null);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });

  const restored = { version: 1, deactivated: false };
  await owner.request(path, 'PATCH', { ...restored, reviewed: await owner.request(path + '/preview', 'POST', restored) });
  await member.request('/api/workspace', 'GET', undefined, 401);
  await signIn();
  const state = await member.request('/api/workspace');
  assert.ok(state.teams.some(team => team.id === 'studio' && team.is_team_member));
  assert.equal(state.issues.find(item => item.id === issue.id).assignee_id, null);
});

test('workspace audit records committed changes and paginates owner-only results', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Auditor', workspace: 'Initial identity', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Review target', password });
  const { viewer } = await member.request('/api/workspace');
  const audit = '/api/settings/audit';
  const memberPath = '/api/settings/members/' + viewer;
  const change = async (name, input) => {
    const path = memberPath + '/' + name;
    const reviewed = await owner.request(path + '/preview', 'POST', input);
    return owner.request(path, 'PATCH', { ...input, reviewed });
  };
  await member.request(audit, 'GET', undefined, 403);
  const initialEvents = (await owner.request(audit)).events;
  assert.deepEqual(initialEvents.map(event => event.action), ['invitation_accepted', 'invitation_created']);
  await owner.request('/api/settings/identity', 'PATCH', { name: 'Initial identity', version: 0 });
  await owner.request('/api/settings/identity', 'PATCH', { name: 'Failed write', version: -1 }, 409);
  assert.deepEqual((await owner.request(audit)).events, initialEvents);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  await change('role', { role: 'guest', version: 0 });
  await change('access', { deactivated: true, version: 1 });
  await change('access', { deactivated: false, version: 2 });
  const filtered = (await owner.request(audit + '?q=Review%20target')).events;
  assert.deepEqual(filtered.map(event => event.action), ['member_reactivated', 'member_deactivated', 'member_role', 'invitation_accepted']);
  assert.ok(filtered.slice(0, 3).every(event => event.actor_name === 'Auditor' && event.occurred_at));
  assert.equal((await owner.request(audit + '?action=team_access')).events.length, 1);
  for (let version = 0; version < 25; version++) {
    await owner.request('/api/settings/identity', 'PATCH', { name: 'Identity ' + version, version });
  }
  const first = await owner.request(audit);
  assert.equal(first.events.length, 25);
  assert.equal(first.events[0].target_name, 'Identity 24');
  const second = await owner.request(audit + '?before=' + first.next);
  assert.deepEqual(second.events.map(event => event.action), ['member_reactivated', 'member_deactivated', 'member_role', 'team_access',
    'invitation_accepted', 'invitation_created']);
  assert.equal(second.next, null);
  await owner.request(audit + '?before=-1', 'GET', undefined, 400);
  await owner.request(audit + '?action=unknown', 'GET', undefined, 400);
});

test('audit records invitation state changes and team hierarchy moves without exposing invitation tokens', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Audited invites', password });
  const invitePath = '/api/settings/invitations';
  const invite = (email, teams = ['studio']) => owner.request(invitePath, 'POST', { email, role: 'guest', team_ids: teams }, 201);
  const first = await invite('guest@example.test');
  const replacement = await invite('guest@example.test', ['platform']);
  await guest.request('/api/invitations/accept', 'POST', { token: first.token, name: 'Guest', password }, 404);
  await guest.request('/api/invitations/accept', 'POST', { token: replacement.token, name: 'Guest', password });
  await guest.request('/api/invitations/accept', 'POST', { token: replacement.token, name: 'Guest', password }, 404);
  const withdrawn = await invite('withdrawn@example.test');
  await owner.request(invitePath + '/' + withdrawn.id, 'DELETE', {});
  await owner.request(invitePath + '/' + withdrawn.id, 'DELETE', {}, 404);
  const hierarchy = '/api/settings/teams/studio/hierarchy';
  await owner.request(hierarchy, 'PATCH', { parent_id: 'platform', if_parent_id: null });
  await owner.request(hierarchy, 'PATCH', { parent_id: 'platform', if_parent_id: 'platform' });
  await owner.request(hierarchy, 'PATCH', { parent_id: null, if_parent_id: null }, 409);
  await owner.request(hierarchy, 'PATCH', { parent_id: null, if_parent_id: 'platform' });

  const { events } = await owner.request('/api/settings/audit');
  assert.deepEqual(events.map(event => event.action), ['team_hierarchy', 'team_hierarchy', 'invitation_revoked', 'invitation_created',
    'invitation_accepted', 'invitation_replaced', 'invitation_created']);
  assert.match(events[0].detail, /from “Platform” to “No parent”/);
  assert.equal(events[4].actor_name, 'Guest');
  assert.equal(events[4].target_name, 'Guest');
  assert.equal(events[2].target_name, 'withdrawn@example.test');
  const exported = JSON.stringify(events);
  for (const { token } of [first, replacement, withdrawn]) assert.ok(!exported.includes(token));
});

test('owners can create teams with a usable workflow and edit details without changing issue identifiers', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const guest = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Team setup', password });
  for (const [account, role] of [[guest, 'guest'], [member, 'member']]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST', { email: role + '@example.test', role, team_ids: ['studio'] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name: role, password });
  }
  const guestId = (await guest.request('/api/workspace')).viewer;
  const path = '/api/settings/teams';
  const body = { name: 'Field Research', code: 'res2', description: 'Research projects', color: 'green', visibility: 'private', parent_id: null, member_ids: [guestId] };
  await member.request(path, 'POST', body, 403);
  await owner.request(path, 'POST', { ...body, code: 'PRD' }, 409);
  await owner.request(path, 'POST', { ...body, code: '_NO' }, 400);
  await owner.request(path, 'POST', { ...body, member_ids: ['missing'] }, 400);
  const team = await owner.request(path, 'POST', body, 201);
  assert.equal(team.code, 'RES2');
  const guestView = await guest.request('/api/workspace');
  assert.ok(guestView.teams.some(item => item.id === team.id && item.is_team_member && item.description === body.description));
  assert.ok((await member.request('/api/workspace')).teams.every(item => item.id !== team.id));
  await owner.request(path, 'POST', { ...body, name: 'field research', code: 'RES3' }, 409);
  await owner.request(path, 'POST', { ...body, name: 'Child', code: 'CHD', parent_id: team.id, visibility: 'workspace' }, 409);
  const child = await owner.request(path, 'POST', { ...body, name: 'Child', code: 'CHD', parent_id: team.id, member_ids: [] }, 201);
  assert.equal(child.parent_id, team.id);
  assert.ok((await guest.request('/api/workspace')).teams.every(item => item.id !== child.id));

  const createIssue = () => owner.request('/api/issues', 'POST', { title: 'A finding', team_id: team.id }, 201);
  const issue = await createIssue();
  assert.equal(issue.identifier, 'RES2-1');
  assert.equal(issue.status_id, team.id + '-backlog');
  const details = path + '/' + team.id + '/details';
  await guest.request(details, 'PATCH', { name: 'Unauthorized', version: 0 }, 403);
  const changed = await owner.request(details, 'PATCH', { name: 'Field Studies', description: 'Updated description', color: 'gold', version: 0 });
  assert.equal(changed.details_version, 1);
  await owner.request(details, 'PATCH', { name: 'Stale', version: 0 }, 409);
  const updated = await guest.request('/api/workspace');
  assert.equal(updated.teams.find(item => item.id === team.id).name, 'Field Studies');
  assert.equal(updated.issues.find(item => item.id === issue.id).identifier, 'RES2-1');
  assert.equal((await createIssue()).identifier, 'RES2-2');
  const audit = await owner.request('/api/settings/audit?action=team_created');
  assert.deepEqual(audit.events.map(item => item.target_name), ['Child', 'Field Research']);
});

test('team access reviews report affected people and guard against changes to issue assignments', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Team access', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST',
    { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const { viewer } = await member.request('/api/workspace');
  const team = await owner.request('/api/settings/teams', 'POST', { name: 'Field Testing', code: 'FT',
    visibility: 'workspace', member_ids: [viewer] }, 201);
  const path = '/api/settings/teams/' + team.id;
  const next = { visibility: 'private', member_ids: [] };
  const create = (title, assignee_id) => owner.request('/api/issues', 'POST', { team_id: team.id, title, assignee_id }, 201);
  const first = await create('Assigned work', viewer);
  const second = await create('Unassigned work', null);
  await member.request(path + '/access/preview', 'POST', next, 403);
  const impact = await owner.request(path + '/access/preview', 'POST', next);
  assert.deepEqual(impact.lost, [{ id: viewer, name: 'Member' }]);
  assert.deepEqual(impact.gained, []);
  assert.equal(impact.issues, 1);
  assert.equal(impact.removed, 1);
  assert.ok((await member.request('/api/workspace')).issues.some(issue => issue.id === first.id && issue.assignee_id === viewer));
  await owner.request('/api/issues/' + first.id, 'PATCH', { assignee_id: null });
  await owner.request('/api/issues/' + second.id, 'PATCH', { assignee_id: viewer });
  await owner.request(path, 'PATCH', { ...next, reviewed: impact.revision }, 409);
  const refreshed = await owner.request(path + '/access/preview', 'POST', next);
  assert.equal(refreshed.issues, 1);
  assert.notEqual(refreshed.revision, impact.revision);
  await owner.request(path, 'PATCH', { ...next, reviewed: refreshed.revision });
  assert.ok(!(await member.request('/api/workspace')).teams.some(item => item.id === team.id));
  assert.equal((await owner.request('/api/workspace')).issues.find(issue => issue.id === second.id).assignee_id, null);
  const reopen = { visibility: 'workspace', member_ids: [] };
  const reopening = await owner.request(path + '/access/preview', 'POST', reopen);
  assert.deepEqual(reopening.gained, [{ id: viewer, name: 'Member' }]);
  await owner.request(path, 'PATCH', { ...reopen, reviewed: reopening.revision });
  assert.ok((await member.request('/api/workspace')).teams.some(item => item.id === team.id));
  assert.equal((await owner.request('/api/settings/audit?action=team_access')).events.length, 2);
});

test('retiring teams preserves scoped history and blocks new work until restoration', { timeout: 25_000 }, async t => {
  let database;
  const address = await startServer(t, file => { database = file; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Retirement', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST',
    { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const createTeam = (name, code, parent_id) => owner.request('/api/settings/teams', 'POST',
    { name, code, visibility: 'workspace', parent_id }, 201);
  const parent = await createTeam('Research', 'RES', null);
  const child = await createTeam('Research Operations', 'OPS', parent.id);
  const path = team => '/api/settings/teams/' + team.id + '/retirement';
  const preview = (team, retired = true) => owner.request(path(team) + '/preview', 'POST', { retired });
  const change = (team, reviewed, retired = true, status = 200) => owner.request(path(team), 'PATCH', { retired, reviewed }, status);
  const newIssue = (actor, team, status = 201) => actor.request('/api/issues', 'POST', { team_id: team.id, title: 'Historical work' }, status);
  await member.request(path(child) + '/preview', 'POST', { retired: true }, 403);
  const parentReview = await preview(parent);
  assert.deepEqual(parentReview.activeChildren, [{ id: child.id, name: child.name }]);
  await change(parent, parentReview, true, 409);
  const blank = await preview(child);
  const issue = await newIssue(member, child);
  const project = await owner.request('/api/projects', 'POST', { name: 'Research archive', team_ids: [child.id] }, 201);
  const shared = await owner.request('/api/projects', 'POST', { name: 'Shared history', team_ids: [child.id, 'studio'] }, 201);
  const cycle = await owner.request('/api/cycles', 'POST', { name: 'First cycle', team_id: child.id,
    start_date: '2026-01-01', end_date: '2026-01-14' }, 201);
  await owner.request('/api/settings/teams/' + child.id + '/rollover', 'PATCH', {
    enabled: true, schedule: { duration_weeks: 1, cooldown_weeks: 0, upcoming_count: 2 },
  });
  await change(child, blank, true, 409);
  const childReview = await preview(child);
  assert.equal(childReview.openIssues, 1);
  const { retired_at } = await change(child, childReview);
  assert.ok(retired_at);
  const history = await member.request('/api/workspace');
  assert.equal(history.teams.find(item => item.id === child.id).retired_at, retired_at);
  assert.ok(history.issues.some(item => item.id === issue.id));
  assert.equal(history.projects.find(item => item.id === project.id).can_edit, false);
  assert.equal(history.projects.find(item => item.id === shared.id).can_edit, true);
  assert.ok(history.cycles.some(item => item.id === cycle.id));
  const worker = spawnSync(process.execPath, ['--input-type=module', '--eval',
    `import { generateCycles } from './planning.mjs';
    console.log(JSON.stringify(generateCycles(Date.now() + 21 * 86_400_000)));`], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: database }, encoding: 'utf8',
  });
  assert.equal(worker.status, 0, worker.stderr);
  assert.ok(!JSON.parse(worker.stdout).includes(child.id));
  const afterWorker = await owner.request('/api/workspace');
  assert.equal(afterWorker.cycles.filter(item => item.team_id === child.id).length, history.cycles.filter(item => item.team_id === child.id).length);
  await newIssue(owner, child, 409);
  await member.request('/api/issues/' + issue.id, 'PATCH', { title: 'Edited' }, 409);
  await owner.request('/api/issues/' + issue.id + '/activity', 'POST', { body: 'Comment' }, 409);
  await owner.request('/api/issues/' + issue.id + '/archive', 'PATCH', { archived: true }, 409);
  await owner.request('/api/projects', 'POST', { name: 'New work', team_ids: [child.id] }, 409);
  await owner.request('/api/projects/' + shared.id, 'PATCH', { name: 'Active project', team_ids: [child.id, 'studio'] });
  await owner.request('/api/cycles/' + cycle.id + '/archive', 'PATCH', { archived: true, version: 0 }, 409);
  await owner.request('/api/settings/teams/' + child.id + '/details', 'PATCH', { name: 'Changed', version: 0 }, 409);
  await change(parent, await preview(parent));
  const restoreBlocked = await preview(child, false);
  assert.equal(restoreBlocked.parent, parent.name);
  await change(child, restoreBlocked, false, 409);
  await change(parent, await preview(parent, false), false);
  await change(child, await preview(child, false), false);
  assert.equal((await newIssue(member, child)).identifier, 'OPS-2');
  const audit = await owner.request('/api/settings/audit?action=team_retired');
  assert.deepEqual(audit.events.map(event => event.target_name), [parent.name, child.name]);
});

test('retiring a team can transfer its open issues atomically after reviewing access and linked work', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Transfer', password });
  for (const [account, role] of [[member, 'member'], [guest, 'guest']]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST',
      { email: role + '@example.test', role, team_ids: ['platform'] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name: role, password });
  }
  const { viewer } = await guest.request('/api/workspace');
  const source = await owner.request('/api/settings/teams', 'POST',
    { name: 'Private Research', code: 'SEC', visibility: 'private', member_ids: [viewer] }, 201);
  const { id: project } = await owner.request('/api/projects', 'POST', { name: 'Old project', team_ids: [source.id] }, 201);
  const create = (title, status, properties = {}) => owner.request('/api/issues', 'POST',
    { title, team_id: source.id, status_id: source.id + '-' + status, ...properties }, 201);
  const first = await create('Move this', 'progress', { project_id: project, assignee_id: viewer });
  const completed = await create('Completed history', 'done');
  const archived = await create('Archived history', 'backlog');
  await owner.request('/api/issues/' + archived.id + '/archive', 'PATCH', { archived: true });
  const path = '/api/settings/teams/' + source.id + '/retirement';
  const body = { retired: true, destination_id: 'studio' };
  await owner.request(path + '/preview', 'POST', { ...body, destination_id: source.id }, 400);
  const initial = await owner.request(path + '/preview', 'POST', body);
  assert.equal(initial.openIssues, 1);
  assert.equal(initial.transfer.destination.id, 'studio');
  assert.equal(initial.transfer.gained, 1);
  assert.equal(initial.transfer.lost, 1);
  assert.equal(initial.transfer.projects, 1);
  assert.equal(initial.transfer.assignees, 1);
  assert.ok(!(await member.request('/api/workspace')).issues.some(item => item.id === first.id));

  await owner.request('/api/issues/' + first.id, 'PATCH', { title: 'Edited since review' });
  await owner.request(path, 'PATCH', { ...body, reviewed: initial }, 409);
  const preview = await owner.request(path + '/preview', 'POST', body);
  assert.equal(preview.openIssues, initial.openIssues);
  assert.notEqual(preview.transfer.revision, initial.transfer.revision);
  await owner.request(path, 'PATCH', { ...body, destination_id: 'platform', reviewed: preview }, 409);
  const before = await guest.request('/api/workspace');
  assert.equal(before.teams.find(item => item.id === source.id).retired_at, null);
  assert.ok(before.issues.some(item => item.id === first.id && item.team_id === source.id));
  const result = await owner.request(path, 'PATCH', { ...body, reviewed: preview });
  assert.equal(result.moved, 1);
  assert.equal(result.destination_id, 'studio');
  const moved = (await member.request('/api/workspace')).issues.find(item => item.id === first.id);
  assert.equal(moved.team_id, 'studio');
  assert.match(moved.identifier, /^PRD-/);
  assert.equal(moved.project_id, null);
  assert.equal(moved.assignee_id, null);
  const after = await guest.request('/api/workspace');
  assert.ok(!after.issues.some(item => item.id === first.id));
  for (const item of [completed, archived]) assert.ok(after.issues.some(issue => issue.id === item.id && issue.team_id === source.id));
  assert.ok((await owner.request('/api/workspace')).issueAliases.some(item => item.identifier === first.identifier && item.issue_id === first.id));
  const audit = await owner.request('/api/settings/audit?action=team_retired');
  assert.equal(audit.events.length, 1);
  assert.match(audit.events[0].detail, /Open issues moved to “Product Studio”/);
});

test('team owners can manage their own team with reviewed access and lose the role on workspace demotion', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const delegate = client(address);
  const peer = client(address);
  const guest = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Delegation', password });
  const onboard = async (account, name, role = 'member') => {
    const { token } = await owner.request('/api/settings/invitations', 'POST',
      { email: name.toLowerCase() + '@example.test', role, team_ids: ['studio'] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name, password });
    return (await account.request('/api/workspace')).viewer;
  };
  const delegateId = await onboard(delegate, 'Delegate');
  const peerId = await onboard(peer, 'Peer');
  const guestId = await onboard(guest, 'Guest', 'guest');
  const ownerId = (await owner.request('/api/workspace')).viewer;
  const team = await owner.request('/api/settings/teams', 'POST', { name: 'Field Office', code: 'FOD',
    color: 'blue', visibility: 'private', member_ids: [delegateId, guestId] }, 201);
  const path = '/api/team-settings/' + team.id;
  const grant = { owner: true, if_owner: false };
  await delegate.request(path, 'GET', undefined, 403);
  await owner.request(path + '/owners/' + guestId, 'PATCH', grant, 409);
  await owner.request(path + '/owners/' + peerId, 'PATCH', grant, 409);
  await owner.request(path + '/owners/' + delegateId, 'PATCH', grant);
  await owner.request(path + '/owners/' + delegateId, 'PATCH', grant, 409);
  const opened = await delegate.request(path);
  assert.ok(opened.people.find(person => person.id === delegateId).is_team_owner);
  assert.ok(opened.people.every(person => !Object.hasOwn(person, 'email')));
  await delegate.request('/api/team-settings/studio', 'GET', undefined, 403);
  await delegate.request('/api/settings', 'GET', undefined, 403);
  await delegate.request(path + '/owners/' + peerId, 'PATCH', grant, 403);
  await delegate.request(path + '/details', 'PATCH', { name: 'Research Office', color: 'green', version: opened.team.details_version });
  assert.equal((await guest.request('/api/workspace')).teams.find(item => item.id === team.id).name, 'Research Office');

  const changes = { visibility: 'private', member_ids: [ownerId, delegateId, peerId] };
  await delegate.request(path + '/access/preview', 'POST', { ...changes, visibility: 'workspace' }, 403);
  await delegate.request(path + '/access/preview', 'POST', { ...changes, member_ids: [delegateId, peerId] }, 403);
  await delegate.request(path + '/access', 'PATCH', changes, 409);
  const impact = await delegate.request(path + '/access/preview', 'POST', changes);
  assert.deepEqual(impact.gained, [{ id: peerId, name: 'Peer' }]);
  assert.deepEqual(impact.lost, [{ id: guestId, name: 'Guest' }]);
  await delegate.request(path + '/access', 'PATCH', { ...changes, reviewed: impact.revision });
  await guest.request(path, 'GET', undefined, 403);
  await owner.request(path + '/owners/' + peerId, 'PATCH', grant);
  await delegate.request(path + '/access/preview', 'POST', { ...changes, member_ids: [ownerId, delegateId] }, 403);

  const memberRole = '/api/settings/members/' + delegateId + '/role';
  const demote = { role: 'guest', version: 0 };
  const review = await owner.request(memberRole + '/preview', 'POST', demote);
  assert.deepEqual(review.ownerships, [{ id: team.id, name: 'Research Office' }]);
  await owner.request(memberRole, 'PATCH', { ...demote, reviewed: review });
  await delegate.request(path, 'GET', undefined, 403);
  const memberView = await delegate.request('/api/workspace');
  assert.ok(memberView.teams.some(item => item.id === team.id && !item.can_manage_team));
  assert.ok(memberView.teamMembers.some(item => item.team_id === team.id && item.person_id === delegateId && !item.is_team_owner));
  assert.ok((await peer.request('/api/workspace')).teams.some(item => item.id === team.id && item.can_manage_team));
  const memberAccess = '/api/settings/members/' + peerId + '/access';
  const deactivate = { deactivated: true, version: 0 };
  const peerReview = await owner.request(memberAccess + '/preview', 'POST', deactivate);
  assert.deepEqual(peerReview.ownerships, [{ id: team.id, name: 'Research Office' }]);
  await owner.request(memberAccess, 'PATCH', { ...deactivate, reviewed: peerReview });
  await peer.request(path, 'GET', undefined, 401);
  const reactivate = { deactivated: false, version: 1 };
  const reactivationReview = await owner.request(memberAccess + '/preview', 'POST', reactivate);
  await owner.request(memberAccess, 'PATCH', { ...reactivate, reviewed: reactivationReview });
  await peer.request('/api/sign-in', 'POST', { email: 'peer@example.test', password });
  assert.ok((await peer.request('/api/workspace')).teams.some(item => item.id === team.id && !item.can_manage_team));
  assert.equal((await owner.request('/api/settings/audit?action=team_owner')).events.length, 2);
});

test('deleted teams can be recovered and expire without removing a shared project or surviving issues', { timeout: 25_000 }, async t => {
  let database;
  const address = await startServer(t, file => { database = file; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Team recovery', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST',
    { email: 'member@example.test', role: 'member', team_ids: ['platform'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const team = 'studio';
  const path = '/api/settings/teams/' + team + '/deletion';
  const body = { deleted: true, confirmation: 'PRD' };
  const shared = await owner.request('/api/projects', 'POST', { name: 'Shared project', team_ids: [team, 'platform'] }, 201);
  const privateProject = await owner.request('/api/projects', 'POST', { name: 'Source project', team_ids: [team] }, 201);
  const document = await owner.request('/api/documents', 'POST', { title: 'Team research', body: 'Retained during recovery',
    scope_kind: 'team', scope_id: team, audience: 'scope' }, 201);
  const guest = client(address);
  const invitation = await owner.request('/api/settings/invitations', 'POST',
    { email: 'guest@example.test', role: 'guest', team_ids: [team] }, 201);
  const gone = await owner.request('/api/issues', 'POST', { team_id: team, title: 'Work in recovery', project_id: privateProject.id }, 201);
  const surviving = await owner.request('/api/issues', 'POST', { team_id: 'platform', title: 'Surviving work', project_id: shared.id }, 201);
  await owner.request('/api/issues/' + surviving.id, 'PATCH', { parent_id: gone.id }, 400);
  const sql = new DatabaseSync(database);
  sql.prepare('UPDATE issues SET parent_id = ? WHERE id = ?').run(gone.id, surviving.id);
  sql.close();
  await member.request('/api/settings/deleted-teams', 'GET', undefined, 403);
  await member.request(path + '/preview', 'POST', body, 403);
  const impact = await owner.request(path + '/preview', 'POST', body);
  assert.ok(impact.issues > 0);
  assert.ok(impact.projects > 0);
  assert.ok(impact.sharedProjects >= 1);
  const child = await owner.request('/api/settings/teams', 'POST', { name: 'Child', code: 'CLD', visibility: 'workspace', parent_id: team }, 201);
  await owner.request(path, 'PATCH', { ...body, reviewed: impact }, 409);
  await owner.request('/api/settings/teams/' + child.id + '/hierarchy', 'PATCH', { parent_id: null, if_parent_id: team });
  const ready = await owner.request(path + '/preview', 'POST', body);
  await owner.request(path, 'PATCH', { ...body, confirmation: 'confirm', reviewed: ready }, 400);
  await owner.request(path, 'PATCH', { ...body, reviewed: ready });
  const listing = await owner.request('/api/settings/deleted-teams');
  assert.equal(listing.teams.length, 1);
  assert.equal(listing.teams[0].recover_until - listing.teams[0].deleted_at, 30 * 86_400_000);
  const hidden = await member.request('/api/workspace');
  assert.ok(!hidden.teams.some(item => item.id === team));
  assert.ok(!hidden.issues.some(item => item.id === gone.id));
  assert.ok(!hidden.projects.some(item => item.id === privateProject.id));
  assert.ok(hidden.projects.some(item => item.id === shared.id && item.can_edit));
  await member.request('/api/documents/' + document.id, 'GET', undefined, 404);
  await guest.request('/api/invitations/accept', 'POST', { token: invitation.token, name: 'Guest', password }, 404);
  await member.request('/api/issues/' + gone.id, 'PATCH', { title: 'Hidden work' }, 404);
  await member.request('/api/projects/' + shared.id, 'PATCH', { name: 'Edited shared project', team_ids: ['platform'] });
  const recover = { deleted: false };
  const recovery = await owner.request(path + '/preview', 'POST', recover);
  await owner.request(path, 'PATCH', { ...recover, reviewed: recovery });
  const recovered = await member.request('/api/workspace');
  assert.ok(recovered.issues.some(item => item.id === gone.id));
  assert.ok(recovered.projectTeams.some(item => item.team_id === team && item.project_id === shared.id));
  await member.request('/api/documents/' + document.id);
  await guest.request('/api/invitations/accept', 'POST', { token: invitation.token, name: 'Guest', password });
  const restored = await owner.request(path + '/preview', 'POST', body);
  await owner.request(path, 'PATCH', { ...body, reviewed: restored });

  const worker = spawnSync(process.execPath, ['--input-type=module', '--eval',
    `import assert from 'node:assert/strict';
    import { all } from './db.mjs';
    import { purgeDeletedTeams } from './team-deletion.mjs';
    assert.deepEqual(purgeDeletedTeams(Date.now() + 29 * 86_400_000), []);
    assert.ok(purgeDeletedTeams(Date.now() + 31 * 86_400_000).includes('studio'));
    assert.deepEqual(purgeDeletedTeams(Date.now() + 31 * 86_400_000), []);
    assert.deepEqual(all("SELECT id FROM documents WHERE scope_kind = 'team' AND scope_id = 'studio'"), []);
    assert.deepEqual(all('PRAGMA foreign_key_check'), []);`], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, RELAY_DB: database }, encoding: 'utf8',
  });
  assert.equal(worker.status, 0, worker.stderr);
  assert.deepEqual((await owner.request('/api/settings/deleted-teams')).teams, []);
  const found = await member.request('/api/workspace');
  assert.ok(found.projects.some(item => item.id === shared.id && item.name === 'Edited shared project'));
  assert.ok(found.issues.some(item => item.id === surviving.id && item.parent_id === null));
  await owner.request(path + '/preview', 'POST', recover, 404);
});

test('team default issue views enforce sharing and fall back when a view becomes unavailable', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const other = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Team defaults', password });
  for (const [account, name] of [[member, 'Member'], [other, 'Other']]) {
    const { token } = await owner.request('/api/settings/invitations', 'POST',
      { email: name.toLowerCase() + '@example.test', role: 'member', team_ids: ['studio'] }, 201);
    await account.request('/api/invitations/accept', 'POST', { token, name, password });
  }
  const { viewer } = await member.request('/api/workspace');
  const team = await owner.request('/api/settings/teams', 'POST', { name: 'Planning', code: 'PLN',
    visibility: 'workspace', member_ids: [viewer] }, 201);
  const root = '/api/team-settings/' + team.id;
  const path = root + '/default-view';
  const createView = (name, visibility, scope = 'team/' + team.id, extra = {}) => owner.request('/api/views', 'POST', {
    name, visibility, config: { scope, tab: 'active', layout: 'board', filters: { priority: 'high' } }, ...extra,
  }, 201);
  const selected = await createView('Team priorities', 'team', undefined, { share_team_id: team.id });
  const privateView = await createView('Private priorities', 'private');
  const wrongScope = await createView('Workspace priorities', 'workspace', 'issues');
  const body = { view_id: selected.id, tab: 'backlog', layout: 'list', version: 0 };
  await member.request(path, 'PATCH', body, 403);
  await owner.request(path, 'PATCH', { ...body, view_id: privateView.id }, 409);
  await owner.request(path, 'PATCH', { ...body, view_id: wrongScope.id }, 409);
  await owner.request(root + '/owners/' + viewer, 'PATCH', { owner: true, if_owner: false });
  const choices = await member.request(root);
  assert.deepEqual(choices.views, [{ id: selected.id, name: 'Team priorities' }]);
  const saved = await member.request(path, 'PATCH', body);
  assert.equal(saved.version, 1);
  await owner.request(path, 'PATCH', body, 409);
  const defaults = async account => (await account.request('/api/workspace')).teamIssueDefaults.find(preference => preference.team_id === team.id);
  assert.equal((await defaults(member)).view_id, selected.id);
  assert.deepEqual(await defaults(other), { team_id: team.id, view_id: null, tab: 'backlog', layout: 'list' });
  await owner.request('/api/views/' + selected.id, 'PATCH', { visibility: 'private', version: selected.version });
  assert.equal((await defaults(member)).view_id, null);
  const changed = await owner.request(root);
  assert.equal(changed.defaultView.version, 2);
  const replacement = await createView('Shared priorities', 'workspace');
  await member.request(path, 'PATCH', { ...body, view_id: replacement.id, version: changed.defaultView.version });
  assert.equal((await defaults(other)).view_id, replacement.id);
  await owner.request('/api/views/' + replacement.id, 'DELETE', { version: replacement.version });
  assert.equal((await defaults(other)).view_id, null);
  assert.equal((await owner.request(root)).defaultView.version, 4);
  assert.equal((await owner.request('/api/settings/audit?action=team_default_view')).events.length, 2);
});

test('saved issue boards retain swimlanes and stale cross-lane moves leave both properties intact', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Board planning', password });
  const config = { scope: 'team/studio', layout: 'board', tab: 'all', filters: { group: 'status', swimlane: 'priority' } };
  const view = await owner.request('/api/views', 'POST', { name: 'Priority lanes', config }, 201);
  await owner.request('/api/views', 'POST', { name: 'Invalid lanes', config: { ...config, filters: { swimlane: 'milestone' } } }, 400);
  const saved = (await owner.request('/api/workspace')).views.find(item => item.id === view.id);
  assert.deepEqual(saved.config, config);
  let issue = await owner.request('/api/issues', 'POST', {
    team_id: 'studio', title: 'Cross-lane work', priority: 4, status_id: 'studio-todo',
  }, 201);
  const path = '/api/issues/' + issue.id;
  const original = issue.updated_at;
  issue = await owner.request(path, 'PATCH', { title: 'Edited before drop', if_updated_at: original });
  await owner.request(path, 'PATCH', { status_id: 'studio-progress', priority: 1, if_updated_at: original }, 409);
  const unchanged = (await owner.request('/api/workspace')).issues.find(item => item.id === issue.id);
  assert.equal(unchanged.status_id, 'studio-todo');
  assert.equal(unchanged.priority, 4);
  const moved = await owner.request(path, 'PATCH', { status_id: 'studio-progress', priority: 1, if_updated_at: issue.updated_at });
  assert.equal(moved.status_id, 'studio-progress');
  assert.equal(moved.priority, 1);
});

test('manual issue order is shared and atomically reorders a selection around an accessible anchor', { timeout: 25_000 }, async t => {
  let database;
  const address = await startServer(t, file => { database = file; });
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Manual issues', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST',
    { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const create = (title, team_id = 'studio') => owner.request('/api/issues', 'POST', { title, team_id }, 201);
  const first = await create('First card');
  const hidden = await create('Filtered card');
  const last = await create('Last card');
  const other = await create('Other card');
  const privateTeam = await owner.request('/api/settings/teams', 'POST', { name: 'Private queue', code: 'PQ', visibility: 'private' }, 201);
  const secret = await create('Private anchor', privateTeam.id);
  const tracked = new Set([first.id, hidden.id, last.id, other.id]);
  const read = async actor => (await actor.request('/api/workspace')).issues.filter(issue => tracked.has(issue.id))
    .sort((a, b) => a.manual_rank - b.manual_rank);
  const initial = await read(member);
  assert.deepEqual(initial.map(issue => issue.id), [other.id, last.id, hidden.id, first.id]);
  assert.ok(initial.every(issue => !Object.hasOwn(issue, 'manual_position')));
  const manual = (issue, anchor, direction) => ({ anchor_id: anchor.id, direction, version: issue.manual_version,
    anchor_version: anchor.manual_version, anchor_updated_at: anchor.updated_at });
  const path = '/api/issues/' + first.id;
  await member.request(path, 'PATCH', { if_updated_at: first.updated_at, manual_order: manual(first, secret, 'before') }, 404);
  const moved = await member.request(path, 'PATCH', { if_updated_at: first.updated_at, manual_order: manual(first, last, 'before') });
  assert.equal(moved.updated_at, first.updated_at);
  assert.equal(moved.manual_version, first.manual_version + 1);
  assert.deepEqual((await read(owner)).map(issue => issue.id), [other.id, first.id, last.id, hidden.id]);
  await owner.request(path, 'PATCH', { if_updated_at: first.updated_at, manual_order: manual(first, last, 'after'), priority: 1 }, 409);
  assert.equal((await read(owner)).find(issue => issue.id === first.id).priority, first.priority);

  const order = { ...manual(last, other, 'before'), issues: [hidden, last].map(issue => ({
    id: issue.id, updated_at: issue.updated_at, version: issue.manual_version,
  })) };
  await member.request('/api/issues/order', 'POST', order);
  assert.deepEqual((await read(owner)).map(issue => issue.id), [last.id, hidden.id, other.id, first.id]);
  await member.request('/api/issues/order', 'POST', order, 409);
  assert.deepEqual((await read(member)).map(issue => issue.id), [last.id, hidden.id, other.id, first.id]);
  const db = new DatabaseSync(database);
  const position = db.prepare('UPDATE issues SET manual_position = ? WHERE id = ?');
  for (const [index, issue] of [last, hidden, other, first].entries()) position.run(100 + index, issue.id);
  db.close();
  const [, , anchor, moving] = await read(member);
  await member.request(path, 'PATCH', { if_updated_at: moving.updated_at, manual_order: manual(moving, anchor, 'before') });
  assert.deepEqual((await read(owner)).map(issue => issue.id), [last.id, hidden.id, first.id, other.id]);
});

test('shared issue views retain display and lane order without exposing private lane IDs', async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Board display', password });
  const { token } = await owner.request('/api/settings/invitations', 'POST',
    { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token, name: 'Member', password });
  const team = await owner.request('/api/settings/teams', 'POST', { name: 'Private queue', code: 'PQ', visibility: 'private' }, 201);
  const config = { scope: 'issues', tab: 'all', layout: 'board', filters: { group: 'status', swimlane: 'team' },
    display: { priority: false, cycle: true, columnOrder: { status: [team.id + '-progress', 'studio-todo'] },
      swimlaneOrder: { team: [team.id, 'studio'] } } };
  const view = await owner.request('/api/views', 'POST', { name: 'Planning board', visibility: 'workspace', config }, 201);
  const read = async actor => (await actor.request('/api/workspace')).views.find(item => item.id === view.id);
  assert.deepEqual((await read(owner)).config.display, config.display);
  assert.deepEqual((await read(member)).config.display, { priority: false, cycle: true,
    columnOrder: { status: ['studio-todo'] }, swimlaneOrder: { team: ['studio'] } });
  await owner.request('/api/views/' + view.id, 'PATCH', { version: view.version,
    config: { ...config, display: { columnOrder: { status: ['studio-todo', 'studio-todo'] } } } }, 400);
  assert.deepEqual((await read(owner)).config.display, config.display);
});

test('project and cycle issue grouping validates saved lane order and combined moves', async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Combined board', password });
  const project = await owner.request('/api/projects', 'POST', { name: 'Next release', team_ids: ['studio'] }, 201);
  const makeCycle = team_id => owner.request('/api/cycles', 'POST', {
    name: 'Future cycle', team_id, start_date: '2099-01-01', end_date: '2099-01-14',
  }, 201);
  const cycle = await makeCycle('studio');
  const other = await makeCycle('platform');
  const config = { scope: 'team/studio', tab: 'all', layout: 'board', filters: { group: 'project', swimlane: 'cycle' },
    display: { columnOrder: { project: [project.id, 'none'] }, swimlaneOrder: { cycle: [cycle.id, 'none'] } } };
  const view = await owner.request('/api/views', 'POST', { name: 'Delivery board', config }, 201);
  assert.deepEqual((await owner.request('/api/workspace')).views.find(item => item.id === view.id).config, config);
  const issue = await owner.request('/api/issues', 'POST', { title: 'Move both axes', team_id: 'studio' }, 201);
  const path = '/api/issues/' + issue.id;
  await owner.request(path, 'PATCH', { project_id: project.id, cycle_id: other.id, if_updated_at: issue.updated_at }, 400);
  const unchanged = (await owner.request('/api/workspace')).issues.find(item => item.id === issue.id);
  assert.equal(unchanged.project_id, null);
  assert.equal(unchanged.cycle_id, null);
  const moved = await owner.request(path, 'PATCH', { project_id: project.id, cycle_id: cycle.id, if_updated_at: issue.updated_at });
  assert.equal(moved.project_id, project.id);
  assert.equal(moved.cycle_id, cycle.id);
});

test('issue views persist reverse sort direction and reject unsupported directions', async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Sort options', password });
  const config = { scope: 'team/studio', tab: 'all', layout: 'board',
    filters: { group: 'priority', sort: 'links', sortDirection: 'reverse' } };
  const view = await owner.request('/api/views', 'POST', { name: 'Triage ordering', config }, 201);
  await owner.request('/api/views/' + view.id, 'PATCH', {
    version: view.version, config: { ...config, filters: { ...config.filters, sortDirection: 'sideways' } },
  }, 400);
  assert.deepEqual((await owner.request('/api/workspace')).views.find(item => item.id === view.id).config, config);
});

test('saved issue views preserve the query mode and validate unsupported modes', async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Operator views', password });
  const config = { scope: 'team/studio', tab: 'all', layout: 'list', filters: { query: 'status:todo -has:assignee due:week', querySyntax: 'operators' } };
  const view = await owner.request('/api/views', 'POST', { name: 'Upcoming work', config }, 201);
  await owner.request(`/api/views/${view.id}`, 'PATCH', { version: view.version, config: { ...config, filters: { ...config.filters, querySyntax: 'other' } } }, 400);
  assert.deepEqual((await owner.request('/api/workspace')).views.find(item => item.id === view.id).config, config);
});

test('issue subscribers can be managed by members while respecting team access and guest restrictions', async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Subscribers', password });
  const member = client(address);
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const memberId = (await member.request('/api/workspace')).viewer;
  const issue = await owner.request('/api/issues', 'POST', { title: 'Subscription access', team_id: 'studio', status_id: 'studio-todo', priority: 0 }, 201);
  const path = `/api/issues/${issue.id}/subscription`;
  await owner.request(path, 'PATCH', { person_id: memberId, subscribed: true });
  assert.ok((await member.request('/api/workspace')).subscriptions.includes(issue.id));
  assert.equal((await owner.request(path)).find(person => person.id === memberId).subscribed, 1);
  await owner.request(path, 'PATCH', { person_id: memberId, subscribed: false });
  assert.ok(!(await member.request('/api/workspace')).subscriptions.includes(issue.id));
  await owner.request(path, 'PATCH', { person_id: 'missing', subscribed: true }, 400);
  const guest = client(address);
  const guestInvite = await owner.request('/api/settings/invitations', 'POST', { email: 'guest@example.test', role: 'guest', team_ids: ['studio'] }, 201);
  await guest.request('/api/invitations/accept', 'POST', { token: guestInvite.token, name: 'Guest', password });
  await guest.request(path, 'PATCH', { person_id: memberId, subscribed: true }, 403);
  await guest.request(path, 'PATCH', { subscribed: true });
  assert.ok((await guest.request(path)).every(person => person.subscribed));
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.ok(!(await owner.request(path)).some(person => person.id === memberId));
  await owner.request(path, 'PATCH', { person_id: memberId, subscribed: true }, 400);
  await member.request(path, 'GET', undefined, 404);
});

test('initiative managers can manage eligible subscribers while other members retain self follow', async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Initiative subscribers', password });
  const member = client(address);
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const memberId = (await member.request('/api/workspace')).viewer;
  const ownerId = (await owner.request('/api/workspace')).viewer;
  const initiative = await owner.request('/api/initiatives', 'POST', { name: 'Managed follows', team_id: 'studio' }, 201);
  const path = `/api/initiatives/${initiative.id}/subscription`;
  await owner.request(path, 'PATCH', { person_id: memberId, subscribed: true });
  assert.ok((await member.request('/api/workspace')).initiativeSubscriptions.includes(initiative.id));
  assert.equal((await member.request(path)).can_manage, false);
  assert.ok((await member.request(path)).people.every(person => person.subscribed));
  await member.request(path, 'PATCH', { person_id: ownerId, subscribed: false }, 403);
  await member.request(path, 'PATCH', { subscribed: false });
  assert.ok(!(await member.request('/api/workspace')).initiativeSubscriptions.includes(initiative.id));
  await owner.request(path, 'PATCH', { person_id: 'missing', subscribed: true }, 400);
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.ok(!(await owner.request(path)).people.some(person => person.id === memberId));
  await owner.request(path, 'PATCH', { person_id: memberId, subscribed: true }, 400);
  await member.request(path, 'GET', undefined, 404);
});

test('members edit only their own profile and stale edits preserve newer values', async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Profiles', password });
  const member = client(address);
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const before = await member.request('/api/workspace');
  const current = before.people.find(person => person.id === before.viewer);
  const input = { previous_name: current.name, previous_color: current.color, name: 'Updated Member', color: 'purple' };
  const result = await member.request('/api/profile', 'PATCH', { ...input, person_id: (await owner.request('/api/workspace')).viewer });
  assert.equal(result.id, before.viewer);
  assert.equal(result.initials, 'UM');
  await member.request('/api/profile', 'PATCH', input, 409);
  await member.request('/api/profile', 'PATCH', { ...input, name: ' ' }, 400);
  await member.request('/api/profile', 'PATCH', { ...input, color: 'unrecognized' }, 400);
  const after = await owner.request('/api/workspace');
  assert.equal(after.people.find(person => person.id === after.viewer).name, 'Owner');
  assert.equal(after.people.find(person => person.id === before.viewer).name, 'Updated Member');
});

test('appearance preferences belong to the signed-in account and reject stale saves', async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Appearance', password });
  assert.equal((await owner.request('/api/workspace')).appearance, null);
  const input = { theme: 'system', density: 'comfortable', version: 0 };
  const saved = await owner.request('/api/appearance', 'PATCH', input);
  assert.deepEqual(saved, { theme: 'system', density: 'comfortable', version: 1, single_key_shortcuts: 1 });
  await owner.request('/api/appearance', 'PATCH', input, 409);
  await owner.request('/api/appearance', 'PATCH', { ...input, version: 1, theme: 'unknown' }, 400);
  const member = client(address);
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  assert.equal((await member.request('/api/workspace')).appearance, null);
  await member.request('/api/appearance', 'PATCH', { theme: 'light', density: 'compact', version: 0 });
  assert.deepEqual((await owner.request('/api/workspace')).appearance, saved);
  const disabled = await owner.request('/api/appearance', 'PATCH', { ...input, version: 1, single_key_shortcuts: false });
  assert.equal(disabled.single_key_shortcuts, 0);
  const legacy = await owner.request('/api/appearance', 'PATCH', { ...input, version: 2 });
  assert.equal(legacy.single_key_shortcuts, 0);
  await owner.request('/api/appearance', 'PATCH', { ...input, version: 3, single_key_shortcuts: 'false' }, 400);
});

test('account session listing and revocation stay scoped to the signed-in account', async t => {
  let filename;
  const address = await startServer(t, path => { filename = path; });
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Sessions', password });
  const second = client(address);
  await second.request('/api/sign-in', 'POST', { email: 'owner@example.test', password });
  const sessions = await owner.request('/api/sessions');
  assert.equal(sessions.length, 2);
  assert.equal(sessions.filter(session => session.current).length, 1);
  assert.ok(sessions.every(session => Object.keys(session).sort().join(',') === 'created_at,current,expires_at,id,last_active_at,user_agent'));
  assert.ok(sessions.every(session => session.created_at > 0 && session.last_active_at >= session.created_at && typeof session.user_agent === 'string'));
  const other = sessions.find(session => !session.current);
  const database = new DatabaseSync(filename);
  database.prepare('UPDATE sessions SET last_active_at = 1').run();
  const touched = await owner.request('/api/sessions');
  assert.ok(touched.find(session => session.current).last_active_at > 1);
  assert.equal(touched.find(session => !session.current).last_active_at, 1);
  database.close();
  const member = client(address);
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  await member.request(`/api/sessions/${other.id}`, 'DELETE', {}, 404);
  await owner.request(`/api/sessions/${sessions.find(session => session.current).id}`, 'DELETE', {}, 409);
  await owner.request(`/api/sessions/${other.id}`, 'DELETE', {});
  await second.request('/api/workspace', 'GET', undefined, 401);
  await second.request('/api/sign-in', 'POST', { email: 'owner@example.test', password });
  await owner.request('/api/sessions/other', 'DELETE', {});
  await owner.request('/api/sessions/other', 'DELETE', {});
  await second.request('/api/workspace', 'GET', undefined, 401);
  assert.equal((await owner.request('/api/sessions')).length, 1);
  assert.equal((await member.request('/api/sessions')).length, 1);
});

test('password changes validate the current password and revoke other sessions atomically', async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Passwords', password });
  const other = client(address);
  await other.request('/api/sign-in', 'POST', { email: 'owner@example.test', password });
  const next = 'changed-workspace-password-2026';
  await owner.request('/api/account/password', 'POST', { current_password: 'incorrect', new_password: next }, 403);
  await owner.request('/api/account/password', 'POST', { current_password: password, new_password: 'short' }, 400);
  await other.request('/api/workspace');
  await owner.request('/api/account/password', 'POST', { current_password: password, new_password: next });
  await owner.request('/api/workspace');
  await other.request('/api/workspace', 'GET', undefined, 401);
  await other.request('/api/sign-in', 'POST', { email: 'owner@example.test', password }, 401);
  await other.request('/api/sign-in', 'POST', { email: 'owner@example.test', password: next });
  assert.equal((await owner.request('/api/sessions')).length, 2);
});

test('bulk self-subscription validates every issue before changing personal follows', async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Bulk follows', password });
  const member = client(address);
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const create = team => owner.request('/api/issues', 'POST', { title: 'Follow batch', team_id: team, status_id: `${team}-todo`, priority: 0 }, 201);
  const a = await create('studio');
  const b = await create('studio');
  const hidden = await create('platform');
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const path = '/api/issues/bulk-subscription';
  await member.request(path, 'PATCH', { ids: [a.id, hidden.id], subscribed: true }, 404);
  assert.ok(!(await member.request('/api/workspace')).subscriptions.includes(a.id));
  await member.request(path, 'PATCH', { ids: [a.id, a.id], subscribed: true }, 400);
  await member.request(path, 'PATCH', { ids: [a.id], subscribed: 'true' }, 400);
  assert.equal((await member.request(path, 'PATCH', { ids: [a.id, b.id], subscribed: true })).count, 2);
  let snapshot = await member.request('/api/workspace');
  assert.ok([a.id, b.id].every(id => snapshot.subscriptions.includes(id)));
  assert.equal(snapshot.issues.find(issue => issue.id === a.id).updated_at, a.updated_at);
  await member.request(path, 'PATCH', { ids: [a.id, b.id], subscribed: false });
  snapshot = await member.request('/api/workspace');
  assert.ok([a.id, b.id].every(id => !snapshot.subscriptions.includes(id)));
  const ownerFollows = (await owner.request('/api/workspace')).subscriptions;
  assert.ok([a.id, b.id].every(id => ownerFollows.includes(id)));
});

test('releases follow team access, reject stale edits, and keep issues the editor cannot see', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Release Studio', password });
  const join = async (email, role) => {
    const person = client(address);
    const invite = await owner.request('/api/settings/invitations', 'POST', { email, role, team_ids: ['studio'] }, 201);
    await person.request('/api/invitations/accept', 'POST', { token: invite.token, name: role, password });
    return person;
  };
  const member = await join('member@example.test', 'member');
  const guest = await join('guest@example.test', 'guest');
  const issue = team => owner.request('/api/issues', 'POST', { title: 'Ship it', team_id: team, status_id: `${team}-todo`, priority: 0 }, 201);
  const [shown, hidden] = [await issue('studio'), await issue('platform')];
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const draft = { team_id: 'studio', name: 'Winter release', version: '1.0.0', stage: 'planned', target_date: '2027-01-15', notes: '' };
  const read = async (actor, id) => (await actor.request('/api/workspace')).releases.find(release => release.id === id);

  await guest.request('/api/releases', 'POST', draft, 403);
  await member.request('/api/releases', 'POST', { ...draft, team_id: 'platform' }, 404);
  await member.request('/api/releases', 'POST', { ...draft, stage: 'unknown' }, 400);
  const { id } = await member.request('/api/releases', 'POST', draft, 201);
  await member.request('/api/releases', 'POST', draft, 409);
  assert.equal((await read(guest, id)).name, draft.name);

  await member.request(`/api/releases/${id}/issues`, 'PATCH', { issue_ids: [hidden.id], revision: 1 }, 404);
  await owner.request(`/api/releases/${id}/issues`, 'PATCH', { issue_ids: [shown.id, hidden.id], revision: 1 });
  assert.deepEqual((await read(member, id)).issue_ids, [shown.id]);
  await member.request(`/api/releases/${id}/issues`, 'PATCH', { issue_ids: [], revision: 1 }, 409);
  await member.request(`/api/releases/${id}/issues`, 'PATCH', { issue_ids: [], revision: 2 });
  assert.deepEqual((await read(owner, id)).issue_ids, [hidden.id]);

  await member.request(`/api/releases/${id}`, 'PATCH', { ...draft, stage: 'released', revision: 3 });
  const released = await read(owner, id);
  assert.ok(released.released_at);
  await member.request(`/api/releases/${id}`, 'PATCH', { ...draft, stage: 'building', revision: 4 });
  assert.equal((await read(owner, id)).released_at, null);

  const secret = await owner.request('/api/releases', 'POST', { ...draft, team_id: 'platform' }, 201);
  assert.equal(await read(member, secret.id), undefined);
  await member.request(`/api/releases/${secret.id}`, 'DELETE', { revision: 1 }, 404);
  await guest.request(`/api/releases/${id}`, 'DELETE', { revision: 5 }, 403);
  await member.request(`/api/releases/${id}`, 'DELETE', { revision: 5 });
  assert.equal(await read(owner, id), undefined);
  assert.ok((await owner.request('/api/workspace')).issues.some(item => item.id === hidden.id));
});

test('issue import previews problems, writes all rows once, and export stays within team access', { timeout: 25_000 }, async t => {
  const address = await startServer(t);
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Transfer Studio', password });
  const join = async (email, role) => {
    const person = client(address);
    const invite = await owner.request('/api/settings/invitations', 'POST', { email, role, team_ids: ['studio'] }, 201);
    await person.request('/api/invitations/accept', 'POST', { token: invite.token, name: role, password });
    return person;
  };
  const member = await join('member@example.test', 'member');
  const guest = await join('guest@example.test', 'guest');
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  const path = '/api/issues/import';
  const read = async () => (await owner.request('/api/workspace')).issues;
  const before = (await read()).length;
  const good = [{ title: 'First imported', status: 'todo', priority: 'high', assignee: 'member', labels: 'Design' }, { title: 'Second imported', due_date: '2027-02-01' }];
  const bad = [...good, { title: '' }, { title: 'Bad status', status: 'Nowhere' }, { title: 'Bad date', due_date: '1/2/27' }];

  await guest.request(path, 'POST', { team_id: 'studio', rows: good, preview: true }, 403);
  await member.request(path, 'POST', { team_id: 'platform', rows: good, preview: true }, 404);
  const preview = await member.request(path, 'POST', { team_id: 'studio', rows: bad, preview: true });
  assert.equal(preview.invalid, 3);
  assert.deepEqual(preview.rows.filter(row => row.error).map(row => row.line), [4, 5, 6]);
  const key = randomUUID();
  await member.request(path, 'POST', { team_id: 'studio', rows: bad, key }, 409);
  await member.request(path, 'POST', { team_id: 'studio', rows: good }, 400);
  assert.equal((await read()).length, before);

  assert.deepEqual(await member.request(path, 'POST', { team_id: 'studio', rows: good, key }), { imported: 2 });
  assert.equal((await member.request(path, 'POST', { team_id: 'studio', rows: good, key })).repeated, true);
  const issues = await read();
  assert.equal(issues.length, before + 2);
  assert.deepEqual(issues.slice(0, 2).map(issue => issue.title), ['First imported', 'Second imported']);
  assert.equal(issues[0].priority, 2);
  assert.ok(issues[0].assignee_id);

  const csv = await (await member.file('/api/issues/export')).text();
  assert.match(csv, /"First imported".*"High","member".*"Design"/);
  assert.doesNotMatch(csv, /"PLT-/);
  assert.match(await (await owner.file('/api/issues/export')).text(), /"PLT-/);
});

test('automations respect team ownership, run once per event, avoid loops, and report failures', { timeout: 25_000 }, async t => {
  let filename;
  const address = await startServer(t, file => { filename = file; });
  const owner = client(address);
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Automation Studio', password });
  const member = client(address);
  const invite = await owner.request('/api/settings/invitations', 'POST', { email: 'member@example.test', role: 'member', team_ids: ['studio'] }, 201);
  await member.request('/api/invitations/accept', 'POST', { token: invite.token, name: 'Member', password });
  const read = () => owner.request('/api/workspace');
  const start = await read();
  const memberId = start.people.find(person => person.name === 'Member').id;
  const status = category => start.statuses.find(item => item.team_id === 'studio' && item.category === category).id;
  const none = { status_id: null, priority: null, label_id: null };
  const rule = (trigger, conditions, actions, name = trigger) => ({ team_id: 'studio', name, trigger, conditions: { ...none, title: '', ...conditions }, actions: { ...none, assignee_id: null, comment: '', ...actions } });
  const save = async (...args) => (await owner.request('/api/automations', 'POST', rule(...args), 201)).id;
  const issue = async id => (await read()).issues.find(item => item.id === id);
  const create = (title, fields = {}) => owner.request('/api/issues', 'POST', { title, team_id: 'studio', status_id: 'studio-todo', priority: 0, ...fields }, 201);

  await member.request('/api/automations', 'POST', rule('created', {}, { priority: 1 }), 404);
  await owner.request('/api/automations', 'POST', rule('created', {}, {}), 400);
  await owner.request('/api/automations', 'POST', rule('created', {}, { status_id: 'platform-todo' }), 400);
  assert.deepEqual((await member.request('/api/workspace')).automations, []);

  const urgent = await save('created', { title: 'OUTAGE' }, { priority: 1, assignee_id: memberId, comment: 'Check the status page.' });
  assert.equal((await create('Routine work')).priority, 0);
  const outage = await create('Login outage');
  assert.equal(outage.priority, 1);
  assert.equal(outage.assignee_id, memberId);
  let state = await read();
  assert.ok(state.activity.some(entry => entry.issue_id === outage.id && entry.actor_id === 'issue-rules' && entry.body === 'Check the status page.'));
  assert.ok((await member.request('/api/workspace')).inbox.some(notice => notice.issue_id === outage.id));

  // Two rules that undo each other must not run in a loop.
  await save('status', { status_id: status('started') }, { status_id: status('completed') }, 'Finish');
  await save('status', { status_id: status('completed') }, { status_id: status('started') }, 'Reopen');
  const moved = await owner.request(`/api/issues/${outage.id}`, 'PATCH', { status_id: status('started') });
  assert.equal(moved.status_id, status('completed'));
  state = await read();
  assert.equal(state.automationRuns.filter(run => run.issue_id === outage.id).length, 2);

  await owner.request(`/api/automations/${urgent}`, 'PATCH', { enabled: false, version: 9 }, 409);
  await owner.request(`/api/automations/${urgent}`, 'PATCH', { enabled: false, version: 1 });
  assert.equal((await create('Another outage')).priority, 0);

  // A rule whose assignee lost access fails visibly and leaves the issue as it was.
  const broken = await save('created', { title: 'handoff' }, { priority: 2, assignee_id: memberId });
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: [] });
  const handoff = await create('Design handoff');
  assert.equal(handoff.priority, 0);
  assert.match((await read()).automationRuns.find(run => run.automation_id === broken).error, /assignee/i);

  const late = await create('Late work', { due_date: '2026-01-02' });
  const overdue = await save('overdue', { title: 'late' }, { priority: 1 });
  const sweep = () => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `const server = await import(${JSON.stringify(new URL('../server.mjs', import.meta.url).href)});
      server.maintainAutomations(); process.exit(0);`], { env: { ...process.env, RELAY_DB: filename, PORT: '0' }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  sweep();
  sweep();
  assert.equal((await issue(late.id)).priority, 1);
  assert.equal((await read()).automationRuns.filter(run => run.automation_id === overdue).length, 1);

  await owner.request(`/api/automations/${overdue}`, 'DELETE', { version: 1 });
  assert.equal((await read()).automations.some(item => item.id === overdue), false);
});

test('saved project and initiative views keep nested filters and protect the resources inside them', async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  const password = 'A local test passphrase';
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Planning filters', password });
  for (const [actor, name, role] of [[member, 'member', 'member'], [guest, 'guest', 'guest']]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: `${name}@example.test`, role, team_ids: ['studio'] }, 201);
    await actor.request('/api/invitations/accept', 'POST', { token: invite.token, name, password });
  }
  const is = (field, ...values) => ({ field, op: 'is', values });
  const any = (...rules) => ({ match: 'any', rules });
  const all = (...rules) => ({ match: 'all', rules });
  const save = (scope, rules, status = 201, more = { visibility: 'workspace' }) => owner.request('/api/views', 'POST', { name: 'Nested', config: { scope, display: {}, filters: { priority: '1', rules } }, ...more }, status);
  const studio = { visibility: 'team', share_team_id: 'studio' };
  const find = async (actor, id) => (await actor.request('/api/workspace')).views.find(view => view.id === id);

  // Project views.
  const statuses = '/api/settings/project-statuses';
  const { id: status } = await owner.request(statuses, 'POST', { name: 'In delivery', category: 'started', color: 'purple' }, 201);
  const { id: later } = await owner.request(statuses, 'POST', { name: 'Shipping', category: 'started', color: 'green' }, 201);
  const rules = all(is('status', status, 'Planned'), any(is('lead', 'me', 'none'), { field: 'label', op: 'not', values: ['none'] }, is('initiative', 'none'), is('target', 'overdue')));
  const saved = await save('projects', rules, 201, studio);
  assert.deepEqual((await find(member, saved.id)).config.filters, { priority: '1', rules });
  assert.ok(await find(guest, saved.id));
  for (const invalid of [null, [], all(), all(is('assignee', 'me')), all(is('status', 'missing')), all(is('health', 'great')), all(is('target', 'week'))]) await save('projects', invalid, 400);

  const platform = await save('projects', any(all(is('team', 'platform'))), 201, studio);
  assert.ok(await find(member, platform.id));
  assert.equal(await find(guest, platform.id), undefined);
  const { id: initiative } = await owner.request('/api/initiatives', 'POST', { name: 'Platform goals', status: 'Active', team_id: 'platform' }, 201);
  const linked = await save('projects', any(is('initiative', initiative)));
  const goals = await save('initiatives', all(is('status', 'Active', 'Planned'), any(is('team', 'platform'), is('owner', 'me'))));
  assert.ok(await find(member, linked.id));
  assert.ok(await find(member, goals.id));
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  for (const view of [platform, linked, goals]) assert.equal(await find(member, view.id), undefined);
  assert.ok(await find(member, saved.id));

  // People outside a guest's teams stay hidden.
  const { people } = await owner.request('/api/workspace');
  const outside = await owner.request('/api/settings/invitations', 'POST', { email: 'outside@example.test', role: 'member', team_ids: [] }, 201);
  await client(address).request('/api/invitations/accept', 'POST', { token: outside.token, name: 'Outside', password });
  const hidden = (await owner.request('/api/workspace')).people.find(person => !people.some(known => known.id === person.id));
  await owner.request('/api/settings/teams/studio', 'PATCH', { visibility: 'private', member_ids: people.filter(person => ['member', 'guest'].includes(person.name)).map(person => person.id) });
  const personal = await save('projects', all(is('member', hidden.id)), 201, studio);
  assert.ok(await find(member, personal.id));
  assert.equal(await find(guest, personal.id), undefined);

  // Initiative views.
  for (const invalid of [all(is('member', 'me')), all(is('status', 'Todo')), all(is('favorite', 'no'))]) await save('initiatives', invalid, 400);

  // Replacing a project status updates nested conditions.
  const replacement = `${statuses}/${status}/replacement`;
  const input = { replacement_id: later, version: 1 };
  const impact = await owner.request(replacement, 'POST', input);
  assert.equal(impact.views, 1);
  await owner.request(replacement, 'PATCH', { ...input, revision: impact.revision });
  const updated = await find(owner, saved.id);
  assert.deepEqual(updated.config.filters.rules.rules[0].values, [later, 'Planned']);
  assert.equal(updated.version, saved.version + 1);
});

test('saved issue views keep nested filters and protect the resources inside them', async t => {
  const address = await startServer(t);
  const owner = client(address);
  const member = client(address);
  const guest = client(address);
  const password = 'A local test passphrase';
  await owner.request('/api/setup', 'POST', { email: 'owner@example.test', name: 'Owner', workspace: 'Nested filters', password });
  for (const [actor, name, role] of [[member, 'member', 'member'], [guest, 'guest', 'guest']]) {
    const invite = await owner.request('/api/settings/invitations', 'POST', { email: `${name}@example.test`, role, team_ids: ['studio'] }, 201);
    await actor.request('/api/invitations/accept', 'POST', { token: invite.token, name, password });
  }
  const is = (field, ...values) => ({ field, op: 'is', values });
  const config = (rules, scope = 'issues') => ({ scope, layout: 'list', tab: 'all', filters: { priority: '1', rules } });
  const save = (rules, status = 201, more = {}, scope) => owner.request('/api/views', 'POST', { name: 'Nested', config: config(rules, scope), ...more }, status);
  const find = async (actor, id) => (await actor.request('/api/workspace')).views.find(view => view.id === id);

  const rules = { match: 'all', rules: [is('status', 'Todo', 'In progress'),
    { match: 'any', rules: [is('assignee', 'me', 'none'), { field: 'project', op: 'not', values: ['none', 'reliability'] }] }] };
  const saved = await save(rules, 201, { visibility: 'workspace' });
  assert.deepEqual((await find(owner, saved.id)).config.filters, { priority: '1', rules });
  assert.deepEqual((await find(member, saved.id)).config.filters.rules, rules);

  for (const invalid of [null, 'all', [], { match: 'all', rules: [] }, is('status', 'Todo'), { match: 'none', rules: [is('status', 'Todo')] },
    { match: 'all', rules: [is('status')] }, { match: 'all', rules: [is('status', 'Todo', 'Todo')] }, { match: 'all', rules: [is('sort', 'title')] },
    { match: 'all', rules: [is('priority', '9')] }, { match: 'all', rules: [{ ...is('status', 'Todo'), extra: true }] },
    { match: 'all', rules: [{ match: 'all', rules: [{ match: 'all', rules: [{ match: 'all', rules: [is('status', 'Todo')] }] }] }] },
    { match: 'all', rules: Array.from({ length: 51 }, () => is('status', 'Todo')) }]) await save(invalid, 400);

  // Nested resources follow the same access rules as quick filters.
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'private', member_ids: [] });
  assert.equal(await find(member, saved.id), undefined);
  await owner.request('/api/settings/teams/platform', 'PATCH', { visibility: 'workspace', member_ids: [] });
  assert.ok(await find(member, saved.id));
  const platform = await save({ match: 'any', rules: [is('team', 'platform')] }, 201, { visibility: 'team', share_team_id: 'studio' });
  assert.ok(await find(member, platform.id));
  assert.equal(await find(guest, platform.id), undefined);

  // A cycle used inside a nested filter counts as referenced.
  const removal = () => owner.request('/api/cycles/studio-14/removal');
  assert.equal((await removal()).referenced, false);
  await save({ match: 'all', rules: [{ match: 'any', rules: [is('cycle', 'studio-14')] }] });
  assert.equal((await removal()).referenced, true);

  // Replacing a status updates nested conditions, by name only where the view has one team.
  const status = await owner.request('/api/settings/teams/studio/statuses', 'POST', { name: 'Ready', category: 'unstarted' }, 201);
  const exact = await save({ match: 'all', rules: [{ match: 'any', rules: [is('status', `id:${status.id}`, 'id:studio-todo')] }] });
  const named = await save({ match: 'all', rules: [is('status', 'Ready')] }, 201, {}, 'team/studio');
  const shared = await save({ match: 'all', rules: [is('status', 'Ready')] });
  await owner.request(`/api/settings/teams/studio/statuses/${status.id}`, 'DELETE', { replacement_id: 'studio-todo' });
  assert.deepEqual((await find(owner, exact.id)).config.filters.rules.rules[0].rules[0].values, ['id:studio-todo']);
  assert.deepEqual((await find(owner, named.id)).config.filters.rules.rules[0].values, ['id:studio-todo']);
  assert.deepEqual((await find(owner, shared.id)).config.filters.rules.rules[0].values, ['Ready']);
  assert.equal((await find(owner, exact.id)).version, exact.version + 1);
});
