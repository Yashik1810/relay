import { escape, relayMark } from './accounts.js';

const statuses = { new: 'In Triage', open: 'Open', resolved: 'Resolved', closed: 'Closed', unavailable: 'Tracking unavailable' };
const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const deadlineFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const responseLabels = { pending: 'Awaiting reply', soon: 'Reply due soon', overdue: 'Reply overdue', met: 'Replied on time', late: 'Replied late', paused: 'Response target paused' };
const resolutionLabels = { pending: 'Awaiting resolution', soon: 'Resolution due soon', overdue: 'Resolution overdue', met: 'Resolved on time', late: 'Resolved late', paused: 'Resolution target paused' };
export const requestLink = (form, id) => `#requests/${encodeURIComponent(form)}/${encodeURIComponent(id)}`;
export const followupLink = token => `#follow-up/${encodeURIComponent(token)}`;

function responseState(target, time = Date.now()) {
  if (!target) return '';
  if (target.responded_at !== null) return target.responded_at <= target.due_at ? 'met' : 'late';
  if (target.paused) return 'paused';
  if (time >= target.due_at) return 'overdue';
  return target.remind_at && time >= target.remind_at ? 'soon' : 'pending';
}

export function responseBadge(target, withDate = false, kind = 'response') {
  const state = responseState(target);
  if (!state) return '';
  const date = deadlineFormat.format(target.due_at);
  const [label, labels] = kind === 'resolution' ? ['Resolution', resolutionLabels] : ['Response', responseLabels];
  return `<span class="response-target" data-target-kind="${kind}" data-response-state="${state}" title="${label} deadline ${escape(date)}">${labels[state]}</span>${withDate ? ` <time datetime="${new Date(target.due_at).toISOString()}">${escape(date)}</time>` : ''}`;
}

function issueLink(issue) {
  if (!issue) return 'Unavailable';
  return `<a href="#issues?issue=${encodeURIComponent(issue.identifier)}">${escape(issue.identifier)} · ${escape(issue.title)}</a>`;
}

function countText(count) {
  return `${count} ${count === 1 ? 'request' : 'requests'}`;
}

const option = (id, name, chosen) => `<option value="${escape(id)}"${id === chosen ? ' selected' : ''}>${escape(name)}</option>`;

export function requestRows(state, teams, filters) {
  const query = filters.query.trim().toLowerCase();
  const accounts = new Map(state.customers.map(account => [account.id, account]));
  const teamNames = new Map(teams.map(team => [team.id, team.name]));
  const rows = state.requests.filter(request => {
    if ((filters.team && request.team_id !== filters.team) || (filters.status && request.status !== filters.status)
      || (filters.account && request.customer_id !== filters.account) || (filters.response && responseState(request.response_target) !== filters.response)
      || (filters.resolution && responseState(request.resolution_target) !== filters.resolution)) return false;
    return !query || [request.title, request.form_name, accounts.get(request.customer_id)?.name, request.original?.identifier, request.resolution?.identifier]
      .some(value => value?.toLowerCase().includes(query));
  });
  return rows.length ? `<ul class="customer-rows">${rows.map(request => `<li>
    <a href="${requestLink(request.form_id, request.request_id)}"><span class="customer-row-main"><strong>${escape(request.title)}</strong>
      <small>${[accounts.get(request.customer_id)?.name, teamNames.get(request.team_id), request.form_name].filter(Boolean).map(escape).join(' · ')}</small></span>
      <span class="customer-row-status"><span class="subtle-tag">${statuses[request.status]}</span>${responseBadge(request.response_target)}
        ${responseBadge(request.resolution_target, false, 'resolution')}</span>
      ${request.unread ? '<span class="customer-unread" aria-label="Unread messages">Unread</span>' : ''}
      <time datetime="${escape(request.submitted_at)}">${format.format(new Date(request.submitted_at))}</time>
    </a></li>`).join('')}</ul>` : `<div class="empty"><strong>${state.requests.length ? 'No matching requests' : 'No requests yet'}</strong>
    <p>${state.requests.length ? 'Try another filter or search.' : 'Requests you submit or review will appear here.'}</p></div>`;
}

