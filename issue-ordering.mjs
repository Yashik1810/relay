import { issuePositionGap, one, run } from './db.mjs';

function positionBounds(ids, anchorPosition, direction) {
  const excluded = JSON.stringify(ids);
  if (direction === 'before') {
    const neighbor = one(`SELECT MAX(manual_position) AS position FROM issues WHERE manual_position < ?
      AND id NOT IN (SELECT value FROM json_each(?))`, anchorPosition, excluded).position;
    return [neighbor ?? anchorPosition - issuePositionGap, anchorPosition];
  }
  const neighbor = one(`SELECT MIN(manual_position) AS position FROM issues WHERE manual_position > ?
    AND id NOT IN (SELECT value FROM json_each(?))`, anchorPosition, excluded).position;
  return [anchorPosition, neighbor ?? anchorPosition + issuePositionGap];
}

// Called inside the issue-edit transaction so a group change and the order change commit together.
export function reorderIssues(issues, anchor, direction) {
  const ordered = [...issues].sort((a, b) => a.manual_position - b.manual_position);
  const ids = ordered.map(issue => issue.id);
  let [lower, upper] = positionBounds(ids, anchor.manual_position, direction);
  if (ordered.every(issue => lower < issue.manual_position && issue.manual_position < upper)) return;
  if (upper - lower <= ordered.length) {
    run(`WITH ranked AS MATERIALIZED (SELECT id, ROW_NUMBER() OVER (ORDER BY manual_position, id) AS rank FROM issues)
      UPDATE issues SET manual_position = (SELECT rank * ? FROM ranked WHERE ranked.id = issues.id)`, issuePositionGap);
    const current = one('SELECT manual_position FROM issues WHERE id = ?', anchor.id);
    [lower, upper] = positionBounds(ids, current.manual_position, direction);
  }
  const gap = (upper - lower) / (ordered.length + 1);
  for (const [index, issue] of ordered.entries()) run('UPDATE issues SET manual_position = ?, manual_version = manual_version + 1 WHERE id = ?',
    lower + Math.floor(gap * (index + 1)), issue.id);
}
