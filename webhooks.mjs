import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { all, db, now, one, run, transaction } from './db.mjs';
import { commentRecord, issueRecord, personRecord, projectRecord } from './api-records.mjs';
import { assert, externalUrl, string } from './validation.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';
import { canSeeTeam, projectTeamIds } from './workspace.mjs';

const webhookLimit = 20;
const resources = ['Issue', 'Comment', 'Project'];
const retryDelays = [60_000, 3_600_000, 6 * 3_600_000];
const retention = 7 * 86_400_000;
const newSecret = () => `whsec_${randomBytes(32).toString('base64url')}`;

// Holds who is behind the current request, so a recorded change can name them.
export const requestActor = new AsyncLocalStorage();
db.function('relay_actor', () => requestActor.getStore()?.id ?? null);

const issueFields = ['title', 'description', 'team_id', 'status_id', 'priority', 'assignee_id', 'project_id', 'milestone_id', 'cycle_id', 'parent_id', 'due_date', 'estimate', 'archived_at'];
const projectFields = ['name', 'summary', 'description', 'status', 'priority', 'lead_id', 'start_date', 'target_date', 'archived_at'];
const listening = 'EXISTS (SELECT 1 FROM webhooks WHERE enabled = 1)';
const record = (type, id, action, before = 'NULL') => `INSERT INTO webhook_events(type, entity_id, action, before, actor_id, created_at)
  VALUES ('${type}', ${id}, ${action}, ${before}, relay_actor(), CAST(unixepoch('subsec') * 1000 AS INTEGER));`;
const labelsBefore = (issue, change) => `json_object('label_ids', json((SELECT json_group_array(label_id)
  FROM (SELECT label_id FROM issue_labels WHERE issue_id = ${issue} ${change} ORDER BY label_id))))`;

// Temporary triggers see every write this server makes, including bulk edits and automations.
// They end with this connection, so imports and other tools that open the file don't send webhooks.
function watch(table, type, fields) {
  db.exec(`CREATE TEMP TRIGGER webhook_${table}_created AFTER INSERT ON main.${table} WHEN ${listening} BEGIN ${record(type, 'NEW.id', "'create'")} END;
    CREATE TEMP TRIGGER webhook_${table}_changed AFTER UPDATE OF ${fields.join(', ')} ON main.${table}
      WHEN ${listening} AND (${fields.map(field => `OLD.${field} IS NOT NEW.${field}`).join(' OR ')}) BEGIN
      ${record(type, 'NEW.id', "'update'", `json_object(${fields.map(field => `'${field}', OLD.${field}`).join(', ')})`)} END;
    CREATE TEMP TRIGGER webhook_${table}_removed AFTER UPDATE OF deleted_at ON main.${table}
      WHEN ${listening} AND (OLD.deleted_at IS NULL) <> (NEW.deleted_at IS NULL) BEGIN
      ${record(type, 'NEW.id', "CASE WHEN NEW.deleted_at IS NULL THEN 'restore' ELSE 'remove' END")} END;`);
}
watch('issues', 'Issue', issueFields);
watch('projects', 'Project', projectFields);
db.exec(`CREATE TEMP TRIGGER webhook_label_added AFTER INSERT ON main.issue_labels WHEN ${listening} BEGIN
    ${record('Issue', 'NEW.issue_id', "'update'", labelsBefore('NEW.issue_id', 'AND label_id <> NEW.label_id'))} END;
  CREATE TEMP TRIGGER webhook_label_removed AFTER DELETE ON main.issue_labels WHEN ${listening} BEGIN
    ${record('Issue', 'OLD.issue_id', "'update'", labelsBefore('OLD.issue_id', 'UNION SELECT OLD.label_id'))} END;
  CREATE TEMP TRIGGER webhook_comment_created AFTER INSERT ON main.activity WHEN NEW.kind = 'comment' AND ${listening} BEGIN
    ${record('Comment', 'NEW.id', "'create'")} END;
  CREATE TEMP TRIGGER webhook_comment_changed AFTER UPDATE OF body, deleted_at, resolved_at ON main.activity
    WHEN NEW.kind = 'comment' AND ${listening} AND (OLD.body <> NEW.body OR OLD.deleted_at IS NOT NEW.deleted_at OR OLD.resolved_at IS NOT NEW.resolved_at) BEGIN
    ${record('Comment', 'NEW.id', "CASE WHEN NEW.deleted_at IS NULL THEN 'update' ELSE 'remove' END", "json_object('body', OLD.body, 'resolved_at', OLD.resolved_at)")} END;`);

function mergeEvents(events) {
  const { type, entity_id: id, actor_id: actor, created_at: created } = events[0];
  const actions = events.map(event => event.action);
  const action = actions.at(-1) === 'remove' ? 'remove' : actions.includes('create') ? 'create' : actions.includes('restore') ? 'restore' : 'update';
  if (action === 'remove' && actions[0] === 'create') return null;
  const before = Object.assign({}, ...events.map(event => JSON.parse(event.before || '{}')).reverse());
  return { type, id, actor, created, action, before };
}

