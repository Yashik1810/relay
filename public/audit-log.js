import { escape } from './accounts.js';
import { auditEvents } from './audit-events.js';

const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function auditLink(params) {
  const query = params.toString();
  return '#settings/audit' + (query ? '?' + query : '');
}

export function auditFilters(params) {
  return `<form id="audit-filters" class="insights-filters">
    <label class="form-field">Search audit log<input type="search" name="q" value="${escape(params.get('q') || '')}" maxlength="120"></label>
    <label class="form-field">Event<select name="action"><option value="">All events</option>
      ${Object.entries(auditEvents).map(([id, name]) => `<option value="${id}" ${id === params.get('action') ? 'selected' : ''}>${name}</option>`).join('')}
    </select></label>
    <button type="submit" class="button compact">Apply filters</button>
    ${params.has('q') || params.has('action') ? '<a class="text-button" href="#settings/audit">Clear filters</a>' : ''}
  </form><section id="audit-results" aria-live="polite" aria-busy="true"><p class="muted">Loading audit activity…</p></section>`;
}

export function auditResults({ events, next }, params) {
  const newest = new URLSearchParams(params);
  newest.delete('before');
  const older = new URLSearchParams(newest);
  if (next) older.set('before', next);
  return `<h2 id="audit-result-title" tabindex="-1">Workspace activity</h2>
    ${events.length ? `<ol class="audit-events">${events.map(event => `<li>
      <div class="audit-event-heading"><strong>${auditEvents[event.action] || 'Workspace change'} · ${escape(event.target_name)}</strong>
        <time datetime="${escape(event.occurred_at)}">${timestamp.format(new Date(event.occurred_at))}</time></div>
      <p>${escape(event.detail)}</p><span class="muted">By ${escape(event.actor_name)}</span></li>`).join('')}</ol>`
      : '<p class="muted">No audit events match these filters.</p>'}
    ${params.has('before') || next ? `<nav class="audit-pagination" aria-label="Audit pages">
      ${params.has('before') ? `<a class="button compact" href="${escape(auditLink(newest))}">Newest events</a>` : ''}
      ${next ? `<a class="button compact" href="${escape(auditLink(older))}">Older events</a>` : ''}</nav>` : ''}`;
}
