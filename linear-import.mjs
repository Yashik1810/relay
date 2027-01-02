// Copies a Linear workspace into Relay. `fetch` only reads from Linear; `load` only writes to the local database.
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { customerStatuses } from './public/customer-fields.js';
import { externalUrl } from './validation.mjs';

const endpoint = 'https://api.linear.app/graphql';
const dataFile = name => fileURLToPath(new URL(`./data/${name}`, import.meta.url));
const ref = name => `${name} { id }`;
const refs = (name, first = 50) => `${name}(first: ${first}) { nodes { id } pageInfo { hasNextPage } }`;
const links = name => `${name}(first: 50) { nodes { id label url sortOrder } pageInfo { hasNextPage } }`;

// [connection, page size, fields, extra arguments]
export const collections = [
  ['users', 100, 'id name displayName active guest app', 'includeDisabled: true'],
  ['teams', 20, `id name key description color visibility timezone retiredAt archivedAt triageEnabled requirePriorityToLeaveTriage
    issueEstimationType issueEstimationAllowZero issueEstimationExtended defaultIssueEstimate ${ref('parent')} ${ref('defaultIssueState')} ${refs('members', 250)}`],
  ['workflowStates', 100, `id name color description position type archivedAt ${ref('team')}`],
  ['projectStatuses', 100, 'id name color description position type archivedAt'],
  ['projectLabels', 100, `id name color description isGroup groupType archivedAt ${ref('team')} ${ref('parent')}`],
  ['projects', 20, `id name description content color priority startDate targetDate updatedAt archivedAt trashed labelIds sortOrder
    ${ref('status')} ${ref('lead')} ${refs('teams')} ${refs('members', 100)} ${links('externalLinks')}`],
  ['projectMilestones', 100, `id name description targetDate sortOrder archivedAt ${ref('project')}`],
  ['projectUpdates', 50, `id body health createdAt updatedAt archivedAt ${ref('project')} ${ref('user')}`],
  ['projectRelations', 100, `id anchorType relatedAnchorType archivedAt ${ref('project')} ${ref('relatedProject')}`],
  ['cycles', 100, `id number name startsAt endsAt updatedAt archivedAt ${ref('team')}`],
  ['issueLabels', 100, `id name color description isGroup archivedAt ${ref('team')} ${ref('parent')}`],
  ['issues', 50, `id identifier number title description priority estimate dueDate createdAt updatedAt startedAt completedAt canceledAt archivedAt trashed
    snoozedUntilAt sortOrder subIssueSortOrder labelIds previousIdentifiers ${ref('team')} ${ref('state')} ${ref('assignee')} ${ref('creator')}
    ${ref('project')} ${ref('projectMilestone')} ${ref('cycle')} ${ref('parent')} ${refs('subscribers', 50)}`],
  ['issueRelations', 100, `id type archivedAt ${ref('issue')} ${ref('relatedIssue')}`],
  ['attachments', 100, `id title url updatedAt archivedAt ${ref('issue')}`],
  ['comments', 50, `id body createdAt updatedAt editedAt archivedAt issueId parentId ${ref('user')} externalUser { name } botActor { name }
    documentContent { id issue { id } document { id } }`],
  ['initiatives', 20, `id name description content status priority targetDate createdAt updatedAt archivedAt trashed
    ${ref('owner')} ${ref('creator')} ${ref('leadTeam')} ${ref('parentInitiative')} ${links('links')}`],
  ['initiativeToProjects', 100, `id archivedAt ${ref('initiative')} ${ref('project')}`],
  ['initiativeUpdates', 50, `id body health createdAt updatedAt archivedAt ${ref('initiative')} ${ref('user')}`],
  ['customers', 50, `id name domains revenue size archivedAt status { name } tier { displayName } ${ref('owner')}`],
  ['customerNeeds', 50, `id body priority createdAt updatedAt archivedAt ${ref('customer')} ${ref('issue')} ${ref('project')} ${ref('creator')}`],
  ['documents', 20, `id title content createdAt updatedAt archivedAt trashed ${ref('creator')} ${ref('owner')} ${ref('project')} ${ref('initiative')}
    ${ref('team')} issue { id team { id } } cycle { id team { id } } ${ref('parentDocument')} ${ref('personalUser')}`],
];

export const collectionQuery = ([name, size, fields, extra]) => `query($after: String) {
  ${name}(first: ${size}, after: $after, includeArchived: true${extra ? `, ${extra}` : ''}) { nodes { ${fields} } pageInfo { hasNextPage endCursor } }
}`;

