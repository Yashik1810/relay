import { escape } from './accounts.js';
import { icon } from './icons.js';
import { responseBadge } from './customer-requests.js';

const noticeLabels = { assigned: 'assigned this issue to you', comment: 'commented', mention: 'mentioned you', reply: 'replied in your thread',
  completed: 'completed this issue', canceled: 'canceled this issue', auto_closed: 'closed this issue', auto_archived: 'archived this issue', customer_request: 'added a customer request',
  document_mention: 'mentioned you in a document', document_comment_mention: 'mentioned you in a document comment', document_reply: 'replied in your document thread', project_update: 'posted a project update',
  project_comment: 'commented on this project', project_comment_mention: 'mentioned you in a project comment', project_comment_reply: 'replied in your project thread',
  initiative_update: 'posted an initiative update', saved_view_change: 'updated a saved view' };
const noticeMarks = { assigned: 'external', comment: 'comment', reply: 'comment', completed: 'check', canceled: 'close', auto_closed: 'close',
  auto_archived: 'archive', customer_request: 'team', project_update: 'project', project_comment: 'comment', project_comment_reply: 'comment', initiative_update: 'initiative', saved_view_change: 'views' };
const deadlineNotices = { response_due_soon: 'First response due soon', response_overdue: 'First response overdue',
  resolution_due_soon: 'Resolution due soon', resolution_overdue: 'Resolution overdue' };
const viewChangeLabels = { name: 'renamed this view', settings: 'changed this view’s settings', name_and_settings: 'renamed this view and changed its settings' };
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'always', style: 'narrow' });

export const isSnoozed = value => Boolean(value && value > Date.now());
export const isUnread = notice => !notice.dismissed_at && !notice.read_at && !isSnoozed(notice.snoozed_until);
export const inboxNoticeId = notice => notice.id || notice.issue_id;

export function timestamp(value) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

export function queueTabs(items, selected) {
  return `<div class="tabs" aria-label="Queue view">${items.map(([id, name, count]) => `<button class="tab ${selected === id ? 'current' : ''}" data-queue-tab="${id}" aria-pressed="${selected === id}">${name}${count ? ` <span class="lane-count">${count}</span>` : ''}</button>`).join('')}</div>`;
}

export function sizeQueueRail(splitter, preferred = Number(localStorage.getItem(splitter.dataset.widthKey)) || 388) {
  const split = splitter.closest('.queue-split');
  const min = 300;
  const max = Math.max(min, Math.min(560, split.clientWidth - 276));
  const width = Math.max(min, Math.min(max, Math.round(preferred)));
  split.style.setProperty('--queue-rail-width', `${width}px`);
  splitter.setAttribute('aria-valuemin', min);
  splitter.setAttribute('aria-valuemax', max);
  splitter.setAttribute('aria-valuenow', width);
  splitter.setAttribute('aria-valuetext', `${width} pixels`);
  return width;
}

