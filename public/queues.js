import { escape } from './accounts.js';

const noticeLabels = { assigned: 'assigned this issue to you', comment: 'commented', completed: 'completed this issue', canceled: 'canceled this issue' };

export const isSnoozed = value => Boolean(value && value > Date.now());
export const isUnread = notice => !notice.read_at && !isSnoozed(notice.snoozed_until);

export function timestamp(value) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

export function queueTabs(items, selected) {
  return `<div class="tabs" aria-label="Queue view">${items.map(([id, name, count]) => `<button class="tab ${selected === id ? 'current' : ''}" data-queue-tab="${id}" aria-pressed="${selected === id}">${name}${count ? ` <span class="lane-count">${count}</span>` : ''}</button>`).join('')}</div>`;
}

export function inboxRows(items, query, issueById, personById, selected) {
  const search = query.trim().toLowerCase();
  return items.map(notice => {
    const issue = issueById(notice.issue_id);
    if (!issue) return '';
    const actor = personById(notice.actor_id);
    const activity = `${actor?.name || 'A teammate'} ${noticeLabels[notice.kind]}`;
    if (search && !`${issue.identifier} ${issue.title} ${activity}`.toLowerCase().includes(search)) return '';
    const unread = !notice.read_at;
    const snoozed = isSnoozed(notice.snoozed_until);
    return `<article class="queue-row ${unread ? 'queue-unread' : ''} ${selected === issue.identifier ? 'queue-selected' : ''}">
      <button type="button" class="queue-link" data-action="open-notification" data-id="${issue.id}">
        <span class="queue-mark ${unread ? 'unread-dot' : ''}" aria-label="${unread ? 'Unread' : 'Read'}"></span>
        <span class="queue-item"><strong>${escape(issue.title)}</strong><span>${escape(issue.identifier)} · ${escape(activity)}</span></span>
      </button>
      <span class="queue-time">${snoozed ? `<span class="tag blue">Until ${escape(timestamp(notice.snoozed_until))}</span>` : escape(timestamp(notice.updated_at))}</span>
      <div class="queue-actions">
        <button type="button" class="button compact" data-action="notification-read" data-id="${issue.id}">${unread ? 'Mark read' : 'Mark unread'}</button>
        <button type="button" class="button compact" data-action="${snoozed ? 'notification-unsnooze' : 'notification-snooze'}" data-id="${issue.id}">${snoozed ? 'Unsnooze' : 'Snooze'}</button>
      </div>
    </article>`;
  }).join('');
}

export function triageRows(issues, query, issueLink, personById, selected) {
  const search = query.trim().toLowerCase();
  return issues.filter(issue => `${issue.identifier} ${issue.title} ${issue.description}`.toLowerCase().includes(search)).map(issue => {
    const snoozed = isSnoozed(issue.triage_snoozed_until);
    return `<article class="queue-row ${selected === issue.identifier ? 'queue-selected' : ''}">
      <a class="queue-link" href="${issueLink(issue)}" data-queue-link>
        <span class="queue-mark ${snoozed ? '' : 'triage-dot'}" aria-hidden="true"></span>
        <span class="queue-item"><strong>${escape(issue.title)}</strong><span>${escape(issue.identifier)} · ${escape(personById(issue.creator_id)?.name || 'Workspace member')}</span></span>
      </a>
      <span class="queue-time">${snoozed ? `<span class="tag blue">Until ${escape(timestamp(issue.triage_snoozed_until))}</span>` : escape(timestamp(issue.created_at))}</span>
    </article>`;
  }).join('');
}
