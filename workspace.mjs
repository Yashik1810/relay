import { all, one, run, now, transaction } from './db.mjs';
import { listInvitations, workspace } from './auth.mjs';
import { assert } from './validation.mjs';
import { initiativeSnapshot } from './initiatives.mjs';

const visibleTeam = `(
  (team.visibility = 'workspace' AND ? <> 'guest')
  OR EXISTS (SELECT 1 FROM team_members AS member WHERE member.team_id = team.id AND member.person_id = ?)
)`;

export function canSeeTeam(actor, teamId) {
  return Boolean(one(`SELECT team.id FROM teams AS team WHERE team.id = ? AND ${visibleTeam}`, teamId, actor.role, actor.id));
}

export function teamReviewer(actor, teamId) {
  return canSeeTeam(actor, teamId) && (actor.role === 'owner' || Boolean(one(
    'SELECT person_id FROM team_members WHERE team_id = ? AND person_id = ?', teamId, actor.id)));
}

export function visibleTeams(actor) {
  return all(`SELECT team.id, team.name, team.code, team.color, team.visibility,
    intake.team_id IS NOT NULL AS triage_enabled, COALESCE(intake.require_priority, 0) AS triage_requires_priority,
    rollover.team_id IS NOT NULL AS rollover_enabled, workflow.default_status_id,
    estimate.estimate_enabled, estimate.estimate_scale, estimate.estimate_extended, estimate.estimate_allow_zero, estimate.estimate_include_unestimated
    FROM teams AS team LEFT JOIN team_triage AS intake ON intake.team_id = team.id
    LEFT JOIN cycle_rollover_settings AS rollover ON rollover.team_id = team.id
    LEFT JOIN team_workflows AS workflow ON workflow.team_id = team.id
    LEFT JOIN team_estimates AS estimate ON estimate.team_id = team.id
    WHERE ${visibleTeam} ORDER BY team.rowid`, actor.role, actor.id).map(team => {
    const isTeamMember = teamReviewer(actor, team.id);
    return { ...team, is_team_member: isTeamMember, can_triage: Boolean(team.triage_enabled && isTeamMember) };
  });
}

export function projectTeamIds(projectId) {
  return all('SELECT team_id FROM project_teams WHERE project_id = ?', projectId).map(link => link.team_id);
}

export function canSeeProject(actor, projectId) {
  return projectTeamIds(projectId).some(team => canSeeTeam(actor, team));
}

export function canEditProject(actor, projectId) {
  const teams = projectTeamIds(projectId);
  return actor.role !== 'guest' && teams.length > 0 && teams.every(team => canSeeTeam(actor, team));
}

function assignablePeople(team) {
  return all(`SELECT person.id FROM people AS person
    LEFT JOIN workspace_members AS member ON member.person_id = person.id
    WHERE (? = 'workspace' AND person.id <> 'cycle-rollover' AND (member.role IS NULL OR member.role <> 'guest'))
      OR EXISTS (SELECT 1 FROM team_members WHERE team_id = ? AND person_id = person.id)`, team.visibility, team.id).map(person => person.id);
}

export function canAssign(actor, team, personId) {
  if (!assignablePeople(team).includes(personId)) return false;
  if (actor.role !== 'guest' || personId === actor.id) return true;
  return Boolean(one('SELECT person_id FROM workspace_members WHERE person_id = ?', personId));
}

export function recordActivity(issueId, actorId, body, kind = 'event') {
  run('INSERT INTO activity(issue_id, actor_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?)', issueId, actorId, kind, body, now());
}

export function nextIssueTimestamp(issue) {
  return new Date(Math.max(Date.now(), Date.parse(issue.updated_at) + 1)).toISOString();
}

export function visibleIssue(actor, issue) {
  const canSeeRelation = id => {
    const target = id && one('SELECT team_id FROM issues WHERE id = ?', id);
    return target && canSeeTeam(actor, target.team_id) ? id : null;
  };
  const template = issue.template_id && one('SELECT team_id FROM issue_templates WHERE id = ?', issue.template_id);
  return { ...issue, duplicate_of_id: canSeeRelation(issue.duplicate_of_id), parent_id: canSeeRelation(issue.parent_id),
    template_id: template && (!template.team_id || canSeeTeam(actor, template.team_id)) ? issue.template_id : null };
}