export function requestDirectory(state, teams, filters, tab) {
  const reviewers = teams.filter(team => team.is_team_member);
  const accountControls = reviewers.length > 0 || state.customers.length > 0;
  const archived = tab === 'archived-accounts';
  const accountsTab = archived || tab === 'accounts';
  const tabs = `<nav class="tabs" aria-label="Customer requests">
    <a class="tab ${accountsTab ? '' : 'current'}" href="#requests"${accountsTab ? '' : ' aria-current="page"'}>Requests</a>
    ${accountControls ? `<a class="tab ${tab === 'accounts' ? 'current' : ''}" href="#requests?tab=accounts"${tab === 'accounts' ? ' aria-current="page"' : ''}>Accounts</a>
      <a class="tab ${archived ? 'current' : ''}" href="#requests?tab=archived-accounts"${archived ? ' aria-current="page"' : ''}>Archived accounts</a>` : ''}</nav>`;
  if (accountsTab && accountControls) {
    const names = new Map(teams.map(team => [team.id, team.name]));
    const counts = new Map();
    for (const item of state.requests) if (item.customer_id) counts.set(item.customer_id, (counts.get(item.customer_id) || 0) + 1);
    const accounts = state.customers.filter(item => Boolean(item.archived_at) === archived);
    return `<div class="tracker-bar customer-toolbar">${tabs}${!archived && reviewers.length ? '<button type="button" class="button primary compact" data-action="create-customer-account">New customer account</button>' : ''}</div>
      ${accounts.length ? `<ul class="customer-rows settings-list">${accounts.map(item => `<li>
        <div class="settings-identity"><strong>${escape(item.name)}</strong><span>${escape(names.get(item.team_id))}${item.notes ? ' · ' + escape(item.notes) : ''}</span></div>
        <div class="settings-actions">${item.website ? `<a class="button compact" href="${escape(item.website)}" rel="noreferrer" target="_blank">Website</a>` : ''}
          <button type="button" class="button compact" data-action="filter-customer-account" data-id="${item.id}">${countText(counts.get(item.id) || 0)}</button>
          ${archived ? '' : `<button type="button" class="button compact" data-action="edit-customer-account" data-id="${item.id}" aria-label="Edit ${escape(item.name)}">Edit</button>`}
          <button type="button" class="button compact" data-action="change-customer-account-lifecycle" data-id="${item.id}"
            aria-label="${archived ? 'Restore' : 'Archive'} ${escape(item.name)}">${archived ? 'Restore' : 'Archive'}</button></div></li>`).join('')}</ul>`
        : archived ? '<div class="empty"><strong>No archived customer accounts</strong></div>'
          : '<div class="empty"><strong>No customer accounts</strong><p>Create an account to group requests from the same customer.</p></div>'}`;
  }
  return `<div class="tracker-bar customer-toolbar">${tabs}<div class="customer-filters">
    <input type="search" data-request-filter="query" value="${escape(filters.query)}" placeholder="Search requests…" aria-label="Search requests">
    <select data-request-filter="team" aria-label="Request team">${option('', 'All teams', filters.team)}${teams.map(team => option(team.id, team.name, filters.team)).join('')}</select>
    <select data-request-filter="status" aria-label="Request status">${option('', 'All statuses', filters.status)}${Object.entries(statuses).map(([id, label]) => option(id, label, filters.status)).join('')}</select>
    ${state.requests.some(item => item.response_target) ? `<select data-request-filter="response" aria-label="Response deadline">${option('', 'All response states', filters.response)}
      ${Object.entries(responseLabels).map(([id, label]) => option(id, label, filters.response)).join('')}</select>` : ''}
    ${state.requests.some(item => item.resolution_target) ? `<select data-request-filter="resolution" aria-label="Resolution deadline">${option('', 'All resolution states', filters.resolution)}
      ${Object.entries(resolutionLabels).map(([id, label]) => option(id, label, filters.resolution)).join('')}</select>` : ''}
    ${state.customers.length ? `<select data-request-filter="account" aria-label="Customer account">${option('', 'All customers', filters.account)}
      ${state.customers.map(item => option(item.id, item.name, filters.account)).join('')}</select>` : ''}</div></div>
    <div id="customer-request-results">${requestRows(state, teams, filters)}</div>`;
}

function requestConversation(item, draft = '') {
  const messages = item.messages || [];
  return `<section aria-labelledby="request-conversation" class="request-conversation"><h3 id="request-conversation">Conversation</h3>
    ${messages.length ? `<ol class="request-messages">${messages.map(message => `<li><header>
      <strong>${message.author_role === 'reviewer' ? 'Support team' : 'Requester'}</strong><time datetime="${escape(message.created_at)}">${format.format(new Date(message.created_at))}</time>
      </header><p>${escape(message.body)}</p></li>`).join('')}</ol>` : '<p class="muted">No messages yet.</p>'}
    ${item.can_message ? `<form id="customer-message-form"><label class="form-field">Message<textarea name="body" rows="3" maxlength="3000" required>${escape(draft)}</textarea></label>
      <div class="intake-footer"><p class="form-error" role="alert"></p><button type="submit" class="button primary">Send message</button></div></form>` : ''}</section>`;
}

