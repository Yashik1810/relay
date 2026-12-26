import { all, run, transaction } from './db.mjs';
import { nextIssueTimestamp } from './workspace.mjs';
import { detachDuplicate } from './duplicates.mjs';
import { deleteOrphans } from './attachments.mjs';

export const issueRetention = 30 * 24 * 60 * 60 * 1000;

export function recentlyDeletedIssues(actor, teams, time = Date.now()) {
  if (actor.role === 'guest' || !teams.length) return [];
  return all(`SELECT id, identifier, title, team_id, deleted_at, deleted_at + ? AS recover_until, updated_at
    FROM issues WHERE deleted_at > ? AND team_id IN (${teams.map(() => '?').join(', ')}) ORDER BY deleted_at DESC, identifier`,
    issueRetention, time - issueRetention, ...teams.map(team => team.id));
}

export function purgeDeletedIssues(time = Date.now()) {
  return transaction(() => {
    const expired = all('SELECT id, team_id FROM issues WHERE deleted_at <= ? ORDER BY deleted_at LIMIT 100', time - issueRetention);
    const teams = new Set();
    for (const issue of expired) {
      const id = issue.id;
      teams.add(issue.team_id);
      for (const child of all('SELECT id, team_id, updated_at FROM issues WHERE parent_id = ?', id)) {
        run('UPDATE issues SET parent_id = NULL, updated_at = ? WHERE id = ?', nextIssueTimestamp(child), child.id);
        teams.add(child.team_id);
      }
      for (const duplicate of all('SELECT * FROM issues WHERE duplicate_of_id = ?', id)) {
        detachDuplicate(duplicate, true);
        teams.add(duplicate.team_id);
      }
      const files = all(`
        SELECT attachment_id FROM description_attachments WHERE issue_id = ?
        UNION SELECT link.attachment_id FROM comment_attachments AS link
          JOIN activity AS entry ON entry.id = link.activity_id WHERE entry.issue_id = ?`, id, id);
      run("DELETE FROM favorites WHERE kind = 'issue' AND resource_id = ?", id);
      for (const table of ['issue_labels', 'issue_subscriptions', 'inbox_notifications', 'issue_aliases', 'activity']) {
        run(`DELETE FROM ${table} WHERE issue_id = ?`, id);
      }
      run('DELETE FROM issues WHERE id = ?', id);
      deleteOrphans(files);
    }
    return [...teams];
  });
}