export function snapshot(actor) {
  const teams = visibleTeams(actor);
  const ids = teams.map(team => team.id);
  const placeholders = ids.map(() => '?').join(', ') || 'NULL';
  const byTeams = sql => all(sql.replaceAll(':teams', placeholders), ...ids);
  const templates = byTeams('SELECT * FROM issue_templates WHERE team_id IS NULL OR team_id IN (:teams) ORDER BY name COLLATE NOCASE')
    .map(template => ({ ...template, config: JSON.parse(template.config) }));
  const templateIds = new Set(templates.map(template => template.id));
  const rawIssues = byTeams('SELECT * FROM issues WHERE team_id IN (:teams) ORDER BY rowid DESC');
  const visibleIds = new Set(rawIssues.map(issue => issue.id));
  const issues = rawIssues.map(issue => ({ ...issue,
    duplicate_of_id: visibleIds.has(issue.duplicate_of_id) ? issue.duplicate_of_id : null,
    parent_id: visibleIds.has(issue.parent_id) ? issue.parent_id : null,
    template_id: templateIds.has(issue.template_id) ? issue.template_id : null,
  }));
  const issueAliases = byTeams('SELECT identifier, issue_id FROM issue_aliases WHERE team_id IN (:teams)').filter(alias => visibleIds.has(alias.issue_id));
  const inbox = all(`SELECT notice.issue_id, notice.actor_id, notice.kind, notice.updated_at, notice.read_at, notice.snoozed_until
    FROM inbox_notifications AS notice JOIN issues AS issue ON issue.id = notice.issue_id
    WHERE notice.person_id = ? AND issue.team_id IN (${placeholders}) ORDER BY notice.updated_at DESC, notice.issue_id`, actor.id, ...ids);
  const subscriptions = all(`SELECT subscription.issue_id FROM issue_subscriptions AS subscription
    JOIN issues AS issue ON issue.id = subscription.issue_id
    WHERE subscription.person_id = ? AND subscription.subscribed = 1 AND issue.team_id IN (${placeholders})`, actor.id, ...ids).map(row => row.issue_id);
  const activity = byTeams('SELECT activity.* FROM activity JOIN issues ON issues.id = activity.issue_id WHERE issues.team_id IN (:teams) ORDER BY activity.id');
  const allowedProjects = byTeams(`SELECT projects.* FROM projects WHERE EXISTS (
    SELECT 1 FROM project_teams WHERE project_id = projects.id AND team_id IN (:teams)
  ) ORDER BY projects.rowid`);
  const projects = allowedProjects.map(project => ({ ...project, can_edit: canEditProject(actor, project.id) }));
  const initiativeData = initiativeSnapshot(actor, teams, projects);
  const cycles = byTeams('SELECT * FROM cycles WHERE team_id IN (:teams) ORDER BY start_date DESC, rowid');
  const views = all('SELECT id, name, config FROM views WHERE owner_id = ? ORDER BY rowid', actor.id)
    .map(view => ({ ...view, config: JSON.parse(view.config) }))
    .filter(view => canSeeViewScope(actor, view.config.scope));
  const visibleFavoriteIds = {
    issue: visibleIds, team: new Set(ids), project: new Set(projects.map(project => project.id)),
    cycle: new Set(cycles.map(cycle => cycle.id)), view: new Set(views.map(view => view.id)),
    initiative: new Set(initiativeData.initiatives.map(initiative => initiative.id)),
  };
  const favorites = all('SELECT kind, resource_id FROM favorites WHERE person_id = ? ORDER BY rowid', actor.id)
    .filter(favorite => visibleFavoriteIds[favorite.kind].has(favorite.resource_id));
  const projectUpdates = byTeams(`SELECT update_entry.* FROM project_updates AS update_entry WHERE EXISTS (
    SELECT 1 FROM project_teams WHERE project_id = update_entry.project_id AND team_id IN (:teams)
  ) ORDER BY update_entry.created_at DESC, update_entry.rowid DESC`);
  const assignable = Object.fromEntries(teams.map(team => [team.id, assignablePeople(team).filter(id =>
    actor.role !== 'guest' || id === actor.id || one('SELECT person_id FROM workspace_members WHERE person_id = ?', id))]));
  const people = new Set([actor.id, ...Object.values(assignable).flat()]);
  for (const issue of issues) {
    people.add(issue.creator_id);
    if (issue.assignee_id) people.add(issue.assignee_id);
  }
  for (const entry of activity) people.add(entry.actor_id);
  for (const entry of inbox) people.add(entry.actor_id);
  for (const entry of projectUpdates) people.add(entry.author_id);
  const initiativeOwners = actor.role === 'guest' ? [] : all("SELECT person_id FROM workspace_members WHERE role <> 'guest'").map(row => row.person_id);
  for (const id of initiativeOwners) people.add(id);
  for (const project of projects) {
    if (project.lead_id) people.add(project.lead_id);
  }
  return {
    viewer: actor.id,
    role: actor.role,
    workspace: workspace(),
    people: all('SELECT * FROM people ORDER BY name').filter(person => people.has(person.id)),
    assignable,
    teams,
    statuses: byTeams('SELECT * FROM statuses WHERE team_id IN (:teams) ORDER BY position, rowid'),
    projects,
    projectDependencies: all('SELECT blocking_id, blocked_id FROM project_dependencies')
      .filter(dependency => visibleFavoriteIds.project.has(dependency.blocking_id) && visibleFavoriteIds.project.has(dependency.blocked_id)),
    projectUpdates,
    milestones: all('SELECT * FROM milestones ORDER BY target_date IS NULL, target_date, rowid').filter(milestone => projects.some(project => project.id === milestone.project_id)),
    projectTeams: byTeams('SELECT * FROM project_teams WHERE team_id IN (:teams)'),
    cycles,
    cycleRollovers: byTeams('SELECT rollover.* FROM cycle_rollovers AS rollover JOIN cycles ON cycles.id = rollover.cycle_id WHERE cycles.team_id IN (:teams)'),
    labels: all('SELECT * FROM labels ORDER BY name COLLATE NOCASE, rowid').filter(label => !label.team_id || ids.includes(label.team_id)),
    issueTemplates: templates,
    issueTemplateDefaults: byTeams('SELECT * FROM issue_template_defaults WHERE team_id IN (:teams)').filter(setting => templateIds.has(setting.template_id)),
    issues,
    issueAliases,
    issueRelations: byTeams(`SELECT relation.* FROM issue_relations AS relation
      JOIN issues AS source ON source.id = relation.source_id WHERE source.team_id IN (:teams)`)
      .filter(relation => visibleIds.has(relation.target_id)),
    issueLabels: byTeams('SELECT issue_labels.* FROM issue_labels JOIN issues ON issues.id = issue_labels.issue_id WHERE issues.team_id IN (:teams)'),
    activity,
    inbox,
    subscriptions,
    views,
    favorites,
    ...initiativeData,
    initiativeOwners,
  };
}

