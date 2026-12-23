import { randomUUID } from 'node:crypto';
import { now, one, run, transaction } from './db.mjs';
import { estimateSettings, supportsEstimate } from './estimates.mjs';
import { canAssign, canSeeTeam } from './workspace.mjs';
import { assert, string } from './validation.mjs';

export function availableTemplate(actor, id, teamId) {
  assert(typeof id === 'string' && typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Template not found.', 404);
  const template = one('SELECT * FROM issue_templates WHERE id = ? AND archived_at IS NULL AND (team_id IS NULL OR team_id = ?)', id, teamId);
  assert(template, 'Template not found.', 404);
  return template;
}

function assignable(actor, team, person) {
  return team && typeof person === 'string' && canAssign(actor, team, person);
}

function normalizeConfig(actor, team, raw) {
  const title = string(raw.title ?? '', 200, 'Issue title', false);
  const description = string(raw.description ?? '', 20_000, 'Issue description', false);
  const { priority = null, estimate = null, status_id: status = null, assignee_id: assignee = null, project_id: project = null, label_ids: labels = [] } = raw;
  assert(priority === null || Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid priority.');
  assert(status === null || team && typeof status === 'string' && one("SELECT id FROM statuses WHERE id = ? AND team_id = ? AND category <> 'triage'", status, team.id), 'Choose a status in the template’s team.');
  assert(assignee === null || assignable(actor, team, assignee), 'Choose an assignee with access to the template’s team.');
  assert(project === null || team && typeof project === 'string' && one('SELECT project_id FROM project_teams WHERE project_id = ? AND team_id = ?', project, team.id), 'Choose a project in the template’s team.');
  assert(estimate === null || team && supportsEstimate(estimateSettings(team.id), estimate), 'Choose an estimate from the template team’s scale.');
  assert(Array.isArray(labels) && labels.length <= 200, 'Choose valid labels.');
  const labelIds = [...new Set(labels)];
  assert(labelIds.every(id => typeof id === 'string' && one('SELECT id FROM labels WHERE id = ? AND archived_at IS NULL AND (team_id IS NULL OR team_id = ?)', id, team?.id ?? null)), 'Choose active labels available to this template.');
  return { title, description, priority, estimate, status_id: status, assignee_id: assignee, project_id: project, label_ids: labelIds };
}

export function saveIssueTemplate(actor, input, id) {
  return transaction(() => {
    const current = id && one('SELECT * FROM issue_templates WHERE id = ?', id);
    assert(!id || current, 'Template not found.', 404);
    const teamId = current ? current.team_id : input.team_id ?? null;
    assert(teamId === null || typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Team not found.', 404);
    if (Object.hasOwn(input, 'archived')) {
      assert(current && typeof input.archived === 'boolean', 'Choose whether to archive or restore the template.');
      if (!input.archived) assertNameAvailable(current.name, teamId, id);
      const archived = input.archived ? current.archived_at || now() : null;
      run('UPDATE issue_templates SET archived_at = ? WHERE id = ?', archived, id);
      if (archived) run('DELETE FROM issue_template_defaults WHERE template_id = ?', id);
      return { id, teamId };
    }
    assert(!current || !Object.hasOwn(input, 'team_id') || input.team_id === teamId, 'The template’s scope cannot change.');
    const name = string(input.name, 60, 'Template name');
    assert(!current?.archived_at, 'Restore the template before editing it.', 409);
    assertNameAvailable(name, teamId, id);
    const team = teamId === null ? null : one('SELECT * FROM teams WHERE id = ?', teamId);
    const config = JSON.stringify(normalizeConfig(actor, team, input));
    const templateId = id ?? randomUUID();
    if (id) run('UPDATE issue_templates SET name = ?, config = ? WHERE id = ?', name, config, id);
    else run('INSERT INTO issue_templates(id, team_id, name, config) VALUES (?, ?, ?, ?)', templateId, teamId, name, config);
    return { id: templateId, teamId };
  });
}

function assertNameAvailable(name, teamId, id = '') {
  assert(!one('SELECT id FROM issue_templates WHERE team_id IS ? AND name = ? COLLATE NOCASE AND archived_at IS NULL AND id <> ?', teamId, name, id),
    'A template with that name already exists here.', 409);
}

export function setIssueTemplateDefaults(actor, teamId, input) {
  assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
  const entries = Object.entries(input);
  assert(entries.length && entries.every(([audience]) => ['member', 'intake'].includes(audience)), 'Choose a template audience.');
  transaction(() => {
    for (const [audience, id] of entries) {
      if (id === null) run('DELETE FROM issue_template_defaults WHERE team_id = ? AND audience = ?', teamId, audience);
      else {
        const template = availableTemplate(actor, id, teamId);
        run(`INSERT INTO issue_template_defaults VALUES (?, ?, ?)
          ON CONFLICT(team_id, audience) DO UPDATE SET template_id = excluded.template_id`, teamId, audience, template.id);
      }
    }
  });
}

export function issueTemplateInput(actor, input) {
  if (input.template_id == null) return input;
  const template = availableTemplate(actor, input.template_id, input.team_id);
  const config = JSON.parse(template.config);
  const team = one('SELECT * FROM teams WHERE id = ?', input.team_id);
  const defaults = { title: config.title, description: config.description, priority: config.priority };
  if (config.status_id && one("SELECT id FROM statuses WHERE id = ? AND team_id = ? AND category <> 'triage'", config.status_id, team.id)) defaults.status_id = config.status_id;
  if (assignable(actor, team, config.assignee_id)) defaults.assignee_id = config.assignee_id;
  if (config.project_id && one('SELECT project_id FROM project_teams WHERE project_id = ? AND team_id = ?', config.project_id, team.id)) defaults.project_id = config.project_id;
  if (supportsEstimate(estimateSettings(team.id), config.estimate)) defaults.estimate = config.estimate;
  defaults.label_ids = config.label_ids.filter(id => one('SELECT id FROM labels WHERE id = ? AND archived_at IS NULL AND (team_id IS NULL OR team_id = ?)', id, team.id));
  return { ...defaults, ...input };
}
