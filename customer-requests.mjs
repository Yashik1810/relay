import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { canSeeTeam, recordActivity, teamReviewer, visibleTeams } from './workspace.mjs';
import { assert, externalUrl, string } from './validation.mjs';
import { recordRequestResponse, requestDeadline, requestResolutionDeadline } from './request-sla.mjs';

const requestSelect = `SELECT sub.form_id, sub.request_id, sub.channel, sub.submitter_id, sub.submitted_at, sub.issue_id,
  sub.form_name, sub.answers_json, sub.contact_name, sub.contact_email, form.team_id,
  COALESCE(sub.submitted_title, issue.title) AS title, link.customer_id, link.target_issue_id, link.target_linked_at, COALESCE(link.version, 0) AS version
  FROM intake_submissions AS sub JOIN intake_forms AS form ON form.id = sub.form_id
  JOIN teams AS team ON team.id = form.team_id AND team.deleted_at IS NULL
  JOIN issues AS issue ON issue.id = sub.issue_id AND issue.deleted_at IS NULL
  LEFT JOIN customer_request_links AS link ON link.form_id = sub.form_id AND link.request_id = sub.request_id`;
const messageKey = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function trackingIssue(id) {
  if (!id) return null;
  return one(`SELECT issue.id, issue.identifier, issue.title, issue.team_id, issue.duplicate_of_id, issue.archived_at,
    status.name AS status, status.category FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id
    JOIN teams AS team ON team.id = issue.team_id AND team.deleted_at IS NULL
    WHERE issue.id = ? AND issue.deleted_at IS NULL`, id);
}

function viewableIssue(actor, id) {
  const issue = trackingIssue(id);
  return issue && canSeeTeam(actor, issue.team_id) ? issue : null;
}

function resolutionIssue(issue, find) {
  const seen = new Set();
  while (issue?.duplicate_of_id) {
    if (seen.has(issue.id)) return null;
    seen.add(issue.id);
    issue = find(issue.duplicate_of_id);
  }
  return issue;
}

function issueLink(issue) {
  if (!issue) return null;
  const { duplicate_of_id, archived_at, ...link } = issue;
  return link;
}

function requestStatus(issue) {
  if (!issue) return 'unavailable';
  if (issue.category === 'completed') return 'resolved';
  if (issue.category === 'canceled') return 'closed';
  return issue.category === 'triage' ? 'new' : 'open';
}

function summarize(actor, row, reviewer, original) {
  const target = row.target_issue_id ? viewableIssue(actor, row.target_issue_id) : original;
  const resolution = resolutionIssue(target, id => viewableIssue(actor, id));
  return {
    form_id: row.form_id, request_id: row.request_id, team_id: row.team_id,
    title: row.title, form_name: row.form_name, channel: row.channel, submitted_at: row.submitted_at,
    status: requestStatus(resolution), original: issueLink(original), resolution: issueLink(resolution),
    can_manage: reviewer, version: row.version,
    ...(reviewer ? { customer_id: row.customer_id, linked_issue: issueLink(row.target_issue_id ? target : null),
      contact_name: row.contact_name, contact_email: row.contact_email, response_target: requestDeadline(row.issue_id),
      resolution_target: requestResolutionDeadline(row.issue_id, actor) } : {}),
  };
}

function followupLink(formId, id) {
  return one('SELECT token, version FROM customer_followup_links WHERE form_id = ? AND request_id = ?', formId, id);
}

function conversation(formId, id) {
  return all(`SELECT id, author_role, body, created_at FROM customer_request_messages
    WHERE form_id = ? AND request_id = ? ORDER BY id`, formId, id);
}

function unreadRequestKeys(actor) {
  const rows = all(`SELECT DISTINCT message.form_id, message.request_id FROM customer_request_messages AS message
    LEFT JOIN customer_request_reads AS seen ON seen.form_id = message.form_id AND seen.request_id = message.request_id AND seen.person_id = ?
    WHERE message.author_id IS NOT ? AND message.id > COALESCE(seen.seen_through, 0)`, actor.id, actor.id);
  return new Set(rows.map(row => `${row.form_id}/${row.request_id}`));
}

function accessibleRequest(actor, formId, requestId) {
  const row = one(requestSelect + ' WHERE sub.form_id = ? AND sub.request_id = ?', formId, requestId);
  const original = row && viewableIssue(actor, row.issue_id);
  const reviewer = Boolean(row && teamReviewer(actor, row.team_id));
  assert(original && canSeeTeam(actor, row.team_id) && (reviewer || row.submitter_id === actor.id), 'Request not found.', 404);
  return { row, reviewer, original };
}

