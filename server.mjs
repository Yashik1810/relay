import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { all, one, run, now, transaction } from './db.mjs';
import { acceptInvitation, allowAuthentication, createInvitation, endSession, needsSetup, revokeInvitation, sessionActor, setupOwner, signIn, startSession, workspace } from './auth.mjs';
import { activeProjectInTeam, canAssign, canEditProject, canReadSavedView, canReadSharedViewFilters, canSeeProject, canSeeTeam, canSeeView, canSeeViewScope, canShareViewWithTeam, nextIssueTimestamp, projectTeamIds, recordActivity, snapshot, updateTeamAccess, visibleIssue, workspaceSettings } from './workspace.mjs';
import { initiativeDirectorySettings, projectDirectorySettings, projectStatuses, projectViewScope } from './public/planning-views.js';
import { changeProjectSubscription, documentNotifications, markInboxRead, notifyAssignment, notifyMentions, notifySubscribers, notifyThreadParticipants, projectNotifications, releaseInboxNotices, setSubscription, subscribeAutomatically, updateNotification, updateNotifications } from './notifications.mjs';
import { notificationPreferences, saveNotificationPreferences } from './notification-preferences.mjs';
import { configureTriage, intakeStatus, reviewTriage, triageStatus } from './triage.mjs';
import { applyTriageHandoffs, applyTriageRouting, previewTriageRouting, saveTriageRouting, trackCoverageAssignment, triageCoverageOverview, triageRouting } from './triage-routing.mjs';
import { activeCycleStatus, changeCycleArchive, changeProjectResource, configureRollover, generateCycles, hasRolledOver, removeMilestone, removeProjectUpdate, rollOverCycles, saveMilestone, saveProjectUpdate } from './planning.mjs';
import { assert, date, reactionEmoji, string } from './validation.mjs';
import { defaultIssueStatus, removeWorkflowStatus, reorderWorkflowStatus, saveWorkflowStatus, setWorkflowDefault } from './workflow.mjs';
import { moveTeamLabels, saveLabel, validateLabels } from './labels.mjs';
import { configureEstimates, estimateSettings, supportsEstimate } from './estimates.mjs';
import { issueTemplateInput, saveIssueTemplate, setIssueTemplateDefaults } from './templates.mjs';
import { canSeeInitiative, changeInitiativeHierarchy, changeInitiativeLifecycle, changeInitiativeResource, changeInitiativeUpdate, postInitiativeUpdate, purgeDeletedInitiatives, recentlyDeletedInitiatives, saveInitiative, saveInitiativeSummary, writeInitiativeProjectLinks } from './initiatives.mjs';
import { changeInitiativeSubscription, initiativeNotifications } from './initiative-notifications.mjs';
import { setProjectDependency, setProjectSchedule } from './project-schedule.mjs';
import { changeHomeResource } from './home.mjs';
import { createDraft, draftForSubmission, draftSummaries, readDraft, removeDraft, retireDraft, updateDraft } from './drafts.mjs';
import { changeDuplicate } from './duplicates.mjs';
import { attachmentId } from './public/markdown-config.js';
import { downloadAttachment, removeCommentAttachments, saveCommentAttachments, saveDescriptionAttachments, uploadAttachment } from './attachments.mjs';
import { issueRetention, purgeDeletedIssues, recentlyDeletedIssues } from './issue-retention.mjs';
import { currentRecurrence, generateIssueOccurrences, pauseSourceRecurrence, previewRecurrence, recurrenceSnapshot, removeRecurrence, saveRecurrence } from './recurrences.mjs';
import { applyIssueRules, issueRules, previewIssueRules, saveIssueRules } from './issue-rules.mjs';
import { changeProjectLifecycle, purgeDeletedProjects, recentlyDeletedProjects } from './project-lifecycle.mjs';
import { applyProjectUpdateReminders, previewProjectCadence, projectReminderNotifications, readProjectCadence, saveProjectCadence } from './project-update-reminders.mjs';
import { allowPublicIntake, intakeFormDirectory, intakeIssueSources, manageIntakeForms, readIntakeAnswers, readIntakeForm, saveIntakeForm, submitIntakeForm } from './intake.mjs';
import { listCustomerRequests, manageFollowupLink, markCustomerConversationRead, postCustomerMessage, readCustomerRequest, readPublicFollowup, saveCustomerAccount, setCustomerRequestLinks } from './customer-requests.mjs';
import { applyRequestResponseAlerts, requestResponseAlerts, saveTeamResponseRule, teamResponseRule } from './request-sla.mjs';
import { canReadDocument, changeDocumentComment, changeDocumentLifecycle, changeDocumentReaction, createDocument, documentAccess, documentHistory,
  documentSnapshot, documentSubtree, favoriteDocument, moveDocument, newDocumentMentionable, purgeDeletedDocuments, readDocument, restoreDocumentVersion,
  saveDocument, searchDocuments, visitDocument } from './documents.mjs';

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/accounts.js': ['accounts.js', 'text/javascript; charset=utf-8'],
  '/notification-events.js': ['notification-events.js', 'text/javascript; charset=utf-8'],
  '/estimation.js': ['estimation.js', 'text/javascript; charset=utf-8'],
  '/icons.js': ['icons.js', 'text/javascript; charset=utf-8'],
  '/initiatives.js': ['initiatives.js', 'text/javascript; charset=utf-8'],
  '/planning-views.js': ['planning-views.js', 'text/javascript; charset=utf-8'],
  '/markdown.js': ['markdown.js', 'text/javascript; charset=utf-8'],
  '/markdown-config.js': ['markdown-config.js', 'text/javascript; charset=utf-8'],
  '/editor.js': ['editor.js', 'text/javascript; charset=utf-8'],
  '/intake.js': ['intake.js', 'text/javascript; charset=utf-8'],
  '/customer-requests.js': ['customer-requests.js', 'text/javascript; charset=utf-8'],
  '/intake-config.js': ['intake-config.js', 'text/javascript; charset=utf-8'],
  '/documents.js': ['documents.js', 'text/javascript; charset=utf-8'],
  '/vendor/markdown-it.mjs': [new URL(import.meta.resolve('markdown-it/browser')), 'text/javascript; charset=utf-8'],
  '/vendor/prosemirror.css': [new URL(import.meta.resolve('prosemirror-view/style/prosemirror.css')), 'text/css; charset=utf-8'],
  '/priority.js': ['priority.js', 'text/javascript; charset=utf-8'],
  '/queues.js': ['queues.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
let richEditorBundle;

function loadRichEditorBundle() {
  richEditorBundle ??= build({ entryPoints: [fileURLToPath(new URL('./public/rich-editor.js', import.meta.url))],
    bundle: true, write: false, format: 'esm', minify: true }).then(result => result.outputFiles[0].contents).catch(error => {
    richEditorBundle = undefined;
    throw error;
  });
  return richEditorBundle;
}
const issueFields = ['title', 'description', 'status_id', 'priority', 'assignee_id', 'project_id', 'cycle_id', 'parent_id', 'due_date', 'milestone_id', 'estimate'];
const fieldNames = ['title', 'description', 'status', 'priority', 'assignee', 'project', 'cycle', 'parent issue', 'due date', 'milestone', 'estimate'];

function findAccessibleIssue(actor, id, includeDeleted = false) {
  const alias = one('SELECT * FROM issue_aliases WHERE identifier = ? COLLATE NOCASE', id);
  const issue = alias ? canSeeTeam(actor, alias.team_id) && one('SELECT * FROM issues WHERE id = ?', alias.issue_id)
    : one('SELECT * FROM issues WHERE id = ? OR identifier = ? COLLATE NOCASE', id, id);
  return issue && (includeDeleted || issue.deleted_at == null) && canSeeTeam(actor, issue.team_id) ? issue : undefined;
}

function findIssue(actor, id) {
  const issue = findAccessibleIssue(actor, id);
  assert(issue, 'Issue not found.', 404);
  return issue;
}

function activeIssue(actor, id) {
  const issue = findIssue(actor, id);
  assert(!issue.archived_at, 'Restore the issue before making changes.', 409);
  return issue;
}

function addIssueRelation(actor, id, { kind, target_id: targetId }) {
  assert(['blocks', 'blocked-by', 'related'].includes(kind) && typeof targetId === 'string', 'Choose a relationship and an issue.');
  return transaction(() => {
    const issue = activeIssue(actor, id);
    const target = activeIssue(actor, targetId);
    assert(issue.id !== target.id, 'Choose another issue.');
    const [sourceId, destinationId] = kind === 'blocked-by' ? [target.id, issue.id] : [issue.id, target.id];
    const storedKind = kind === 'blocked-by' ? 'blocks' : kind;
    const existing = one(`SELECT id, kind, source_id FROM issue_relations
      WHERE min(source_id, target_id) = min(?, ?) AND max(source_id, target_id) = max(?, ?)`, issue.id, target.id, issue.id, target.id);
    const teams = [issue.team_id, target.team_id];
    if (existing) {
      assert(existing.kind === storedKind && (storedKind === 'related' || existing.source_id === sourceId),
        'These issues already have a relationship. Remove it before choosing another.', 409);
      return { id: existing.id, teams, changed: false };
    }
    const relationId = randomUUID();
    run('INSERT INTO issue_relations(id, source_id, target_id, kind) VALUES (?, ?, ?, ?)', relationId, sourceId, destinationId, storedKind);
    return { id: relationId, teams, changed: true };
  });
}

function removeIssueRelation(actor, id, relationId) {
  return transaction(() => {
    const issue = activeIssue(actor, id);
    const relation = one('SELECT * FROM issue_relations WHERE id = ? AND (source_id = ? OR target_id = ?)', relationId, issue.id, issue.id);
    if (!relation) return [];
    const otherId = relation.source_id === issue.id ? relation.target_id : relation.source_id;
    const other = one('SELECT team_id FROM issues WHERE id = ? AND deleted_at IS NULL', otherId);
    if (!other || !canSeeTeam(actor, other.team_id)) return [];
    run('DELETE FROM issue_relations WHERE id = ?', relationId);
    return [issue.team_id, other.team_id];
  });
}

function linkIssueReferences(actor, issueId, text, previousText = '') {
  const identifiers = value => new Set(value.toUpperCase().match(/\b[A-Z][A-Z0-9]*-\d+\b/g));
  const previous = identifiers(previousText);
  for (const identifier of identifiers(text)) {
    if (previous.has(identifier)) continue;
    const target = findAccessibleIssue(actor, identifier);
    if (!target || target.id === issueId || target.archived_at) continue;
    run(`INSERT INTO issue_relations(id, source_id, target_id, kind) VALUES (?, ?, ?, 'related')
      ON CONFLICT DO NOTHING`, randomUUID(), issueId, target.id);
  }
}

function writeLabels(issueId, labels) {
  run('DELETE FROM issue_labels WHERE issue_id = ?', issueId);
  for (const label of labels) run('INSERT INTO issue_labels VALUES (?, ?)', issueId, label);
}

function issueValues(actor, input, current) {
  const team = one('SELECT * FROM teams WHERE id = ?', current?.team_id || String(input.team_id ?? ''));
  assert(team && canSeeTeam(actor, team.id), 'Choose an accessible team.');
  const chosen = field => Object.hasOwn(input, field) ? input[field] : current?.[field];
  const title = string(chosen('title'), 200, 'Title');
  const description = string(chosen('description') ?? '', 20_000, 'Description', false);
  const defaultStatus = !current && defaultIssueStatus(team.id);
  const intake = !current && intakeStatus(actor, team.id, input.intake);
  const status = intake || String(chosen('status_id') ?? defaultStatus.id);
  const priority = chosen('priority') ?? 0;
  const assignee = chosen('assignee_id') || null;
  const requestedProject = chosen('project_id') || null;
  const preserveDeletedProject = !requestedProject && current?.project_id && !canSeeProject(actor, current.project_id);
  const project = preserveDeletedProject ? current.project_id : requestedProject;
  let cycle = chosen('cycle_id') || null;
  const milestone = preserveDeletedProject ? current.milestone_id : (Object.hasOwn(input, 'milestone_id') || project === current?.project_id ? chosen('milestone_id') : null) || null;
  let parent = chosen('parent_id') || null;
  if (!parent && current?.parent_id && !visibleIssue(actor, current).parent_id) parent = current.parent_id;
  const due = date(chosen('due_date') ?? null, 'Due date');
  const estimate = chosen('estimate') ?? null;
  if (estimate !== null && estimate !== current?.estimate) {
    assert(supportsEstimate(estimateSettings(team.id), estimate), 'Choose an estimate from this team’s scale.');
  }
  const destination = one('SELECT category FROM statuses WHERE id = ? AND team_id = ?', status, team.id);
  assert(destination && (destination.category !== 'triage' || intake || current?.status_id === status), 'Choose a status from this team.');
  if (current && current.status_id !== status) {
    assert(!current.duplicate_of_id, 'Remove the duplicate link before changing the status.', 409);
    assert(one('SELECT category FROM statuses WHERE id = ?', current.status_id).category !== 'triage', 'Accept or decline this issue from triage to change its status.', 409);
  }
  assert(Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid priority.');
  assert(!assignee || assignee === current?.assignee_id || typeof assignee === 'string' && canAssign(actor, team, assignee), 'Choose an assignee with access to this team.');
  assert(!project || project === current?.project_id || typeof project === 'string' && activeProjectInTeam(project, team.id), 'Choose an active project that includes this team.');
  assert(!milestone || typeof milestone === 'string' && one('SELECT id FROM milestones WHERE id = ? AND project_id = ?', milestone, project), 'Choose a milestone in this issue’s project.');
  assert(!cycle || cycle === current?.cycle_id || typeof cycle === 'string'
    && one('SELECT id FROM cycles WHERE id = ? AND team_id = ? AND archived_at IS NULL', cycle, team.id), 'Choose an available cycle from this team.');
  if (activeCycleStatus(destination.category) && hasRolledOver(cycle)) {
    assert(cycle === current?.cycle_id, 'Active issues can’t be added to a cycle that has rolled over.');
    cycle = null;
  }
  if (parent && parent !== current?.parent_id) {
    assert(typeof parent === 'string' && one('SELECT id FROM issues WHERE id = ? AND team_id = ? AND archived_at IS NULL AND deleted_at IS NULL', parent, team.id), 'Choose an active parent issue from this team.');
    const ancestors = all(`WITH RECURSIVE ancestors(id, parent_id) AS (
      SELECT id, parent_id FROM issues WHERE id = ?
      UNION SELECT issues.id, issues.parent_id FROM issues JOIN ancestors ON issues.id = ancestors.parent_id
    ) SELECT id FROM ancestors`, parent);
    assert(!ancestors.some(ancestor => ancestor.id === current?.id), 'An issue can’t be its own ancestor.');
  }
  return { team, intake, fields: [title, description, status, priority, assignee, project, cycle, parent, due, milestone, estimate] };
}

function createIssue(actor, input) {
  return transaction(() => {
    const saved = Object.hasOwn(input, 'draft_id') ? draftForSubmission(actor, input.draft_id, input.draft_version) : null;
    if (saved?.submitted_issue_id) return findIssue(actor, saved.submitted_issue_id);
    const issue = insertIssue(actor, issueTemplateInput(actor, input));
    if (input.recurrence != null) saveRecurrence(actor, issue, { rule: input.recurrence });
    if (saved) retireDraft(actor, saved.id, issue.id);
    return issue;
  });
}

function insertIssue(actor, draft, { submitter = actor, external = false, formId = null } = {}) {
  const { team, intake, fields } = issueValues(actor, draft);
  const labels = validateLabels(draft.label_ids ?? [], team.id);
  const [title, , , priority, assignee_id] = fields;
  const source = external ? 'shared_link' : formId ? 'workspace_form' : 'issue';
  const routing = intake && applyTriageRouting(team.id, { title, priority, assignee_id, source,
    form_id: formId, label_ids: labels, submitter_id: submitter.id });
  if (routing?.priority) fields[issueFields.indexOf('priority')] = routing.priority;
  if (routing?.assignee_id) fields[issueFields.indexOf('assignee_id')] = routing.assignee_id;
  if (routing?.label_id) labels.push(routing.label_id);
  const { sequence } = one('UPDATE teams SET sequence = sequence + 1 WHERE id = ? RETURNING sequence', team.id);
  const id = randomUUID();
  const timestamp = now();
  run(`INSERT INTO issues(id, identifier, team_id, ${issueFields.join(', ')}, creator_id, created_at, updated_at, template_id)
    VALUES (${Array(7 + issueFields.length).fill('?').join(', ')})`, id, `${team.code}-${sequence}`, team.id, ...fields, submitter.id, timestamp, timestamp, draft.template_id ?? null);
  writeLabels(id, labels);
  recordActivity(id, submitter.id, 'created this issue');
  if (routing) recordActivity(id, 'issue-rules', 'applied a triage routing rule');
  if (routing?.assignee_id && routing.handoff_pending) trackCoverageAssignment(id, team.id, routing.rule_id);
  const issue = findIssue(actor, id);
  if (!external) {
    saveDescriptionAttachments(submitter, id, issue.description);
    linkIssueReferences(submitter, id, issue.description);
    subscribeAutomatically(id, submitter.id);
  }
  notifyAssignment(routing?.assignee_id ? { id: 'issue-rules' } : submitter, issue);
  if (!external) notifyMentions(submitter, issue, issue.description);
  return issue;
}

function submitForm(actor, key, input, publicLink) {
  const result = submitIntakeForm(actor, key, input, insertIssue, publicLink);
  if (result.teamId) publish({ teams: [result.teamId] });
  const issue = actor && result.issueId ? findAccessibleIssue(actor, result.issueId) : null;
  return { result: { receipt: result.id, ...(issue ? { issue: issue.identifier } : {}), ...(result.followupToken ? { followup: result.followupToken } : {}) }, repeated: result.repeated };
}

function sendCustomerMessage(res, actor, locator, input) {
  const result = postCustomerMessage(actor, locator, input);
  if (!result.repeated) publish({ teams: [result.teamId], people: result.submitterId ? [result.submitterId] : [] });
  return json(res, result.repeated ? 200 : 201, { id: result.id });
}

function editIssue(actor, id, input) {
  return transaction(() => {
    const issue = activeIssue(actor, id);
    assert(!Object.hasOwn(input, 'if_updated_at') || input.if_updated_at === issue.updated_at,
      'This issue changed while you were editing. Copy your changes, then reopen the issue to review the latest version.', 409);
    return applyIssueEdit(actor, issue, input);
  });
}

function applyIssueEdit(actor, issue, input) {
  assert(!Object.hasOwn(input, 'team_id') || input.team_id === issue.team_id, 'Issue team changes are not supported.');
  const { fields } = issueValues(actor, input, issue);
  const changed = issueFields.filter((field, index) => issue[field] !== fields[index]);
  const previousLabels = Object.hasOwn(input, 'label_ids') ? all('SELECT label_id FROM issue_labels WHERE issue_id = ? ORDER BY label_id', issue.id).map(row => row.label_id) : [];
  const labels = Object.hasOwn(input, 'label_ids') ? validateLabels(input.label_ids, issue.team_id, previousLabels) : null;
  const labelsChanged = labels && JSON.stringify(previousLabels) !== JSON.stringify(labels);
  if (!changed.length && !labelsChanged) return issue;
  run(`UPDATE issues SET ${issueFields.map(field => `${field} = ?`).join(', ')}, triage_snoozed_until = NULL, updated_at = ? WHERE id = ?`, ...fields, nextIssueTimestamp(issue), issue.id);
  if (labelsChanged) writeLabels(issue.id, labels);
  const updated = findIssue(actor, issue.id);
  if (changed.includes('description')) {
    saveDescriptionAttachments(actor, issue.id, updated.description);
    linkIssueReferences(actor, issue.id, updated.description, issue.description);
  }
  const reassigned = changed.includes('assignee_id');
  if (reassigned) subscribeAutomatically(issue.id, updated.assignee_id);
  if (changed.includes('status_id')) {
    const next = one('SELECT name, category FROM statuses WHERE id = ?', updated.status_id);
    recordActivity(issue.id, actor.id, `moved this issue to ${next.name}`);
    if (['completed', 'canceled'].includes(next.category) && next.category !== one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category) {
      notifySubscribers(actor, updated, next.category);
    }
  }
  const properties = changed.filter(field => field !== 'status_id').map(field => fieldNames[issueFields.indexOf(field)]);
  if (labelsChanged) properties.push('labels');
  if (properties.length) recordActivity(issue.id, actor.id, `updated ${new Intl.ListFormat('en').format(properties)}`);
  if (reassigned) notifyAssignment(actor, updated);
  if (changed.includes('description')) notifyMentions(actor, updated, updated.description, issue.description);
  return updated;
}

function moveIssue(actor, id, { team_id: teamId, if_updated_at: expected }) {
  return transaction(() => {
    assert(actor.role !== 'guest', 'Only workspace members can move issues across teams.', 403);
    const issue = moveCandidate(actor, id, expected, teamId);
    const team = moveDestination(actor, teamId);
    return { issue: moveIssueToTeam(actor, issue, team), source: issue.team_id };
  });
}

function moveDestination(actor, teamId) {
  const team = typeof teamId === 'string' && one('SELECT id, code, visibility FROM teams WHERE id = ?', teamId);
  assert(team && canSeeTeam(actor, team.id), 'Choose another accessible team.');
  return team;
}

function moveCandidate(actor, id, expected, teamId) {
  const issue = activeIssue(actor, id);
  assert(expected === undefined || expected === issue.updated_at, 'The issue changed. Reopen it before moving.', 409);
  assert(issue.team_id !== teamId, 'Choose another accessible team.');
  return issue;
}

function moveSelectedIssues(actor, { issues, team_id: teamId }) {
  assert(Array.isArray(issues) && issues.length > 0 && issues.length <= 500
    && issues.every(issue => typeof issue?.id === 'string' && typeof issue.updated_at === 'string'), 'Select up to 500 current issues.');
  return transaction(() => {
    assert(actor.role !== 'guest', 'Only workspace members can move issues across teams.', 403);
    const team = moveDestination(actor, teamId);
    const selected = issues.map(issue => moveCandidate(actor, issue.id, issue.updated_at, team.id));
    assert(new Set(selected.map(issue => issue.id)).size === selected.length, 'Select each issue once.');
    for (const issue of selected) moveIssueToTeam(actor, issue, team);
    return { count: selected.length, teams: [...new Set([team.id, ...selected.map(issue => issue.team_id)])] };
  });
}

function moveIssueToTeam(actor, issue, team) {
  const current = one('SELECT name, category FROM statuses WHERE id = ?', issue.status_id);
  const stage = current.category === 'triage' ? triageStatus(team.id)?.id
    : ['completed', 'canceled'].includes(current.category) ? null : intakeStatus(actor, team.id, false);
  const mapped = one(`SELECT id, category FROM statuses WHERE team_id = ? AND category = ? AND category <> 'triage'
    ORDER BY (name = ?) DESC, position LIMIT 1`, team.id, current.category, current.name)
    || defaultIssueStatus(team.id);
  const status = stage || mapped.id;
  const project = issue.project_id && one('SELECT project_id FROM project_teams WHERE project_id = ? AND team_id = ?', issue.project_id, team.id) ? issue.project_id : null;
  const assignee = issue.assignee_id && canAssign(actor, team, issue.assignee_id) ? issue.assignee_id : null;
  const cycle = issue.cycle_id && one(`SELECT destination.id FROM cycles AS source JOIN cycles AS destination
    ON source.start_date = destination.start_date AND source.end_date = destination.end_date
    WHERE source.id = ? AND destination.team_id = ?`, issue.cycle_id, team.id);
  const cycleId = cycle && (!activeCycleStatus(mapped.category) || stage || !hasRolledOver(cycle.id)) ? cycle.id : null;
  const estimate = supportsEstimate(estimateSettings(team.id), issue.estimate) ? issue.estimate : null;
  const { sequence } = one('UPDATE teams SET sequence = sequence + 1 WHERE id = ? RETURNING sequence', team.id);
  const issueId = issue.id === issue.identifier ? assignInternalId(issue) : issue.id;
  run('INSERT INTO issue_aliases VALUES (?, ?, ?)', issue.identifier, issueId, issue.team_id);
  run(`UPDATE issues SET identifier = ?, team_id = ?, status_id = ?, project_id = ?, milestone_id = ?,
    assignee_id = ?, cycle_id = ?, estimate = ?, triage_snoozed_until = NULL, updated_at = ? WHERE id = ?`,
  `${team.code}-${sequence}`, team.id, status, project, project ? issue.milestone_id : null, assignee, cycleId, estimate, nextIssueTimestamp(issue), issueId);
  moveTeamLabels(issueId, team.id);
  pauseSourceRecurrence(issueId, 'The source issue moved to a different team.');
  recordActivity(issueId, actor.id, 'moved this issue to another team');
  if (issue.estimate !== estimate) recordActivity(issueId, actor.id, 'cleared the estimate after a team move');
  return findIssue(actor, issueId);
}

function assignInternalId(issue) {
  // Sample issues use their original human-readable identifier as the primary key.
  // A move needs an opaque key so the former team's identifier is kept in its access scope.
  run('PRAGMA defer_foreign_keys = ON');
  const id = randomUUID();
  const references = [
    ['issues', 'id'], ['issues', 'parent_id'], ['issues', 'duplicate_of_id'], ['issue_labels', 'issue_id'],
    ['activity', 'issue_id'], ['issue_subscriptions', 'issue_id'], ['inbox_notifications', 'issue_id'], ['issue_aliases', 'issue_id'],
  ];
  for (const [table, column] of references) run(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, id, issue.id);
  run("UPDATE favorites SET resource_id = ? WHERE kind = 'issue' AND resource_id = ?", id, issue.id);
  return id;
}

function archiveIssue(actor, id, input) {
  assert(typeof input.archived === 'boolean', 'Specify whether to archive or restore the issue.');
  return transaction(() => {
    const issue = findIssue(actor, id);
    assert(!Object.hasOwn(input, 'if_updated_at') || input.if_updated_at === issue.updated_at,
      'The issue changed. Read the latest version before archiving or restoring it.', 409);
    return setArchived(actor, issue, input.archived);
  });
}

function setArchived(actor, issue, archived) {
  if (Boolean(issue.archived_at) === archived) return issue;
  const reopen = !archived && hasRolledOver(issue.cycle_id) && activeCycleStatus(one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category);
  run('UPDATE issues SET archived_at = ?, cycle_id = ?, updated_at = ? WHERE id = ?', archived ? now() : null, reopen ? null : issue.cycle_id, nextIssueTimestamp(issue), issue.id);
  if (archived) pauseSourceRecurrence(issue.id, 'The source issue was archived.');
  recordActivity(issue.id, actor.id, archived ? 'archived this issue' : 'restored this issue');
  return findIssue(actor, issue.id);
}

function setIssueDeleted(actor, id, input) {
  assert(typeof input.deleted === 'boolean' && typeof input.if_updated_at === 'string', 'Choose an issue and its current version.');
  assert(actor.role !== 'guest', 'Only workspace members can delete or recover issues.', 403);
  return transaction(() => {
    const issue = findAccessibleIssue(actor, id, !input.deleted);
    const time = Date.now();
    assert(issue && (issue.deleted_at == null || issue.deleted_at + issueRetention > time), 'Issue not found.', 404);
    assert(issue.updated_at === input.if_updated_at && (issue.deleted_at != null) !== input.deleted,
      'This issue changed. Refresh it before trying again.', 409);
    const reopen = !input.deleted && !issue.archived_at && hasRolledOver(issue.cycle_id)
      && activeCycleStatus(one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category);
    const updatedAt = nextIssueTimestamp(issue);
    run('UPDATE issues SET deleted_at = ?, cycle_id = ?, updated_at = ? WHERE id = ?',
      input.deleted ? time : null, reopen ? null : issue.cycle_id, updatedAt, issue.id);
    if (input.deleted) pauseSourceRecurrence(issue.id, 'The source issue was deleted.');
    recordActivity(issue.id, actor.id, input.deleted ? 'deleted this issue' : 'recovered this issue');
    return { id: issue.id, identifier: issue.identifier, team_id: issue.team_id, archived_at: issue.archived_at, updated_at: updatedAt };
  });
}

function updateIssues(actor, { ids, property, value }) {
  assert(Array.isArray(ids) && ids.length > 0 && ids.length <= 500 && ids.every(id => typeof id === 'string'), 'Select up to 500 issues.');
  assert(['status', 'priority', 'assignee_id', 'archived'].includes(property), 'Choose a supported issue property.');
  return transaction(() => {
    const resolved = ids.map(id => (property === 'archived' ? findIssue : activeIssue)(actor, id));
    const issues = [...new Map(resolved.map(issue => [issue.id, issue])).values()];
    if (property === 'archived') assert(typeof value === 'boolean', 'Choose to archive or restore the selection.');
    for (const issue of issues) {
      if (property === 'archived') {
        setArchived(actor, issue, value);
      } else if (property === 'status') {
        const status = typeof value === 'string' && one('SELECT id FROM statuses WHERE team_id = ? AND name = ?', issue.team_id, value);
        assert(status, `${issue.identifier} does not have that status.`);
        applyIssueEdit(actor, issue, { status_id: status.id });
      } else {
        applyIssueEdit(actor, issue, { [property]: value });
      }
    }
    return { count: issues.length, teamIds: [...new Set(issues.map(issue => issue.team_id))] };
  });
}

function comment(actor, id, input) {
  const body = string(input.body, 5_000, 'Comment');
  return transaction(() => {
    const issue = activeIssue(actor, id);
    const root = Object.hasOwn(input, 'reply_to_id') ? commentThread(issue, input.reply_to_id) : null;
    const activityId = recordActivity(issue.id, actor.id, body, 'comment');
    if (root) run('UPDATE activity SET reply_to_id = ? WHERE id = ?', root.id, activityId);
    saveCommentAttachments(actor, activityId, body);
    linkIssueReferences(actor, issue.id, body);
    run('UPDATE issues SET triage_snoozed_until = NULL, updated_at = ? WHERE id = ?', nextIssueTimestamp(issue), issue.id);
    const mentioned = notifyMentions(actor, issue, body, '', activityId);
    if (root) notifyThreadParticipants(actor, issue, root, activityId, mentioned);
    notifySubscribers(actor, issue, 'comment', mentioned);
    return { issue: findIssue(actor, issue.id), activityId };
  });
}

function issueComment(issue, commentId, includeDeleted = false) {
  const id = Number(commentId);
  assert(Number.isSafeInteger(id) && id > 0, 'Comment not found.', 404);
  const entry = one("SELECT * FROM activity WHERE id = ? AND issue_id = ? AND kind = 'comment'", id, issue.id);
  assert(entry && (includeDeleted || !entry.deleted_at), 'Comment not found.', 404);
  return entry;
}

function commentThread(issue, id) {
  assert(Number.isSafeInteger(id), 'Select a valid comment thread.');
  const root = issueComment(issue, id, true);
  assert(!root.reply_to_id, 'Reply in the parent thread.');
  assert(!root.deleted_at || one('SELECT id FROM activity WHERE reply_to_id = ? AND deleted_at IS NULL LIMIT 1', root.id), 'Comment thread not found.', 404);
  return root;
}

function setCommentReaction(actor, issueId, commentId, input) {
  const emoji = reactionEmoji(input);
  return transaction(() => {
    const issue = activeIssue(actor, issueId);
    const entry = issueComment(issue, commentId);
    if (input.active) run('INSERT OR IGNORE INTO comment_reactions(activity_id, person_id, emoji) VALUES (?, ?, ?)', entry.id, actor.id, emoji);
    else run('DELETE FROM comment_reactions WHERE activity_id = ? AND person_id = ? AND emoji = ?', entry.id, actor.id, emoji);
    return issue.team_id;
  });
}

function changeComment(actor, issueId, commentId, input, method) {
  return transaction(() => {
    const issue = activeIssue(actor, issueId);
    const entry = issueComment(issue, commentId);
    assert(entry.actor_id === actor.id, 'Only the author can change this comment.', 403);
    assert(input.revision === entry.revision, 'This comment changed. Reopen it and try again.', 409);
    const deleted = method === 'DELETE';
    const body = deleted ? '' : string(input.body, 5_000, 'Comment');
    if (!deleted && body === entry.body) return issue.team_id;
    const timestamp = now();
    if (deleted) {
      removeCommentAttachments(entry.id);
      run('DELETE FROM comment_versions WHERE activity_id = ?', entry.id);
      run('DELETE FROM comment_reactions WHERE activity_id = ?', entry.id);
      run('DELETE FROM inbox_notifications WHERE activity_id = ?', entry.id);
    }
    else {
      saveCommentAttachments(actor, entry.id, body, entry.revision);
      run('INSERT INTO comment_versions(activity_id, revision, body, created_at) VALUES (?, ?, ?, ?)',
        entry.id, entry.revision, entry.body, entry.edited_at || entry.created_at);
    }
    run('UPDATE activity SET body = ?, revision = revision + 1, edited_at = ?, deleted_at = ? WHERE id = ?',
      body, timestamp, deleted ? timestamp : null, entry.id);
    run('UPDATE issues SET updated_at = ? WHERE id = ?', nextIssueTimestamp(issue), issue.id);
    if (!deleted) {
      linkIssueReferences(actor, issue.id, body, entry.body);
      notifyMentions(actor, issue, body, entry.body, entry.id);
    }
    return issue.team_id;
  });
}

function commentHistory(actor, issueId, commentId) {
  const issue = findIssue(actor, issueId);
  const entry = issueComment(issue, commentId);
  assert(entry.actor_id === actor.id, 'Comment history not found.', 404);
  return { revision: entry.revision, versions: all('SELECT revision, body, created_at FROM comment_versions WHERE activity_id = ? ORDER BY revision DESC', entry.id) };
}

function saveProject(actor, input, id) {
  assert(actor.role !== 'guest', 'Project administration is available to members.', 403);
  const name = string(input.name, 100, 'Name');
  const description = string(input.description ?? '', 5_000, 'Description', false);
  const teamIds = input.team_ids;
  const lead = input.lead_id || null;
  const status = input.status || 'Planned';
  const initiativeId = input.initiative_id;
  if (initiativeId !== undefined) assert(!id && typeof initiativeId === 'string' && initiativeId && Number.isInteger(input.initiative_version),
    'Choose an initiative and its current version.');
  const target = date(input.target_date ?? null, 'Target date');
  assert(Array.isArray(teamIds) && teamIds.length && teamIds.every(id => typeof id === 'string' && canSeeTeam(actor, id)), 'Choose at least one accessible team.');
  assert(!lead || typeof lead === 'string' && teamIds.some(id => canAssign(actor, one('SELECT id, visibility FROM teams WHERE id = ?', id), lead)), 'Choose a lead who can access a project team.');
  assert(['Planned', 'In progress', 'Done'].includes(status), 'Choose a valid project status.');
  return transaction(() => {
    const projectId = id || randomUUID();
    const current = id ? one('SELECT start_date, priority, version FROM projects WHERE id = ?', id) : null;
    if (id) assert(canEditProject(actor, id), 'Project not found or access is limited.', 404);
    assert(!id || !Object.hasOwn(input, 'version') || input.version === current.version, 'This project changed. Reopen it before editing.', 409);
    let start = Object.hasOwn(input, 'start_date') ? date(input.start_date, 'Start date') : current?.start_date ?? null;
    const today = now().slice(0, 10);
    if (!start && status === 'In progress' && (!target || today <= target)) start = today;
    const priority = input.priority ?? current?.priority ?? 0;
    assert(!start || !target || start <= target, 'The target date must be on or after the start date.');
    assert(Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid project priority.');
    if (id) {
      for (const { team_id: team } of all('SELECT team_id FROM project_teams WHERE project_id = ?', id)) {
        if (teamIds.includes(team)) continue;
        const linked = one('SELECT identifier FROM issues WHERE project_id = ? AND team_id = ? LIMIT 1', id, team);
        assert(!linked, linked && `Remove this project from ${linked.identifier} and the team’s other linked issues before removing the team.`, 409);
        run('DELETE FROM project_teams WHERE project_id = ? AND team_id = ?', id, team);
      }
      run('UPDATE projects SET name = ?, description = ?, status = ?, lead_id = ?, target_date = ?, start_date = ?, priority = ?, updated_at = ?, version = version + 1 WHERE id = ?', name, description, status, lead, target, start, priority, now(), id);
    } else {
      run('INSERT INTO projects(id, name, description, status, lead_id, target_date, color, start_date, priority, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', projectId, name, description, status, lead, target, 'green', start, priority, now());
    }
    for (const team of new Set(teamIds)) run('INSERT OR IGNORE INTO project_teams VALUES (?, ?)', projectId, team);
    if (initiativeId) writeInitiativeProjectLinks(actor, initiativeId, { link_ids: [projectId], unlink_ids: [], version: input.initiative_version });
    return { id: projectId };
  });
}

function saveCycle(actor, input, id) {
  assert(actor.role !== 'guest', 'Cycle administration is available to members.', 403);
  const name = string(input.name, 100, 'Name');
  const team = String(input.team_id ?? '');
  const start = date(input.start_date ?? null, 'Start date');
  const end = date(input.end_date ?? null, 'End date');
  assert(canSeeTeam(actor, team), 'Choose an accessible team.');
  assert(start && end && start <= end, 'Choose a valid date range.');
  return transaction(() => {
    if (id) {
      const cycle = one('SELECT team_id, start_date, end_date, archived_at, version FROM cycles WHERE id = ?', id);
      assert(cycle && canSeeTeam(actor, cycle.team_id), 'Cycle not found.', 404);
      assert(cycle.team_id === team, 'Choose the existing team for this cycle.');
      assert(!cycle.archived_at, 'Restore this cycle before editing it.', 409);
      assert(!Object.hasOwn(input, 'version') || input.version === cycle.version, 'This cycle changed. Reopen it before editing.', 409);
      assert(!hasRolledOver(id) || cycle.start_date === start && cycle.end_date === end, 'Dates are fixed after a cycle rolls over.', 409);
    }
    const cycleId = id || randomUUID();
    assert(!one('SELECT id FROM cycles WHERE id <> ? AND team_id = ? AND start_date <= ? AND end_date >= ?', cycleId, team, end, start), 'This cycle overlaps an existing cycle for the team.', 409);
    if (id) run('UPDATE cycles SET name = ?, start_date = ?, end_date = ?, updated_at = ?, version = version + 1 WHERE id = ?', name, start, end, now(), id);
    else run('INSERT INTO cycles(id, team_id, name, start_date, end_date, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      cycleId, team, name, start, end, now());
    return { id: cycleId };
  });
}

function issueViewConfig(actor, { scope, layout, tab, filters }) {
  const tabs = ['all', 'active', 'backlog', 'assigned', 'created', 'subscribed'];
  if (scope === 'mine') tabs.push('activity');
  assert(canSeeViewScope(actor, scope) && ['list', 'board'].includes(layout) && tabs.includes(tab), 'Invalid view settings.');
  assert(filters && typeof filters === 'object' && !Array.isArray(filters), 'Invalid filters.');
  const allowed = ['query', 'status', 'priority', 'assignee', 'label', 'project', 'milestone', 'cycle', 'due', 'dependency', 'estimate', 'template', 'sort', 'group'];
  assert(Object.entries(filters).every(([key, value]) => allowed.includes(key) && typeof value === 'string' && value.length <= 160), 'Invalid filter values.');
  assert(!filters.group || ['status', 'assignee', 'priority', 'team', 'none'].includes(filters.group), 'Choose a valid grouping.');
  assert(!filters.dependency || ['blocked', 'blocking'].includes(filters.dependency), 'Choose a valid dependency filter.');
  assert(!filters.estimate || /^(?:none|[0-9]|[1-5][0-9]|6[0-4])$/.test(filters.estimate), 'Choose a valid estimate filter.');
  return { scope, layout, tab, filters };
}

function planningViewConfig(actor, { scope, display, filters }) {
  const projects = projectViewScope(scope);
  assert(filters && typeof filters === 'object' && !Array.isArray(filters), 'Invalid filters.');
  const allowed = projects ? ['status', 'priority', 'health', 'initiative'] : ['team', 'owner', 'priority', 'health', 'favorite', 'label'];
  assert(Object.entries(filters).every(([key, value]) => allowed.includes(key) && typeof value === 'string' && value.length <= 128), 'Invalid view filters.');
  assert(!filters.status || projectStatuses.includes(filters.status), 'Choose a valid status.');
  assert(!filters.priority || /^[0-4]$/.test(filters.priority), 'Choose a valid priority.');
  assert(!filters.health || ['none', 'on_track', 'at_risk', 'off_track'].includes(filters.health), 'Choose valid health.');
  assert(!filters.favorite || filters.favorite === 'yes', 'Choose a valid favorites filter.');
  assert(display && typeof display === 'object' && !Array.isArray(display), 'Invalid view display settings.');
  const settings = projects ? projectDirectorySettings(display) : initiativeDirectorySettings(display);
  assert(Object.entries(display).every(([key, value]) => Object.hasOwn(settings, key) && JSON.stringify(value) === JSON.stringify(settings[key])), 'Invalid view display settings.');
  const config = { scope, display: settings, filters };
  assert(canSeeView(actor, config), 'Saved view is unavailable.', 404);
  return config;
}

function saveView(actor, input, id) {
  return transaction(() => {
    const before = id ? one('SELECT * FROM views WHERE id = ? AND owner_id = ?', id, actor.id) : null;
    assert(!id || before && canReadSavedView(actor, before), 'View not found.', 404);
    assert(!before || input.version === undefined || input.version === before.version, 'This view changed. Reopen it before saving.', 409);
    const name = string(input.name ?? before?.name, 60, 'Name');
    const source = Object.hasOwn(input, 'config') ? input.config ?? {} : before ? JSON.parse(before.config) : {};
    const config = source.scope === 'initiatives' || projectViewScope(source.scope) ? planningViewConfig(actor, source) : issueViewConfig(actor, source);
    const visibility = Object.hasOwn(input, 'visibility') ? input.visibility : before?.visibility ?? 'private';
    const teamId = visibility === 'team' ? input.share_team_id ?? before?.share_team_id : null;
    assert(['private', 'workspace', 'team'].includes(visibility), 'Choose a view visibility.');
    assert(visibility === 'private' || actor.role !== 'guest', 'Only workspace members can share views.', 403);
    assert(visibility !== 'team' || typeof teamId === 'string' && canShareViewWithTeam(actor, teamId), 'Choose a team you belong to.', 403);
    assert(visibility === 'private' || canReadSharedViewFilters(actor, config), 'Choose accessible resources before sharing this view.', 404);
    const viewId = id || randomUUID();
    if (before) run('UPDATE views SET name = ?, config = ?, visibility = ?, share_team_id = ?, version = version + 1 WHERE id = ?',
      name, JSON.stringify(config), visibility, teamId, viewId);
    else run('INSERT INTO views(id, name, config, owner_id, visibility, share_team_id) VALUES (?, ?, ?, ?, ?, ?)',
      viewId, name, JSON.stringify(config), actor.id, visibility, teamId);
    return { before, after: { id: viewId, owner_id: actor.id, visibility, share_team_id: teamId, config, version: (before?.version || 0) + 1 } };
  });
}

function setFavorite(actor, { kind, resource_id: resourceId, favorite }) {
  assert(['issue', 'team', 'project', 'cycle', 'view', 'initiative', 'document'].includes(kind) && typeof favorite === 'boolean', 'Choose what to favorite.');
  const id = string(resourceId, 128, 'Item');
  return transaction(() => {
    if (kind === 'document') return { changed: favoriteDocument(actor, id, favorite), id };
    let resolved = id;
    if (kind === 'issue') resolved = findIssue(actor, id).id;
    if (kind === 'team') assert(canSeeTeam(actor, id), 'Item not found.', 404);
    if (kind === 'project') assert(canSeeProject(actor, id), 'Item not found.', 404);
    if (kind === 'initiative') assert(canSeeInitiative(actor, one('SELECT team_id, deleted_at FROM initiatives WHERE id = ?', id)), 'Item not found.', 404);
    if (kind === 'cycle') assert(canSeeViewScope(actor, `cycles/${id}`), 'Item not found.', 404);
    if (kind === 'view') {
      const view = one('SELECT * FROM views WHERE id = ?', id);
      assert(view && canReadSavedView(actor, view), 'Item not found.', 404);
    }
    const result = favorite
      ? run('INSERT INTO favorites VALUES (?, ?, ?) ON CONFLICT DO NOTHING', actor.id, kind, resolved)
      : run('DELETE FROM favorites WHERE person_id = ? AND kind = ? AND resource_id = ?', actor.id, kind, resolved);
    return { changed: Boolean(result.changes), id: resolved };
  });
}

async function jsonBody(req, limit = 128 * 1024) {
  assert(req.headers['content-type']?.split(';')[0] === 'application/json', 'Use an application/json request.', 415);
  assert(!req.headers.origin || req.headers.origin === `http://${req.headers.host}`, 'Origin is not allowed.', 403);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    assert(bytes <= limit, 'Request is too large.', 413);
    chunks.push(chunk);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString()); } catch { assert(false, 'Invalid JSON.'); }
  assert(value && typeof value === 'object' && !Array.isArray(value), 'Expected an object.');
  return value;
}

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

const listeners = new Set();

function publish({ teams = [], people = [], requireAllTeams = false }) {
  for (const listener of listeners) {
    const actor = sessionActor(listener.req);
    if (!actor) {
      listener.res.end('event: signed-out\ndata: {}\n\n');
    } else if (people.includes(actor.id) || teams.length && (requireAllTeams ? teams.every(team => canSeeTeam(actor, team)) : teams.some(team => canSeeTeam(actor, team)))) {
      listener.res.write('event: workspace\ndata: {}\n\n');
    }
  }
}

function publishInitiative(teamId, projectIds) {
  const recipients = all("SELECT person_id AS id, role FROM workspace_members WHERE role <> 'guest'")
    .filter(actor => (!teamId || canSeeTeam(actor, teamId)) && (!projectIds || projectIds.some(id => canSeeProject(actor, id))));
  publish({ people: recipients.map(actor => actor.id) });
}

function publishSavedView(...versions) {
  const views = versions.filter(Boolean);
  const recipients = all('SELECT person_id AS id, role FROM workspace_members')
    .filter(actor => views.some(view => actor.id === view.owner_id || canReadSavedView(actor, view)));
  publish({ people: recipients.map(actor => actor.id) });
}

function documentAudience(ids) {
  return all('SELECT person_id AS id, role FROM workspace_members')
    .filter(actor => ids.some(id => canReadDocument(actor, id))).map(actor => actor.id);
}

function stream(req, res) {
  assert(!req.headers.origin || req.headers.origin === `http://${req.headers.host}`, 'Origin is not allowed.', 403);
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  res.write('event: ready\ndata: {}\n\n');
  const listener = { req, res };
  listeners.add(listener);
  const heartbeat = setInterval(() => {
    if (!sessionActor(req)) res.end('event: signed-out\ndata: {}\n\n');
    else res.write(': heartbeat\n\n');
  }, 15_000);
  heartbeat.unref();
  res.once('close', () => {
    listeners.delete(listener);
    clearInterval(heartbeat);
  });
}

let handleOAuthMcp;
if (process.env.RELAY_MCP_RESOURCE_URL) {
  const { createOAuthMcpHandler } = await import('./integrations/mcp/http.mjs');
  const publishIssue = issue => {
    publish({ teams: [issue.team_id] });
    return issue;
  };
  handleOAuthMcp = createOAuthMcpHandler({
    snapshot,
    accountForEmail: email => one(`SELECT member.person_id AS id, member.role, member.workspace_id
      FROM accounts AS account JOIN workspace_members AS member ON member.person_id = account.person_id
      WHERE account.email = ?`, email),
    mutations: {
      create: (actor, input) => publishIssue(createIssue(actor, input)),
      update: (actor, id, input) => publishIssue(editIssue(actor, id, input)),
      archive: (actor, id, input) => publishIssue(archiveIssue(actor, id, input)),
      comment: (actor, id, input) => publishIssue(comment(actor, id, input).issue),
    },
  });
}

const server = createServer(async (req, res) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const host = req.headers.host || '';
    assert(/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host), 'Use localhost to access this workspace.', 403);
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    if (handleOAuthMcp && await handleOAuthMcp(req, res, path)) return;
    const method = req.method;
    if (path === '/rich-editor.js' && ['GET', 'HEAD'].includes(method)) {
      const bundle = await loadRichEditorBundle();
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(method === 'HEAD' ? undefined : bundle);
    }
    const asset = Object.hasOwn(assets, path) && assets[path];
    if (asset && ['GET', 'HEAD'].includes(method)) {
      const [file, type] = asset;
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      return res.end(method === 'HEAD' ? undefined : await readFile(file instanceof URL ? file : new URL(`./public/${file}`, import.meta.url)));
    }
    if (method === 'GET' && path === '/api/session') {
      const actor = sessionActor(req);
      return json(res, 200, actor ? { signedIn: true } : { signedIn: false, needsSetup: needsSetup(), workspace: workspace().name });
    }
    if (method === 'POST' && path === '/api/attachments') {
      const actor = sessionActor(req);
      assert(actor, 'Sign in to upload files.', 401);
      return json(res, 201, await uploadAttachment(actor, req));
    }
    const publicIntake = path.match(/^\/api\/intake\/public\/([0-9a-f-]{36})$/);
    if (publicIntake && method === 'GET') return json(res, 200, readIntakeForm(null, publicIntake[1], true));
    if (publicIntake && method === 'POST') {
      allowPublicIntake(req.socket.remoteAddress);
      const { result, repeated } = submitForm(null, publicIntake[1], await jsonBody(req), true);
      return json(res, repeated ? 200 : 201, result);
    }
    const publicFollowup = path.match(/^\/api\/customer-follow-up\/([0-9a-f-]{36})(\/messages)?$/);
    if (publicFollowup) {
      const [, token, messages] = publicFollowup;
      if (method === 'GET' && !messages) return json(res, 200, readPublicFollowup(token));
      if (method === 'POST' && messages) {
        allowPublicIntake(req.socket.remoteAddress);
        return sendCustomerMessage(res, null, { token }, await jsonBody(req));
      }
    }
    const input = ['POST', 'PATCH', 'DELETE'].includes(method) ? await jsonBody(req, /^\/api\/documents(?:\/[0-9a-f-]{36})?$/.test(path) ? 256 * 1024 : undefined) : null;
    if (method === 'POST' && ['/api/setup', '/api/sign-in', '/api/invitations/accept'].includes(path)) {
      allowAuthentication(req.socket.remoteAddress);
      const authorize = path === '/api/setup' ? setupOwner : path === '/api/sign-in' ? signIn : acceptInvitation;
      const person = await authorize(input);
      startSession(req, res, person);
      if (path === '/api/invitations/accept') {
        const owner = one("SELECT person_id FROM workspace_members WHERE role = 'owner'");
        const teams = all('SELECT team_id FROM team_members WHERE person_id = ?', person).map(link => link.team_id);
        publish({ teams, people: [owner.person_id] });
      }
      return json(res, 200, { signedIn: true });
    }
    if (method === 'POST' && path === '/api/sign-out') {
      endSession(req, res);
      publish({});
      return json(res, 200, { signedIn: false });
    }
    const actor = sessionActor(req);
    assert(actor, 'Sign in to access this workspace.', 401);
    const fileId = attachmentId(path);
    if (fileId && ['GET', 'HEAD'].includes(method)) {
      return downloadAttachment(actor, fileId, req, res, url.searchParams.has('download'));
    }
    if (method === 'GET' && path === '/api/workspace') {
      const state = snapshot(actor);
      const { documents, deletedDocuments, documentFavorites } = documentSnapshot(actor);
      return json(res, 200, {
        ...state,
        intakeForms: intakeFormDirectory(state.teams),
        intakeSources: intakeIssueSources(actor, state.issues),
        documents, deletedDocuments, favorites: [...state.favorites, ...documentFavorites],
        inbox: [...state.inbox, ...documentNotifications(actor), ...requestResponseAlerts(actor), ...projectNotifications(actor),
          ...projectReminderNotifications(actor), ...initiativeNotifications(actor)].sort((a, b) => b.updated_at - a.updated_at),
        projectSubscriptions: all('SELECT project_id FROM project_subscriptions WHERE person_id = ?', actor.id)
          .map(follow => follow.project_id).filter(id => state.projects.some(project => project.id === id)),
        issueDrafts: draftSummaries(actor, state.teams.map(team => team.id)),
        deletedIssues: recentlyDeletedIssues(actor, state.teams),
        deletedProjects: recentlyDeletedProjects(actor),
        deletedInitiatives: recentlyDeletedInitiatives(actor),
        ...recurrenceSnapshot(actor, state.issues),
      });
    }
    if (method === 'GET' && path === '/api/events') return stream(req, res);
    if (path === '/api/notification-preferences') {
      if (method === 'GET') return json(res, 200, notificationPreferences(actor.id));
      if (method === 'PATCH') {
        const result = saveNotificationPreferences(actor, input);
        maintainInboxDelivery();
        publish({ people: [actor.id] });
        return json(res, 200, result);
      }
    }
    const triageCoverage = path.match(/^\/api\/triage\/([a-z0-9-]+)\/coverage$/);
    if (method === 'GET' && triageCoverage) return json(res, 200, triageCoverageOverview(actor, triageCoverage[1]));
    const routingSettings = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/triage-routing(\/preview)?$/);
    if (routingSettings) {
      const [, team, preview] = routingSettings;
      if (method === 'GET' && !preview) return json(res, 200, triageRouting(actor, team));
      if (method === 'POST' && preview) return json(res, 200, previewTriageRouting(actor, team, input));
      if (method === 'PATCH' && !preview) {
        const result = saveTriageRouting(actor, team, input);
        maintainTriageCoverage();
        return json(res, 200, result);
      }
    }
    const responseSettings = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/response-target$/);
    if (responseSettings) {
      const [, team] = responseSettings;
      if (method === 'GET') return json(res, 200, teamResponseRule(actor, team));
      if (method === 'PATCH') return json(res, 200, saveTeamResponseRule(actor, team, input));
    }
    if (method === 'GET' && path === '/api/customer-requests') return json(res, 200, listCustomerRequests(actor));
    const customerRequest = path.match(/^\/api\/customer-requests\/([0-9a-f-]{36})\/([0-9a-f-]{36})(?:\/(follow-up|messages|read))?$/);
    if (customerRequest) {
      const [, formId, requestId, section] = customerRequest;
      if (method === 'GET' && !section) return json(res, 200, readCustomerRequest(actor, formId, requestId));
      if (method === 'POST' && section === 'messages') return sendCustomerMessage(res, actor, { formId, id: requestId }, input);
      if (method === 'POST' && section === 'read') return json(res, 200, markCustomerConversationRead(actor, formId, requestId, input));
      if (method === 'PATCH' && section === 'follow-up') {
        const { teamId, version } = manageFollowupLink(actor, formId, requestId, input);
        publish({ teams: [teamId] });
        return json(res, 200, { version });
      }
      if (method === 'PATCH' && !section) {
        const { teamId, version } = setCustomerRequestLinks(actor, formId, requestId, input);
        publish({ teams: [teamId] });
        return json(res, 200, { version });
      }
    }
    const customerAccount = path.match(/^\/api\/customer-accounts\/([a-z0-9-]+)(?:\/([0-9a-f-]{36}))?$/);
    if (customerAccount && (method === 'POST' && !customerAccount[2] || method === 'PATCH' && customerAccount[2])) {
      const [, team, id] = customerAccount;
      const result = saveCustomerAccount(actor, team, id, input);
      publish({ teams: [team] });
      return json(res, id ? 200 : 201, result);
    }
    const intake = path.match(/^\/api\/intake\/([0-9a-f-]{36})$/);
    if (intake && method === 'GET') return json(res, 200, readIntakeForm(actor, intake[1]));
    if (intake && method === 'POST') {
      const { result, repeated } = submitForm(actor, intake[1], input, false);
      return json(res, repeated ? 200 : 201, result);
    }
    const intakeSettings = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/intake-forms(?:\/([0-9a-f-]{36}))?$/);
    if (intakeSettings) {
      const [, team, id] = intakeSettings;
      if (!id && method === 'GET') return json(res, 200, manageIntakeForms(actor, team));
      if (!id && method === 'POST' || id && method === 'PATCH') {
        const saved = saveIntakeForm(actor, team, id, input);
        publish({ teams: [team] });
        return json(res, id ? 200 : 201, saved);
      }
    }
    if (method === 'GET' && path === '/api/documents/search') return json(res, 200, searchDocuments(actor, url.searchParams.get('q')));
    if (method === 'POST' && path === '/api/documents/mentionable') return json(res, 200, newDocumentMentionable(actor, input));
    if (method === 'POST' && path === '/api/documents') {
      const item = createDocument(actor, input);
      publish({ people: documentAudience([item.id]) });
      return json(res, 201, item);
    }
    const documentRoute = path.match(/^\/api\/documents\/([0-9a-f-]{36})(?:\/(access|archive|deleted|history|move|visits|comments)(?:\/([0-9a-f-]+))?)?$/i);
    const documentReaction = path.match(/^\/api\/documents\/([0-9a-f-]{36})\/comments\/([0-9a-f-]{36})\/reaction$/i);
    if (documentReaction && method === 'PATCH') {
      const [, id, commentId] = documentReaction;
      const result = changeDocumentReaction(actor, id, commentId, input);
      if (result.updated) publish({ people: documentAudience([id]) });
      return json(res, 200, result);
    }
    if (documentRoute) {
      const [, id, section, detail] = documentRoute;
      if (method === 'GET') {
        if (!section) return json(res, 200, readDocument(actor, id));
        if (section === 'access' && !detail) return json(res, 200, documentAccess(actor, id));
        if (section === 'history') return json(res, 200, documentHistory(actor, id, detail === undefined ? undefined : Number(detail)));
      }
      if (section === 'visits' && !detail && method === 'POST') {
        visitDocument(actor, id);
        return json(res, 200, { visited: true });
      }
      let mutate;
      if (method === 'PATCH') {
        if (!section) mutate = () => saveDocument(actor, id, input);
        if (!detail && section === 'access') mutate = () => documentAccess(actor, id, input);
        if (!detail && section === 'history') mutate = () => restoreDocumentVersion(actor, id, input);
        if (!detail && section === 'move') mutate = () => moveDocument(actor, id, input);
        if (!detail && ['archive', 'deleted'].includes(section)) mutate = () => changeDocumentLifecycle(actor, id, section, input);
      }
      if (section === 'comments' && (!detail && method === 'POST' || detail && ['PATCH', 'DELETE'].includes(method))) {
        mutate = () => changeDocumentComment(actor, id, detail, input, method === 'DELETE');
      }
      if (mutate) {
        const affected = section === 'move' ? documentSubtree(id) : [id];
        const prior = documentAudience(affected);
        const result = mutate();
        publish({ people: [...new Set([...prior, ...documentAudience(affected)])] });
        return json(res, method === 'POST' ? 201 : 200, result);
      }
    }
    const issueRuleRoute = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/issue-rules(\/preview)?$/i);
    if (issueRuleRoute) {
      const [, teamId, preview] = issueRuleRoute;
      if (method === 'GET' && !preview) return json(res, 200, issueRules(actor, teamId));
      if (method === 'POST' && preview) return json(res, 200, previewIssueRules(actor, teamId, input));
      if (method === 'PATCH' && !preview) {
        const config = saveIssueRules(actor, teamId, input);
        publish({ people: [actor.id] });
        return json(res, 200, config);
      }
    }
    if (method === 'POST' && path === '/api/issue-recurrences/preview') {
      assert(actor.role !== 'guest', 'Only workspace members can manage recurring issues.', 403);
      const source = input.source_id ? findIssue(actor, input.source_id) : null;
      const count = source ? currentRecurrence(source.id)?.generated_count : 0;
      return json(res, 200, { dates: previewRecurrence(input.rule, Date.now(), count ?? 0) });
    }
    if (method === 'POST' && path === '/api/drafts') {
      const draft = createDraft(actor, input);
      publish({ people: [actor.id] });
      return json(res, 201, draft);
    }
    if (method === 'POST' && path === '/api/drafts/import') {
      const result = createDraft(actor, input, true);
      if (result.imported) publish({ people: [actor.id] });
      return json(res, 200, result);
    }
    const draftRoute = path.match(/^\/api\/drafts\/([a-f0-9-]+)$/i);
    if (draftRoute) {
      const [, id] = draftRoute;
      if (method === 'GET') return json(res, 200, readDraft(actor, id));
      if (method === 'PATCH') {
        const draft = updateDraft(actor, id, input);
        publish({ people: [actor.id] });
        return json(res, 200, draft);
      }
      if (method === 'DELETE') {
        removeDraft(actor, id, input.version);
        publish({ people: [actor.id] });
        return json(res, 200, { removed: true });
      }
    }
    const homeResource = path.match(/^\/api\/home(?:\/teams\/([a-z0-9-]+))?\/resources(?:\/([a-z0-9-]+))?$/i);
    if (homeResource) {
      const [, teamId = null, id] = homeResource;
      if (!id && method === 'POST' || id && ['PATCH', 'DELETE'].includes(method)) {
        const result = changeHomeResource(actor, teamId, input, id, method === 'DELETE');
        if (teamId) publish({ teams: [teamId] });
        else {
          const people = all("SELECT person_id AS id, role FROM workspace_members WHERE role <> 'guest'")
            .filter(member => (!result.issueTeam || canSeeTeam(member, result.issueTeam)) && (!result.projectId || canSeeProject(member, result.projectId)))
            .map(member => member.id);
          publish({ people });
        }
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (method === 'PATCH' && path === '/api/favorites') {
      const favorite = setFavorite(actor, input);
      if (favorite.changed) publish({ people: [actor.id] });
      return json(res, 200, { favorite: input.favorite, resource_id: favorite.id });
    }
    if (path.startsWith('/api/settings')) {
      assert(actor.role === 'owner', 'Workspace settings are available to the owner.', 403);
      if (method === 'GET' && path === '/api/settings') return json(res, 200, workspaceSettings());
      if (method === 'POST' && path === '/api/settings/invitations') {
        const invite = createInvitation(input);
        publish({ people: [actor.id] });
        return json(res, 201, invite);
      }
      const invitation = path.match(/^\/api\/settings\/invitations\/([a-z0-9-]+)$/i);
      const team = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)$/i);
      const triage = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/triage$/i);
      const rollover = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/rollover$/i);
      const workflow = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/workflow$/i);
      const estimates = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/estimates$/i);
      const status = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/statuses(?:\/([a-z0-9-]+))?$/i);
      const label = path.match(/^\/api\/settings\/labels(?:\/([a-z0-9-]+))?$/i);
      const template = path.match(/^\/api\/settings\/templates(?:\/([a-z0-9-]+))?$/i);
      const templateDefaults = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/template-defaults$/i);
      if (method === 'DELETE' && invitation) {
        revokeInvitation(invitation[1]);
        publish({ people: [actor.id] });
        return json(res, 200, { revoked: true });
      }
      if (method === 'PATCH' && team) {
        const people = updateTeamAccess(actor, team[1], input);
        publish({ people });
        maintainTriageCoverage();
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && triage) {
        configureTriage(actor, triage[1], input);
        publish({ teams: [triage[1]] });
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && rollover) {
        configureRollover(rollover[1], input);
        maintainCycles();
        publish({ teams: [rollover[1]] });
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && workflow) {
        setWorkflowDefault(workflow[1], input.default_status_id);
        publish({ teams: [workflow[1]] });
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && estimates) {
        configureEstimates(actor, estimates[1], input);
        publish({ teams: [estimates[1]] });
        return json(res, 200, { updated: true });
      }
      if (label && (method === 'POST' && !label[1] || method === 'PATCH' && label[1])) {
        const result = saveLabel(actor, input, label[1]);
        if (result.teamId) publish({ teams: [result.teamId] });
        else publish({ people: all('SELECT person_id FROM workspace_members').map(row => row.person_id) });
        return json(res, label[1] ? 200 : 201, { id: result.id });
      }
      if (template && (method === 'POST' && !template[1] || method === 'PATCH' && template[1])) {
        const result = saveIssueTemplate(actor, input, template[1]);
        if (result.teamId) publish({ teams: [result.teamId] });
        else publish({ people: all('SELECT person_id FROM workspace_members').map(row => row.person_id) });
        return json(res, template[1] ? 200 : 201, { id: result.id });
      }
      if (method === 'PATCH' && templateDefaults) {
        setIssueTemplateDefaults(actor, templateDefaults[1], input);
        publish({ teams: [templateDefaults[1]] });
        return json(res, 200, { updated: true });
      }
      if (status) {
        const [, teamId, id] = status;
        if (method === 'POST' && !id || method === 'PATCH' && id) {
          if (id && Object.hasOwn(input, 'direction')) {
            if (reorderWorkflowStatus(teamId, id, input.direction)) publish({ teams: [teamId] });
            return json(res, 200, { id });
          }
          const statusId = saveWorkflowStatus(teamId, input, id);
          publish({ teams: [teamId] });
          return json(res, id ? 200 : 201, { id: statusId });
        }
        if (method === 'DELETE' && id) {
          removeWorkflowStatus(actor, teamId, id, input.replacement_id);
          publish({ teams: [teamId] });
          return json(res, 200, { removed: true });
        }
      }
    }
    const issueRoute = path.match(/^\/api\/issues\/([a-z0-9-]+)(?:\/(activity|archive|deleted|triage|subscription|move|duplicate|recurrence|intake-answers))?$/i);
    if (method === 'GET' && issueRoute?.[2] === 'intake-answers') {
      const issue = findIssue(actor, issueRoute[1]);
      return json(res, 200, readIntakeAnswers(actor, issue.id));
    }
    const commentRoute = path.match(/^\/api\/issues\/([a-z0-9-]+)\/comments\/(\d+)(?:\/(history|reaction))?$/i);
    const relationRoute = path.match(/^\/api\/issues\/([a-z0-9-]+)\/relations(?:\/([a-z0-9-]+))?$/i);
    const viewRoute = path.match(/^\/api\/views\/([a-z0-9-]+)$/i);
    const planningRoute = path.match(/^\/api\/(projects|cycles)\/([a-z0-9-]+)$/i);
    const projectLifecycle = path.match(/^\/api\/projects\/([a-z0-9-]+)\/(archive|deleted)$/i);
    const cycleArchive = path.match(/^\/api\/cycles\/([a-z0-9-]+)\/archive$/i);
    const initiativeRoute = path.match(/^\/api\/initiatives(?:\/([a-z0-9-]+)(?:\/(projects|updates|archive|deleted|subscription|hierarchy|summary))?)?$/i);
    const initiativeResource = path.match(/^\/api\/initiatives\/([a-z0-9-]+)\/resources(?:\/([a-z0-9-]+))?$/i);
    const initiativeUpdateRoute = path.match(/^\/api\/initiatives\/([a-z0-9-]+)\/updates\/([a-z0-9-]+)$/i);
    const milestone = path.match(/^\/api\/projects\/([a-z0-9-]+)\/milestones(?:\/([a-z0-9-]+))?$/i);
    const projectUpdate = path.match(/^\/api\/projects\/([a-z0-9-]+)\/updates(?:\/([a-z0-9-]+))?$/i);
    const projectSubscription = path.match(/^\/api\/projects\/([a-z0-9-]+)\/subscription$/i);
    const projectCadence = path.match(/^\/api\/projects\/([a-z0-9-]+)\/update-reminders(?:\/(preview))?$/i);
    const projectResource = path.match(/^\/api\/projects\/([a-z0-9-]+)\/resources(?:\/([a-z0-9-]+))?$/i);
    const projectSchedule = path.match(/^\/api\/projects\/([a-z0-9-]+)\/schedule$/i);
    const projectDependency = path.match(/^\/api\/projects\/([a-z0-9-]+)\/dependencies\/([a-z0-9-]+)$/i);
    const inboxRoute = path.match(/^\/api\/inbox\/([a-z0-9-]+)$/i);
    if (projectSchedule && method === 'PATCH') {
      const id = projectSchedule[1];
      const updated = setProjectSchedule(actor, id, input);
      if (updated) publish({ teams: projectTeamIds(id) });
      return json(res, 200, { updated });
    }
    if (projectDependency && (method === 'PATCH' || method === 'DELETE')) {
      const [, blocking, blocked] = projectDependency;
      const updated = setProjectDependency(actor, blocking, blocked, method === 'PATCH');
      if (updated) {
        const people = all('SELECT person_id AS id, role FROM workspace_members')
          .filter(member => canSeeProject(member, blocking) && canSeeProject(member, blocked)).map(member => member.id);
        publish({ people });
      }
      return json(res, 200, { updated });
    }
    if (projectSubscription && method === 'PATCH') {
      const result = changeProjectSubscription(actor, projectSubscription[1], input.subscribed);
      publish({ people: [actor.id] });
      return json(res, 200, result);
    }
    if (projectCadence) {
      const [, id, preview] = projectCadence;
      if (preview && method === 'POST') return json(res, 200, previewProjectCadence(actor, id, input));
      if (!preview && method === 'GET') return json(res, 200, readProjectCadence(actor, id));
      if (!preview && method === 'PATCH') {
        const result = saveProjectCadence(actor, id, input);
        publish({ teams: projectTeamIds(id) });
        return json(res, 200, result);
      }
    }
    if (projectUpdate) {
      const [, projectId, id] = projectUpdate;
      if (id && method === 'DELETE') {
        publish({ teams: removeProjectUpdate(actor, projectId, id, input) });
        return json(res, 200, { removed: true });
      }
      if (!id && method === 'POST' || id && method === 'PATCH') {
        const result = saveProjectUpdate(actor, projectId, input, id);
        publish({ teams: result.teams });
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (projectResource) {
      const [, projectId, id] = projectResource;
      if (!id && method === 'POST' || id && ['PATCH', 'DELETE'].includes(method)) {
        const result = changeProjectResource(actor, projectId, input, id, method === 'DELETE');
        publish({ teams: result.teams });
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (milestone) {
      const [, projectId, id] = milestone;
      if (id && method === 'DELETE') {
        publish({ teams: removeMilestone(actor, projectId, id) });
        return json(res, 200, { removed: true });
      }
      if (!id && method === 'POST' || id && method === 'PATCH') {
        const result = saveMilestone(actor, projectId, input, id);
        publish({ teams: result.teams });
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (method === 'PATCH' && inboxRoute) {
      if (inboxRoute[1] === 'read-all') markInboxRead(actor);
      else if (inboxRoute[1] === 'bulk') updateNotifications(actor, input);
      else updateNotification(actor, inboxRoute[1], input);
      publish({ people: [actor.id] });
      return json(res, 200, { updated: true });
    }
    if (method === 'PATCH' && path === '/api/issues/bulk-move') {
      const { count, teams } = moveSelectedIssues(actor, input);
      publish({ teams });
      return json(res, 200, { count });
    }
    if (method === 'PATCH' && path === '/api/issues/bulk') {
      const { count, teamIds } = updateIssues(actor, input);
      publish({ teams: teamIds });
      return json(res, 200, { count });
    }
    if (method === 'POST' && path === '/api/issues') {
      const issue = createIssue(actor, input);
      publish({ teams: [issue.team_id], people: input.draft_id ? [actor.id] : [] });
      return json(res, 201, visibleIssue(actor, issue));
    }
    if (relationRoute) {
      const [, issueId, relationId] = relationRoute;
      if (!relationId && method === 'POST') {
        const { id, teams, changed } = addIssueRelation(actor, issueId, input);
        if (changed) publish({ teams, requireAllTeams: true });
        return json(res, changed ? 201 : 200, { id });
      }
      if (relationId && method === 'DELETE') {
        const teams = removeIssueRelation(actor, issueId, relationId);
        if (teams.length) publish({ teams, requireAllTeams: true });
        return json(res, 200, { removed: Boolean(teams.length) });
      }
    }
    if (method === 'PATCH' && issueRoute && (!issueRoute[2] || issueRoute[2] === 'archive')) {
      const edit = issueRoute[2] === 'archive' ? archiveIssue : editIssue;
      const issue = edit(actor, issueRoute[1], input);
      publish({ teams: [issue.team_id] });
      return json(res, 200, visibleIssue(actor, issue));
    }
    if (method === 'POST' && issueRoute?.[2] === 'activity') {
      const { issue, activityId } = comment(actor, issueRoute[1], input);
      publish({ teams: [issue.team_id] });
      return json(res, 201, { ...visibleIssue(actor, issue), activity_id: activityId });
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'deleted') {
      const issue = setIssueDeleted(actor, issueRoute[1], input);
      publish({ teams: [issue.team_id] });
      return json(res, 200, issue);
    }
    if (['PATCH', 'DELETE'].includes(method) && issueRoute?.[2] === 'recurrence') {
      const { source, schedule } = transaction(() => {
        const source = findIssue(actor, issueRoute[1]);
        const schedule = method === 'PATCH' ? saveRecurrence(actor, source, input) : removeRecurrence(actor, source, input.version);
        return { source, schedule };
      });
      publish({ teams: [source.team_id] });
      return json(res, 200, method === 'PATCH' ? schedule : { removed: true });
    }
    if (commentRoute) {
      const [, issueId, commentId, action] = commentRoute;
      if (action === 'history' && method === 'GET') return json(res, 200, commentHistory(actor, issueId, commentId));
      if (action === 'reaction' && method === 'PATCH') {
        const team = setCommentReaction(actor, issueId, commentId, input);
        publish({ teams: [team] });
        return json(res, 200, { active: input.active });
      }
      if (!action && (method === 'PATCH' || method === 'DELETE')) {
        const team = changeComment(actor, issueId, commentId, input, method);
        publish({ teams: [team] });
        return json(res, 200, { updated: true });
      }
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'triage') {
      const teams = reviewTriage(actor, issueRoute[1], input);
      publish({ teams });
      return json(res, 200, { updated: true });
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'duplicate') {
      const result = transaction(() => {
        const issue = activeIssue(actor, issueRoute[1]);
        assert(one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category !== 'triage', 'Review this issue in Triage.', 409);
        const teams = changeDuplicate(actor, issue, input);
        return { teams, issue: findIssue(actor, issue.id) };
      });
      publish({ teams: result.teams });
      return json(res, 200, visibleIssue(actor, result.issue));
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'move') {
      const result = moveIssue(actor, issueRoute[1], input);
      publish({ teams: [result.source, result.issue.team_id] });
      return json(res, 200, visibleIssue(actor, result.issue));
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'subscription') {
      setSubscription(actor, findIssue(actor, issueRoute[1]), input.subscribed);
      publish({ people: [actor.id] });
      return json(res, 200, { subscribed: input.subscribed });
    }
    if (method === 'POST' && path === '/api/projects') {
      const project = saveProject(actor, input);
      publish({ teams: input.team_ids });
      return json(res, 201, project);
    }
    if (method === 'PATCH' && projectLifecycle) {
      const [, id, action] = projectLifecycle;
      const project = changeProjectLifecycle(actor, id, action, input);
      publish({ teams: project.team_ids });
      return json(res, 200, project);
    }
    if (initiativeUpdateRoute && (method === 'PATCH' || method === 'DELETE')) {
      const [, id, key] = initiativeUpdateRoute;
      const result = changeInitiativeUpdate(actor, id, key, input, method === 'DELETE');
      publishInitiative(result.teamId);
      return json(res, 200, { update_key: key });
    }
    if (initiativeResource) {
      const [, initiativeId, id] = initiativeResource;
      if (!id && method === 'POST' || id && ['PATCH', 'DELETE'].includes(method)) {
        const result = changeInitiativeResource(actor, initiativeId, input, id, method === 'DELETE');
        publishInitiative(result.teamId);
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (initiativeRoute) {
      const [, id, section] = initiativeRoute;
      if (section === 'summary' && method === 'PATCH') {
        const result = saveInitiativeSummary(actor, id, input);
        publishInitiative(result.teamId);
        return json(res, 200, { summary: result.summary });
      }
      if (section === 'hierarchy' && method === 'PATCH') {
        const audience = changeInitiativeHierarchy(actor, id, input);
        for (const team of audience.includes(null) ? [null] : audience) publishInitiative(team);
        return json(res, 200, { updated: audience.length > 0 });
      }
      if (section === 'subscription' && method === 'PATCH') {
        const result = changeInitiativeSubscription(actor, id, input.subscribed);
        publish({ people: [actor.id] });
        return json(res, 200, result);
      }
      if ((section === 'archive' || section === 'deleted') && method === 'PATCH') {
        const item = changeInitiativeLifecycle(actor, id, section, input);
        publishInitiative(item.team_id);
        return json(res, 200, item);
      }
      if (!section && (!id && method === 'POST' || id && method === 'PATCH')) {
        const result = saveInitiative(actor, input, id);
        publishInitiative(result.teamId);
        return json(res, id ? 200 : 201, { id: result.id });
      }
      if (section === 'projects' && method === 'PATCH') {
        const result = transaction(() => writeInitiativeProjectLinks(actor, id, input));
        if (result.changed.length) publishInitiative(result.teamId, result.changed);
        return json(res, 200, { updated: Boolean(result.changed.length), ...(input.version === undefined ? {} : { version: result.version }) });
      }
      if (section === 'updates' && method === 'POST') {
        const result = postInitiativeUpdate(actor, id, input);
        publishInitiative(result.teamId);
        return json(res, 201, { id, update_key: result.key });
      }
    }
    if (method === 'POST' && path === '/api/cycles') {
      const cycle = saveCycle(actor, input);
      publish({ teams: [input.team_id] });
      return json(res, 201, cycle);
    }
    if (method === 'PATCH' && cycleArchive) {
      const cycle = changeCycleArchive(actor, cycleArchive[1], input);
      publish({ teams: [cycle.team_id] });
      return json(res, 200, cycle);
    }
    if (method === 'PATCH' && planningRoute) {
      const [, kind, id] = planningRoute;
      const project = kind === 'projects';
      const previous = project ? projectTeamIds(id) : [];
      const save = project ? saveProject : saveCycle;
      const result = save(actor, input, id);
      publish({ teams: project ? [...new Set([...previous, ...input.team_ids])] : [input.team_id] });
      return json(res, 200, result);
    }
    if (method === 'POST' && path === '/api/views') {
      const { after } = saveView(actor, input);
      publishSavedView(after);
      return json(res, 201, { id: after.id, version: after.version });
    }
    if (method === 'PATCH' && viewRoute) {
      const { before, after } = saveView(actor, input, viewRoute[1]);
      publishSavedView(before, after);
      return json(res, 200, { id: after.id, version: after.version });
    }
    if (method === 'DELETE' && viewRoute) {
      const removed = transaction(() => {
        const view = one('SELECT * FROM views WHERE id = ? AND owner_id = ?', viewRoute[1], actor.id);
        if (!view) return null;
        assert(input.version === undefined || input.version === view.version, 'This view changed. Reopen it before removing.', 409);
        run('DELETE FROM views WHERE id = ?', view.id);
        run("DELETE FROM favorites WHERE kind = 'view' AND resource_id = ?", view.id);
        return view;
      });
      if (removed) publishSavedView(removed);
      return json(res, 200, { removed: Boolean(removed) });
    }
    json(res, 404, { error: 'Not found.' });
  } catch (error) {
    if (!error.status) console.error(error);
    if (res.headersSent) return res.destroy();
    if (error.status === 413 && !req.complete) res.setHeader('Connection', 'close');
    json(res, error.status || 500, { error: error.status ? error.message : 'The workspace couldn’t complete the request.' });
  }
});

server.listen(Number(process.env.PORT || 4173), '127.0.0.1', () => {
  console.log(`Relay is running at http://127.0.0.1:${server.address().port}`);
});

function maintainCycles() {
  try {
    const teams = [...new Set([...generateCycles(), ...rollOverCycles()])];
    if (teams.length) publish({ teams });
  } catch (error) {
    console.error('Cycle maintenance failed', error);
  }
}

maintainCycles();
setInterval(maintainCycles, 60_000).unref();

function maintainDeletedRecords() {
  try {
    const teams = [...new Set([...purgeDeletedIssues(), ...purgeDeletedProjects()])];
    if (teams.length) publish({ teams });
    const initiativeTeams = purgeDeletedInitiatives();
    for (const team of initiativeTeams.includes(null) ? [null] : initiativeTeams) publishInitiative(team);
    purgeDeletedDocuments();
  } catch (error) {
    console.error('Retention maintenance failed', error);
  }
}

maintainDeletedRecords();
setInterval(maintainDeletedRecords, 60_000).unref();

export function maintainIssueRecurrences(time = Date.now()) {
  try {
    const teams = generateIssueOccurrences(insertIssue, time);
    if (teams.length) publish({ teams });
    return teams;
  } catch (error) {
    console.error('Issue recurrence maintenance failed', error);
    return [];
  }
}

maintainIssueRecurrences();
setInterval(maintainIssueRecurrences, 30_000).unref();

export function maintainIssueRules(time = Date.now()) {
  try {
    const teams = applyIssueRules(time);
    if (teams.length) publish({ teams });
    return teams;
  } catch (error) {
    console.error('Issue rules maintenance failed', error);
    return [];
  }
}

maintainIssueRules();
setInterval(maintainIssueRules, 5 * 60_000).unref();

function maintainResponseAlerts() {
  try {
    const people = applyRequestResponseAlerts();
    if (people.length) publish({ people });
  } catch (error) {
    console.error('Response alerts maintenance failed', error);
  }
}

maintainResponseAlerts();
setInterval(maintainResponseAlerts, 30_000).unref();

function maintainInboxDelivery() {
  try {
    const people = [...new Set([...applyProjectUpdateReminders(), ...releaseInboxNotices()])];
    if (people.length) publish({ people });
  } catch (error) {
    console.error('Inbox delivery maintenance failed', error);
  }
}

maintainInboxDelivery();
setInterval(maintainInboxDelivery, 30_000).unref();

function maintainTriageCoverage() {
  try {
    const teams = applyTriageHandoffs();
    if (teams.length) publish({ teams });
  } catch (error) {
    console.error('Triage coverage maintenance failed', error);
  }
}

maintainTriageCoverage();
setInterval(maintainTriageCoverage, 30_000).unref();