export function connectQueueSplitter(splitter, onFinish) {
  sizeQueueRail(splitter);
  const split = splitter.closest('.queue-split');
  const { widthKey } = splitter.dataset;
  const saveWidth = value => localStorage.setItem(widthKey, String(sizeQueueRail(splitter, value)));
  let drag;
  splitter.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, width: Number(splitter.getAttribute('aria-valuenow')) };
    splitter.setPointerCapture(drag.id);
    split.classList.add('queue-resizing');
  });
  splitter.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) sizeQueueRail(splitter, drag.width + event.clientX - drag.x);
  });
  function finish(event) {
    if (drag?.id !== event.pointerId) return;
    if (event.type === 'pointerup') saveWidth(drag.width + event.clientX - drag.x);
    else sizeQueueRail(splitter);
    drag = undefined;
    split.classList.remove('queue-resizing');
    onFinish();
  }
  for (const type of ['pointerup', 'lostpointercapture']) splitter.addEventListener(type, finish);
  splitter.addEventListener('keydown', event => {
    const width = Number(splitter.getAttribute('aria-valuenow'));
    const widths = { ArrowLeft: width - 16, ArrowRight: width + 16, Home: 300, End: 560 };
    if (!Object.hasOwn(widths, event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    saveWidth(widths[event.key]);
  });
  splitter.addEventListener('dblclick', () => {
    localStorage.removeItem(widthKey);
    sizeQueueRail(splitter);
  });
}

export function inboxActivity(notice, actor) {
  if (notice.project_reminder_id) return 'Project update due';
  if (Object.hasOwn(deadlineNotices, notice.kind)) return deadlineNotices[notice.kind];
  const action = notice.kind === 'saved_view_change' && viewChangeLabels[notice.view_change_reason];
  return `${actor?.name || 'A teammate'} ${action || noticeLabels[notice.kind]}`;
}

export function inboxItems(items, query, resourceByNotice, personById) {
  const search = query.trim().toLowerCase();
  return items.flatMap(notice => {
    const resource = resourceByNotice(notice);
    if (!resource) return [];
    const actor = personById(notice.actor_id) || inboxDocumentActor(notice);
    const activity = inboxActivity(notice, actor);
    if (search && !`${resource.identifier || ''} ${resource.title || resource.name} ${activity}`.toLowerCase().includes(search)) return [];
    return [{ notice, resource, actor, activity }];
  });
}

export function inboxDocumentActor(notice) {
  if (notice.actor_name) return { name: notice.actor_name, initials: notice.actor_initials, color: notice.actor_color };
}

export function relativeAge(time) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(time).getTime()) / 60_000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour');
  return relative.format(-Math.floor(minutes / 1440), 'day');
}

export function notificationActions(notice) {
  const id = inboxNoticeId(notice);
  if (notice.dismissed_at) return `<button type="button" class="button compact" data-action="notification-restore" data-id="${id}">Restore to Inbox</button>`;
  const snoozed = isSnoozed(notice.snoozed_until);
  return `<button type="button" class="button compact" data-action="notification-read" data-id="${id}">${notice.read_at ? 'Mark unread' : 'Mark read'}</button>
    <button type="button" class="button compact" data-action="${snoozed ? 'notification-unsnooze' : 'notification-snooze'}" data-id="${id}">${snoozed ? 'Unsnooze' : 'Snooze'}</button>
    <button type="button" class="button compact" data-action="notification-dismiss" data-id="${id}">Dismiss</button>`;
}

export function inboxRows(items, { selected, checked, avatar, issueStatus }) {
  return items.map(({ notice, resource, actor, activity }, index) => {
    const id = inboxNoticeId(notice);
    const doc = Boolean(notice.document_id);
    const mention = doc || ['mention', 'project_comment_mention'].includes(notice.kind);
    const view = Boolean(notice.view_id);
    const planning = Boolean(notice.project_id || notice.initiative_id || view);
    const deadline = Boolean(notice.project_reminder_id) || Object.hasOwn(deadlineNotices, notice.kind);
    const label = planning ? resource.name : doc ? resource.title : resource.identifier;
    const unread = isUnread(notice);
    const snoozed = isSnoozed(notice.snoozed_until);
    const active = selected === id;
    const time = snoozed ? notice.snoozed_until : notice.updated_at;
    const heading = notice.digest_at && notice.digest_at !== items[index - 1]?.notice.digest_at
      ? `<h3 class="inbox-digest-heading">Daily digest <time datetime="${new Date(notice.digest_at).toISOString()}">${escape(timestamp(notice.digest_at))}</time></h3>` : '';
    return `${heading}<article class="inbox-row ${active ? 'inbox-row-active' : ''}">
      <label class="inbox-checkbox"><input type="checkbox" data-inbox-check="${id}" aria-label="Select notification for ${escape(label)}" ${checked.has(id) ? 'checked' : ''}></label>
      <button type="button" class="queue-link inbox-link" data-action="open-notification" data-id="${id}" ${active ? 'aria-current="true"' : ''}>
        <span class="inbox-person" aria-hidden="true">${deadline ? `<span class="avatar vacant">${icon('clock')}</span>` : avatar(actor)}<span class="inbox-event ${mention ? 'mention' : notice.kind}">${mention ? '@' : icon(deadline ? 'clock' : noticeMarks[notice.kind])}</span></span>
        <span class="inbox-copy"><strong>${doc || planning ? '' : `<span class="inbox-identifier">${escape(resource.identifier)}</span> `}${escape(resource.title || resource.name)}</strong><span>${escape(activity)}</span></span>
        <span class="inbox-row-state">${planning ? icon(view ? 'views' : notice.initiative_id ? 'initiative' : 'project') : doc ? icon('document') : issueStatus(resource)}<time datetime="${new Date(time).toISOString()}" title="${escape(timestamp(time))}">${snoozed ? 'Snoozed' : escape(relativeAge(time))}</time></span>
        <span class="inbox-unread" aria-hidden="true" data-unread="${unread}"></span>${unread ? '<span class="visually-hidden">Unread</span>' : ''}
      </button>
      <button type="button" class="icon-button inbox-row-menu" popovertarget="inbox-actions-${id}" aria-label="Actions for ${escape(label)}" title="Notification actions">${icon('overflow')}</button>
      <div id="inbox-actions-${id}" class="issue-actions-menu queue-menu inbox-menu" popover aria-label="Notification actions">${notificationActions(notice)}</div>
    </article>`;
  }).join('');
}