export function listCustomerRequests(actor) {
  const teams = visibleTeams(actor);
  const visible = new Set(teams.map(team => team.id));
  const reviewing = new Set(teams.filter(team => team.is_team_member).map(team => team.id));
  const unread = unreadRequestKeys(actor);
  const requests = [];
  for (const row of all(requestSelect + ' ORDER BY sub.submitted_at DESC, sub.request_id')) {
    if (!visible.has(row.team_id) || !reviewing.has(row.team_id) && row.submitter_id !== actor.id) continue;
    const original = viewableIssue(actor, row.issue_id);
    if (original) requests.push({ ...summarize(actor, row, reviewing.has(row.team_id), original), unread: unread.has(`${row.form_id}/${row.request_id}`) });
  }
  const customers = all('SELECT * FROM customer_accounts ORDER BY name COLLATE NOCASE, id').filter(customer => reviewing.has(customer.team_id));
  return { requests, customers };
}

export function readCustomerRequest(actor, formId, id) {
  const { row, reviewer, original } = accessibleRequest(actor, formId, id);
  const link = row.channel === 'shared_link' ? followupLink(formId, id) : null;
  return {
    ...summarize(actor, row, reviewer, original), answers: JSON.parse(row.answers_json), messages: conversation(formId, id),
    can_message: !original.archived_at && (row.channel === 'workspace' || Boolean(link?.token)),
    ...(reviewer && row.channel === 'shared_link' ? { followup_link: link?.token, followup_version: link?.version ?? 0 } : {}),
  };
}

export function manageFollowupLink(actor, formId, id, input) {
  return transaction(() => {
    const { row, reviewer, original } = accessibleRequest(actor, formId, id);
    assert(reviewer && row.channel === 'shared_link', 'Only reviewers on the original team can manage this link.', 403);
    assert(typeof input.enabled === 'boolean', 'Choose whether to enable the follow-up link.');
    const existing = followupLink(formId, id);
    assert((existing?.version ?? 0) === input.version, 'This follow-up link changed. Reload the request.', 409);
    assert(!input.enabled || !original.archived_at, 'Restore the submitted issue before enabling a link.', 409);
    if (Boolean(existing?.token) === input.enabled) return { teamId: row.team_id, version: existing?.version ?? 0 };
    run(`INSERT INTO customer_followup_links(form_id, request_id, token) VALUES (?, ?, ?)
      ON CONFLICT(form_id, request_id) DO UPDATE SET token = excluded.token, submission_proof = NULL, version = customer_followup_links.version + 1`,
    formId, id, input.enabled ? randomUUID() : null);
    return { teamId: row.team_id, version: (existing?.version ?? 0) + 1 };
  });
}

function requestForToken(token) {
  const link = one('SELECT form_id, request_id FROM customer_followup_links WHERE token = ?', token);
  const row = link && one(requestSelect + ' WHERE sub.form_id = ? AND sub.request_id = ?', link.form_id, link.request_id);
  const original = row && trackingIssue(row.issue_id);
  assert(original && row.channel === 'shared_link', 'Request unavailable.', 404);
  return { row, original };
}

export function readPublicFollowup(token) {
  const { row, original } = requestForToken(token);
  const target = row.target_issue_id ? trackingIssue(row.target_issue_id) : original;
  const status = requestStatus(resolutionIssue(target, trackingIssue) || original);
  return { title: row.title, status, submitted_at: row.submitted_at, messages: conversation(row.form_id, row.request_id), can_message: !original.archived_at };
}

