import { all, one } from './db.mjs';
import { projectTeamIds } from './workspace.mjs';

let base = 'http://127.0.0.1:4173';

export function setRecordAddress(address) {
  base = (process.env.RELAY_URL || address).replace(/\/+$/, '');
}

const link = fragment => `${base}/${fragment}`;
const reference = (table, id) => id ? one(`SELECT id, name FROM ${table} WHERE id = ?`, id) ?? null : null;
export const personRecord = id => reference('people', id);
export const teamRecord = id => one('SELECT id, code AS key, name FROM teams WHERE id = ?', id);

export function projectVisible(id, canSee) {
  return Boolean(id && one('SELECT 1 FROM projects WHERE id = ? AND deleted_at IS NULL', id) && projectTeamIds(id).some(canSee));
}

// canSee(teamId) limits related records to the teams the reader can open.
export function issueRecord(issue, canSee) {
  const parent = issue.parent_id && one('SELECT id, identifier, title, team_id FROM issues WHERE id = ? AND deleted_at IS NULL', issue.parent_id);
  const project = projectVisible(issue.project_id, canSee) ? reference('projects', issue.project_id) : null;
  return {
    id: issue.id, identifier: issue.identifier, title: issue.title, description: issue.description,
    team: teamRecord(issue.team_id),
    status: one('SELECT id, name, category AS type FROM statuses WHERE id = ?', issue.status_id),
    priority: issue.priority, estimate: issue.estimate, due_date: issue.due_date,
    assignee: personRecord(issue.assignee_id), creator: personRecord(issue.creator_id),
    project, milestone: project && reference('milestones', issue.milestone_id), cycle: reference('cycles', issue.cycle_id),
    parent: parent && canSee(parent.team_id) ? { id: parent.id, identifier: parent.identifier, title: parent.title } : null,
    labels: all('SELECT label.id, label.name FROM issue_labels AS link JOIN labels AS label ON label.id = link.label_id WHERE link.issue_id = ? ORDER BY label.name', issue.id),
    created_at: issue.created_at, updated_at: issue.updated_at, archived_at: issue.archived_at,
    url: link(`#issues?issue=${encodeURIComponent(issue.identifier)}`),
  };
}

export function commentRecord(comment) {
  const issue = one('SELECT id, identifier, title FROM issues WHERE id = ?', comment.issue_id);
  return { id: comment.id, issue, body: comment.body, author: personRecord(comment.actor_id), reply_to_id: comment.reply_to_id,
    quote: comment.quote, resolved_at: comment.resolved_at, resolved_by: personRecord(comment.resolved_by_id),
    created_at: comment.created_at, edited_at: comment.edited_at, url: link(`#issues?issue=${encodeURIComponent(issue.identifier)}`) };
}

export function customerRecord(customer) {
  return { id: customer.id, name: customer.name, status: customer.status, tier: customer.tier, revenue: customer.revenue, size: customer.size,
    owner: personRecord(customer.owner_id), website: customer.website, team: customer.team_id ? teamRecord(customer.team_id) : null, archived_at: customer.archived_at, url: link(`#requests/customer/${customer.id}`) };
}

export function customerNeedRecord(need) {
  return { id: need.id, customer: reference('customer_accounts', need.customer_id), body: need.body, important: Boolean(need.important), creator: personRecord(need.creator_id), created_at: need.created_at, updated_at: need.updated_at };
}

export function projectCommentRecord(comment) {
  return { id: comment.id, project: reference('projects', comment.project_id), body: comment.body, author: personRecord(comment.author_id), reply_to_id: comment.reply_to_id,
    quote: comment.quote, resolved_at: comment.resolved_at, resolved_by: personRecord(comment.resolved_by_id), created_at: comment.created_at,
    edited_at: comment.version > 1 ? comment.updated_at : null, url: link(`#projects/${comment.project_id}?focus=page-comment-${comment.id}`) };
}

export function projectRecord(project, canSee) {
  return {
    id: project.id, name: project.name, summary: project.summary, description: project.description,
    status: one('SELECT id, name, category AS type FROM project_status_catalog WHERE id = ?', project.status) ?? null,
    priority: project.priority, lead: personRecord(project.lead_id), start_date: project.start_date, target_date: project.target_date,
    teams: projectTeamIds(project.id).filter(canSee).map(teamRecord), updated_at: project.updated_at, archived_at: project.archived_at,
    url: link(`#projects/${encodeURIComponent(project.id)}`),
  };
}