export function triageButtons(issue, fromQueue = false) {
  const snoozed = isSnoozed(issue.triage_snoozed_until);
  const actions = [['accept', 'Accept', 'check', '1'], ['decline', 'Decline', 'close', '2'], ['duplicate', 'Mark duplicate', 'views', '3'],
    snoozed ? ['unsnooze', 'Unsnooze', 'cycle'] : ['snooze', 'Snooze', 'clock', 'H']];
  return actions.map(([action, label, symbol, key]) => `<button type="button" class="button compact ${!fromQueue && action === 'accept' ? 'primary' : ''}"
    data-action="triage-${action}" data-triage-issue="${issue.id}" title="${label}${key ? ` (${key})` : ''}">${icon(symbol)}${label}</button>`).join('');
}

export function triageRows(issues, query, { issueLink, personById, sourceFor, selected, avatar, priorityIcon }) {
  const search = query.trim().toLowerCase();
  return issues.filter(issue => {
    const source = sourceFor(issue.id);
    return `${issue.identifier} ${issue.title} ${issue.description} ${source?.form_name || ''} ${source?.contact_name || ''}`.toLowerCase().includes(search);
  }).map(issue => {
    const snoozed = isSnoozed(issue.triage_snoozed_until);
    const requester = personById(issue.creator_id);
    const assignee = personById(issue.assignee_id);
    const source = sourceFor(issue.id);
    const requesterName = source?.contact_name || requester?.name || 'a workspace member';
    return `<article class="queue-row triage-row ${selected === issue.identifier ? 'queue-selected' : ''}">
      <a class="queue-link" href="${issueLink(issue)}" data-queue-link data-id="${issue.id}" ${selected === issue.identifier ? 'aria-current="true"' : ''}>
        <span class="triage-requester" aria-hidden="true">${avatar(requester)}</span>
        <span class="queue-item"><strong title="${escape(issue.title)}"><span class="issue-id">${escape(issue.identifier)}</span> ${escape(issue.title)}</strong><span>${source ? `${escape(requesterName)} · ${escape(source.form_name)}` : `Requested by ${escape(requesterName)}`}</span>
          ${responseBadge(source?.response_target)}${responseBadge(source?.resolution_target, false, 'resolution')}</span>
        <span class="triage-priority">${priorityIcon(issue.priority)}</span>
        <span class="triage-assignee">${avatar(assignee)}</span>
        <time class="queue-time" datetime="${new Date(snoozed ? issue.triage_snoozed_until : issue.created_at).toISOString()}" title="${escape(timestamp(snoozed ? issue.triage_snoozed_until : issue.created_at))}">${snoozed ? 'Snoozed' : escape(relativeAge(issue.created_at))}</time>
      </a>
      <button type="button" class="icon-button triage-row-menu" popovertarget="triage-actions-${issue.id}" aria-label="Review ${escape(issue.identifier)}" title="Triage actions">${icon('overflow')}</button>
      <div id="triage-actions-${issue.id}" class="issue-actions-menu queue-menu triage-menu" popover aria-label="Triage actions">${triageButtons(issue, true)}</div>
    </article>`;
  }).join('');
}