export async function fetchWorkspace(key, { request = fetch, wait = ms => new Promise(done => setTimeout(done, ms)), log = () => {} } = {}) {
  async function ask(query, variables) {
    for (let attempt = 0; ; attempt++) {
      const response = await request(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({ query, variables }) });
      const result = await response.json().catch(() => ({}));
      const error = result.errors?.[0];
      if (response.ok && !error) return result.data;
      const limited = response.status === 429 || error?.extensions?.code === 'RATELIMITED';
      if ((limited || response.status >= 500) && attempt < 6) {
        log(limited ? 'Linear asked for a pause; waiting…' : 'Linear is not responding; trying again…');
        await wait(limited ? 60_000 : 2_000 * (attempt + 1));
        continue;
      }
      if (response.status === 401) throw new Error('Linear did not accept that key.');
      throw new Error(`Linear returned an error: ${error?.message || response.status}`);
    }
  }
  const snapshot = await ask('{ viewer { id } organization { id name } }');
  snapshot.fetchedAt = new Date().toISOString();
  snapshot.truncated = [];
  for (const collection of collections) {
    const [name] = collection;
    const query = collectionQuery(collection);
    const rows = new Map();
    for (let after = null; ;) {
      const page = (await ask(query, { after }))[name];
      for (const row of page.nodes) {
        for (const [field, value] of Object.entries(row)) {
          if (!value?.pageInfo) continue;
          if (value.pageInfo.hasNextPage) snapshot.truncated.push(`${name} ${row.identifier || row.name || row.id}: ${field}`);
          row[field] = value.nodes;
        }
        rows.set(row.id, row);
      }
      if (!page.pageInfo.hasNextPage) break;
      after = page.pageInfo.endCursor;
    }
    snapshot[name] = [...rows.values()];
    log(`${name}: ${rows.size}`);
  }
  return snapshot;
}

export function nearestColor(hex, allowed) {
  const [r, g, b] = (/^#?([0-9a-f]{6})/i.exec(hex || '')?.[1].match(/../g) || ['80', '80', '80']).map(part => parseInt(part, 16) / 255);
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  let color = 'gray';
  if (range > 0.12) {
    const hue = 60 * (max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4);
    color = hue < 20 || hue >= 320 ? 'rose' : hue < 70 ? 'gold' : hue < 170 ? 'green' : hue < 245 ? 'blue' : 'purple';
  }
  return allowed.includes(color) ? color : color === 'rose' && allowed.includes('gold') ? 'gold' : 'blue';
}

const dayIn = (time, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(time));
const nextDay = day => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);

// Linear cycles meet at an instant; Relay cycles are whole days that must not overlap within a team.
export function cycleDates(cycles, timezone) {
  let previous = '';
  return [...cycles].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(cycle => {
    let start = dayIn(cycle.startsAt, timezone);
    if (start <= previous) start = nextDay(previous);
    let end = dayIn(Date.parse(cycle.endsAt) - 1, timezone);
    if (end < start) end = start;
    previous = end;
    return { cycle, start, end };
  });
}

const clip = (value, limit) => { const text = (value || '').trim(); return [...text].length > limit ? `${[...text].slice(0, limit - 1).join('')}…` : text; };
const initials = name => name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => [...part][0]).join('').toUpperCase() || '?';
const healths = { onTrack: 'on_track', atRisk: 'at_risk', offTrack: 'off_track' };
const categories = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled'];
const labelColors = ['blue', 'purple', 'green', 'gold', 'rose'];
const usableTimezone = zone => { try { new Intl.DateTimeFormat('en', { timeZone: zone }); return zone || 'UTC'; } catch { return 'UTC'; } };

