import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { insightsTableCsv } from './insights.mjs';
import { notifySubscribers } from './notifications.mjs';
import { customerStatuses } from './public/customer-fields.js';
import { filterFieldValues, replaceFilterValue } from './public/issue-filters.js';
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
export function customerSnapshot(actor, issues, projects) {
  const customers = visibleCustomers(actor);
  const visible = new Set(customers.map(customer => customer.id));
  const issueIds = new Set(issues.map(issue => issue.id));
  const projectIds = new Set(projects.map(project => project.id));
  const submissions = all(`SELECT sub.form_id, sub.request_id, link.customer_id, COALESCE(link.target_issue_id, sub.issue_id) AS issue_id, form.team_id,
    COALESCE(sub.submitted_title, '') AS body, sub.submitter_id AS creator_id, sub.submitted_at AS created_at
    FROM customer_request_links AS link JOIN intake_submissions AS sub ON sub.form_id = link.form_id AND sub.request_id = link.request_id
    JOIN intake_forms AS form ON form.id = sub.form_id WHERE link.customer_id IS NOT NULL`)
    .filter(item => teamReviewer(actor, item.team_id)).map(({ team_id, ...item }) => ({ ...item, id: `${item.form_id}/${item.request_id}`, important: 0 }));
  const added = actor.role === 'guest' ? [] : all('SELECT * FROM customer_needs');
  return { customers, customerNeeds: [...added, ...submissions].filter(item => visible.has(item.customer_id) && (item.project_id ? projectIds.has(item.project_id) : issueIds.has(item.issue_id)))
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

// Call with an issue or project the actor can change.
export function changeCustomerNeed(actor, kind, item, input, id, remove) {
  assert(actor.role !== 'guest', 'Workspace membership is required to manage customer requests.', 403);
  const customer = key => one('SELECT * FROM customer_accounts WHERE id = ?', key);
  const current = id && one(`SELECT * FROM customer_needs WHERE id = ? AND ${kind}_id = ?`, id, item.id);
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
  run(`INSERT INTO customer_needs(id, customer_id, ${kind}_id, body, important, creator_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    created, chosen.id, item.id, body, Number(important), actor.id, timestamp, timestamp);
  if (kind === 'project') return created;
  const hidden = all('SELECT person_id AS id, role FROM active_workspace_members').filter(person => !canSeeCustomer(person, chosen)).map(person => person.id);
  notifySubscribers(actor, item, 'customer_request', new Set(hidden));
  return created;
}

// Moves everything recorded for one customer to another, fills in details the other one lacks, then deletes the first.
export function mergeCustomers(actor, teamId, id, input) {
  return transaction(() => {
    const [source, target] = [id, input.target_id].map(key => typeof key === 'string' && one('SELECT * FROM customer_accounts WHERE id = ?', key));
    assert(source && source.team_id === teamId && canSeeCustomer(actor, source), 'Customer not found.', 404);
    assert(target && target.id !== source.id && canSeeCustomer(actor, target) && !target.archived_at && (!target.team_id || target.team_id === source.team_id),
      'Choose another active customer that the same people can see.');
    assert(source.version === input.version && target.version === input.target_version, 'One of these customers changed. Review them and try again.', 409);
    const notes = [...new Set([target.notes, source.notes].filter(Boolean))].join('\n\n');
    assert(notes.length <= 2000, 'Together the notes are too long. Shorten them before merging.');
    run('UPDATE customer_needs SET customer_id = ?, version = version + 1 WHERE customer_id = ?', target.id, source.id);
    run('UPDATE customer_request_links SET customer_id = ?, version = version + 1 WHERE customer_id = ?', target.id, source.id);
    for (const view of all('SELECT id, config FROM views')) {
      const config = JSON.parse(view.config);
      if (!filterFieldValues(config.filters, 'customer').includes(source.id)) continue;
      if (config.filters.customer === source.id) config.filters.customer = target.id;
      if (config.filters.rules) config.filters.rules = replaceFilterValue(config.filters.rules, 'customer', value => value === source.id, target.id);
      run('UPDATE views SET config = ?, version = version + 1 WHERE id = ?', JSON.stringify(config), view.id);
    }
    const filled = ['website', 'tier', 'revenue', 'size', 'owner_id'];
    run(`UPDATE customer_accounts SET ${filled.map(column => `${column} = ?`).join(', ')}, notes = ?, version = version + 1 WHERE id = ?`, ...filled.map(column => target[column] ?? source[column]), notes, target.id);
    run('DELETE FROM customer_accounts WHERE id = ?', source.id);
    return { id: target.id, teamId: target.team_id };
  });
}

const statusName = id => customerStatuses.find(status => status.id === id).name;

export function customersCsv(state) {
  const counts = new Map();
  for (const need of state.customerNeeds) counts.set(need.customer_id, (counts.get(need.customer_id) || 0) + 1);
  const people = new Map(state.people.map(person => [person.id, person.name]));
  const teams = new Map(state.teams.map(team => [team.id, team.name]));
  return insightsTableCsv([['Name', 'Status', 'Tier', 'Revenue', 'Size', 'Owner', 'Website', 'Visible to', 'Requests', 'Notes', 'Archived'],
    ...state.customers.map(customer => [customer.name, statusName(customer.status), customer.tier ?? '', customer.revenue ?? '', customer.size ?? '', people.get(customer.owner_id) ?? '', customer.website ?? '',
      customer.team_id ? `${teams.get(customer.team_id)} reviewers` : 'All members', counts.get(customer.id) || 0, customer.notes, customer.archived_at ?? ''])]);
}

// Requests for one customer, issue, or project.
export function customerNeedsCsv(state, search) {
  const [kind, id] = ['customer', 'issue', 'project'].map(name => [name, search.get(name)]).find(([, value]) => value) || [];
  assert(kind && state[`${kind}s`].some(item => item.id === id), 'Choose a customer, issue, or project to export.', 404);
  const find = rows => new Map(rows.map(row => [row.id, row]));
  const [customers, issues, projects, people, statuses, projectStatuses] = [state.customers, state.issues, state.projects, state.people, state.statuses, state.projectStatuses].map(find);
  return insightsTableCsv([['Customer', 'Customer status', 'Tier', 'Revenue', 'Request', 'Important', 'Added to', 'ID', 'Title', 'Status', 'Added by', 'Added', 'Source'],
    ...state.customerNeeds.filter(need => need[`${kind}_id`] === id).map(need => {
      const customer = customers.get(need.customer_id);
      const issue = issues.get(need.issue_id);
      const project = projects.get(need.project_id);
      return [customer.name, statusName(customer.status), customer.tier ?? '', customer.revenue ?? '', need.body, need.important ? 'Yes' : 'No', issue ? 'Issue' : 'Project', issue?.identifier ?? '', issue?.title ?? project.name,
        (issue ? statuses.get(issue.status_id) : projectStatuses.get(project.status))?.name ?? '', people.get(need.creator_id)?.name ?? '', need.created_at, need.form_id ? 'Form submission' : 'Added in Relay'];
    })]);
}
