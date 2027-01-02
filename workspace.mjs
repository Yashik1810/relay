import { createHash } from 'node:crypto';
import { all, one, run, now, transaction } from './db.mjs';
import { listInvitations, workspace } from './auth.mjs';
import { assert } from './validation.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';
import { canSeeInitiative, initiativeSnapshot } from './initiatives.mjs';
import { currentUserFilter, projectLabelGroupId, projectViewScope } from './public/planning-views.js';
import { issueDisplaySettings } from './public/issue-display.js';
import { customerFilterFields, customerSorts } from './public/customer-fields.js';
import { filterFieldValues } from './public/issue-filters.js';
import { homeDocumentScope } from './documents.mjs';

const visibleTeam = `team.deleted_at IS NULL AND (
  (team.visibility = 'workspace' AND ? <> 'guest')
  OR EXISTS (SELECT 1 FROM team_members AS member WHERE member.team_id = team.id AND member.person_id = ?)
)`;

export function canSeeTeam(actor, teamId) {
  return Boolean(one(`SELECT team.id FROM teams AS team WHERE team.id = ? AND ${visibleTeam}`, teamId, actor.role, actor.id));
}

export function activeTeam(teamId) {
  return Boolean(one('SELECT 1 FROM teams WHERE id = ? AND retired_at IS NULL AND deleted_at IS NULL', teamId));
}

export function requireActiveTeam(teamId) {
  assert(activeTeam(teamId), 'Restore the team before making changes.', 409);
}

export function canManageTeam(actor, teamId) {
  return (actor.role === 'owner' || actor.role === 'member' && Boolean(one(
    'SELECT 1 FROM team_owners WHERE team_id = ? AND person_id = ?', teamId, actor.id)))
    && activeTeam(teamId) && canSeeTeam(actor, teamId);
}

export function teamReviewer(actor, teamId) {
  return canSeeTeam(actor, teamId) && (actor.role === 'owner' || Boolean(one(
    'SELECT person_id FROM team_members WHERE team_id = ? AND person_id = ?', teamId, actor.id)));
}

// Workspace customers are for members. A team's customers are for the people who review its requests.
export function canSeeCustomer(actor, customer) {
  return Boolean(customer && (customer.team_id ? teamReviewer(actor, customer.team_id) : actor.role !== 'guest'));
}

export function teamParentIds() {
  return new Map(all('SELECT id, parent_id FROM teams').map(team => [team.id, team.parent_id]));
}

export function teamAncestorIds(teamId, parents) {
  const ancestors = [];
  for (let parent = parents.get(teamId); parent; parent = parents.get(parent)) ancestors.push(parent);
  return ancestors;
}

export function projectLabelTeamIds(teamIds, parents = teamParentIds()) {
  return [...new Set(teamIds.flatMap(teamId => [teamId, ...teamAncestorIds(teamId, parents)]))];
}

export function visibleTeams(actor) {
  const teams = all(`SELECT team.id, team.name, team.code, team.color, team.description, team.visibility, team.retired_at, team.parent_id, team.cycle_timezone,
    intake.team_id IS NOT NULL AS triage_enabled, COALESCE(intake.require_priority, 0) AS triage_requires_priority,
    rollover.team_id IS NOT NULL AS rollover_enabled, workflow.default_status_id,
    estimate.estimate_enabled, estimate.estimate_scale, estimate.estimate_extended, estimate.estimate_allow_zero, estimate.estimate_include_unestimated
    FROM teams AS team LEFT JOIN team_triage AS intake ON intake.team_id = team.id
    LEFT JOIN cycle_rollover_settings AS rollover ON rollover.team_id = team.id
    LEFT JOIN team_workflows AS workflow ON workflow.team_id = team.id
    LEFT JOIN team_estimates AS estimate ON estimate.team_id = team.id
    WHERE ${visibleTeam} ORDER BY team.rowid`, actor.role, actor.id);
  const visible = new Set(teams.map(team => team.id));
  const parents = teamParentIds();
  return teams.map(team => {
    const isTeamMember = teamReviewer(actor, team.id);
    return { ...team, parent_id: visible.has(team.parent_id) ? team.parent_id : null,
      project_label_team_ids: [team.id, ...teamAncestorIds(team.id, parents).filter(parent => visible.has(parent))],
      is_team_member: isTeamMember, can_manage_team: canManageTeam(actor, team.id),
      can_triage: Boolean(team.triage_enabled && isTeamMember && !team.retired_at) };
  });
}

export function projectTeamIds(projectId) {
  return all(`SELECT link.team_id FROM project_teams AS link JOIN teams AS team ON team.id = link.team_id
    WHERE link.project_id = ? AND team.deleted_at IS NULL`, projectId).map(link => link.team_id);
}

export function activeProjectInTeam(projectId, teamId) {
  return Boolean(one(`SELECT project.id FROM project_teams AS link JOIN projects AS project ON project.id = link.project_id
    WHERE link.project_id = ? AND link.team_id = ? AND project.archived_at IS NULL AND project.deleted_at IS NULL`, projectId, teamId));
}

export function canSeeProject(actor, projectId) {
  const project = one('SELECT * FROM projects WHERE id = ?', projectId);
  return Boolean(project && project.deleted_at == null && projectTeamIds(projectId).some(team => canSeeTeam(actor, team)));
}

