import { all, one, run, transaction } from './db.mjs';
import { assert, date } from './validation.mjs';
import { requireActiveTeam, canSeeTeam } from './workspace.mjs';
import { cycleCalendarDay } from './public/cycle-calendar.js';

const dayMs = 86_400_000;
const weekday = time => new Date(time).getUTCDay() || 7;

export function availabilityMinutes(cycle, workingDays, dailyMinutes, daysOff) {
  const start = Date.parse(cycle.start_date);
  const days = (Date.parse(cycle.end_date) - start) / dayMs + 1;
  const fullWeeks = Math.floor(days / 7);
  let working = fullWeeks * workingDays.length;
  for (let offset = 0; offset < days % 7; offset++) {
    if (workingDays.includes(weekday(start + offset * dayMs))) working++;
  }
  const unavailable = daysOff.filter(day => day >= cycle.start_date && day <= cycle.end_date
    && workingDays.includes(weekday(Date.parse(day)))).length;
  return { scheduledMinutes: working * dailyMinutes, unavailableMinutes: unavailable * dailyMinutes,
    availableMinutes: (working - unavailable) * dailyMinutes };
}

export function cycleAvailability(actor, cycle, past) {
  const roster = all(`SELECT person.id, person.name, entry.working_days, entry.daily_minutes, entry.days_off, entry.version
    FROM team_members AS team JOIN active_workspace_members AS member ON member.person_id = team.person_id AND member.role <> 'guest'
    JOIN people AS person ON person.id = team.person_id LEFT JOIN cycle_availability AS entry
      ON entry.person_id = person.id AND entry.cycle_id = ?
    WHERE team.team_id = ? ORDER BY person.name COLLATE NOCASE, person.id`, cycle.id, cycle.team_id);
  const people = roster.map(({ id, name, working_days, daily_minutes, days_off, version }) => {
    const canEdit = !past && (actor.role === 'owner' || actor.id === id);
    if (version === null) return { id, name, canEdit, version: 0 };
    const workingDays = JSON.parse(working_days);
    const daysOff = JSON.parse(days_off);
    return { id, name, canEdit, version, ...availabilityMinutes(cycle, workingDays, daily_minutes, daysOff),
      ...(canEdit ? { workingDays, dailyMinutes: daily_minutes, daysOff: daysOff.filter(day => day >= cycle.start_date && day <= cycle.end_date) } : {}) };
  });
  return { people, configured: people.filter(person => person.version > 0).length,
    availableMinutes: people.reduce((total, person) => total + (person.availableMinutes ?? 0), 0) };
}

export function saveCycleAvailability(actor, cycleId, personId, input) {
  assert(actor.role !== 'guest', 'Availability is available to workspace members.', 403);
  return transaction(() => {
    const cycle = one(`SELECT cycle.*, COALESCE(cycle.timezone, team.cycle_timezone) AS zone FROM cycles AS cycle
      JOIN teams AS team ON team.id = cycle.team_id WHERE cycle.id = ?`, cycleId);
    assert(cycle && canSeeTeam(actor, cycle.team_id), 'Cycle not found.', 404);
    requireActiveTeam(cycle.team_id);
    assert(actor.role === 'owner' || actor.id === personId, 'You can edit only your own availability.', 403);
    assert(one(`SELECT 1 FROM team_members AS team JOIN active_workspace_members AS member ON member.person_id = team.person_id
      WHERE team.team_id = ? AND team.person_id = ? AND member.role <> 'guest'`, cycle.team_id, personId), 'Team member not found.', 404);
    assert(!cycle.archived_at && cycle.end_date >= cycleCalendarDay(Date.now(), cycle.zone), 'Availability is read-only for past cycles.', 409);
    const version = one('SELECT version FROM cycle_availability WHERE cycle_id = ? AND person_id = ?', cycleId, personId)?.version ?? 0;
    assert(input.version === version, 'Availability changed. Reopen the editor before saving.', 409);
    const { workingDays, dailyMinutes, daysOff } = input;
    assert(Array.isArray(workingDays) && workingDays.length <= 7 && new Set(workingDays).size === workingDays.length
      && workingDays.every(day => Number.isInteger(day) && day >= 1 && day <= 7), 'Choose valid working days.');
    assert(Number.isInteger(dailyMinutes) && dailyMinutes >= 0 && dailyMinutes <= 1440, 'Choose between zero and 24 hours per day.');
    assert(Array.isArray(daysOff) && daysOff.length <= 366 && new Set(daysOff).size === daysOff.length
      && daysOff.every(day => date(day, 'Day off') && day >= cycle.start_date && day <= cycle.end_date), 'Choose days off within the cycle.');
    run(`INSERT INTO cycle_availability(cycle_id, person_id, working_days, daily_minutes, days_off)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(cycle_id, person_id) DO UPDATE SET working_days = excluded.working_days,
        daily_minutes = excluded.daily_minutes, days_off = excluded.days_off, version = version + 1`,
    cycleId, personId, JSON.stringify(workingDays), dailyMinutes, JSON.stringify(daysOff));
    return { teamId: cycle.team_id, version: version + 1 };
  });
}
