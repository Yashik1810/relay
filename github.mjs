import { randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { assert, string } from './validation.mjs';
import { recordActivity } from './workspace.mjs';
import { recordWorkspaceAudit } from './workspace-audit.mjs';

const repositoryLimit = 20;
const baselinePages = 10;
const closingWords = 'clos(?:e|es|ed|ing)|fix(?:es|ed|ing)?|resolv(?:e|es|ed|ing)|complet(?:e|es|ed|ing)|implement(?:s|ed|ing)?';
const partialWords = 'refs?|references|part of|contributes to|towards|updates|relate[sd] to';
const reference = '(?<![a-z0-9])[a-z][a-z0-9]*-\\d+(?![a-z0-9])';
const token = () => process.env.RELAY_GITHUB_TOKEN?.trim();

// Issue IDs in the branch or title complete the issue on merge. Words such as “Part of ENG-1” only link it.
export function issueReferences({ title, body, branch }) {
  const references = new Map();
  const find = text => text.match(new RegExp(reference, 'gi')) || [];
  const mark = (ids, closes) => { for (const id of ids) references.set(id.toUpperCase(), closes); };
  mark(find(`${branch} ${title}`), true);
  const text = `${title}\n${body || ''}`.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(new RegExp(`\\[(${reference})\\]\\([^)\\s]{0,300}\\)`, 'gi'), '$1')
    .replace(new RegExp(`https://linear\\.app/[\\w-]+/issue/(${reference})[\\w/-]*`, 'gi'), '$1');
  for (const [words, closes] of [[partialWords, false], [closingWords, true]]) {
    const list = new RegExp(`(?<![\\w-])(?:${words}):?\\s+(${reference}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${reference})*)`, 'gi');
    for (const [, ids] of text.matchAll(list)) mark(find(ids), closes);
  }
  return references;
}

async function request(path, fetcher, etag) {
  let response;
  try {
    response = await fetcher(`https://api.github.com${path}`, {
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Relay',
        ...(token() ? { Authorization: `Bearer ${token()}` } : {}), ...(etag ? { 'If-None-Match': etag } : {}) },
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 304) return { unchanged: true };
    if (response.ok) return { value: await response.json(), etag: response.headers.get('etag') };
  } catch {
    assert(false, 'Relay couldn’t reach GitHub. Check the connection and try again.', 502);
  }
  const { status, headers } = response;
  const limited = status === 429 || status === 403 && (headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after'));
  if (limited) {
    const wait = Number(headers.get('retry-after')) * 1000 || Number(headers.get('x-ratelimit-reset')) * 1000 - Date.now();
    throw Object.assign(new Error('GitHub’s request limit was reached. Relay will try again when it resets.'),
      { status: 429, retryAt: Date.now() + Math.min(Math.max(wait || 0, 60_000), 3_600_000) });
  }
  assert(status !== 401, 'GitHub didn’t accept the token. Replace RELAY_GITHUB_TOKEN and restart Relay.', 502);
  assert(![403, 404].includes(status), token() ? 'GitHub can’t find this repository, or the token can’t read its pull requests.'
    : 'GitHub can’t find this repository. A private repository needs a token that can read it.', 404);
  assert(false, `GitHub couldn’t complete the request (${status}).`, 502);
}

// Newest changes come first, so an update that arrives between pages can repeat a pull request but not hide one.
async function changedPulls(repository, fetcher) {
  const since = repository.synced_at ? Date.parse(repository.cursor) : null;
  const size = since === null ? 100 : 30;
  const pulls = new Map();
  let etag = null;
  for (let page = 1; ; page += 1) {
    const result = await request(`/repos/${repository.name}/pulls?state=all&sort=updated&direction=desc&per_page=${size}&page=${page}`,
      fetcher, page === 1 ? repository.etag : null);
    if (result.unchanged) return { pulls: [], etag: repository.etag };
    if (page === 1) etag = result.etag;
    for (const pull of result.value) if (!(Date.parse(pull.updated_at) < since)) pulls.set(pull.number, pulls.get(pull.number) || pull);
    if (result.value.length < size || (since === null ? page === baselinePages : Date.parse(result.value.at(-1).updated_at) < since)) break;
  }
  return { pulls: [...pulls.values()].reverse(), etag };
}

const pullUrl = (repository, number) => `https://github.com/${repository}/pull/${number}`;

function linkedIssues(repository, pull) {
  const links = new Map();
  const add = (id, closes) => {
    const find = issueId => one('SELECT id, duplicate_of_id FROM issues WHERE id = ? AND deleted_at IS NULL', issueId);
    const seen = new Set();
    let issue = find(id);
    while (issue?.duplicate_of_id && !seen.has(issue.id)) {
      seen.add(issue.id);
      issue = find(issue.duplicate_of_id);
    }
    if (issue) links.set(issue.id, links.get(issue.id) || closes);
  };
  for (const [identifier, closes] of issueReferences({ title: pull.title, body: pull.body, branch: pull.head?.ref || '' })) {
    const match = one('SELECT id FROM issues WHERE identifier = ? COLLATE NOCASE', identifier)
      || one('SELECT issue_id AS id FROM issue_aliases WHERE identifier = ? COLLATE NOCASE', identifier);
    if (match) add(match.id, closes);
  }
  const url = pullUrl(repository.name, pull.number);
  for (const { issue_id: id } of all(`SELECT issue_id FROM issue_resources
    WHERE url = ? COLLATE NOCASE OR instr(lower(url), lower(?)) = 1`, url, `${url}/`)) if (!links.has(id)) add(id, true);
  return links;
}

// Call inside a transaction. The first sync records existing pull requests without changing any issue.
function savePulls(repository, pulls, apply) {
  const baseline = !repository.synced_at;
  const teams = new Set();
  const opened = [];
  const settled = new Set();
  for (const pull of pulls) {
    const { number } = pull;
    const state = pull.merged_at ? 'merged' : pull.state === 'closed' ? 'closed' : pull.draft ? 'draft' : 'open';
    const previous = new Map(all('SELECT * FROM github_issue_links WHERE repository_id = ? AND number = ?', repository.id, number)
      .map(link => [link.issue_id, link]));
    const links = linkedIssues(repository, pull);
    if (!links.size && !previous.size) continue;
    run(`INSERT INTO github_pull_requests(repository_id, number, title, author, state) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(repository_id, number) DO UPDATE SET title = excluded.title, author = excluded.author, state = excluded.state`,
    repository.id, number, pull.title, pull.user?.login || '', state);
    for (const id of previous.keys()) {
      teams.add(one('SELECT team_id FROM issues WHERE id = ?', id).team_id);
      if (links.has(id)) continue;
      run('DELETE FROM github_issue_links WHERE repository_id = ? AND number = ? AND issue_id = ?', repository.id, number, id);
      settled.add(id);
    }
    const recent = Date.parse(pull.merged_at) >= Date.parse(repository.connected_at);
    for (const [id, closes] of links) {
      const changed = !baseline && previous.get(id)?.state !== state;
      const pending = changed ? state === 'merged' && closes && recent : Boolean(previous.get(id)?.pending) && closes;
      run(`INSERT INTO github_issue_links(repository_id, number, issue_id, closes, state, pending) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(repository_id, number, issue_id) DO UPDATE SET closes = excluded.closes, state = excluded.state, pending = excluded.pending`,
      repository.id, number, id, Number(closes), state, Number(pending));
      teams.add(one('SELECT team_id FROM issues WHERE id = ?', id).team_id);
      if (!changed) continue;
      if (['draft', 'open'].includes(state)) opened.push([id, `${repository.name}#${number}`]);
      else settled.add(id);
    }
    if (!links.size) run('DELETE FROM github_pull_requests WHERE repository_id = ? AND number = ?', repository.id, number);
  }
  for (const [id, name] of opened) {
    const { issue, rule } = issueWithRule(id);
    if (issue && rule?.pr_open_status_id && ['backlog', 'unstarted'].includes(issue.category)) {
      moveIssue(issue, rule.pr_open_status_id, `after ${name} was opened`, apply);
    }
  }
  for (const id of settled) completeIssue(id, apply);
  return [...teams];
}

function issueWithRule(id) {
  const issue = one(`SELECT issue.id, issue.team_id, status.category FROM issues AS issue JOIN statuses AS status ON status.id = issue.status_id
    JOIN teams AS team ON team.id = issue.team_id WHERE issue.id = ? AND issue.archived_at IS NULL AND issue.deleted_at IS NULL
    AND team.retired_at IS NULL AND team.deleted_at IS NULL`, id);
  return { issue, rule: issue && one('SELECT * FROM team_issue_rules WHERE team_id = ?', issue.team_id) };
}

// An issue with several pull requests moves once none of them is still open.
function completeIssue(id, apply) {
  const links = all(`SELECT link.pending, link.state, repository.name, link.number FROM github_issue_links AS link
    JOIN github_repositories AS repository ON repository.id = link.repository_id WHERE link.issue_id = ? ORDER BY link.pending DESC`, id);
  if (!links[0]?.pending || links.some(link => ['draft', 'open'].includes(link.state))) return;
  run('UPDATE github_issue_links SET pending = 0 WHERE issue_id = ?', id);
  const { issue, rule } = issueWithRule(id);
  if (!issue || ['completed', 'canceled'].includes(issue.category) || rule?.pr_merge === 0) return;
  const status = rule?.pr_merge_status_id
    || one("SELECT id FROM statuses WHERE team_id = ? AND category = 'completed' ORDER BY position LIMIT 1", issue.team_id)?.id;
  if (status) moveIssue(issue, status, `after ${links[0].name}#${links[0].number} was merged`, apply);
}

function moveIssue(issue, status, reason, apply) {
  run('SAVEPOINT github_move');
  try {
    apply(issue.id, status, reason);
  } catch (failure) {
    if (!failure.status) throw failure;
    run('ROLLBACK TO github_move');
    recordActivity(issue.id, 'issue-rules', `couldn’t move this issue ${reason}. ${failure.message}`);
  }
  run('RELEASE github_move');
}

function recordSync(repository, { pulls, etag }, apply) {
  const teams = savePulls(repository, pulls, apply);
  const cursor = pulls.length ? pulls.at(-1).updated_at : repository.cursor;
  run('UPDATE github_repositories SET synced_at = ?, cursor = ?, etag = ?, error = NULL, retry_at = NULL WHERE id = ?', now(), cursor, etag, repository.id);
  return teams;
}

export function githubSnapshot(actor, issues) {
  const visible = new Set(issues.map(issue => issue.id));
  const pullRequests = all(`SELECT link.issue_id, link.closes, link.number, pull.title, pull.author, pull.state, repository.name AS repository
    FROM github_issue_links AS link JOIN github_pull_requests AS pull ON pull.repository_id = link.repository_id AND pull.number = link.number
    JOIN github_repositories AS repository ON repository.id = link.repository_id ORDER BY repository.name, link.number DESC`)
    .filter(link => visible.has(link.issue_id)).map(link => ({ ...link, url: pullUrl(link.repository, link.number) }));
  const repositories = all(`SELECT repository.id, repository.name, repository.synced_at, repository.error,
    (SELECT count(*) FROM github_pull_requests WHERE repository_id = repository.id) AS linked FROM github_repositories AS repository ORDER BY name`);
  return { pullRequests, github: { connected: repositories.length,
    ...(actor.role === 'owner' ? { repositories, authenticated: Boolean(token()) } : {}) } };
}

export async function connectRepository(actor, input, apply, fetcher = fetch) {
  assert(actor.role === 'owner', 'Only the workspace owner can connect a repository.', 403);
  const path = string(input.repository, 200, 'Repository').replace(/^(?:https:\/\/)?(?:www\.)?github\.com\//i, '').replace(/(?:\.git)?\/?$/i, '');
  assert(/^[\w.-]+\/[\w.-]+$/.test(path) && !path.split('/').some(part => /^\.+$/.test(part)), 'Enter a repository as owner/name or its GitHub address.');
  const available = () => {
    assert(!one('SELECT 1 FROM github_repositories WHERE name = ?', path), 'This repository is already connected.', 409);
    assert(one('SELECT count(*) AS total FROM github_repositories').total < repositoryLimit, `Connect up to ${repositoryLimit} repositories.`, 409);
  };
  available();
  const { value } = await request(`/repos/${path}`, fetcher);
  const repository = { id: randomUUID(), name: value.full_name, connected_at: now(), synced_at: null, cursor: null, etag: null };
  const changes = await changedPulls(repository, fetcher);
  return transaction(() => {
    available();
    assert(!one('SELECT 1 FROM github_repositories WHERE name = ?', repository.name), 'This repository is already connected.', 409);
    run('INSERT INTO github_repositories(id, name, connected_at) VALUES (?, ?, ?)', repository.id, repository.name, repository.connected_at);
    recordWorkspaceAudit(actor, 'repository_connected', repository, 'Connected a GitHub repository');
    // The first page of a later sync has a different size, so its ETag starts fresh.
    recordSync(repository, { ...changes, etag: null }, apply);
    run('DELETE FROM review_connection_requests');
    return { id: repository.id, name: repository.name, linked: one('SELECT count(*) AS total FROM github_pull_requests WHERE repository_id = ?', repository.id).total };
  });
}

export function disconnectRepository(actor, id) {
  assert(actor.role === 'owner', 'Only the workspace owner can disconnect a repository.', 403);
  return transaction(() => {
    const repository = one('SELECT * FROM github_repositories WHERE id = ?', id);
    assert(repository, 'Repository not found.', 404);
    run('DELETE FROM github_repositories WHERE id = ?', id);
    recordWorkspaceAudit(actor, 'repository_disconnected', repository, 'Disconnected a GitHub repository');
    return { removed: true };
  });
}

let syncing = false;

// GitHub allows 60 requests an hour without a token, so those checks are spaced out.
export async function syncRepositories(apply, fetcher = fetch, time = Date.now()) {
  if (syncing) return { teams: [], changed: false };
  syncing = true;
  const teams = new Set();
  let changed = false;
  try {
    const interval = token() ? 55_000 : 295_000;
    for (const repository of all('SELECT * FROM github_repositories ORDER BY synced_at')) {
      if (time < Math.max(repository.retry_at ?? 0, Date.parse(repository.synced_at) + interval)) continue;
      try {
        const changes = await changedPulls(repository, fetcher);
        for (const team of transaction(() => one('SELECT 1 FROM github_repositories WHERE id = ?', repository.id)
          ? recordSync(repository, changes, apply) : [])) teams.add(team);
        changed ||= Boolean(repository.error);
      } catch (failure) {
        if (!failure.status) console.error('GitHub sync failed', failure);
        const message = failure.status ? failure.message : 'Relay couldn’t save the latest pull requests.';
        run('UPDATE github_repositories SET error = ?, retry_at = ? WHERE id = ?', message, failure.retryAt ?? time + interval, repository.id);
        changed ||= repository.error !== message;
      }
    }
  } finally {
    syncing = false;
  }
  return { teams: [...teams], changed };
}