export const projectRow = id => one('SELECT * FROM projects WHERE id = ?', id);

export function canDiscussProject(actor, projectId) {
  const project = projectRow(projectId);
  return Boolean(project && project.archived_at == null && project.deleted_at == null
    && projectTeamIds(projectId).some(team => activeTeam(team) && canSeeTeam(actor, team)));
}

export function canManageProject(actor, projectId) {
  const teams = projectTeamIds(projectId);
  return actor.role !== 'guest' && teams.some(activeTeam) && teams.every(team => canSeeTeam(actor, team));
}

export function canEditProject(actor, projectId) {
  const project = one('SELECT * FROM projects WHERE id = ?', projectId);
  return Boolean(project && project.archived_at == null && project.deleted_at == null && canManageProject(actor, projectId));
}

export function eligibleProjectOwner(id, teams) {
  const person = id && one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', id);
  return Boolean(person && person.role !== 'guest' && teams.length && teams.every(team => canSeeTeam(person, team)));
}

export function touchProject(id) {
  run('UPDATE projects SET updated_at = ?, version = version + 1 WHERE id = ?', now(), id);
}

export function assignablePeople(team, selected = null) {
  return all(`SELECT person.id FROM people AS person
    LEFT JOIN workspace_members AS member ON member.person_id = person.id
    WHERE member.deactivated_at IS NULL AND (
      (? = 'workspace' AND person.id NOT IN ('cycle-rollover', 'issue-rules', 'intake-forms') AND (member.role IS NULL OR member.role <> 'guest'))
      OR CASE WHEN ? IS NULL THEN EXISTS (SELECT 1 FROM team_members WHERE team_id = ? AND person_id = person.id)
        ELSE person.id IN (SELECT value FROM json_each(?)) END)`, team.visibility, selected, team.id, selected).map(person => person.id);
}

export function canAssign(actor, team, personId) {
  if (!assignablePeople(team).includes(personId)) return false;
  if (actor.role !== 'guest' || personId === actor.id) return true;
  return Boolean(one('SELECT person_id FROM active_workspace_members WHERE person_id = ?', personId));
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
  const { duplicate_previous_status_id, manual_position, sub_issue_position, ...fields } = issue;
  const original = visibleOriginal(issue, id => {
    const target = one('SELECT * FROM issues WHERE id = ?', id);
    return target && target.deleted_at == null && canSeeTeam(actor, target.team_id) ? target : null;
  });
  const project = issue.project_id && canSeeProject(actor, issue.project_id) ? issue.project_id : null;
  return { ...fields, is_duplicate: Boolean(issue.duplicate_of_id), duplicate_of_id: original, parent_id: canSeeRelation(issue.parent_id),
    project_id: project, milestone_id: project ? issue.milestone_id : null,
    template_id: template && (!template.team_id || canSeeTeam(actor, template.team_id)) ? issue.template_id : null };
}