export function requestDetail(item, team, customer, draft) {
  const contact = [item.contact_name, item.contact_email].filter(Boolean).map(escape).join(' · ');
  const value = answer => typeof answer.value === 'boolean' ? answer.value ? 'Yes' : 'No'
    : Array.isArray(answer.value) ? answer.value.join(', ') : answer.value;
  return `<article class="customer-request-detail">
    <a href="#requests" class="intake-back">Customer requests</a>
    <header><div><h2>${escape(item.title)}</h2><span class="subtle-tag">${statuses[item.status]}</span></div>
    ${item.can_manage ? `<div class="settings-actions"><button type="button" class="button compact" data-action="manage-customer-request">Manage links</button>
      ${item.channel === 'shared_link' ? '<button type="button" class="button compact" data-action="manage-request-followup">Follow-up link</button>' : ''}</div>` : ''}</header>
    <dl class="customer-request-meta">
      <div><dt>Team</dt><dd>${escape(team?.name || '')}</dd></div>
      <div><dt>Source</dt><dd>${escape(item.form_name)} · ${item.channel === 'shared_link' ? 'Shared link' : 'Workspace form'}</dd></div>
      <div><dt>Submitted</dt><dd>${format.format(new Date(item.submitted_at))}</dd></div>
      ${customer ? `<div><dt>Customer</dt><dd>${escape(customer.name)}${customer.archived_at ? ' · Archived' : ''}</dd></div>` : ''}
      ${contact ? `<div><dt>Submitted contact</dt><dd>${contact}</dd></div>` : ''}
      ${item.response_target ? `<div><dt>First response deadline</dt><dd>${responseBadge(item.response_target, true)}</dd></div>` : ''}
      ${item.resolution_target ? `<div><dt>Resolution deadline</dt><dd>${responseBadge(item.resolution_target, true, 'resolution')}</dd></div>` : ''}
      <div><dt>Submitted issue</dt><dd>${issueLink(item.original)}</dd></div>
      ${item.resolution?.id !== item.original?.id || item.linked_issue ? `<div><dt>Tracking issue</dt><dd>${issueLink(item.resolution)}</dd></div>` : ''}
    </dl>
    <section aria-labelledby="request-answers"><h3 id="request-answers">Original answers</h3>
      ${item.answers.length ? `<dl class="customer-request-meta">${item.answers.map(answer => `<div><dt>${escape(answer.label)}</dt><dd>${escape(value(answer))}</dd></div>`).join('')}</dl>`
        : '<p class="muted">This form contained a title only.</p>'}</section>${requestConversation(item, draft)}
  </article>`;
}

export function publicFollowupPage(state, draft) {
  const brand = `<div class="intake-brand">${relayMark}<span>Relay</span></div>`;
  if (state.error) return `<div class="intake-page">${brand}<section class="intake-card"><h1>Request unavailable</h1>
    <p role="alert">${escape(state.error)}</p><button type="button" class="button" data-followup-refresh>Try again</button></section></div>`;
  if (!state.item) return `<div class="intake-page">${brand}<p role="status">Loading request…</p></div>`;
  const item = state.item;
  return `<div class="intake-page">${brand}<article class="intake-card public-followup"><header>
    <div><h1>${escape(item.title)}</h1><span class="subtle-tag">${statuses[item.status]}</span></div>
    <button type="button" class="button compact" data-followup-refresh>Refresh</button></header>
    <p class="muted">Submitted ${format.format(new Date(item.submitted_at))}</p>${requestConversation(item, draft)}</article></div>`;
}

export function trackingIssueOptions(issues, value, selected, linked) {
  const query = value.trim().toLowerCase();
  const matches = issues.filter(issue => !query || `${issue.identifier} ${issue.title}`.toLowerCase().includes(query)).slice(0, 40);
  const keep = issues.find(issue => issue.id === selected) || (linked?.id === selected ? linked : null);
  if (keep && !matches.some(issue => issue.id === selected)) matches.unshift(keep);
  return option('', 'Follow the submitted issue', selected) + matches.map(issue => option(issue.id, `${issue.identifier} · ${issue.title}`, selected)).join('');
}
