import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { teamCycleTimezone } from './cycle-calendar.mjs';
import { validateLabels } from './labels.mjs';
import { automationTriggers } from './public/automations.js';
import { assert, string } from './validation.mjs';
import { canAssign, canManageTeam, recordActivity } from './workspace.mjs';

const read = row => ({ ...row, conditions: JSON.parse(row.conditions), actions: JSON.parse(row.actions) });
const issueLabelIds = id => all('SELECT label_id FROM issue_labels WHERE issue_id = ?', id).map(link => link.label_id);

export function automationSnapshot(actor, teams) {
  const managed = new Set(teams.filter(team => canManageTeam(actor, team.id)).map(team => team.id));
  const automations = all('SELECT * FROM automations ORDER BY created_at, id').filter(item => managed.has(item.team_id)).map(read);
  const ids = automations.map(item => item.id);
  const automationRuns = ids.length ? all(`SELECT id, automation_id, issue_id, error, created_at FROM automation_runs
    WHERE automation_id IN (${ids.map(() => '?').join(', ')}) ORDER BY id DESC LIMIT 30`, ...ids) : [];
  return { automations, automationRuns };
}

function automationFor(actor, id, version) {
  const item = one('SELECT * FROM automations WHERE id = ?', id);
  assert(item && canManageTeam(actor, item.team_id), 'Automation not found.', 404);
  assert(item.version === version, 'This automation changed. Reopen it and try again.', 409);
  return item;
}

export function saveAutomation(actor, input, id) {
  return transaction(() => {
    const current = id && automationFor(actor, id, input.version);
    if (current && Object.hasOwn(input, 'enabled')) {
      assert(typeof input.enabled === 'boolean', 'Choose whether the automation is on.');
      run('UPDATE automations SET enabled = ?, version = version + 1 WHERE id = ?', Number(input.enabled), id);
      return { id, teamId: current.team_id };
    }
    const teamId = current ? current.team_id : input.team_id;
    assert(typeof teamId === 'string' && canManageTeam(actor, teamId), 'Team not found.', 404);
    assert(automationTriggers.some(trigger => trigger.id === input.trigger), 'Choose when this automation runs.');
    const { conditions, actions } = input;
    assert([conditions, actions].every(value => value && typeof value === 'object'), 'Complete the automation.');
    const values = source => {
      const { status_id: status = null, priority = null, label_id: label = null } = source;
      assert(status === null || typeof status === 'string' && one("SELECT 1 FROM statuses WHERE id = ? AND team_id = ? AND category <> 'triage'", status, teamId), 'Choose a status from this team.');
      assert(priority === null || Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid priority.');
      if (label !== null) validateLabels([label], teamId);
      return { status_id: status, priority, label_id: label };
    };
    const when = { ...values(conditions), title: string(conditions.title ?? '', 80, 'Title text', false) };
    const then = { ...values(actions), assignee_id: actions.assignee_id ?? null, comment: string(actions.comment ?? '', 1_000, 'Comment', false) };
    assert(then.assignee_id === null || typeof then.assignee_id === 'string' && canAssign(actor, one('SELECT * FROM teams WHERE id = ?', teamId), then.assignee_id),
      'Choose an assignee with access to this team.');
    assert(Object.values(then).some(value => value !== null && value !== ''), 'Choose at least one thing for the automation to do.');
    const label = string(input.name, 80, 'Name');
    const automationId = id || randomUUID();
    if (current) run('UPDATE automations SET name = ?, trigger = ?, conditions = ?, actions = ?, version = version + 1 WHERE id = ?',
      label, input.trigger, JSON.stringify(when), JSON.stringify(then), id);
    else run('INSERT INTO automations(id, team_id, name, trigger, conditions, actions, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      automationId, teamId, label, input.trigger, JSON.stringify(when), JSON.stringify(then), now());
    return { id: automationId, teamId };
  });
}

export function removeAutomation(actor, id, { version }) {
  return transaction(() => {
    const { team_id: teamId } = automationFor(actor, id, version);
    run('DELETE FROM automations WHERE id = ?', id);
    return { id, teamId };
  });
}

// Call inside the transaction that changed the issue. The occurrence keeps a due date rule to one run per date.
export function runAutomations(trigger, issue, apply, occurrence = randomUUID()) {
  const automations = all('SELECT * FROM automations WHERE team_id = ? AND trigger = ? AND enabled = 1 ORDER BY created_at, id', issue.team_id, trigger).map(read);
  if (!automations.length) return false;
  const labels = issueLabelIds(issue.id);
  let ran = false;
  for (const { id, conditions, actions } of automations.filter(item => matches(item.conditions, issue, labels))) {
    if (one('SELECT 1 FROM automation_runs WHERE automation_id = ? AND issue_id = ? AND occurrence = ?', id, issue.id, occurrence)) continue;
    let error = null;
    run('SAVEPOINT automation_run');
    try {
      const changes = Object.fromEntries(['status_id', 'priority', 'assignee_id'].filter(field => actions[field] !== null).map(field => [field, actions[field]]));
      if (actions.label_id) changes.label_ids = [...new Set([...issueLabelIds(issue.id), actions.label_id])];
      if (Object.keys(changes).length) apply(issue.id, changes);
      if (actions.comment) recordActivity(issue.id, 'issue-rules', actions.comment, 'comment');
    } catch (failure) {
      if (!failure.status) throw failure;
      run('ROLLBACK TO automation_run');
      error = failure.message;
    }
    run('RELEASE automation_run');
    run('INSERT INTO automation_runs(automation_id, issue_id, occurrence, error, created_at) VALUES (?, ?, ?, ?, ?)', id, issue.id, occurrence, error, now());
    ran = true;
  }
  return ran;
}

function matches(conditions, issue, labels) {
  return (!conditions.status_id || conditions.status_id === issue.status_id)
    && (conditions.priority === null || conditions.priority === issue.priority)
    && (!conditions.label_id || labels.includes(conditions.label_id))
    && (!conditions.title || issue.title.toLowerCase().includes(conditions.title.toLowerCase()));
}

export function runOverdueAutomations(apply, time = Date.now()) {
  return transaction(() => {
    const teams = all(`SELECT DISTINCT automation.team_id AS id FROM automations AS automation JOIN teams AS team ON team.id = automation.team_id
      WHERE automation.trigger = 'overdue' AND automation.enabled = 1 AND team.retired_at IS NULL AND team.deleted_at IS NULL`);
    return teams.filter(({ id }) => {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: teamCycleTimezone(id) }).format(time);
      const issues = all(`SELECT issue.* FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id
        WHERE issue.team_id = ? AND issue.due_date < ? AND issue.archived_at IS NULL AND issue.deleted_at IS NULL
        AND status.category IN ('backlog', 'unstarted', 'started')`, id, today);
      return issues.map(issue => runAutomations('overdue', issue, apply, issue.due_date)).some(Boolean);
    }).map(team => team.id);
  });
}