export function snapshot(actor, documents = []) {
  const teams = visibleTeams(actor);
  const ids = teams.map(team => team.id);
  const placeholders = ids.map(() => '?').join(', ') || 'NULL';
  const byTeams = sql => all(sql.replaceAll(':teams', placeholders), ...ids);
  const templates = byTeams('SELECT * FROM issue_templates WHERE team_id IS NULL OR team_id IN (:teams) ORDER BY name COLLATE NOCASE')
    .map(template => ({ ...template, config: JSON.parse(template.config) }));
  const templateIds = new Set(templates.map(template => template.id));
  const rawIssues = byTeams('SELECT issues.*, rowid AS issue_row_order FROM issues WHERE team_id IN (:teams) ORDER BY rowid DESC').filter(issue => issue.deleted_at == null);
  const visibleIssues = new Map(rawIssues.map(issue => [issue.id, issue]));
  const visibleIds = new Set(visibleIssues.keys());
  const allowedProjects = byTeams(`SELECT projects.* FROM projects WHERE EXISTS (
    SELECT 1 FROM project_teams WHERE project_id = projects.id AND team_id IN (:teams)
  ) ORDER BY projects.rowid`).filter(project => project.deleted_at == null);
  const projectLabels = byTeams('SELECT * FROM project_labels WHERE team_id IS NULL OR team_id IN (:teams) ORDER BY name COLLATE NOCASE, id');
  const projectLabelIds = Map.groupBy(byTeams(`SELECT link.* FROM project_label_links AS link
    JOIN project_labels AS label ON label.id = link.label_id
    WHERE label.team_id IS NULL OR label.team_id IN (:teams) ORDER BY label.name COLLATE NOCASE, label.id`), link => link.project_id);
  const projects = allowedProjects.map(project => {
    const canManage = canManageProject(actor, project.id);
    const ownerEligible = eligibleProjectOwner(project.owner_id, projectTeamIds(project.id));
    const canTransfer = canManage && !project.archived_at && (actor.role === 'owner' || project.owner_id === actor.id);
    return { ...project, can_manage: canManage, can_edit: canManage && project.archived_at == null, can_comment: canDiscussProject(actor, project.id),
      owner_id: ownerEligible || canTransfer ? project.owner_id ?? null : null,
      owner_eligible: ownerEligible, can_transfer_ownership: canTransfer,
      label_ids: (projectLabelIds.get(project.id) || []).map(link => link.label_id) };
  });
  const visibleProjectIds = new Set(projects.map(project => project.id));
  const manualRanks = new Map([...rawIssues].sort((a, b) => a.manual_position - b.manual_position).map((issue, rank) => [issue.id, rank]));
  const subIssueRanks = new Map();
  for (const siblings of Map.groupBy(rawIssues.filter(issue => visibleIds.has(issue.parent_id)), issue => issue.parent_id).values()) {
    siblings.sort((a, b) => (a.sub_issue_position ?? -a.issue_row_order) - (b.sub_issue_position ?? -b.issue_row_order));
    siblings.forEach((issue, rank) => subIssueRanks.set(issue.id, rank));
  }
  const issues = rawIssues.map(({ duplicate_previous_status_id, manual_position, sub_issue_position, issue_row_order, ...issue }) => ({ ...issue,
    manual_rank: manualRanks.get(issue.id), sub_issue_rank: subIssueRanks.get(issue.id),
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
  const teamMembers = byTeams(`SELECT membership.team_id, membership.person_id, member.role,
    ownership.person_id IS NOT NULL AS is_team_owner
    FROM team_members AS membership JOIN active_workspace_members AS member ON member.person_id = membership.person_id
    LEFT JOIN team_owners AS ownership ON ownership.team_id = membership.team_id AND ownership.person_id = membership.person_id
    WHERE membership.team_id IN (:teams)`);
  const activeIssues = new Map(issues.filter(issue => !issue.archived_at).map(issue => [issue.id, issue]));
  const visibleDocuments = new Map(documents.map(document => [document.id, document]));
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
    if (resource.document_id) return homeDocumentScope(visibleDocuments.get(resource.document_id), resource.team_id);
    return true;
  });
  const initiativeData = initiativeSnapshot(actor, teams, projects);
  const cycles = byTeams(`SELECT cycle.*, EXISTS(SELECT 1 FROM cycle_report_snapshots AS report
    WHERE report.cycle_id = cycle.id AND report.closed = 1) AS has_final_report
    FROM cycles AS cycle WHERE cycle.team_id IN (:teams) ORDER BY cycle.start_date DESC, cycle.rowid`);
  const views = readableSavedViews(actor);
  const teamIssueDefaults = byTeams('SELECT team_id, view_id, tab, layout FROM team_issue_defaults WHERE team_id IN (:teams)')
    .filter(preference => !teams.find(team => team.id === preference.team_id)?.retired_at)
    .map(({ team_id, view_id, tab, layout }) => {
      const view = views.find(item => item.id === view_id && isTeamDefaultView(item, team_id));
      return { team_id, tab, layout, view_id: view?.id ?? null };
    });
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
    actor.role !== 'guest' || id === actor.id || one('SELECT person_id FROM active_workspace_members WHERE person_id = ?', id))]));
  const members = new Set(all('SELECT person_id FROM active_workspace_members').map(member => member.person_id));
  const projectMemberCandidates = Object.fromEntries(Object.entries(assignable).map(([teamId, people]) => [teamId, people.filter(id => members.has(id))]));
  const projectMembers = all('SELECT project_id, person_id FROM project_members ORDER BY rowid').filter(({ project_id, person_id }) =>
    projectLinks.get(project_id)?.some(link => projectMemberCandidates[link.team_id].includes(person_id)));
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
  const initiativeOwners = actor.role === 'guest' ? [] : all("SELECT person_id FROM active_workspace_members WHERE role <> 'guest'").map(row => row.person_id);
  for (const id of initiativeOwners) people.add(id);
  for (const project of projects) {
    if (project.lead_id) people.add(project.lead_id);
    if (project.owner_id) people.add(project.owner_id);
  }
  return {
    viewer: actor.id,
    role: actor.role,
    workspace: workspace(),
    people: all('SELECT * FROM people ORDER BY name').filter(person => people.has(person.id)),
    assignable,
    mentionable,
    teams,
    teamIssueDefaults,
    teamMembers,
    homeResources,
    statuses: byTeams('SELECT * FROM statuses WHERE team_id IN (:teams) ORDER BY position, rowid'),
    projects,
    projectStatuses: all('SELECT * FROM project_status_catalog ORDER BY archived_at IS NOT NULL, position, id'),
    projectLabels,
    projectLabelGroups: byTeams('SELECT * FROM project_label_groups WHERE team_id IS NULL OR team_id IN (:teams) ORDER BY name COLLATE NOCASE, id'),
    projectMembers,
    projectMemberCandidates,
    projectDependencies: all('SELECT blocking_id, blocked_id FROM project_dependencies')
      .filter(dependency => visibleFavoriteIds.project.has(dependency.blocking_id) && visibleFavoriteIds.project.has(dependency.blocked_id)),
    projectUpdates,
    projectResources: byTeams(`SELECT resource.* FROM project_resources AS resource WHERE EXISTS (
      SELECT 1 FROM project_teams WHERE project_id = resource.project_id AND team_id IN (:teams)
    ) ORDER BY resource.rowid`).filter(resource => visibleProjectIds.has(resource.project_id))
      .sort((a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER)),
    milestones: all('SELECT * FROM milestones ORDER BY target_date IS NULL, target_date, rowid').filter(milestone => projects.some(project => project.id === milestone.project_id)),
    projectTeams,
    cycles,
    cycleRollovers: byTeams('SELECT rollover.* FROM cycle_rollovers AS rollover JOIN cycles ON cycles.id = rollover.cycle_id WHERE cycles.team_id IN (:teams)'),
    labels: all('SELECT * FROM labels ORDER BY name COLLATE NOCASE, rowid').filter(label => !label.team_id || ids.includes(label.team_id)),
    issueTemplates: templates,
    projectTemplates: actor.role === 'guest' ? [] : byTeams(`SELECT * FROM project_templates
      WHERE team_id IS NULL OR team_id IN (:teams) ORDER BY name COLLATE NOCASE`)
      .filter(template => actor.role === 'owner' || !template.archived_at)
      .map(template => ({ ...template, config: JSON.parse(template.config) })),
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
    issueResources: one("SELECT name FROM sqlite_schema WHERE name = 'issue_resources'") ? byTeams(`
      SELECT resource.* FROM issue_resources AS resource JOIN issues AS issue ON issue.id = resource.issue_id
      WHERE issue.team_id IN (:teams) ORDER BY resource.rowid`).filter(resource => visibleIds.has(resource.issue_id)) : [],
    inbox,
    subscriptions,
    appearance: one('SELECT theme, density, version, single_key_shortcuts FROM appearance_preferences WHERE person_id = ?', actor.id) || null,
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
  if (actor.role === 'guest' && (customerSorts.includes(config.filters.sort) || customerSorts.includes(config.display?.sort) || customerFilterFields.some(field => filterFieldValues(config.filters, field).length))) return false;
  if (!filterFieldValues(config.filters, 'customer').every(id => canSeeCustomer(actor, one('SELECT team_id FROM customer_accounts WHERE id = ?', id)))) return false;
  const projects = projectViewScope(config.scope);
  for (const projectLabel of filterFieldValues(config.filters, projects ? 'label' : 'projectLabel')) {
    if (projects && projectLabel === 'none') continue;
    const group = projectLabelGroupId(projectLabel);
    const entry = group ? one('SELECT team_id FROM project_label_groups WHERE id = ?', group)
      : one('SELECT team_id FROM project_labels WHERE id = ?', projectLabel);
    if (!entry || entry.team_id && !canSeeTeam(actor, entry.team_id)) return false;
  }
  if (projects) {
    const team = config.scope.split('/')[1];
    if (team && !canSeeTeam(actor, team)) return false;
    const groups = new Set([projectLabelGroupId(config.display?.group), projectLabelGroupId(config.display?.listGroup), projectLabelGroupId(config.display?.timelineGroup),
      ...(config.display?.labelColumns || [])].filter(Boolean));
    for (const id of groups) {
      const entry = one('SELECT team_id FROM project_label_groups WHERE id = ?', id);
      if (!entry || entry.team_id && !canSeeTeam(actor, entry.team_id)) return false;
    }
    return filterFieldValues(config.filters, 'team').every(id => canSeeTeam(actor, id))
      && filterFieldValues(config.filters, 'initiative').every(id => id === 'none' || canSeeInitiative(actor, one('SELECT team_id, deleted_at FROM initiatives WHERE id = ?', id)));
  }
  if (!canSeeViewScope(actor, config.scope)) return false;
  const projectTeam = config.filters.projectTeam;
  if (projectTeam && (!config.scope.startsWith('projects/') || !canSeeTeam(actor, projectTeam)
    || !one('SELECT 1 FROM project_teams WHERE project_id = ? AND team_id = ?', config.scope.split('/')[1], projectTeam))) return false;
  if (config.scope !== 'initiatives') return true;
  return filterFieldValues(config.filters, 'team').every(id => id === 'workspace' || canSeeTeam(actor, id))
    && filterFieldValues(config.filters, 'label').every(id => {
      const entry = id !== 'none' && one('SELECT team_id FROM labels WHERE id = ?', id);
      return id === 'none' || Boolean(entry && (!entry.team_id || canSeeTeam(actor, entry.team_id)));
    });
}

