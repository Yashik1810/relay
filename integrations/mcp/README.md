# Relay MCP connector

The local connector lets Codex search issues, open an issue by identifier, and list teams, projects, and initiatives. It opens an existing SQLite database in read-only mode and applies the configured Relay account’s team and workspace permissions for every call.

## Set up in Codex

1. Start Relay and set up the account you want the connector to use. Use a dedicated Relay member or guest account if you want to limit team access.
2. In the Relay checkout, run `npm ci --prefix integrations/mcp` with Node.js 24 or later.
3. From the Relay checkout, register the connector with Codex. Replace the example email with the email of the Relay account. Use the absolute database path if Relay runs with a different `RELAY_DB`.

```sh
codex mcp add relay \
  --env RELAY_MCP_DB="$PWD/data/relay.sqlite" \
  --env RELAY_MCP_ACCOUNT=you@example.com \
  -- node "$PWD/integrations/mcp/server.mjs"
```

Restart the Codex session and ask it to find an issue by title or list your projects. Add `--env RELAY_MCP_URL=http://127.0.0.1:4173/` before `--` if links should use a different Relay address.

Account selection for the stdio connector is trusted local configuration. Run it under your own operating system account.

## Enable the authenticated HTTP connector

The optional HTTP connector uses a trusted OAuth issuer. It verifies access tokens on every request and maps each configured OAuth subject to an existing Relay account. Both the OAuth scopes and the account’s current team permissions apply.

1. Set these environment variables on the Relay HTTP server before running `npm start`.

   ```sh
   export RELAY_MCP_RESOURCE_URL=https://mcp.example.com/mcp
   export RELAY_MCP_OAUTH_ISSUER=https://auth.example.com
   export RELAY_MCP_OAUTH_JWKS_URL=https://auth.example.com/jwks
   export RELAY_MCP_OAUTH_SUBJECTS='{"subject-from-your-issuer":"you@example.com"}'
   ```

   Optionally set `RELAY_MCP_URL` to the browser address people use to open Relay issue links.

2. Configure the issuer for authorization code with PKCE. Its JWT access tokens must use `at+jwt`, be signed with RS256 or ES256, and include the issuer, the exact MCP resource URL as the audience, the mapped `sub`, an expiration, and space-separated `scope` values. Register the OAuth client and redirect URI for the client you use.
3. Route `/mcp` and `/.well-known/oauth-protected-resource` (including `/mcp` under that path) through an HTTPS proxy to the local Relay server. Set the upstream `Host` to `localhost` or `127.0.0.1`. Leave the Relay web UI and browser API off this proxy. Connect the OAuth-enabled MCP endpoint to your client. [OpenAI plugin authentication](https://developers.openai.com/plugins/build/auth), [Connect and test a plugin](https://developers.openai.com/plugins/deploy/connect-chatgpt)

| OAuth scope | Available actions |
| --- | --- |
| `relay:read` | Search and read issues, and list accessible teams, projects, and initiatives |
| `relay:issues:write` | Create and update issues, add comments, archive issues after confirmation, and restore archived issues |

Read an existing issue before updating, archiving, or restoring it. These actions check the latest version and reject stale requests. Archiving retains the issue and its activity, and the authenticated account appears in Relay’s activity history. The local stdio connector remains read-only.

## Verify

Run `npm test --prefix integrations/mcp` to exercise the stdio and HTTP connectors against temporary databases. The tests cover private-team isolation, OAuth scopes, stale updates, comments, archive and restore, and activity attribution.
