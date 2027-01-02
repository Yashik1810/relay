import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { all, one, run, now, transaction } from './db.mjs';
import { reorderIssues } from './issue-ordering.mjs';
import { acceptInvitation, allowAuthentication, createInvitation, endSession, needsSetup, revokeInvitation, saveProfile, saveAppearance, accountSessions, revokeAccountSessions, recordSessionRequest, changePassword, saveWorkspaceIdentity, sessionActor, setupOwner, signIn, startSession, workspace } from './auth.mjs';
import { activeProjectInTeam, activeTeam, assignablePeople, requireActiveTeam, canAssign, canEditProject, canManageSavedView, canReadSavedView, canReadSharedViewFilters, canSeeProject, canSeeTeam, canSeeView, canSeeViewScope, canShareViewWithTeam, changeWorkspaceMemberAccess, changeWorkspaceMemberRole, eligibleProjectOwner, isTeamDefaultView, moveProjectView, moveSavedView, nextIssueTimestamp, projectLabelTeamIds, projectTeamIds, recordActivity, snapshot, updateTeamAccess, visibleIssue, workspaceSettings } from './workspace.mjs';
import { defaultProjectStatus, initiativeDirectorySettings, projectColorOptions, projectDependencyFilters, projectDirectorySettings, projectIconOptions, projectViewFilters, projectViewScope } from './public/planning-views.js';
import { changeProjectSubscription, documentNotifications, markInboxRead, issueSubscribers, manageIssueSubscription, notifyAssignment, notifyMentions, notifySubscribers, notifyThreadParticipants, projectCommentNotifications, projectNotifications, releaseInboxNotices, setSubscription, subscribeAutomatically, updateNotification, updateNotifications } from './notifications.mjs';
import { openProject, projectCommentSnapshot, projectDiscussion } from './project-comments.mjs';
import { notificationPreferences, saveNotificationPreferences } from './notification-preferences.mjs';
import { clearReviewConnectionRequest, requestReviewConnection, reviewSetup, setReviewNavigation } from './reviews.mjs';
import { insightsCsv, issueInsights } from './insights.mjs';
import { changeInsightDashboard, createInsightDashboard, insightDashboards, readInsightDashboard } from './insight-dashboards.mjs';
import { cycleCapacityReport, cycleForecastHistory, cycleReportCsv, runCycleMaintenance } from './cycle-reports.mjs';
import { workspaceAudit } from './workspace-audit.mjs';
import { connectRepository, disconnectRepository, githubSnapshot, syncRepositories } from './github.mjs';
import { clearResolution, commentQuote, reopenThread, resolveThread } from './comment-threads.mjs';
import { apiKeyActor, createApiKey, listApiKeys, revokeApiKey } from './api-keys.mjs';
import { setRecordAddress } from './api-records.mjs';
import { handlePublicApi } from './public-api.mjs';
import { deliverWebhooks, listWebhooks, removeWebhook, replaceWebhookSecret, requestActor, saveWebhook, testWebhook } from './webhooks.mjs';
import { automationSnapshot, removeAutomation, runAutomations, runOverdueAutomations, saveAutomation } from './automations.mjs';
import { importIssues, issuesCsv } from './issue-transfer.mjs';
import { releaseSnapshot, removeRelease, saveRelease, setReleaseIssues } from './releases.mjs';
import { changeTeamRetirement } from './team-retirement.mjs';
import { changeTeamDeletion, deletedTeams, purgeDeletedTeams } from './team-deletion.mjs';
import { changeTeamOwner, saveTeamIssueDefault, teamAdministration } from './team-administration.mjs';
import { createWorkspaceTeam, updateWorkspaceTeam } from './team-details.mjs';
import { saveCycleAvailability } from './cycle-availability.mjs';
import { configureTriage, intakeStatus, reviewTriage, triageStatus } from './triage.mjs';
import { applyTriageHandoffs, applyTriageRouting, previewTriageRouting, saveTriageRouting, trackCoverageAssignment, triageCoverageOverview, triageRouting } from './triage-routing.mjs';
import { activeCycleStatus, changeCycleArchive, changeProjectResource, configureRollover, hasRolledOver, inspectUpcomingCycleRemoval, moveMilestone, moveProjectResource, previewCycleSchedule, removeMilestone, removeProjectUpdate, removeUpcomingCycle, saveMilestone, saveProjectUpdate } from './planning.mjs';
import { assert, date, reactionEmoji, string } from './validation.mjs';
import { defaultIssueStatus, removeWorkflowStatus, reorderWorkflowStatus, saveWorkflowStatus, setWorkflowDefault } from './workflow.mjs';
import { moveTeamLabels, projectLabelChanges, saveLabel, saveProjectLabelGroup, updateProjectLabels, validateLabels, writeLabel } from './labels.mjs';
import { configureEstimates, estimateSettings, supportsEstimate } from './estimates.mjs';
import { issueTemplateInput, saveIssueTemplate, setIssueTemplateDefaults } from './templates.mjs';
import { issueResourceLimit, issueResourceValues, writeResourceLink } from './resource-links.mjs';
import { favoriteFolders, organizeFavorites, placeFavorite, saveFavoriteFolder } from './favorite-folders.mjs';
import { projectMilestoneNames, projectTemplateInput, saveProjectTemplate } from './project-templates.mjs';
import { projectStatus, projectStatusStartDate, replaceProjectStatus, saveProjectStatus } from './project-statuses.mjs';
import { canSeeInitiative, changeInitiativeHierarchy, changeInitiativeLifecycle, changeInitiativeResource, changeInitiativeUpdate, changeProjectInitiatives, postInitiativeUpdate, purgeDeletedInitiatives, recentlyDeletedInitiatives, saveInitiative, saveInitiativeSummary, writeInitiativeProjectLinks } from './initiatives.mjs';
import { changeInitiativeSubscription, initiativeSubscribers, initiativeNotifications } from './initiative-notifications.mjs';
import { followSavedView, notifySavedViewChange, savedViewNotifications } from './saved-view-notifications.mjs';
import { applyProjectSchedule, previewProjectSchedule, restoreProjectSchedule, setProjectDependency, setProjectSchedule } from './project-schedule.mjs';
import { changeHomeResource, homeLayouts, saveHomeLayout } from './home.mjs';
import { createDraft, draftForSubmission, draftSummaries, readDraft, removeDraft, retireDraft, updateDraft } from './drafts.mjs';
import { changeDuplicate } from './duplicates.mjs';
import { attachmentId } from './public/markdown-config.js';
import { issueDisplaySettings } from './public/issue-display.js';
import { customerRequestFilters } from './public/customer-fields.js';
import { filterFieldValues, filterSchemas, validFilterRules } from './public/issue-filters.js';
import { downloadAttachment, projectFileSnapshot, removeCommentAttachments, removeProjectFile, saveCommentAttachments, saveDescriptionAttachments, uploadAttachment } from './attachments.mjs';
import { issueRetention, purgeDeletedIssues, recentlyDeletedIssues } from './issue-retention.mjs';
import { currentRecurrence, generateIssueOccurrences, pauseSourceRecurrence, previewRecurrence, recurrenceSnapshot, removeRecurrence, saveRecurrence } from './recurrences.mjs';
import { applyHierarchyCompletion, applyIssueRules, issueRules, previewIssueRules, saveIssueRules } from './issue-rules.mjs';
import { changeProjectLifecycle, purgeDeletedProjects, recentlyDeletedProjects } from './project-lifecycle.mjs';
import { changeTeamParent } from './team-hierarchy.mjs';
import { applyProjectUpdateReminders, previewProjectCadence, projectReminderNotifications, readProjectCadence, saveProjectCadence } from './project-update-reminders.mjs';
import { allowPublicIntake, intakeFormDirectory, intakeIssueSources, manageIntakeForms, readIntakeAnswers, readIntakeForm, saveIntakeForm, submitIntakeForm } from './intake.mjs';
import { listCustomerRequests, manageFollowupLink, markCustomerConversationRead, postCustomerMessage, readCustomerRequest, readPublicFollowup, setCustomerRequestLinks } from './customer-requests.mjs';
import { changeCustomerNeed, customerNeedsCsv, customersCsv, customerSnapshot, mergeCustomers, saveCustomerAccount } from './customers.mjs';
import { applyRequestResponseAlerts, requestResponseAlerts, saveTeamResponseRule, teamResponseRule } from './request-sla.mjs';
import { canReadDocument, changeDocumentLifecycle, changeProjectDocumentLink, createDocument, documentAccess, documentDiscussion, documentHistory, documentSnapshot, documentSubtree, favoriteDocument, moveDocument, newDocumentMentionable, purgeDeletedDocuments, readDocument, restoreDocumentVersion, saveDocument, searchDocuments, visibleProjectDocumentLinks, visitDocument } from './documents.mjs';

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/accounts.js': ['accounts.js', 'text/javascript; charset=utf-8'],
  '/notification-events.js': ['notification-events.js', 'text/javascript; charset=utf-8'],
  '/estimation.js': ['estimation.js', 'text/javascript; charset=utf-8'],
  '/icons.js': ['icons.js', 'text/javascript; charset=utf-8'],
  '/issue-transfer.js': ['issue-transfer.js', 'text/javascript; charset=utf-8'],
  '/automations.js': ['automations.js', 'text/javascript; charset=utf-8'],
  '/text-comments.js': ['text-comments.js', 'text/javascript; charset=utf-8'],
  '/developer.js': ['developer.js', 'text/javascript; charset=utf-8'],
  '/github.js': ['github.js', 'text/javascript; charset=utf-8'],
  '/releases.js': ['releases.js', 'text/javascript; charset=utf-8'],
  '/initiatives.js': ['initiatives.js', 'text/javascript; charset=utf-8'],
  '/planning-views.js': ['planning-views.js', 'text/javascript; charset=utf-8'],
  '/issue-display.js': ['issue-display.js', 'text/javascript; charset=utf-8'],
  '/issue-filters.js': ['issue-filters.js', 'text/javascript; charset=utf-8'],
  '/filter-editor.js': ['filter-editor.js', 'text/javascript; charset=utf-8'],
  '/issue-touch-drag.js': ['issue-touch-drag.js', 'text/javascript; charset=utf-8'],
  '/markdown.js': ['markdown.js', 'text/javascript; charset=utf-8'],
  '/markdown-config.js': ['markdown-config.js', 'text/javascript; charset=utf-8'],
  '/editor.js': ['editor.js', 'text/javascript; charset=utf-8'],
  '/intake.js': ['intake.js', 'text/javascript; charset=utf-8'],
  '/customer-fields.js': ['customer-fields.js', 'text/javascript; charset=utf-8'],
  '/customers.js': ['customers.js', 'text/javascript; charset=utf-8'],
  '/customer-requests.js': ['customer-requests.js', 'text/javascript; charset=utf-8'],
  '/intake-config.js': ['intake-config.js', 'text/javascript; charset=utf-8'],
  '/documents.js': ['documents.js', 'text/javascript; charset=utf-8'],
  '/home-layout.js': ['home-layout.js', 'text/javascript; charset=utf-8'],
  '/search-query.js': ['search-query.js', 'text/javascript; charset=utf-8'],
  '/reviews.js': ['reviews.js', 'text/javascript; charset=utf-8'],
  '/insights.js': ['insights.js', 'text/javascript; charset=utf-8'],
  '/cycle-report.js': ['cycle-report.js', 'text/javascript; charset=utf-8'],
  '/cycle-progress.js': ['cycle-progress.js', 'text/javascript; charset=utf-8'],
  '/cycle-calendar.js': ['cycle-calendar.js', 'text/javascript; charset=utf-8'],
  '/settings-navigation.js': ['settings-navigation.js', 'text/javascript; charset=utf-8'],
  '/audit-events.js': ['audit-events.js', 'text/javascript; charset=utf-8'],
  '/audit-log.js': ['audit-log.js', 'text/javascript; charset=utf-8'],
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
  requireActiveTeam(issue.team_id);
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
  requireActiveTeam(team.id);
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
    completeIssueHierarchy(actor, [{ after: issue }]);
    if (input.recurrence != null) saveRecurrence(actor, issue, { rule: input.recurrence });
    if (saved) retireDraft(actor, saved.id, issue.id);
    return issue;
  });
}

function insertIssue(actor, draft, { submitter = actor, external = false, formId = null } = {}) {
  const resources = issueResourceValues(draft.resources === undefined ? [] : draft.resources);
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
  const parent = fields[issueFields.indexOf('parent_id')];
  run(`INSERT INTO issues(id, identifier, team_id, ${issueFields.join(', ')}, creator_id, created_at, updated_at, template_id, sub_issue_position)
    VALUES (${Array(8 + issueFields.length).fill('?').join(', ')})`, id, `${team.code}-${sequence}`, team.id, ...fields, submitter.id, timestamp, timestamp,
    draft.template_id ?? null, nextSubIssuePosition(parent));
  writeLabels(id, labels);
  for (const link of resources) writeResourceLink('issue', id, link);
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
  return runAutomations('created', issue, applyAutomation) ? findIssue(actor, id) : issue;
}