export function canShareViewWithTeam(actor, teamId) {
  return actor.role !== 'guest' && canSeeTeam(actor, teamId) && (actor.role === 'owner' || isViewTeamMember(actor, teamId));
}

function isViewTeamMember(actor, teamId) {
  return Boolean(one('SELECT 1 FROM team_members WHERE team_id = ? AND person_id = ?', teamId, actor.id));
}

export function canReadSharedViewFilters(actor, config) {
  if (config.scope === 'initiatives') return true;
  const values = field => filterFieldValues(config.filters, field).filter(value => value !== 'none');
  const people = (projectViewScope(config.scope) ? [...values('lead'), ...values('member')] : [...values('assignee'), ...values('creator')])
    .filter(person => person !== currentUserFilter);
  if (people.length && actor.role === 'guest') {
    const visible = new Set(visibleTeams(actor).flatMap(team => assignablePeople(team)));
    if (!people.every(person => visible.has(person))) return false;
  }
  if (projectViewScope(config.scope)) return true;
  const inVisibleTeam = row => Boolean(row && (!row.team_id || canSeeTeam(actor, row.team_id)));
  return values('team').every(id => canSeeTeam(actor, id))
    && values('project').every(id => canSeeProject(actor, id))
    && values('milestone').every(id => canSeeProject(actor, one('SELECT project_id FROM milestones WHERE id = ?', id)?.project_id ?? ''))
    && values('cycle').every(id => canSeeViewScope(actor, `cycles/${id}`))
    && values('label').every(id => inVisibleTeam(one('SELECT team_id FROM labels WHERE id = ?', id)))
    && values('template').every(id => inVisibleTeam(one('SELECT team_id FROM issue_templates WHERE id = ?', id)))
    && values('status').filter(value => value.startsWith('id:')).every(value =>
      all('SELECT team_id FROM statuses WHERE id = ?', value.slice(3)).some(row => canSeeTeam(actor, row.team_id)));
}

