import { isDeepStrictEqual } from 'node:util';
import { all, one, run, transaction } from './db.mjs';
import { assert, date } from './validation.mjs';
import { canEditProject, canSeeProject, projectTeamIds, touchProject } from './workspace.mjs';

export function setProjectDependency(actor, blocking, blocked, linked, { blocking_version, blocked_version } = {}) {
  assert(typeof blocked === 'string' && blocked !== blocking, 'Choose a different project.');
  return transaction(() => {
    assert(canEditProject(actor, blocking) && canEditProject(actor, blocked), 'Project not found or access is limited.', 404);
    if (blocking_version !== undefined || blocked_version !== undefined) {
      assert(Number.isInteger(blocking_version) && Number.isInteger(blocked_version), 'Choose both current project versions.');
      assert(one('SELECT version FROM projects WHERE id = ?', blocking).version === blocking_version
        && one('SELECT version FROM projects WHERE id = ?', blocked).version === blocked_version,
      'One of these projects changed. Reopen the dependency before saving.', 409);
    }
    if (!linked) {
      const changed = Boolean(run('DELETE FROM project_dependencies WHERE blocking_id = ? AND blocked_id = ?', blocking, blocked).changes);
      if (changed) {
        touchProject(blocking);
        touchProject(blocked);
      }
      return changed;
    }
    const wouldCycle = one(`WITH RECURSIVE downstream(id) AS (
      SELECT ?
      UNION
      SELECT dependency.blocked_id FROM project_dependencies AS dependency JOIN downstream ON dependency.blocking_id = downstream.id
    ) SELECT 1 FROM downstream WHERE id = ?`, blocked, blocking);
    assert(!wouldCycle, 'This dependency would create a circular schedule.', 409);
    const changed = Boolean(run('INSERT OR IGNORE INTO project_dependencies VALUES (?, ?)', blocking, blocked).changes);
    if (changed) {
      touchProject(blocking);
      touchProject(blocked);
    }
    return changed;
  });
}

export function setProjectSchedule(actor, id, input) {
  const start = date(input.start_date, 'Start date');
  const target = date(input.target_date, 'Target date');
  assert(!start || !target || start <= target, 'The target date must be on or after the start date.');
  return transaction(() => {
    assert(canEditProject(actor, id), 'Project not found or access is limited.', 404);
    const current = one('SELECT start_date, target_date FROM projects WHERE id = ?', id);
    if (current.start_date === start && current.target_date === target) return false;
    assert(current.start_date === input.previous_start_date && current.target_date === input.previous_target_date,
      'These dates changed. Refresh the timeline and try again.', 409);
    run('UPDATE projects SET start_date = ?, target_date = ? WHERE id = ?', start, target, id);
    touchProject(id);
    return true;
  });
}

function scheduleDates(input) {
  const start_date = date(input.start_date, 'Start date');
  const target_date = date(input.target_date, 'Target date');
  assert(!start_date || !target_date || start_date <= target_date, 'The target date must be on or after the start date.');
  return { start_date, target_date };
}

const finish = project => project.target_date || project.start_date;
const begin = project => project.start_date || project.target_date;

function shiftDate(value, days) {
  if (!value) return null;
  const shifted = new Date(Date.parse(value) + days * 86_400_000).toISOString().slice(0, 10);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(shifted), 'The downstream dates exceed the supported calendar.');
  return shifted;
}

