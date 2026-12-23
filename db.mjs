import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const filename = process.env.RELAY_DB || fileURLToPath(new URL('./data/relay.sqlite', import.meta.url));
if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
export const db = new DatabaseSync(filename);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, initials TEXT NOT NULL, color TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL, sequence INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS statuses (
    id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id), name TEXT NOT NULL,
    category TEXT NOT NULL, position INTEGER NOT NULL, UNIQUE(team_id, name), UNIQUE(team_id, id)
  );
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL,
    status TEXT NOT NULL, lead_id TEXT REFERENCES people(id), target_date TEXT, color TEXT NOT NULL,
    start_date TEXT, priority INTEGER NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 4)
  );
  CREATE TABLE IF NOT EXISTS project_teams (
    project_id TEXT REFERENCES projects(id), team_id TEXT REFERENCES teams(id),
    PRIMARY KEY(project_id, team_id)
  );
  CREATE TABLE IF NOT EXISTS project_dependencies (
    blocking_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    blocked_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    PRIMARY KEY(blocking_id, blocked_id),
    CHECK(blocking_id <> blocked_id)
  );
  CREATE INDEX IF NOT EXISTS dependencies_by_blocked ON project_dependencies(blocked_id);
  CREATE TABLE IF NOT EXISTS cycles (
    id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id), name TEXT NOT NULL,
    start_date TEXT NOT NULL, end_date TEXT NOT NULL, UNIQUE(team_id, id)
  );
  CREATE TABLE IF NOT EXISTS labels (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS issues (
    id TEXT PRIMARY KEY, identifier TEXT NOT NULL UNIQUE, team_id TEXT NOT NULL REFERENCES teams(id),
    title TEXT NOT NULL, description TEXT NOT NULL, status_id TEXT NOT NULL,
    priority INTEGER NOT NULL CHECK(priority BETWEEN 0 AND 4), assignee_id TEXT REFERENCES people(id),
    project_id TEXT, cycle_id TEXT, parent_id TEXT REFERENCES issues(id), due_date TEXT,
    creator_id TEXT NOT NULL REFERENCES people(id), archived_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    FOREIGN KEY(team_id, status_id) REFERENCES statuses(team_id, id),
    FOREIGN KEY(project_id, team_id) REFERENCES project_teams(project_id, team_id),
    FOREIGN KEY(team_id, cycle_id) REFERENCES cycles(team_id, id)
  );
  CREATE TABLE IF NOT EXISTS issue_labels (
    issue_id TEXT REFERENCES issues(id), label_id TEXT REFERENCES labels(id), PRIMARY KEY(issue_id, label_id)
  );
  CREATE TABLE IF NOT EXISTS issue_relations (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
    target_id TEXT NOT NULL REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('blocks', 'related')),
    CHECK(source_id <> target_id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS issue_relations_pair ON issue_relations(min(source_id, target_id), max(source_id, target_id));
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(id), actor_id TEXT NOT NULL REFERENCES people(id),
    kind TEXT NOT NULL CHECK(kind IN ('event', 'comment')), body TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS activity_issue ON activity(issue_id, id);
  CREATE TABLE IF NOT EXISTS views (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, config TEXT NOT NULL
  );
`);

export const all = (sql, ...args) => db.prepare(sql).all(...args);
export const one = (sql, ...args) => db.prepare(sql).get(...args);
export const run = (sql, ...args) => db.prepare(sql).run(...args);
export const now = () => new Date().toISOString();
export const legacyOwner = 'mira';

export function transaction(callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function day(offset) {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

transaction(() => {
  if (one('SELECT id FROM teams LIMIT 1')) return;
  for (const person of [
    ['mira', 'Mira Shah', 'MS', 'rose'], ['leo', 'Leo Morgan', 'LM', 'blue'],
    ['imani', 'Imani Brooks', 'IB', 'green'], ['theo', 'Theo Kim', 'TK', 'gold'],
  ]) run('INSERT INTO people VALUES (?, ?, ?, ?)', ...person);

  for (const team of [['studio', 'Product Studio', 'PRD', 'green', 18], ['platform', 'Platform', 'PLT', 'gold', 7]]) {
    run('INSERT INTO teams(id, name, code, color, sequence) VALUES (?, ?, ?, ?, ?)', ...team);
    const workflow = [
      ['backlog', 'Backlog', 'backlog'], ['todo', 'Todo', 'unstarted'],
      ['progress', 'In progress', 'started'],
      ...(team[0] === 'platform' ? [['review', 'In review', 'started']] : []),
      ['done', 'Done', 'completed'], ['canceled', 'Canceled', 'canceled'],
    ];
    for (const [position, [key, name, category]] of workflow.entries()) {
      run('INSERT INTO statuses(id, team_id, name, category, position) VALUES (?, ?, ?, ?, ?)', `${team[0]}-${key}`, team[0], name, category, position);
    }
  }

  for (const label of [['design', 'Design', 'rose'], ['bug', 'Bug', 'gold'], ['feature', 'Feature', 'green'], ['infra', 'Infrastructure', 'blue'], ['research', 'Research', 'purple']]) {
    run('INSERT INTO labels(id, name, color) VALUES (?, ?, ?)', ...label);
  }

  for (const [id, name, description, status, lead, target, color, teams] of [
    ['onboarding', 'Better onboarding', 'Help new teams get to their first meaningful action sooner.', 'In progress', 'mira', day(16), 'green', ['studio', 'platform']],
    ['reliability', 'Platform reliability', 'Give the team a clearer picture of service health and make incidents easier to resolve.', 'In progress', 'leo', day(29), 'gold', ['platform']],
    ['library', 'Component library', 'Bring shared patterns into one maintained component library.', 'Planned', 'imani', day(43), 'purple', ['studio']],
  ]) {
    run('INSERT INTO projects(id, name, description, status, lead_id, target_date, color, start_date, priority) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, name, description, status, lead, target, color, status === 'In progress' ? day(-10) : day(5), status === 'In progress' ? 2 : 3);
    for (const team of teams) run('INSERT INTO project_teams VALUES (?, ?)', id, team);
  }

  for (const cycle of [
    ['studio-12', 'studio', 'Cycle 12', day(-17), day(-4)], ['studio-13', 'studio', 'Cycle 13', day(-3), day(10)],
    ['studio-14', 'studio', 'Cycle 14', day(11), day(24)], ['platform-7', 'platform', 'Cycle 7', day(-3), day(10)],
    ['platform-8', 'platform', 'Cycle 8', day(11), day(24)],
  ]) run('INSERT INTO cycles VALUES (?, ?, ?, ?, ?)', ...cycle);

  const issues = [
    ['PRD-18', 'studio', 'Design the welcome checklist', 'progress', 2, 'mira', 'onboarding', 'studio-13', 'design', 'Define the steps a new workspace needs to get started. Include a way to skip steps that are optional.', day(4)],
    ['PRD-17', 'studio', 'Clarify the invitation flow', 'todo', 2, 'imani', 'onboarding', 'studio-13', 'design', 'Make it easier to understand who will receive an invitation and what happens after it’s sent.'],
    ['PRD-16', 'studio', 'Document empty states for new teams', 'progress', 3, 'imani', 'library', 'studio-13', 'design', 'Collect examples for a new issue list, a project with no work, and an empty search result.'],
    ['PRD-15', 'studio', 'Interview teams after their first week', 'backlog', 3, 'mira', 'onboarding', null, 'research', 'Find the moments where teams slow down or lose context in their first week.'],
    ['PRD-14', 'studio', 'Publish the first-run copy guide', 'done', 3, 'mira', 'onboarding', 'studio-12', 'design', 'The copy guide covers invitations, initial setup, and the first team issue.'],
    ['PRD-13', 'studio', 'Add a reusable activity timeline', 'backlog', 4, 'theo', 'library', null, 'feature', 'Create a common timeline pattern for events and notes across the product.'],
    ['PRD-12', 'studio', 'Prototype team switching', 'todo', 3, null, null, null, 'design', 'Explore how users switch between teams on small screens.'],
    ['PRD-11', 'studio', 'Collect welcome checklist examples', 'done', 4, 'theo', 'onboarding', 'studio-13', 'research', 'Compile examples of onboarding steps with clear completion criteria.'],
    ['PLT-7', 'platform', 'Fix duplicate welcome emails', 'progress', 1, 'leo', 'onboarding', 'platform-7', 'bug', 'A delivery retry can send the welcome email twice. Record the send once per signup.', day(2)],
    ['PLT-6', 'platform', 'Add queue latency to the dashboard', 'review', 2, 'theo', 'reliability', 'platform-7', 'infra', 'Show median and p95 queue latency alongside job throughput.'],
    ['PLT-5', 'platform', 'Write the worker recovery checklist', 'todo', 3, 'leo', 'reliability', 'platform-7', 'infra', 'Capture the steps for inspecting and restarting a stalled worker.'],
    ['PLT-4', 'platform', 'Measure retries during signup', 'backlog', 0, null, 'onboarding', null, 'research', 'Establish a baseline for retry frequency before changing the signup process.'],
    ['PLT-3', 'platform', 'Tag worker logs by environment', 'done', 3, 'theo', 'reliability', 'platform-7', 'infra', 'Add a common environment tag to logs for all worker services.'],
  ];
  for (const [identifier, team, title, status, priority, assignee, project, cycle, label, description, due = null] of issues) {
    const date = `${day(-6)}T09:00:00.000Z`;
    run(`INSERT INTO issues(id, identifier, team_id, title, description, status_id, priority, assignee_id,
      project_id, cycle_id, parent_id, due_date, creator_id, archived_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      identifier, identifier, team, title, description, `${team}-${status}`, priority, assignee, project, cycle, null, due, legacyOwner, date, date);
    run('INSERT INTO issue_labels VALUES (?, ?)', identifier, label);
    run('INSERT INTO activity(issue_id, actor_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?)', identifier, legacyOwner, 'event', 'created this issue', date);
  }
  run('UPDATE issues SET parent_id = ? WHERE id = ?', 'PRD-18', 'PRD-11');
  run('INSERT INTO activity(issue_id, actor_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?)',
    'PRD-18', 'imani', 'comment', 'The checklist should stay accessible after dismissal so teams can return to it later.', `${day(-2)}T11:00:00.000Z`);
  run('INSERT INTO views(id, name, config) VALUES (?, ?, ?)', 'high-priority', 'High priority', JSON.stringify({ scope: 'issues', tab: 'all', layout: 'list', filters: { priority: 'high' } }));
});