export function canReadSavedView(actor, view) {
  const config = typeof view.config === 'string' ? JSON.parse(view.config) : view.config;
  if (config.attached === true) return canSeeView(actor, config) && canReadSharedViewFilters(actor, config);
  const owner = view.owner_id === actor.id;
  const audience = owner || (view.visibility === 'workspace' && actor.role !== 'guest')
    || (view.visibility === 'team' && isViewTeamMember(actor, view.share_team_id));
  if (!audience) return false;
  return canSeeView(actor, config) && (owner || canReadSharedViewFilters(actor, config));
}

export function isTeamDefaultView(view, teamId) {
  const config = typeof view.config === 'string' ? JSON.parse(view.config) : view.config;
  return config.scope === `team/${teamId}` && ['all', 'active', 'backlog'].includes(config.tab) && ['list', 'board'].includes(config.layout)
    && (view.visibility === 'workspace' || view.visibility === 'team' && view.share_team_id === teamId);
}

export function canManageSavedView(actor, view) {
  const config = typeof view.config === 'string' ? JSON.parse(view.config) : view.config;
  return view.owner_id === actor.id && (config.attached !== true || canEditProject(actor, config.scope.split('/')[1]));
}

function visibleIssueViewConfig(actor, config) {
  if (!config.display || !config.layout) return config;
  const display = issueDisplaySettings(config.display);
  if (!display.columnOrder && !display.swimlaneOrder) return { ...config, display };
  const teams = visibleTeams(actor);
  const visible = new Set(teams.map(team => team.id));
  const statuses = new Set(all('SELECT id, team_id FROM statuses').filter(status => visible.has(status.team_id)).map(status => status.id));
  const milestones = new Set(config.scope.startsWith('projects/')
    ? all('SELECT id FROM milestones WHERE project_id = ?', config.scope.split('/')[1]).map(milestone => milestone.id) : []);
  const assignees = new Set(teams.flatMap(team => assignablePeople(team)).filter(id =>
    actor.role !== 'guest' || id === actor.id || one('SELECT 1 FROM active_workspace_members WHERE person_id = ?', id)));
  assignees.add('none');
  const axes = [display.columnOrder, display.swimlaneOrder];
  const cycles = new Set(axes.some(order => order?.cycle)
    ? all('SELECT id, team_id FROM cycles').filter(cycle => visible.has(cycle.team_id)).map(cycle => cycle.id) : []);
  const projects = new Set(axes.some(order => order?.project)
    ? all('SELECT id FROM projects WHERE deleted_at IS NULL').filter(project => canSeeProject(actor, project.id)).map(project => project.id) : []);
  const allowed = { team: visible, status: statuses, milestone: milestones.add('none'), assignee: assignees,
    priority: new Set(['0', '1', '2', '3', '4']), cycle: cycles.add('none'), project: projects.add('none') };
  for (const axis of ['columnOrder', 'swimlaneOrder']) {
    if (!display[axis]) continue;
    for (const [group, keys] of Object.entries(display[axis])) display[axis][group] = keys.filter(key => allowed[group].has(key));
  }
  return { ...config, display };
}

function readableSavedViews(actor) {
  const visible = all(`SELECT view.*, view.rowid AS creation_order, follow.view_id IS NOT NULL AS subscribed FROM views AS view LEFT JOIN saved_view_positions AS ordering
    ON ordering.view_id = view.id AND ordering.person_id = ?
    LEFT JOIN saved_view_subscriptions AS follow ON follow.view_id = view.id AND follow.person_id = ?
    WHERE view.owner_id = ? OR view.visibility <> 'private' OR json_extract(view.config, '$.attached') = 1
    ORDER BY ordering.position IS NULL, ordering.position, view.rowid`, actor.id, actor.id, actor.id)
    .map(view => ({ ...view, config: JSON.parse(view.config) }))
    .filter(view => canReadSavedView(actor, view));
  const ranks = new Map();
  for (const views of Map.groupBy(visible.filter(view => view.config.attached), view => view.config.scope).values()) {
    views.sort((a, b) => (a.project_position ?? Infinity) - (b.project_position ?? Infinity) || a.creation_order - b.creation_order);
    views.forEach((view, index) => ranks.set(view.id, index));
  }
  return visible.map(({ project_position, creation_order, ...view }) => ({
    ...view, config: visibleIssueViewConfig(actor, view.config), ...(view.config.attached ? { project_position: ranks.get(view.id) } : {}),
    subscribed: Boolean(view.subscribed), can_manage: canManageSavedView(actor, view),
  }));
}

