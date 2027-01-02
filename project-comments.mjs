import { all } from './db.mjs';
import { pageDiscussion } from './comment-threads.mjs';
import { notifyProjectComment } from './notifications.mjs';
import { assert } from './validation.mjs';
import { canDiscussProject, canSeeProject, projectRow } from './workspace.mjs';

// Returns a project the person may comment on or add customer requests to.
export function openProject(actor, id) {
  assert(canSeeProject(actor, id), 'Project not found.', 404);
  assert(canDiscussProject(actor, id), 'You cannot add to this project.', 403);
  return projectRow(id);
}

export const projectDiscussion = pageDiscussion({
  table: 'project_comments', reactions: 'project_comment_reactions', page: 'project_id',
  related: [['project_comment_reactions', 'comment_id'], ['project_comment_notifications', 'project_comment_id'], ['pending_inbox_notices', 'project_comment_id']],
  open: openProject,
  notify: notifyProjectComment,
});

export function projectCommentSnapshot(projects) {
  const visible = new Set(projects.map(project => project.id));
  const projectComments = all(`SELECT comment.*, person.name AS author FROM project_comments AS comment
    JOIN people AS person ON person.id = comment.author_id ORDER BY comment.created_at, comment.rowid`).filter(comment => visible.has(comment.project_id));
  const ids = new Set(projectComments.map(comment => comment.id));
  return { projectComments, projectCommentReactions: all(`SELECT reaction.comment_id, reaction.person_id, reaction.emoji, person.name AS name
    FROM project_comment_reactions AS reaction JOIN people AS person ON person.id = reaction.person_id ORDER BY reaction.rowid`)
    .filter(reaction => ids.has(reaction.comment_id)) };
}
