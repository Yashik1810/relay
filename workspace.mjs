import { all, one, run, now, transaction } from './db.mjs';
import { listInvitations, workspace } from './auth.mjs';
import { assert } from './validation.mjs';
import { canSeeInitiative, initiativeSnapshot } from './initiatives.mjs';
import { projectViewScope } from './public/planning-views.js';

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

export function activeProjectInTeam(projectId, teamId) {
  return Boolean(one(`SELECT project.id FROM project_teams AS link JOIN projects AS project ON project.id = link.project_id
    WHERE link.project_id = ? AND link.team_id = ? AND project.archived_at IS NULL AND project.deleted_at IS NULL`, projectId, teamId));
}

export function canSeeProject(actor, projectId) {
  const project = one('SELECT * FROM projects WHERE id = ?', projectId);
  return Boolean(project && project.deleted_at == null && projectTeamIds(projectId).some(team => canSeeTeam(actor, team)));
}

export function canManageProject(actor, projectId) {
  const teams = projectTeamIds(projectId);
  return actor.role !== 'guest' && teams.length > 0 && teams.every(team => canSeeTeam(actor, team));
}

export function canEditProject(actor, projectId) {
  const project = one('SELECT * FROM projects WHERE id = ?', projectId);
  return Boolean(project && project.archived_at == null && project.deleted_at == null && canManageProject(actor, projectId));
}

export function touchProject(id) {
  run('UPDATE projects SET updated_at = ?, version = version + 1 WHERE id = ?', now(), id);
}

function assignablePeople(team) {
  return all(`SELECT person.id FROM people AS person
    LEFT JOIN workspace_members AS member ON member.person_id = person.id
    WHERE (? = 'workspace' AND person.id NOT IN ('cycle-rollover', 'issue-rules', 'intake-forms') AND (member.role IS NULL OR member.role <> 'guest'))
      OR EXISTS (SELECT 1 FROM team_members WHERE team_id = ? AND person_id = person.id)`, team.visibility, team.id).map(person => person.id);
}

export function canAssign(actor, team, personId) {
  if (!assignablePeople(team).includes(personId)) return false;
  if (actor.role !== 'guest' || personId === actor.id) return true;
  return Boolean(one('SELECT person_id FROM workspace_members WHERE person_id = ?', personId));
}

export function recordActivity(issueId, actorId, body, kind = 'event') {
  return run('INSERT INTO activity(issue_id, actor_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?)', issueId, actorId, kind, body, now()).lastInsertRowid;
}

export function nextIssueTimestamp(issue, time = Date.now()) {
  return new Date(Math.max(time, Date.parse(issue.updated_at) + 1)).toISOString();
}

function visibleOriginal(issue, find) {
  const seen = new Set([issue.id]);
  let id = issue.duplicate_of_id;
  let original = null;
  while (id && !seen.has(id)) {
    const target = find(id);
    if (!target) break;
    original = id;
    seen.add(id);
    id = target.duplicate_of_id;
  }
  return original;
}