export function moveProjectView(actor, projectId, { id, anchor, direction, expected }) {
  assert(typeof id === 'string' && typeof anchor === 'string' && id !== anchor && ['before', 'after'].includes(direction)
    && Array.isArray(expected), 'Choose a tab and where to move it.');
  return transaction(() => {
    assert(canEditProject(actor, projectId), 'Project not found or access is limited.', 404);
    const views = all(`SELECT * FROM views WHERE json_extract(config, '$.scope') = ? AND json_extract(config, '$.attached') = 1
      ORDER BY project_position IS NULL, project_position, rowid`, `projects/${projectId}`);
    const visible = views.filter(view => canReadSavedView(actor, view)).map(view => view.id);
    assert(visible.includes(id) && visible.includes(anchor), 'Project tab not found.', 404);
    assert(visible.length === expected.length && visible.every((value, index) => value === expected[index]),
      'Project tabs changed. Review their current order and try again.', 409);
    const next = visible.filter(value => value !== id);
    next.splice(next.indexOf(anchor) + Number(direction === 'after'), 0, id);
    if (next.every((value, index) => value === visible[index])) return false;
    const movable = new Set(visible);
    let index = 0;
    views.forEach((view, position) => {
      const viewId = movable.has(view.id) ? next[index++] : view.id;
      run('UPDATE views SET project_position = ? WHERE id = ? AND project_position IS NOT ?', position, viewId, position);
    });
    return true;
  });
}

export function moveSavedView(actor, { id, anchor, direction }) {
  assert(typeof id === 'string' && typeof anchor === 'string' && id !== anchor && ['before', 'after'].includes(direction), 'Choose a view and where to move it.');
  return transaction(() => {
    const visible = new Set(readableSavedViews(actor).map(view => view.id));
    assert(visible.has(id) && visible.has(anchor), 'View not found.', 404);
    const prior = all('SELECT view_id FROM saved_view_positions WHERE person_id = ? ORDER BY position', actor.id).map(row => row.view_id);
    const ordered = [...new Set([...prior, ...visible])].filter(viewId => viewId !== id);
    ordered.splice(ordered.indexOf(anchor) + Number(direction === 'after'), 0, id);
    for (const [position, viewId] of ordered.entries()) run(`INSERT INTO saved_view_positions (person_id, view_id, position) VALUES (?, ?, ?)
      ON CONFLICT(person_id, view_id) DO UPDATE SET position = excluded.position WHERE position <> excluded.position`, actor.id, viewId, position);
    return { moved: true };
  });
}

export function workspaceSettings() {
  return {
    members: all(`SELECT person.id, person.name, person.initials, person.color, account.email, member.role, member.role_version, member.deactivated_at
      FROM workspace_members AS member JOIN accounts AS account ON account.person_id = member.person_id
      JOIN people AS person ON person.id = member.person_id ORDER BY person.name`),
    teams: all(`SELECT team.id, team.name, team.code, team.color, team.description, team.details_version, team.retired_at, team.visibility, team.parent_id, team.cycle_timezone,
      intake.team_id IS NOT NULL AS triage_enabled, COALESCE(intake.require_priority, 0) AS triage_requires_priority,
      rollover.team_id IS NOT NULL AS rollover_enabled, schedule.duration_weeks, schedule.cooldown_weeks, schedule.upcoming_count,
      schedule.start_weekday, schedule.paused AS schedule_paused FROM teams AS team
      LEFT JOIN team_triage AS intake ON intake.team_id = team.id
      LEFT JOIN cycle_schedules AS schedule ON schedule.team_id = team.id
      LEFT JOIN cycle_rollover_settings AS rollover ON rollover.team_id = team.id WHERE team.deleted_at IS NULL ORDER BY team.rowid`),
    teamMembers: all('SELECT team_id, person_id FROM team_members JOIN active_workspace_members USING (person_id)'),
    invitations: listInvitations(),
  };
}

function teamOwnerships(personId) {
  return all(`SELECT team.id, team.name FROM team_owners AS ownership JOIN teams AS team ON team.id = ownership.team_id
    WHERE ownership.person_id = ? ORDER BY team.id`, personId);
}

