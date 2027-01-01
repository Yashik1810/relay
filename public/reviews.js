import { escape } from './accounts.js';
import { openPullRequests, repositoryList } from './github.js';
import { icon } from './icons.js';

export function reviewsPage(setup, demoOpen, data, issueHref) {
  const { github } = data;
  const isOwner = Boolean(setup.requests);
  return `<div class="reviews-page">
    <section class="reviews-intro" aria-labelledby="reviews-intro-title">
      <span class="reviews-symbol">${icon('reviews')}</span>
      <h2 id="reviews-intro-title" tabindex="-1">Code reviews</h2>
      <p>Connect a GitHub repository to see pull requests on the issues they mention and move those issues when the work merges.</p>
      <p class="reviews-connection" role="status">${github.connected ? `${github.connected} ${github.connected === 1 ? 'repository' : 'repositories'} connected.` : isOwner ? 'No repository is connected.' : setup.requested ? 'Your connection request is pending.' : 'No repository is connected. Ask the workspace owner to set up a connection.'}</p>
      <div class="reviews-actions">
        ${isOwner ? '<button type="button" class="button primary" data-action="connect-repository">Connect repository</button>' : github.connected ? '' : `<button type="button" class="button ${setup.requested ? '' : 'primary'}" data-action="review-connection">${setup.requested ? 'Cancel request' : 'Request repository connection'}</button>`}
        <button type="button" class="button" data-action="review-navigation">${setup.hidden ? 'Show Reviews in sidebar' : 'Hide Reviews for me'}</button>
      </div>
    </section>
    ${github.connected ? openPullRequests(data, issueHref) : ''}
    ${isOwner ? repositoryList(github) : ''}
    ${isOwner && !github.connected ? `<section class="reviews-section" aria-labelledby="reviews-requests">
      <h3 id="reviews-requests" tabindex="-1">Connection requests${setup.requests.length ? ` (${setup.requests.length})` : ''}</h3>
      ${setup.requests.length ? `<ul class="settings-list">${setup.requests.map(person => `<li>
        <div class="settings-identity"><strong>${escape(person.name)}</strong><span>Requested ${escape(new Date(person.requested_at).toLocaleDateString())}</span></div>
        <button type="button" class="button compact" data-action="review-dismiss" data-id="${escape(person.id)}" aria-label="Dismiss request from ${escape(person.name)}">Dismiss</button>
      </li>`).join('')}</ul>` : '<p>No pending connection requests.</p>'}
    </section>` : ''}
    ${github.connected ? '' : `<details class="reviews-section reviews-demo" ${demoOpen ? 'open' : ''}>
      <summary>See an example review</summary>
      <div class="reviews-demo-content">
        <h3>Validate workspace invitations</h3>
        <p>Example pull request #42 · Review requested</p>
        <dl><dt>Linked issue</dt><dd>PLT-24 · Handle expired invitations</dd>
          <dt>Files changed</dt><dd>2 files · +18 / −4</dd>
          <dt>Checks</dt><dd>2 passed</dd>
          <dt>Discussion</dt><dd>1 unresolved comment</dd></dl>
        <p>Use the assigned queue to find reviews waiting on you and the requested queue to track reviews on your changes.</p>
      </div>
    </details>`}
  </div>`;
}
