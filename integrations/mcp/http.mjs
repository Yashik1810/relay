import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createRelayMcp, readScope, writeScope } from './tools.mjs';

function httpsUrl(value, name) {
  const raw = value?.trim();
  if (!raw) throw new Error(`Set ${name} to enable the authenticated Relay connector.`);
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} must be an HTTPS URL without credentials, a query, or a fragment.`);
  }
  return { raw, url };
}

function reply(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

export function createOAuthMcpHandler({ snapshot, accountForEmail, mutations, env = process.env }) {
  const { url: resource } = httpsUrl(env.RELAY_MCP_RESOURCE_URL, 'RELAY_MCP_RESOURCE_URL');
  if (resource.pathname !== '/mcp') throw new Error('RELAY_MCP_RESOURCE_URL must end in /mcp.');
  const { raw: issuer } = httpsUrl(env.RELAY_MCP_OAUTH_ISSUER, 'RELAY_MCP_OAUTH_ISSUER');
  const { url: keyUrl } = httpsUrl(env.RELAY_MCP_OAUTH_JWKS_URL, 'RELAY_MCP_OAUTH_JWKS_URL');
  const configured = JSON.parse(env.RELAY_MCP_OAUTH_SUBJECTS || '{}');
  if (!configured || typeof configured !== 'object' || Array.isArray(configured)) throw new Error('RELAY_MCP_OAUTH_SUBJECTS must map OAuth subjects to Relay emails.');
  const accounts = new Map(Object.entries(configured));
  if (!accounts.size || [...accounts].some(([subject, email]) => !subject || typeof email !== 'string' || !email.trim())) {
    throw new Error('RELAY_MCP_OAUTH_SUBJECTS must map OAuth subjects to Relay emails.');
  }
  const jwks = createRemoteJWKSet(keyUrl);
  const metadataPath = '/.well-known/oauth-protected-resource';
  const metadataUrl = new URL(`${metadataPath}/mcp`, resource).href;
  const allowedOrigins = new Set([resource.origin, 'https://chatgpt.com']);
  const relayUrl = new URL(env.RELAY_MCP_URL || 'http://127.0.0.1:4173/');
  if (!['http:', 'https:'].includes(relayUrl.protocol) || relayUrl.username || relayUrl.password) throw new Error('RELAY_MCP_URL must be an HTTP or HTTPS URL without credentials.');
  const metadata = { resource: resource.href, authorization_servers: [issuer], scopes_supported: [readScope, writeScope], bearer_methods_supported: ['header'] };
  const challenge = (scope, reason) => `Bearer resource_metadata="${metadataUrl}"${scope ? `, scope="${scope}"` : ''}${reason ? `, error="${reason}"` : ''}`;

  async function authenticate(header) {
    const token = /^Bearer (\S+)$/i.exec(header)?.[1];
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, jwks, {
        issuer, audience: resource.href, typ: 'at+jwt',
        algorithms: ['RS256', 'ES256'], requiredClaims: ['sub', 'exp'],
      });
      const email = accounts.get(payload.sub);
      if (!email || typeof payload.scope !== 'string') return null;
      return { email: email.trim().toLowerCase(), scopes: new Set(payload.scope.split(' ')) };
    } catch {
      return null;
    }
  }

  return async function handleOAuthMcp(req, res, path) {
    if (path === metadataPath || path === `${metadataPath}/mcp`) {
      if (req.method === 'GET') reply(res, 200, metadata);
      else reply(res, 405, { error: 'Use GET.' }, { Allow: 'GET' });
      return true;
    }
    if (path !== '/mcp') return false;
    if (req.headers.origin && !allowedOrigins.has(req.headers.origin)) {
      reply(res, 403, { error: 'Origin is not allowed.' });
      return true;
    }
    if (req.method !== 'POST') {
      reply(res, 405, { error: 'Use POST for this stateless MCP server.' }, { Allow: 'POST' });
      return true;
    }
    const access = req.headers.authorization ? await authenticate(req.headers.authorization) : null;
    if (req.headers.authorization && !access) {
      reply(res, 401, { error: 'The access token is invalid.' }, { 'WWW-Authenticate': challenge(null, 'invalid_token') });
      return true;
    }
    const server = createRelayMcp({
      snapshot, relayUrl, mutations,
      getActor: () => access && accountForEmail(access.email),
      authorize(actor, scope) {
        if (actor && access.scopes.has(scope)) return null;
        const reason = actor ? 'insufficient_scope' : access ? 'invalid_token' : null;
        return {
          isError: true,
          content: [{ type: 'text', text: actor ? 'This action requires additional Relay permissions.' : 'Sign in to Relay to use this tool.' }],
          _meta: { 'mcp/www_authenticate': [challenge(scope, reason)] },
        };
      },
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.setHeader('Cache-Control', 'no-store');
    res.once('close', () => { void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res);
    return true;
  };
}
