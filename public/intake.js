import { escape, relayMark } from './accounts.js';
import { icon } from './icons.js';
import { activeIntakeFields, intakeFieldTypes } from './intake-config.js';

const option = (value, label, selected) => `<option value="${escape(value)}"${String(selected) === String(value) ? ' selected' : ''}>${escape(label)}</option>`;
const checkbox = (name, label, selected = false) => `<label class="intake-check"><input type="checkbox" name="${escape(name)}"${selected ? ' checked' : ''}><span>${escape(label)}</span></label>`;
const help = description => description ? `<small class="field-hint">${escape(description)}</small>` : '';

export const intakeFormLink = id => `#intake/${encodeURIComponent(id)}`;
export const intakeSettingsLink = team => `#settings/intake/${encodeURIComponent(team)}`;
export const intakeTeamLink = team => `#intake?team=${encodeURIComponent(team)}`;

function answerField(field, answer, preview) {
  const name = `answer-${field.id}`;
  const required = field.required && !preview ? ' required' : '';
  const description = help(field.description);
  const title = `${escape(field.label)}${field.required ? ' <span class="intake-required" aria-hidden="true">*</span>' : ''}`;
  let control;
  if (field.type === 'checkbox') {
    control = `<label class="intake-check"><input type="checkbox" name="${name}"${answer ? ' checked' : ''}${required}><span>${title}</span></label>${description}`;
  } else if (field.type === 'multiple') {
    control = `<fieldset class="intake-options"><legend>${title}</legend>${description}
        ${field.options.map(value => `<label class="intake-check"><input type="checkbox" name="${name}" value="${escape(value)}"${Array.isArray(answer) && answer.includes(value) ? ' checked' : ''}><span>${escape(value)}</span></label>`).join('')}</fieldset>`;
  } else {
    if (field.type === 'long_text') control = `<textarea name="${name}" rows="4" maxlength="2500"${required}>${escape(answer ?? '')}</textarea>`;
    else if (field.type === 'select') control = `<select name="${name}"${required}>${option('', 'Choose an option', answer ?? '')}${field.options.map(value => option(value, value, answer)).join('')}</select>`;
    else control = `<input type="${field.type}" name="${name}" value="${escape(answer ?? '')}"${field.type === 'number' ? ' step="any"' : ''}${field.type === 'text' ? ' maxlength="200"' : field.type === 'url' ? ' maxlength="2048"' : ''}${required}>`;
    control = `<label class="form-field"><span>${title}</span>${description}${control}</label>`;
  }
  return `<div class="intake-answer" data-intake-answer="${field.id}">${control}</div>`;
}

function responseFields(config, values = {}, preview = false) {
  return `<label class="form-field"><span>${escape(config.title_label)} <span class="intake-required" aria-hidden="true">*</span></span>
      <input type="text" name="request-title" value="${escape(values.title || '')}" maxlength="200"${preview ? '' : ' required'}></label>
      ${config.fields.map(field => answerField(field, values.answers?.[field.id], preview)).join('')}`;
}

export function requestPage(state, publicLink, embedded = false) {
  const brand = publicLink ? `<div class="intake-brand">${relayMark}<span>Relay</span></div>` : '';
  const heading = embedded ? 'h3' : 'h1';
  const linkTarget = embedded ? ' target="_blank" rel="noopener"' : '';
  if (state.error && !state.config) {
    return `<div class="intake-page">${brand}<${heading}>Request form unavailable</${heading}><p role="alert">${escape(state.error)}</p>
      ${publicLink || embedded ? '' : '<a href="#intake" class="button">Back to request forms</a>'}</div>`;
  }
  if (!state.config) return `<div class="intake-page">${brand}<p role="status">Loading request form…</p></div>`;
  const { config, result, values = {} } = state;
  if (result) return `<div class="intake-page">${brand}<section class="intake-card intake-success"><span class="intake-success-icon">${icon('check')}</span>
    <${heading}>Request submitted</${heading}><p>Your request was sent to the team.</p>
    ${result.issue ? `<a href="#issues?issue=${encodeURIComponent(result.issue)}" class="button primary"${linkTarget}>Open ${escape(result.issue)}</a>
      <a href="#requests/${encodeURIComponent(state.key)}/${encodeURIComponent(result.receipt)}" class="button"${linkTarget}>Track request</a>` : ''}
    ${result.followup ? `<p>Save the follow-up link to check this request or reply to the team.</p>
      <a class="button primary" href="#follow-up/${encodeURIComponent(result.followup)}">Track request</a>` : ''}
    <button type="button" class="button" data-intake-another>Submit another request</button></section></div>`;
  return `<div class="intake-page">${brand}<section class="intake-card">
    ${publicLink || embedded ? '' : '<a class="intake-back" href="#intake">Request forms</a>'}<${heading}>${escape(config.name)}</${heading}>
    ${config.description ? `<p class="intake-introduction">${escape(config.description)}</p>` : ''}
    <form id="${embedded ? 'composer-intake-response' : 'intake-response'}" data-intake-response><div class="intake-fields">${responseFields(config, values)}
    ${publicLink ? `<fieldset class="intake-contact"><legend>Contact details <span class="muted">Optional</span></legend>
      <p class="field-hint">The team can use these details to follow up.</p><label class="form-field">Name<input name="contact_name" autocomplete="name" maxlength="100" value="${escape(values.contact_name || '')}"></label>
      <label class="form-field">Email<input name="contact_email" type="email" autocomplete="email" maxlength="254" value="${escape(values.contact_email || '')}"></label></fieldset>` : ''}</div>
    <div class="intake-footer"><p class="form-error" role="alert">${escape(state.error || '')}</p>
      ${state.conflict ? '<button type="button" class="button" data-intake-reload>Review updated form</button>' : ''}
      <button type="submit" class="button primary"${state.conflict ? ' disabled' : ''}>Submit request</button></div></form></section></div>`;
}