// Linear ids are kept as Relay ids, so loading again refreshes the same records instead of adding copies.
export function loadWorkspace(db, source, { dryRun = false } = {}) {
  const statements = new Map();
  const prepare = sql => { if (!statements.has(sql)) statements.set(sql, db.prepare(sql)); return statements.get(sql); };
  const run = (sql, ...values) => prepare(sql).run(...values);
  const one = (sql, ...values) => prepare(sql).get(...values);
  const all = (sql, ...values) => prepare(sql).all(...values);
  const imported = {};
  const notes = {};
  const note = (text, amount = 1) => { notes[text] = (notes[text] || 0) + amount; };
  const count = name => { imported[name] = (imported[name] || 0) + 1; };
  function put(table, row, { key = 'id', bump = '' } = {}) {
    const columns = Object.keys(row);
    const updates = columns.filter(column => column !== key).map(column => `${column} = excluded.${column}`);
    if (bump) updates.push(`${bump} = ${bump} + 1`);
    run(`INSERT INTO ${table}(${columns}) VALUES (${columns.map(() => '?')}) ON CONFLICT(${key}) DO UPDATE SET ${updates}`, ...Object.values(row));
  }
  const live = (rows, name) => rows.filter(row => {
    if (row.trashed) note(`${name} in Linear’s trash, left out`);
    return !row.trashed;
  });

  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 10000; BEGIN IMMEDIATE; PRAGMA defer_foreign_keys = ON;');
  try {
    const owner = one("SELECT person_id AS id FROM workspace_members WHERE role = 'owner'")?.id;
    if (!owner) throw new Error('Set up the Relay workspace owner before importing.');
    for (const team of source.teams) {
      if (one('SELECT id FROM teams WHERE code = ? COLLATE NOCASE AND id <> ?', team.key, team.id)) throw new Error(`Relay already has a different team using ${team.key}.`);
    }
    run('CREATE TABLE IF NOT EXISTS linear_comments (linear_id TEXT PRIMARY KEY, activity_id INTEGER NOT NULL REFERENCES activity(id) ON DELETE CASCADE)');

    // Teammates become members nobody can sign in as: the password hash is random and no email is stored.
    const people = new Map([[source.viewer.id, owner]]);
    function addPerson(id, name, { role = 'member', active = true } = {}) {
      put('people', { id, name: clip(name, 100), initials: initials(name), color: labelColors[people.size % labelColors.length] });
      run('INSERT OR IGNORE INTO accounts VALUES (?, ?, ?, ?)', id, `${id}@linear-import.invalid`, randomBytes(16).toString('hex'), randomBytes(64).toString('hex'));
      const inactiveSince = active ? null : source.fetchedAt;
      run(`INSERT INTO workspace_members(workspace_id, person_id, role, deactivated_at) VALUES (1, ?, ?, ?)
        ON CONFLICT(person_id) DO UPDATE SET role = excluded.role, deactivated_at = excluded.deactivated_at`, id, role, inactiveSince);
      people.set(id, id);
      return id;
    }
    for (const user of source.users) {
      if (user.id !== source.viewer.id) addPerson(user.id, user.name || user.displayName, { role: user.guest ? 'guest' : 'member', active: user.active && !user.app });
      count('people');
    }
    const person = item => item && people.get(item.id) || null;
    const outsider = name => {
      const id = `linear-${(name || 'unknown').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}`;
      return people.get(id) || addPerson(id, name || 'Linear (unknown author)', { active: false });
    };
    const author = item => person(item) || outsider();

    const teams = new Map(source.teams.map(team => [team.id, team]));
    for (const team of source.teams) {
      put('teams', { id: team.id, name: clip(team.name, 80), code: team.key.toUpperCase(), color: nearestColor(team.color, ['blue', 'green', 'gold']),
        visibility: team.visibility === 'public' ? 'workspace' : 'private', cycle_timezone: usableTimezone(team.timezone),
        description: clip(team.description, 500), retired_at: team.retiredAt || team.archivedAt || null });
      run('DELETE FROM team_members WHERE team_id = ?', team.id);
      for (const member of team.members) if (person(member)) run('INSERT OR IGNORE INTO team_members VALUES (?, ?)', team.id, person(member));
      const scale = { fibonacci: 'fibonacci', exponential: 'exponential', linear: 'sequential', tShirt: 'sizes' }[team.issueEstimationType];
      put('team_estimates', { team_id: team.id, estimate_enabled: Number(Boolean(scale)), estimate_scale: scale || 'fibonacci', estimate_extended: Number(team.issueEstimationExtended),
        estimate_allow_zero: Number(team.issueEstimationAllowZero), estimate_include_unestimated: Number(team.defaultIssueEstimate >= 1) }, { key: 'team_id' });
      count('teams');
    }
    for (const team of source.teams) run('UPDATE teams SET parent_id = ? WHERE id = ?', teams.has(team.parent?.id) ? team.parent.id : null, team.id);

    const usedStates = new Set(source.issues.filter(issue => !issue.trashed).map(issue => issue.state.id));
    const states = new Map();
    for (const team of source.teams) {
      const kept = source.workflowStates.filter(state => state.team.id === team.id && (usedStates.has(state.id) || !state.archivedAt && (state.type !== 'triage' || team.triageEnabled)))
        .map(state => ({ ...state, category: categories.includes(state.type) ? state.type : 'canceled' }))
        .sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category) || a.position - b.position);
      const names = new Set();
      kept.forEach((state, index) => {
        let name = clip(state.name, 60);
        while (names.has(name.toLowerCase())) name = `${clip(name, 50)} (${names.size})`;
        names.add(name.toLowerCase());
        put('statuses', { id: state.id, team_id: team.id, name, category: state.category, position: state.category === 'triage' ? -1 : index,
          color: nearestColor(state.color, ['gray', ...labelColors]), description: clip(state.description, 240) });
        states.set(state.id, state);
        count('statuses');
      });
      const initial = kept.find(state => state.id === team.defaultIssueState?.id) || kept.find(state => ['backlog', 'unstarted'].includes(state.category));
      if (initial) put('team_workflows', { team_id: team.id, default_status_id: initial.id }, { key: 'team_id' });
      if (kept.some(state => state.category === 'triage')) put('team_triage', { team_id: team.id, require_priority: Number(team.requirePriorityToLeaveTriage) }, { key: 'team_id' });
    }

    const projectStatuses = new Map();
    let statusPosition = one('SELECT COALESCE(MAX(position), -1) AS last FROM project_status_catalog').last;
    for (const status of [...source.projectStatuses].sort((a, b) => a.position - b.position)) {
      const current = one('SELECT id FROM project_status_catalog WHERE id = ? OR name = ? COLLATE NOCASE', status.id, status.name);
      if (!current) {
        const category = { backlog: 'planned', planned: 'planned', completed: 'completed', canceled: 'completed' }[status.type] || 'started';
        run('INSERT INTO project_status_catalog(id, name, category, color, description, position) VALUES (?, ?, ?, ?, ?, ?)', status.id, clip(status.name, 60), category,
          nearestColor(status.color, ['gray', ...labelColors]), clip(status.description, 240), ++statusPosition);
      }
      projectStatuses.set(status.id, current?.id || status.id);
      count('project statuses');
    }

    const projectGroups = new Map(source.projectLabels.filter(label => label.isGroup).map(label => [label.id, label]));
    for (const group of projectGroups.values()) {
      put('project_label_groups', { id: group.id, name: clip(group.name, 60), team_id: group.team?.id || null, selection_mode: group.groupType === 'multiSelect' ? 'multiple' : 'single', archived_at: group.archivedAt || null });
    }
    const projectLabels = new Set();
    for (const label of source.projectLabels) {
      if (label.isGroup) continue;
      put('project_labels', { id: label.id, name: clip(label.name, 60), color: nearestColor(label.color, labelColors), description: clip(label.description, 240),
        team_id: label.team?.id || null, archived_at: label.archivedAt || null, group_id: projectGroups.has(label.parent?.id) ? label.parent.id : null });
      projectLabels.add(label.id);
      count('project labels');
    }

    const issueRows = live(source.issues, 'issues').filter(issue => teams.has(issue.team.id) && states.has(issue.state.id));
    const projects = new Map(live(source.projects, 'projects').map(project => [project.id, project]));
    const projectTeams = new Map([...projects.values()].map(project => [project.id, new Set(project.teams.map(team => team.id).filter(id => teams.has(id)))]));
    for (const issue of issueRows) projectTeams.get(issue.project?.id)?.add(issue.team.id);
    for (const project of projects.values()) {
      put('projects', { id: project.id, name: clip(project.name, 100), description: project.content || '', status: projectStatuses.get(project.status.id), lead_id: person(project.lead),
        target_date: project.targetDate || null, color: nearestColor(project.color, ['gray', ...labelColors]), start_date: project.startDate || null, priority: project.priority || 0,
        archived_at: project.archivedAt || null, updated_at: project.updatedAt, summary: clip(project.description, 240) }, { bump: 'version' });
      for (const team of projectTeams.get(project.id)) run('INSERT OR IGNORE INTO project_teams VALUES (?, ?)', project.id, team);
      run('DELETE FROM project_members WHERE project_id = ?', project.id);
      for (const member of project.members) if (person(member)) run('INSERT OR IGNORE INTO project_members VALUES (?, ?)', project.id, person(member));
      run('DELETE FROM project_label_links WHERE project_id = ?', project.id);
      for (const label of project.labelIds) if (projectLabels.has(label)) run('INSERT INTO project_label_links VALUES (?, ?)', project.id, label);
      saveLinks('project', project.id, project.externalLinks, project.updatedAt);
      count('projects');
    }
    function saveLinks(kind, id, items, timestamp) {
      for (const [index, link] of [...items].sort((a, b) => a.sortOrder - b.sortOrder).entries()) {
        const url = safeUrl(link.url);
        if (url) put(`${kind}_resources`, { id: link.id, [`${kind}_id`]: id, name: clip(link.label, 100) || new URL(url).hostname, url, updated_at: timestamp, ...(kind === 'project' ? { position: index } : {}) });
      }
    }
    function safeUrl(url) {
      try { return externalUrl(url); } catch { note('links Relay can’t open, left out'); return null; }
    }
    const milestones = new Map();
    for (const milestone of [...source.projectMilestones].sort((a, b) => a.sortOrder - b.sortOrder)) {
      if (!projects.has(milestone.project?.id)) continue;
      if (milestone.archivedAt) { note('archived milestones, left out'); continue; }
      put('milestones', { id: milestone.id, project_id: milestone.project.id, name: clip(milestone.name, 100), description: milestone.description || '', target_date: milestone.targetDate || null, position: milestones.size });
      milestones.set(milestone.id, milestone.project.id);
      count('milestones');
    }
    for (const update of source.projectUpdates) {
      if (!projects.has(update.project?.id) || update.archivedAt) continue;
      put('project_updates', { id: update.id, project_id: update.project.id, author_id: author(update.user), health: healths[update.health], body: update.body, created_at: update.createdAt, updated_at: update.updatedAt });
      count('project updates');
    }
    for (const relation of source.projectRelations) {
      let pair = [relation.project?.id, relation.relatedProject?.id];
      if (relation.archivedAt || !pair.every(id => projects.has(id)) || pair[0] === pair[1]) continue;
      if (relation.anchorType === 'start' && relation.relatedAnchorType === 'end') pair = pair.reverse();
      run('INSERT OR IGNORE INTO project_dependencies VALUES (?, ?)', ...pair);
      count('project dependencies');
    }

    const cycles = new Map();
    for (const team of source.teams) {
      for (const { cycle, start, end } of cycleDates(source.cycles.filter(cycle => cycle.team.id === team.id), usableTimezone(team.timezone))) {
        put('cycles', { id: cycle.id, team_id: team.id, name: clip(cycle.name, 100) || `Cycle ${cycle.number}`, start_date: start, end_date: end, archived_at: cycle.archivedAt || null, updated_at: cycle.updatedAt }, { bump: 'version' });
        cycles.set(cycle.id, team.id);
        count('cycles');
      }
    }

    // Relay's issue labels have no groups, so a grouped label keeps its group in the name.
    const labelGroups = new Map(source.issueLabels.filter(label => label.isGroup).map(label => [label.id, label.name]));
    const labels = new Set();
    for (const label of source.issueLabels) {
      if (label.isGroup) continue;
      const group = labelGroups.get(label.parent?.id);
      put('labels', { id: label.id, name: clip(group ? `${group}: ${label.name}` : label.name, 60), color: nearestColor(label.color, labelColors), team_id: label.team?.id || null,
        description: clip(label.description, 240), archived_at: label.archivedAt || null });
      labels.add(label.id);
      count('labels');
    }

    const issues = new Map(issueRows.map(issue => [issue.id, issue]));
    const first = one('SELECT COALESCE(MAX(manual_position), 0) AS last FROM issues').last;
    [...issueRows].sort((a, b) => a.sortOrder - b.sortOrder).forEach((issue, index) => {
      const known = one('SELECT manual_position FROM issues WHERE id = ?', issue.id);
      const estimate = Number.isFinite(issue.estimate) ? Math.round(issue.estimate) : null;
      const project = projects.has(issue.project?.id) ? issue.project.id : null;
      const snoozed = Date.parse(issue.snoozedUntilAt || '');
      if ((issue.description || '').length > 20_000) note('issue descriptions longer than Relay’s editor allows (kept whole)');
      put('issues', { id: issue.id, identifier: issue.identifier, team_id: issue.team.id, title: issue.title, description: issue.description || '', status_id: issue.state.id, priority: issue.priority,
        assignee_id: person(issue.assignee), project_id: project, cycle_id: cycles.get(issue.cycle?.id) === issue.team.id ? issue.cycle.id : null, due_date: issue.dueDate || null, creator_id: author(issue.creator),
        archived_at: issue.archivedAt || null, created_at: issue.createdAt, updated_at: issue.updatedAt, milestone_id: project && milestones.get(issue.projectMilestone?.id) === project ? issue.projectMilestone.id : null,
        estimate: estimate >= 0 && estimate <= 64 ? estimate : null, triage_snoozed_until: states.get(issue.state.id).category === 'triage' && snoozed > Date.now() ? snoozed : null,
        manual_position: known?.manual_position ?? first + 1024 * (index + 1), sub_issue_position: Number.isFinite(issue.subIssueSortOrder) ? Math.round(issue.subIssueSortOrder) : null });
      // Relay's triggers stamp the import time; put Linear's own dates back.
      const completed = states.get(issue.state.id).category === 'completed';
      if (!known) {
        run('UPDATE issue_status_history SET occurred_at = ? WHERE issue_id = ?', Date.parse((completed ? issue.completedAt : issue.canceledAt || issue.startedAt) || issue.createdAt), issue.id);
        const moves = (issue.statusHistory || []).filter(move => states.has(move.stateId));
        if (moves.length) run('DELETE FROM issue_status_history WHERE issue_id = ?', issue.id);
        moves.forEach((move, position) => {
          const state = states.get(move.stateId);
          const previous = states.get(moves[position - 1]?.stateId);
          const finished = state.category === 'completed' && previous?.category !== 'completed' && (!previous || previous.team.id === state.team.id);
          run('INSERT INTO issue_status_history(issue_id, team_id, status_id, status_name, occurred_at, completed) VALUES (?, ?, ?, ?, ?, ?)',
            issue.id, state.team.id, state.id, clip(state.name, 60), Date.parse(move.at), Number(finished));
        });
      }
      if (completed && issue.completedAt) run('UPDATE issue_resolution_times SET completed_at = ? WHERE issue_id = ?', Date.parse(issue.completedAt), issue.id);
      run('DELETE FROM issue_labels WHERE issue_id = ?', issue.id);
      for (const label of issue.labelIds) if (labels.has(label)) run('INSERT INTO issue_labels VALUES (?, ?)', issue.id, label);
      for (const subscriber of issue.subscribers) if (person(subscriber)) run('INSERT OR IGNORE INTO issue_subscriptions VALUES (?, ?, 1)', issue.id, person(subscriber));
      count('issues');
    });
    for (const issue of issueRows) {
      run('UPDATE issues SET parent_id = ? WHERE id = ?', issues.has(issue.parent?.id) ? issue.parent.id : null, issue.id);
      for (const identifier of issue.previousIdentifiers) {
        if (!one('SELECT id FROM issues WHERE identifier = ?', identifier)) run('INSERT OR IGNORE INTO issue_aliases VALUES (?, ?, ?)', identifier, issue.id, issue.team.id);
      }
    }
    for (const team of source.teams) {
      const highest = source.issues.reduce((max, issue) => issue.team.id === team.id ? Math.max(max, issue.number) : max, 0);
      run('UPDATE teams SET sequence = MAX(sequence, ?) WHERE id = ?', highest, team.id);
    }

    const relations = source.issueRelations.filter(relation => !relation.archivedAt && issues.has(relation.issue?.id) && issues.has(relation.relatedIssue?.id) && relation.issue.id !== relation.relatedIssue.id);
    for (const relation of relations.sort((a, b) => Number(b.type === 'blocks') - Number(a.type === 'blocks'))) {
      if (relation.type === 'duplicate') run('UPDATE issues SET duplicate_of_id = ? WHERE id = ?', relation.relatedIssue.id, relation.issue.id);
      else run('INSERT OR IGNORE INTO issue_relations(id, source_id, target_id, kind) VALUES (?, ?, ?, ?)', relation.id, relation.issue.id, relation.relatedIssue.id, relation.type === 'blocks' ? 'blocks' : 'related');
      count('issue relations');
    }
    for (const attachment of source.attachments) {
      const url = issues.has(attachment.issue?.id) && !attachment.archivedAt && safeUrl(attachment.url);
      if (!url) continue;
      run('INSERT OR IGNORE INTO issue_resources VALUES (?, ?, ?, ?, ?)', attachment.id, attachment.issue.id, clip(attachment.title, 100) || new URL(url).hostname, url, attachment.updatedAt);
      count('issue links');
    }

    let initiativeNumber = one('SELECT last_initiative_number AS last FROM workspace WHERE id = 1').last;
    const initiatives = new Map(live(source.initiatives, 'initiatives').map(initiative => [initiative.id, initiative]));
    for (const initiative of [...initiatives.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      put('initiatives', { id: initiative.id, number: one('SELECT number FROM initiatives WHERE id = ?', initiative.id)?.number ?? ++initiativeNumber, name: clip(initiative.name, 100), summary: clip(initiative.description, 240),
        description: initiative.content || '', status: initiative.status, priority: initiative.priority || 0, owner_id: person(initiative.owner), team_id: teams.has(initiative.leadTeam?.id) ? initiative.leadTeam.id : null,
        target_date: initiative.targetDate || null, creator_id: author(initiative.creator), created_at: initiative.createdAt, updated_at: initiative.updatedAt, archived_at: initiative.archivedAt || null }, { bump: 'version' });
      saveLinks('initiative', initiative.id, initiative.links, initiative.updatedAt);
      count('initiatives');
    }
    run('UPDATE workspace SET last_initiative_number = ? WHERE id = 1', initiativeNumber);
    for (const initiative of initiatives.values()) if (initiatives.has(initiative.parentInitiative?.id)) run('INSERT OR IGNORE INTO initiative_hierarchy VALUES (?, ?)', initiative.parentInitiative.id, initiative.id);
    for (const link of source.initiativeToProjects) {
      if (!link.archivedAt && initiatives.has(link.initiative?.id) && projects.has(link.project?.id)) run('INSERT OR IGNORE INTO initiative_projects VALUES (?, ?)', link.initiative.id, link.project.id);
    }
    for (const update of source.initiativeUpdates) {
      if (!initiatives.has(update.initiative?.id) || update.archivedAt) continue;
      put('initiative_activity', { update_key: update.id, initiative_id: update.initiative.id, author_id: author(update.user), health: healths[update.health], body: update.body, created_at: update.createdAt, updated_at: update.updatedAt }, { key: 'update_key' });
      count('initiative updates');
    }

    // Snapshots saved by earlier versions have no customers.
    const customers = new Set();
    for (const customer of source.customers || []) {
      const name = clip(customer.name, 120);
      if (one('SELECT id FROM customer_accounts WHERE team_id IS NULL AND name = ? COLLATE NOCASE AND id <> ?', name, customer.id)) { note('customers with a name Relay already uses, left out'); continue; }
      const status = customer.status?.name.toLowerCase();
      if (!customerStatuses.some(item => item.id === status)) note('customers with a status Relay doesn’t have, added as Active');
      const website = customer.domains?.[0] ? URL.parse(`https://${customer.domains[0]}`)?.href : null;
      const known = one('SELECT website, notes FROM customer_accounts WHERE id = ?', customer.id);
      put('customer_accounts', { id: customer.id, team_id: null, name, website: website || known?.website || null, notes: known?.notes || '', status: customerStatuses.some(item => item.id === status) ? status : 'active',
        tier: clip(customer.tier?.displayName, 40) || null, revenue: customer.revenue ?? null, size: customer.size == null ? null : Math.round(customer.size), owner_id: person(customer.owner), archived_at: customer.archivedAt || null }, { bump: 'version' });
      customers.add(customer.id);
      count('customers');
    }
    for (const need of source.customerNeeds || []) {
      if (need.archivedAt) continue;
      const issue = issues.has(need.issue?.id) ? need.issue.id : null;
      const project = !issue && projects.has(need.project?.id) ? need.project.id : null;
      if (!customers.has(need.customer?.id) || !issue && !project) { note('customer requests without an imported issue or project, left out'); continue; }
      put('customer_needs', { id: need.id, customer_id: need.customer.id, issue_id: issue, project_id: project, body: need.body || '', important: Number(need.priority > 0), creator_id: author(need.creator),
        created_at: need.createdAt, updated_at: need.updatedAt }, { bump: 'version' });
      count('customer requests');
    }

    const documents = new Map(live(source.documents, 'documents').map(document => [document.id, document]));
    for (const document of documents.values()) {
      const parent = documents.has(document.parentDocument?.id) ? document.parentDocument.id : null;
      const team = document.team?.id || document.issue?.team.id || document.cycle?.team.id;
      const [kind, scope] = projects.has(document.project?.id) ? ['project', document.project.id] : initiatives.has(document.initiative?.id) ? ['initiative', document.initiative.id]
        : teams.has(team) ? ['team', team] : ['workspace', null];
      const writer = person(document.owner) || author(document.creator);
      const known = one('SELECT version FROM documents WHERE id = ?', document.id);
      const fields = { title: clip(document.title, 160) || 'Untitled', icon: 'document', body: document.content || '' };
      if (fields.body.length > 40_000) note('documents longer than Relay’s editor allows (kept whole)');
      put('documents', { id: document.id, parent_id: parent, owner_id: writer, scope_kind: parent ? null : kind, scope_id: parent ? null : scope, audience: document.personalUser ? 'private' : 'scope', ...fields,
        created_at: document.createdAt, updated_at: document.updatedAt, published_at: document.createdAt, archived_at: document.archivedAt || null }, { bump: 'version' });
      run('INSERT INTO document_revisions VALUES (?, ?, ?, ?, ?, ?, ?)', document.id, known ? known.version + 1 : 1, writer, fields.title, fields.icon, fields.body, document.updatedAt);
      count('documents');
    }

    const local = new Map(all('SELECT linear_id, activity_id FROM linear_comments').map(row => [row.linear_id, row.activity_id]));
    for (const comment of [...source.comments].sort((a, b) => Number(Boolean(a.parentId)) - Number(Boolean(b.parentId)) || a.createdAt.localeCompare(b.createdAt))) {
      if (comment.archivedAt) continue;
      const issue = comment.issueId || comment.documentContent?.issue?.id;
      const document = comment.documentContent?.document?.id;
      const writer = person(comment.user) || outsider(comment.externalUser?.name || comment.botActor?.name);
      if (issues.has(issue)) {
        const edited = comment.editedAt || null;
        if (local.has(comment.id)) run('UPDATE activity SET body = ?, edited_at = ? WHERE id = ?', comment.body, edited, local.get(comment.id));
        else {
          const id = Number(run("INSERT INTO activity(issue_id, actor_id, kind, body, created_at, edited_at, reply_to_id) VALUES (?, ?, 'comment', ?, ?, ?, ?)",
            issue, writer, comment.body, comment.createdAt, edited, local.get(comment.parentId) ?? null).lastInsertRowid);
          run('INSERT INTO linear_comments VALUES (?, ?)', comment.id, id);
          local.set(comment.id, id);
        }
        count('issue comments');
      } else if (documents.has(document)) {
        put('document_comments', { id: comment.id, document_id: document, author_id: writer, body: comment.body, created_at: comment.createdAt, updated_at: comment.updatedAt }, { bump: 'version' });
        count('document comments');
      } else note('comments on project or initiative updates, or on items left out (Relay has no place for them)');
    }
    for (const item of source.truncated) note(`incomplete list in Linear’s answer: ${item}`);

    const broken = all('PRAGMA foreign_key_check');
    if (broken.length) throw new Error(`The import would leave ${broken.length} broken references (first: ${broken[0].table} → ${broken[0].parent}).`);
    db.exec(dryRun ? 'ROLLBACK' : 'COMMIT');
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
  return { imported, notes };
}

