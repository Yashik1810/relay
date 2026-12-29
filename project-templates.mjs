import { randomUUID } from 'node:crypto';
import { now, one, run, transaction } from './db.mjs';
import { defaultProjectStatus } from './public/planning-views.js';
import { projectStatus } from './project-statuses.mjs';
import { assert, string } from './validation.mjs';
import { canSeeTeam, requireActiveTeam } from './workspace.mjs';

export function projectMilestoneNames(values = []) {
  assert(Array.isArray(values) && values.length <= 20, 'Enter up to 20 milestones.');
  const names = values.map(value => string(value, 100, 'Milestone name'));
  assert(new Set(names.map(name => name.toLowerCase())).size === names.length, 'Milestone names must be unique.');
  return names;
}

export function saveProjectTemplate(actor, input, id) {
  assert(actor.role === 'owner', 'Workspace settings are available to the owner.', 403);
  return transaction(() => {
    const current = id && one('SELECT * FROM project_templates WHERE id = ?', id);
    assert(!id || current, 'Template not found.', 404);
    assert(!current || current.version === input.version, 'This template changed. Reopen it and try again.', 409);
    const teamId = current ? current.team_id : input.team_id ?? null;
    assert(teamId === null || typeof teamId === 'string' && canSeeTeam(actor, teamId), 'Team not found.', 404);
    if (teamId) requireActiveTeam(teamId);
    assert(!current || !Object.hasOwn(input, 'team_id') || input.team_id === teamId, 'The template’s scope cannot change.');
    const checkName = name => assert(!one(`SELECT id FROM project_templates WHERE team_id IS ? AND name = ? COLLATE NOCASE
      AND archived_at IS NULL AND id <> ?`, teamId, name, id || ''), 'A template with that name already exists here.', 409);
    if (Object.hasOwn(input, 'archived')) {
      assert(current && typeof input.archived === 'boolean', 'Choose whether to archive or restore the template.');
      if (!input.archived) checkName(current.name);
      run('UPDATE project_templates SET archived_at = ?, version = version + 1 WHERE id = ?', input.archived ? current.archived_at || now() : null, id);
      return { id, teamId };
    }
    assert(!current?.archived_at, 'Restore the template before editing it.', 409);
    const name = string(input.name, 60, 'Template name');
    checkName(name);
    const status = input.status ?? defaultProjectStatus;
    const priority = input.priority ?? 0;
    const selected = projectStatus(status);
    assert(selected && (!selected.archived_at || JSON.parse(current?.config || '{}').status === status), 'Choose an available project status.');
    assert(Number.isInteger(priority) && priority >= 0 && priority <= 4, 'Choose a valid project priority.');
    const config = JSON.stringify({
      name: string(input.project_name ?? '', 100, 'Project name', false),
      summary: string(input.summary ?? '', 240, 'Summary', false),
      description: string(input.description ?? '', 5_000, 'Description', false), status, priority,
      milestones: projectMilestoneNames(input.milestones),
    });
    const templateId = id ?? randomUUID();
    if (current) run('UPDATE project_templates SET name = ?, config = ?, version = version + 1 WHERE id = ?', name, config, id);
    else run('INSERT INTO project_templates (id, team_id, name, config) VALUES (?, ?, ?, ?)', templateId, teamId, name, config);
    return { id: templateId, teamId };
  });
}

export function projectTemplateInput(actor, input) {
  if (input.template_id == null) return input;
  assert(typeof input.template_id === 'string', 'Choose a valid project template.');
  const template = one('SELECT * FROM project_templates WHERE id = ? AND archived_at IS NULL', input.template_id);
  assert(template && (!template.team_id || canSeeTeam(actor, template.team_id) && Array.isArray(input.team_ids) && input.team_ids.includes(template.team_id)),
    'Template not found for this project.', 404);
  assert(template.version === input.template_version, 'This template changed. Reopen the project form and try again.', 409);
  const defaults = JSON.parse(template.config);
  if (projectStatus(defaults.status)?.archived_at) defaults.status = defaultProjectStatus;
  return { ...defaults, ...input };
}
