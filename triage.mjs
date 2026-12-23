import { all, one, run, transaction } from './db.mjs';
import { notifySubscribers } from './notifications.mjs';
import { activeCycleStatus, hasRolledOver } from './planning.mjs';
import { canSeeTeam, nextIssueTimestamp, recordActivity, teamReviewer } from './workspace.mjs';
import { assert, snoozeUntil, string } from './validation.mjs';
import { defaultIssueStatus } from './workflow.mjs';

export function triageStatus(teamId) {
  return one(`SELECT status.id, intake.require_priority FROM team_triage AS intake
    JOIN statuses AS status ON status.team_id = intake.team_id AND status.category = 'triage'
    WHERE intake.team_id = ?`, teamId);
}

export function intakeStatus(actor, teamId, requested) {
  assert(requested === undefined || typeof requested === 'boolean', 'Choose whether to submit to triage.');
  const status = triageStatus(teamId);
  assert(!requested || status, 'This team’s triage queue is disabled.', 409);
  return status && (requested || !teamReviewer(actor, teamId)) ? status.id : null;
}

export function configureTriage(actor, teamId, input) {
  assert(typeof input.enabled === 'boolean' && typeof input.require_priority === 'boolean', 'Choose the triage settings.');
  assert(one('SELECT id FROM teams WHERE id = ?', teamId), 'Team not found.', 404);
  transaction(() => {
    if (input.enabled) {
      run(`INSERT INTO team_triage VALUES (?, ?) ON CONFLICT(team_id)
        DO UPDATE SET require_priority = excluded.require_priority`, teamId, Number(input.require_priority));
      run(`INSERT OR IGNORE INTO statuses(id, team_id, name, category, position) VALUES (?, ?, 'Triage', 'triage', -1)`, `${teamId}-triage`, teamId);
      return;
    }
    const status = triageStatus(teamId);
    if (!status) return;
    const fallback = defaultStatus(teamId, 'backlog');
    for (const issue of all('SELECT id, updated_at FROM issues WHERE status_id = ?', status.id)) {
      run('UPDATE issues SET status_id = ?, triage_snoozed_until = NULL, updated_at = ? WHERE id = ?', fallback.id, nextIssueTimestamp(issue), issue.id);
      recordActivity(issue.id, actor.id, `moved this issue to ${fallback.name} when triage was turned off`);
    }
    run('DELETE FROM team_triage WHERE team_id = ?', teamId);
  });
}

function defaultStatus(teamId, category) {
  return one('SELECT * FROM statuses WHERE team_id = ? AND category = ? ORDER BY position LIMIT 1', teamId, category);
}

export function reviewTriage(actor, issueId, input) {
  return transaction(() => {
    const issue = one('SELECT * FROM issues WHERE id = ? OR identifier = ?', issueId, issueId);
    assert(issue && canSeeTeam(actor, issue.team_id), 'Issue not found.', 404);
    assert(teamReviewer(actor, issue.team_id), 'Only team reviewers can process this issue.', 403);
    const intake = triageStatus(issue.team_id);
    assert(intake && issue.status_id === intake.id && !issue.archived_at, 'This issue is no longer in triage.', 409);
    const action = input.action;
    assert(['accept', 'decline', 'duplicate', 'snooze', 'unsnooze'].includes(action), 'Choose a triage action.');
    if (action === 'snooze' || action === 'unsnooze') {
      const until = action === 'snooze' ? snoozeUntil(input.hours) : null;
      run('UPDATE issues SET triage_snoozed_until = ?, updated_at = ? WHERE id = ?', until, nextIssueTimestamp(issue), issue.id);
      recordActivity(issue.id, actor.id, until ? 'snoozed this issue in triage' : 'returned this issue to the triage queue');
      return issue.team_id;
    }

    let target;
    if (action === 'duplicate') {
      assert(typeof input.duplicate_of_id === 'string', 'Choose an existing issue.');
      target = one('SELECT * FROM issues WHERE id = ?', input.duplicate_of_id);
      assert(target && canSeeTeam(actor, target.team_id) && target.id !== issue.id && !target.archived_at && !target.duplicate_of_id,
        'Choose an accessible issue that is not archived or marked as a duplicate.');
    }

    const explanation = string(input.comment ?? '', 5_000, 'Comment', false);
    const accepted = action === 'accept';
    const status = accepted && input.status_id
      ? one("SELECT * FROM statuses WHERE id = ? AND team_id = ? AND category IN ('backlog', 'unstarted', 'started')", String(input.status_id), issue.team_id)
      : accepted ? defaultIssueStatus(issue.team_id) : defaultStatus(issue.team_id, 'canceled');
    assert(status, 'Choose a destination status from this team.');
    const priority = accepted ? input.priority ?? issue.priority : issue.priority;
    assert(Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid priority.');
    assert(!accepted || !intake.require_priority || priority > 0, 'Set a priority before accepting this issue.');
    const cycle = activeCycleStatus(status.category) && hasRolledOver(issue.cycle_id) ? null : issue.cycle_id;
    run(`UPDATE issues SET status_id = ?, priority = ?, duplicate_of_id = ?, cycle_id = ?, triage_snoozed_until = NULL, updated_at = ? WHERE id = ?`,
      status.id, priority, target?.id ?? null, cycle, nextIssueTimestamp(issue), issue.id);
    const description = accepted ? `accepted this issue into ${status.name}` : target ? 'marked this issue as a duplicate' : 'declined this issue in triage';
    recordActivity(issue.id, actor.id, description);
    if (explanation) recordActivity(issue.id, actor.id, explanation, 'comment');
    if (!accepted || explanation) notifySubscribers(actor, issue, accepted ? 'comment' : 'canceled');
    return issue.team_id;
  });
}
