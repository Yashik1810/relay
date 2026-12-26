import { randomUUID } from 'node:crypto';
import { all, one, run, now, transaction } from './db.mjs';
import { estimateSettings } from './estimates.mjs';
import { effortPoints } from './public/estimation.js';
import { canEditProject, canSeeTeam, nextIssueTimestamp, projectTeamIds, recordActivity, touchProject } from './workspace.mjs';
import { assert, date, string } from './validation.mjs';
import { notifyProjectUpdate } from './notifications.mjs';
import { clearProjectReminder } from './project-update-reminders.mjs';
import { writeResourceLink } from './resource-links.mjs';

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
    touchProject(projectId);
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
    touchProject(projectId);
    return projectTeamIds(projectId);
  });
}

export function saveProjectUpdate(actor, projectId, input, id) {
  return transaction(() => {
    assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
    const body = string(input.body, 10_000, 'Update');
    const health = input.health;
    assert(['on_track', 'at_risk', 'off_track'].includes(health), 'Choose a project health status.');
    if (id) {
      const update = one('SELECT author_id, updated_at FROM project_updates WHERE id = ? AND project_id = ?', id, projectId);
      assert(update && (actor.role === 'owner' || update.author_id === actor.id), 'Update not found or access is limited.', 404);
      assert(!Object.hasOwn(input, 'if_updated_at') || input.if_updated_at === update.updated_at, 'This update changed. Copy your text and reopen the update before saving.', 409);
      const updatedAt = new Date(Math.max(Date.now(), Date.parse(update.updated_at) + 1)).toISOString();
      run('UPDATE project_updates SET body = ?, health = ?, updated_at = ? WHERE id = ?', body, health, updatedAt, id);
    } else {
      const project = one('SELECT lead_id FROM projects WHERE id = ?', projectId);
      const previous = one('SELECT id FROM project_updates WHERE project_id = ? LIMIT 1', projectId);
      assert(previous || !project.lead_id || actor.role === 'owner' || actor.id === project.lead_id, 'The project lead or workspace owner can publish the first update.', 403);
      id = randomUUID();
      const timestamp = now();
      run('INSERT INTO project_updates VALUES (?, ?, ?, ?, ?, ?, ?)', id, projectId, actor.id, health, body, timestamp, timestamp);
      clearProjectReminder(projectId);
      notifyProjectUpdate(actor, projectId, id);
    }
    touchProject(projectId);
    return { id, teams: projectTeamIds(projectId) };
  });
}

export function removeProjectUpdate(actor, projectId, id, input) {
  return transaction(() => {
    assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
    const update = one('SELECT author_id, updated_at FROM project_updates WHERE id = ? AND project_id = ?', id, projectId);
    assert(update && (actor.role === 'owner' || update.author_id === actor.id), 'Update not found or access is limited.', 404);
    assert(input.if_updated_at === update.updated_at, 'This update changed. Reopen it before removing it.', 409);
    run('DELETE FROM project_updates WHERE id = ?', id);
    touchProject(projectId);
    return projectTeamIds(projectId);
  });
}

export function changeProjectResource(actor, projectId, input, id, remove = false) {
  return transaction(() => {
    assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
    const resourceId = writeResourceLink('project', projectId, input, id, remove);
    touchProject(projectId);
    return { id: resourceId, teams: projectTeamIds(projectId) };
  });
}

export const cycleDay = () => now().slice(0, 10);
export const hasRolledOver = id => Boolean(id && one('SELECT cycle_id FROM cycle_rollovers WHERE cycle_id = ?', id));
export const activeCycleStatus = category => ['unstarted', 'started'].includes(category);

export function changeCycleArchive(actor, id, input, day = cycleDay()) {
  assert(actor.role !== 'guest', 'Only workspace members can archive or restore cycles.', 403);
  assert(typeof input.archived === 'boolean' && Number.isInteger(input.version), 'Choose a cycle and its current version.');
  return transaction(() => {
    const cycle = one('SELECT * FROM cycles WHERE id = ?', id);
    assert(cycle && canSeeTeam(actor, cycle.team_id), 'Cycle not found.', 404);
    assert(cycle.version === input.version && Boolean(cycle.archived_at) !== input.archived, 'This cycle changed. Reopen it before trying again.', 409);
    assert(!input.archived || cycle.end_date < day, 'Only past cycles can be archived.', 409);
    const archivedAt = input.archived ? now() : null;
    run('UPDATE cycles SET archived_at = ?, updated_at = ?, version = version + 1 WHERE id = ?', archivedAt, now(), id);
    return { ...cycle, archived_at: archivedAt, version: cycle.version + 1 };
  });
}

