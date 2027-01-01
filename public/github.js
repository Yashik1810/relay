import { escape } from './accounts.js';
import { icon } from './icons.js';

const states = { draft: 'Draft', open: 'Open', merged: 'Merged', closed: 'Closed' };

export function branchName(issue) {
  const words = issue.title.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f'’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  let name = issue.identifier.toLowerCase();
  for (const word of words) {
    if (name.length + word.length > 59) break;
    name += `-${word}`;
  }
  return name;
}

function pullRow(pull, detail) {
  return `<li><div class="project-resource-name"><a href="${escape(pull.url)}" target="_blank" rel="noopener noreferrer">${escape(pull.title)} <span aria-hidden="true">↗</span><span class="visually-hidden"> (opens in a new tab)</span></a>
      <span class="muted">${escape(pull.repository)}#${pull.number}${pull.author ? ` · ${escape(pull.author)}` : ''}${detail}</span></div>
    <span class="subtle-tag pull-state ${pull.state}">${states[pull.state]}</span></li>`;
}

export function issuePullRequests(issue, pulls) {
  const linked = pulls.filter(pull => pull.issue_id === issue.id);
  return linked.length ? `<section class="detail-section issue-resources" aria-labelledby="issue-pulls"><header class="detail-section-heading"><h3 id="issue-pulls">Pull requests</h3></header>
    <ul class="settings-list">${linked.map(pull => pullRow(pull, pull.closes ? '' : ' · Linked for reference')).join('')}</ul></section>` : '';
}

export function openPullRequests(data, issueHref) {
  const pulls = Map.groupBy(data.pullRequests.filter(pull => ['draft', 'open'].includes(pull.state)), pull => pull.url);
  return `<section class="reviews-section" aria-labelledby="open-pulls"><h3 id="open-pulls">Open pull requests${pulls.size ? ` (${pulls.size})` : ''}</h3>
    ${pulls.size ? `<ul class="settings-list">${[...pulls.values()].map(links => pullRow(links[0], links.map(link => {
      const issue = data.issues.find(item => item.id === link.issue_id);
      return ` · <a href="${escape(issueHref(issue))}">${escape(issue.identifier)}</a>`;
    }).join(''))).join('')}</ul>` : '<p>Open pull requests that mention an issue ID appear here.</p>'}</section>`;
}

export function repositoryList(github) {
  const date = value => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return `<section class="reviews-section" aria-labelledby="repositories"><h3 id="repositories" tabindex="-1">Repositories</h3>
    ${github.repositories.length ? `<ul class="settings-list">${github.repositories.map(item => `<li><div class="settings-identity"><strong>${escape(item.name)}</strong>
      <span ${item.error ? 'class="form-error"' : ''}>${item.error ? escape(item.error) : `${item.linked} linked pull ${item.linked === 1 ? 'request' : 'requests'} · Checked ${escape(date(item.synced_at))}`}</span></div>
      <button type="button" class="button compact" data-action="disconnect-repository" data-id="${escape(item.id)}" aria-label="Disconnect ${escape(item.name)}">Disconnect</button></li>`).join('')}</ul>` : '<p>No repositories connected yet.</p>'}
    <p class="field-hint">${github.authenticated ? 'Relay checks for changes every minute using your GitHub token.' : 'Relay checks public repositories every 5 minutes. Private repositories need a GitHub token, which also makes checks run every minute. The README explains how to add one.'}</p></section>`;
}

export const connectRepositoryFields = `<label class="form-field">Repository<input name="repository" maxlength="200" required autofocus autocomplete="off" spellcheck="false" placeholder="owner/name"></label>
  <p class="field-hint">Pull requests link to issues by an ID such as ENG-123 in the branch, title, or description. Merging one moves its issue to the team’s completed status. You can change that under Issue rules in each team’s settings. Pull requests that are already merged won’t change any issues.</p>`;