export function visibleIssue(actor, issue) {
  const canSeeRelation = id => {
    const target = id && one('SELECT * FROM issues WHERE id = ?', id);
    return target && target.deleted_at == null && canSeeTeam(actor, target.team_id) ? id : null;
  };
  const template = issue.template_id && one('SELECT team_id FROM issue_templates WHERE id = ?', issue.template_id);
  const { duplicate_previous_status_id, ...fields } = issue;
  const original = visibleOriginal(issue, id => {
    const target = one('SELECT * FROM issues WHERE id = ?', id);
    return target && target.deleted_at == null && canSeeTeam(actor, target.team_id) ? target : null;
  });
  const project = issue.project_id && canSeeProject(actor, issue.project_id) ? issue.project_id : null;
  return { ...fields, is_duplicate: Boolean(issue.duplicate_of_id), duplicate_of_id: original, parent_id: canSeeRelation(issue.parent_id),
    project_id: project, milestone_id: project ? issue.milestone_id : null,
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
  const rawIssues = byTeams('SELECT * FROM issues WHERE team_id IN (:teams) ORDER BY rowid DESC').filter(issue => issue.deleted_at == null);
  const visibleIssues = new Map(rawIssues.map(issue => [issue.id, issue]));
  const visibleIds = new Set(visibleIssues.keys());
  const allowedProjects = byTeams(`SELECT projects.* FROM projects WHERE EXISTS (
    SELECT 1 FROM project_teams WHERE project_id = projects.id AND team_id IN (:teams)
  ) ORDER BY projects.rowid`).filter(project => project.deleted_at == null);
  const projects = allowedProjects.map(project => {
    const canManage = canManageProject(actor, project.id);
    return { ...project, can_manage: canManage, can_edit: canManage && project.archived_at == null };
  });
  const visibleProjectIds = new Set(projects.map(project => project.id));
  const issues = rawIssues.map(({ duplicate_previous_status_id, ...issue }) => ({ ...issue,
    is_duplicate: Boolean(issue.duplicate_of_id),
    duplicate_of_id: visibleOriginal(issue, id => visibleIssues.get(id)),
    parent_id: visibleIds.has(issue.parent_id) ? issue.parent_id : null,
    project_id: visibleProjectIds.has(issue.project_id) ? issue.project_id : null,
    milestone_id: visibleProjectIds.has(issue.project_id) ? issue.milestone_id : null,
    template_id: templateIds.has(issue.template_id) ? issue.template_id : null,
  }));
  const issueAliases = byTeams('SELECT identifier, issue_id FROM issue_aliases WHERE team_id IN (:teams)').filter(alias => visibleIds.has(alias.issue_id));
  const inbox = all(`SELECT notice.*
    FROM inbox_notifications AS notice JOIN issues AS issue ON issue.id = notice.issue_id
    WHERE notice.person_id = ? AND issue.team_id IN (${placeholders}) ORDER BY notice.updated_at DESC, notice.issue_id`, actor.id, ...ids)
    .filter(notice => visibleIds.has(notice.issue_id)).map(({ person_id, ...notice }) => notice);
  const subscriptions = all(`SELECT subscription.issue_id FROM issue_subscriptions AS subscription
    JOIN issues AS issue ON issue.id = subscription.issue_id
    WHERE subscription.person_id = ? AND subscription.subscribed = 1 AND issue.team_id IN (${placeholders})`, actor.id, ...ids)
    .map(row => row.issue_id).filter(id => visibleIds.has(id));
  const allActivity = byTeams('SELECT activity.* FROM activity JOIN issues ON issues.id = activity.issue_id WHERE issues.team_id IN (:teams) ORDER BY activity.id')
    .filter(entry => visibleIds.has(entry.issue_id));
  const threadIds = new Set(allActivity.filter(entry => !entry.deleted_at && entry.reply_to_id).map(entry => entry.reply_to_id));
  const activity = allActivity.filter(entry => !entry.deleted_at || threadIds.has(entry.id));
  const commentReactions = one("SELECT name FROM sqlite_schema WHERE name = 'comment_reactions'") ? byTeams(`
    SELECT reaction.activity_id, reaction.person_id, reaction.emoji, comment.issue_id FROM comment_reactions AS reaction
    JOIN activity AS comment ON comment.id = reaction.activity_id
    JOIN issues ON issues.id = comment.issue_id WHERE issues.team_id IN (:teams) ORDER BY reaction.rowid`)
    .filter(entry => visibleIds.has(entry.issue_id)).map(({ issue_id, ...reaction }) => reaction) : [];
  const issueAttachments = one("SELECT name FROM sqlite_schema WHERE name = 'attachments'") ? byTeams(`
    WITH sources AS (
      SELECT issue_id, attachment_id FROM description_attachments
      UNION SELECT entry.issue_id, link.attachment_id FROM comment_attachments AS link
        JOIN activity AS entry ON entry.id = link.activity_id WHERE link.revision = 0 AND entry.deleted_at IS NULL
    )
    SELECT source.issue_id, file.id, file.name, length(file.contents) AS size FROM sources AS source
    JOIN issues AS issue ON issue.id = source.issue_id JOIN attachments AS file ON file.id = source.attachment_id
    WHERE issue.team_id IN (:teams) ORDER BY file.created_at, file.id`).filter(entry => visibleIds.has(entry.issue_id)) : [];
  const projectTeams = byTeams('SELECT * FROM project_teams WHERE team_id IN (:teams)').filter(link => visibleProjectIds.has(link.project_id));
  const projectLinks = Map.groupBy(projectTeams, link => link.project_id);
  const teamMembers = byTeams(`SELECT membership.team_id, membership.person_id, member.role
    FROM team_members AS membership JOIN workspace_members AS member ON member.person_id = membership.person_id
    WHERE membership.team_id IN (:teams)`);
  const activeIssues = new Map(issues.filter(issue => !issue.archived_at).map(issue => [issue.id, issue]));
  const homeResources = byTeams(`SELECT * FROM home_resources WHERE team_id IN (:teams)
    ${actor.role === 'guest' ? '' : 'OR team_id IS NULL'} ORDER BY pinned DESC, rowid`).filter(resource => {
    if (resource.issue_id) {
      const issue = activeIssues.get(resource.issue_id);
      return issue && (!resource.team_id || resource.team_id === issue.team_id);
    }
    if (resource.project_id) {
      const links = projectLinks.get(resource.project_id);
      return links && (!resource.team_id || links.some(link => link.team_id === resource.team_id));
    }
    return true;
  });
  const initiativeData = initiativeSnapshot(actor, teams, projects);
  const cycles = byTeams('SELECT * FROM cycles WHERE team_id IN (:teams) ORDER BY start_date DESC, rowid');
  const views = all("SELECT * FROM views WHERE owner_id = ? OR visibility <> 'private' ORDER BY rowid", actor.id)
    .map(view => ({ ...view, config: JSON.parse(view.config) }))
    .filter(view => canReadSavedView(actor, view))
    .map(view => ({ ...view, can_manage: view.owner_id === actor.id }));
  const visibleFavoriteIds = {
    issue: visibleIds, team: new Set(ids), project: new Set(projects.map(project => project.id)),
    cycle: new Set(cycles.map(cycle => cycle.id)), view: new Set(views.map(view => view.id)),
    initiative: new Set(initiativeData.initiatives.map(initiative => initiative.id)),
  };
  const favorites = all('SELECT kind, resource_id FROM favorites WHERE person_id = ? ORDER BY rowid', actor.id)
    .filter(favorite => visibleFavoriteIds[favorite.kind].has(favorite.resource_id));
  const projectUpdates = byTeams(`SELECT update_entry.* FROM project_updates AS update_entry WHERE EXISTS (
    SELECT 1 FROM project_teams WHERE project_id = update_entry.project_id AND team_id IN (:teams)
  ) ORDER BY update_entry.created_at DESC, update_entry.rowid DESC`).filter(entry => visibleProjectIds.has(entry.project_id));
  const assignable = Object.fromEntries(teams.map(team => [team.id, assignablePeople(team).filter(id =>
    actor.role !== 'guest' || id === actor.id || one('SELECT person_id FROM workspace_members WHERE person_id = ?', id))]));
  const members = new Set(all('SELECT person_id FROM workspace_members').map(member => member.person_id));
  const mentionable = Object.fromEntries(Object.entries(assignable).map(([team, people]) => [team, people.filter(id => members.has(id))]));
  const people = new Set([actor.id, ...Object.values(assignable).flat()]);
  for (const view of views) people.add(view.owner_id);
  for (const member of teamMembers) people.add(member.person_id);
  for (const issue of issues) {
    people.add(issue.creator_id);
    if (issue.assignee_id) people.add(issue.assignee_id);
  }
  for (const entry of activity) people.add(entry.actor_id);
  for (const reaction of commentReactions) people.add(reaction.person_id);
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
    mentionable,
    teams,
    teamMembers,
    homeResources,
    statuses: byTeams('SELECT * FROM statuses WHERE team_id IN (:teams) ORDER BY position, rowid'),
    projects,
    projectDependencies: all('SELECT blocking_id, blocked_id FROM project_dependencies')
      .filter(dependency => visibleFavoriteIds.project.has(dependency.blocking_id) && visibleFavoriteIds.project.has(dependency.blocked_id)),
    projectUpdates,
    projectResources: byTeams(`SELECT resource.* FROM project_resources AS resource WHERE EXISTS (
      SELECT 1 FROM project_teams WHERE project_id = resource.project_id AND team_id IN (:teams)
    ) ORDER BY resource.rowid`).filter(resource => visibleProjectIds.has(resource.project_id)),
    milestones: all('SELECT * FROM milestones ORDER BY target_date IS NULL, target_date, rowid').filter(milestone => projects.some(project => project.id === milestone.project_id)),
    projectTeams,
    cycles,
    cycleRollovers: byTeams('SELECT rollover.* FROM cycle_rollovers AS rollover JOIN cycles ON cycles.id = rollover.cycle_id WHERE cycles.team_id IN (:teams)'),
    labels: all('SELECT * FROM labels ORDER BY name COLLATE NOCASE, rowid').filter(label => !label.team_id || ids.includes(label.team_id)),
    issueTemplates: templates,
    issueTemplateDefaults: byTeams('SELECT * FROM issue_template_defaults WHERE team_id IN (:teams)').filter(setting => templateIds.has(setting.template_id)),
    issues,
    issueAliases,
    issueRelations: byTeams(`SELECT relation.* FROM issue_relations AS relation
      JOIN issues AS source ON source.id = relation.source_id WHERE source.team_id IN (:teams)`)
      .filter(relation => visibleIds.has(relation.source_id) && visibleIds.has(relation.target_id)),
    issueLabels: byTeams('SELECT issue_labels.* FROM issue_labels JOIN issues ON issues.id = issue_labels.issue_id WHERE issues.team_id IN (:teams)')
      .filter(entry => visibleIds.has(entry.issue_id)),
    activity,
    commentReactions,
    issueAttachments,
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
  if (scope === 'initiatives') return actor.role !== 'guest';
  if (id === undefined) return ['issues', 'mine', 'archive'].includes(kind);
  if (kind === 'team') return canSeeTeam(actor, id);
  if (kind === 'projects') return canSeeProject(actor, id);
  if (kind === 'cycles') {
    const cycle = one('SELECT team_id FROM cycles WHERE id = ?', id);
    return Boolean(cycle && canSeeTeam(actor, cycle.team_id));
  }
  return false;
}

export function canSeeView(actor, config) {
  if (projectViewScope(config.scope)) {
    const team = config.scope.split('/')[1];
    if (team && !canSeeTeam(actor, team)) return false;
    const initiative = config.filters.initiative;
    return !initiative || canSeeInitiative(actor, one('SELECT team_id, deleted_at FROM initiatives WHERE id = ?', initiative));
  }
  if (!canSeeViewScope(actor, config.scope)) return false;
  if (config.scope !== 'initiatives') return true;
  const { team, label } = config.filters;
  if (team && team !== 'workspace' && !canSeeTeam(actor, team)) return false;
  if (!label || label === 'none') return true;
  const entry = one('SELECT team_id FROM labels WHERE id = ?', label);
  return Boolean(entry && (!entry.team_id || canSeeTeam(actor, entry.team_id)));
}

export function canShareViewWithTeam(actor, teamId) {
  return actor.role !== 'guest' && canSeeTeam(actor, teamId) && (actor.role === 'owner' || isViewTeamMember(actor, teamId));
}

function isViewTeamMember(actor, teamId) {
  return Boolean(one('SELECT 1 FROM team_members WHERE team_id = ? AND person_id = ?', teamId, actor.id));
}

export function canReadSharedViewFilters(actor, config) {
  if (config.scope === 'initiatives' || projectViewScope(config.scope)) return true;
  const { project, milestone, cycle, label, template, assignee, status } = config.filters;
  if (project && !canSeeProject(actor, project)) return false;
  if (milestone && !canSeeProject(actor, one('SELECT project_id FROM milestones WHERE id = ?', milestone)?.project_id ?? '')) return false;
  if (cycle && !canSeeViewScope(actor, `cycles/${cycle}`)) return false;
  if (label) {
    const row = one('SELECT team_id FROM labels WHERE id = ?', label);
    if (!row || row.team_id && !canSeeTeam(actor, row.team_id)) return false;
  }
  if (template) {
    const row = one('SELECT team_id FROM issue_templates WHERE id = ?', template);
    if (!row || row.team_id && !canSeeTeam(actor, row.team_id)) return false;
  }
  if (assignee && assignee !== 'none' && actor.role === 'guest' && !visibleTeams(actor).some(team => assignablePeople(team).includes(assignee))) return false;
  if (status?.startsWith('id:') && !all('SELECT team_id FROM statuses WHERE id = ?', status.slice(3)).some(row => canSeeTeam(actor, row.team_id))) return false;
  return true;
}

export function canReadSavedView(actor, view) {
  const owner = view.owner_id === actor.id;
  const audience = owner || (view.visibility === 'workspace' && actor.role !== 'guest')
    || (view.visibility === 'team' && isViewTeamMember(actor, view.share_team_id));
  if (!audience) return false;
  const config = typeof view.config === 'string' ? JSON.parse(view.config) : view.config;
  return canSeeView(actor, config) && (owner || canReadSharedViewFilters(actor, config));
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
    const issues = all(`SELECT issue.id, issue.assignee_id, issue.updated_at, coverage.rule_id FROM issues AS issue
      LEFT JOIN triage_coverage_assignments AS coverage ON coverage.issue_id = issue.id
      WHERE issue.team_id = ? AND issue.archived_at IS NULL AND issue.assignee_id IS NOT NULL`, id);
    for (const issue of issues) {
      if (eligible.has(issue.assignee_id)) continue;
      run('UPDATE issues SET assignee_id = NULL, updated_at = ? WHERE id = ?', nextIssueTimestamp(issue), issue.id);
      if (issue.rule_id) run('INSERT INTO triage_coverage_assignments(issue_id, team_id, rule_id) VALUES (?, ?, ?)', issue.id, id, issue.rule_id);
      recordActivity(issue.id, actor.id, 'cleared the assignee after a team access change');
    }
    for (const member of membership) if (canSeeTeam(member, id)) affected.add(member.id);
    affected.add(actor.id);
    return [...affected];
  });
}