function currentFields({ type, id }) {
  if (type === 'Comment') {
    const row = one('SELECT * FROM activity WHERE id = ?', Number(id));
    const issue = row && one('SELECT team_id FROM issues WHERE id = ? AND deleted_at IS NULL', row.issue_id);
    return issue && { row, teams: [issue.team_id] };
  }
  const row = one(`SELECT * FROM ${type === 'Issue' ? 'issues' : 'projects'} WHERE id = ?`, id);
  if (!row) return null;
  if (type === 'Issue') row.label_ids = all('SELECT label_id FROM issue_labels WHERE issue_id = ? ORDER BY label_id', id).map(link => link.label_id);
  return { row, teams: type === 'Issue' ? [row.team_id] : projectTeamIds(id) };
}

// Changes made together become one delivery per record, person, and webhook.
function queueDeliveries(time) {
  if (!one('SELECT 1 FROM webhook_events LIMIT 1')) return;
  transaction(() => {
    const events = all('SELECT * FROM webhook_events ORDER BY id');
    run('DELETE FROM webhook_events');
    run('DELETE FROM webhook_deliveries WHERE created_at < ?', time - retention);
    const webhooks = all('SELECT * FROM webhooks WHERE enabled = 1').map(hook => ({ ...hook, resources: JSON.parse(hook.resources) }));
    const owner = one("SELECT person_id AS id, role FROM active_workspace_members WHERE role = 'owner'");
    for (const group of Map.groupBy(events, event => `${event.type}/${event.entity_id}/${event.actor_id}`).values()) {
      const change = mergeEvents(group);
      const current = change && currentFields(change);
      if (!current) continue;
      const { row } = current;
      const previous = Object.fromEntries(Object.entries(change.before).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(row[field])));
      if (change.action === 'update' && !Object.keys(previous).length) continue;
      for (const hook of webhooks) {
        // A webhook for all teams leaves private teams out.
        const canSee = team => hook.team_id ? team === hook.team_id && canSeeTeam(owner, team)
          : Boolean(one("SELECT 1 FROM teams WHERE id = ? AND visibility = 'workspace' AND deleted_at IS NULL", team));
        if (hook.created_at > change.created || !hook.resources.includes(change.type) || !current.teams.some(canSee)) continue;
        const data = change.type === 'Issue' ? issueRecord(row, canSee) : change.type === 'Project' ? projectRecord(row, canSee) : commentRecord(row);
        queue(hook.id, { action: change.action, type: change.type, actor: personRecord(change.actor), created_at: new Date(change.created).toISOString(),
          data, ...(change.action === 'update' ? { updated_from: previous } : {}), url: data.url }, time);
      }
    }
  });
}