export function changeWorkspaceMemberRole(actor, id, input, apply = false) {
  assert(actor.role === 'owner', 'Only the workspace owner can change member roles.', 403);
  assert(['member', 'guest'].includes(input.role), 'Choose Member or Guest.');
  return transaction(() => {
    const member = one(`SELECT member.person_id AS id, person.name, member.role, member.role_version
      FROM active_workspace_members AS member JOIN people AS person ON person.id = member.person_id WHERE member.person_id = ?`, id);
    assert(member, 'Member not found.', 404);
    assert(member.role !== 'owner', 'The workspace owner role cannot be changed here.', 409);
    assert(member.role_version === input.version, 'This member’s role changed. Reopen the editor before continuing.', 409);
    assert(member.role !== input.role, 'Choose a different role.');
    const next = { ...member, role: input.role };
    const currentTeams = new Set(visibleTeams(member).map(team => team.id));
    const nextTeams = new Set(visibleTeams(next).map(team => team.id));
    const order = (a, b) => a.id.localeCompare(b.id);
    const teams = all('SELECT id, name FROM teams').sort(order);
    const lost = teams.filter(team => currentTeams.has(team.id) && !nextTeams.has(team.id));
    const gained = teams.filter(team => !currentTeams.has(team.id) && nextTeams.has(team.id));
    const lostIds = JSON.stringify(lost.map(team => team.id));
    const issues = all(`SELECT issue.id, issue.updated_at, coverage.rule_id FROM issues AS issue
      LEFT JOIN triage_coverage_assignments AS coverage ON coverage.issue_id = issue.id
      WHERE issue.assignee_id = ? AND issue.archived_at IS NULL AND issue.deleted_at IS NULL
        AND issue.team_id IN (SELECT value FROM json_each(?)) ORDER BY issue.id`, id, lostIds);
    const ownerships = next.role === 'guest' ? teamOwnerships(id) : [];
    const impact = { lost, gained, issues: issues.length, ...(ownerships.length ? { ownerships } : {}) };
    if (!apply) return impact;
    assert(input.reviewed && JSON.stringify(input.reviewed) === JSON.stringify(impact),
      'The role change affects different teams, owner roles, or issues now. Review it again before saving.', 409);
    run('UPDATE workspace_members SET role = ?, role_version = role_version + 1 WHERE person_id = ?', next.role, id);
    const revoked = next.role === 'guest' ? run('DELETE FROM team_owners WHERE person_id = ?', id).changes : 0;
    clearMemberAssignments(actor, issues, 'cleared the assignee after a workspace role change');
    recordWorkspaceAudit(actor, 'member_role', member,
      `Role changed from ${member.role} to ${next.role}. Teams gained: ${gained.length}. Teams lost: ${lost.length}. Issues unassigned: ${issues.length}.`
      + (revoked ? ` Team owner roles revoked: ${revoked}.` : ''));
    return { role: next.role, role_version: member.role_version + 1 };
  });
}

function clearMemberAssignments(actor, issues, activity) {
  for (const issue of issues) {
    run('UPDATE issues SET assignee_id = NULL, updated_at = ? WHERE id = ?', nextIssueTimestamp(issue), issue.id);
    if (issue.rule_id) run(`INSERT INTO triage_coverage_assignments(issue_id, team_id, rule_id)
      SELECT id, team_id, ? FROM issues WHERE id = ?`, issue.rule_id, issue.id);
    recordActivity(issue.id, actor.id, activity);
  }
}

export function changeWorkspaceMemberAccess(actor, id, input, apply = false) {
  assert(actor.role === 'owner', 'Only the workspace owner can change account access.', 403);
  assert(typeof input.deactivated === 'boolean', 'Choose whether to deactivate this account.');
  return transaction(() => {
    const member = one(`SELECT member.person_id AS id, person.name, member.role, member.role_version, member.deactivated_at
      FROM workspace_members AS member JOIN people AS person ON person.id = member.person_id WHERE member.person_id = ?`, id);
    assert(member, 'Member not found.', 404);
    assert(member.role !== 'owner', 'The workspace owner cannot be deactivated.', 409);
    assert(member.role_version === input.version && Boolean(member.deactivated_at) !== input.deactivated,
      'Account access changed. Reopen the editor before continuing.', 409);
    const issues = input.deactivated ? all(`SELECT issue.id, issue.updated_at, coverage.rule_id FROM issues AS issue
      LEFT JOIN triage_coverage_assignments AS coverage ON coverage.issue_id = issue.id
      WHERE issue.assignee_id = ? AND issue.archived_at IS NULL AND issue.deleted_at IS NULL ORDER BY issue.id`, id) : [];
    const ownerships = input.deactivated ? teamOwnerships(id) : [];
    const impact = { issues: issues.length, ...(ownerships.length ? { ownerships } : {}) };
    if (!apply) return impact;
    assert(input.reviewed?.issues === impact.issues && JSON.stringify(input.reviewed.ownerships ?? []) === JSON.stringify(ownerships),
      'Issue assignments or team owner roles changed. Review the impact again before confirming.', 409);
    const deactivatedAt = input.deactivated ? now() : null;
    run('UPDATE workspace_members SET deactivated_at = ?, role_version = role_version + 1 WHERE person_id = ?', deactivatedAt, id);
    let revoked = 0;
    if (input.deactivated) {
      revoked = run('DELETE FROM team_owners WHERE person_id = ?', id).changes;
      run('DELETE FROM sessions WHERE person_id = ?', id);
      run('DELETE FROM pending_inbox_notices WHERE person_id = ?', id);
      clearMemberAssignments(actor, issues, 'cleared the assignee after account deactivation');
    }
    recordWorkspaceAudit(actor, input.deactivated ? 'member_deactivated' : 'member_reactivated', member, input.deactivated
      ? `Sessions ended. Issues unassigned: ${issues.length}.` + (revoked ? ` Team owner roles revoked: ${revoked}.` : '')
      : 'Sign-in restored with the existing role.');
    return { deactivated_at: deactivatedAt, role_version: member.role_version + 1 };
  });
}