export function readResponse(root, config) {
  const answers = {};
  for (const field of config.fields) {
    const inputs = [...root.querySelectorAll(`[name="answer-${field.id}"]`)];
    const first = inputs[0];
    if (!first) continue;
    if (field.type === 'multiple') answers[field.id] = inputs.filter(input => input.checked).map(input => input.value);
    else if (field.type === 'checkbox') answers[field.id] = first.checked;
    else if (field.type === 'number') answers[field.id] = first.value === '' ? null : first.valueAsNumber;
    else answers[field.id] = first.value;
  }
  return {
    title: root.querySelector('[name="request-title"]')?.value || '',
    answers,
    contact_name: root.querySelector('[name="contact_name"]')?.value,
    contact_email: root.querySelector('[name="contact_email"]')?.value,
  };
}

export function syncResponseFields(root, config) {
  const values = readResponse(root, config);
  const active = activeIntakeFields(config.fields, values.answers);
  for (const field of config.fields) {
    const row = root.querySelector(`[data-intake-answer="${field.id}"]`);
    if (!row) continue;
    row.hidden = !active.has(field.id);
    for (const input of row.querySelectorAll('input, textarea, select')) input.disabled = row.hidden;
  }
  return values;
}

export function intakeDirectory(forms, team, canManage) {
  const visible = team ? forms.filter(form => form.team_id === team.id) : forms;
  return `<section class="intake-directory" aria-label="Request forms">
    ${canManage && team ? `<a class="button compact" href="${intakeSettingsLink(team.id)}">Manage request forms</a>` : ''}
    ${visible.length ? `<ul class="intake-form-list">${visible.map(item => `<li><a href="${intakeFormLink(item.id)}">${icon('document')}
      <span><strong>${escape(item.name)}</strong>${item.description ? `<small>${escape(item.description)}</small>` : ''}</span><span aria-hidden="true">›</span></a></li>`).join('')}</ul>`
      : '<div class="empty"><strong>No forms available</strong><p>Published request forms appear here.</p></div>'}</section>`;
}

export function manageIntakePage(team, forms) {
  return `<div class="settings-stack intake-management">
    <section class="settings-section"><header><h2>Request forms</h2><button class="button primary compact" type="button" data-action="new-intake-form">New request form</button></header>
    ${!team.triage_enabled ? '<p class="settings-empty">Triage is off. Enable it in team settings to publish or accept requests.</p>' : ''}
    ${forms.length ? `<ul class="settings-list intake-management-list">${forms.map(form => manageFormRow(form, team)).join('')}</ul>`
      : '<p class="settings-empty">Create a form to collect requests for this team.</p>'}</section></div>`;
}

function manageFormRow(form, team) {
  const button = (action, label) => `<button type="button" class="button compact" data-action="${action}" data-id="${form.id}">${label}</button>`;
  const changes = form.published && JSON.stringify(form.draft) !== JSON.stringify(form.published);
  const status = form.archived_at ? 'Archived' : form.published_version ? changes ? 'Published · Draft changes' : 'Published' : 'Draft';
  return `<li><div class="settings-identity"><strong>${escape(form.draft.name)}</strong><span>${escape(status)}${form.link_token ? ' · Shared link active' : ''}</span></div>
    <div class="settings-actions">${form.archived_at ? button('restore-intake-form', 'Restore') : `
    ${button('edit-intake-form', 'Edit draft')}
    ${team.triage_enabled && (!form.published_version || changes) ? button('publish-intake-form', 'Publish') : ''}
    ${form.published_version && team.triage_enabled ? `<a class="button compact" href="${intakeFormLink(form.id)}">Open form</a>${button('copy-intake-form', 'Copy workspace link')}` : ''}
    ${form.published_version && team.triage_enabled && !form.link_token ? button('enable-intake-form-link', 'Enable shared link') : ''}
    ${form.link_token ? button('copy-intake-form-link', 'Copy shared link') + button('revoke-intake-form-link', 'Revoke link') : ''}
    ${form.published_version ? button('unpublish-intake-form', 'Unpublish') : ''}${button('archive-intake-form', 'Archive')}`}</div></li>`;
}

