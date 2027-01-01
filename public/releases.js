import { escape } from './accounts.js';
import { icon } from './icons.js';

export const releaseStages = [
  { id: 'planned', name: 'Planned' }, { id: 'building', name: 'In progress' },
  { id: 'released', name: 'Released' }, { id: 'canceled', name: 'Canceled' },
];
const stageOrder = ['building', 'planned', 'released', 'canceled'];
const day = value => new Date(value.length === 10 ? `${value}T00:00:00` : value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function releaseProgress(release, data) {
  const categories = new Map(data.statuses.map(status => [status.id, status.category]));
  const issues = data.issues.filter(issue => release.issue_ids.includes(issue.id) && categories.get(issue.status_id) !== 'canceled');
  const done = issues.filter(issue => categories.get(issue.status_id) === 'completed').length;
  return { done, total: issues.length, percent: issues.length ? Math.round(done / issues.length * 100) : 0 };
}

export function draftReleaseNotes(release, data) {
  const completed = new Set(data.statuses.filter(status => status.category === 'completed').map(status => status.id));
  return data.issues.filter(issue => release.issue_ids.includes(issue.id) && completed.has(issue.status_id))
    .map(issue => `- ${issue.title.replace(/([\\`*_[\]<>#])/g, '\\$1')} (${issue.identifier})`).join('\n');
}

const progressBar = ({ done, total, percent }) => `<span class="release-progress"><progress max="100" value="${percent}" aria-label="${done} of ${total} issues complete"></progress><span>${done}/${total}</span></span>`;
const when = release => release.stage === 'released' ? `Released ${day(release.released_at)}` : release.target_date ? `Target ${day(release.target_date)}` : 'No target date';

export function releaseDirectory(data) {
  if (!data.releases.length) return `<div class="empty"><strong>No releases yet</strong><p>Group finished issues into a version, track what is left, and publish notes.</p></div>`;
  return `<div class="release-directory">${stageOrder.map(stage => {
    const releases = data.releases.filter(release => release.stage === stage);
    return releases.length ? `<section aria-labelledby="release-stage-${stage}"><h2 class="release-group" id="release-stage-${stage}"><span class="release-dot ${stage}" aria-hidden="true"></span>${releaseStages.find(option => option.id === stage).name}<span class="muted">${releases.length}</span></h2>
      <ul>${releases.map(release => `<li><a class="release-row" href="#releases/${escape(release.id)}"><span class="release-version">${escape(release.version)}</span>
        <strong>${escape(release.name)}</strong><span class="release-team muted">${escape(data.teams.find(team => team.id === release.team_id).name)}</span>
        ${progressBar(releaseProgress(release, data))}<span class="release-date muted">${when(release)}</span></a></li>`).join('')}</ul></section>` : '';
  }).join('')}</div>`;
}

export function releaseDetail(release, data, { issueHref, statusIcon, renderMarkdown }) {
  const issues = data.issues.filter(issue => release.issue_ids.includes(issue.id));
  const editable = data.role !== 'guest' && !data.teams.find(team => team.id === release.team_id).retired_at;
  return `<article class="release-page"><header><span class="release-version">${escape(release.version)}</span><h1>${escape(release.name)}</h1>
      <p class="muted"><span class="release-dot ${release.stage}" aria-hidden="true"></span>${releaseStages.find(option => option.id === release.stage).name} · ${when(release)}</p>
      ${editable ? `<div class="release-actions"><button type="button" class="button compact" data-action="edit-release">Edit release</button>
        <button type="button" class="button compact" data-action="release-issues">Choose issues</button>
        <button type="button" class="button compact delete-issue-action" data-action="delete-release">Delete</button></div>` : ''}</header>
    <section aria-labelledby="release-notes-title"><h2 id="release-notes-title">Release notes</h2>
      ${release.notes ? `<div class="markdown-content">${renderMarkdown(release.notes)}</div>` : '<p class="muted">No notes yet.</p>'}
      ${editable && issues.length ? '<button type="button" class="button compact" data-action="draft-release-notes">Draft from completed issues</button>' : ''}</section>
    <section aria-labelledby="release-issues-title"><h2 id="release-issues-title">Issues</h2>${progressBar(releaseProgress(release, data))}
      ${issues.length ? `<ul class="release-issue-list">${issues.map(issue => `<li><a href="${escape(issueHref(issue))}">${statusIcon(data.statuses.find(status => status.id === issue.status_id))}
        <span class="muted">${escape(issue.identifier)}</span><span>${escape(issue.title)}</span></a></li>`).join('')}</ul>` : '<p class="muted">No issues in this release.</p>'}</section></article>`;
}

export function releaseFields(release, teams) {
  return `${release.id ? '' : `<label class="form-field">Team<select name="team_id" required>${teams.map(team => `<option value="${escape(team.id)}">${escape(team.name)}</option>`).join('')}</select></label>`}
    <label class="form-field">Name<input name="name" maxlength="100" required autofocus value="${escape(release.name)}"></label>
    <label class="form-field">Version<input name="version" maxlength="40" required placeholder="1.4.0" value="${escape(release.version)}"></label>
    <label class="form-field">Stage<select name="stage">${releaseStages.map(stage => `<option value="${stage.id}" ${stage.id === (release.stage || 'planned') ? 'selected' : ''}>${stage.name}</option>`).join('')}</select></label>
    <label class="form-field">Target date<input name="target_date" type="date" value="${escape(release.target_date || '')}"></label>
    <label class="form-field">Release notes<textarea name="notes" rows="8" maxlength="20000">${escape(release.notes)}</textarea><span class="field-hint">Markdown is supported.</span></label>`;
}

export function releaseIssueFields(release, issues) {
  return `<label class="form-field">Find an issue<input type="search" data-release-search placeholder="Title or ID"></label>
    <fieldset class="release-picker"><legend class="visually-hidden">Issues in this release</legend>${issues.map(issue => `<label data-release-option="${escape(`${issue.identifier} ${issue.title}`.toLowerCase())}">
      <input type="checkbox" name="issue_ids" value="${escape(issue.id)}" ${release.issue_ids.includes(issue.id) ? 'checked' : ''}><span class="muted">${escape(issue.identifier)}</span><span>${escape(issue.title)}</span></label>`).join('')}</fieldset>`;
}