export function updateTeamAccess(actor, id, input, apply = true) {
  const visibility = input.visibility;
  const members = input.member_ids;
  return transaction(() => {
    const team = one('SELECT id, name, visibility, parent_id FROM teams WHERE id = ?', id);
    assert(team && canSeeTeam(actor, id), 'Team not found.', 404);
    assert(canManageTeam(actor, id), 'Team settings are available to its owners.', 403);
    assert(['workspace', 'private'].includes(visibility), 'Choose a team visibility.');
    assert(Array.isArray(members) && members.every(member => typeof member === 'string'
      && one('SELECT person_id FROM active_workspace_members WHERE person_id = ?', member)), 'Choose active workspace members.');
    if (visibility === 'private') assert(!one("SELECT id FROM teams WHERE parent_id = ? AND visibility = 'workspace' AND deleted_at IS NULL", id),
      'Make the child teams private before making this team private.', 409);
    else if (team.parent_id) assert(one('SELECT visibility FROM teams WHERE id = ?', team.parent_id).visibility !== 'private',
      'A child team under a private parent must stay private.', 409);
    const membership = all(`SELECT member.person_id AS id, member.role, person.name
      FROM active_workspace_members AS member JOIN people AS person ON person.id = member.person_id ORDER BY member.person_id`);
    const selected = new Set(members);
    if (visibility === 'private') selected.add(actor.id);
    const previous = new Set(all('SELECT person_id FROM team_members JOIN active_workspace_members USING (person_id) WHERE team_id = ?', id).map(row => row.person_id));
    const owners = all('SELECT person_id FROM team_owners WHERE team_id = ? ORDER BY person_id', id).map(row => row.person_id);
    if (actor.role !== 'owner') {
      assert(visibility === team.visibility, 'Only the workspace owner can change team visibility.', 403);
      const workspaceOwner = membership.find(member => member.role === 'owner')?.id;
      assert(owners.every(owner => selected.has(owner)) && selected.has(workspaceOwner) === previous.has(workspaceOwner),
        'Only the workspace owner can change an owner’s team access.', 403);
    }
    const added = [...selected].filter(person => !previous.has(person)).length;
    const removed = [...previous].filter(person => !selected.has(person)).length;
    const before = membership.filter(member => previous.has(member.id) || team.visibility === 'workspace' && member.role !== 'guest');
    const after = membership.filter(member => selected.has(member.id) || visibility === 'workspace' && member.role !== 'guest');
    const beforeIds = new Set(before.map(member => member.id));
    const afterIds = new Set(after.map(member => member.id));
    const gained = after.filter(member => !beforeIds.has(member.id)).map(({ id, name }) => ({ id, name }));
    const lost = before.filter(member => !afterIds.has(member.id)).map(({ id, name }) => ({ id, name }));
    const revokedOwners = membership.filter(member => owners.includes(member.id) && !selected.has(member.id)).map(({ id, name }) => ({ id, name }));
    const eligible = new Set(assignablePeople({ id, visibility }, JSON.stringify([...selected])));
    const issues = all(`SELECT issue.id, issue.assignee_id, issue.updated_at, coverage.rule_id FROM issues AS issue
      LEFT JOIN triage_coverage_assignments AS coverage ON coverage.issue_id = issue.id
      WHERE issue.team_id = ? AND issue.archived_at IS NULL AND issue.assignee_id IS NOT NULL ORDER BY issue.id`, id);
    const unassigned = issues.filter(issue => !eligible.has(issue.assignee_id));
    const revision = createHash('sha256').update(JSON.stringify([id, team.visibility, visibility, team.parent_id,
      [...previous].sort(), [...selected].sort(), gained, lost, revokedOwners, unassigned.map(issue => [issue.id, issue.assignee_id])])).digest('hex');
    if (!apply) return { gained, lost, added, removed, revokedOwners, issues: unassigned.length, revision };
    if (input.reviewed !== undefined || actor.role !== 'owner') assert(input.reviewed === revision,
      'Team access or affected assignments changed. Review the impact again before saving.', 409);
    run('UPDATE teams SET visibility = ? WHERE id = ?', visibility, id);
    for (const person of previous) if (!selected.has(person)) run('DELETE FROM team_members WHERE team_id = ? AND person_id = ?', id, person);
    for (const person of selected) if (!previous.has(person)) run('INSERT INTO team_members VALUES (?, ?)', id, person);
    clearMemberAssignments(actor, unassigned, 'cleared the assignee after a team access change');
    if (team.visibility !== visibility || added || removed || unassigned.length) recordWorkspaceAudit(actor, 'team_access', team,
      `Visibility: ${team.visibility} → ${visibility}. Memberships added: ${added}. Memberships removed: ${removed}. Issues unassigned: ${unassigned.length}.`
      + (revokedOwners.length ? ` Team owner roles revoked: ${revokedOwners.length}.` : ''));
    return [...new Set([...beforeIds, ...afterIds, actor.id])];
  });
}
