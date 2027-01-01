import { filterFieldValues, replaceFilterValue } from './public/issue-filters.js';
import { createHash, randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { defaultProjectStatus, projectColorOptions, projectStatusCategories, projectViewScope } from './public/planning-views.js';
import { assert, string } from './validation.mjs';

export const projectStatus = id => typeof id === 'string' ? one('SELECT * FROM project_status_catalog WHERE id = ?', id) : undefined;

export function projectStatusStartDate(start, category, target, today) {
  return start || (category === 'started' && (!target || today <= target) ? today : null);
}

export function projectStatusChoices() {
  return all('SELECT * FROM project_status_catalog ORDER BY archived_at IS NOT NULL, position, id');
}

export function saveProjectStatus(actor, input, id) {
  assert(actor.role === 'owner', 'Workspace settings are available to the owner.', 403);
  return transaction(() => {
    const current = id && projectStatus(id);
    assert(!id || current, 'Project status not found.', 404);
    assert(!current || current.version === input.version, 'This status changed. Reopen it and try again.', 409);
    if (Object.hasOwn(input, 'archived')) {
      assert(current && typeof input.archived === 'boolean', 'Choose whether to archive or restore the status.');
      assert(!input.archived || id !== defaultProjectStatus, 'The default status must stay available.');
      if (Boolean(current.archived_at) !== input.archived) {
        run('UPDATE project_status_catalog SET archived_at = ?, version = version + 1 WHERE id = ?', input.archived ? now() : null, id);
      }
      return { id };
    }
    if (Object.hasOwn(input, 'direction')) {
      assert(current && !current.archived_at && ['earlier', 'later'].includes(input.direction), 'Choose an active status and a direction.');
      const statuses = projectStatusChoices().filter(status => !status.archived_at);
      const index = statuses.findIndex(status => status.id === id);
      const adjacent = statuses[index + (input.direction === 'earlier' ? -1 : 1)];
      if (adjacent) {
        run('UPDATE project_status_catalog SET position = ?, version = version + 1 WHERE id = ?', adjacent.position, id);
        run('UPDATE project_status_catalog SET position = ?, version = version + 1 WHERE id = ?', current.position, adjacent.id);
      }
      return { id };
    }
    assert(!current?.archived_at, 'Restore the status before editing it.', 409);
    const name = string(input.name, 60, 'Status name');
    assert(!one('SELECT id FROM project_status_catalog WHERE name = ? COLLATE NOCASE AND id <> ?', name, id || ''), 'A project status already has that name.', 409);
    const color = input.color ?? current?.color ?? 'gray';
    const description = string(input.description ?? '', 240, 'Description', false);
    const category = current?.category ?? input.category;
    assert(Object.hasOwn(projectColorOptions, color) && Object.hasOwn(projectStatusCategories, category), 'Choose a valid category and color.');
    assert(!current || input.category === undefined || input.category === current.category, 'The status category cannot change.');
    const key = current?.id ?? randomUUID();
    if (current) run('UPDATE project_status_catalog SET name = ?, color = ?, description = ?, version = version + 1 WHERE id = ?', name, color, description, key);
    else run(`INSERT INTO project_status_catalog (id, name, category, color, description, position)
      VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM project_status_catalog))`, key, name, category, color, description);
    return { id: key };
  });
}

export function replaceProjectStatus(actor, id, input, apply = false) {
  assert(actor.role === 'owner', 'Workspace settings are available to the owner.', 403);
  return transaction(() => {
    const source = projectStatus(id);
    const replacement = projectStatus(input.replacement_id);
    assert(source, 'Project status not found.', 404);
    assert(source.id !== defaultProjectStatus, 'The default status must stay available.');
    assert(replacement && replacement.id !== id && !replacement.archived_at, 'Choose another active status.');
    assert(source.version === input.version, 'This status changed. Reopen it and try again.', 409);
    const projects = all('SELECT id, version, start_date, target_date FROM projects WHERE status = ? ORDER BY id', id);
    const templates = all("SELECT id, version FROM project_templates WHERE json_extract(config, '$.status') = ? ORDER BY id", id);
    const views = all('SELECT id, version, config FROM views ORDER BY id').map(view => ({ ...view, config: JSON.parse(view.config) }))
      .filter(({ config }) => projectViewScope(config.scope) && filterFieldValues(config.filters, 'status').includes(id));
    const revision = createHash('sha256').update(JSON.stringify([source, replacement, projects, templates, views])).digest('hex');
    const impact = { projects: projects.length, templates: templates.length, views: views.length, revision,
      name: replacement.name, categoryChanged: source.category !== replacement.category };
    if (!apply) return impact;
    assert(input.revision === revision, 'Status replacement impact changed. Review the current changes and try again.', 409);
    const timestamp = now();
    for (const project of projects) {
      const start = projectStatusStartDate(project.start_date, replacement.category, project.target_date, timestamp.slice(0, 10));
      run('UPDATE projects SET status = ?, start_date = ?, updated_at = ?, version = version + 1 WHERE id = ?', replacement.id, start, timestamp, project.id);
    }
    for (const template of templates) run("UPDATE project_templates SET config = json_set(config, '$.status', ?), version = version + 1 WHERE id = ?", replacement.id, template.id);
    for (const { id: viewId, config } of views) {
      if (config.filters.status === id) config.filters.status = replacement.id;
      if (config.filters.rules) config.filters.rules = replaceFilterValue(config.filters.rules, 'status', value => value === id, replacement.id);
      run('UPDATE views SET config = ?, version = version + 1 WHERE id = ?', JSON.stringify(config), viewId);
    }
    run('UPDATE project_status_catalog SET archived_at = COALESCE(archived_at, ?), version = version + 1 WHERE id = ?', timestamp, source.id);
    return { id, ...impact };
  });
}
