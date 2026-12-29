import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../..', import.meta.url));
const server = fileURLToPath(new URL('./server.mjs', import.meta.url));

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'relay-mcp-test-'));
  const filename = join(directory, 'test.sqlite');
  const env = { ...process.env, RELAY_DB: filename, RELAY_DB_READ_ONLY: '0' };
  t.after(() => rm(directory, { recursive: true, force: true }));

  await run(process.execPath, ['--input-type=module', '-e', `
    import { setupOwner, createInvitation, acceptInvitation } from './auth.mjs';
    import { updateTeamAccess } from './workspace.mjs';
    import { saveInitiative } from './initiatives.mjs';
    const password = 'An isolated test passphrase';
    const owner = await setupOwner({ email: 'owner@example.test', name: 'Owner', workspace: 'Relay Test', password });
    const invitation = createInvitation({ email: 'reader@example.test', role: 'member', team_ids: [] });
    await acceptInvitation({ token: invitation.token, name: 'Reader', password });
    const actor = { id: owner, role: 'owner' };
    updateTeamAccess(actor, 'platform', { visibility: 'private', member_ids: [] });
    saveInitiative(actor, { name: 'Visible initiative' });
    saveInitiative(actor, { name: 'Restricted initiative', team_id: 'platform' });
  `], { cwd: root, env });
  return { filename, env };
}

