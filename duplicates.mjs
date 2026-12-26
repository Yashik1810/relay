import { one, run } from './db.mjs';
import { notifySubscribers } from './notifications.mjs';
import { activeCycleStatus, hasRolledOver } from './planning.mjs';
import { canSeeTeam, nextIssueTimestamp, recordActivity, teamReviewer } from './workspace.mjs';
import { defaultIssueStatus } from './workflow.mjs';
import { assert, string } from './validation.mjs';

export function detachDuplicate(issue, canReviewTriage) {
  const originalStatus = one('SELECT id, category FROM statuses WHERE id = ? AND team_id = ?', issue.duplicate_previous_status_id, issue.team_id);
  const canRestoreTriage = originalStatus?.category !== 'triage' || canReviewTriage
    && Boolean(one('SELECT 1 FROM team_triage WHERE team_id = ?', issue.team_id));
  const status = originalStatus && canRestoreTriage ? originalStatus : defaultIssueStatus(issue.team_id);
  const cycle = activeCycleStatus(status.category) && hasRolledOver(issue.cycle_id) ? null : issue.cycle_id;
  run('UPDATE issues SET status_id = ?, duplicate_of_id = NULL, duplicate_previous_status_id = NULL, cycle_id = ?, updated_at = ? WHERE id = ?',
    status.id, cycle, nextIssueTimestamp(issue), issue.id);
}

export function changeDuplicate(actor, issue, input) {
  const targetId = input.duplicate_of_id;
  const remove = targetId === null;
  assert(remove || typeof targetId === 'string', 'Choose an original issue.');
  assert(!Object.hasOwn(input, 'if_updated_at') || input.if_updated_at === issue.updated_at,
    'This issue changed. Reopen it before changing the duplicate link.', 409);
  const explanation = string(input.comment ?? '', 5_000, 'Explanation', false);
  const teams = new Set([issue.team_id]);
  const previous = issue.duplicate_of_id && one('SELECT team_id FROM issues WHERE id = ?', issue.duplicate_of_id);
  if (previous) teams.add(previous.team_id);

  if (remove) {
    assert(issue.duplicate_of_id, 'This issue is no longer marked as a duplicate.', 409);
    detachDuplicate(issue, teamReviewer(actor, issue.team_id));
    recordActivity(issue.id, actor.id, 'removed the duplicate link');
  } else {
    const target = one('SELECT id, team_id, archived_at, duplicate_of_id FROM issues WHERE id = ? AND deleted_at IS NULL', targetId);
    assert(target && canSeeTeam(actor, target.team_id) && target.id !== issue.id && !target.archived_at && !target.duplicate_of_id,
      'Choose another accessible active issue that is not a duplicate.');
    teams.add(target.team_id);
    if (issue.duplicate_of_id === target.id) return [...teams];
    const canceled = one("SELECT id FROM statuses WHERE team_id = ? AND category = 'canceled' ORDER BY position LIMIT 1", issue.team_id);
    assert(canceled, 'This team needs a canceled status before you can mark duplicates.', 409);
    const previousStatus = issue.duplicate_of_id ? issue.duplicate_previous_status_id : issue.status_id;
    run(`UPDATE issues SET status_id = ?, duplicate_of_id = ?, duplicate_previous_status_id = ?,
      triage_snoozed_until = NULL, updated_at = ? WHERE id = ?`,
    canceled.id, target.id, previousStatus, nextIssueTimestamp(issue), issue.id);
    recordActivity(issue.id, actor.id, issue.duplicate_of_id ? 'changed the original issue for this duplicate' : 'marked this issue as a duplicate');
  }
  if (explanation) recordActivity(issue.id, actor.id, explanation, 'comment');
  if (!remove && !issue.duplicate_of_id) notifySubscribers(actor, issue, 'canceled');
  else if (explanation) notifySubscribers(actor, issue, 'comment');
  return [...teams];
}
