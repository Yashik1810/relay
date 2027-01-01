import { escape } from './accounts.js';
import { customerStatuses } from './customer-fields.js';

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const whole = new Intl.NumberFormat();
const statusName = id => customerStatuses.find(status => status.id === id)?.name || id;
const requestCount = count => `${count} ${count === 1 ? 'request' : 'requests'}`;
export const customerLink = id => `#requests/customer/${encodeURIComponent(id)}`;

// Requests and distinct customers for each issue, worked out once per workspace refresh.
const summaries = new WeakMap();
export function issueCustomers({ customers, customerNeeds }) {
  if (!summaries.has(customerNeeds)) {
    const accounts = new Map(customers.map(customer => [customer.id, customer]));
    const issues = new Map();
    for (const need of customerNeeds) {
      if (!issues.has(need.issue_id)) issues.set(need.issue_id, { needs: [], customers: new Set(), revenue: 0, important: false });
      const entry = issues.get(need.issue_id);
      const customer = accounts.get(need.customer_id);
      if (!entry.customers.has(customer)) entry.revenue += customer.revenue || 0;
      entry.customers.add(customer);
      entry.needs.push(need);
      entry.important ||= Boolean(need.important);
    }
    summaries.set(customerNeeds, issues);
  }
  return summaries.get(customerNeeds);
}

export function customerTiers(customers) {
  return [...new Map(customers.filter(customer => customer.tier).map(customer => [customer.tier.toLowerCase(), customer.tier])).values()]
    .sort((a, b) => a.localeCompare(b)).map(tier => ({ id: tier, name: tier }));
}

export function customerBadge(entry) {
  if (!entry) return '';
  const names = [...entry.customers].map(customer => customer.name);
  const label = `${names.length === 1 ? 'Customer' : 'Customers'}: ${names.join(', ')}${entry.important ? ' · Important' : ''}`;
  return `<span class="customer-pill ${entry.important ? 'important' : ''}" title="${escape(label)}"><span aria-hidden="true">${entry.important ? '! ' : ''}${names.length === 1 ? escape(names[0]) : `${names.length} customers`}</span><span class="visually-hidden">${escape(label)}</span></span>`;
}

const sorts = {
  name: (a, b) => a.name.localeCompare(b.name),
  requests: (a, b, counts) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0),
  revenue: (a, b) => (b.revenue ?? -1) - (a.revenue ?? -1),
  size: (a, b) => (b.size ?? -1) - (a.size ?? -1),
};
export const customerSortOptions = [{ id: 'name', name: 'Name' }, { id: 'requests', name: 'Most requests' }, { id: 'revenue', name: 'Highest revenue' }, { id: 'size', name: 'Largest' }];

export function customerRows(workspace, filters, archived) {
  const counts = new Map();
  for (const need of workspace.customerNeeds) counts.set(need.customer_id, (counts.get(need.customer_id) || 0) + 1);
  const listed = workspace.customers.filter(customer => Boolean(customer.archived_at) === archived);
  const query = filters.accountQuery.trim().toLowerCase();
  const rows = listed.filter(customer => (!filters.accountStatus || customer.status === filters.accountStatus)
    && (!query || [customer.name, customer.website, customer.tier, customer.notes].some(value => value?.toLowerCase().includes(query))))
    .sort((a, b) => (sorts[filters.accountSort] || sorts.name)(a, b, counts) || sorts.name(a, b));
  if (!rows.length) return `<div class="empty"><strong>${listed.length ? 'No matching customers' : archived ? 'No archived customers' : 'No customers yet'}</strong>
    ${listed.length || archived ? '' : '<p>Add a customer, then record what they ask for on your issues.</p>'}</div>`;
  const owners = new Map(workspace.people.map(person => [person.id, person.name]));
  const teams = new Map(workspace.teams.map(team => [team.id, team.name]));
  return `<ul class="customer-rows">${rows.map(customer => `<li><a href="${customerLink(customer.id)}">
    <span class="customer-row-main"><strong>${escape(customer.name)}</strong>
      <small>${[requestCount(counts.get(customer.id) || 0), customer.revenue === null ? '' : `Revenue ${whole.format(customer.revenue)}`, customer.size === null ? '' : `Size ${whole.format(customer.size)}`,
        owners.get(customer.owner_id), customer.team_id ? `${teams.get(customer.team_id)} only` : ''].filter(Boolean).map(escape).join(' · ')}</small></span>
    <span class="customer-row-status">${customer.tier ? `<span class="subtle-tag">${escape(customer.tier)}</span>` : ''}<span class="subtle-tag">${statusName(customer.status)}</span></span></a></li>`).join('')}</ul>`;
}