export function configureRollover(teamId, input) {
  assert(typeof input.enabled === 'boolean', 'Choose whether cycle rollover is enabled.');
  assert(one('SELECT id FROM teams WHERE id = ?', teamId), 'Team not found.', 404);
  const day = cycleDay();
  transaction(() => {
    if (input.enabled) run('INSERT OR IGNORE INTO cycle_rollover_settings VALUES (?, ?)', teamId, day);
    else run('DELETE FROM cycle_rollover_settings WHERE team_id = ?', teamId);
    if (!Object.hasOwn(input, 'schedule')) return;
    if (input.schedule === null) {
      run('DELETE FROM cycle_schedules WHERE team_id = ?', teamId);
      return;
    }
    const schedule = input.schedule;
    assert(schedule && typeof schedule === 'object', 'Choose valid cycle schedule settings.');
    const { duration_weeks, cooldown_weeks, upcoming_count } = schedule;
    assert(Number.isInteger(duration_weeks) && duration_weeks >= 1 && duration_weeks <= 8, 'Choose a duration from 1 to 8 weeks.');
    assert(Number.isInteger(cooldown_weeks) && cooldown_weeks >= 0 && cooldown_weeks <= 4, 'Choose a break from 0 to 4 weeks.');
    assert(Number.isInteger(upcoming_count) && upcoming_count >= 1 && upcoming_count <= 15, 'Choose 1 to 15 upcoming cycles.');
    run(`INSERT INTO cycle_schedules VALUES (?, ?, ?, ?, ?) ON CONFLICT(team_id) DO UPDATE SET
      duration_weeks = excluded.duration_weeks, cooldown_weeks = excluded.cooldown_weeks, upcoming_count = excluded.upcoming_count`,
      teamId, day, duration_weeks, cooldown_weeks, upcoming_count);
  });
}

function addDays(day, count) {
  const next = new Date(Date.parse(day) + count * 86_400_000);
  return next.getUTCFullYear() <= 9999 ? next.toISOString().slice(0, 10) : null;
}

export function generateCycles(day = cycleDay()) {
  return transaction(() => {
    const affected = [];
    for (const schedule of all('SELECT * FROM cycle_schedules')) {
      const team = schedule.team_id;
      const prior = one('SELECT name, end_date FROM cycles WHERE team_id = ? ORDER BY end_date DESC LIMIT 1', team);
      let future = one('SELECT count(*) AS count FROM cycles WHERE team_id = ? AND start_date > ?', team, day).count;
      const priorEnd = prior ? addDays(prior.end_date, 1 + schedule.cooldown_weeks * 7) : schedule.enabled_from;
      if (!priorEnd) continue;
      let start = priorEnd > schedule.enabled_from ? priorEnd : schedule.enabled_from;
      let number = Number(prior?.name.match(/(\d{1,9})$/)?.[1]) || one('SELECT count(*) AS count FROM cycles WHERE team_id = ?', team).count;
      let created = 0;
      // Limit work per run if the server catches up after a long interruption.
      while (start && future < schedule.upcoming_count && created < 100) {
        const end = addDays(start, schedule.duration_weeks * 7 - 1);
        if (!end) break;
        run('INSERT INTO cycles(id, team_id, name, start_date, end_date, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          randomUUID(), team, `Cycle ${++number}`, start, end, now());
        if (start > day) future += 1;
        start = addDays(end, 1 + schedule.cooldown_weeks * 7);
        created += 1;
      }
      if (created) affected.push(team);
    }
    return affected;
  });
}

export function rollOverCycles(day = cycleDay()) {
  return transaction(() => {
    const ready = all(`SELECT cycle.id, cycle.team_id, (
       SELECT next.id FROM cycles AS next WHERE next.team_id = cycle.team_id AND next.start_date > cycle.end_date AND next.archived_at IS NULL
       ORDER BY next.start_date LIMIT 1
      ) AS next_id FROM cycles AS cycle
      JOIN cycle_rollover_settings AS setting ON setting.team_id = cycle.team_id
      WHERE cycle.end_date >= setting.enabled_from AND cycle.end_date < ? AND cycle.archived_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM cycle_rollovers WHERE cycle_id = cycle.id) ORDER BY cycle.end_date`, day);
    const affected = new Set();
    for (const cycle of ready) {
      const next = one('SELECT name FROM cycles WHERE id = ? AND start_date <= ?', cycle.next_id, day);
      if (!next) continue;
      const issues = all(`SELECT issue.id, issue.updated_at, issue.estimate, status.category FROM issues AS issue
        JOIN statuses AS status ON status.id = issue.status_id WHERE issue.cycle_id = ? AND issue.archived_at IS NULL AND issue.deleted_at IS NULL`, cycle.id);
      const carry = issues.filter(issue => activeCycleStatus(issue.category));
      const completed = issues.filter(issue => issue.category === 'completed');
      const settings = estimateSettings(cycle.team_id);
      const effort = items => settings?.estimate_enabled ? items.reduce((total, issue) => total + effortPoints(issue.estimate, settings), 0) : null;
      run(`INSERT INTO cycle_rollovers(cycle_id, next_cycle_id, total, completed, carried, recorded_at, effort_total, effort_completed, effort_carried)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, cycle.id, cycle.next_id, issues.length, completed.length, carry.length, now(), effort(issues), effort(completed), effort(carry));
      for (const issue of carry) {
        run('UPDATE issues SET cycle_id = ?, updated_at = ? WHERE id = ?', cycle.next_id, nextIssueTimestamp(issue), issue.id);
        recordActivity(issue.id, 'cycle-rollover', `carried this issue forward to ${next.name}`);
      }
      affected.add(cycle.team_id);
    }
    return [...affected];
  });
}