function fieldCard(field, index, fields) {
  const previous = fields.slice(0, index).filter(item => ['select', 'checkbox'].includes(item.type) && item.label.trim());
  const source = previous.find(item => item.id === field.condition?.field_id);
  const name = field.label.trim() || 'Untitled field';
  return `<fieldset class="intake-builder-field" data-builder-id="${field.id}">
    <legend>${escape(name)}</legend><div class="intake-builder-controls">
      <button class="button compact" type="button" data-intake-builder="up" aria-label="Move ${escape(name)} up" ${index === 0 ? 'disabled' : ''}>↑</button>
      <button class="button compact" type="button" data-intake-builder="down" aria-label="Move ${escape(name)} down" ${index === fields.length - 1 ? 'disabled' : ''}>↓</button>
      <button class="button compact" type="button" data-intake-builder="remove" aria-label="Remove ${escape(name)}">Remove</button></div>
    <div class="form-grid"><label class="form-field">Label<input name="builder-label" maxlength="80" required value="${escape(field.label)}"></label>
      <label class="form-field">Type<select name="builder-type">${intakeFieldTypes.map(([type, label]) => option(type, label, field.type)).join('')}</select></label></div>
    <label class="form-field">Help text<input name="builder-help" maxlength="240" value="${escape(field.description)}"></label>
    ${['select', 'multiple'].includes(field.type) ? `<label class="form-field">Options <small class="field-hint">One option per line</small>
      <textarea name="builder-options" rows="3" maxlength="1620" required>${escape((field.options || []).join('\n'))}</textarea></label>` : ''}
    ${checkbox('builder-required', 'Required', field.required)}
    ${previous.length ? `<div class="form-grid"><label class="form-field">Show field<select name="builder-condition">
      ${option('', 'Always', !source ? '' : null)}${previous.map(item => option(item.id, `When ${item.label} is…`, source?.id)).join('')}</select></label>
      ${source ? `<label class="form-field">Answer<select name="builder-equals" required>${source.type === 'checkbox'
        ? [option('true', 'Checked', field.condition.equals), option('false', 'Unchecked', field.condition.equals)].join('')
        : (source.options || []).map(value => option(value, value, field.condition.equals)).join('')}</select></label>` : ''}</div>` : ''}</fieldset>`;
}

export function intakeBuilder(draft, templates) {
  return `<label class="form-field">Form name<input name="request-form-name" maxlength="100" required autofocus value="${escape(draft.name || '')}"></label>
    <label class="form-field">Introduction<textarea name="request-form-description" rows="3" maxlength="1000">${escape(draft.description || '')}</textarea></label>
    <div class="form-grid"><label class="form-field">Title label<input name="request-form-title" maxlength="80" required value="${escape(draft.title_label || 'Title')}"></label>
      <label class="form-field">Issue template<select name="request-template">${option('', 'Use team intake default', draft.template_id || '')}
        ${templates.map(item => option(item.id, item.name, draft.template_id)).join('')}</select></label></div>
    <section aria-label="Custom fields"><h3>Custom fields</h3><div data-intake-builder-fields>${draft.fields.map(fieldCard).join('')}</div>
      <button type="button" class="button compact" data-intake-builder="add"${draft.fields.length >= 20 ? ' disabled' : ''}>Add field</button></section>
    <details class="intake-builder-preview"><summary>Preview request form</summary><div data-intake-builder-preview></div></details>`;
}

export function readIntakeBuilder(form) {
  const fields = [];
  for (const card of form.querySelectorAll('[data-builder-id]')) {
    const read = name => card.querySelector(`[name="builder-${name}"]`);
    const source = fields.find(item => item.id === read('condition')?.value);
    const controlling = read('equals')?.value;
    const condition = source ? { field_id: source.id, equals: source.type === 'checkbox' ? controlling === 'true' : controlling ?? source.options?.[0] } : undefined;
    fields.push({
      id: card.dataset.builderId, type: read('type').value, label: read('label').value, description: read('help').value,
      required: read('required').checked, options: read('options')?.value.split('\n').map(option => option.trim()).filter(Boolean), condition,
    });
  }
  return {
    name: form.elements['request-form-name'].value,
    description: form.elements['request-form-description'].value,
    title_label: form.elements['request-form-title'].value,
    template_id: form.elements['request-template'].value || null,
    fields,
  };
}

export function updateIntakeBuilderPreview(form) {
  const config = readIntakeBuilder(form);
  const root = form.querySelector('[data-intake-builder-preview]');
  const values = readResponse(root, config);
  root.innerHTML = `<h3>${escape(config.name || 'Request form')}</h3>${config.description ? `<p>${escape(config.description)}</p>` : ''}
    ${responseFields(config, values, true)}`;
  syncResponseFields(root, config);
}

export function rebuildIntakeFields(form, fields) {
  form.querySelector('[data-intake-builder-fields]').innerHTML = fields.map(fieldCard).join('');
  form.querySelector('[data-intake-builder="add"]').disabled = fields.length >= 20;
  updateIntakeBuilderPreview(form);
}