export function postCustomerMessage(actor, locator, input) {
  const body = string(input.body, 3000, 'Message');
  assert(typeof input.message_key === 'string' && messageKey.test(input.message_key), 'Choose a message identifier.');
  return transaction(() => {
    const { row, reviewer, original } = actor ? accessibleRequest(actor, locator.formId, locator.id) : requestForToken(locator.token);
    assert(!original.archived_at, 'This conversation is read-only.', 409);
    assert(row.channel === 'workspace' || followupLink(row.form_id, row.request_id)?.token, 'This follow-up link is disabled.', 409);
    const author = actor?.id ?? null;
    const role = reviewer ? 'reviewer' : 'requester';
    const previous = one('SELECT id, author_id, body FROM customer_request_messages WHERE form_id = ? AND request_id = ? AND message_key = ?',
      row.form_id, row.request_id, input.message_key);
    if (previous) assert(previous.author_id === author && previous.body === body, 'This message identifier has already been used.', 409);
    const timestamp = now();
    const id = previous?.id ?? Number(run(`INSERT INTO customer_request_messages(form_id, request_id, message_key, author_id, author_role, body, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, row.form_id, row.request_id, input.message_key, author, role, body, timestamp).lastInsertRowid);
    if (!previous && reviewer && author !== row.submitter_id) recordRequestResponse(original.id, timestamp);
    return { id, repeated: Boolean(previous), teamId: row.team_id, submitterId: row.submitter_id };
  });
}

export function markCustomerConversationRead(actor, formId, id, input) {
  assert(Number.isSafeInteger(input.through) && input.through >= 0, 'Choose the last message you read.');
  return transaction(() => {
    accessibleRequest(actor, formId, id);
    const { latest } = one('SELECT MAX(id) AS latest FROM customer_request_messages WHERE form_id = ? AND request_id = ?', formId, id);
    const through = Math.min(input.through, latest ?? 0);
    run(`INSERT INTO customer_request_reads VALUES (?, ?, ?, ?)
      ON CONFLICT(form_id, request_id, person_id) DO UPDATE SET seen_through = MAX(seen_through, excluded.seen_through)`, formId, id, actor.id, through);
    return { through };
  });
}

export function setCustomerRequestLinks(actor, formId, id, input) {
  return transaction(() => {
    const { row, reviewer, original } = accessibleRequest(actor, formId, id);
    assert(reviewer, 'Only reviewers on the original team can link this request.', 403);
    assert(row.version === input.version, 'This request changed. Reload it before saving again.', 409);
    const account = Object.hasOwn(input, 'customer_id') ? input.customer_id : row.customer_id;
    const target = Object.hasOwn(input, 'issue_id') ? input.issue_id : row.target_issue_id;
    assert(account === row.customer_id || account === null || typeof account === 'string' && one(
      'SELECT id FROM customer_accounts WHERE id = ? AND team_id = ? AND archived_at IS NULL', account, row.team_id),
      'Choose an active customer account from the original team.');
    if (target !== row.target_issue_id && target !== null) {
      const issue = typeof target === 'string' && viewableIssue(actor, target);
      assert(issue && !issue.archived_at && issue.id !== original.id, 'Choose another active issue you can access.');
    }
    if (row.customer_id === account && row.target_issue_id === target) return { version: row.version, teamId: row.team_id };
    const started = row.target_issue_id === target ? row.target_linked_at : target ? Date.now() : null;
    run(`INSERT INTO customer_request_links(form_id, request_id, customer_id, target_issue_id, target_linked_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (form_id, request_id) DO UPDATE SET customer_id = excluded.customer_id,
      target_issue_id = excluded.target_issue_id, target_linked_at = excluded.target_linked_at, version = customer_request_links.version + 1`, formId, id, account, target, started);
    if (row.target_issue_id !== target) recordActivity(original.id, actor.id, target ? 'linked this request to a tracking issue' : 'removed the tracking issue link');
    return { version: row.version + 1, teamId: row.team_id };
  });
}

export function saveCustomerAccount(actor, teamId, id, input) {
  assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
  assert(teamReviewer(actor, teamId), 'Only team reviewers can manage customer accounts.', 403);
  return transaction(() => {
    const account = id && one('SELECT * FROM customer_accounts WHERE team_id = ? AND id = ?', teamId, id);
    assert(!id || account, 'Customer account not found.', 404);
    assert(!account || account.version === input.version, 'This customer changed. Reload it before saving again.', 409);
    if (Object.hasOwn(input, 'archived')) {
      assert(account && typeof input.archived === 'boolean', 'Choose whether to archive this account.');
      if (Boolean(account.archived_at) === input.archived) return { id, version: account.version };
      run('UPDATE customer_accounts SET archived_at = ?, version = version + 1 WHERE id = ?', input.archived ? now() : null, id);
      return { id, version: account.version + 1 };
    }
    assert(!account?.archived_at, 'Restore this customer account before editing it.', 409);
    const name = string(input.name, 120, 'Customer name');
    const notes = string(input.notes ?? '', 2000, 'Notes', false);
    const website = input.website ? externalUrl(input.website) : null;
    assert(!one('SELECT id FROM customer_accounts WHERE team_id = ? AND id <> ? AND name = ? COLLATE NOCASE', teamId, id || '', name),
      'This team already has a customer account with that name.', 409);
    if (account) run('UPDATE customer_accounts SET name = ?, website = ?, notes = ?, version = version + 1 WHERE id = ?', name, website, notes, id);
    else {
      id = randomUUID();
      run('INSERT INTO customer_accounts(id, team_id, name, website, notes) VALUES (?, ?, ?, ?, ?)', id, teamId, name, website, notes);
    }
    return { id, version: (account?.version ?? 0) + 1 };
  });
}
