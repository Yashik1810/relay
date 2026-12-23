import { one, run } from './db.mjs';
import { estimateOptions, estimateScales } from './public/estimation.js';
import { canSeeTeam } from './workspace.mjs';
import { assert } from './validation.mjs';

export const estimateSettings = teamId => one('SELECT * FROM team_estimates WHERE team_id = ?', teamId);

export function supportsEstimate(settings, value) {
  return estimateOptions(settings).some(option => option.id === value);
}

export function configureEstimates(actor, teamId, input) {
  assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
  const { enabled, scale, extended, allow_zero: allowZero, include_unestimated: includeUnestimated } = input;
  assert(typeof scale === 'string' && Object.hasOwn(estimateScales, scale), 'Choose an estimate scale.');
  assert([enabled, extended, allowZero, includeUnestimated].every(value => typeof value === 'boolean'), 'Choose the estimate settings.');
  run(`INSERT INTO team_estimates(team_id, estimate_enabled, estimate_scale, estimate_extended, estimate_allow_zero, estimate_include_unestimated)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(team_id) DO UPDATE SET estimate_enabled = excluded.estimate_enabled,
      estimate_scale = excluded.estimate_scale, estimate_extended = excluded.estimate_extended,
      estimate_allow_zero = excluded.estimate_allow_zero, estimate_include_unestimated = excluded.estimate_include_unestimated`,
  teamId, Number(enabled), scale, Number(extended), Number(allowZero), Number(includeUnestimated));
}
