import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { notifySubscribers } from './notifications.mjs';
import { customerStatuses } from './public/customer-fields.js';
import { assert, externalUrl, string } from './validation.mjs';
import { canSeeCustomer, canSeeTeam, teamReviewer } from './workspace.mjs';

export function visibleCustomers(actor) {
  const teams = new Map();
  return all('SELECT * FROM customer_accounts ORDER BY name COLLATE NOCASE, id').filter(customer => {
    if (!teams.has(customer.team_id)) teams.set(customer.team_id, canSeeCustomer(actor, customer));
    return teams.get(customer.team_id);
  });
}

// Requests come from people adding them to an issue, and from form submissions linked to a customer. Guests only see the submissions they review.
export function customerSnapshot(actor, issues) {
  const customers = visibleCustomers(actor);
  const visible = new Set(customers.map(customer => customer.id));
  const issueIds = new Set(issues.map(issue => issue.id));
  const submissions = all(`SELECT sub.form_id, sub.request_id, link.customer_id, COALESCE(link.target_issue_id, sub.issue_id) AS issue_id, form.team_id,
    COALESCE(sub.submitted_title, '') AS body, sub.submitter_id AS creator_id, sub.submitted_at AS created_at
    FROM customer_request_links AS link JOIN intake_submissions AS sub ON sub.form_id = link.form_id AND sub.request_id = link.request_id
    JOIN intake_forms AS form ON form.id = sub.form_id WHERE link.customer_id IS NOT NULL`)
    .filter(item => teamReviewer(actor, item.team_id)).map(({ team_id, ...item }) => ({ ...item, id: `${item.form_id}/${item.request_id}`, important: 0 }));
  const added = actor.role === 'guest' ? [] : all('SELECT * FROM customer_needs');
  return { customers, customerNeeds: [...added, ...submissions].filter(item => visible.has(item.customer_id) && issueIds.has(item.issue_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at)) };
}

function amount(value, field) {
  if (value === null || value === undefined || value === '') return null;
  assert(Number.isSafeInteger(value) && value >= 0 && value <= 1e12, `${field} must be a whole number.`);
  return value;
}

// teamId is null for a customer the whole workspace shares.
export function saveCustomerAccount(actor, teamId, id, input) {
  if (teamId) {
    assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
    assert(teamReviewer(actor, teamId), 'Only team reviewers can manage customer accounts.', 403);
  } else assert(actor.role !== 'guest', 'Workspace membership is required to manage customers.', 403);
  return transaction(() => {
    const account = id && one('SELECT * FROM customer_accounts WHERE team_id IS ? AND id = ?', teamId, id);
    assert(!id || account, 'Customer account not found.', 404);
    assert(!account || account.version === input.version, 'This customer changed. Reload it before saving again.', 409);
    if (Object.hasOwn(input, 'archived')) {
      assert(account && typeof input.archived === 'boolean', 'Choose whether to archive this account.');
      if (Boolean(account.archived_at) === input.archived) return { id, version: account.version };
      run('UPDATE customer_accounts SET archived_at = ?, version = version + 1 WHERE id = ?', input.archived ? now() : null, id);
      return { id, version: account.version + 1 };
    }
    assert(!account?.archived_at, 'Restore this customer account before editing it.', 409);
    const given = (key, fallback) => Object.hasOwn(input, key) ? input[key] : account?.[key] ?? fallback;
    const values = {
      name: string(given('name', ''), 120, 'Customer name'),
      website: given('website', null) ? externalUrl(given('website', null)) : null,
      notes: string(given('notes', '') ?? '', 2000, 'Notes', false),
      status: given('status', 'active'),
      tier: string(given('tier', '') ?? '', 40, 'Tier', false) || null,
      revenue: amount(given('revenue', null), 'Revenue'),
      size: amount(given('size', null), 'Size'),
      owner_id: given('owner_id', null) || null,
    };
    assert(customerStatuses.some(status => status.id === values.status), 'Choose a customer status.');
    assert(!values.owner_id || values.owner_id === account?.owner_id || typeof values.owner_id === 'string'
      && one("SELECT 1 FROM active_workspace_members WHERE person_id = ? AND role <> 'guest'", values.owner_id), 'Choose an active workspace member as the owner.');
    assert(!one('SELECT id FROM customer_accounts WHERE team_id IS ? AND id <> ? AND name = ? COLLATE NOCASE', teamId, id || '', values.name),
      teamId ? 'This team already has a customer account with that name.' : 'The workspace already has a customer with that name.', 409);
    const columns = Object.keys(values);
    if (account) run(`UPDATE customer_accounts SET ${columns.map(column => `${column} = ?`).join(', ')}, version = version + 1 WHERE id = ?`, ...Object.values(values), id);
    else {
      id = randomUUID();
      run(`INSERT INTO customer_accounts(id, team_id, ${columns.join(', ')}) VALUES (?, ?, ${columns.map(() => '?').join(', ')})`, id, teamId, ...Object.values(values));
    }
    return { id, version: (account?.version ?? 0) + 1 };
  });
}

// Call with an issue the actor can change.
export function changeCustomerNeed(actor, issue, input, id, remove) {
  assert(actor.role !== 'guest', 'Workspace membership is required to manage customer requests.', 403);
  const customer = key => one('SELECT * FROM customer_accounts WHERE id = ?', key);
  const current = id && one('SELECT * FROM customer_needs WHERE id = ? AND issue_id = ?', id, issue.id);
  assert(!id || current && canSeeCustomer(actor, customer(current.customer_id)), 'Customer request not found.', 404);
  assert(!current || input.version === current.version, 'This request changed. Reopen it before saving again.', 409);
  if (remove) {
    run('DELETE FROM customer_needs WHERE id = ?', id);
    return id;
  }
  const customerId = input.customer_id ?? current?.customer_id;
  const chosen = typeof customerId === 'string' && customer(customerId);
  assert(chosen && canSeeCustomer(actor, chosen) && (!chosen.archived_at || chosen.id === current?.customer_id), 'Choose an active customer.');
  const body = string(input.body ?? current?.body ?? '', 5000, 'Request', false);
  const important = input.important ?? Boolean(current?.important);
  assert(typeof important === 'boolean', 'Choose whether this request is important.');
  const timestamp = now();
  if (current) {
    run('UPDATE customer_needs SET customer_id = ?, body = ?, important = ?, updated_at = ?, version = version + 1 WHERE id = ?', chosen.id, body, Number(important), timestamp, id);
    return id;
  }
  const created = randomUUID();
  run('INSERT INTO customer_needs(id, customer_id, issue_id, body, important, creator_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    created, chosen.id, issue.id, body, Number(important), actor.id, timestamp, timestamp);
  const hidden = all('SELECT person_id AS id, role FROM active_workspace_members').filter(person => !canSeeCustomer(person, chosen)).map(person => person.id);
  notifySubscribers(actor, issue, 'customer_request', new Set(hidden));
  return created;
}
