import { one, run, transaction } from './db.mjs';
import { assert, date } from './validation.mjs';
import { canEditProject, touchProject } from './workspace.mjs';

export function setProjectDependency(actor, blocking, blocked, linked) {
  assert(typeof blocked === 'string' && blocked !== blocking, 'Choose a different project.');
  return transaction(() => {
    assert(canEditProject(actor, blocking) && canEditProject(actor, blocked), 'Project not found or access is limited.', 404);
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
