# Relay API

The API answers at `http://127.0.0.1:4173/api/v1` on the computer running Relay. Requests and responses use JSON.

## Sign in

Create a key from the account menu under **API keys**, and send it with every request:

```sh
curl http://127.0.0.1:4173/api/v1/issues?team=ENG \
  -H "Authorization: Bearer $RELAY_API_KEY"
```

A key has the same access as the person who created it, and stops working if they leave the workspace or become a guest. A **Read only** key can't make changes. Keep keys out of source control, and revoke any that may have been seen by someone else.

## Addresses

| Request | Result |
| --- | --- |
| `GET /me` | The person behind the key |
| `GET /teams` | Teams with their statuses |
| `GET /users`, `/labels`, `/cycles` | People, labels, and cycles |
| `GET /projects`, `/projects/:id` | Projects |
| `GET /projects/:id/comments` | Comments on a project |
| `POST /projects/:id/comments` | Add a comment with `body` and an optional `reply_to_id` |
| `GET /issues` | Issues, most recently updated first |
| `GET /issues/:id` | One issue, by ID or by identifier such as `ENG-123` |
| `POST /issues` | Create an issue |
| `PATCH /issues/:id` | Change an issue |
| `DELETE /issues/:id` | Delete an issue. It can be recovered in Relay for 30 days |
| `GET /issues/:id/comments` | Comments on an issue |
| `POST /issues/:id/comments` | Add a comment with `body` and an optional `reply_to_id` |
| `GET /customers` | Customers the person can see |
| `GET /issues/:id/requests`, `/projects/:id/requests` | Customer requests added to an issue or project. Form submissions aren't included |
| `POST /issues/:id/requests`, `/projects/:id/requests` | Add a request with `customer_id`, `body`, and an optional `important` |

Comments include `quote` when they point at text in the description, and `resolved_at` and `resolved_by` on the first comment of a resolved thread.

Results are in `data`. `GET /issues` and `GET /projects` return up to `limit` records (50 unless you choose 1 to 100). When there are more, send `next_cursor` back as `cursor`.

### Filter issues

| Filter | Value |
| --- | --- |
| `team` | Team ID or key such as `ENG` |
| `status` | Status ID |
| `status_type` | `triage`, `backlog`, `unstarted`, `started`, `completed`, or `canceled` |
| `assignee` | Person ID, `me`, or `none` |
| `project`, `label` | ID |
| `query` | Words in the title, or an exact identifier |
| `updated_since` | Date and time, such as `2026-01-31T09:00:00Z` |
| `archived` | `false` (default), `true`, or `all` |

### Create or change an issue

```sh
curl http://127.0.0.1:4173/api/v1/issues \
  -H "Authorization: Bearer $RELAY_API_KEY" -H "Content-Type: application/json" \
  -d '{"team_id": "ENG", "title": "Fix the export", "priority": 2}'
```

`POST` needs `team_id` and `title`. Both `POST` and `PATCH` accept `title`, `description`, `status_id`, `priority` (0 none, 1 urgent, 2 high, 3 medium, 4 low), `assignee_id`, `project_id`, `milestone_id`, `cycle_id`, `parent_id`, `due_date`, `estimate`, and `label_ids`. Send `null` to clear an optional field. `label_ids` replaces the whole list.

To avoid overwriting someone else's change, include the issue's `updated_at` as `if_updated_at`. Relay answers `409` if the issue has changed since. To archive or restore an issue, send `{"archived": true}` or `{"archived": false}` on its own.

### Errors

Errors have a message in `error`.

| Status | Meaning |
| --- | --- |
| `400` | Something in the request needs fixing |
| `401` | The key is missing, wrong, or revoked |
| `403` | The key or person can't do this |
| `404` | The record doesn't exist, or the person can't see it |
| `409` | The record changed, or its current state prevents this |

## Webhooks

The workspace owner creates webhooks under **Workspace settings → API and webhooks**. Relay sends a `POST` within a few seconds of a change to an issue, issue comment, or project, including changes made by automations and GitHub.

```json
{
  "action": "update",
  "type": "Issue",
  "actor": { "id": "…", "name": "Sam" },
  "created_at": "2026-01-31T09:00:00.000Z",
  "data": { "identifier": "ENG-123", "title": "Fix the export", "status": { "name": "Done", "type": "completed" } },
  "updated_from": { "status_id": "…" },
  "url": "http://127.0.0.1:4173/#issues?issue=ENG-123",
  "webhook_id": "…",
  "webhook_timestamp": 1769850000000
}
```

- `action` is `create`, `update`, `remove`, or `restore`. Archiving is an `update` to `archived_at`.
- `data` has the same shape as the API's records, shortened above.
- `updated_from` has the previous values of the fields that changed. Changes one person makes to a record at about the same time arrive together.
- `actor` is the person whose request led to the change, or `null` when Relay made it on its own.
- **Send test** sends `"type": "Webhook"` and `"action": "test"`.

A webhook for all teams leaves out private teams. Choose a private team to send its changes. Importing a Linear workspace doesn't send webhooks.

### Check the signature

`Relay-Signature` is the HMAC-SHA256 of the raw request body in hex, using the webhook's signing secret. Check it before trusting a delivery, and ignore deliveries whose `webhook_timestamp` is more than a minute old.

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function fromRelay(rawBody, signature, secret) {
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const received = Buffer.from(signature ?? '', 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected)
    && Math.abs(Date.now() - JSON.parse(rawBody).webhook_timestamp) < 60_000;
}
```

### Retries

Answer with any `2xx` status within 5 seconds. Otherwise Relay tries again after 1 minute, 1 hour, and 6 hours. If all four attempts fail and nothing else has been accepted in that time, Relay turns the webhook off. `Relay-Delivery` stays the same across attempts, so use it to skip deliveries you've already handled. Retries can arrive out of order. Delivery history is kept for 7 days.

## Settings

Set `RELAY_URL` in `.env` if links in the API and webhooks should use another address.
