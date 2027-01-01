import { randomUUID } from 'node:crypto';
import { all, one, run, now, transaction } from './db.mjs';
import { estimateSettings } from './estimates.mjs';
import { effortPoints } from './public/estimation.js';
import { canEditProject, canSeeTeam, requireActiveTeam, nextIssueTimestamp, projectTeamIds, recordActivity, touchProject } from './workspace.mjs';
import { assert, date, string } from './validation.mjs';
import { notifyProjectUpdate } from './notifications.mjs';
import { clearProjectReminder } from './project-update-reminders.mjs';
import { writeResourceLink } from './resource-links.mjs';
import { normalizeTimeZone } from './service-calendar.mjs';
import { cycleCalendarDay } from './public/cycle-calendar.js';
import { teamCycleTimezone } from './cycle-calendar.mjs';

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
      run('INSERT INTO milestones (id, project_id, name, description, target_date) VALUES (?, ?, ?, ?, ?)', milestone, projectId, name, description, target);
    }
    touchProject(projectId);
    return { id: milestone, teams: projectTeamIds(projectId) };
  });
}

function moveProjectRow(actor, projectId, { id, direction, expected }, table, defaultOrder, label) {
  assert(typeof id === 'string' && ['earlier', 'later'].includes(direction) && Array.isArray(expected), 'Choose an item and direction.');
  return transaction(() => {
    assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
    const order = all(`SELECT id FROM ${table} WHERE project_id = ?
      ORDER BY position IS NULL, position, ${defaultOrder}`, projectId).map(row => row.id);
    const index = order.indexOf(id);
    assert(index !== -1, `${label} not found.`, 404);
    assert(order.length === expected.length && order.every((value, position) => value === expected[position]),
      `${label} order changed. Review the current order and try again.`, 409);
    const destination = index + (direction === 'earlier' ? -1 : 1);
    if (destination < 0 || destination >= order.length) return false;
    order.splice(index, 1);
    order.splice(destination, 0, id);
    order.forEach((row, position) => {
      run(`UPDATE ${table} SET position = ? WHERE id = ? AND position IS NOT ?`, position, row, position);
    });
    touchProject(projectId);
    return true;
  });
}

export function moveMilestone(actor, projectId, input) {
  return moveProjectRow(actor, projectId, input, 'milestones', 'target_date IS NULL, target_date, rowid', 'Milestone');
}