test('the local MCP connector returns scoped results and opens SQLite read-only', { timeout: 25_000 }, async t => {
  const { filename, env } = await fixture(t);
  await run(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { run } from './db.mjs';
    assert.throws(() => run("UPDATE workspace SET name = 'Write attempt'"), /readonly database/i);
  `], { cwd: root, env: { ...env, RELAY_DB_READ_ONLY: '1' } });

  const client = new Client({ name: 'relay-connector-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [server],
    env: { RELAY_MCP_DB: filename, RELAY_MCP_ACCOUNT: 'reader@example.test', RELAY_MCP_URL: 'http://127.0.0.1:5000/' },
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['get_issue', 'list_initiatives', 'list_projects', 'list_teams', 'search_issues']);
    assert.ok(tools.every(tool => tool.annotations.readOnlyHint));
    const call = async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args });
      assert.ok(!result.isError, JSON.stringify(result.content));
      return result.structuredContent;
    };
    assert.deepEqual((await call('list_teams')).teams.map(team => team.id), ['studio']);
    assert.ok(!(await call('list_projects')).projects.some(project => project.id === 'reliability'));
    assert.deepEqual((await call('list_initiatives')).initiatives.map(item => item.name), ['Visible initiative']);
    assert.deepEqual((await call('search_issues', { query: 'PLT-7' })).issues, []);
    assert.equal((await call('get_issue', { identifier: 'PLT-7' })).issue, null);
    const { issues } = await call('search_issues', { query: 'Clarify the invitation flow', limit: 1 });
    assert.equal(issues[0].identifier, 'PRD-17');
    const { issue } = await call('get_issue', { identifier: 'prd-17' });
    assert.equal(issue.url, 'http://127.0.0.1:5000/#issues?issue=PRD-17');
    assert.match(issue.description, /invitation/);
    await run(process.execPath, ['--input-type=module', '-e', `
      import { one } from './db.mjs';
      import { changeWorkspaceMemberAccess } from './workspace.mjs';
      const id = one("SELECT person_id FROM accounts WHERE email = 'reader@example.test'").person_id;
      changeWorkspaceMemberAccess({ id: 'mira', role: 'owner' }, id, { version: 0, deactivated: true, reviewed: { issues: 0 } }, true);
    `], { cwd: root, env });
    assert.equal((await client.callTool({ name: 'list_teams', arguments: {} })).isError, true);
  } finally {
    await client.close();
  }
});

test('OAuth tools enforce scopes, team access, and issue version checks', { timeout: 25_000 }, async t => {
  const { env } = await fixture(t);
  const resource = 'https://relay.example.test/mcp';
  const issuer = 'https://auth.example.test';
  const keyUrl = `${issuer}/jwks`;
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const key = { ...await exportJWK(publicKey), kid: 'relay-test', alg: 'RS256' };
  const token = (scope, claims = {}) => new SignJWT({ scope, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: key.kid, typ: 'at+jwt' })
    .setIssuer(issuer).setAudience(claims.aud ?? resource).setSubject(claims.sub ?? 'test-reader')
    .setIssuedAt().setExpirationTime('5m').sign(privateKey);
  const stub = `
    const nativeFetch = globalThis.fetch;
    globalThis.fetch = (url, options) => String(url) === ${JSON.stringify(keyUrl)}
      ? Promise.resolve(Response.json(${JSON.stringify({ keys: [key] })})) : nativeFetch(url, options);
  `;
  const processHandle = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(stub)}`, 'server.mjs'], {
    cwd: root, stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...env, PORT: '0', RELAY_MCP_RESOURCE_URL: resource, RELAY_MCP_OAUTH_ISSUER: issuer,
      RELAY_MCP_OAUTH_JWKS_URL: keyUrl, RELAY_MCP_OAUTH_SUBJECTS: JSON.stringify({ 'test-reader': 'reader@example.test' }),
    },
  });
  const exited = once(processHandle, 'exit');
  t.after(async () => { processHandle.kill(); await exited; });
  const address = await Promise.race([
    once(processHandle.stdout, 'data').then(([output]) => {
      const address = String(output).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      assert.ok(address, String(output));
      return address;
    }),
    exited.then(([code]) => { throw new Error(`Relay exited with status ${code}`); }),
  ]);
  const mcp = new URL('/mcp', address);
  const metadata = await fetch(new URL('/.well-known/oauth-protected-resource/mcp', address)).then(response => response.json());
  assert.equal(metadata.resource, resource);
  assert.deepEqual(metadata.authorization_servers, [issuer]);
  const invalid = await fetch(mcp, { method: 'POST', headers: { Authorization: `Bearer ${await token('relay:read', { aud: 'https://other.example.test/mcp' })}` } });
  assert.equal(invalid.status, 401);
  assert.match(invalid.headers.get('www-authenticate'), /resource_metadata/);
  assert.equal((await fetch(mcp, { method: 'POST', headers: { Origin: 'https://unrelated.example.test' } })).status, 403);

  async function connect(bearer) {
    const client = new Client({ name: 'relay-http-test', version: '1.0.0' });
    t.after(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(mcp, {
      requestInit: { headers: bearer ? { Authorization: `Bearer ${bearer}` } : {} },
    }));
    return client;
  }
  const anonymous = await connect();
  const tools = (await anonymous.listTools()).tools;
  const archive = tools.find(tool => tool.name === 'archive_issue');
  assert.ok(archive.annotations.destructiveHint);
  assert.deepEqual(archive._meta.securitySchemes, [{ type: 'oauth2', scopes: ['relay:issues:write'] }]);
  const denied = await anonymous.callTool({ name: 'list_teams', arguments: {} });
  assert.equal(denied.isError, true);
  assert.match(denied._meta['mcp/www_authenticate'][0], /relay:read/);
  const draft = { teamId: 'studio', title: 'Created through MCP' };
  const unauthorized = await anonymous.callTool({ name: 'create_issue', arguments: draft });
  assert.equal(unauthorized.isError, true);
  assert.match(unauthorized._meta['mcp/www_authenticate'][0], /relay:issues:write/);

  const reader = await connect(await token('relay:read'));
  assert.equal((await reader.callTool({ name: 'get_issue', arguments: { identifier: 'PLT-7' } })).structuredContent.issue, null);
  const readOnly = await reader.callTool({ name: 'create_issue', arguments: draft });
  assert.equal(readOnly.isError, true);
  assert.match(readOnly._meta['mcp/www_authenticate'][0], /insufficient_scope/);

  const writer = await connect(await token('relay:read relay:issues:write'));
  const call = (name, args) => writer.callTool({ name, arguments: args });
  const restricted = await call('update_issue', { identifier: 'PLT-7', ifUpdatedAt: new Date().toISOString(), title: 'Should be denied' });
  assert.equal(restricted.isError, true);
  assert.match(restricted.content[0].text, /Issue not found/);
  const created = (await call('create_issue', draft)).structuredContent.issue;
  const updated = (await call('update_issue', {
    identifier: created.identifier, ifUpdatedAt: created.updatedAt, title: 'Updated through MCP', statusId: 'studio-todo', priority: 2,
  })).structuredContent.issue;
  const stale = await call('update_issue', { identifier: created.identifier, ifUpdatedAt: created.updatedAt, title: 'Stale update' });
  assert.equal(stale.isError, true);
  const commented = (await call('add_issue_comment', { identifier: updated.identifier, body: 'Commented through MCP' })).structuredContent.issue;
  const withoutConfirmation = await call('archive_issue', { identifier: updated.identifier, ifUpdatedAt: commented.updatedAt, confirmed: false });
  assert.equal(withoutConfirmation.isError, true);
  const archived = (await call('archive_issue', { identifier: updated.identifier, ifUpdatedAt: commented.updatedAt, confirmed: true })).structuredContent.issue;
  assert.equal(archived.archived, true);
  assert.deepEqual((await call('search_issues', { query: updated.identifier })).structuredContent.issues, []);
  const restored = (await call('restore_issue', { identifier: updated.identifier, ifUpdatedAt: archived.updatedAt })).structuredContent.issue;
  assert.equal(restored.archived, false);

  const login = await fetch(new URL('/api/sign-in', address), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'reader@example.test', password: 'An isolated test passphrase' }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const state = await fetch(new URL('/api/workspace', address), { headers: { Cookie: cookie } }).then(response => response.json());
  const issue = state.issues.find(item => item.identifier === restored.identifier);
  assert.equal(issue.title, 'Updated through MCP');
  assert.equal(issue.creator_id, state.viewer);
  assert.equal(issue.priority, 2);
  assert.ok(state.activity.some(entry => entry.issue_id === issue.id && entry.actor_id === state.viewer && entry.body === 'Commented through MCP'));
  await run(process.execPath, ['--input-type=module', '-e', `
    import { changeWorkspaceMemberAccess } from './workspace.mjs';
    changeWorkspaceMemberAccess({ id: 'mira', role: 'owner' }, process.argv[1], { version: 0, deactivated: true, reviewed: { issues: 0 } }, true);
  `, state.viewer], { cwd: root, env });
  const suspended = await call('list_teams', {});
  assert.equal(suspended.isError, true);
  assert.match(suspended._meta['mcp/www_authenticate'][0], /invalid_token/);
});