export function canSeeViewScope(actor, scope) {
  if (typeof scope !== 'string') return false;
  const [kind, id, extra] = scope.split('/');
  if (extra !== undefined) return false;
  if (id === undefined) return ['issues', 'mine', 'archive'].includes(kind);
  if (kind === 'team') return canSeeTeam(actor, id);
  if (kind === 'projects') return canSeeProject(actor, id);
  if (kind === 'cycles') {
    const cycle = one('SELECT team_id FROM cycles WHERE id = ?', id);
    return Boolean(cycle && canSeeTeam(actor, cycle.team_id));
  }
  return false;
}

export function workspaceSettings() {
  return {
    members: all(`SELECT person.id, person.name, person.initials, person.color, account.email, member.role
      FROM workspace_members AS member JOIN accounts AS account ON account.person_id = member.person_id
      JOIN people AS person ON person.id = member.person_id ORDER BY person.name`),
    teams: all(`SELECT team.id, team.name, team.code, team.color, team.visibility,
      intake.team_id IS NOT NULL AS triage_enabled, COALESCE(intake.require_priority, 0) AS triage_requires_priority,
      rollover.team_id IS NOT NULL AS rollover_enabled, schedule.duration_weeks, schedule.cooldown_weeks, schedule.upcoming_count FROM teams AS team
      LEFT JOIN team_triage AS intake ON intake.team_id = team.id
      LEFT JOIN cycle_schedules AS schedule ON schedule.team_id = team.id
      LEFT JOIN cycle_rollover_settings AS rollover ON rollover.team_id = team.id ORDER BY team.rowid`),
    teamMembers: all('SELECT team_id, person_id FROM team_members'),
    invitations: listInvitations(),
  };
}

export function updateTeamAccess(actor, id, input) {
  const team = one('SELECT id, visibility FROM teams WHERE id = ?', id);
  assert(team, 'Team not found.', 404);
  const visibility = input.visibility;
  const members = input.member_ids;
  assert(['workspace', 'private'].includes(visibility), 'Choose a team visibility.');
  assert(Array.isArray(members) && members.every(member => typeof member === 'string' && one('SELECT person_id FROM workspace_members WHERE person_id = ?', member)), 'Choose workspace members.');
  return transaction(() => {
    const membership = all('SELECT person_id AS id, role FROM workspace_members');
    const affected = new Set(membership.filter(member => canSeeTeam(member, id)).map(member => member.id));
    const selected = new Set(members);
    if (visibility === 'private') selected.add(actor.id);
    run('UPDATE teams SET visibility = ? WHERE id = ?', visibility, id);
    run('DELETE FROM team_members WHERE team_id = ?', id);
    for (const person of selected) run('INSERT INTO team_members VALUES (?, ?)', id, person);
    const eligible = new Set(assignablePeople({ id, visibility }));
    const issues = all('SELECT id, assignee_id, updated_at FROM issues WHERE team_id = ? AND archived_at IS NULL AND assignee_id IS NOT NULL', id);
    for (const issue of issues) {
      if (eligible.has(issue.assignee_id)) continue;
      run('UPDATE issues SET assignee_id = NULL, updated_at = ? WHERE id = ?', nextIssueTimestamp(issue), issue.id);
      recordActivity(issue.id, actor.id, 'cleared the assignee after a team access change');
    }
    for (const member of membership) if (canSeeTeam(member, id)) affected.add(member.id);
    affected.add(actor.id);
    return [...affected];
  });
}
