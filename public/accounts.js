export function escape(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

export const relayMark = '<span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>';

export const roleNames = { owner: 'Owner', member: 'Member', guest: 'Guest' };
export const workspaceBadge = workspace => workspace.badge || workspace.name.trim().split(/\s+/)
  .slice(0, 2).map(word => [...word][0]).join('').toUpperCase();

export function accountPage(mode, workspace) {
  const setup = mode === 'setup';
  const join = mode === 'join';
  const switchAccount = mode === 'switch';
  const title = setup ? 'Set up your workspace' : join ? 'Accept your invitation' : switchAccount ? 'Switch accounts to join' : 'Sign in to Relay';
  const fields = `
    ${setup ? `<label class="form-field">Workspace name<input name="workspace" value="${escape(workspace)}" maxlength="80" required></label>` : ''}
    ${setup || join ? '<label class="form-field">Your name<input name="name" autocomplete="name" maxlength="80" required></label>' : ''}
    ${join ? '' : '<label class="form-field">Email<input name="email" type="email" autocomplete="username" maxlength="254" required></label>'}
    <label class="form-field">Password<input name="password" type="password" autocomplete="${setup || join ? 'new-password' : 'current-password'}" maxlength="256" ${setup || join ? 'minlength="15" aria-describedby="password-hint"' : ''} required>
      ${setup || join ? '<span id="password-hint" class="field-hint">Use at least 15 characters.</span>' : ''}</label>`;
  return `<div class="account-shell">
    <section class="account-brand" aria-label="Relay"><div class="account-wordmark">${relayMark}<span>Relay</span></div>
      <div class="account-art" aria-hidden="true"><div></div><div></div><div></div></div>
    </section>
    <section class="account-content"><div class="account-panel"><h1>${title}</h1>
      ${switchAccount ? '<p class="account-help">Sign out of your current account to use this invitation.</p><button type="button" class="button primary" data-action="switch-account">Sign out and join</button>' : `
      ${setup ? '<p class="account-help">Your existing issues, projects, and links carry over to the new account.</p>' : !join && workspace ? `<p class="account-help">${escape(workspace)}</p>` : ''}
      <form id="account-form" data-mode="${mode}">${fields}<p class="form-error" role="alert"></p>
        <button type="submit" class="button primary">${setup ? 'Create owner account' : join ? 'Join workspace' : 'Sign in'}</button></form>`}
      ${join || switchAccount ? '<a href="#issues" class="account-link">Return to workspace</a>' : ''}
    </div></section></div>`;
}

export function settingsPage(settings, setup = '') {
  const date = value => new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `<div class="settings-stack">
    ${setup}
    <section class="settings-section" aria-labelledby="settings-people"><header><h2 id="settings-people">Members</h2><button class="button compact" data-action="invite">+ Invite someone</button></header>
      <ul class="settings-list">${settings.members.map(person => `<li><span class="avatar ${escape(person.color)}" aria-hidden="true">${escape(person.initials)}</span>
        <div class="settings-identity"><strong>${escape(person.name)}</strong><span>${escape(person.email)}</span></div><span class="subtle-tag">${roleNames[person.role]}</span>
        ${person.deactivated_at ? '<span class="subtle-tag">Inactive</span>' : ''}
        ${person.role === 'owner' ? '' : `<div class="settings-actions">${person.deactivated_at ? '' : `<button type="button" class="button compact" data-action="workspace-member-role" data-id="${escape(person.id)}"
          aria-label="Change role for ${escape(person.name)}">Change role</button>`}
          <button type="button" class="button compact" data-action="workspace-member-access" data-id="${escape(person.id)}"
            aria-label="${person.deactivated_at ? 'Reactivate' : 'Deactivate'} ${escape(person.name)}">${person.deactivated_at ? 'Reactivate' : 'Deactivate'}</button></div>`}</li>`).join('')}</ul>
    </section>
    ${settings.invitations.length ? `<section class="settings-section" aria-labelledby="settings-invites"><header><h2 id="settings-invites">Pending invitations</h2></header>
      <ul class="settings-list">${settings.invitations.map(invite => `<li><div class="settings-identity"><strong>${escape(invite.email)}</strong><span>${roleNames[invite.role]} · Expires ${date(invite.expires_at)}</span></div>
        <button type="button" class="text-button" data-action="revoke-invite" data-id="${invite.id}">Revoke</button></li>`).join('')}</ul></section>` : ''}
    <section class="settings-section" aria-labelledby="settings-labels"><header><h2 id="settings-labels">Issue labels</h2><a class="button compact" href="#settings/labels">Manage workspace labels</a></header></section>
    <section class="settings-section" aria-labelledby="settings-project-labels"><header><h2 id="settings-project-labels">Project labels</h2><a class="button compact" href="#settings/project-labels">Manage project labels</a></header></section>
    <section class="settings-section" aria-labelledby="settings-templates"><header><h2 id="settings-templates">Issue templates</h2><a class="button compact" href="#settings/templates">Manage workspace templates</a></header></section>
    <section class="settings-section" aria-labelledby="settings-project-templates"><header><h2 id="settings-project-templates">Project templates</h2><a class="button compact" href="#settings/project-templates">Manage project templates</a></header></section>
    <section class="settings-section" aria-labelledby="settings-project-statuses"><header><h2 id="settings-project-statuses">Project statuses</h2><a class="button compact" href="#settings/project-statuses">Manage project statuses</a></header></section>
    <section class="settings-section" aria-labelledby="settings-reviews"><header><h2 id="settings-reviews">Code reviews</h2><a class="button compact" href="#reviews">View connection requests</a></header></section>
    <section class="settings-section" aria-labelledby="settings-teams"><header><h2 id="settings-teams">Teams and access</h2>
      <div class="settings-actions"><a class="button compact" href="#settings/deleted-teams">Recently deleted teams</a>
        <button type="button" class="button compact" data-action="create-workspace-team">New team</button></div></header>
      <ul class="settings-list">${settings.teams.map(team => `<li><span class="team-badge ${team.color}" aria-hidden="true">${escape(team.code.slice(0, 2))}</span>
        <div class="settings-identity"><strong>${escape(team.name)}</strong><span>${team.visibility === 'private' ? 'Private team' : 'Visible to workspace members'} · Triage ${team.triage_enabled ? 'on' : 'off'}</span></div>
        <div class="settings-actions">${team.retired_at ? `<span class="subtle-tag">Retired</span><a class="button compact" href="#team/${escape(team.id)}/home">View team</a>` : `<a class="button compact" href="#team/${escape(team.id)}/settings" aria-label="Owners and members of ${escape(team.name)}">Owners and members</a>
        <button type="button" class="button compact" data-action="edit-workspace-team" data-id="${escape(team.id)}" aria-label="Edit details for ${escape(team.name)}">Details</button>
        <button type="button" class="button compact" data-action="team-triage" data-id="${team.id}" aria-label="Triage settings for ${escape(team.name)}">Triage</button>
        <button type="button" class="button compact" data-action="team-triage-routing" data-id="${team.id}" aria-label="Triage routing for ${escape(team.name)}">Routing</button>
        <button type="button" class="button compact" data-action="team-rollover" data-id="${team.id}" aria-label="Cycle settings for ${escape(team.name)}">Cycles</button>
        <button type="button" class="button compact" data-action="team-issue-rules" data-id="${team.id}" aria-label="Issue rules for ${escape(team.name)}">Issue rules</button>
        <button type="button" class="button compact" data-action="team-response-target" data-id="${team.id}" aria-label="Request deadlines for ${escape(team.name)}">Request deadlines</button>
        <a class="button compact" href="#team/${team.id}/recurrences" aria-label="Recurring issues for ${escape(team.name)}">Recurring issues</a>
        <button type="button" class="button compact" data-action="team-estimates" data-id="${team.id}" aria-label="Estimate settings for ${escape(team.name)}">Estimates</button>
        <a class="button compact" href="#settings/${team.id}" aria-label="Workflow settings for ${escape(team.name)}">Workflow</a>
        <a class="button compact" href="#settings/labels/${team.id}" aria-label="Labels for ${escape(team.name)}">Labels</a>
        <a class="button compact" href="#settings/project-labels/${team.id}" aria-label="Project labels for ${escape(team.name)}">Project labels</a>
        <button type="button" class="button compact" data-action="team-hierarchy" data-id="${team.id}" aria-label="Team hierarchy for ${escape(team.name)}">Team hierarchy</button>
        <a class="button compact" href="#settings/templates/${team.id}" aria-label="Templates for ${escape(team.name)}">Templates</a>
        <a class="button compact" href="#settings/project-templates/${team.id}" aria-label="Project templates for ${escape(team.name)}">Project templates</a>
        <a class="button compact" href="#settings/intake/${team.id}" aria-label="Request forms for ${escape(team.name)}">Request forms</a>
        <button type="button" class="button compact" data-action="team-access" data-id="${team.id}" aria-label="Manage access to ${escape(team.name)}">Manage access</button>`}
        <button type="button" class="button compact" data-action="team-retirement" data-id="${escape(team.id)}"
          aria-label="${team.retired_at ? 'Restore' : 'Retire'} ${escape(team.name)}">${team.retired_at ? 'Restore team' : 'Retire team'}</button>
        <button type="button" class="button compact" data-action="team-delete" data-id="${escape(team.id)}" aria-label="Delete ${escape(team.name)}">Delete team</button></div></li>`).join('')}</ul></section>
  </div>`;
}