// One request, titled with its customer on an issue and with its issue on the customer page.
function needItem(need, title, workspace, { renderMarkdown, editable }) {
  const author = workspace.people.find(person => person.id === need.creator_id)?.name;
  return `<li class="customer-need" data-customer-need="${escape(need.id)}"><div class="customer-need-heading">${title}${need.important ? '<span class="customer-pill important">Important</span>' : ''}
    ${editable && !need.form_id ? `<span class="settings-actions"><button type="button" class="text-button" data-action="edit-customer-need" data-id="${need.id}">Edit</button>
      <button type="button" class="text-button" data-action="remove-customer-need" data-id="${need.id}">Remove</button></span>` : ''}</div>
    ${need.body ? `<div class="markdown-content">${need.form_id ? `<p>${escape(need.body)}</p>` : renderMarkdown(need.body)}</div>` : ''}
    <small class="muted">${author ? `${escape(author)} · ` : ''}<time datetime="${escape(need.created_at)}">${day.format(new Date(need.created_at))}</time>${need.form_id
      ? ` · <a href="#requests/${encodeURIComponent(need.form_id)}/${encodeURIComponent(need.request_id)}">Form submission</a>` : ''}</small></li>`;
}

export function issueCustomerSection(issue, workspace, { editable, renderMarkdown }) {
  const needs = issueCustomers(workspace).get(issue.id)?.needs || [];
  if (!needs.length && !(editable && workspace.customers.some(customer => !customer.archived_at))) return '';
  const names = new Map(workspace.customers.map(customer => [customer.id, customer.name]));
  return `<section class="detail-section issue-customers" aria-labelledby="issue-customers"><div class="detail-section-heading">
    <h3 id="issue-customers" tabindex="-1">Customer requests ${needs.length ? `<span class="lane-count">${needs.length}</span>` : ''}</h3>
    ${editable ? '<button type="button" class="button compact" data-action="add-customer-need">+ Add request</button>' : ''}</div>
    ${needs.length ? `<ul class="customer-needs">${needs.map(need => needItem(need, `<a href="${customerLink(need.customer_id)}">${escape(names.get(need.customer_id))}</a>`, workspace, { renderMarkdown, editable })).join('')}</ul>` : ''}</section>`;
}

export function customerDetail(customer, workspace, { issueHref, statusIcon, renderMarkdown, canEditIssue }) {
  const back = '<a href="#requests?tab=accounts" class="intake-back">Customers</a>';
  if (!customer) return `<article class="customer-request-detail">${back}<h2>Customer unavailable</h2><p>It may have been removed, or you may not have access to it.</p></article>`;
  const issues = new Map(workspace.issues.map(issue => [issue.id, issue]));
  const needs = workspace.customerNeeds.filter(need => need.customer_id === customer.id);
  const fact = (name, value) => `<div><dt>${name}</dt><dd>${value || '<span class="muted">Not set</span>'}</dd></div>`;
  const number = value => value === null ? '' : whole.format(value);
  return `<article class="customer-request-detail">${back}
    <header><div><h2>${escape(customer.name)}</h2>${customer.archived_at ? '<span class="subtle-tag">Archived</span>' : ''}</div><div class="settings-actions">
      ${customer.archived_at ? '' : `<button type="button" class="button compact" data-action="edit-customer-account" data-id="${customer.id}">Edit</button>`}
      <button type="button" class="button compact" data-action="change-customer-account-lifecycle" data-id="${customer.id}">${customer.archived_at ? 'Restore' : 'Archive'}</button></div></header>
    <dl class="customer-request-meta">${fact('Status', statusName(customer.status))}${fact('Tier', escape(customer.tier || ''))}${fact('Revenue', number(customer.revenue))}${fact('Size', number(customer.size))}
      ${fact('Owner', escape(workspace.people.find(person => person.id === customer.owner_id)?.name || ''))}
      ${fact('Website', customer.website ? `<a href="${escape(customer.website)}" target="_blank" rel="noopener noreferrer">${escape(new URL(customer.website).hostname)}</a>` : '')}
      ${fact('Visible to', customer.team_id ? `${escape(workspace.teams.find(team => team.id === customer.team_id)?.name || 'One team')} reviewers` : 'All members')}</dl>
    ${customer.notes ? `<section><h3>Notes</h3><p class="customer-notes">${escape(customer.notes)}</p></section>` : ''}
    <section aria-labelledby="customer-page-requests"><h3 id="customer-page-requests">Requests ${needs.length ? `<span class="lane-count">${needs.length}</span>` : ''}</h3>
      ${needs.length ? `<ul class="customer-needs">${needs.map(need => {
        const issue = issues.get(need.issue_id);
        return needItem(need, `<a href="${issueHref(issue)}">${statusIcon(issue)} <span class="issue-id">${escape(issue.identifier)}</span> ${escape(issue.title)}</a>`, workspace, { renderMarkdown, editable: canEditIssue(issue) });
      }).join('')}</ul>` : '<p class="muted">Open an issue and choose Add request to record what this customer asked for.</p>'}</section></article>`;
}
