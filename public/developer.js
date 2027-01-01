import { escape } from './accounts.js';

const timestamp = value => escape(new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }));
export const webhookResources = [{ id: 'Issue', name: 'Issues' }, { id: 'Comment', name: 'Comments' }, { id: 'Project', name: 'Projects' }];
const accessNames = { read: 'Read only', write: 'Read and make changes' };

export function keyList(keys, showPeople = false) {
  return keys.length ? `<ul class="settings-list">${keys.map(key => `<li><div class="settings-identity"><strong>${escape(key.name)}</strong>
      <span>${showPeople ? `${escape(key.person)} · ` : ''}${accessNames[key.access]} · Ends in ${escape(key.hint)} · ${key.last_used_at ? `Used ${timestamp(key.last_used_at)}` : 'Not used yet'}</span></div>
      <button type="button" class="button compact" data-action="revoke-api-key" data-id="${escape(key.id)}" data-name="${escape(key.name)}" aria-label="Revoke ${escape(key.name)}">Revoke</button></li>`).join('')}</ul>`
    : `<p class="muted">${showPeople ? 'Nobody has created an API key.' : 'You don’t have any API keys.'}</p>`;
}

export const apiKeyFields = `<label class="form-field">Name<input name="name" maxlength="60" required autofocus autocomplete="off" placeholder="What will use this key?"></label>
  <fieldset class="checklist"><legend>Access</legend><div>
    <label><input type="radio" name="access" value="read" checked><span>${accessNames.read}</span></label>
    <label><input type="radio" name="access" value="write"><span>${accessNames.write}</span></label></div></fieldset>
  <p class="field-hint">The key acts as you and reaches the same teams you can.</p>`;

function deliveryRow(item) {
  const [tag, state] = { delivered: ['Delivered', 'merged'], failed: ['Failed', 'closed'], pending: [item.attempts ? 'Retrying' : 'Waiting', 'draft'] }[item.status];
  return `<li><div class="settings-identity"><strong>${escape(item.event)}</strong>
    <span>${timestamp(item.attempted_at ?? item.created_at)}${item.error ? ` · ${escape(item.error)}` : ''}${item.status === 'pending' && item.attempts ? ` Next try ${timestamp(item.next_attempt_at)}.` : ''}</span></div>
    <span class="subtle-tag pull-state ${state}">${tag}</span></li>`;
}

export function developerPage({ webhooks, keys }, teams) {
  const team = id => id ? teams.find(item => item.id === id)?.name || 'Unavailable team' : 'All teams except private ones';
  return `<div class="settings-stack developer-page"><section class="settings-section" aria-labelledby="webhooks"><header><h2 id="webhooks" tabindex="-1">Webhooks</h2>
      <button type="button" class="button compact" data-action="create-webhook">New webhook</button></header>
      ${webhooks.length ? `<ul class="settings-list">${webhooks.map(hook => `<li class="webhook"><div class="webhook-summary"><div class="settings-identity"><strong>${escape(hook.name)}</strong>
          <span>${escape(hook.url)}</span><span>${hook.resources.map(id => webhookResources.find(item => item.id === id).name).join(', ')} · ${escape(team(hook.team_id))}</span>
          ${hook.stopped ? '<span class="form-error">Turned off because the address kept failing. Fix it, then turn the webhook on again.</span>' : ''}</div>
        <span class="subtle-tag">${hook.enabled ? 'On' : 'Off'}</span>
        <div class="settings-actions">${[['test-webhook', 'Send test'], ['edit-webhook', 'Edit'], ['webhook-secret', 'Replace secret'], ['remove-webhook', 'Delete']].map(([action, label]) =>
          `<button type="button" class="button compact" data-action="${action}" data-id="${escape(hook.id)}" aria-label="${label} ${escape(hook.name)}">${label}</button>`).join('')}</div></div>
        <details data-webhook="${escape(hook.id)}"><summary>Recent deliveries</summary>${hook.deliveries.length ? `<ul class="settings-list">${hook.deliveries.map(deliveryRow).join('')}</ul>` : '<p class="muted">Nothing sent yet.</p>'}</details></li>`).join('')}</ul>`
        : '<p class="muted">Webhooks tell another service when something changes in Relay.</p>'}</section>
    <section class="settings-section" aria-labelledby="api-keys"><header><h2 id="api-keys" tabindex="-1">API keys</h2>
      <button type="button" class="button compact" data-action="create-api-key">New API key</button></header>${keyList(keys, true)}</section></div>`;
}

export function webhookFields(hook, teams) {
  return `<label class="form-field">Name<input name="name" maxlength="60" required autofocus value="${escape(hook.name || '')}"></label>
    <label class="form-field">Address<input name="url" type="url" maxlength="2048" required placeholder="https://example.com/relay" value="${escape(hook.url || '')}"></label>
    <fieldset class="checklist"><legend>Changes to send</legend><div>${webhookResources.map(item => `<label><input type="checkbox" name="resources" value="${item.id}" ${!hook.id || hook.resources.includes(item.id) ? 'checked' : ''}><span>${item.name}</span></label>`).join('')}</div></fieldset>
    <label class="form-field">Teams<select name="team_id"><option value="">All teams except private ones</option>${teams.map(team => `<option value="${escape(team.id)}" ${team.id === hook.team_id ? 'selected' : ''}>${escape(team.name)}</option>`).join('')}</select></label>
    ${hook.id ? `<label class="setting-check"><input type="checkbox" name="enabled" ${hook.enabled ? 'checked' : ''}> Send changes to this address</label>` : ''}
    <p class="field-hint">The full title, description, and comment text are sent to this address. Use one you trust.</p>`;
}

export function secretReady(title, help, value) {
  return `<div class="form-header"><h2 id="form-title">${title}</h2><button type="button" class="icon-button" data-action="close-form" aria-label="Close dialog">×</button></div>
    <div class="form-body"><p>${help} Copy it now, because Relay won’t show it again.</p>
      <label class="form-field">${title.startsWith('API') ? 'API key' : 'Signing secret'}<input id="new-secret" type="text" value="${escape(value)}" readonly autocomplete="off" spellcheck="false"></label>
      <p id="secret-copy-status" role="status"></p></div>
    <footer class="form-footer"><button type="button" class="button" data-action="close-form">Done</button><button type="button" class="button primary" data-action="copy-secret">Copy</button></footer>`;
}