transaction(() => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace (
      id INTEGER PRIMARY KEY CHECK(id = 1), name TEXT NOT NULL
    );
    INSERT OR IGNORE INTO workspace (id, name) VALUES (1, 'Fieldwork Studio');
    CREATE TABLE IF NOT EXISTS accounts (
      person_id TEXT PRIMARY KEY REFERENCES people(id), email TEXT NOT NULL UNIQUE,
      password_salt TEXT NOT NULL, password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspace_members (
      workspace_id INTEGER NOT NULL REFERENCES workspace(id), person_id TEXT PRIMARY KEY REFERENCES accounts(person_id),
      role TEXT NOT NULL CHECK(role IN ('owner', 'member', 'guest'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS workspace_owner ON workspace_members(workspace_id) WHERE role = 'owner';
    CREATE TABLE IF NOT EXISTS team_members (
      team_id TEXT NOT NULL REFERENCES teams(id), person_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      PRIMARY KEY(team_id, person_id)
    );
    CREATE TABLE IF NOT EXISTS favorites (
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      kind TEXT NOT NULL CHECK(kind IN ('issue', 'team', 'project', 'cycle', 'view', 'initiative')),
      resource_id TEXT NOT NULL,
      PRIMARY KEY(person_id, kind, resource_id)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES accounts(person_id),
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS invitations (
      id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, workspace_id INTEGER NOT NULL REFERENCES workspace(id),
      email TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('member', 'guest')),
      expires_at INTEGER NOT NULL, accepted_at INTEGER, revoked_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS invitation_teams (
      invitation_id TEXT NOT NULL REFERENCES invitations(id), team_id TEXT NOT NULL REFERENCES teams(id),
      PRIMARY KEY(invitation_id, team_id)
    );
  `);
  if (!all('PRAGMA table_info(teams)').some(column => column.name === 'visibility')) {
    db.exec("ALTER TABLE teams ADD COLUMN visibility TEXT NOT NULL DEFAULT 'workspace' CHECK(visibility IN ('workspace', 'private'))");
  }
  if (!all('PRAGMA table_info(views)').some(column => column.name === 'owner_id')) {
    db.exec('ALTER TABLE views ADD COLUMN owner_id TEXT REFERENCES people(id)');
    run('UPDATE views SET owner_id = ?', legacyOwner);
  }
});

transaction(() => {
  const columns = new Set(all('PRAGMA table_info(issues)').map(column => column.name));
  if (!columns.has('triage_snoozed_until')) db.exec('ALTER TABLE issues ADD COLUMN triage_snoozed_until INTEGER');
  if (!columns.has('duplicate_of_id')) db.exec('ALTER TABLE issues ADD COLUMN duplicate_of_id TEXT REFERENCES issues(id)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS team_triage (
      team_id TEXT PRIMARY KEY REFERENCES teams(id),
      require_priority INTEGER NOT NULL CHECK(require_priority IN (0, 1))
    );
    CREATE TABLE IF NOT EXISTS issue_subscriptions (
      issue_id TEXT NOT NULL REFERENCES issues(id), person_id TEXT NOT NULL REFERENCES people(id),
      subscribed INTEGER NOT NULL CHECK(subscribed IN (0, 1)), PRIMARY KEY(issue_id, person_id)
    );
    CREATE INDEX IF NOT EXISTS issue_subscriptions_person ON issue_subscriptions(person_id, subscribed);
    CREATE TABLE IF NOT EXISTS inbox_notifications (
      issue_id TEXT NOT NULL REFERENCES issues(id), person_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      actor_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      kind TEXT NOT NULL CHECK(kind IN ('assigned', 'comment', 'completed', 'canceled')),
      updated_at INTEGER NOT NULL, read_at INTEGER, snoozed_until INTEGER,
      PRIMARY KEY(issue_id, person_id)
    );
    CREATE INDEX IF NOT EXISTS inbox_notifications_person ON inbox_notifications(person_id, updated_at DESC);
  `);
  if (!columns.has('triage_snoozed_until')) db.exec(`
    INSERT OR IGNORE INTO issue_subscriptions SELECT id, creator_id, 1 FROM issues;
    INSERT OR IGNORE INTO issue_subscriptions SELECT id, assignee_id, 1 FROM issues WHERE assignee_id IS NOT NULL;
  `);
});

transaction(() => {
  const columns = new Set(all('PRAGMA table_info(statuses)').map(column => column.name));
  if (!columns.has('color')) db.exec("ALTER TABLE statuses ADD COLUMN color TEXT NOT NULL DEFAULT 'default'");
  if (!columns.has('description')) db.exec("ALTER TABLE statuses ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  const labelColumns = new Set(all('PRAGMA table_info(labels)').map(column => column.name));
  if (!labelColumns.has('team_id')) db.exec('ALTER TABLE labels ADD COLUMN team_id TEXT REFERENCES teams(id)');
  if (!labelColumns.has('description')) db.exec("ALTER TABLE labels ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  if (!labelColumns.has('archived_at')) db.exec('ALTER TABLE labels ADD COLUMN archived_at TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS team_workflows (
      team_id TEXT PRIMARY KEY REFERENCES teams(id),
      default_status_id TEXT NOT NULL,
      FOREIGN KEY(team_id, default_status_id) REFERENCES statuses(team_id, id)
    );
    CREATE INDEX IF NOT EXISTS issues_status ON issues(status_id);
  `);
});

transaction(() => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS milestones (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL,
      description TEXT NOT NULL, target_date TEXT
    );
    CREATE INDEX IF NOT EXISTS milestones_project ON milestones(project_id);
    CREATE TABLE IF NOT EXISTS cycle_rollover_settings (
      team_id TEXT PRIMARY KEY REFERENCES teams(id), enabled_from TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cycle_rollovers (
      cycle_id TEXT PRIMARY KEY REFERENCES cycles(id), next_cycle_id TEXT NOT NULL REFERENCES cycles(id),
      total INTEGER NOT NULL, completed INTEGER NOT NULL, carried INTEGER NOT NULL, recorded_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cycle_schedules (
      team_id TEXT PRIMARY KEY REFERENCES teams(id), enabled_from TEXT NOT NULL,
      duration_weeks INTEGER NOT NULL CHECK(duration_weeks BETWEEN 1 AND 8),
      cooldown_weeks INTEGER NOT NULL CHECK(cooldown_weeks BETWEEN 0 AND 4),
      upcoming_count INTEGER NOT NULL CHECK(upcoming_count BETWEEN 1 AND 15)
    );
    CREATE TABLE IF NOT EXISTS project_updates (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
      author_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      health TEXT NOT NULL CHECK(health IN ('on_track', 'at_risk', 'off_track')),
      body TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS project_updates_project ON project_updates(project_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS issue_aliases (
      identifier TEXT PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(id),
      team_id TEXT NOT NULL REFERENCES teams(id)
    );
    CREATE INDEX IF NOT EXISTS issue_aliases_issue ON issue_aliases(issue_id);
    INSERT OR IGNORE INTO people VALUES ('cycle-rollover', 'Cycle automation', 'CA', 'blue');
  `);
  if (!all('PRAGMA table_info(issues)').some(column => column.name === 'milestone_id')) {
    db.exec('ALTER TABLE issues ADD COLUMN milestone_id TEXT REFERENCES milestones(id)');
  }
  db.exec('CREATE INDEX IF NOT EXISTS issues_milestone ON issues(milestone_id)');
});

transaction(() => {
  if (!all('PRAGMA table_info(issues)').some(column => column.name === 'estimate')) {
    db.exec('ALTER TABLE issues ADD COLUMN estimate INTEGER CHECK(estimate BETWEEN 0 AND 64)');
  }
  const rolloverColumns = new Set(all('PRAGMA table_info(cycle_rollovers)').map(column => column.name));
  for (const column of ['effort_total', 'effort_completed', 'effort_carried']) {
    if (!rolloverColumns.has(column)) db.exec(`ALTER TABLE cycle_rollovers ADD COLUMN ${column} INTEGER`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS team_estimates (
    team_id TEXT PRIMARY KEY REFERENCES teams(id),
    estimate_enabled INTEGER NOT NULL CHECK(estimate_enabled IN (0, 1)),
    estimate_scale TEXT NOT NULL CHECK(estimate_scale IN ('fibonacci', 'exponential', 'sequential', 'sizes')),
    estimate_extended INTEGER NOT NULL CHECK(estimate_extended IN (0, 1)),
    estimate_allow_zero INTEGER NOT NULL CHECK(estimate_allow_zero IN (0, 1)),
    estimate_include_unestimated INTEGER NOT NULL CHECK(estimate_include_unestimated IN (0, 1))
  )`);
});

transaction(() => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS issue_templates (
      id TEXT PRIMARY KEY,
      team_id TEXT REFERENCES teams(id),
      name TEXT NOT NULL,
      config TEXT NOT NULL CHECK(json_valid(config)),
      archived_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS issue_templates_active_name
      ON issue_templates(COALESCE(team_id, ''), name COLLATE NOCASE) WHERE archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS issue_template_defaults (
      team_id TEXT NOT NULL REFERENCES teams(id),
      audience TEXT NOT NULL CHECK(audience IN ('member', 'intake')),
      template_id TEXT NOT NULL REFERENCES issue_templates(id),
      PRIMARY KEY(team_id, audience)
    );
  `);
  if (!all('PRAGMA table_info(issues)').some(column => column.name === 'template_id')) {
    db.exec('ALTER TABLE issues ADD COLUMN template_id TEXT REFERENCES issue_templates(id)');
  }
});

transaction(() => {
  const projectColumns = new Set(all('PRAGMA table_info(projects)').map(column => column.name));
  if (!projectColumns.has('start_date')) db.exec('ALTER TABLE projects ADD COLUMN start_date TEXT');
  if (!projectColumns.has('priority')) db.exec('ALTER TABLE projects ADD COLUMN priority INTEGER NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 4)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS initiatives (
      id TEXT PRIMARY KEY, number INTEGER NOT NULL UNIQUE, name TEXT NOT NULL, summary TEXT NOT NULL, description TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Proposed', 'Planned', 'Active', 'Completed', 'Canceled')),
      priority INTEGER NOT NULL CHECK(priority BETWEEN 0 AND 4), owner_id TEXT REFERENCES workspace_members(person_id),
      team_id TEXT REFERENCES teams(id), target_date TEXT, creator_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived_at TEXT
    );
    CREATE TABLE IF NOT EXISTS initiative_projects (
      initiative_id TEXT NOT NULL REFERENCES initiatives(id), project_id TEXT NOT NULL REFERENCES projects(id),
      PRIMARY KEY(initiative_id, project_id)
    );
    CREATE TABLE IF NOT EXISTS initiative_activity (
      id INTEGER PRIMARY KEY, initiative_id TEXT NOT NULL REFERENCES initiatives(id), author_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      health TEXT CHECK(health IN ('on_track', 'at_risk', 'off_track')), body TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS initiative_activity_index ON initiative_activity(initiative_id, id DESC);
  `);
  if (!all('PRAGMA table_info(initiative_activity)').some(column => column.name === 'project_id')) db.exec('ALTER TABLE initiative_activity ADD COLUMN project_id TEXT REFERENCES projects(id)');
  const favorites = one("SELECT sql FROM sqlite_schema WHERE name = 'favorites'");
  if (!favorites.sql.includes("'initiative'")) db.exec(`
    CREATE TABLE favorites_with_initiatives (
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      kind TEXT NOT NULL CHECK(kind IN ('issue', 'team', 'project', 'cycle', 'view', 'initiative')),
      resource_id TEXT NOT NULL, PRIMARY KEY(person_id, kind, resource_id)
    );
    INSERT INTO favorites_with_initiatives SELECT * FROM favorites ORDER BY rowid;
    DROP TABLE favorites;
    ALTER TABLE favorites_with_initiatives RENAME TO favorites;
  `);
});
