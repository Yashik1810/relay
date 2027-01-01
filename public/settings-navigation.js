import { escape, workspaceBadge } from './accounts.js';
import { icon } from './icons.js';

const groups = [
  ['Workspace', [['Overview', '#settings'], ['Workspace identity', '#settings?focus=settings-identity', 'name badge'], ['Members and invitations', '#settings?focus=settings-people'],
    ['Teams and access', '#settings?focus=settings-teams'], ['Recently deleted teams', '#settings/deleted-teams', 'restore recover'],
    ['Audit log', '#settings/audit', 'activity history access changes']]],
  ['Issues', [['Issue labels', '#settings/labels'], ['Issue templates', '#settings/templates'],
    ['Import and export', '#settings?focus=settings-transfer', 'csv download upload']]],
  ['Projects', [['Project statuses', '#settings/project-statuses'], ['Project labels', '#settings/project-labels'],
    ['Project templates', '#settings/project-templates']]],
  ['Features', [['Code reviews', '#settings?focus=settings-reviews', 'github repository pull requests'], ['API and webhooks', '#settings/api', 'keys developer integrations'], ['Cycle settings', '#settings?focus=settings-teams', 'schedules rollover estimates'],
    ['Triage and request forms', '#settings?focus=settings-teams', 'intake routing deadlines']]],
];

export function settingsNavigation(workspace, destination, route, teams) {
  const link = ([label, href, terms = ''], current = false) => `<a class="nav-link${current ? ' selected' : ''}" href="${escape(href)}"
    data-settings-search-item="${escape(label + ' ' + terms)}"${current ? ' aria-current="page"' : ''}>${escape(label)}</a>`;
  teams = teams.filter(team => !team.retired_at);
  const sections = [...groups, ...(teams.length ? [['Team workflows', teams.map(team =>
    [team.name, `#settings/${encodeURIComponent(team.id)}`, `${team.code} workflow statuses`])]] : [])];
  return `<div class="workspace-identity settings-nav-identity"><span class="workspace-initials" aria-hidden="true">${escape(workspaceBadge(workspace))}</span><strong>${escape(workspace.name)}</strong>
    <button type="button" class="sidebar-control mobile-nav-close" data-action="close-nav" aria-label="Close settings navigation">${icon('close')}</button></div>
    <a href="${escape(destination)}" class="nav-link settings-back">${icon('back', 'nav-icon')} Back to app</a>
    <div class="settings-nav-search"><label for="settings-navigation-search" class="visually-hidden">Search settings</label>
      <input id="settings-navigation-search" type="search" placeholder="Search settings" maxlength="120"></div>
    <div class="sidebar-links"><nav aria-label="Workspace settings">
      ${sections.map(([title, links]) => `<section data-settings-nav-group><h2 class="nav-label">${title}</h2>
        <div class="nav-stack">${links.map(item => link(item, item[1] === route && (title !== 'Features' || item[1] !== '#settings?focus=settings-teams'))).join('')}</div></section>`).join('')}
      <p class="settings-nav-empty" role="status" hidden>No settings match.</p>
    </nav></div>`;
}

export function filterSettingsNavigation(sidebar, query) {
  const words = query.trim().toLowerCase().split(/\s+/);
  let count = 0;
  for (const group of sidebar.querySelectorAll('[data-settings-nav-group]')) {
    let matches = 0;
    for (const link of group.querySelectorAll('[data-settings-search-item]')) {
      link.hidden = !words.every(word => link.dataset.settingsSearchItem.toLowerCase().includes(word));
      if (!link.hidden) matches++;
    }
    group.hidden = !matches;
    count += matches;
  }
  sidebar.querySelector('.settings-nav-empty').hidden = count !== 0;
}

export function workspaceSetupStatus(settings, data) {
  const steps = [
    ['Invite teammates', settings.members.filter(member => !member.deactivated_at).length > 1, settings.invitations.length ? 'Invitation pending' : 'Invite a teammate',
      '<button type="button" class="button compact" data-action="invite">Invite teammate</button>'],
    ['Set up a private team', settings.teams.some(team => team.visibility === 'private'), 'Ready to set up',
      '<a class="button compact" href="#settings?focus=settings-teams">Manage teams</a>'],
    ['Create a workspace issue template', data.issueTemplates.some(template => !template.team_id && !template.archived_at), 'Ready to set up',
      '<a class="button compact" href="#settings/templates">Open templates</a>'],
  ];
  return `<section class="settings-section" aria-labelledby="settings-transfer"><header><h2 id="settings-transfer">Import and export</h2>
      <div class="settings-actions"><button type="button" class="button compact" data-action="import-issues">Import issues</button>
        <a class="button compact" href="/api/issues/export" download>Export issues</a></div></header></section>
    <section class="settings-section" aria-labelledby="settings-identity"><header><h2 id="settings-identity">Workspace identity</h2>
    <button type="button" class="button compact" data-action="edit-workspace-identity">Edit identity</button></header>
    <ul class="settings-list"><li><span class="workspace-initials" aria-hidden="true">${escape(workspaceBadge(data.workspace))}</span>
      <div class="settings-identity"><strong>${escape(data.workspace.name)}</strong><span>${data.workspace.badge ? 'Custom badge' : 'Automatic badge'}</span></div></li></ul></section>
    <section class="settings-section" aria-labelledby="settings-setup"><header><h2 id="settings-setup">Workspace setup</h2></header>
    <ul class="settings-list">${steps.map(([name, done, pending, action]) => `<li><div class="settings-identity"><strong>${name}</strong>
      <span>${done ? 'Complete' : pending}</span></div>${action}</li>`).join('')}</ul></section>`;
}