function changeIssueResource(actor, issueId, input, id, remove) {
  return transaction(() => {
    const issue = activeIssue(actor, issueId);
    const linkId = writeResourceLink('issue', issue.id, input, id, remove);
    run('UPDATE issues SET updated_at = ? WHERE id = ?', nextIssueTimestamp(issue), issue.id);
    recordActivity(issue.id, actor.id, remove ? 'removed an external link' : id ? 'edited an external link' : 'added an external link');
    return { id: linkId, teamId: issue.team_id };
  });
}

function issueMergePlan(actor, sourceId, targetId) {
  assert(actor.role !== 'guest', 'Only workspace members can merge issues.', 403);
  assert(typeof targetId === 'string', 'Choose a destination issue.');
  const source = activeIssue(actor, sourceId);
  const target = activeIssue(actor, targetId);
  assert(source.id !== target.id && source.team_id === target.team_id && !source.duplicate_of_id && !target.duplicate_of_id,
    'Choose another active issue in the same team. Both issues must be originals.', 409);
  assert([source, target].every(issue => one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category !== 'triage'), 'Review both issues in Triage before merging.', 409);
  const files = all(`WITH visible_files AS (
    SELECT issue_id, attachment_id FROM description_attachments
    UNION SELECT activity.issue_id, link.attachment_id FROM comment_attachments AS link
      JOIN activity ON activity.id = link.activity_id WHERE link.revision = 0 AND activity.deleted_at IS NULL
  ) SELECT file.id, file.name FROM visible_files AS source JOIN attachments AS file ON file.id = source.attachment_id
    WHERE source.issue_id = ? AND NOT EXISTS (SELECT 1 FROM visible_files WHERE issue_id = ? AND attachment_id = file.id)
    ORDER BY file.id`, source.id, target.id);
  const targetLinks = all('SELECT url FROM issue_resources WHERE issue_id = ?', target.id);
  const urls = new Set(targetLinks.map(link => link.url));
  const links = all('SELECT name, url FROM issue_resources WHERE issue_id = ? ORDER BY rowid', source.id).filter(link => !urls.has(link.url));
  assert(!links.length || targetLinks.length + links.length <= issueResourceLimit, 'Remove unused links from the destination before merging.', 409);
  const review = { source_version: source.updated_at, target_version: target.updated_at,
    files: files.map(({ id, name }) => ({ id, name })), links: links.map(({ name, url }) => ({ name, url })) };
  return { source, target, review };
}

function mergeIssues(actor, sourceId, input) {
  return transaction(() => {
    const { source, target, review } = issueMergePlan(actor, sourceId, input.target_id);
    assert(isDeepStrictEqual(input.review, review), 'The issues changed. Review the merge again.', 409);
    for (const link of review.links) writeResourceLink('issue', target.id, link);
    for (let offset = 0; offset < review.files.length; offset += 50) {
      const links = review.files.slice(offset, offset + 50).map((file, index) => `[Attachment ${offset + index + 1}](/api/attachments/${file.id})`);
      const body = `Attachments from ${source.identifier}\n\n${links.join('\n')}`;
      const activityId = recordActivity(target.id, actor.id, body, 'comment');
      saveCommentAttachments(actor, activityId, body);
    }
    run('UPDATE customer_needs SET issue_id = ? WHERE issue_id = ?', target.id, source.id);
    changeDuplicate(actor, source, { duplicate_of_id: target.id });
    recordActivity(target.id, actor.id, `merged ${source.identifier} into this issue`);
    run('UPDATE issues SET updated_at = ? WHERE id = ?', nextIssueTimestamp(target), target.id);
    return target;
  });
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
    if (!Object.hasOwn(input, 'manual_order')) {
      const updated = applyIssueEdit(actor, issue, input);
      completeIssueHierarchy(actor, [{ before: issue, after: updated }]);
      return findIssue(actor, issue.id);
    }
    const order = input.manual_order;
    assert(order && typeof order.anchor_id === 'string' && ['before', 'after'].includes(order.direction)
      && Object.hasOwn(input, 'if_updated_at'), 'Choose an adjacent issue and current card versions.');
    const anchor = activeIssue(actor, order.anchor_id);
    assert(anchor.id !== issue.id, 'Choose a different issue as an anchor.');
    assert(order.version === issue.manual_version && order.anchor_version === anchor.manual_version && order.anchor_updated_at === anchor.updated_at,
      'The issue order changed. Review the lane before trying again.', 409);
    const updated = applyIssueEdit(actor, issue, input);
    reorderIssues([issue], anchor, order.direction);
    completeIssueHierarchy(actor, [{ before: issue, after: updated }]);
    return findIssue(actor, issue.id);
  });
}

function reorderSelectedIssues(actor, input) {
  const { issues: supplied, anchor_id: anchorId, direction } = input;
  assert(Array.isArray(supplied) && supplied.length > 0 && supplied.length <= 500 && typeof anchorId === 'string'
    && ['before', 'after'].includes(direction), 'Choose up to 500 issues and an adjacent anchor.');
  return transaction(() => {
    const anchor = activeIssue(actor, anchorId);
    const issues = supplied.map(expected => {
      assert(typeof expected?.id === 'string', 'Choose current issues.');
      const issue = activeIssue(actor, expected.id);
      assert(issue.updated_at === expected.updated_at && issue.manual_version === expected.version,
        'One or more issues changed. Review the lane before trying again.', 409);
      return issue;
    });
    assert(new Set([anchor.id, ...issues.map(issue => issue.id)]).size === issues.length + 1, 'Select each issue and its anchor once.');
    assert(anchor.updated_at === input.anchor_updated_at && anchor.manual_version === input.anchor_version,
      'The anchor changed. Review the lane before trying again.', 409);
    reorderIssues(issues, anchor, direction);
    return { count: issues.length, teams: [...new Set(issues.map(issue => issue.team_id))] };
  });
}

function nextSubIssuePosition(parentId) {
  return parentId ? one('SELECT COALESCE(MAX(COALESCE(sub_issue_position, -rowid)) + 1, 0) AS position FROM issues WHERE parent_id = ?', parentId).position : null;
}

function reorderSubIssues(actor, parentId, { child_id: childId, direction, expected }) {
  assert(typeof childId === 'string' && ['earlier', 'later'].includes(direction)
    && Array.isArray(expected) && expected.every(id => typeof id === 'string'), 'Choose a sub-issue and its current order.');
  return transaction(() => {
    const parent = activeIssue(actor, parentId);
    const siblings = all(`SELECT id, team_id, COALESCE(sub_issue_position, -rowid) AS position FROM issues
      WHERE parent_id = ? AND archived_at IS NULL AND deleted_at IS NULL ORDER BY position, id`, parent.id)
      .filter(child => canSeeTeam(actor, child.team_id) && activeTeam(child.team_id));
    assert(isDeepStrictEqual(siblings.map(child => child.id), expected), 'The sub-issues changed. Review their order before trying again.', 409);
    const index = siblings.findIndex(child => child.id === childId);
    assert(index >= 0, 'Sub-issue not found.', 404);
    const child = siblings[index];
    const neighbor = siblings[index + (direction === 'earlier' ? -1 : 1)];
    if (!neighbor) return [];
    run('UPDATE issues SET sub_issue_position = ? WHERE id = ?', neighbor.position, child.id);
    run('UPDATE issues SET sub_issue_position = ? WHERE id = ?', child.position, neighbor.id);
    return [...new Set([parent.team_id, child.team_id, neighbor.team_id])];
  });
}

function completeIssueHierarchy(actor, transitions) {
  applyHierarchyCompletion(transitions, (issue, statusId) => applyIssueEdit(actor, issue, { status_id: statusId }, true));
  for (const { before, after } of transitions) {
    if (before && before.status_id !== after.status_id) runAutomations('status', one('SELECT * FROM issues WHERE id = ?', after.id), applyAutomation);
  }
}

// Writes with the workspace owner's access and is recorded as an automated change. It never starts another automation.
function applyAutomation(issueId, changes) {
  const issue = one('SELECT * FROM issues WHERE id = ?', issueId);
  const owner = one("SELECT person_id AS id, role FROM active_workspace_members WHERE role = 'owner'");
  const after = applyIssueEdit(owner, issue, changes, true, { id: 'issue-rules' });
  applyHierarchyCompletion([{ before: issue, after }], (related, statusId) => applyIssueEdit(owner, related, { status_id: statusId }, true));
}

// A pull request is an outside change, so status automations and sub-issue rules follow it.
function applyPullRequestStatus(issueId, statusId, reason) {
  const issue = one('SELECT * FROM issues WHERE id = ?', issueId);
  const owner = one("SELECT person_id AS id, role FROM active_workspace_members WHERE role = 'owner'");
  const after = applyIssueEdit(owner, issue, { status_id: statusId }, true, { id: 'issue-rules', reason });
  completeIssueHierarchy(owner, [{ before: issue, after }]);
}

function applyIssueEdit(actor, issue, input, automated = false, source = actor) {
  assert(!Object.hasOwn(input, 'team_id') || input.team_id === issue.team_id, 'Issue team changes are not supported.');
  const { fields } = issueValues(actor, input, issue);
  const changed = issueFields.filter((field, index) => issue[field] !== fields[index]);
  const previousLabels = Object.hasOwn(input, 'label_ids') ? all('SELECT label_id FROM issue_labels WHERE issue_id = ? ORDER BY label_id', issue.id).map(row => row.label_id) : [];
  const labels = Object.hasOwn(input, 'label_ids') ? validateLabels(input.label_ids, issue.team_id, previousLabels) : null;
  const labelsChanged = labels && JSON.stringify(previousLabels) !== JSON.stringify(labels);
  if (!changed.length && !labelsChanged) return issue;
  const subIssuePosition = changed.includes('parent_id') ? nextSubIssuePosition(fields[issueFields.indexOf('parent_id')]) : undefined;
  run(`UPDATE issues SET ${issueFields.map(field => `${field} = ?`).join(', ')}, triage_snoozed_until = NULL, updated_at = ? WHERE id = ?`, ...fields, nextIssueTimestamp(issue), issue.id);
  if (subIssuePosition !== undefined) run('UPDATE issues SET sub_issue_position = ? WHERE id = ?', subIssuePosition, issue.id);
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
    recordActivity(issue.id, automated ? 'issue-rules' : actor.id, `${automated ? 'automatically moved' : 'moved'} this issue to ${next.name}${source.reason ? ` ${source.reason}` : ''}`);
    if (['completed', 'canceled'].includes(next.category) && next.category !== one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category) {
      notifySubscribers(source, updated, next.category);
    }
  }
  const properties = changed.filter(field => field !== 'status_id').map(field => fieldNames[issueFields.indexOf(field)]);
  if (labelsChanged) properties.push('labels');
  if (properties.length) recordActivity(issue.id, source.id, `updated ${new Intl.ListFormat('en').format(properties)}`);
  if (reassigned) notifyAssignment(source, updated);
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
  requireActiveTeam(team.id);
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

function issueMoveProperties(actor, issue, team) {
  const current = one('SELECT name, category FROM statuses WHERE id = ?', issue.status_id);
  const stage = current.category === 'triage' ? triageStatus(team.id)?.id
    : ['completed', 'canceled'].includes(current.category) ? null : intakeStatus(actor, team.id, false);
  const mapped = one(`SELECT id, category FROM statuses WHERE team_id = ? AND category = ? AND category <> 'triage'
    ORDER BY (name = ?) DESC, position LIMIT 1`, team.id, current.category, current.name)
    || defaultIssueStatus(team.id);
  const status_id = stage || mapped.id;
  const project = issue.project_id && one('SELECT project_id FROM project_teams WHERE project_id = ? AND team_id = ?', issue.project_id, team.id) ? issue.project_id : null;
  const assignee = issue.assignee_id && canAssign(actor, team, issue.assignee_id) ? issue.assignee_id : null;
  const cycle = issue.cycle_id && one(`SELECT destination.id FROM cycles AS source JOIN cycles AS destination
    ON source.start_date = destination.start_date AND source.end_date = destination.end_date
    WHERE source.id = ? AND destination.team_id = ?`, issue.cycle_id, team.id);
  const cycleId = cycle && (!activeCycleStatus(mapped.category) || stage || !hasRolledOver(cycle.id)) ? cycle.id : null;
  const estimate = supportsEstimate(estimateSettings(team.id), issue.estimate) ? issue.estimate : null;
  return { status_id, project_id: project, milestone_id: project ? issue.milestone_id : null, assignee_id: assignee, cycle_id: cycleId, estimate };
}