export function previewProjectSchedule(actor, id, input) {
  assert(canEditProject(actor, id), 'Project not found or access is limited.', 404);
  const root = one('SELECT id, name, start_date, target_date, version FROM projects WHERE id = ?', id);
  assert(root.version === input.version, 'This project changed. Reopen the schedule editor.', 409);
  const next = scheduleDates(input);
  assert(typeof input.cascade === 'boolean', 'Choose whether to reschedule dependent projects.');
  const changes = [];
  const warnings = [];
  const add = (project, dates) => {
    if (project.start_date === dates.start_date && project.target_date === dates.target_date) return;
    changes.push({ id: project.id, name: project.name, version: project.version,
      before: { start_date: project.start_date, target_date: project.target_date }, after: dates });
  };
  add(root, next);
  if (!input.cascade || !changes.length || !finish(next) || finish(root) && finish(next) <= finish(root)) return { changes, warnings };

  const candidates = all('SELECT id, name, start_date, target_date, version FROM projects WHERE deleted_at IS NULL ORDER BY id');
  const projects = new Map(candidates.filter(project => canSeeProject(actor, project.id)).map(project => [project.id, project]));
  const edges = all('SELECT blocking_id, blocked_id FROM project_dependencies ORDER BY blocking_id, blocked_id')
    .filter(edge => projects.has(edge.blocking_id) && projects.has(edge.blocked_id));
  const outgoing = Map.groupBy(edges, edge => edge.blocking_id);
  const incoming = Map.groupBy(edges, edge => edge.blocked_id);
  const branch = new Set([id]);
  for (const source of branch) for (const edge of outgoing.get(source) || []) branch.add(edge.blocked_id);
  const remaining = new Map([...branch].map(target => [target, (incoming.get(target) || []).filter(edge => branch.has(edge.blocking_id)).length]));
  const moved = new Map([[id, next]]);
  const queue = [id];
  for (const source of queue) {
    for (const { blocked_id: target } of outgoing.get(source) || []) {
      const count = remaining.get(target) - 1;
      remaining.set(target, count);
      if (count) continue;
      queue.push(target);
      const parents = incoming.get(target).map(edge => edge.blocking_id);
      const project = projects.get(target);
      const start = begin(project);
      const delayed = parents.some(parent => moved.has(parent) && (!start || finish(moved.get(parent)) > start));
      if (!delayed) continue;
      if (!start || !canEditProject(actor, target)) {
        warnings.push({ id: target, name: project.name, reason: start ? 'read-only' : 'unscheduled' });
        continue;
      }
      const earliest = parents.map(parent => finish(moved.get(parent) || projects.get(parent))).filter(Boolean).sort().at(-1);
      const days = (Date.parse(earliest) - Date.parse(start)) / 86_400_000;
      const dates = { start_date: shiftDate(project.start_date, days), target_date: shiftDate(project.target_date, days) };
      add(project, dates);
      moved.set(target, dates);
    }
  }
  assert(changes.length <= 500, 'Too many projects would move in a single schedule update.');
  return { changes, warnings };
}

function writeScheduleChanges(changes) {
  const teams = new Set();
  for (const { id, after } of changes) {
    run('UPDATE projects SET start_date = ?, target_date = ? WHERE id = ?', after.start_date, after.target_date, id);
    touchProject(id);
    for (const team of projectTeamIds(id)) teams.add(team);
  }
  return [...teams];
}

export function applyProjectSchedule(actor, id, input) {
  return transaction(() => {
    const preview = previewProjectSchedule(actor, id, input);
    assert(isDeepStrictEqual(preview, input.preview), 'The schedule preview changed. Review it again before applying.', 409);
    return { ...preview, teams: writeScheduleChanges(preview.changes) };
  });
}

export function restoreProjectSchedule(actor, id, entries) {
  assert(Array.isArray(entries) && entries.length > 0 && entries.length <= 500 && entries[0]?.id === id, 'Choose the schedule changes to undo.');
  return transaction(() => {
    const projects = new Set();
    const changes = entries.map(entry => {
      assert(entry && typeof entry.id === 'string' && Number.isInteger(entry.version) && !projects.has(entry.id), 'Choose each project once with its current version.');
      projects.add(entry.id);
      assert(canEditProject(actor, entry.id), 'Project not found or access is limited.', 404);
      assert(one('SELECT version FROM projects WHERE id = ?', entry.id).version === entry.version, 'A project changed after rescheduling. Its dates were kept.', 409);
      return { id: entry.id, after: scheduleDates(entry) };
    });
    return writeScheduleChanges(changes);
  });
}