function queue(webhookId, payload, time) {
  const id = randomUUID();
  run('INSERT INTO webhook_deliveries(id, webhook_id, event, payload, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id, webhookId, `${payload.type} ${payload.action}`, JSON.stringify(payload), time, time);
  return id;
}

async function attempt(hook, delivery, fetcher, time) {
  const payload = JSON.parse(delivery.payload);
  const body = JSON.stringify({ ...payload, webhook_id: hook.id, webhook_timestamp: Date.now() });
  let code = null;
  let error = null;
  try {
    const response = await fetcher(hook.url, { method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(5_000), headers: {
      'Content-Type': 'application/json; charset=utf-8', 'User-Agent': 'Relay-Webhook', 'Relay-Delivery': delivery.id, 'Relay-Event': payload.type,
      'Relay-Signature': createHmac('sha256', hook.secret).update(body).digest('hex') } });
    code = response.status;
    await response.body?.cancel();
    if (!response.ok) error = `The address answered with ${code}.`;
  } catch (failure) {
    error = failure.name === 'TimeoutError' ? 'The address didn’t answer within 5 seconds.' : 'Relay couldn’t connect to the address.';
  }
  const attempts = delivery.attempts + 1;
  const delay = payload.type === 'Webhook' ? undefined : retryDelays[attempts - 1];
  const status = !error ? 'delivered' : delay ? 'pending' : 'failed';
  transaction(() => {
    run('UPDATE webhook_deliveries SET status = ?, attempts = ?, response_code = ?, error = ?, next_attempt_at = ?, attempted_at = ? WHERE id = ?',
      status, attempts, code, error, time + (delay ?? 0), time, delivery.id);
    // Stop sending to an address that failed every attempt and hasn't accepted anything since.
    if (status === 'failed' && payload.type !== 'Webhook' && !one(`SELECT 1 FROM webhook_deliveries WHERE webhook_id = ? AND status = 'delivered' AND attempted_at >= ?`, hook.id, delivery.created_at)) {
      run('UPDATE webhooks SET enabled = 0, stopped = 1, version = version + 1 WHERE id = ?', hook.id);
    }
  });
  return { delivered: !error, error };
}

let delivering = false;

export async function deliverWebhooks(fetcher = fetch, time = Date.now()) {
  if (delivering) return;
  delivering = true;
  try {
    queueDeliveries(time);
    await Promise.all(all('SELECT * FROM webhooks WHERE enabled = 1').map(async hook => {
      const due = all(`SELECT * FROM webhook_deliveries WHERE webhook_id = ? AND status = 'pending' AND next_attempt_at <= ? ORDER BY created_at, rowid LIMIT 50`, hook.id, time);
      for (const delivery of due) {
        if (!one('SELECT 1 FROM webhooks WHERE id = ? AND enabled = 1 AND version = ?', hook.id, hook.version)) break;
        if (!(await attempt(hook, delivery, fetcher, time)).delivered) break;
      }
    }));
  } finally {
    delivering = false;
  }
}

const requireOwner = actor => assert(actor.role === 'owner', 'Only the workspace owner can manage webhooks.', 403);

function ownedWebhook(actor, id, version) {
  requireOwner(actor);
  const hook = one('SELECT * FROM webhooks WHERE id = ?', id);
  assert(hook, 'Webhook not found.', 404);
  assert(version === undefined || version === hook.version, 'This webhook changed. Reopen it and try again.', 409);
  return hook;
}

export function listWebhooks(actor) {
  requireOwner(actor);
  return all('SELECT id, name, url, resources, team_id, enabled, stopped, version FROM webhooks ORDER BY created_at, id').map(hook => ({
    ...hook, resources: JSON.parse(hook.resources),
    deliveries: all(`SELECT id, event, status, attempts, response_code, error, created_at, attempted_at, next_attempt_at FROM webhook_deliveries
      WHERE webhook_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 10`, hook.id),
  }));
}

export function saveWebhook(actor, input, id) {
  requireOwner(actor);
  return transaction(() => {
    const current = id && ownedWebhook(actor, id, input.version ?? null);
    const name = string(input.name, 60, 'Name');
    const url = externalUrl(input.url);
    const { protocol, hostname } = new URL(url);
    assert(protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(hostname), 'Use an https address. Plain http works only for this computer.');
    const chosen = Array.isArray(input.resources) ? resources.filter(type => input.resources.includes(type)) : [];
    assert(chosen.length, 'Choose at least one kind of change to send.');
    const team = input.team_id || null;
    assert(team === null || typeof team === 'string' && canSeeTeam(actor, team), 'Choose an accessible team.');
    const enabled = Number(input.enabled ?? true);
    if (current) {
      run('UPDATE webhooks SET name = ?, url = ?, resources = ?, team_id = ?, enabled = ?, stopped = 0, version = version + 1 WHERE id = ?',
        name, url, JSON.stringify(chosen), team, enabled, id);
      recordWorkspaceAudit(actor, 'webhook_changed', { id, name }, `${enabled ? 'Sends' : 'Paused. Would send'} ${chosen.join(', ')} changes to ${new URL(url).host}`);
      return { id };
    }
    assert(one('SELECT count(*) AS total FROM webhooks').total < webhookLimit, `Create up to ${webhookLimit} webhooks.`, 409);
    const hook = { id: randomUUID(), secret: newSecret() };
    run('INSERT INTO webhooks(id, name, url, secret, resources, team_id, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      hook.id, name, url, hook.secret, JSON.stringify(chosen), team, enabled, Date.now());
    recordWorkspaceAudit(actor, 'webhook_created', { id: hook.id, name }, `Sends ${chosen.join(', ')} changes to ${new URL(url).host}`);
    return hook;
  });
}

export function replaceWebhookSecret(actor, id) {
  return transaction(() => {
    const hook = ownedWebhook(actor, id);
    const secret = newSecret();
    run('UPDATE webhooks SET secret = ?, version = version + 1 WHERE id = ?', secret, id);
    recordWorkspaceAudit(actor, 'webhook_changed', hook, 'Replaced the signing secret');
    return { id, secret };
  });
}

export function removeWebhook(actor, id) {
  return transaction(() => {
    const hook = ownedWebhook(actor, id);
    run('DELETE FROM webhooks WHERE id = ?', id);
    recordWorkspaceAudit(actor, 'webhook_removed', hook, `Stopped sending to ${new URL(hook.url).host}`);
    return { removed: true };
  });
}

export async function testWebhook(actor, id, fetcher = fetch) {
  const hook = ownedWebhook(actor, id);
  const time = Date.now();
  const delivery = queue(id, { action: 'test', type: 'Webhook', actor: personRecord(actor.id), created_at: now(), data: { id, name: hook.name } }, time);
  return attempt(hook, one('SELECT * FROM webhook_deliveries WHERE id = ?', delivery), fetcher, time);
}