function moveIssueToTeam(actor, issue, team, properties = issueMoveProperties(actor, issue, team)) {
  const { sequence } = one('UPDATE teams SET sequence = sequence + 1 WHERE id = ? RETURNING sequence', team.id);
  const issueId = issue.id === issue.identifier ? assignInternalId(issue) : issue.id;
  run('INSERT INTO issue_aliases VALUES (?, ?, ?)', issue.identifier, issueId, issue.team_id);
  run(`UPDATE issues SET identifier = ?, team_id = ?, status_id = ?, project_id = ?, milestone_id = ?,
    assignee_id = ?, cycle_id = ?, estimate = ?, triage_snoozed_until = NULL, updated_at = ? WHERE id = ?`,
  `${team.code}-${sequence}`, team.id, properties.status_id, properties.project_id, properties.milestone_id, properties.assignee_id,
  properties.cycle_id, properties.estimate, nextIssueTimestamp(issue), issueId);
  moveTeamLabels(issueId, team.id);
  pauseSourceRecurrence(issueId, 'The source issue moved to a different team.');
  recordActivity(issueId, actor.id, 'moved this issue to another team');
  if (issue.estimate !== properties.estimate) recordActivity(issueId, actor.id, 'cleared the estimate after a team move');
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
  run("UPDATE favorite_placements SET resource_id = ? WHERE kind = 'issue' AND resource_id = ?", id, issue.id);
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
  requireActiveTeam(issue.team_id);
  if (Boolean(issue.archived_at) === archived) return issue;
  const reopen = !archived && hasRolledOver(issue.cycle_id) && activeCycleStatus(one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category);
  run('UPDATE issues SET archived_at = ?, cycle_id = ?, updated_at = ? WHERE id = ?', archived ? now() : null, reopen ? null : issue.cycle_id, nextIssueTimestamp(issue), issue.id);
  if (!archived) clearInactiveAssignee(actor, issue);
  if (archived) pauseSourceRecurrence(issue.id, 'The source issue was archived.');
  recordActivity(issue.id, actor.id, archived ? 'archived this issue' : 'restored this issue');
  return findIssue(actor, issue.id);
}

function clearInactiveAssignee(actor, issue) {
  if (!issue.assignee_id || !one('SELECT 1 FROM workspace_members WHERE person_id = ? AND deactivated_at IS NOT NULL', issue.assignee_id)) return;
  run('UPDATE issues SET assignee_id = NULL WHERE id = ?', issue.id);
  recordActivity(issue.id, actor.id, 'cleared the inactive assignee');
}

function setIssueDeleted(actor, id, input) {
  assert(typeof input.deleted === 'boolean' && typeof input.if_updated_at === 'string', 'Choose an issue and its current version.');
  assert(actor.role !== 'guest', 'Only workspace members can delete or recover issues.', 403);
  return transaction(() => {
    const time = Date.now();
    const issue = issueDeletionCandidate(actor, id, input.if_updated_at, input.deleted, time);
    return applyIssueDeletion(actor, issue, input.deleted, time);
  });
}

function issueDeletionCandidate(actor, id, version, deleted, time) {
  const issue = findAccessibleIssue(actor, id, !deleted);
  assert(issue && (issue.deleted_at == null || issue.deleted_at + issueRetention > time), 'Issue not found.', 404);
  requireActiveTeam(issue.team_id);
  assert(issue.updated_at === version && (issue.deleted_at != null) !== deleted,
    'An issue changed. Refresh the selection before trying again.', 409);
  return issue;
}

function applyIssueDeletion(actor, issue, deleted, time) {
  const reopen = !deleted && !issue.archived_at && hasRolledOver(issue.cycle_id)
    && activeCycleStatus(one('SELECT category FROM statuses WHERE id = ?', issue.status_id).category);
  const updatedAt = nextIssueTimestamp(issue, time);
  run('UPDATE issues SET deleted_at = ?, cycle_id = ?, updated_at = ? WHERE id = ?',
    deleted ? time : null, reopen ? null : issue.cycle_id, updatedAt, issue.id);
  if (!deleted && !issue.archived_at) clearInactiveAssignee(actor, issue);
  if (deleted) pauseSourceRecurrence(issue.id, 'The source issue was deleted.');
  recordActivity(issue.id, actor.id, deleted ? 'deleted this issue' : 'recovered this issue');
  return { id: issue.id, identifier: issue.identifier, team_id: issue.team_id, archived_at: issue.archived_at, updated_at: updatedAt };
}

function setSelectedIssuesDeleted(actor, { issues, deleted }) {
  assert(actor.role !== 'guest', 'Only workspace members can delete or recover issues.', 403);
  assert(typeof deleted === 'boolean' && Array.isArray(issues) && issues.length && issues.length <= 500
    && issues.every(issue => typeof issue?.id === 'string' && typeof issue.updated_at === 'string'), 'Select up to 500 issues with their current versions.');
  return transaction(() => {
    const time = Date.now();
    const selected = issues.map(({ id, updated_at }) => issueDeletionCandidate(actor, id, updated_at, deleted, time));
    assert(new Set(selected.map(issue => issue.id)).size === selected.length, 'Select each issue once.');
    return selected.map(issue => applyIssueDeletion(actor, issue, deleted, time));
  });
}

function bulkIssueFields(actor, issues, value) {
  const fields = ['project_id', 'milestone_id', 'estimate', 'due_date', 'add_labels', 'remove_labels'];
  assert(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length
    && Object.keys(value).every(key => fields.includes(key)), 'Choose issue properties to update.');
  const { add_labels: add = [], remove_labels: remove = [], ...properties } = value;
  for (const key of ['project_id', 'milestone_id', 'due_date']) {
    assert(!Object.hasOwn(properties, key) || properties[key] === null || typeof properties[key] === 'string' && properties[key], 'Choose valid issue properties.');
  }
  assert(!Object.hasOwn(properties, 'estimate') || properties.estimate === null || Number.isInteger(properties.estimate), 'Choose a valid estimate.');
  assert([add, remove].every(labels => Array.isArray(labels) && labels.length <= 100 && labels.every(id => typeof id === 'string'))
    && add.every(id => !remove.includes(id)), 'Choose distinct labels to add and remove.');
  const teams = [...new Set(issues.map(issue => issue.team_id))];
  if (Object.hasOwn(properties, 'project_id')) {
    assert(properties.project_id === null || teams.every(team => activeProjectInTeam(properties.project_id, team)), 'Choose an active project that includes all selected teams.');
  }
  if (!properties.project_id && (Object.hasOwn(properties, 'project_id') || Object.hasOwn(properties, 'milestone_id'))) {
    assert(issues.every(issue => !issue.project_id || canSeeProject(actor, issue.project_id)), 'A selected issue has a project you can’t edit.');
  }
  if (properties.estimate !== null && Object.hasOwn(properties, 'estimate')) {
    assert(teams.every(team => supportsEstimate(estimateSettings(team), properties.estimate)), 'Choose an estimate available to all selected teams.');
  }
  for (const team of teams) validateLabels(add, team);
  if (remove.length) for (const id of remove) {
    const label = one('SELECT team_id FROM labels WHERE id = ?', id);
    assert(label && (!label.team_id || teams.includes(label.team_id)), 'Choose labels available to the selection.');
  }
  return issue => {
    if (!add.length && !remove.length) return properties;
    const current = all('SELECT label_id FROM issue_labels WHERE issue_id = ?', issue.id).map(row => row.label_id);
    return { ...properties, label_ids: [...current.filter(id => !remove.includes(id)), ...add] };
  };
}

function updateIssues(actor, { ids, property, value, versions }) {
  assert(Array.isArray(ids) && ids.length > 0 && ids.length <= 500 && ids.every(id => typeof id === 'string'), 'Select up to 500 issues.');
  assert(['status', 'priority', 'assignee_id', 'archived', 'cycle_id', 'properties'].includes(property), 'Choose a supported issue property.');
  return transaction(() => {
    const resolved = ids.map(id => (property === 'archived' ? findIssue : activeIssue)(actor, id));
    const selected = [...new Map(resolved.map(issue => [issue.id, issue])).values()];
    const issues = property === 'cycle_id' ? selected.filter(issue => issue.cycle_id !== value) : selected;
    if (property === 'cycle_id') assert(value === null || typeof value === 'string' && value.length > 0, 'Choose a cycle or clear the cycle assignment.');
    if (property === 'cycle_id' || property === 'properties') {
      assert(versions && typeof versions === 'object' && !Array.isArray(versions)
        && selected.every(issue => Object.hasOwn(versions, issue.id) && typeof versions[issue.id] === 'string'), 'Select current issue versions.');
      assert(issues.every(issue => versions[issue.id] === issue.updated_at), 'A selected issue changed. Refresh the selection before updating.', 409);
    }
    if (property === 'properties') {
      const changes = bulkIssueFields(actor, issues, value);
      const updated = issues.filter(issue => applyIssueEdit(actor, issue, changes(issue)).updated_at !== issue.updated_at);
      return { count: updated.length, teamIds: [...new Set(updated.map(issue => issue.team_id))] };
    }
    if (property === 'archived') assert(typeof value === 'boolean', 'Choose to archive or restore the selection.');
    const transitions = [];
    for (const issue of issues) {
      if (property === 'archived') {
        setArchived(actor, issue, value);
      } else if (property === 'status') {
        const status = typeof value === 'string' && one('SELECT id FROM statuses WHERE team_id = ? AND name = ?', issue.team_id, value);
        assert(status, `${issue.identifier} does not have that status.`);
        transitions.push({ before: issue, after: applyIssueEdit(actor, issue, { status_id: status.id }) });
      } else {
        applyIssueEdit(actor, issue, { [property]: value });
      }
    }
    if (transitions.length) completeIssueHierarchy(actor, transitions);
    return { count: issues.length, teamIds: [...new Set(issues.map(issue => issue.team_id))] };
  });
}

