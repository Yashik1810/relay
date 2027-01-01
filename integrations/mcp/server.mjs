import { resolve } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createRelayMcp } from './tools.mjs';

const filename = process.env.RELAY_MCP_DB?.trim();
const account = process.env.RELAY_MCP_ACCOUNT?.trim().toLowerCase();
if (!filename || !account) throw new Error('Set RELAY_MCP_DB and RELAY_MCP_ACCOUNT before starting the connector.');
const relayUrl = new URL(process.env.RELAY_MCP_URL || 'http://127.0.0.1:4173/');
if (!['http:', 'https:'].includes(relayUrl.protocol) || relayUrl.username || relayUrl.password) {
  throw new Error('RELAY_MCP_URL must be an HTTP or HTTPS URL without credentials.');
}
process.env.RELAY_DB = resolve(filename);
process.env.RELAY_DB_READ_ONLY = '1';

const [{ one }, { snapshot }] = await Promise.all([import('../../db.mjs'), import('../../workspace.mjs')]);
const getActor = () => one(`SELECT member.person_id AS id, member.role, member.workspace_id
  FROM accounts AS account JOIN active_workspace_members AS member ON member.person_id = account.person_id
  WHERE account.email = ?`, account);
if (!getActor()) throw new Error('RELAY_MCP_ACCOUNT must identify an existing Relay account.');

const server = createRelayMcp({ snapshot, getActor, relayUrl });
await server.connect(new StdioServerTransport());
