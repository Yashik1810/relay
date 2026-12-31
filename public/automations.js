import { escape } from './accounts.js';
import { priorityNames } from './priority.js';

export const automationTriggers = [
  { id: 'created', name: 'An issue is created' },
  { id: 'status', name: 'An issue changes status' },
  { id: 'overdue', name: 'An issue passes its due date' },
];

const name = (rows, id) => rows.find(row => row.id === id)?.name || 'Unavailable';

function summary({ team_id: teamId, trigger, conditions, actions }, data) {
  const checks = [conditions.status_id && `status is ${name(data.statuses, conditions.status_id)}`,
    conditions.priority != null && `priority is ${priorityNames[conditions.priority]}`,
    conditions.label_id && `label is ${name(data.labels, conditions.label_id)}`,
    conditions.title && `title contains “${conditions.title}”`].filter(Boolean);
  const steps = [actions.status_id && `move to ${name(data.statuses, actions.status_id)}`,
    actions.priority != null && `set priority to ${priorityNames[actions.priority]}`,
    actions.assignee_id && `assign to ${name(data.people, actions.assignee_id)}`,
    actions.label_id && `add ${name(data.labels, actions.label_id)}`, actions.comment && 'post a comment'].filter(Boolean);
  const join = parts => new Intl.ListFormat('en').format(parts);
  return `${name(data.teams, teamId)} · ${name(automationTriggers, trigger)}${checks.length ? ` and ${join(checks)}` : ''}: ${join(steps)}`;
}

export function automationsPage(data, issueHref) {
  const { automations, automationRuns: runs } = data;
  if (!data.teams.some(team => team.can_manage_team)) return '<div class="empty"><strong>Automations unavailable</strong><p>Team owners can set up automations.</p></div>';
  if (!automations.length) return '<div class="empty"><strong>No automations yet</strong><p>Pick something that happens to an issue and what Relay should do next.</p></div>';
  return `<div class="automations-page"><section class="settings-section" aria-labelledby="automation-rules"><header><h2 id="automation-rules">Rules</h2></header>
      <ul class="settings-list">${automations.map(item => `<li><div class="settings-identity"><strong>${escape(item.name)}</strong><span>${escape(summary(item, data))}</span></div>
        <div class="settings-actions"><button type="button" class="button compact" role="switch" aria-checked="${Boolean(item.enabled)}" aria-label="${escape(item.name)}" data-action="toggle-automation" data-id="${item.id}">${item.enabled ? 'On' : 'Off'}</button>
          <button type="button" class="button compact" data-action="edit-automation" data-id="${item.id}" aria-label="Edit ${escape(item.name)}">Edit</button>
          <button type="button" class="button compact" data-action="delete-automation" data-id="${item.id}" aria-label="Delete ${escape(item.name)}">Delete</button></div></li>`).join('')}</ul></section>
    <section class="settings-section" aria-labelledby="automation-history"><header><h2 id="automation-history">Recent runs</h2></header>
      ${runs.length ? `<ul class="settings-list">${runs.map(run => {
        const issue = data.issues.find(item => item.id === run.issue_id);
        return `<li><div class="settings-identity"><strong>${escape(name(automations, run.automation_id))}</strong>
          <span>${issue ? `<a href="${escape(issueHref(issue))}">${escape(issue.identifier)} ${escape(issue.title)}</a>` : 'Issue unavailable'}${run.error ? ` · ${escape(run.error)}` : ''}</span></div>
          <span class="subtle-tag">${run.error ? 'Failed' : 'Done'}</span><time class="muted" datetime="${escape(run.created_at)}">${escape(new Date(run.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}</time></li>`;
      }).join('')}</ul>` : '<p class="automation-empty muted">Runs appear here after a rule matches an issue.</p>'}</section></div>`;
}

export function automationFields(item, teams, teamId, data, assignees) {
  const { conditions = {}, actions = {} } = item;
  const select = (field, label, empty, rows, value) => `<label class="form-field">${label}<select name="${field}"><option value="">${empty}</option>${rows.map(row =>
    `<option value="${escape(row.id)}" ${String(row.id) === String(value ?? '') ? 'selected' : ''}>${escape(row.name)}</option>`).join('')}</select></label>`;
  const statuses = data.statuses.filter(status => status.team_id === teamId && status.category !== 'triage');
  const labels = data.labels.filter(label => !label.archived_at && (!label.team_id || label.team_id === teamId));
  const priorities = priorityNames.map((label, id) => ({ id, name: label }));
  return `${item.id ? '' : `<label class="form-field">Team<select name="team_id" data-automation-team>${teams.map(team => `<option value="${escape(team.id)}" ${team.id === teamId ? 'selected' : ''}>${escape(team.name)}</option>`).join('')}</select></label>`}
    <label class="form-field">Name<input name="name" maxlength="80" required autofocus value="${escape(item.name || '')}"></label>
    <label class="form-field">When<select name="trigger">${automationTriggers.map(option => `<option value="${option.id}" ${option.id === item.trigger ? 'selected' : ''}>${option.name}</option>`).join('')}</select></label>
    <fieldset class="automation-group"><legend>Only if</legend><div class="form-grid">
      ${select('if_status_id', 'Status', 'Any status', statuses, conditions.status_id)}${select('if_priority', 'Priority', 'Any priority', priorities, conditions.priority)}
      ${select('if_label_id', 'Label', 'Any label', labels, conditions.label_id)}<label class="form-field">Title contains<input name="if_title" maxlength="80" value="${escape(conditions.title || '')}"></label></div></fieldset>
    <fieldset class="automation-group"><legend>Then</legend><div class="form-grid">
      ${select('do_status_id', 'Move to', 'Keep status', statuses, actions.status_id)}${select('do_priority', 'Set priority', 'Keep priority', priorities, actions.priority)}
      ${select('do_assignee_id', 'Assign to', 'Keep assignee', assignees, actions.assignee_id)}${select('do_label_id', 'Add label', 'No label', labels, actions.label_id)}</div>
      <label class="form-field">Post a comment<textarea name="do_comment" rows="2" maxlength="1000">${escape(actions.comment || '')}</textarea></label></fieldset>
    <p class="field-hint">Changes made by an automation don’t start other automations. A due date rule also covers issues that are already overdue.</p>`;
}

export function automationInput(form) {
  const value = field => form.elements[field].value;
  const priority = field => value(field) === '' ? null : Number(value(field));
  return { name: value('name'), trigger: value('trigger'), ...(form.elements.team_id ? { team_id: value('team_id') } : {}),
    conditions: { status_id: value('if_status_id') || null, priority: priority('if_priority'), label_id: value('if_label_id') || null, title: value('if_title') },
    actions: { status_id: value('do_status_id') || null, priority: priority('do_priority'), assignee_id: value('do_assignee_id') || null, label_id: value('do_label_id') || null, comment: value('do_comment') } };
}