function askForKey() {
  if (process.env.LINEAR_API_KEY) return process.env.LINEAR_API_KEY.trim();
  if (!process.stdin.isTTY) throw new Error('Run this in a terminal so it can ask for your Linear key.');
  process.stdout.write('Paste your Linear API key (it stays hidden and is not saved): ');
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  return new Promise((resolve, reject) => {
    let key = '';
    process.stdin.on('data', chunk => {
      for (const character of chunk) {
        if (character === '\u0003') { process.stdin.setRawMode(false); process.stdout.write('\n'); return reject(new Error('Canceled.')); }
        if (character === '\r' || character === '\n') { process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\n'); return resolve(key.replace(/\u001b\[20[01]~/g, '').trim()); }
        key = character === '\u007f' ? key.slice(0, -1) : key + character;
      }
    });
  });
}

async function main([command, ...options]) {
  const snapshotFile = dataFile('linear-snapshot.json');
  if (command === 'fetch') {
    const key = await askForKey();
    if (!key) throw new Error('No key was entered.');
    const snapshot = await fetchWorkspace(key, { log: console.log });
    writeFileSync(`${snapshotFile}.partial`, JSON.stringify(snapshot), { mode: 0o600 });
    chmodSync(`${snapshotFile}.partial`, 0o600);
    renameSync(`${snapshotFile}.partial`, snapshotFile);
    console.log(`\nSaved ${snapshot.organization.name} to data/linear-snapshot.json. Nothing was changed in Linear or Relay.`);
  } else if (command === 'load') {
    if (!existsSync(snapshotFile)) throw new Error('Run “node linear-import.mjs fetch” first.');
    const file = process.env.RELAY_DB || dataFile('relay.sqlite');
    if (!existsSync(file)) throw new Error('Start Relay once before importing.');
    const db = new DatabaseSync(file);
    const dryRun = options.includes('--dry-run');
    if (!dryRun) {
      const backup = `${file.replace(/\.sqlite$/, '')}-before-linear-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.sqlite`;
      db.prepare('VACUUM INTO ?').run(backup);
      chmodSync(backup, 0o600);
      console.log(`Backup: ${backup}`);
    }
    const { imported, notes } = loadWorkspace(db, JSON.parse(readFileSync(snapshotFile, 'utf8')), { dryRun });
    console.log(dryRun ? 'Dry run, nothing saved:' : 'Imported:');
    for (const [name, total] of Object.entries(imported)) console.log(`  ${total} ${name}`);
    for (const [text, total] of Object.entries(notes)) console.log(`  Note: ${total} ${text}`);
    db.close();
  } else console.log('Usage: node linear-import.mjs fetch | load [--dry-run]');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