function comment(actor, id, input) {
  const body = string(input.body, 5_000, 'Comment');
  return transaction(() => {
    const issue = activeIssue(actor, id);
    const root = Object.hasOwn(input, 'reply_to_id') ? commentThread(issue, input.reply_to_id) : null;
    const { quote, before } = commentQuote(input, root);
    const activityId = recordActivity(issue.id, actor.id, body, 'comment');
    if (quote) run('UPDATE activity SET quote = ?, quote_before = ? WHERE id = ?', quote, before, activityId);
    if (root) {
      run('UPDATE activity SET reply_to_id = ? WHERE id = ?', root.id, activityId);
      reopenThread('activity', root);
    }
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

function setThreadResolved(actor, issueId, commentId, input) {
  return transaction(() => {
    const issue = activeIssue(actor, issueId);
    const entry = issueComment(issue, commentId, true);
    const root = commentThread(issue, entry.reply_to_id ?? entry.id);
    assert(!entry.reply_to_id || !entry.deleted_at, 'Comment not found.', 404);
    resolveThread('activity', actor, root, entry.reply_to_id && entry, input.resolved, now());
    return issue.team_id;
  });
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
      run('UPDATE activity SET quote = NULL, quote_before = NULL WHERE id = ?', entry.id);
      clearResolution('activity', entry.id);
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

function validProjectLead(actor, teamIds, lead) {
  return !lead || typeof lead === 'string' && teamIds.some(id => canAssign(actor, one('SELECT id, visibility FROM teams WHERE id = ?', id), lead));
}

function validateProjectLead(actor, teamIds, lead) {
  assert(validProjectLead(actor, teamIds, lead), 'Choose a lead who can access a project team.');
}

function validateProjectTeams(actor, teams, id) {
  assert(Array.isArray(teams) && teams.length && teams.every(id => typeof id === 'string' && canSeeTeam(actor, id)), 'Choose at least one accessible team.');
  const existing = id ? projectTeamIds(id) : [];
  assert(teams.some(activeTeam) && teams.every(team => existing.includes(team) || activeTeam(team)),
    'Choose an active team. Retired teams can keep their existing projects.', 409);
}

function projectTeamImpact(actor, id, teams, lead, labels) {
  const current = projectTeamIds(id);
  const add = [...new Set(teams)].filter(team => !current.includes(team)).sort();
  const remove = current.filter(team => !teams.includes(team)).sort();
  const issues = all('SELECT identifier, team_id, archived_at, deleted_at FROM issues WHERE project_id = ? ORDER BY identifier', id)
    .filter(issue => remove.includes(issue.team_id));
  const changes = projectLabelChanges(actor, id, teams, labels);
  const labelNames = ids => ids.map(key => one('SELECT name, team_id FROM project_labels WHERE id = ?', key))
    .filter(label => !label.team_id || canSeeTeam(actor, label.team_id)).map(label => label.name).sort();
  const members = all(`SELECT person_id AS id, role FROM active_workspace_members
    JOIN project_members USING (person_id) WHERE project_id = ? ORDER BY person_id`, id);
  const hasAccess = (member, scope) => scope.some(team => canSeeTeam(member, team));
  const owner = one('SELECT owner_id FROM projects WHERE id = ?', id).owner_id;
  return {
    add, remove, leadEligible: validProjectLead(actor, teams, lead), issueCount: issues.length,
    examples: issues.filter(issue => issue.deleted_at == null).slice(0, 8).map(issue => ({ identifier: issue.identifier, archived: Boolean(issue.archived_at) })),
    labelsAdded: labelNames(changes.add), labelsRemoved: labelNames(changes.remove),
    membersLosingAccess: members.filter(member => hasAccess(member, current) && !hasAccess(member, teams)).length,
    ownerNeedsReassignment: Boolean(owner && !eligibleProjectOwner(owner, teams)),
  };
}

function previewProjectTeams(actor, id, input) {
  return transaction(() => {
    assert(canEditProject(actor, id), 'Project not found or access is limited.', 404);
    assert(one('SELECT version FROM projects WHERE id = ?', id).version === input.version, 'This project changed. Reopen it before editing.', 409);
    validateProjectTeams(actor, input.team_ids, id);
    return projectTeamImpact(actor, id, input.team_ids, input.lead_id, input.label_ids);
  });
}

function saveProject(actor, input, id) {
  assert(actor.role !== 'guest', 'Project administration is available to members.', 403);
  return transaction(() => {
    if (!id) input = projectTemplateInput(actor, input);
    const name = string(input.name, 100, 'Name');
    const description = string(input.description ?? '', 5_000, 'Description', false);
    const summary = input.summary === undefined ? null : string(input.summary, 240, 'Summary', false);
    const teamIds = input.team_ids;
    const lead = input.lead_id || null;
    const status = projectStatus(input.status || defaultProjectStatus);
    const initiativeId = input.initiative_id;
    if (initiativeId !== undefined) assert(!id && typeof initiativeId === 'string' && initiativeId && Number.isInteger(input.initiative_version),
      'Choose an initiative and its current version.');
    const target = date(input.target_date ?? null, 'Target date');
    validateProjectTeams(actor, teamIds, id);
    validateProjectLead(actor, teamIds, lead);
    const milestones = id ? [] : projectMilestoneNames(input.milestones);
    const projectId = id || randomUUID();
    const current = id ? one('SELECT start_date, priority, version, status FROM projects WHERE id = ?', id) : null;
    if (id) assert(canEditProject(actor, id), 'Project not found or access is limited.', 404);
    assert(!id || !Object.hasOwn(input, 'version') || input.version === current.version, 'This project changed. Reopen it before editing.', 409);
    assert(status && (!status.archived_at || status.id === current?.status), 'Choose an available project status.');
    if (id && input.team_review) {
      const impact = projectTeamImpact(actor, id, teamIds, lead, input.label_ids);
      assert(isDeepStrictEqual(impact, input.team_review), 'Team transfer impact changed. Review the current changes before saving.', 409);
    }
    const requestedStart = Object.hasOwn(input, 'start_date') ? date(input.start_date, 'Start date') : current?.start_date;
    const start = projectStatusStartDate(requestedStart, status.category, target, now().slice(0, 10));
    const priority = input.priority ?? current?.priority ?? 0;
    assert(!start || !target || start <= target, 'The target date must be on or after the start date.');
    assert(Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid project priority.');
    if (id) {
      for (const team of projectTeamIds(id)) {
        if (teamIds.includes(team)) continue;
        const linked = one('SELECT identifier FROM issues WHERE project_id = ? AND team_id = ? LIMIT 1', id, team);
        assert(!linked, linked && `Remove this project from ${linked.identifier} and the team’s other linked issues before removing the team.`, 409);
        run('DELETE FROM project_teams WHERE project_id = ? AND team_id = ?', id, team);
      }
      run('UPDATE projects SET name = ?, description = ?, summary = COALESCE(?, summary), status = ?, lead_id = ?, target_date = ?, start_date = ?, priority = ?, updated_at = ?, version = version + 1 WHERE id = ?', name, description, summary, status.id, lead, target, start, priority, now(), id);
    } else {
      run('INSERT INTO projects(id, name, description, summary, status, lead_id, target_date, color, start_date, priority, updated_at, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', projectId, name, description, summary ?? '', status.id, lead, target, 'green', start, priority, now(), actor.id);
      milestones.forEach((milestone, position) => run('INSERT INTO milestones (id, project_id, name, description, position) VALUES (?, ?, ?, ?, ?)',
        randomUUID(), projectId, milestone, '', position));
    }
    for (const team of new Set(teamIds)) run('INSERT OR IGNORE INTO project_teams VALUES (?, ?)', projectId, team);
    updateProjectLabels(actor, projectId, teamIds, input.label_ids);
    if (initiativeId) writeInitiativeProjectLinks(actor, initiativeId, { link_ids: [projectId], unlink_ids: [], version: input.initiative_version });
    return { id: projectId };
  });
}

function changeProjectStatus(actor, id, { status, version }) {
  const { updated } = changeProjectProperties(actor, { projects: [{ id, version }], property: 'status', value: status });
  return { updated: updated > 0 };
}

function changeProjectDetail(actor, id, { property, value, version, new_label: draft }) {
  if (['status', 'priority'].includes(property)) return changeProjectProperties(actor, { projects: [{ id, version }], property, value });
  assert(['lead_id', 'start_date', 'target_date', 'description', 'summary', 'appearance', 'labels'].includes(property) && Number.isInteger(version), 'Choose a project property and the current project version.');
  return transaction(() => {
    assert(canEditProject(actor, id), 'Project not found or access is limited.', 404);
    const current = one('SELECT lead_id, start_date, target_date, description, summary, icon, color, version FROM projects WHERE id = ?', id);
    assert(current.version === version, 'This project changed. Reopen the editor before saving.', 409);
    const teams = projectTeamIds(id);
    if (property === 'labels') {
      assert(Array.isArray(value), 'Choose valid project labels.');
      let label;
      if (draft !== undefined) {
        assert(actor.role === 'owner', 'Project label creation is available to the workspace owner.', 403);
        assert(draft && typeof draft === 'object' && !Array.isArray(draft), 'Enter a project label.');
        const { name, color, group_id, team_id = null } = draft;
        assert(team_id === null || projectLabelTeamIds(teams).includes(team_id), 'Choose a linked or parent team for this project.');
        label = writeLabel(actor, { name, color, group_id, team_id }, undefined, true);
      }
      const updated = updateProjectLabels(actor, id, teams, label ? [...value, label.id] : value);
      if (updated) run('UPDATE projects SET updated_at = ?, version = version + 1 WHERE id = ?', now(), id);
      return { updated, teams, label };
    }
    if (property === 'appearance') {
      assert(value && typeof value.icon === 'string' && typeof value.color === 'string'
        && Object.hasOwn(projectIconOptions, value.icon) && Object.hasOwn(projectColorOptions, value.color), 'Choose a valid icon and color.');
      if (current.icon === value.icon && current.color === value.color) return { updated: 0, teams };
      run('UPDATE projects SET icon = ?, color = ?, updated_at = ?, version = version + 1 WHERE id = ?', value.icon, value.color, now(), id);
      return { updated: 1, teams };
    }
    let next;
    if (property === 'lead_id') {
      assert(value === null || typeof value === 'string', 'Choose a valid lead.');
      next = value || null;
      validateProjectLead(actor, teams, next);
    } else if (property === 'description') next = string(value, 5000, 'Description', false);
    else if (property === 'summary') next = string(value, 240, 'Summary', false);
    else {
      next = date(value, property === 'start_date' ? 'Start date' : 'Target date');
      const start = property === 'start_date' ? next : current.start_date;
      const target = property === 'target_date' ? next : current.target_date;
      assert(!start || !target || start <= target, 'The target date must be on or after the start date.');
    }
    if (current[property] === next) return { updated: 0, teams };
    run(`UPDATE projects SET ${property} = ?, updated_at = ?, version = version + 1 WHERE id = ?`, next, now(), id);
    return { updated: 1, teams };
  });
}

function saveProjectMembers(actor, id, { member_ids: members, version }) {
  assert(Array.isArray(members) && members.length <= 500 && members.every(person => typeof person === 'string') && Number.isInteger(version), 'Choose up to 500 project members and the current project version.');
  return transaction(() => {
    assert(canEditProject(actor, id), 'Project not found or access is limited.', 404);
    assert(one('SELECT version FROM projects WHERE id = ?', id).version === version, 'This project changed. Reopen the member picker before saving.', 409);
    const teams = projectTeamIds(id);
    const selected = new Set(members);
    for (const personId of selected) {
      const person = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', personId);
      assert(person && teams.some(team => canSeeTeam(person, team)), 'Choose members with access to a project team.');
    }
    const previous = new Set(all('SELECT person_id FROM project_members WHERE project_id = ?', id).map(row => row.person_id));
    const added = [...selected].filter(person => !previous.has(person));
    const removed = [...previous].filter(person => !selected.has(person));
    for (const person of removed) run('DELETE FROM project_members WHERE project_id = ? AND person_id = ?', id, person);
    for (const person of added) run('INSERT INTO project_members VALUES (?, ?)', id, person);
    const updated = Boolean(added.length || removed.length);
    if (updated) run('UPDATE projects SET updated_at = ?, version = version + 1 WHERE id = ?', now(), id);
    return { updated, teams };
  });
}

function projectOwnership(actor, id, input) {
  return transaction(() => {
    const project = one('SELECT owner_id, version FROM projects WHERE id = ?', id);
    assert(project && canEditProject(actor, id) && (actor.role === 'owner' || actor.id === project.owner_id), 'Project ownership is unavailable.', 404);
    const teams = projectTeamIds(id);
    if (!input) {
      const candidates = all(`SELECT person.id, person.name FROM active_workspace_members AS member
        JOIN people AS person ON person.id = member.person_id WHERE member.role <> 'guest' ORDER BY person.name COLLATE NOCASE, person.id`)
        .filter(person => eligibleProjectOwner(person.id, teams));
      return { owner_id: project.owner_id, version: project.version, candidates };
    }
    assert(project.version === input.version, 'This project changed. Reopen the ownership picker and try again.', 409);
    const owner = input.owner_id;
    assert(typeof owner === 'string' && eligibleProjectOwner(owner, teams), 'Choose a member with access to every project team.');
    if (owner === project.owner_id) return { updated: false, teams };
    run('UPDATE projects SET owner_id = ?, updated_at = ?, version = version + 1 WHERE id = ?', owner, now(), id);
    return { updated: true, teams };
  });
}

function changeProjectProperties(actor, { projects, property, value }) {
  assert(Array.isArray(projects) && projects.length > 0 && projects.length <= 500
    && projects.every(item => typeof item?.id === 'string' && Number.isInteger(item.version))
    && new Set(projects.map(item => item.id)).size === projects.length, 'Choose up to 500 distinct projects and their current versions.');
  return transaction(() => {
    const status = property === 'status' ? projectStatus(value) : null;
    assert(property === 'status' ? status : property === 'priority' && Number.isInteger(value) && value >= 0 && value <= 4,
      'Choose a valid project status or priority.');
    const timestamp = now();
    const teams = new Set();
    let updated = 0;
    for (const { id, version } of projects) {
      assert(canEditProject(actor, id), 'Project not found or access is limited.', 404);
      const project = one('SELECT status, priority, start_date, target_date, version FROM projects WHERE id = ?', id);
      assert(version === project.version, 'A project changed. Refresh the projects before applying changes.', 409);
      if (value === project[property]) continue;
      if (property === 'status') {
        assert(!status.archived_at, 'Choose an available project status.');
        const start = projectStatusStartDate(project.start_date, status.category, project.target_date, timestamp.slice(0, 10));
        run('UPDATE projects SET status = ?, start_date = ?, updated_at = ?, version = version + 1 WHERE id = ?', value, start, timestamp, id);
      } else run('UPDATE projects SET priority = ?, updated_at = ?, version = version + 1 WHERE id = ?', value, timestamp, id);
      updated += 1;
      for (const team of projectTeamIds(id)) teams.add(team);
    }
    return { updated, teams: [...teams] };
  });
}

function saveCycle(actor, input, id) {
  assert(actor.role !== 'guest', 'Cycle administration is available to members.', 403);
  const name = string(input.name, 100, 'Name');
  const team = String(input.team_id ?? '');
  const start = date(input.start_date ?? null, 'Start date');
  const end = date(input.end_date ?? null, 'End date');
  assert(canSeeTeam(actor, team), 'Choose an accessible team.');
  requireActiveTeam(team);
  assert(start && end && start <= end, 'Choose a valid date range.');
  return transaction(() => {
    if (id) {
      const cycle = one('SELECT team_id, start_date, end_date, archived_at, version FROM cycles WHERE id = ?', id);
      assert(cycle && canSeeTeam(actor, cycle.team_id), 'Cycle not found.', 404);
      assert(cycle.team_id === team, 'Choose the existing team for this cycle.');
      assert(!cycle.archived_at, 'Restore this cycle before editing it.', 409);
      assert(!Object.hasOwn(input, 'version') || input.version === cycle.version, 'This cycle changed. Reopen it before editing.', 409);
      const hasFinalReport = one('SELECT cycle_id FROM cycle_report_snapshots WHERE cycle_id = ? AND closed = 1', id);
      assert(!(hasRolledOver(id) || hasFinalReport) || cycle.start_date === start && cycle.end_date === end, 'Dates are fixed after a cycle is recorded.', 409);
    }
    const cycleId = id || randomUUID();
    assert(!one('SELECT id FROM cycles WHERE id <> ? AND team_id = ? AND start_date <= ? AND end_date >= ?', cycleId, team, end, start), 'This cycle overlaps an existing cycle for the team.', 409);
    if (id) run('UPDATE cycles SET name = ?, start_date = ?, end_date = ?, updated_at = ?, version = version + 1 WHERE id = ?', name, start, end, now(), id);
    else run('INSERT INTO cycles(id, team_id, name, start_date, end_date, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      cycleId, team, name, start, end, now());
    return { id: cycleId };
  });
}

function issueViewConfig(actor, { scope, layout, tab, filters, display, attached }) {
  const tabs = ['all', 'active', 'backlog', 'assigned', 'created', 'subscribed'];
  if (scope === 'mine') tabs.push('activity');
  assert(canSeeViewScope(actor, scope) && ['list', 'board'].includes(layout) && tabs.includes(tab), 'Invalid view settings.');
  assert(filters && typeof filters === 'object' && !Array.isArray(filters), 'Invalid filters.');
  const allowed = ['query', 'querySyntax', 'status', 'priority', 'assignee', 'label', 'project', 'projectLabel', 'projectTeam', 'milestone', 'cycle', 'due', 'dependency', 'estimate', 'template', 'customer', 'customerRequest', 'sort', 'sortDirection', 'group', 'swimlane'];
  const { rules, ...fields } = filters;
  assert(Object.entries(fields).every(([key, value]) => allowed.includes(key) && typeof value === 'string' && value.length <= 160), 'Invalid filter values.');
  assert(rules === undefined || validFilterRules(rules), 'Choose valid filter conditions.');
  const groups = ['status', 'assignee', 'priority', 'team', 'project', 'cycle', 'none'];
  if (scope.startsWith('projects/')) groups.push('milestone');
  assert(!filters.group || groups.includes(filters.group), 'Choose a valid grouping.');
  assert(!filters.swimlane || groups.filter(group => group !== 'none').includes(filters.swimlane), 'Choose a valid swimlane grouping.');
  assert(!filters.sortDirection || filters.sortDirection === 'reverse', 'Choose a valid sort direction.');
  assert(!filters.querySyntax || filters.querySyntax === 'operators', 'Choose a valid query mode.');
  assert(!filters.dependency || ['blocked', 'blocking'].includes(filters.dependency), 'Choose a valid dependency filter.');
  assert(!filters.estimate || /^(?:none|[0-9]|[1-5][0-9]|6[0-4])$/.test(filters.estimate), 'Choose a valid estimate filter.');
  assert(!filters.customerRequest || customerRequestFilters.some(({ id }) => id === filters.customerRequest), 'Choose a valid customer request filter.');
  assert(attached === undefined || attached === false || attached === true && scope.startsWith('projects/'), 'Attach the view to a project.');
  assert(!filters.projectTeam || scope.startsWith('projects/'), 'Choose a team for a project issue view.');
  const settings = issueDisplaySettings(display);
  assert(display === undefined || isDeepStrictEqual(display, settings), 'Invalid issue display settings.');
  const config = { scope, layout, tab, filters, ...(display === undefined ? {} : { display: settings }), ...(attached === true ? { attached } : {}) };
  assert(canSeeView(actor, config), 'Saved view is unavailable.', 404);
  return config;
}

function planningViewConfig(actor, { scope, display, filters }) {
  const projects = projectViewScope(scope);
  assert(filters && typeof filters === 'object' && !Array.isArray(filters), 'Invalid filters.');
  const allowed = projects ? projectViewFilters : ['team', 'owner', 'priority', 'health', 'favorite', 'label'];
  const { rules, ...fields } = filters;
  assert(Object.entries(fields).every(([key, value]) => allowed.includes(key) && typeof value === 'string' && value.length <= 128), 'Invalid view filters.');
  assert(rules === undefined || validFilterRules(rules, filterSchemas[projects ? 'project' : 'initiative']), 'Choose valid filter conditions.');
  assert(!projects || filterFieldValues(filters, 'status').every(status => projectStatus(status)), 'Choose a valid status.');
  assert(!filters.priority || /^[0-4]$/.test(filters.priority), 'Choose a valid priority.');
  assert(!filters.health || ['none', 'on_track', 'at_risk', 'off_track'].includes(filters.health), 'Choose valid health.');
  assert(!filters.favorite || filters.favorite === 'yes', 'Choose a valid favorites filter.');
  assert(!filters.dependency || projectDependencyFilters.some(({ id }) => id === filters.dependency), 'Choose a valid project dependency filter.');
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
    assert(!id || before && canReadSavedView(actor, before) && canManageSavedView(actor, before), 'View not found.', 404);
    assert(!before || input.version === undefined || input.version === before.version, 'This view changed. Reopen it before saving.', 409);
    const name = string(input.name ?? before?.name, 60, 'Name');
    const source = Object.hasOwn(input, 'config') ? input.config ?? {} : before ? JSON.parse(before.config) : {};
    const config = source.scope === 'initiatives' || projectViewScope(source.scope) ? planningViewConfig(actor, source) : issueViewConfig(actor, source);
    if (config.attached) assert(canEditProject(actor, config.scope.split('/')[1]) && canReadSharedViewFilters(actor, config),
      'Choose an editable project and accessible filters.', 403);
    const visibility = Object.hasOwn(input, 'visibility') ? input.visibility : before?.visibility ?? 'private';
    const teamId = visibility === 'team' ? input.share_team_id ?? before?.share_team_id : null;
    assert(['private', 'workspace', 'team'].includes(visibility), 'Choose a view visibility.');
    assert(!config.attached || visibility === 'private', 'Attached views use access to the project.');
    assert(visibility === 'private' || actor.role !== 'guest', 'Only workspace members can share views.', 403);
    assert(visibility !== 'team' || typeof teamId === 'string' && canShareViewWithTeam(actor, teamId), 'Choose a team you belong to.', 403);
    assert(visibility === 'private' || canReadSharedViewFilters(actor, config), 'Choose accessible resources before sharing this view.', 404);
    const viewId = id || randomUUID();
    if (before) {
      const previous = JSON.parse(before.config);
      const position = config.attached && previous.attached && config.scope === previous.scope ? before.project_position : null;
      run('UPDATE views SET name = ?, config = ?, visibility = ?, share_team_id = ?, project_position = ?, version = version + 1 WHERE id = ?',
        name, JSON.stringify(config), visibility, teamId, position, viewId);
    }
    else run('INSERT INTO views(id, name, config, owner_id, visibility, share_team_id) VALUES (?, ?, ?, ?, ?, ?)',
      viewId, name, JSON.stringify(config), actor.id, visibility, teamId);
    const after = { id: viewId, owner_id: actor.id, visibility, share_team_id: teamId, config, version: (before?.version || 0) + 1 };
    if (before) {
      for (const { team_id } of all('SELECT team_id FROM team_issue_defaults WHERE view_id = ?', viewId)) {
        if (!isTeamDefaultView(after, team_id)) run('UPDATE team_issue_defaults SET view_id = NULL, version = version + 1 WHERE team_id = ?', team_id);
      }
      const renamed = name !== before.name;
      const settingsChanged = !isDeepStrictEqual(config, JSON.parse(before.config));
      if (renamed || settingsChanged) {
        const reason = renamed && settingsChanged ? 'name_and_settings' : renamed ? 'name' : 'settings';
        notifySavedViewChange(before, after, reason);
      }
    }
    return { before, after };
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

function publishToWorkspaceMembers(teamId, projectIds) {
  const recipients = all("SELECT person_id AS id, role FROM active_workspace_members WHERE role <> 'guest'")
    .filter(actor => (!teamId || canSeeTeam(actor, teamId)) && (!projectIds || projectIds.some(id => canSeeProject(actor, id))));
  publish({ people: recipients.map(actor => actor.id) });
}

function publishSavedView(...versions) {
  const views = versions.filter(Boolean);
  const recipients = all('SELECT person_id AS id, role FROM active_workspace_members')
    .filter(actor => views.some(view => actor.id === view.owner_id || canReadSavedView(actor, view)));
  publish({ people: recipients.map(actor => actor.id) });
}

function documentAudience(ids) {
  return all('SELECT person_id AS id, role FROM active_workspace_members')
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
      FROM accounts AS account JOIN active_workspace_members AS member ON member.person_id = account.person_id
      WHERE account.email = ?`, email),
    mutations: {
      create: (actor, input) => requestActor.run(actor, () => publishIssue(createIssue(actor, input))),
      update: (actor, id, input) => requestActor.run(actor, () => publishIssue(editIssue(actor, id, input))),
      archive: (actor, id, input) => requestActor.run(actor, () => publishIssue(archiveIssue(actor, id, input))),
      comment: (actor, id, input) => requestActor.run(actor, () => publishIssue(comment(actor, id, input).issue)),
    },
  });
}

const publicIssues = {
  find: findIssue, active: activeIssue, create: createIssue, update: editIssue, archive: archiveIssue, remove: setIssueDeleted, comment,
};

async function answerPublicApi(req, res, url) {
  const key = apiKeyActor(req);
  requestActor.getStore().id = key.actor.id;
  const input = ['POST', 'PATCH'].includes(req.method) ? await jsonBody(req) : {};
  const { status = 200, body, teams = [] } = handlePublicApi(key, req.method, url.pathname, url.searchParams, input, publicIssues);
  if (teams.length && req.method !== 'GET') publish({ teams });
  json(res, status, body);
}

const server = createServer((req, res) => requestActor.run({ id: null }, () => answer(req, res)));

async function answer(req, res) {
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const host = req.headers.host || '';
    assert(/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host), 'Use localhost to access this workspace.', 403);
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    if (handleOAuthMcp && await handleOAuthMcp(req, res, path)) return;
    if (path.startsWith('/api/v1/')) return await answerPublicApi(req, res, url);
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
    const projectFile = path.match(/^\/api\/projects\/([a-z0-9-]+)\/files(?:\/([0-9a-f-]{36}))?$/i);
    if (method === 'POST' && (path === '/api/attachments' || projectFile && !projectFile[2])) {
      const actor = sessionActor(req);
      assert(actor, 'Sign in to upload files.', 401);
      const item = await uploadAttachment(actor, req, projectFile?.[1]);
      if (projectFile) publish({ teams: projectTeamIds(projectFile[1]) });
      return json(res, 201, item);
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
    const input = ['POST', 'PATCH', 'DELETE'].includes(method) ? await jsonBody(req, path === '/api/issues/import' ? 4 * 1024 * 1024 : /^\/api\/documents(?:\/[0-9a-f-]{36})?$/.test(path) ? 256 * 1024 : undefined) : null;
    if (method === 'POST' && ['/api/setup', '/api/sign-in', '/api/invitations/accept'].includes(path)) {
      allowAuthentication(req.socket.remoteAddress);
      const authorize = path === '/api/setup' ? setupOwner : path === '/api/sign-in' ? signIn : acceptInvitation;
      const person = await authorize(input);
      startSession(req, res, person);
      if (path === '/api/invitations/accept') {
        const owner = one("SELECT person_id FROM active_workspace_members WHERE role = 'owner'");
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
    requestActor.getStore().id = actor.id;
    recordSessionRequest(req);
    const fileId = attachmentId(path);
    if (fileId && ['GET', 'HEAD'].includes(method)) {
      return downloadAttachment(actor, fileId, req, res, url.searchParams.has('download'));
    }
    if (projectFile?.[2] && method === 'DELETE') {
      removeProjectFile(actor, projectFile[1], projectFile[2]);
      publish({ teams: projectTeamIds(projectFile[1]) });
      return json(res, 200, { removed: true });
    }
    if (method === 'GET' && path === '/api/workspace') {
      const { documents, deletedDocuments, documentFavorites } = documentSnapshot(actor);
      const state = snapshot(actor, documents);
      return json(res, 200, {
        ...state,
        intakeForms: intakeFormDirectory(state.teams),
        intakeSources: intakeIssueSources(actor, state.issues),
        homeLayouts: homeLayouts(state.teams),
        reviewSetup: reviewSetup(actor),
        releases: releaseSnapshot(state.teams, state.issues),
        ...automationSnapshot(actor, state.teams),
        ...githubSnapshot(actor, state.issues),
        insightDashboards: insightDashboards(actor, state.teams),
        cycleForecastHistory: actor.role === 'guest' ? [] : cycleForecastHistory(state.cycles),
        documents, deletedDocuments, projectDocumentLinks: visibleProjectDocumentLinks(state.projects, documents), projectFiles: projectFileSnapshot(state.projects),
        favorites: organizeFavorites(actor, [...state.favorites, ...documentFavorites]), favoriteFolders: favoriteFolders(actor),
        inbox: [...state.inbox, ...documentNotifications(actor), ...requestResponseAlerts(actor), ...projectNotifications(actor), ...projectCommentNotifications(actor),
          ...projectReminderNotifications(actor), ...initiativeNotifications(actor), ...savedViewNotifications(actor)].sort((a, b) => b.updated_at - a.updated_at),
        projectSubscriptions: all('SELECT project_id FROM project_subscriptions WHERE person_id = ?', actor.id)
          .map(follow => follow.project_id).filter(id => state.projects.some(project => project.id === id)),
        ...projectCommentSnapshot(state.projects),
        ...customerSnapshot(actor, state.issues, state.projects),
        issueDrafts: draftSummaries(actor, state.teams.map(team => team.id)),
        deletedIssues: recentlyDeletedIssues(actor, state.teams),
        deletedProjects: recentlyDeletedProjects(actor),
        deletedInitiatives: recentlyDeletedInitiatives(actor),
        ...recurrenceSnapshot(actor, state.issues),
      });
    }
    if (method === 'GET' && path === '/api/events') return stream(req, res);
    const cycleAvailability = path.match(/^\/api\/cycles\/([a-z0-9-]+)\/availability\/([a-z0-9-]+)$/i);
    if (method === 'PATCH' && cycleAvailability) {
      const [, cycleId, personId] = cycleAvailability;
      const result = saveCycleAvailability(actor, cycleId, personId, input);
      publish({ teams: [result.teamId] });
      return json(res, 200, { version: result.version });
    }
    if (method === 'GET' && (path === '/api/insights/capacity' || path === '/api/insights/capacity/export')) {
      const report = cycleCapacityReport(actor, url.searchParams.get('cycle'), url.searchParams.get('unit'));
      if (path === '/api/insights/capacity') return json(res, 200, report);
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="relay-cycle-capacity.csv"', 'Cache-Control': 'no-store' });
      return res.end(cycleReportCsv(report));
    }
    if (method === 'POST' && path === '/api/insights/dashboards') {
      const dashboard = createInsightDashboard(actor, input);
      if (dashboard.visibility === 'shared') publishToWorkspaceMembers(dashboard.team_id);
      else publish({ people: [actor.id] });
      return json(res, 201, dashboard);
    }
    const insightDashboard = path.match(/^\/api\/insights\/dashboards\/([0-9a-f-]{36})$/);
    if (insightDashboard) {
      const [, id] = insightDashboard;
      if (method === 'GET') return json(res, 200, readInsightDashboard(actor, id));
      if (method === 'PATCH' || method === 'DELETE') {
        const dashboard = changeInsightDashboard(actor, id, input, method === 'DELETE');
        if (dashboard.visibility === 'shared') publishToWorkspaceMembers(dashboard.team_id);
        else publish({ people: [actor.id] });
        return json(res, 200, dashboard);
      }
    }
    if (method === 'GET' && (path === '/api/insights' || path === '/api/insights/export')) {
      const report = issueInsights(actor, url.searchParams);
      if (path === '/api/insights') return json(res, 200, report);
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="relay-insights.csv"', 'Cache-Control': 'no-store' });
      return res.end(insightsCsv(report));
    }
    if (path === '/api/issues/export' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="relay-issues.csv"', 'Cache-Control': 'no-store' });
      return res.end(issuesCsv(snapshot(actor)));
    }
    if (path === '/api/issues/import' && method === 'POST') {
      const result = importIssues(actor, input, {
        people: team => assignablePeople(one('SELECT * FROM teams WHERE id = ?', team)).map(id => one('SELECT id, name FROM people WHERE id = ?', id)),
        check: values => { issueValues(actor, values); validateLabels(values.label_ids, values.team_id); },
        insert: values => insertIssue(actor, values),
      });
      if (result.imported && !result.repeated) publish({ teams: [input.team_id] });
      return json(res, 200, result);
    }
    const automationRoute = path.match(/^\/api\/automations(?:\/([0-9a-f-]{36}))?$/);
    if (automationRoute && (automationRoute[1] ? ['PATCH', 'DELETE'] : ['POST']).includes(method)) {
      const [, id] = automationRoute;
      const result = method === 'DELETE' ? removeAutomation(actor, id, input) : saveAutomation(actor, input, id);
      publish({ teams: [result.teamId] });
      return json(res, id ? 200 : 201, { id: result.id });
    }
    if (path === '/api/api-keys' && method === 'GET') return json(res, 200, listApiKeys(actor));
    if (path === '/api/api-keys' && method === 'POST') return json(res, 201, createApiKey(actor, input));
    const apiKeyRoute = path.match(/^\/api\/api-keys\/([0-9a-f-]{36})$/);
    if (apiKeyRoute && method === 'DELETE') return json(res, 200, revokeApiKey(actor, apiKeyRoute[1]));
    if (path === '/api/webhooks' && method === 'GET') return json(res, 200, { webhooks: listWebhooks(actor), keys: listApiKeys(actor, true) });
    if (path === '/api/webhooks' && method === 'POST') return json(res, 201, saveWebhook(actor, input));
    const webhookRoute = path.match(/^\/api\/webhooks\/([0-9a-f-]{36})(?:\/(secret|test))?$/);
    if (webhookRoute) {
      const [, id, action] = webhookRoute;
      if (!action && method === 'PATCH') return json(res, 200, saveWebhook(actor, input, id));
      if (!action && method === 'DELETE') return json(res, 200, removeWebhook(actor, id));
      if (action === 'secret' && method === 'POST') return json(res, 200, replaceWebhookSecret(actor, id));
      if (action === 'test' && method === 'POST') return json(res, 200, await testWebhook(actor, id));
    }
    const repositoryRoute = path.match(/^\/api\/github\/repositories(?:\/([0-9a-f-]{36}))?$/);
    if (repositoryRoute && method === (repositoryRoute[1] ? 'DELETE' : 'POST')) {
      const [, id] = repositoryRoute;
      const result = id ? disconnectRepository(actor, id) : await connectRepository(actor, input, applyPullRequestStatus);
      publishToWorkspaceMembers(null);
      return json(res, id ? 200 : 201, result);
    }
    const releaseRoute = path.match(/^\/api\/releases(?:\/([0-9a-f-]{36})(\/issues)?)?$/);
    if (releaseRoute) {
      const [, id, issues] = releaseRoute;
      const change = !id && method === 'POST' ? () => saveRelease(actor, input)
        : issues && method === 'PATCH' ? () => setReleaseIssues(actor, id, input)
          : id && !issues && method === 'PATCH' ? () => saveRelease(actor, input, id)
            : id && !issues && method === 'DELETE' ? () => removeRelease(actor, id, input) : null;
      if (change) {
        const result = change();
        publish({ teams: [result.teamId] });
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (path === '/api/reviews/navigation' && method === 'PATCH') {
      setReviewNavigation(actor, input.hidden);
      publish({ people: [actor.id] });
      return json(res, 200, reviewSetup(actor));
    }
    const reviewRequest = path.match(/^\/api\/reviews\/connection-request(?:\/([a-z0-9-]+))?$/);
    if (reviewRequest && (method === 'DELETE' || method === 'POST' && !reviewRequest[1])) {
      const [, requester] = reviewRequest;
      if (method === 'POST') requestReviewConnection(actor);
      else clearReviewConnectionRequest(actor, requester);
      const owner = one("SELECT person_id FROM active_workspace_members WHERE role = 'owner'");
      publish({ people: [...new Set([requester || actor.id, owner?.person_id].filter(Boolean))] });
      return json(res, 200, reviewSetup(actor));
    }
    if (path === '/api/account/password' && method === 'POST') {
      allowAuthentication(req.socket.remoteAddress);
      const result = await changePassword(actor, req, input);
      publish({ people: [actor.id] });
      return json(res, 200, result);
    }
    if (path === '/api/sessions' && method === 'GET') return json(res, 200, accountSessions(actor, req));
    const accountSession = path.match(/^\/api\/sessions\/([a-z0-9-]+)$/i);
    if (accountSession && method === 'DELETE') {
      const result = revokeAccountSessions(actor, req, accountSession[1]);
      publish({ people: [actor.id] });
      return json(res, 200, result);
    }
    if (path === '/api/appearance' && method === 'PATCH') {
      const result = saveAppearance(actor, input);
      publish({ people: [actor.id] });
      return json(res, 200, result);
    }
    if (path === '/api/profile' && method === 'PATCH') {
      const person = saveProfile(actor, input);
      publish({ people: all('SELECT person_id FROM active_workspace_members').map(row => row.person_id) });
      return json(res, 200, person);
    }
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
    const customerMerge = method === 'POST' && path.match(/^\/api\/customer-accounts\/([a-z0-9-]+)\/([0-9a-f-]{36})\/merge$/);
    if (customerMerge) {
      const [, team, id] = customerMerge;
      const result = mergeCustomers(actor, team === 'workspace' ? null : team, id, input);
      if (result.teamId) publish({ teams: [result.teamId] });
      else publishToWorkspaceMembers();
      return json(res, 200, { id: result.id });
    }
    if (['/api/customers/export', '/api/customer-needs/export'].includes(path) && method === 'GET') {
      assert(actor.role !== 'guest', 'Workspace membership is required to export customers.', 403);
      const state = snapshot(actor);
      Object.assign(state, customerSnapshot(actor, state.issues, state.projects));
      const all = path === '/api/customers/export';
      const contents = all ? customersCsv(state) : customerNeedsCsv(state, url.searchParams);
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="relay-${all ? 'customers' : 'customer-requests'}.csv"`, 'Cache-Control': 'no-store' });
      return res.end(contents);
    }
    const customerNeed = path.match(/^\/api\/(issue|project)s\/([a-z0-9-]+)\/customer-requests(?:\/([0-9a-f-]{36}))?$/i);
    if (customerNeed) {
      const [, kind, itemId, id] = customerNeed;
      if (!id && method === 'POST' || id && ['PATCH', 'DELETE'].includes(method)) {
        const result = transaction(() => {
          const item = kind === 'issue' ? activeIssue(actor, itemId) : openProject(actor, itemId);
          return { id: changeCustomerNeed(actor, kind, item, input, id, method === 'DELETE'), teams: kind === 'issue' ? [item.team_id] : projectTeamIds(item.id) };
        });
        publish({ teams: result.teams });
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    const customerAccount = path.match(/^\/api\/customer-accounts\/([a-z0-9-]+)(?:\/([0-9a-f-]{36}))?$/);
    if (customerAccount && (method === 'POST' && !customerAccount[2] || method === 'PATCH' && customerAccount[2])) {
      const [, team, id] = customerAccount;
      const shared = team === 'workspace';
      const result = saveCustomerAccount(actor, shared ? null : team, id, input);
      if (shared) publishToWorkspaceMembers();
      else publish({ teams: [team] });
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
    if (method === 'GET' && path === '/api/documents/search') return json(res, 200,
      searchDocuments(actor, url.searchParams.get('q') ?? '', url.searchParams.get('team'), url.searchParams.get('syntax') === 'workspace'));
    if (method === 'POST' && path === '/api/documents/mentionable') return json(res, 200, newDocumentMentionable(actor, input));
    if (method === 'POST' && path === '/api/documents') {
      const item = createDocument(actor, input);
      publish({ people: documentAudience([item.id]) });
      return json(res, 201, item);
    }
    const projectDocument = path.match(/^\/api\/projects\/([a-z0-9-]+)\/documents\/([0-9a-f-]{36})$/i);
    if (projectDocument && ['PUT', 'DELETE'].includes(method)) {
      const [, projectId, documentId] = projectDocument;
      const result = changeProjectDocumentLink(actor, projectId, documentId, method === 'DELETE');
      if (result.updated) {
        const people = all('SELECT person_id AS id, role FROM active_workspace_members')
          .filter(viewer => canSeeProject(viewer, projectId) && canReadDocument(viewer, documentId)).map(viewer => viewer.id);
        publish({ people });
      }
      return json(res, 200, result);
    }
    const documentRoute = path.match(/^\/api\/documents\/([0-9a-f-]{36})(?:\/(access|archive|deleted|history|move|visits|comments)(?:\/([0-9a-f-]+))?)?$/i);
    const documentThread = path.match(/^\/api\/documents\/([0-9a-f-]{36})\/comments\/([0-9a-f-]{36})\/(reaction|resolution)$/i);
    if (documentThread && method === 'PATCH') {
      const [, id, commentId, action] = documentThread;
      const result = documentDiscussion[action === 'reaction' ? 'react' : 'resolve'](actor, id, commentId, input);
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
        mutate = () => documentDiscussion.change(actor, id, detail, input, method === 'DELETE');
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
    const homeLayout = path.match(/^\/api\/home(?:\/teams\/([a-z0-9-]+))?\/layout$/i);
    if (homeLayout && method === 'PATCH') {
      const team = homeLayout[1] || null;
      const layout = saveHomeLayout(actor, team, input);
      publish(team ? { teams: [team] } : { people: all('SELECT person_id FROM active_workspace_members').map(row => row.person_id) });
      return json(res, 200, layout);
    }
    const homeResource = path.match(/^\/api\/home(?:\/teams\/([a-z0-9-]+))?\/resources(?:\/([a-z0-9-]+))?$/i);
    if (homeResource) {
      const [, teamId = null, id] = homeResource;
      if (!id && method === 'POST' || id && ['PATCH', 'DELETE'].includes(method)) {
        const result = changeHomeResource(actor, teamId, input, id, method === 'DELETE');
        if (result.documentId) {
          const people = documentAudience([result.documentId]).filter(id => {
            const member = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', id);
            return teamId ? canSeeTeam(member, teamId) : member.role !== 'guest';
          });
          publish({ people });
        } else if (teamId) publish({ teams: [teamId] });
        else {
          const people = all("SELECT person_id AS id, role FROM active_workspace_members WHERE role <> 'guest'")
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
    const favoriteFolder = path.match(/^\/api\/favorites\/folders(?:\/([0-9a-f-]{36}))?$/i);
    if (favoriteFolder && (!favoriteFolder[1] && method === 'POST' || favoriteFolder[1] && ['PATCH', 'DELETE'].includes(method))) {
      const result = saveFavoriteFolder(actor, input, favoriteFolder[1], method === 'DELETE');
      publish({ people: [actor.id] });
      return json(res, favoriteFolder[1] ? 200 : 201, result);
    }
    if (method === 'PATCH' && path === '/api/favorites/placement') {
      const regular = snapshot(actor).favorites;
      const { documentFavorites } = documentSnapshot(actor);
      const result = placeFavorite(actor, [...regular, ...documentFavorites], input);
      if (result.updated) publish({ people: [actor.id] });
      return json(res, 200, result);
    }
    const teamAdmin = path.match(/^\/api\/team-settings\/([a-z0-9-]+)(?:\/(details|access|owners|default-view)(?:\/([a-z0-9-]+))?)?$/i);
    if (teamAdmin) {
      const [, id, area, action] = teamAdmin;
      if (method === 'GET' && !area) return json(res, 200, teamAdministration(actor, id));
      if (method === 'PATCH' && area === 'default-view' && !action) {
        const result = saveTeamIssueDefault(actor, id, input);
        if (result.changed) publish({ teams: [id], people: [actor.id] });
        return json(res, 200, result);
      }
      if (method === 'PATCH' && area === 'details' && !action) {
        const result = updateWorkspaceTeam(actor, id, input);
        if (result.changed) publish({ teams: [id], people: [actor.id] });
        return json(res, 200, result.team);
      }
      if (method === 'POST' && area === 'access' && action === 'preview') return json(res, 200, updateTeamAccess(actor, id, input, false));
      if (method === 'PATCH' && area === 'access' && !action) {
        const people = updateTeamAccess(actor, id, input);
        publish({ people });
        maintainTriageCoverage();
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && area === 'owners' && action) {
        const result = changeTeamOwner(actor, id, action, input);
        if (result.updated) publish({ teams: [id], people: [actor.id, action] });
        return json(res, 200, result);
      }
    }
    if (path.startsWith('/api/settings')) {
      assert(actor.role === 'owner', 'Workspace settings are available to the owner.', 403);
      if (method === 'GET' && path === '/api/settings') return json(res, 200, workspaceSettings());
      if (method === 'GET' && path === '/api/settings/deleted-teams') return json(res, 200, { teams: deletedTeams(actor) });
      if (method === 'GET' && path === '/api/settings/audit') return json(res, 200, workspaceAudit(actor, url.searchParams));
      if (method === 'POST' && path === '/api/settings/teams') {
        const team = createWorkspaceTeam(actor, input);
        publish({ teams: [team.id], people: [actor.id] });
        return json(res, 201, team);
      }
      const retirement = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/retirement(\/preview)?$/i);
      if (retirement && (method === 'POST' && retirement[2] || method === 'PATCH' && !retirement[2])) {
        const result = changeTeamRetirement(actor, retirement[1], input, method === 'PATCH', issueMoveProperties, moveIssueToTeam);
        if (method === 'PATCH') publish({ teams: [retirement[1], ...(result.destination_id ? [result.destination_id] : [])], people: [actor.id] });
        return json(res, 200, result);
      }
      const teamDeletion = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/deletion(\/preview)?$/i);
      if (teamDeletion && (method === 'POST' && teamDeletion[2] || method === 'PATCH' && !teamDeletion[2])) {
        const result = changeTeamDeletion(actor, teamDeletion[1], input, method === 'PATCH');
        if (method === 'PATCH') publish({ people: all('SELECT person_id FROM active_workspace_members').map(member => member.person_id) });
        return json(res, 200, result);
      }
      const targetTeam = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)(?:\/|$)/i);
      if (targetTeam) {
        const team = one('SELECT retired_at, deleted_at FROM teams WHERE id = ?', targetTeam[1]);
        assert(team?.deleted_at == null, 'Team not found.', 404);
        if (method !== 'GET' && team?.retired_at) requireActiveTeam(targetTeam[1]);
      }
      const teamDetails = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/details$/);
      if (method === 'PATCH' && teamDetails) {
        const result = updateWorkspaceTeam(actor, teamDetails[1], input);
        if (result.changed) publish({ teams: [result.team.id], people: [actor.id] });
        return json(res, 200, result.team);
      }
      const memberChange = path.match(/^\/api\/settings\/members\/([a-z0-9-]+)\/(role|access)(\/preview)?$/);
      if (memberChange && (method === 'POST' && memberChange[3] || method === 'PATCH' && !memberChange[3])) {
        const apply = method === 'PATCH';
        const change = memberChange[2] === 'role' ? changeWorkspaceMemberRole : changeWorkspaceMemberAccess;
        const result = change(actor, memberChange[1], input, apply);
        if (apply) {
          publish({ people: all('SELECT person_id FROM active_workspace_members').map(member => member.person_id) });
          maintainTriageCoverage();
        }
        return json(res, 200, result);
      }
      if (method === 'PATCH' && path === '/api/settings/identity') {
        const { identity, changed } = saveWorkspaceIdentity(actor, input);
        if (changed) publish({ people: all('SELECT person_id FROM active_workspace_members').map(member => member.person_id) });
        return json(res, 200, identity);
      }
      if (method === 'POST' && path === '/api/settings/invitations') {
        const invite = createInvitation(input, actor);
        publish({ people: [actor.id] });
        return json(res, 201, invite);
      }
      const invitation = path.match(/^\/api\/settings\/invitations\/([a-z0-9-]+)$/i);
      const projectTemplate = path.match(/^\/api\/settings\/project-templates(?:\/([0-9a-f-]{36}))?$/i);
      const projectStatusRoute = path.match(/^\/api\/settings\/project-statuses(?:\/(Planned|In%20progress|Done|[0-9a-f-]{36}))?$/);
      const projectStatusReplacement = path.match(/^\/api\/settings\/project-statuses\/(Planned|In%20progress|Done|[0-9a-f-]{36})\/replacement$/);
      if (projectStatusReplacement && ['POST', 'PATCH'].includes(method)) {
        const result = replaceProjectStatus(actor, decodeURIComponent(projectStatusReplacement[1]), input, method === 'PATCH');
        if (method === 'PATCH') publish({ people: all('SELECT person_id FROM active_workspace_members').map(row => row.person_id) });
        return json(res, 200, result);
      }
      if (projectStatusRoute && (!projectStatusRoute[1] && method === 'POST' || projectStatusRoute[1] && method === 'PATCH')) {
        const id = projectStatusRoute[1] && decodeURIComponent(projectStatusRoute[1]);
        const result = saveProjectStatus(actor, input, id);
        publish({ people: all('SELECT person_id FROM active_workspace_members').map(row => row.person_id) });
        return json(res, id ? 200 : 201, result);
      }
      if (projectTemplate && (!projectTemplate[1] && method === 'POST' || projectTemplate[1] && method === 'PATCH')) {
        const { id, teamId } = saveProjectTemplate(actor, input, projectTemplate[1]);
        publish(teamId ? { teams: [teamId] } : { people: all('SELECT person_id FROM active_workspace_members').map(row => row.person_id) });
        return json(res, projectTemplate[1] ? 200 : 201, { id });
      }
      const team = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)$/i);
      const teamAccessPreview = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/access\/preview$/i);
      const hierarchy = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/hierarchy$/i);
      const triage = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/triage$/i);
      const rollover = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/rollover$/i);
      const schedulePreview = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/rollover\/preview$/i);
      const workflow = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/workflow$/i);
      const estimates = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/estimates$/i);
      const status = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/statuses(?:\/([a-z0-9-]+))?$/i);
      const label = path.match(/^\/api\/settings\/(labels|project-labels|project-label-groups)(?:\/([a-z0-9-]+))?$/i);
      const template = path.match(/^\/api\/settings\/templates(?:\/([a-z0-9-]+))?$/i);
      const templateDefaults = path.match(/^\/api\/settings\/teams\/([a-z0-9-]+)\/template-defaults$/i);
      if (method === 'DELETE' && invitation) {
        revokeInvitation(invitation[1], actor);
        publish({ people: [actor.id] });
        return json(res, 200, { revoked: true });
      }
      if (method === 'POST' && teamAccessPreview) {
        return json(res, 200, updateTeamAccess(actor, teamAccessPreview[1], input, false));
      }
      if (method === 'PATCH' && team) {
        const people = updateTeamAccess(actor, team[1], input);
        publish({ people });
        maintainTriageCoverage();
        return json(res, 200, { updated: true });
      }
      if (method === 'PATCH' && hierarchy) {
        const { updated, teams } = changeTeamParent(actor, hierarchy[1], input);
        if (updated) publish({ teams, people: [actor.id] });
        return json(res, 200, { updated });
      }
      if (method === 'PATCH' && triage) {
        configureTriage(actor, triage[1], input);
        publish({ teams: [triage[1]] });
        return json(res, 200, { updated: true });
      }
      if (method === 'POST' && schedulePreview) return json(res, 200, previewCycleSchedule(schedulePreview[1], input));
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
      if (label && (method === 'POST' && !label[2] || method === 'PATCH' && label[2])) {
        const result = label[1] === 'project-label-groups' ? saveProjectLabelGroup(actor, input, label[2])
          : saveLabel(actor, input, label[2], label[1] === 'project-labels');
        if (result.teamId) publish({ teams: [result.teamId] });
        else publish({ people: all('SELECT person_id FROM active_workspace_members').map(row => row.person_id) });
        return json(res, label[2] ? 200 : 201, { id: result.id });
      }
      if (template && (method === 'POST' && !template[1] || method === 'PATCH' && template[1])) {
        const result = saveIssueTemplate(actor, input, template[1]);
        if (result.teamId) publish({ teams: [result.teamId] });
        else publish({ people: all('SELECT person_id FROM active_workspace_members').map(row => row.person_id) });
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
    const commentRoute = path.match(/^\/api\/issues\/([a-z0-9-]+)\/comments\/(\d+)(?:\/(history|reaction|resolution))?$/i);
    const relationRoute = path.match(/^\/api\/issues\/([a-z0-9-]+)\/relations(?:\/([a-z0-9-]+))?$/i);
    const viewRoute = path.match(/^\/api\/views\/([a-z0-9-]+)$/i);
    const planningRoute = path.match(/^\/api\/(projects|cycles)\/([a-z0-9-]+)$/i);
    const projectTeamsPreview = path.match(/^\/api\/projects\/([a-z0-9-]+)\/teams\/preview$/i);
    if (method === 'POST' && projectTeamsPreview) return json(res, 200, previewProjectTeams(actor, projectTeamsPreview[1], input));
    const ownership = path.match(/^\/api\/projects\/([a-z0-9-]+)\/ownership$/i);
    if (ownership && (method === 'GET' || method === 'PATCH')) {
      const result = projectOwnership(actor, ownership[1], method === 'PATCH' ? input : undefined);
      if (method === 'GET') return json(res, 200, result);
      if (result.updated) publish({ teams: result.teams });
      return json(res, 200, { updated: result.updated });
    }
    const projectLifecycle = path.match(/^\/api\/projects\/([a-z0-9-]+)\/(archive|deleted)$/i);
    const cycleArchive = path.match(/^\/api\/cycles\/([a-z0-9-]+)\/archive$/i);
    const cycleRemoval = path.match(/^\/api\/cycles\/([a-z0-9-]+)\/removal$/i);
    const initiativeRoute = path.match(/^\/api\/initiatives(?:\/([a-z0-9-]+)(?:\/(projects|updates|archive|deleted|subscription|hierarchy|summary))?)?$/i);
    const initiativeResource = path.match(/^\/api\/initiatives\/([a-z0-9-]+)\/resources(?:\/([a-z0-9-]+))?$/i);
    const initiativeUpdateRoute = path.match(/^\/api\/initiatives\/([a-z0-9-]+)\/updates\/([a-z0-9-]+)$/i);
    const milestone = path.match(/^\/api\/projects\/([a-z0-9-]+)\/milestones(?:\/([a-z0-9-]+))?$/i);
    const projectUpdate = path.match(/^\/api\/projects\/([a-z0-9-]+)\/updates(?:\/([a-z0-9-]+))?$/i);
    const projectComment = path.match(/^\/api\/projects\/([a-z0-9-]+)\/comments(?:\/([0-9a-f-]{36})(?:\/(reaction|resolution))?)?$/i);
    const projectSubscription = path.match(/^\/api\/projects\/([a-z0-9-]+)\/subscription$/i);
    const projectCadence = path.match(/^\/api\/projects\/([a-z0-9-]+)\/update-reminders(?:\/(preview))?$/i);
    const projectResource = path.match(/^\/api\/projects\/([a-z0-9-]+)\/resources(?:\/([a-z0-9-]+))?$/i);
    const projectSchedule = path.match(/^\/api\/projects\/([a-z0-9-]+)\/schedule(?:\/(preview|apply|undo))?$/i);
    const projectDependency = path.match(/^\/api\/projects\/([a-z0-9-]+)\/dependencies\/([a-z0-9-]+)$/i);
    const inboxRoute = path.match(/^\/api\/inbox\/([a-z0-9-]+)$/i);
    if (projectSchedule?.[2] && method === 'POST') {
      const [, id, action] = projectSchedule;
      if (action === 'preview') return json(res, 200, previewProjectSchedule(actor, id, input));
      if (action === 'undo') {
        const teams = restoreProjectSchedule(actor, id, input.changes);
        publish({ teams });
        return json(res, 200, { restored: true });
      }
      const { teams, ...result } = applyProjectSchedule(actor, id, input);
      if (teams.length) publish({ teams });
      return json(res, 200, result);
    }
    if (projectSchedule && !projectSchedule[2] && method === 'PATCH') {
      const id = projectSchedule[1];
      const updated = setProjectSchedule(actor, id, input);
      if (updated) publish({ teams: projectTeamIds(id) });
      return json(res, 200, { updated });
    }
    if (projectDependency && (method === 'PATCH' || method === 'DELETE')) {
      const [, blocking, blocked] = projectDependency;
      const updated = setProjectDependency(actor, blocking, blocked, method === 'PATCH', input);
      if (updated) {
        const people = all('SELECT person_id AS id, role FROM active_workspace_members')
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
    if (projectComment) {
      const [, projectId, id, action] = projectComment;
      if (action ? method === 'PATCH' : id ? ['PATCH', 'DELETE'].includes(method) : method === 'POST') {
        const result = action ? projectDiscussion[action === 'reaction' ? 'react' : 'resolve'](actor, projectId, id, input)
          : projectDiscussion.change(actor, projectId, id, input, method === 'DELETE');
        if (result.updated !== false) publish({ teams: projectTeamIds(projectId) });
        return json(res, id ? 200 : 201, result);
      }
    }
    if (projectResource) {
      const [, projectId, id] = projectResource;
      if (id === 'order' && method === 'PATCH') {
        const moved = moveProjectResource(actor, projectId, input);
        if (moved) publish({ teams: projectTeamIds(projectId) });
        return json(res, 200, { moved });
      }
      if (!id && method === 'POST' || id && ['PATCH', 'DELETE'].includes(method)) {
        const result = changeProjectResource(actor, projectId, input, id, method === 'DELETE');
        publish({ teams: result.teams });
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (milestone) {
      const [, projectId, id] = milestone;
      if (id === 'order' && method === 'PATCH') {
        const moved = moveMilestone(actor, projectId, input);
        if (moved) publish({ teams: projectTeamIds(projectId) });
        return json(res, 200, { moved });
      }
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
    if (method === 'PATCH' && path === '/api/issues/bulk-subscription') {
      const count = transaction(() => {
        assert(Array.isArray(input.ids) && input.ids.length > 0 && input.ids.length <= 500
          && input.ids.every(id => typeof id === 'string') && new Set(input.ids).size === input.ids.length, 'Select up to 500 distinct issues.');
        assert(typeof input.subscribed === 'boolean', 'Choose whether to subscribe.');
        const issues = input.ids.map(id => findIssue(actor, id));
        for (const issue of issues) setSubscription(actor, issue, input.subscribed);
        return issues.length;
      });
      publish({ people: [actor.id] });
      return json(res, 200, { count });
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
    if (method === 'PATCH' && path === '/api/issues/bulk-deleted') {
      const issues = setSelectedIssuesDeleted(actor, input);
      publish({ teams: [...new Set(issues.map(issue => issue.team_id))] });
      return json(res, 200, { issues });
    }
    if (method === 'POST' && path === '/api/issues/order') {
      const result = reorderSelectedIssues(actor, input);
      publish({ teams: result.teams });
      return json(res, 200, { count: result.count });
    }
    const subIssueOrder = method === 'PATCH' && path.match(/^\/api\/issues\/([a-z0-9-]+)\/sub-issues\/order$/i);
    if (subIssueOrder) {
      const teams = reorderSubIssues(actor, subIssueOrder[1], input);
      if (teams.length) publish({ teams });
      return json(res, 200, { moved: Boolean(teams.length) });
    }
    if (method === 'POST' && path === '/api/issues') {
      const issue = createIssue(actor, input);
      publish({ teams: [issue.team_id], people: input.draft_id ? [actor.id] : [] });
      return json(res, 201, visibleIssue(actor, issue));
    }
    const issueResource = path.match(/^\/api\/issues\/([a-z0-9-]+)\/resources(?:\/([a-z0-9-]+))?$/i);
    if (issueResource) {
      const [, issueId, id] = issueResource;
      if (!id && method === 'POST' || id && ['PATCH', 'DELETE'].includes(method)) {
        const result = changeIssueResource(actor, issueId, input, id, method === 'DELETE');
        publish({ teams: [result.teamId] });
        return json(res, id ? 200 : 201, { id: result.id });
      }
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
        requireActiveTeam(source.team_id);
        const schedule = method === 'PATCH' ? saveRecurrence(actor, source, input) : removeRecurrence(actor, source, input.version);
        return { source, schedule };
      });
      publish({ teams: [source.team_id] });
      return json(res, 200, method === 'PATCH' ? schedule : { removed: true });
    }
    if (commentRoute) {
      const [, issueId, commentId, action] = commentRoute;
      if (action === 'history' && method === 'GET') return json(res, 200, commentHistory(actor, issueId, commentId));
      if (action === 'resolution' && method === 'PATCH') {
        publish({ teams: [setThreadResolved(actor, issueId, commentId, input)] });
        return json(res, 200, { resolved: input.resolved });
      }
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
    const issueMerge = path.match(/^\/api\/issues\/([a-z0-9-]+)\/merge(?:\/(preview))?$/i);
    if (method === 'POST' && issueMerge) {
      if (issueMerge[2]) return json(res, 200, issueMergePlan(actor, issueMerge[1], input.target_id).review);
      const target = mergeIssues(actor, issueMerge[1], input);
      publish({ teams: [target.team_id] });
      return json(res, 200, { id: target.id, identifier: target.identifier });
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'move') {
      const result = moveIssue(actor, issueRoute[1], input);
      publish({ teams: [result.source, result.issue.team_id] });
      return json(res, 200, visibleIssue(actor, result.issue));
    }
    if (method === 'GET' && issueRoute?.[2] === 'subscription') {
      return json(res, 200, issueSubscribers(actor, findIssue(actor, issueRoute[1])));
    }
    if (method === 'PATCH' && issueRoute?.[2] === 'subscription') {
      const personId = input.person_id ?? actor.id;
      const issue = findIssue(actor, issueRoute[1]);
      manageIssueSubscription(actor, issue, personId, input.subscribed);
      publish({ teams: [issue.team_id] });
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
      publishToWorkspaceMembers(result.teamId);
      return json(res, 200, { update_key: key });
    }
    if (initiativeResource) {
      const [, initiativeId, id] = initiativeResource;
      if (!id && method === 'POST' || id && ['PATCH', 'DELETE'].includes(method)) {
        const result = changeInitiativeResource(actor, initiativeId, input, id, method === 'DELETE');
        publishToWorkspaceMembers(result.teamId);
        return json(res, id ? 200 : 201, { id: result.id });
      }
    }
    if (initiativeRoute) {
      const [, id, section] = initiativeRoute;
      if (section === 'summary' && method === 'PATCH') {
        const result = saveInitiativeSummary(actor, id, input);
        publishToWorkspaceMembers(result.teamId);
        return json(res, 200, { summary: result.summary });
      }
      if (section === 'hierarchy' && method === 'PATCH') {
        const audience = changeInitiativeHierarchy(actor, id, input);
        for (const team of audience.includes(null) ? [null] : audience) publishToWorkspaceMembers(team);
        return json(res, 200, { updated: audience.length > 0 });
      }
      if (section === 'subscription' && method === 'GET') return json(res, 200, initiativeSubscribers(actor, id));
      if (section === 'subscription' && method === 'PATCH') {
        const personId = input.person_id ?? actor.id;
        const result = changeInitiativeSubscription(actor, id, input.subscribed, personId);
        publish({ people: [actor.id, personId] });
        return json(res, 200, result);
      }
      if ((section === 'archive' || section === 'deleted') && method === 'PATCH') {
        const item = changeInitiativeLifecycle(actor, id, section, input);
        publishToWorkspaceMembers(item.team_id);
        return json(res, 200, item);
      }
      if (!section && (!id && method === 'POST' || id && method === 'PATCH')) {
        const result = saveInitiative(actor, input, id);
        publishToWorkspaceMembers(result.teamId);
        return json(res, id ? 200 : 201, { id: result.id });
      }
      if (section === 'projects' && method === 'PATCH') {
        const result = transaction(() => writeInitiativeProjectLinks(actor, id, input));
        if (result.changed.length) publishToWorkspaceMembers(result.teamId, result.changed);
        return json(res, 200, { updated: Boolean(result.changed.length), ...(input.version === undefined ? {} : { version: result.version }) });
      }
      if (section === 'updates' && method === 'POST') {
        const result = postInitiativeUpdate(actor, id, input);
        publishToWorkspaceMembers(result.teamId);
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
    if (method === 'GET' && cycleRemoval) return json(res, 200, inspectUpcomingCycleRemoval(actor, cycleRemoval[1]));
    if (method === 'DELETE' && cycleRemoval) {
      const cycle = removeUpcomingCycle(actor, cycleRemoval[1], input);
      publish({ teams: [cycle.team_id] });
      return json(res, 200, { removed: true });
    }
    const projectStatus = method === 'PATCH' && path.match(/^\/api\/projects\/([a-z0-9-]+)\/status$/i);
    if (projectStatus) {
      const result = changeProjectStatus(actor, projectStatus[1], input);
      if (result.updated) publish({ teams: projectTeamIds(projectStatus[1]) });
      return json(res, 200, result);
    }
    if (method === 'PATCH' && path === '/api/projects/bulk') {
      const { updated, teams } = changeProjectProperties(actor, input);
      if (updated) publish({ teams });
      return json(res, 200, { updated });
    }
    const projectInitiatives = method === 'PATCH' && path.match(/^\/api\/projects\/([a-z0-9-]+)\/initiatives$/i);
    if (projectInitiatives) {
      const id = projectInitiatives[1];
      const changes = changeProjectInitiatives(actor, id, input.changes);
      for (const team of new Set(changes.map(change => change.teamId))) publishToWorkspaceMembers(team, [id]);
      return json(res, 200, { changes: changes.map(({ id, version, linked }) => ({ id, version, linked })) });
    }
    const projectMembers = method === 'PATCH' && path.match(/^\/api\/projects\/([a-z0-9-]+)\/members$/i);
    if (projectMembers) {
      const { updated, teams } = saveProjectMembers(actor, projectMembers[1], input);
      if (updated) publish({ teams });
      return json(res, 200, { updated });
    }
    const projectDetail = method === 'PATCH' && path.match(/^\/api\/projects\/([a-z0-9-]+)\/property$/i);
    if (projectDetail) {
      const { updated, teams, label } = changeProjectDetail(actor, projectDetail[1], input);
      if (updated) {
        const people = label?.teamId === null ? all('SELECT person_id FROM active_workspace_members').map(row => row.person_id) : [];
        publish({ teams, people });
      }
      return json(res, 200, { updated: Boolean(updated), ...(label ? { label_id: label.id } : {}) });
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
    if (method === 'PATCH' && path === '/api/views/order') {
      const result = moveSavedView(actor, input);
      publish({ people: [actor.id] });
      return json(res, 200, result);
    }
    const projectTabs = method === 'PATCH' && path.match(/^\/api\/projects\/([a-z0-9-]+)\/views\/order$/i);
    if (projectTabs) {
      const [, id] = projectTabs;
      const moved = moveProjectView(actor, id, input);
      if (moved) publish({ teams: projectTeamIds(id) });
      return json(res, 200, { moved });
    }
    const viewSubscription = method === 'PATCH' && path.match(/^\/api\/views\/([a-z0-9-]+)\/subscription$/i);
    if (viewSubscription) {
      const result = followSavedView(actor, viewSubscription[1], input.subscribed);
      publish({ people: [actor.id] });
      return json(res, 200, result);
    }
    if (method === 'PATCH' && viewRoute) {
      const { before, after } = saveView(actor, input, viewRoute[1]);
      publishSavedView(before, after);
      return json(res, 200, { id: after.id, version: after.version });
    }
    if (method === 'DELETE' && viewRoute) {
      const removed = transaction(() => {
        const view = one('SELECT * FROM views WHERE id = ? AND owner_id = ?', viewRoute[1], actor.id);
        if (!view || !canManageSavedView(actor, view)) return null;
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
}

server.listen(Number(process.env.PORT || 4173), '127.0.0.1', () => {
  setRecordAddress(`http://127.0.0.1:${server.address().port}`);
  console.log(`Relay is running at http://127.0.0.1:${server.address().port}`);
});

function maintainCycles() {
  try {
    const teams = runCycleMaintenance();
    if (teams.length) publish({ teams });
  } catch (error) {
    console.error('Cycle maintenance failed', error);
  }
}

maintainCycles();
setInterval(maintainCycles, 60_000).unref();

function maintainDeletedRecords() {
  try {
    const teams = [...new Set([...purgeDeletedIssues(), ...purgeDeletedProjects(), ...purgeDeletedTeams()])];
    if (teams.length) publish({ teams });
    const initiativeTeams = purgeDeletedInitiatives();
    for (const team of initiativeTeams.includes(null) ? [null] : initiativeTeams) publishToWorkspaceMembers(team);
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

export function maintainAutomations(time = Date.now()) {
  try {
    const teams = runOverdueAutomations(applyAutomation, time);
    if (teams.length) publish({ teams });
    return teams;
  } catch (error) {
    console.error('Automation maintenance failed', error);
    return [];
  }
}

maintainAutomations();
setInterval(maintainAutomations, 5 * 60_000).unref();

export async function maintainRepositories(fetcher, time) {
  try {
    const { teams, changed } = await syncRepositories(applyPullRequestStatus, fetcher, time);
    if (teams.length) publish({ teams });
    if (changed) publishToWorkspaceMembers(null);
    return teams;
  } catch (error) {
    console.error('GitHub maintenance failed', error);
    return [];
  }
}

maintainRepositories();
setInterval(maintainRepositories, 60_000).unref();

export async function maintainWebhooks(fetcher, time) {
  try {
    await deliverWebhooks(fetcher, time);
  } catch (error) {
    console.error('Webhook delivery failed', error);
  }
}

setInterval(maintainWebhooks, 2_000).unref();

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
