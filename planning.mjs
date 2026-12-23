import { randomUUID } from 'node:crypto';
import { all, one, run, now, transaction } from './db.mjs';
import { canEditProject, nextIssueTimestamp, projectTeamIds, recordActivity } from './workspace.mjs';
import { assert, date, string } from './validation.mjs';

export function saveMilestone(actor, projectId, input, id) {
  return transaction(() => {
    assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
    const name = string(input.name, 100, 'Name');
    const description = string(input.description ?? '', 5_000, 'Description', false);
    const target = date(input.target_date ?? null, 'Target date');
    const milestone = id || randomUUID();
    if (id) {
      const updated = run('UPDATE milestones SET name = ?, description = ?, target_date = ? WHERE id = ? AND project_id = ?',
        name, description, target, id, projectId);
      assert(updated.changes, 'Milestone not found.', 404);
    } else {
      run('INSERT INTO milestones VALUES (?, ?, ?, ?, ?)', milestone, projectId, name, description, target);
    }
    return { id: milestone, teams: projectTeamIds(projectId) };
  });
}

export function removeMilestone(actor, projectId, id) {
  return transaction(() => {
    assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
    assert(one('SELECT id FROM milestones WHERE id = ? AND project_id = ?', id, projectId), 'Milestone not found.', 404);
    for (const issue of all('SELECT id, updated_at FROM issues WHERE milestone_id = ?', id)) {
      run('UPDATE issues SET milestone_id = NULL, updated_at = ? WHERE id = ?', nextIssueTimestamp(issue), issue.id);
      recordActivity(issue.id, actor.id, 'cleared the milestone when it was removed');
    }
    run('DELETE FROM milestones WHERE id = ?', id);
    return projectTeamIds(projectId);
  });
}

export const cycleDay = () => now().slice(0, 10);
export const hasRolledOver = id => Boolean(id && one('SELECT cycle_id FROM cycle_rollovers WHERE cycle_id = ?', id));
export const activeCycleStatus = category => ['unstarted', 'started'].includes(category);

export function configureRollover(teamId, input) {
  assert(typeof input.enabled === 'boolean', 'Choose whether cycle rollover is enabled.');
  assert(one('SELECT id FROM teams WHERE id = ?', teamId), 'Team not found.', 404);
  if (input.enabled) run('INSERT OR IGNORE INTO cycle_rollover_settings VALUES (?, ?)', teamId, cycleDay());
  else run('DELETE FROM cycle_rollover_settings WHERE team_id = ?', teamId);
}

export function rollOverCycles(day = cycleDay()) {
  return transaction(() => {
    const ready = all(`SELECT cycle.id, cycle.team_id, (
       SELECT next.id FROM cycles AS next WHERE next.team_id = cycle.team_id AND next.start_date > cycle.end_date
       ORDER BY next.start_date LIMIT 1
      ) AS next_id FROM cycles AS cycle
      JOIN cycle_rollover_settings AS setting ON setting.team_id = cycle.team_id
      WHERE cycle.end_date >= setting.enabled_from AND cycle.end_date < ?
      AND NOT EXISTS (SELECT 1 FROM cycle_rollovers WHERE cycle_id = cycle.id) ORDER BY cycle.end_date`, day);
    const affected = new Set();
    for (const cycle of ready) {
      const next = one('SELECT name FROM cycles WHERE id = ? AND start_date <= ?', cycle.next_id, day);
      if (!next) continue;
      const issues = all(`SELECT issue.id, issue.updated_at, status.category FROM issues AS issue
        JOIN statuses AS status ON status.id = issue.status_id WHERE issue.cycle_id = ? AND issue.archived_at IS NULL`, cycle.id);
      const carry = issues.filter(issue => activeCycleStatus(issue.category));
      const completed = issues.filter(issue => issue.category === 'completed').length;
      run('INSERT INTO cycle_rollovers VALUES (?, ?, ?, ?, ?, ?)', cycle.id, cycle.next_id, issues.length, completed, carry.length, now());
      for (const issue of carry) {
        run('UPDATE issues SET cycle_id = ?, updated_at = ? WHERE id = ?', cycle.next_id, nextIssueTimestamp(issue), issue.id);
        recordActivity(issue.id, 'cycle-rollover', `carried this issue forward to ${next.name}`);
      }
      affected.add(cycle.team_id);
    }
    return [...affected];
  });
}