export function moveProjectResource(actor, projectId, input) {
  return moveProjectRow(actor, projectId, input, 'project_resources', 'rowid', 'Link');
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

export const hasRolledOver = id => Boolean(id && one('SELECT cycle_id FROM cycle_rollovers WHERE cycle_id = ?', id));
export const activeCycleStatus = category => ['unstarted', 'started'].includes(category);

export function changeCycleArchive(actor, id, input, time = Date.now()) {
  assert(actor.role !== 'guest', 'Only workspace members can archive or restore cycles.', 403);
  assert(typeof input.archived === 'boolean' && Number.isInteger(input.version), 'Choose a cycle and its current version.');
  return transaction(() => {
    const cycle = one('SELECT * FROM cycles WHERE id = ?', id);
    assert(cycle && canSeeTeam(actor, cycle.team_id), 'Cycle not found.', 404);
    requireActiveTeam(cycle.team_id);
    assert(cycle.version === input.version && Boolean(cycle.archived_at) !== input.archived, 'This cycle changed. Reopen it before trying again.', 409);
    const day = cycleCalendarDay(time, cycle.timezone || teamCycleTimezone(cycle.team_id));
    assert(!input.archived || cycle.end_date < day, 'Only past cycles can be archived.', 409);
    const archivedAt = input.archived ? now() : null;
    run('UPDATE cycles SET archived_at = ?, updated_at = ?, version = version + 1 WHERE id = ?', archivedAt, now(), id);
    return { ...cycle, archived_at: archivedAt, version: cycle.version + 1 };
  });
}

function cycleSettingsInput(teamId, input, time) {
  assert(typeof input.enabled === 'boolean', 'Choose whether cycle rollover is enabled.');
  const team = one('SELECT cycle_timezone FROM teams WHERE id = ?', teamId);
  assert(team, 'Team not found.', 404);
  const timezone = Object.hasOwn(input, 'timezone') ? normalizeTimeZone(input.timezone) : team.cycle_timezone;
  const day = cycleCalendarDay(time, timezone);
  const existing = one('SELECT * FROM cycle_schedules WHERE team_id = ?', teamId);
  if (!Object.hasOwn(input, 'schedule') || input.schedule === null) {
    return { timezone, previousTimezone: team.cycle_timezone, day, schedule: input.schedule === null ? null : existing };
  }
  const schedule = input.schedule;
  assert(schedule && typeof schedule === 'object' && !Array.isArray(schedule), 'Choose valid cycle schedule settings.');
  const { duration_weeks, cooldown_weeks, upcoming_count, start_weekday = existing?.start_weekday ?? null,
    paused = Boolean(existing?.paused) } = schedule;
  assert(Number.isInteger(duration_weeks) && duration_weeks >= 1 && duration_weeks <= 8, 'Choose a duration from 1 to 8 weeks.');
  assert(Number.isInteger(cooldown_weeks) && cooldown_weeks >= 0 && cooldown_weeks <= 4, 'Choose a break from 0 to 4 weeks.');
  assert(Number.isInteger(upcoming_count) && upcoming_count >= 1 && upcoming_count <= 15, 'Choose 1 to 15 upcoming cycles.');
  assert(start_weekday === null || Number.isInteger(start_weekday) && start_weekday >= 1 && start_weekday <= 7, 'Choose a valid start weekday.');
  assert(typeof paused === 'boolean', 'Choose whether automatic generation is paused.');
  const enabled_from = !existing || existing.paused && !paused && existing.enabled_from < day ? day : existing.enabled_from;
  return { timezone, previousTimezone: team.cycle_timezone, day,
    schedule: { enabled_from, duration_weeks, cooldown_weeks, upcoming_count, start_weekday, paused } };
}

export function configureRollover(teamId, input, time = Date.now()) {
  transaction(() => {
    const { timezone, previousTimezone, day, schedule } = cycleSettingsInput(teamId, input, time);
    if (timezone !== previousTimezone) {
      const oldDay = cycleCalendarDay(time, previousTimezone);
      run(`UPDATE cycles SET timezone = ? WHERE team_id = ? AND timezone IS NULL
        AND (end_date < ? OR id IN (SELECT cycle_id FROM cycle_rollovers)
          OR id IN (SELECT cycle_id FROM cycle_report_snapshots WHERE closed = 1))`, previousTimezone, teamId, oldDay);
      run('UPDATE teams SET cycle_timezone = ? WHERE id = ?', timezone, teamId);
    }
    if (input.enabled) run('INSERT OR IGNORE INTO cycle_rollover_settings VALUES (?, ?)', teamId, day);
    else run('DELETE FROM cycle_rollover_settings WHERE team_id = ?', teamId);
    if (!Object.hasOwn(input, 'schedule')) return;
    if (!schedule) {
      run('DELETE FROM cycle_schedules WHERE team_id = ?', teamId);
      return;
    }
    const { enabled_from, duration_weeks, cooldown_weeks, upcoming_count, start_weekday, paused } = schedule;
    run(`INSERT INTO cycle_schedules(team_id, enabled_from, duration_weeks, cooldown_weeks, upcoming_count, start_weekday, paused)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(team_id) DO UPDATE SET enabled_from = excluded.enabled_from,
        duration_weeks = excluded.duration_weeks, cooldown_weeks = excluded.cooldown_weeks,
        upcoming_count = excluded.upcoming_count, start_weekday = excluded.start_weekday, paused = excluded.paused`,
      teamId, enabled_from, duration_weeks, cooldown_weeks, upcoming_count, start_weekday, Number(paused));
  });
}

function addDays(day, count) {
  const next = new Date(Date.parse(day) + count * 86_400_000);
  return next.getUTCFullYear() <= 9999 ? next.toISOString().slice(0, 10) : null;
}

function planCycleGeneration(teamId, schedule, day) {
  const prior = one('SELECT name, end_date FROM cycles WHERE team_id = ? ORDER BY end_date DESC LIMIT 1', teamId);
  const upcoming = one('SELECT count(*) AS count FROM cycles WHERE team_id = ? AND start_date > ? AND archived_at IS NULL', teamId, day).count;
  const dates = [];
  if (!schedule || schedule.paused) return { dates, upcoming, day };
  const earliest = prior ? addDays(prior.end_date, 1 + schedule.cooldown_weeks * 7) : schedule.enabled_from;
  if (!earliest) return { dates, upcoming, day };
  let start = earliest > schedule.enabled_from ? earliest : schedule.enabled_from;
  if (schedule.start_weekday) {
    const weekday = new Date(start).getUTCDay() || 7;
    start = addDays(start, (schedule.start_weekday - weekday + 7) % 7);
  }
  let future = upcoming;
  let number = Number(prior?.name.match(/(\d{1,9})$/)?.[1]) || one('SELECT count(*) AS count FROM cycles WHERE team_id = ?', teamId).count;
  // Bound each batch during catch-up after a scheduler outage.
  while (start && future < schedule.upcoming_count && dates.length < 100) {
    const end = addDays(start, schedule.duration_weeks * 7 - 1);
    if (!end) break;
    dates.push({ name: `Cycle ${++number}`, start_date: start, end_date: end });
    if (start > day) future += 1;
    start = addDays(end, 1 + schedule.cooldown_weeks * 7);
  }
  return { dates, upcoming, day };
}

export function previewCycleSchedule(teamId, input, time = Date.now()) {
  const { timezone, day, schedule } = cycleSettingsInput(teamId, input, time);
  return { ...planCycleGeneration(teamId, schedule, day), timezone,
    status: !schedule ? 'disabled' : schedule.paused ? 'paused' : 'enabled' };
}

export function inspectUpcomingCycleRemoval(actor, id, time = Date.now()) {
  assert(actor.role !== 'guest', 'Cycle administration is available to members.', 403);
  const cycle = one(`SELECT cycle.*, COALESCE(cycle.timezone, team.cycle_timezone) AS calendar_zone
    FROM cycles AS cycle JOIN teams AS team ON team.id = cycle.team_id WHERE cycle.id = ?`, id);
  assert(cycle && canSeeTeam(actor, cycle.team_id), 'Cycle not found.', 404);
  requireActiveTeam(cycle.team_id);
  assert(!cycle.archived_at && cycle.start_date > cycleCalendarDay(time, cycle.calendar_zone), 'Only upcoming cycles can be removed.', 409);
  const issues = one('SELECT count(*) AS total FROM issues WHERE cycle_id = ?', id).total;
  const referenced = Boolean(one(`SELECT 1 WHERE
    EXISTS(SELECT 1 FROM cycle_rollovers WHERE cycle_id = ? OR next_cycle_id = ?)
    OR EXISTS(SELECT 1 FROM cycle_report_snapshots WHERE cycle_id = ?)
    OR EXISTS(SELECT 1 FROM views WHERE json_extract(config, '$.scope') = ? OR json_extract(config, '$.filters.cycle') = ?)
    OR EXISTS(SELECT 1 FROM views, json_tree(views.config, '$.filters.rules') AS rule WHERE rule.atom = ?)
    OR EXISTS(SELECT 1 FROM issue_drafts WHERE submitted_issue_id IS NULL AND json_extract(values_json, '$.cycle_id') = ?)`,
  id, id, id, `cycles/${id}`, id, id, id));
  const willGenerate = Boolean(one('SELECT team_id FROM cycle_schedules WHERE team_id = ? AND paused = 0', cycle.team_id));
  return { id, name: cycle.name, team_id: cycle.team_id, version: cycle.version, issues, referenced, willGenerate };
}

export function removeUpcomingCycle(actor, id, input) {
  return transaction(() => {
    const cycle = inspectUpcomingCycleRemoval(actor, id);
    assert(input.version === cycle.version, 'This cycle changed. Review it before removing.', 409);
    assert(!cycle.issues, 'Move the linked issues out of this cycle before removing it.', 409);
    assert(!cycle.referenced, 'This cycle is still referenced by saved work or history.', 409);
    run("DELETE FROM favorites WHERE kind = 'cycle' AND resource_id = ?", id);
    run('DELETE FROM cycles WHERE id = ?', id);
    return cycle;
  });
}

export function generateCycles(time = Date.now()) {
  return transaction(() => {
    const affected = [];
    for (const schedule of all('SELECT schedule.*, team.cycle_timezone FROM cycle_schedules AS schedule JOIN teams AS team ON team.id = schedule.team_id WHERE schedule.paused = 0 AND team.retired_at IS NULL AND team.deleted_at IS NULL')) {
      const team = schedule.team_id;
      const day = cycleCalendarDay(time, schedule.cycle_timezone);
      const { dates } = planCycleGeneration(team, schedule, day);
      for (const { name, start_date, end_date } of dates) {
        run('INSERT INTO cycles(id, team_id, name, start_date, end_date, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          randomUUID(), team, name, start_date, end_date, now());
      }
      if (dates.length) affected.push(team);
    }
    return affected;
  });
}

export function rollOverCycles(time = Date.now(), beforeCarryover) {
  return transaction(() => {
    const ready = all(`SELECT cycle.id, cycle.team_id, cycle.end_date, team.cycle_timezone,
      COALESCE(cycle.timezone, team.cycle_timezone) AS timezone, (
       SELECT next.id FROM cycles AS next WHERE next.team_id = cycle.team_id AND next.start_date > cycle.end_date AND next.archived_at IS NULL
       ORDER BY next.start_date LIMIT 1
      ) AS next_id FROM cycles AS cycle
      JOIN cycle_rollover_settings AS setting ON setting.team_id = cycle.team_id
      JOIN teams AS team ON team.id = cycle.team_id
      WHERE team.retired_at IS NULL AND team.deleted_at IS NULL AND cycle.end_date >= setting.enabled_from AND cycle.archived_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM cycle_rollovers WHERE cycle_id = cycle.id) ORDER BY cycle.end_date`);
    const affected = new Set();
    for (const cycle of ready) {
      if (cycle.end_date >= cycleCalendarDay(time, cycle.timezone) || !cycle.next_id) continue;
      const next = one('SELECT name, start_date, timezone FROM cycles WHERE id = ?', cycle.next_id);
      if (next.start_date > cycleCalendarDay(time, next.timezone || cycle.cycle_timezone)) continue;
      beforeCarryover?.(cycle, time);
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
