import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const filename = process.env.RELAY_DB || fileURLToPath(new URL('./data/relay.sqlite', import.meta.url));
const readOnly = process.env.RELAY_DB_READ_ONLY === '1';
if (!readOnly && filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
export const db = new DatabaseSync(filename, { readOnly });
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
if (!readOnly) db.exec(`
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
  CREATE TABLE IF NOT EXISTS project_resources (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL, url TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS resources_by_project ON project_resources(project_id);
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
  CREATE TABLE IF NOT EXISTS issue_resources (
    id TEXT PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    name TEXT NOT NULL, url TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(issue_id, url)
  );
  CREATE TABLE IF NOT EXISTS home_resources (
    id TEXT PRIMARY KEY, team_id TEXT REFERENCES teams(id) ON DELETE CASCADE,
    issue_id TEXT REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
    project_id TEXT REFERENCES projects(id) ON DELETE CASCADE, url TEXT, name TEXT,
    pinned INTEGER NOT NULL DEFAULT 1 CHECK(pinned IN (0, 1)), updated_at TEXT NOT NULL,
    CHECK((issue_id IS NOT NULL) + (project_id IS NOT NULL) + (url IS NOT NULL) = 1)
  );
  CREATE INDEX IF NOT EXISTS home_resources_by_team ON home_resources(team_id);
  CREATE UNIQUE INDEX IF NOT EXISTS home_resources_issue ON home_resources(COALESCE(team_id, ''), issue_id) WHERE issue_id IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS home_resources_project ON home_resources(COALESCE(team_id, ''), project_id) WHERE project_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS home_layouts (
    scope TEXT PRIMARY KEY, team_id TEXT UNIQUE REFERENCES teams(id) ON DELETE CASCADE,
    config TEXT NOT NULL CHECK(json_valid(config)), version INTEGER NOT NULL DEFAULT 1,
    CHECK(scope = CASE WHEN team_id IS NULL THEN 'workspace' ELSE 'team/' || team_id END)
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
export const issuePositionGap = 1024;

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

if (!readOnly) transaction(() => {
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
  ]) run('INSERT INTO cycles(id, team_id, name, start_date, end_date) VALUES (?, ?, ?, ?, ?)', ...cycle);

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

if (!readOnly) transaction(() => {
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
    CREATE TABLE IF NOT EXISTS review_navigation (
      person_id TEXT PRIMARY KEY REFERENCES workspace_members(person_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS review_connection_requests (
      person_id TEXT PRIMARY KEY REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      requested_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS team_members (
      team_id TEXT NOT NULL REFERENCES teams(id), person_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      PRIMARY KEY(team_id, person_id)
    );
    CREATE TABLE IF NOT EXISTS team_owners (
      team_id TEXT NOT NULL, person_id TEXT NOT NULL,
      PRIMARY KEY(team_id, person_id),
      FOREIGN KEY(team_id, person_id) REFERENCES team_members(team_id, person_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS team_issue_defaults (
      team_id TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
      view_id TEXT REFERENCES views(id) ON DELETE SET NULL,
      tab TEXT NOT NULL CHECK(tab IN ('all', 'active', 'backlog')),
      layout TEXT NOT NULL CHECK(layout IN ('list', 'board')),
      version INTEGER NOT NULL DEFAULT 1
    );
    CREATE TRIGGER IF NOT EXISTS clear_deleted_team_default_view BEFORE DELETE ON views BEGIN
      UPDATE team_issue_defaults SET view_id = NULL, version = version + 1 WHERE view_id = OLD.id;
    END;
    CREATE TABLE IF NOT EXISTS issue_drafts (
      owner_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      team_id TEXT NOT NULL REFERENCES teams(id),
      values_json TEXT,
      version INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      submitted_issue_id TEXT REFERENCES issues(id) ON UPDATE CASCADE ON DELETE SET NULL,
      PRIMARY KEY(owner_id, id)
    );
    CREATE INDEX IF NOT EXISTS issue_drafts_active ON issue_drafts(owner_id, updated_at DESC) WHERE values_json IS NOT NULL;
    CREATE TABLE IF NOT EXISTS favorites (
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      kind TEXT NOT NULL CHECK(kind IN ('issue', 'team', 'project', 'cycle', 'view', 'initiative')),
      resource_id TEXT NOT NULL,
      PRIMARY KEY(person_id, kind, resource_id)
    );
    CREATE TABLE IF NOT EXISTS favorite_folders (
      id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      name TEXT NOT NULL COLLATE NOCASE, position INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY(person_id, id), UNIQUE(person_id, name)
    );
    CREATE TABLE IF NOT EXISTS favorite_placements (
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      kind TEXT NOT NULL, resource_id TEXT NOT NULL, folder_id TEXT, position INTEGER,
      PRIMARY KEY(person_id, kind, resource_id), FOREIGN KEY(person_id, folder_id) REFERENCES favorite_folders(person_id, id)
    );
    CREATE INDEX IF NOT EXISTS favorite_placements_folder ON favorite_placements(person_id, folder_id, position);
    CREATE TRIGGER IF NOT EXISTS remove_favorite_placement AFTER DELETE ON favorites BEGIN
      DELETE FROM favorite_placements WHERE person_id = OLD.person_id AND kind = OLD.kind AND resource_id = OLD.resource_id;
    END;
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
  if (!all('PRAGMA table_info(teams)').some(column => column.name === 'parent_id')) {
    db.exec('ALTER TABLE teams ADD COLUMN parent_id TEXT REFERENCES teams(id) ON DELETE SET NULL');
  }
  const viewColumns = new Set(all('PRAGMA table_info(views)').map(column => column.name));
  db.exec(`CREATE TABLE IF NOT EXISTS project_members (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    PRIMARY KEY(project_id, person_id)
  )`);
  if (!viewColumns.has('owner_id')) {
    db.exec('ALTER TABLE views ADD COLUMN owner_id TEXT REFERENCES people(id)');
    run('UPDATE views SET owner_id = ?', legacyOwner);
  }
  if (!viewColumns.has('visibility')) db.exec("ALTER TABLE views ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private', 'workspace', 'team'))");
  if (!viewColumns.has('share_team_id')) db.exec('ALTER TABLE views ADD COLUMN share_team_id TEXT REFERENCES teams(id)');
  if (!viewColumns.has('version')) db.exec('ALTER TABLE views ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
  if (!viewColumns.has('project_position')) db.exec('ALTER TABLE views ADD COLUMN project_position INTEGER');
  db.exec(`CREATE TABLE IF NOT EXISTS saved_view_positions (
    person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    view_id TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY(person_id, view_id)
  )`);
});

if (!readOnly) transaction(() => {
  const columns = new Set(all('PRAGMA table_info(issues)').map(column => column.name));
  if (!columns.has('triage_snoozed_until')) db.exec('ALTER TABLE issues ADD COLUMN triage_snoozed_until INTEGER');
  if (!columns.has('duplicate_of_id')) db.exec('ALTER TABLE issues ADD COLUMN duplicate_of_id TEXT REFERENCES issues(id)');
  if (!columns.has('duplicate_previous_status_id')) db.exec('ALTER TABLE issues ADD COLUMN duplicate_previous_status_id TEXT');
  if (!columns.has('deleted_at')) db.exec('ALTER TABLE issues ADD COLUMN deleted_at INTEGER');
  if (!columns.has('manual_position')) {
    db.exec(`ALTER TABLE issues ADD COLUMN manual_position INTEGER;
      UPDATE issues SET manual_position = -rowid * ${issuePositionGap};`);
  }
  if (!columns.has('manual_version')) db.exec('ALTER TABLE issues ADD COLUMN manual_version INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('sub_issue_position')) db.exec('ALTER TABLE issues ADD COLUMN sub_issue_position INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS issues_by_parent ON issues(parent_id) WHERE parent_id IS NOT NULL');
  db.exec(`CREATE INDEX IF NOT EXISTS issue_manual_positions ON issues(manual_position);
    CREATE TRIGGER IF NOT EXISTS set_new_issue_position AFTER INSERT ON issues WHEN NEW.manual_position IS NULL BEGIN
      UPDATE issues SET manual_position = COALESCE((SELECT MIN(manual_position) FROM issues), ${issuePositionGap}) - ${issuePositionGap}
        WHERE id = NEW.id;
    END;`);
  db.exec('CREATE INDEX IF NOT EXISTS issues_deleted_at ON issues(deleted_at) WHERE deleted_at IS NOT NULL');
  const activityColumns = new Set(all('PRAGMA table_info(activity)').map(column => column.name));
  if (!activityColumns.has('revision')) db.exec('ALTER TABLE activity ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
  if (!activityColumns.has('edited_at')) db.exec('ALTER TABLE activity ADD COLUMN edited_at TEXT');
  if (!activityColumns.has('deleted_at')) db.exec('ALTER TABLE activity ADD COLUMN deleted_at TEXT');
  if (!activityColumns.has('reply_to_id')) db.exec('ALTER TABLE activity ADD COLUMN reply_to_id INTEGER REFERENCES activity(id)');
  if (!activityColumns.has('resolved_at')) db.exec(`ALTER TABLE activity ADD COLUMN quote TEXT;
    ALTER TABLE activity ADD COLUMN quote_before TEXT;
    ALTER TABLE activity ADD COLUMN resolved_at TEXT;
    ALTER TABLE activity ADD COLUMN resolved_by_id TEXT REFERENCES people(id);
    ALTER TABLE activity ADD COLUMN resolution_id INTEGER REFERENCES activity(id);`);
  db.exec(`
    CREATE INDEX IF NOT EXISTS activity_replies ON activity(reply_to_id) WHERE reply_to_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS comment_versions (
      activity_id INTEGER NOT NULL REFERENCES activity(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY(activity_id, revision)
    );
    CREATE TABLE IF NOT EXISTS comment_reactions (
      activity_id INTEGER NOT NULL REFERENCES activity(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      PRIMARY KEY(activity_id, person_id, emoji)
    );
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS team_triage (
      team_id TEXT PRIMARY KEY REFERENCES teams(id),
      require_priority INTEGER NOT NULL CHECK(require_priority IN (0, 1))
    );
    CREATE TABLE IF NOT EXISTS team_triage_routing (
      team_id TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
      rules_json TEXT NOT NULL,
      cursors_json TEXT NOT NULL DEFAULT '{}',
      version INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS triage_coverage_assignments (
      issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
      team_id TEXT NOT NULL REFERENCES team_triage_routing(team_id) ON DELETE CASCADE,
      rule_id TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS triage_coverage_by_team ON triage_coverage_assignments(team_id, rule_id);
    CREATE TRIGGER IF NOT EXISTS triage_coverage_released AFTER UPDATE OF assignee_id, status_id, team_id, archived_at, deleted_at ON issues
    WHEN OLD.assignee_id IS NOT NEW.assignee_id OR OLD.status_id IS NOT NEW.status_id OR OLD.team_id IS NOT NEW.team_id
      OR OLD.archived_at IS NOT NEW.archived_at OR OLD.deleted_at IS NOT NEW.deleted_at BEGIN
      DELETE FROM triage_coverage_assignments WHERE issue_id = NEW.id;
    END;
    CREATE TABLE IF NOT EXISTS issue_subscriptions (
      issue_id TEXT NOT NULL REFERENCES issues(id), person_id TEXT NOT NULL REFERENCES people(id),
      subscribed INTEGER NOT NULL CHECK(subscribed IN (0, 1)), PRIMARY KEY(issue_id, person_id)
    );
    CREATE INDEX IF NOT EXISTS issue_subscriptions_person ON issue_subscriptions(person_id, subscribed);
  `);
  const inboxColumns = all('PRAGMA table_info(inbox_notifications)');
  const inboxHasSource = inboxColumns.some(column => column.name === 'activity_id');
  const upgradeInbox = inboxColumns.length && !one("SELECT sql FROM sqlite_schema WHERE name = 'inbox_notifications'").sql.includes("'auto_archived'");
  if (upgradeInbox) db.exec('ALTER TABLE inbox_notifications RENAME TO inbox_notifications_legacy');
  db.exec(`
    CREATE TABLE IF NOT EXISTS inbox_notifications (
      issue_id TEXT NOT NULL REFERENCES issues(id), person_id TEXT NOT NULL REFERENCES workspace_members(person_id),
      actor_id TEXT NOT NULL REFERENCES people(id),
      kind TEXT NOT NULL CHECK(kind IN ('assigned', 'comment', 'completed', 'canceled', 'mention', 'reply', 'auto_closed', 'auto_archived')),
      updated_at INTEGER NOT NULL, read_at INTEGER, snoozed_until INTEGER, activity_id INTEGER REFERENCES activity(id),
      PRIMARY KEY(issue_id, person_id)
    );
  `);
  if (upgradeInbox) db.exec(`
    INSERT INTO inbox_notifications(issue_id, person_id, actor_id, kind, updated_at, read_at, snoozed_until, activity_id)
      SELECT issue_id, person_id, actor_id, kind, updated_at, read_at, snoozed_until, ${inboxHasSource ? 'activity_id' : 'NULL'} FROM inbox_notifications_legacy;
    DROP TABLE inbox_notifications_legacy;
  `);
  db.exec(`
    CREATE INDEX IF NOT EXISTS inbox_notifications_person ON inbox_notifications(person_id, updated_at DESC);
  `);
  if (!columns.has('triage_snoozed_until')) db.exec(`
    INSERT OR IGNORE INTO issue_subscriptions SELECT id, creator_id, 1 FROM issues;
    INSERT OR IGNORE INTO issue_subscriptions SELECT id, assignee_id, 1 FROM issues WHERE assignee_id IS NOT NULL;
  `);
});

if (!readOnly) transaction(() => {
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

if (!readOnly) transaction(() => {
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
  if (!all('PRAGMA table_info(milestones)').some(column => column.name === 'position')) {
    db.exec('ALTER TABLE milestones ADD COLUMN position INTEGER');
  }
  if (!all('PRAGMA table_info(project_resources)').some(column => column.name === 'position')) {
    db.exec('ALTER TABLE project_resources ADD COLUMN position INTEGER');
  }
  db.exec('CREATE INDEX IF NOT EXISTS issues_milestone ON issues(milestone_id)');
});

if (!readOnly) transaction(() => {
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

if (!readOnly) transaction(() => {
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
    CREATE TABLE IF NOT EXISTS project_templates (
      id TEXT PRIMARY KEY, team_id TEXT REFERENCES teams(id), name TEXT NOT NULL,
      config TEXT NOT NULL CHECK(json_valid(config)), archived_at TEXT, version INTEGER NOT NULL DEFAULT 1
    );
    CREATE UNIQUE INDEX IF NOT EXISTS project_templates_active_name
      ON project_templates(COALESCE(team_id, ''), name COLLATE NOCASE) WHERE archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS project_status_catalog (
      id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      category TEXT NOT NULL CHECK(category IN ('planned', 'started', 'completed')),
      color TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL,
      archived_at TEXT, version INTEGER NOT NULL DEFAULT 1
    );
    INSERT OR IGNORE INTO project_status_catalog (id, name, category, color, position) VALUES
      ('Planned', 'Planned', 'planned', 'gray', 0), ('In progress', 'In progress', 'started', 'gold', 1), ('Done', 'Done', 'completed', 'blue', 2);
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

if (!readOnly) transaction(() => {
  const projectColumns = new Set(all('PRAGMA table_info(projects)').map(column => column.name));
  if (!projectColumns.has('start_date')) db.exec('ALTER TABLE projects ADD COLUMN start_date TEXT');
  if (!projectColumns.has('priority')) db.exec('ALTER TABLE projects ADD COLUMN priority INTEGER NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 4)');
  if (!projectColumns.has('archived_at')) db.exec('ALTER TABLE projects ADD COLUMN archived_at TEXT');
  if (!projectColumns.has('deleted_at')) db.exec('ALTER TABLE projects ADD COLUMN deleted_at INTEGER');
  if (!projectColumns.has('version')) db.exec('ALTER TABLE projects ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
  if (!projectColumns.has('summary')) db.exec("ALTER TABLE projects ADD COLUMN summary TEXT NOT NULL DEFAULT ''");
  if (!projectColumns.has('owner_id')) db.exec('ALTER TABLE projects ADD COLUMN owner_id TEXT REFERENCES workspace_members(person_id) ON DELETE SET NULL');
  if (!projectColumns.has('icon')) db.exec("ALTER TABLE projects ADD COLUMN icon TEXT NOT NULL DEFAULT 'project'");
  if (!projectColumns.has('updated_at')) {
    db.exec('ALTER TABLE projects ADD COLUMN updated_at TEXT');
    run('UPDATE projects SET updated_at = ?', now());
  }
  db.exec('CREATE INDEX IF NOT EXISTS projects_deleted_at ON projects(deleted_at) WHERE deleted_at IS NOT NULL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_label_groups (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, team_id TEXT REFERENCES teams(id) ON DELETE CASCADE,
      selection_mode TEXT NOT NULL CHECK(selection_mode IN ('single', 'multiple')), archived_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS project_label_group_active_name
      ON project_label_groups(COALESCE(team_id, ''), name COLLATE NOCASE) WHERE archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS project_labels (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      team_id TEXT REFERENCES teams(id) ON DELETE CASCADE, archived_at TEXT
    );
    CREATE TABLE IF NOT EXISTS project_label_links (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      label_id TEXT NOT NULL REFERENCES project_labels(id) ON DELETE CASCADE,
      PRIMARY KEY(project_id, label_id)
    );
  `);
  if (!all('PRAGMA table_info(project_labels)').some(column => column.name === 'group_id')) {
    db.exec('ALTER TABLE project_labels ADD COLUMN group_id TEXT REFERENCES project_label_groups(id) ON DELETE SET NULL');
  }
  db.exec(`
    DROP INDEX IF EXISTS project_labels_active_name;
    CREATE UNIQUE INDEX IF NOT EXISTS project_labels_active_group_name
      ON project_labels(COALESCE(team_id, ''), COALESCE(group_id, ''), name COLLATE NOCASE) WHERE archived_at IS NULL;
  `);
  const cycleColumns = new Set(all('PRAGMA table_info(cycles)').map(column => column.name));
  if (!cycleColumns.has('archived_at')) db.exec('ALTER TABLE cycles ADD COLUMN archived_at TEXT');
  if (!cycleColumns.has('updated_at')) db.exec('ALTER TABLE cycles ADD COLUMN updated_at TEXT');
  if (!cycleColumns.has('version')) db.exec('ALTER TABLE cycles ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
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
  const initiativeColumns = new Set(all('PRAGMA table_info(initiatives)').map(column => column.name));
  if (!initiativeColumns.has('deleted_at')) db.exec('ALTER TABLE initiatives ADD COLUMN deleted_at INTEGER');
  if (!initiativeColumns.has('version')) db.exec('ALTER TABLE initiatives ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
  db.exec('CREATE INDEX IF NOT EXISTS initiatives_deleted_at ON initiatives(deleted_at) WHERE deleted_at IS NOT NULL');
  if (!all('PRAGMA table_info(workspace)').some(column => column.name === 'last_initiative_number')) {
    db.exec('ALTER TABLE workspace ADD COLUMN last_initiative_number INTEGER NOT NULL DEFAULT 0');
    db.exec('UPDATE workspace SET last_initiative_number = (SELECT COALESCE(MAX(number), 0) FROM initiatives) WHERE id = 1');
  }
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

if (!readOnly) db.exec(`
  INSERT OR IGNORE INTO people VALUES ('issue-rules', 'Issue automation', 'IA', 'blue');
  CREATE TABLE IF NOT EXISTS team_issue_rules (
    team_id TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
    close_days INTEGER CHECK(close_days BETWEEN 1 AND 3650),
    close_status_id TEXT REFERENCES statuses(id) ON DELETE SET NULL,
    archive_days INTEGER CHECK(archive_days BETWEEN 1 AND 3650),
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    uploader_id TEXT NOT NULL REFERENCES workspace_members(person_id),
    name TEXT NOT NULL,
    preview_type TEXT,
    contents BLOB NOT NULL,
    created_at INTEGER NOT NULL,
    staged INTEGER NOT NULL DEFAULT 1 CHECK(staged IN (0, 1))
  );
  CREATE INDEX IF NOT EXISTS attachments_pending ON attachments(uploader_id, created_at) WHERE staged = 1;
  CREATE TABLE IF NOT EXISTS project_files (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS project_files_by_project ON project_files(project_id);
  CREATE TABLE IF NOT EXISTS description_attachments (
    issue_id TEXT NOT NULL REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
    attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
    PRIMARY KEY(issue_id, attachment_id)
  );
  CREATE INDEX IF NOT EXISTS description_attachment_sources ON description_attachments(attachment_id);
  CREATE TABLE IF NOT EXISTS comment_attachments (
    activity_id INTEGER NOT NULL REFERENCES activity(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
    PRIMARY KEY(activity_id, revision, attachment_id)
  );
  CREATE INDEX IF NOT EXISTS comment_attachment_sources ON comment_attachments(attachment_id);
  CREATE TABLE IF NOT EXISTS draft_attachments (
    owner_id TEXT NOT NULL, draft_id TEXT NOT NULL,
    attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
    FOREIGN KEY(owner_id, draft_id) REFERENCES issue_drafts(owner_id, id) ON DELETE CASCADE,
    PRIMARY KEY(owner_id, draft_id, attachment_id)
  );
  CREATE INDEX IF NOT EXISTS draft_attachment_sources ON draft_attachments(attachment_id);
  CREATE TABLE IF NOT EXISTS issue_recurrences (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL UNIQUE REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES workspace_members(person_id),
    rule_json TEXT NOT NULL,
    next_index INTEGER NOT NULL,
    next_run INTEGER,
    generated_count INTEGER NOT NULL DEFAULT 0,
    paused INTEGER NOT NULL DEFAULT 0,
    pause_reason TEXT,
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS issue_recurrences_due ON issue_recurrences(next_run) WHERE paused = 0;
  CREATE TABLE IF NOT EXISTS issue_occurrences (
    schedule_id TEXT NOT NULL,
    scheduled_at INTEGER NOT NULL,
    issue_id TEXT UNIQUE REFERENCES issues(id) ON UPDATE CASCADE ON DELETE SET NULL,
    source_id TEXT REFERENCES issues(id) ON UPDATE CASCADE ON DELETE SET NULL,
    PRIMARY KEY(schedule_id, scheduled_at)
  );
`);

if (!readOnly) transaction(() => {
  const columns = new Set(all('PRAGMA table_info(team_issue_rules)').map(column => column.name));
  if (!columns.has('complete_parent')) db.exec('ALTER TABLE team_issue_rules ADD COLUMN complete_parent INTEGER NOT NULL DEFAULT 0 CHECK(complete_parent IN (0, 1))');
  if (!columns.has('complete_children')) db.exec('ALTER TABLE team_issue_rules ADD COLUMN complete_children INTEGER NOT NULL DEFAULT 0 CHECK(complete_children IN (0, 1))');
  if (!columns.has('completion_status_id')) db.exec('ALTER TABLE team_issue_rules ADD COLUMN completion_status_id TEXT REFERENCES statuses(id) ON DELETE SET NULL');
  if (!columns.has('pr_merge')) db.exec(`ALTER TABLE team_issue_rules ADD COLUMN pr_merge INTEGER NOT NULL DEFAULT 1 CHECK(pr_merge IN (0, 1));
    ALTER TABLE team_issue_rules ADD COLUMN pr_merge_status_id TEXT REFERENCES statuses(id) ON DELETE SET NULL;
    ALTER TABLE team_issue_rules ADD COLUMN pr_open_status_id TEXT REFERENCES statuses(id) ON DELETE SET NULL`);
});

if (!readOnly) db.exec(`
  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY, parent_id TEXT REFERENCES documents(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES workspace_members(person_id),
    scope_kind TEXT CHECK(scope_kind IN ('workspace', 'team', 'project', 'initiative')), scope_id TEXT,
    audience TEXT NOT NULL CHECK(audience IN ('private', 'scope')),
    title TEXT NOT NULL, icon TEXT NOT NULL, body TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    published_at TEXT, archived_at TEXT, deleted_at INTEGER,
    CHECK ((parent_id IS NULL) = (scope_kind IS NOT NULL)),
    CHECK ((scope_kind IS NULL OR scope_kind = 'workspace') = (scope_id IS NULL))
  );
  CREATE INDEX IF NOT EXISTS documents_by_parent ON documents(parent_id);
  CREATE INDEX IF NOT EXISTS documents_by_scope ON documents(scope_kind, scope_id);
  CREATE INDEX IF NOT EXISTS documents_deleted_at ON documents(deleted_at) WHERE deleted_at IS NOT NULL;
  CREATE TABLE IF NOT EXISTS project_document_links (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    PRIMARY KEY(project_id, document_id)
  );
  CREATE INDEX IF NOT EXISTS project_document_links_by_document ON project_document_links(document_id);
  CREATE TABLE IF NOT EXISTS document_shares (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('viewer', 'editor')), PRIMARY KEY(document_id, person_id)
  );
  CREATE TABLE IF NOT EXISTS document_visits (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    visited_at TEXT NOT NULL, PRIMARY KEY(document_id, person_id)
  );
  CREATE TABLE IF NOT EXISTS document_favorites (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    PRIMARY KEY(document_id, person_id)
  );
  CREATE TRIGGER IF NOT EXISTS remove_document_favorite_placement AFTER DELETE ON document_favorites BEGIN
    DELETE FROM favorite_placements WHERE person_id = OLD.person_id AND kind = 'document' AND resource_id = OLD.document_id;
  END;
  CREATE TABLE IF NOT EXISTS document_revisions (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, version INTEGER NOT NULL,
    author_id TEXT NOT NULL REFERENCES workspace_members(person_id), title TEXT NOT NULL, icon TEXT NOT NULL,
    body TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(document_id, version)
  );
  CREATE TABLE IF NOT EXISTS document_revision_attachments (
    document_id TEXT NOT NULL, version INTEGER NOT NULL, attachment_id TEXT NOT NULL REFERENCES attachments(id),
    FOREIGN KEY(document_id, version) REFERENCES document_revisions(document_id, version) ON DELETE CASCADE,
    PRIMARY KEY(document_id, version, attachment_id)
  );
  CREATE INDEX IF NOT EXISTS document_attachment_sources ON document_revision_attachments(attachment_id);
  CREATE TABLE IF NOT EXISTS document_comments (
    id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES workspace_members(person_id), body TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS document_comment_sources ON document_comments(document_id, created_at);
  CREATE TABLE IF NOT EXISTS document_comment_reactions (
    comment_id TEXT NOT NULL REFERENCES document_comments(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    emoji TEXT NOT NULL, PRIMARY KEY(comment_id, person_id, emoji)
  );
  CREATE TABLE IF NOT EXISTS document_notifications (
    id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    comment_id TEXT REFERENCES document_comments(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL REFERENCES workspace_members(person_id),
    updated_at INTEGER NOT NULL, read_at INTEGER, snoozed_until INTEGER,
    PRIMARY KEY(id, person_id)
  );
  CREATE INDEX IF NOT EXISTS document_notifications_person ON document_notifications(person_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS document_notifications_document ON document_notifications(document_id);
  CREATE INDEX IF NOT EXISTS document_notifications_comment ON document_notifications(comment_id);
`);

if (!readOnly && !all('PRAGMA table_info(home_resources)').some(column => column.name === 'document_id')) transaction(() => {
  db.exec(`
    CREATE TABLE home_resources_with_documents (
      id TEXT PRIMARY KEY, team_id TEXT REFERENCES teams(id) ON DELETE CASCADE,
      issue_id TEXT REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE, url TEXT, name TEXT,
      pinned INTEGER NOT NULL DEFAULT 1 CHECK(pinned IN (0, 1)), updated_at TEXT NOT NULL,
      document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,
      CHECK((issue_id IS NOT NULL) + (project_id IS NOT NULL) + (url IS NOT NULL) + (document_id IS NOT NULL) = 1)
    );
    INSERT INTO home_resources_with_documents (rowid, id, team_id, issue_id, project_id, url, name, pinned, updated_at)
      SELECT rowid, id, team_id, issue_id, project_id, url, name, pinned, updated_at FROM home_resources;
    DROP TABLE home_resources;
    ALTER TABLE home_resources_with_documents RENAME TO home_resources;
    CREATE INDEX home_resources_by_team ON home_resources(team_id);
    CREATE UNIQUE INDEX home_resources_issue ON home_resources(COALESCE(team_id, ''), issue_id) WHERE issue_id IS NOT NULL;
    CREATE UNIQUE INDEX home_resources_project ON home_resources(COALESCE(team_id, ''), project_id) WHERE project_id IS NOT NULL;
    CREATE UNIQUE INDEX home_resources_document ON home_resources(COALESCE(team_id, ''), document_id) WHERE document_id IS NOT NULL;
  `);
});

if (!readOnly) db.exec(`
  INSERT OR IGNORE INTO people VALUES ('intake-forms', 'Request form', 'RF', 'purple');
  CREATE TABLE IF NOT EXISTS intake_forms (
    id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL REFERENCES workspace_members(person_id),
    draft_json TEXT NOT NULL, published_json TEXT, version INTEGER NOT NULL DEFAULT 1, published_version INTEGER,
    link_token TEXT UNIQUE, archived_at TEXT, updated_at TEXT NOT NULL,
    CHECK((published_json IS NULL) = (published_version IS NULL))
  );
  CREATE INDEX IF NOT EXISTS intake_forms_team ON intake_forms(team_id, updated_at DESC);
  CREATE TABLE IF NOT EXISTS intake_submissions (
    form_id TEXT NOT NULL REFERENCES intake_forms(id) ON DELETE RESTRICT,
    request_id TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN ('workspace', 'shared_link')),
    submitter_id TEXT REFERENCES workspace_members(person_id), submitted_at TEXT NOT NULL,
    issue_id TEXT UNIQUE REFERENCES issues(id) ON UPDATE CASCADE ON DELETE SET NULL,
    form_version INTEGER NOT NULL, form_name TEXT NOT NULL, answers_json TEXT NOT NULL,
    contact_name TEXT, contact_email TEXT, PRIMARY KEY(form_id, request_id)
  );
  CREATE TRIGGER IF NOT EXISTS intake_submission_forget_contact AFTER UPDATE OF issue_id ON intake_submissions
  WHEN NEW.issue_id IS NULL BEGIN
    UPDATE intake_submissions SET answers_json = '[]', contact_name = NULL, contact_email = NULL
      WHERE form_id = NEW.form_id AND request_id = NEW.request_id;
  END;
  CREATE TABLE IF NOT EXISTS customer_accounts (
    id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    name TEXT NOT NULL, website TEXT, notes TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
    UNIQUE(team_id, name COLLATE NOCASE)
  );
  CREATE TABLE IF NOT EXISTS customer_request_links (
    form_id TEXT NOT NULL, request_id TEXT NOT NULL, customer_id TEXT REFERENCES customer_accounts(id) ON DELETE SET NULL,
    target_issue_id TEXT REFERENCES issues(id) ON UPDATE CASCADE ON DELETE SET NULL,
    version INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (form_id, request_id),
    FOREIGN KEY (form_id, request_id) REFERENCES intake_submissions(form_id, request_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS customer_requests_by_target ON customer_request_links(target_issue_id);
  CREATE INDEX IF NOT EXISTS customer_requests_by_account ON customer_request_links(customer_id);
  CREATE TRIGGER IF NOT EXISTS customer_request_target_removed AFTER UPDATE OF target_issue_id ON customer_request_links
  WHEN NEW.target_issue_id IS NULL AND OLD.target_issue_id IS NOT NULL AND OLD.version = NEW.version BEGIN
    UPDATE customer_request_links SET version = version + 1 WHERE form_id = NEW.form_id AND request_id = NEW.request_id;
  END;
  CREATE TRIGGER IF NOT EXISTS customer_request_forget_links AFTER UPDATE OF issue_id ON intake_submissions
  WHEN NEW.issue_id IS NULL BEGIN
    DELETE FROM customer_request_links WHERE form_id = NEW.form_id AND request_id = NEW.request_id;
  END;
`);

if (!readOnly && !all('PRAGMA table_info(intake_submissions)').some(column => column.name === 'submitted_title')) transaction(() => {
  db.exec('ALTER TABLE intake_submissions ADD COLUMN submitted_title TEXT');
  db.exec('UPDATE intake_submissions SET submitted_title = (SELECT title FROM issues WHERE id = intake_submissions.issue_id)');
  db.exec(`CREATE TRIGGER intake_submission_forget_title AFTER UPDATE OF issue_id ON intake_submissions
    WHEN NEW.issue_id IS NULL BEGIN
      UPDATE intake_submissions SET submitted_title = NULL WHERE form_id = NEW.form_id AND request_id = NEW.request_id;
    END;`);
});

if (!readOnly && !all('PRAGMA table_info(customer_accounts)').some(column => column.name === 'archived_at')) {
  db.exec('ALTER TABLE customer_accounts ADD COLUMN archived_at TEXT');
}

if (!readOnly) db.exec(`
  CREATE TABLE IF NOT EXISTS customer_followup_links (
    form_id TEXT NOT NULL, request_id TEXT NOT NULL, token TEXT UNIQUE, submission_proof TEXT, version INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(form_id, request_id),
    FOREIGN KEY(form_id, request_id) REFERENCES intake_submissions(form_id, request_id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS customer_request_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, form_id TEXT NOT NULL, request_id TEXT NOT NULL,
    message_key TEXT NOT NULL, author_id TEXT REFERENCES workspace_members(person_id),
    author_role TEXT NOT NULL CHECK(author_role IN ('reviewer', 'requester')), body TEXT NOT NULL, created_at TEXT NOT NULL,
    UNIQUE(form_id, request_id, message_key),
    FOREIGN KEY(form_id, request_id) REFERENCES intake_submissions(form_id, request_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS request_messages_by_request ON customer_request_messages(form_id, request_id, id);
  CREATE TABLE IF NOT EXISTS customer_request_reads (
    form_id TEXT NOT NULL, request_id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    seen_through INTEGER NOT NULL, PRIMARY KEY(form_id, request_id, person_id),
    FOREIGN KEY(form_id, request_id) REFERENCES intake_submissions(form_id, request_id) ON DELETE CASCADE
  );
  CREATE TRIGGER IF NOT EXISTS customer_request_forget_followup AFTER UPDATE OF issue_id ON intake_submissions
  WHEN NEW.issue_id IS NULL BEGIN
    DELETE FROM customer_followup_links WHERE form_id = NEW.form_id AND request_id = NEW.request_id;
    DELETE FROM customer_request_messages WHERE form_id = NEW.form_id AND request_id = NEW.request_id;
    DELETE FROM customer_request_reads WHERE form_id = NEW.form_id AND request_id = NEW.request_id;
  END;
`);

if (!readOnly && !all('PRAGMA table_info(customer_followup_links)').some(column => column.name === 'submission_proof')) {
  db.exec('ALTER TABLE customer_followup_links ADD COLUMN submission_proof TEXT');
}

if (!readOnly) db.exec(`
  CREATE TABLE IF NOT EXISTS team_response_rules (
    team_id TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
    response_hours INTEGER CHECK(response_hours BETWEEN 1 AND 720),
    reminder_hours INTEGER CHECK(reminder_hours BETWEEN 1 AND 719),
    version INTEGER NOT NULL DEFAULT 1,
    CHECK(reminder_hours IS NULL OR response_hours IS NOT NULL AND reminder_hours < response_hours)
  );
  CREATE TABLE IF NOT EXISTS request_response_targets (
    issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
    due_at INTEGER NOT NULL, remind_at INTEGER, responded_at INTEGER,
    reminder_sent_at INTEGER, breach_sent_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS request_response_pending ON request_response_targets(due_at) WHERE responded_at IS NULL;
  CREATE TABLE IF NOT EXISTS request_response_alerts (
    id TEXT NOT NULL, issue_id TEXT NOT NULL REFERENCES request_response_targets(issue_id) ON UPDATE CASCADE ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('response_due_soon', 'response_overdue')),
    updated_at INTEGER NOT NULL, read_at INTEGER, snoozed_until INTEGER,
    PRIMARY KEY(id, person_id), UNIQUE(issue_id, person_id, kind)
  );
  CREATE INDEX IF NOT EXISTS response_alerts_by_person ON request_response_alerts(person_id, updated_at DESC);
`);

if (!readOnly) transaction(() => {
  const columns = new Set(all('PRAGMA table_info(team_response_rules)').map(column => column.name));
  if (!columns.has('business_schedule')) db.exec('ALTER TABLE team_response_rules ADD COLUMN business_schedule TEXT');
  if (!columns.has('resolution_hours')) db.exec('ALTER TABLE team_response_rules ADD COLUMN resolution_hours INTEGER');
  if (!columns.has('resolution_reminder_hours')) db.exec('ALTER TABLE team_response_rules ADD COLUMN resolution_reminder_hours INTEGER');
  if (!all('PRAGMA table_info(customer_request_links)').some(column => column.name === 'target_linked_at')) {
    db.exec('ALTER TABLE customer_request_links ADD COLUMN target_linked_at INTEGER');
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS request_resolution_targets (
      issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
      due_at INTEGER NOT NULL, remind_at INTEGER, started_at INTEGER NOT NULL,
      reminder_sent_at INTEGER, breach_sent_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS request_resolution_pending ON request_resolution_targets(due_at);
    CREATE TABLE IF NOT EXISTS issue_resolution_times (
      issue_id TEXT PRIMARY KEY REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
      completed_at INTEGER, duplicate_linked_at INTEGER
    );
    CREATE TRIGGER IF NOT EXISTS issue_resolution_created AFTER INSERT ON issues
    WHEN EXISTS (SELECT 1 FROM statuses WHERE id = NEW.status_id AND category = 'completed') OR NEW.duplicate_of_id IS NOT NULL BEGIN
      INSERT INTO issue_resolution_times VALUES (NEW.id,
        CASE WHEN EXISTS (SELECT 1 FROM statuses WHERE id = NEW.status_id AND category = 'completed') THEN CAST(ROUND(unixepoch(NEW.updated_at, 'subsec') * 1000) AS INTEGER) END,
        CASE WHEN NEW.duplicate_of_id IS NOT NULL THEN CAST(ROUND(unixepoch(NEW.updated_at, 'subsec') * 1000) AS INTEGER) END);
    END;
    CREATE TRIGGER IF NOT EXISTS issue_resolution_changed AFTER UPDATE OF status_id, duplicate_of_id ON issues
    WHEN OLD.status_id IS NOT NEW.status_id OR OLD.duplicate_of_id IS NOT NEW.duplicate_of_id BEGIN
      INSERT INTO issue_resolution_times VALUES (NEW.id,
        CASE WHEN EXISTS (SELECT 1 FROM statuses WHERE id = NEW.status_id AND category = 'completed') THEN CAST(ROUND(unixepoch(NEW.updated_at, 'subsec') * 1000) AS INTEGER) END,
        CASE WHEN NEW.duplicate_of_id IS NOT NULL THEN CAST(ROUND(unixepoch(NEW.updated_at, 'subsec') * 1000) AS INTEGER) END)
      ON CONFLICT(issue_id) DO UPDATE SET
        completed_at = CASE WHEN excluded.completed_at IS NULL THEN NULL
          WHEN EXISTS (SELECT 1 FROM statuses WHERE id = OLD.status_id AND category = 'completed') THEN COALESCE(completed_at, excluded.completed_at)
          ELSE excluded.completed_at END,
        duplicate_linked_at = CASE WHEN OLD.duplicate_of_id IS NEW.duplicate_of_id THEN duplicate_linked_at ELSE excluded.duplicate_linked_at END;
    END;
    INSERT OR IGNORE INTO issue_resolution_times
      SELECT issue.id,
        CASE WHEN status.category = 'completed' THEN CAST(ROUND(unixepoch(issue.updated_at, 'subsec') * 1000) AS INTEGER) END,
        CASE WHEN issue.duplicate_of_id IS NOT NULL THEN CAST(ROUND(unixepoch(issue.updated_at, 'subsec') * 1000) AS INTEGER) END
      FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id
      WHERE status.category = 'completed' OR issue.duplicate_of_id IS NOT NULL;
  `);
  const alerts = one("SELECT sql FROM sqlite_schema WHERE name = 'request_response_alerts'");
  if (!alerts.sql.includes("'resolution_overdue'")) db.exec(`
    ALTER TABLE request_response_alerts RENAME TO previous_response_alerts;
    CREATE TABLE request_response_alerts (
      id TEXT NOT NULL, issue_id TEXT NOT NULL REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('response_due_soon', 'response_overdue', 'resolution_due_soon', 'resolution_overdue')),
      updated_at INTEGER NOT NULL, read_at INTEGER, snoozed_until INTEGER,
      PRIMARY KEY(id, person_id), UNIQUE(issue_id, person_id, kind)
    );
    INSERT INTO request_response_alerts SELECT * FROM previous_response_alerts;
    DROP TABLE previous_response_alerts;
    CREATE INDEX response_alerts_by_person ON request_response_alerts(person_id, updated_at DESC);
  `);
});

if (!readOnly) db.exec(`
  CREATE TABLE IF NOT EXISTS notification_preferences (
    person_id TEXT PRIMARY KEY REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    muted_json TEXT NOT NULL DEFAULT '[]', pause_until INTEGER, quiet_json TEXT, version INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS pending_inbox_notices (
    person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    notice_key TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL,
    issue_id TEXT REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
    document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,
    actor_id TEXT REFERENCES people(id) ON DELETE CASCADE,
    activity_id INTEGER REFERENCES activity(id) ON DELETE CASCADE,
    comment_id TEXT REFERENCES document_comments(id) ON DELETE CASCADE,
    available_at INTEGER NOT NULL,
    PRIMARY KEY (person_id, notice_key)
  );
  CREATE INDEX IF NOT EXISTS pending_inbox_delivery ON pending_inbox_notices(available_at);
  CREATE INDEX IF NOT EXISTS pending_inbox_issues ON pending_inbox_notices(issue_id);
  CREATE INDEX IF NOT EXISTS pending_inbox_documents ON pending_inbox_notices(document_id);
  CREATE TRIGGER IF NOT EXISTS pending_inbox_issue_id_changed AFTER UPDATE OF issue_id ON pending_inbox_notices
    WHEN OLD.issue_id IS NOT NEW.issue_id BEGIN
      UPDATE pending_inbox_notices SET notice_key = CASE WHEN id = OLD.issue_id THEN NEW.issue_id ELSE NEW.issue_id || '/' || kind END,
        id = CASE WHEN id = OLD.issue_id THEN NEW.issue_id ELSE id END
      WHERE person_id = NEW.person_id AND notice_key = NEW.notice_key;
    END;
`);

if (!readOnly) transaction(() => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_subscriptions (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      PRIMARY KEY(project_id, person_id)
    );
    CREATE INDEX IF NOT EXISTS project_subscriptions_by_person ON project_subscriptions(person_id);
    CREATE TABLE IF NOT EXISTS project_update_notifications (
      id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      project_update_id TEXT NOT NULL REFERENCES project_updates(id) ON DELETE CASCADE,
      updated_at INTEGER NOT NULL, read_at INTEGER, snoozed_until INTEGER, digest_at INTEGER, dismissed_at INTEGER,
      PRIMARY KEY(id, person_id)
    );
    CREATE INDEX IF NOT EXISTS project_update_inbox_by_person ON project_update_notifications(person_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS project_update_inbox_by_update ON project_update_notifications(project_update_id);
    CREATE TABLE IF NOT EXISTS project_update_cadences (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      schedule_json TEXT, enabled_at INTEGER, next_at INTEGER, version INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS project_cadences_by_due ON project_update_cadences(next_at) WHERE next_at IS NOT NULL;
    CREATE TABLE IF NOT EXISTS project_update_reminders (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      due_at INTEGER NOT NULL, updated_at INTEGER, read_at INTEGER, snoozed_until INTEGER, digest_at INTEGER, dismissed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS project_reminders_by_person ON project_update_reminders(person_id, updated_at);
  `);
  if (!all('PRAGMA table_info(pending_inbox_notices)').some(field => field.name === 'project_update_id')) {
    db.exec('ALTER TABLE pending_inbox_notices ADD COLUMN project_update_id TEXT REFERENCES project_updates(id) ON DELETE CASCADE');
  }
  db.exec('CREATE INDEX IF NOT EXISTS pending_inbox_project_updates ON pending_inbox_notices(project_update_id)');
  if (!all('PRAGMA table_info(pending_inbox_notices)').some(field => field.name === 'project_reminder_id')) {
    db.exec('ALTER TABLE pending_inbox_notices ADD COLUMN project_reminder_id TEXT REFERENCES project_update_reminders(id) ON DELETE CASCADE');
  }
  db.exec('CREATE INDEX IF NOT EXISTS pending_inbox_project_reminders ON pending_inbox_notices(project_reminder_id)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_comments (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES workspace_members(person_id), body TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
      reply_to_id TEXT REFERENCES project_comments(id), quote TEXT, quote_before TEXT,
      resolved_at TEXT, resolved_by_id TEXT REFERENCES people(id), resolution_id TEXT REFERENCES project_comments(id), deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS project_comment_sources ON project_comments(project_id, created_at);
    CREATE INDEX IF NOT EXISTS project_comment_replies ON project_comments(reply_to_id);
    CREATE TABLE IF NOT EXISTS project_comment_reactions (
      comment_id TEXT NOT NULL REFERENCES project_comments(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      emoji TEXT NOT NULL, PRIMARY KEY(comment_id, person_id, emoji)
    );
    CREATE TABLE IF NOT EXISTS project_comment_notifications (
      id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      project_comment_id TEXT NOT NULL REFERENCES project_comments(id) ON DELETE CASCADE, kind TEXT NOT NULL,
      updated_at INTEGER NOT NULL, read_at INTEGER, snoozed_until INTEGER, digest_at INTEGER, dismissed_at INTEGER,
      PRIMARY KEY(id, person_id)
    );
    CREATE INDEX IF NOT EXISTS project_comment_inbox_by_person ON project_comment_notifications(person_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS project_comment_inbox_by_comment ON project_comment_notifications(project_comment_id);
  `);
  if (!all('PRAGMA table_info(pending_inbox_notices)').some(field => field.name === 'project_comment_id')) {
    db.exec('ALTER TABLE pending_inbox_notices ADD COLUMN project_comment_id TEXT REFERENCES project_comments(id) ON DELETE CASCADE');
  }
  db.exec('CREATE INDEX IF NOT EXISTS pending_inbox_project_comments ON pending_inbox_notices(project_comment_id)');
  if (!all('PRAGMA table_info(initiative_activity)').some(field => field.name === 'update_key')) {
    db.exec(`ALTER TABLE initiative_activity ADD COLUMN update_key TEXT;
      UPDATE initiative_activity SET update_key = lower(hex(randomblob(16))) WHERE health IS NOT NULL;`);
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS initiative_update_key ON initiative_activity(update_key);
    CREATE TABLE IF NOT EXISTS initiative_subscriptions (
      initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      PRIMARY KEY(initiative_id, person_id)
    );
    CREATE INDEX IF NOT EXISTS initiative_subscriptions_by_person ON initiative_subscriptions(person_id);
    CREATE TABLE IF NOT EXISTS initiative_hierarchy (
      parent_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
      child_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
      CHECK(parent_id <> child_id), PRIMARY KEY(parent_id, child_id)
    );
    CREATE INDEX IF NOT EXISTS initiative_hierarchy_by_child ON initiative_hierarchy(child_id, parent_id);
    CREATE TABLE IF NOT EXISTS initiative_labels (
      initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
      label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
      PRIMARY KEY(initiative_id, label_id)
    );
    CREATE TABLE IF NOT EXISTS initiative_resources (
      id TEXT PRIMARY KEY, initiative_id TEXT NOT NULL REFERENCES initiatives(id) ON DELETE CASCADE,
      name TEXT NOT NULL, url TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS resources_by_initiative ON initiative_resources(initiative_id);
    CREATE TABLE IF NOT EXISTS initiative_update_notifications (
      id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      initiative_update_key TEXT NOT NULL REFERENCES initiative_activity(update_key) ON DELETE CASCADE,
      updated_at INTEGER NOT NULL, read_at INTEGER, snoozed_until INTEGER, digest_at INTEGER, dismissed_at INTEGER,
      PRIMARY KEY(id, person_id)
    );
    CREATE INDEX IF NOT EXISTS initiative_update_notices_by_person ON initiative_update_notifications(person_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS initiative_update_notices_by_update ON initiative_update_notifications(initiative_update_key);
  `);
  if (!all('PRAGMA table_info(pending_inbox_notices)').some(field => field.name === 'initiative_update_key')) {
    db.exec('ALTER TABLE pending_inbox_notices ADD COLUMN initiative_update_key TEXT REFERENCES initiative_activity(update_key) ON DELETE CASCADE');
  }
  if (!all('PRAGMA table_info(initiative_activity)').some(field => field.name === 'related_initiative_id')) {
    db.exec('ALTER TABLE initiative_activity ADD COLUMN related_initiative_id TEXT REFERENCES initiatives(id) ON DELETE CASCADE');
  }
  db.exec('CREATE INDEX IF NOT EXISTS pending_inbox_initiative_updates ON pending_inbox_notices(initiative_update_key)');
  if (!all('PRAGMA table_info(teams)').some(column => column.name === 'cycle_timezone')) {
    db.exec("ALTER TABLE teams ADD COLUMN cycle_timezone TEXT NOT NULL DEFAULT 'UTC'");
  }
  if (!all('PRAGMA table_info(cycles)').some(column => column.name === 'timezone')) {
    db.exec('ALTER TABLE cycles ADD COLUMN timezone TEXT');
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS cycle_reporting (
      id INTEGER PRIMARY KEY CHECK(id = 1), tracking_from TEXT NOT NULL
    );
    INSERT OR IGNORE INTO cycle_reporting VALUES (1, date('now'));
    CREATE TABLE IF NOT EXISTS cycle_report_snapshots (
      cycle_id TEXT NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
      day TEXT NOT NULL, recorded_at TEXT NOT NULL, closed INTEGER NOT NULL CHECK(closed IN (0, 1)),
      summary TEXT NOT NULL CHECK(json_valid(summary)),
      PRIMARY KEY(cycle_id, day)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS cycle_report_final ON cycle_report_snapshots(cycle_id) WHERE closed = 1;
    CREATE TABLE IF NOT EXISTS cycle_availability (
      cycle_id TEXT NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
      working_days TEXT NOT NULL CHECK(json_valid(working_days)),
      daily_minutes INTEGER NOT NULL CHECK(daily_minutes BETWEEN 0 AND 1440),
      days_off TEXT NOT NULL CHECK(json_valid(days_off)), version INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY(cycle_id, person_id)
    );
    CREATE TABLE IF NOT EXISTS insight_dashboards (
      id TEXT PRIMARY KEY, owner_id TEXT REFERENCES workspace_members(person_id) ON DELETE SET NULL,
      team_id TEXT REFERENCES teams(id) ON DELETE CASCADE, title TEXT NOT NULL,
      visibility TEXT NOT NULL CHECK(visibility IN ('private', 'shared')),
      charts TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(charts)), version INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS insight_dashboards_scope ON insight_dashboards(team_id, visibility, owner_id);
    CREATE TABLE IF NOT EXISTS issue_status_history (
      id INTEGER PRIMARY KEY, issue_id TEXT NOT NULL REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
      team_id TEXT NOT NULL, status_id TEXT NOT NULL, status_name TEXT NOT NULL, occurred_at INTEGER NOT NULL,
      completed INTEGER NOT NULL CHECK(completed IN (0, 1))
    );
    CREATE INDEX IF NOT EXISTS issue_status_history_time ON issue_status_history(issue_id, occurred_at, id);
    INSERT INTO issue_status_history(issue_id, team_id, status_id, status_name, occurred_at, completed)
      SELECT issue.id, issue.team_id, status.id, status.name, CAST(unixepoch('subsec') * 1000 AS INTEGER), 0
      FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id
      WHERE NOT EXISTS (SELECT 1 FROM issue_status_history WHERE issue_id = issue.id);
    CREATE TRIGGER IF NOT EXISTS track_initial_issue_status AFTER INSERT ON issues BEGIN
      INSERT INTO issue_status_history(issue_id, team_id, status_id, status_name, occurred_at, completed)
        SELECT NEW.id, NEW.team_id, status.id, status.name, CAST(unixepoch('subsec') * 1000 AS INTEGER),
          status.category = 'completed' FROM statuses AS status WHERE status.id = NEW.status_id;
    END;
    CREATE TRIGGER IF NOT EXISTS track_issue_status AFTER UPDATE OF status_id, team_id ON issues
    WHEN NEW.status_id <> OLD.status_id OR NEW.team_id <> OLD.team_id BEGIN
      INSERT INTO issue_status_history(issue_id, team_id, status_id, status_name, occurred_at, completed)
        SELECT NEW.id, NEW.team_id, status.id, status.name, CAST(unixepoch('subsec') * 1000 AS INTEGER),
          NEW.team_id = OLD.team_id AND status.category = 'completed' AND previous.category <> 'completed'
          FROM statuses AS status JOIN statuses AS previous ON previous.id = OLD.status_id WHERE status.id = NEW.status_id;
    END;
  `);
  db.exec(`CREATE TABLE IF NOT EXISTS saved_view_subscriptions (
    view_id TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    PRIMARY KEY(view_id, person_id)
  );
  CREATE TABLE IF NOT EXISTS saved_view_notifications (
    id TEXT NOT NULL, person_id TEXT NOT NULL REFERENCES workspace_members(person_id) ON DELETE CASCADE,
    view_id TEXT NOT NULL REFERENCES views(id) ON DELETE CASCADE,
    updated_at INTEGER NOT NULL, read_at INTEGER, snoozed_until INTEGER, digest_at INTEGER, dismissed_at INTEGER,
    PRIMARY KEY(id, person_id)
  );
  CREATE INDEX IF NOT EXISTS saved_view_inbox_by_person ON saved_view_notifications(person_id, updated_at DESC);`);
  if (!all('PRAGMA table_info(pending_inbox_notices)').some(field => field.name === 'view_id')) {
    db.exec('ALTER TABLE pending_inbox_notices ADD COLUMN view_id TEXT REFERENCES views(id) ON DELETE CASCADE');
  }
  for (const [table, column, type] of [
    ['notification_preferences', 'digest_json', 'TEXT'],
    ['pending_inbox_notices', 'queued_at', 'INTEGER'],
    ['pending_inbox_notices', 'view_change_reason', 'TEXT'],
    ['saved_view_notifications', 'view_change_reason', 'TEXT'],
    ['cycle_report_snapshots', 'timezone', "TEXT NOT NULL DEFAULT 'UTC'"],
    ['cycle_schedules', 'start_weekday', 'INTEGER CHECK(start_weekday BETWEEN 1 AND 7)'],
    ['cycle_schedules', 'paused', 'INTEGER NOT NULL DEFAULT 0 CHECK(paused IN (0, 1))'],
    ['sessions', 'public_id', 'TEXT'],
    ['sessions', 'created_at', 'INTEGER'],
    ['sessions', 'last_active_at', 'INTEGER'],
    ['sessions', 'user_agent', 'TEXT'],
    ['workspace', 'badge', 'TEXT'],
    ['workspace', 'identity_version', 'INTEGER NOT NULL DEFAULT 0'],
    ['workspace_members', 'role_version', 'INTEGER NOT NULL DEFAULT 0'],
    ['workspace_members', 'deactivated_at', 'TEXT'],
    ['teams', 'description', "TEXT NOT NULL DEFAULT ''"],
    ['teams', 'details_version', 'INTEGER NOT NULL DEFAULT 0'],
    ['teams', 'retired_at', 'TEXT'],
    ['teams', 'deleted_at', 'INTEGER'],
    ['teams', 'retirement_version', 'INTEGER NOT NULL DEFAULT 0'],
    ...['inbox_notifications', 'document_notifications', 'request_response_alerts']
      .flatMap(table => ['digest_at', 'dismissed_at'].map(column => [table, column, 'INTEGER'])),
  ]) {
    if (!all(`PRAGMA table_info(${table})`).some(field => field.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  for (const session of all('SELECT token_hash FROM sessions WHERE public_id IS NULL')) {
    run('UPDATE sessions SET public_id = ? WHERE token_hash = ?', randomUUID(), session.token_hash);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS session_public_id ON sessions(public_id)');
  db.exec(`CREATE TABLE IF NOT EXISTS appearance_preferences (
    person_id TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
    theme TEXT NOT NULL, density TEXT NOT NULL, version INTEGER NOT NULL
  )`);
  if (!all('PRAGMA table_info(appearance_preferences)').some(field => field.name === 'single_key_shortcuts')) {
    db.exec('ALTER TABLE appearance_preferences ADD COLUMN single_key_shortcuts INTEGER NOT NULL DEFAULT 1 CHECK(single_key_shortcuts IN (0, 1))');
  }
  db.exec(`CREATE VIEW IF NOT EXISTS active_workspace_members AS
    SELECT * FROM workspace_members WHERE deactivated_at IS NULL;
    CREATE TABLE IF NOT EXISTS workspace_audit (
      id INTEGER PRIMARY KEY, occurred_at TEXT NOT NULL, actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL, action TEXT NOT NULL, target_id TEXT NOT NULL, target_name TEXT NOT NULL, detail TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS workspace_audit_action ON workspace_audit(action, id DESC);
    CREATE TABLE IF NOT EXISTS releases (
      id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      name TEXT NOT NULL, version TEXT NOT NULL COLLATE NOCASE, stage TEXT NOT NULL, target_date TEXT, notes TEXT NOT NULL,
      released_at TEXT, created_by TEXT NOT NULL REFERENCES people(id), created_at TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1, UNIQUE(team_id, version)
    );
    CREATE TABLE IF NOT EXISTS release_issues (
      release_id TEXT NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
      issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE, PRIMARY KEY(release_id, issue_id)
    );
    CREATE INDEX IF NOT EXISTS release_issues_by_issue ON release_issues(issue_id);
    CREATE TABLE IF NOT EXISTS issue_imports (
      id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people(id), issue_count INTEGER NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS automations (
      id TEXT PRIMARY KEY, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE, name TEXT NOT NULL, trigger TEXT NOT NULL,
      conditions TEXT NOT NULL, actions TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS automation_runs (
      id INTEGER PRIMARY KEY, automation_id TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
      issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE, occurrence TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL,
      UNIQUE(automation_id, issue_id, occurrence)
    );
    CREATE INDEX IF NOT EXISTS automation_runs_by_issue ON automation_runs(issue_id);
    CREATE TABLE IF NOT EXISTS github_repositories (
      id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, connected_at TEXT NOT NULL,
      synced_at TEXT, cursor TEXT, etag TEXT, error TEXT, retry_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS github_pull_requests (
      repository_id TEXT NOT NULL REFERENCES github_repositories(id) ON DELETE CASCADE, number INTEGER NOT NULL,
      title TEXT NOT NULL, author TEXT NOT NULL, state TEXT NOT NULL, PRIMARY KEY(repository_id, number)
    );
    CREATE TABLE IF NOT EXISTS github_issue_links (
      repository_id TEXT NOT NULL, number INTEGER NOT NULL, issue_id TEXT NOT NULL REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
      closes INTEGER NOT NULL, state TEXT NOT NULL, pending INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(repository_id, number, issue_id),
      FOREIGN KEY(repository_id, number) REFERENCES github_pull_requests(repository_id, number) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS github_issue_links_by_issue ON github_issue_links(issue_id);
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY, person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE, name TEXT NOT NULL,
      access TEXT NOT NULL CHECK(access IN ('read', 'write')), key_hash TEXT NOT NULL UNIQUE, hint TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS webhooks (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, secret TEXT NOT NULL, resources TEXT NOT NULL,
      team_id TEXT REFERENCES teams(id) ON DELETE CASCADE, enabled INTEGER NOT NULL DEFAULT 1, stopped INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS webhook_events (
      id INTEGER PRIMARY KEY, type TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL, before TEXT, actor_id TEXT, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY, webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE, event TEXT NOT NULL, payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, response_code INTEGER, error TEXT,
      next_attempt_at INTEGER NOT NULL, attempted_at INTEGER, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS webhook_deliveries_by_hook ON webhook_deliveries(webhook_id, created_at)`);
  if (!all('PRAGMA table_info(document_comments)').some(column => column.name === 'reply_to_id')) db.exec(`
    ALTER TABLE document_comments ADD COLUMN reply_to_id TEXT REFERENCES document_comments(id);
    ALTER TABLE document_comments ADD COLUMN quote TEXT;
    ALTER TABLE document_comments ADD COLUMN quote_before TEXT;
    ALTER TABLE document_comments ADD COLUMN resolved_at TEXT;
    ALTER TABLE document_comments ADD COLUMN resolved_by_id TEXT REFERENCES people(id);
    ALTER TABLE document_comments ADD COLUMN resolution_id TEXT REFERENCES document_comments(id);
    ALTER TABLE document_comments ADD COLUMN deleted_at TEXT;`);
});

// Customers can belong to the whole workspace, and a new kind of notice covers their requests. Both need a changed column rule,
// so their tables are copied. Foreign keys are off meanwhile so that dropping the old table doesn't clear the links to it.
function copyTable(name, change) {
  const { sql } = one("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?", name);
  const changed = change(sql);
  if (changed === sql) return;
  const extras = all("SELECT sql FROM sqlite_schema WHERE type IN ('index', 'trigger') AND tbl_name = ? AND sql IS NOT NULL", name);
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    transaction(() => {
      db.exec(changed.replace(name, `${name}_next`));
      db.exec(`INSERT INTO ${name}_next SELECT * FROM ${name}; DROP TABLE ${name}; ALTER TABLE ${name}_next RENAME TO ${name};`);
      for (const extra of extras) db.exec(extra.sql);
    });
  } finally { db.exec('PRAGMA foreign_keys = ON'); }
}

if (!readOnly) {
  copyTable('customer_accounts', sql => sql.replace('team_id TEXT NOT NULL', 'team_id TEXT'));
  copyTable('inbox_notifications', sql => sql.includes("'customer_request'") ? sql : sql.replace("'auto_archived')", "'auto_archived', 'customer_request')"));
  transaction(() => {
    if (!all('PRAGMA table_info(customer_accounts)').some(column => column.name === 'status')) db.exec(`
      ALTER TABLE customer_accounts ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('prospect', 'active', 'churned', 'lost'));
      ALTER TABLE customer_accounts ADD COLUMN tier TEXT;
      ALTER TABLE customer_accounts ADD COLUMN revenue INTEGER;
      ALTER TABLE customer_accounts ADD COLUMN size INTEGER;
      ALTER TABLE customer_accounts ADD COLUMN owner_id TEXT REFERENCES people(id) ON DELETE SET NULL;`);
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS customer_workspace_names ON customer_accounts(name COLLATE NOCASE) WHERE team_id IS NULL;
      CREATE TABLE IF NOT EXISTS customer_needs (
        id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
        issue_id TEXT REFERENCES issues(id) ON UPDATE CASCADE ON DELETE CASCADE,
        body TEXT NOT NULL, important INTEGER NOT NULL DEFAULT 0 CHECK(important IN (0, 1)), creator_id TEXT REFERENCES people(id),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS customer_needs_by_issue ON customer_needs(issue_id);
      CREATE INDEX IF NOT EXISTS customer_needs_by_customer ON customer_needs(customer_id);`);
  });
  // Each request belongs to one issue or one project.
  copyTable('customer_needs', sql => sql.replace('issue_id TEXT NOT NULL', 'issue_id TEXT'));
  if (!all('PRAGMA table_info(customer_needs)').some(column => column.name === 'project_id')) db.exec('ALTER TABLE customer_needs ADD COLUMN project_id TEXT REFERENCES projects(id) ON DELETE CASCADE');
  db.exec('CREATE INDEX IF NOT EXISTS customer_needs_by_project ON customer_needs(project_id)');
}
