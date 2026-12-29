import { createHash, randomUUID } from 'node:crypto';
import { all, now, one, run, transaction } from './db.mjs';
import { availableTemplate, issueTemplateInput } from './templates.mjs';
import { triageStatus } from './triage.mjs';
import { assert, date, externalUrl, string } from './validation.mjs';
import { activeTeam, canSeeTeam, requireActiveTeam, recordActivity, teamReviewer } from './workspace.mjs';
import { activeIntakeFields, intakeFieldTypes } from './public/intake-config.js';
import { addRequestDeadlines, requestDeadline, requestResolutionDeadline } from './request-sla.mjs';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fieldKinds = new Set(intakeFieldTypes.map(([id]) => id));
const optionKinds = new Set(['select', 'multiple']);
const publicSubmitter = { id: 'intake-forms', role: 'guest' };
const publicRateLimits = new Map();

function formLayout(record, config) {
  const { template_id, ...fields } = config;
  return { id: record.id, version: record.published_version, ...fields };
}

function manageableTeam(actor, teamId) {
  assert(actor.role === 'owner', 'Only workspace owners can manage request forms.', 403);
  assert(canSeeTeam(actor, teamId), 'Team not found.', 404);
  requireActiveTeam(teamId);
}

function intakeConfig(actor, teamId, input) {
  assert(input && typeof input === 'object' && !Array.isArray(input), 'Choose the request form details.');
  const name = string(input.name, 100, 'Form name');
  const description = string(input.description ?? '', 1000, 'Introduction', false);
  const titleLabel = string(input.title_label ?? 'Title', 80, 'Title label');
  const templateId = input.template_id || null;
  if (templateId) availableTemplate(actor, templateId, teamId);
  assert(Array.isArray(input.fields) && input.fields.length <= 20, 'A form can contain up to 20 custom fields.');
  const fields = new Map();
  for (const field of input.fields) {
    assert(field && typeof field.id === 'string' && uuid.test(field.id) && !fields.has(field.id), 'Use a unique field identifier.');
    const { id, type } = field;
    assert(fieldKinds.has(type) && typeof field.required === 'boolean', 'Choose a field type and whether it is required.');
    const label = string(field.label, 80, 'Field label');
    const description = string(field.description ?? '', 240, 'Field help', false);
    let options;
    if (optionKinds.has(type)) {
      assert(Array.isArray(field.options) && field.options.length >= 2 && field.options.length <= 20, 'Enter between 2 and 20 options.');
      options = field.options.map(option => string(option, 80, 'Option'));
      assert(new Set(options.map(option => option.toLowerCase())).size === options.length, 'Use distinct options.');
    }
    let condition;
    if (field.condition) {
      const source = fields.get(field.condition.field_id);
      const equals = field.condition.equals;
      assert(source && (source.type === 'select' && source.options.includes(equals) || source.type === 'checkbox' && typeof equals === 'boolean'),
        'A field condition must use an earlier dropdown or checkbox and one of its answers.');
      condition = { field_id: source.id, equals };
    }
    fields.set(id, { id, type, label, description, required: field.required, options, condition });
  }
  return { name, description, title_label: titleLabel, template_id: templateId, fields: [...fields.values()] };
}

export function manageIntakeForms(actor, teamId) {
  manageableTeam(actor, teamId);
  return all('SELECT * FROM intake_forms WHERE team_id = ? ORDER BY archived_at IS NOT NULL, updated_at DESC, id', teamId)
    .map(({ draft_json, published_json, owner_id, ...form }) => ({ ...form, draft: JSON.parse(draft_json), published: published_json && JSON.parse(published_json) }));
}

export function saveIntakeForm(actor, teamId, id, input) {
  manageableTeam(actor, teamId);
  return transaction(() => {
    const form = id && one('SELECT * FROM intake_forms WHERE id = ? AND team_id = ?', id, teamId);
    assert(!id || form, 'Request form not found.', 404);
    assert(!form || form.version === input.version, 'This form changed. Reopen it before saving again.', 409);
    const action = input.action ?? 'save';
    const timestamp = now();
    if (action === 'save') {
      assert(!form?.archived_at, 'Restore this request form before editing it.', 409);
      const draft = JSON.stringify(intakeConfig(actor, teamId, input.config));
      if (!form) {
        id = randomUUID();
        run('INSERT INTO intake_forms(id, team_id, owner_id, draft_json, updated_at) VALUES (?, ?, ?, ?, ?)', id, teamId, actor.id, draft, timestamp);
        return { id, version: 1 };
      }
      run('UPDATE intake_forms SET draft_json = ?, version = version + 1, updated_at = ? WHERE id = ?', draft, timestamp, id);
    } else {
      assert(form, 'Save the form first.');
      const active = !form.archived_at && Boolean(triageStatus(teamId));
      if (action === 'publish') {
        assert(active, 'Enable triage and restore this form before publishing it.', 409);
        run('UPDATE intake_forms SET published_json = draft_json, published_version = version + 1 WHERE id = ?', id);
      } else if (action === 'unpublish') {
        run('UPDATE intake_forms SET published_json = NULL, published_version = NULL, link_token = NULL WHERE id = ?', id);
      } else if (action === 'archive' || action === 'restore') {
        run('UPDATE intake_forms SET archived_at = ?, link_token = NULL WHERE id = ?', action === 'archive' ? timestamp : null, id);
      } else if (action === 'enable_link' || action === 'revoke_link') {
        assert(action === 'revoke_link' || active && form.published_json, 'Publish the form before enabling a shared link.', 409);
        run('UPDATE intake_forms SET link_token = ? WHERE id = ?', action === 'enable_link' ? randomUUID() : null, id);
      } else assert(false, 'Choose a request form action.');
      run('UPDATE intake_forms SET version = version + 1, updated_at = ? WHERE id = ?', timestamp, id);
    }
    return { id, version: form.version + 1 };
  });
}

function availableForm(actor, key, publicLink = false) {
  const form = publicLink ? one('SELECT * FROM intake_forms WHERE link_token = ?', key) : one('SELECT * FROM intake_forms WHERE id = ?', key);
  assert(form?.published_json && !form.archived_at && activeTeam(form.team_id) && triageStatus(form.team_id)
    && (publicLink || canSeeTeam(actor, form.team_id)), 'Request form unavailable.', 404);
  return form;
}

export function readIntakeForm(actor, key, publicLink = false) {
  const form = availableForm(actor, key, publicLink);
  const { id, ...layout } = formLayout(form, JSON.parse(form.published_json));
  return publicLink ? layout : { id, team_id: form.team_id, ...layout };
}

export function intakeFormDirectory(visibleTeams) {
  const teams = new Set(visibleTeams.filter(team => team.triage_enabled).map(team => team.id));
  return all('SELECT id, team_id, published_json FROM intake_forms WHERE archived_at IS NULL AND published_json IS NOT NULL ORDER BY updated_at DESC, id')
    .filter(form => teams.has(form.team_id)).map(form => {
      const { name, description } = JSON.parse(form.published_json);
      return { id: form.id, team_id: form.team_id, name, description };
    });
}

function answerValue(field, value) {
  const { type, label, options } = field;
  if (type === 'checkbox') {
    assert(value === undefined || typeof value === 'boolean', `Choose a value for ${label}.`);
    assert(!field.required || value === true, `Select ${label}.`);
    return value === true;
  }
  const empty = value === undefined || value === null || value === '' || Array.isArray(value) && !value.length;
  if (empty) {
    assert(!field.required, `${label} is required.`);
    return null;
  }
  if (type === 'select') {
    assert(options.includes(value), `Choose an option for ${label}.`);
    return value;
  }
  if (type === 'multiple') {
    assert(Array.isArray(value) && value.length <= options.length && value.every(option => options.includes(option)), `Choose available options for ${label}.`);
    return options.filter(option => value.includes(option));
  }
  if (type === 'number') {
    assert(typeof value === 'number' && Number.isFinite(value), `Enter a number for ${label}.`);
    return value;
  }
  if (type === 'date') return date(value, label);
  if (type === 'url') return externalUrl(value);
  return string(value, type === 'long_text' ? 2500 : 200, label, field.required);
}

function normalizeAnswers(fields, values) {
  assert(values && typeof values === 'object' && !Array.isArray(values), 'Enter your form answers.');
  const active = activeIntakeFields(fields, values);
  const results = [];
  for (const field of fields) {
    if (!active.has(field.id)) continue;
    const value = answerValue(field, values[field.id]);
    if (value !== null && value !== '') results.push({ label: field.label, type: field.type, value });
  }
  return results;
}

const markdownLiteral = value => String(value).replace(/[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]/g, '\\$&');

function issueBody(defaults, answers) {
  return [defaults || '', ...answers.map(({ label, value }) => {
    const text = typeof value === 'boolean' ? value ? 'Yes' : 'No' : Array.isArray(value) ? value.join(', ') : value;
    return `**${markdownLiteral(label)}**\n${markdownLiteral(text)}`;
  })].filter(Boolean).join('\n\n');
}

function submitterDetails(input) {
  const name = string(input.contact_name ?? '', 100, 'Name', false);
  const email = string(input.contact_email ?? '', 254, 'Email', false);
  assert(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.');
  return { name: name || null, email: email || null };
}

function activeTemplate(form, configuredId) {
  const defaults = one("SELECT template_id FROM issue_template_defaults WHERE team_id = ? AND audience = 'intake'", form.team_id);
  for (const id of [configuredId, defaults?.template_id]) {
    if (id && one('SELECT id FROM issue_templates WHERE id = ? AND archived_at IS NULL AND (team_id = ? OR team_id IS NULL)', id, form.team_id)) return id;
  }
  return null;
}

export function allowPublicIntake(address) {
  const timestamp = Date.now();
  for (const [key, state] of publicRateLimits) if (state.until <= timestamp) publicRateLimits.delete(key);
  const state = publicRateLimits.get(address) || { count: 0, until: timestamp + 60_000 };
  assert(state.count < 30, 'Too many requests. Try again in a minute.', 429);
  state.count += 1;
  publicRateLimits.set(address, state);
}

export function submitIntakeForm(actor, key, input, insertIssue, publicLink = false) {
  return transaction(() => {
    const form = availableForm(actor, key, publicLink);
    assert(typeof input.request_id === 'string' && uuid.test(input.request_id), 'Choose a submission identifier.');
    const followupKey = publicLink ? input.followup_key : undefined;
    assert(followupKey === undefined || typeof followupKey === 'string' && uuid.test(followupKey) && followupKey !== input.request_id,
      'Choose a separate follow-up key.');
    const proof = followupKey && createHash('sha256').update(followupKey).digest('hex');
    const channel = publicLink ? 'shared_link' : 'workspace';
    const prior = one(`SELECT sub.channel, sub.submitter_id, sub.issue_id, link.token, link.submission_proof FROM intake_submissions AS sub
      LEFT JOIN customer_followup_links AS link USING (form_id, request_id) WHERE sub.form_id = ? AND sub.request_id = ?`, form.id, input.request_id);
    if (prior) {
      assert(prior.channel === channel && prior.submitter_id === (actor?.id ?? null), 'This submission identifier was already used.', 409);
      return { id: input.request_id, issueId: prior.issue_id, repeated: true,
        followupToken: proof && proof === prior.submission_proof ? prior.token : null };
    }
    assert(form.published_version === input.version, 'The form changed. Review the latest fields before submitting.', 409);
    const config = JSON.parse(form.published_json);
    const title = string(input.title, 200, config.title_label);
    const answers = normalizeAnswers(config.fields, input.answers);
    const contact = publicLink ? submitterDetails(input) : { name: null, email: null };
    const authority = one('SELECT person_id AS id, role FROM active_workspace_members WHERE person_id = ?', form.owner_id);
    assert(authority && canSeeTeam(authority, form.team_id), 'Request form unavailable.', 404);
    const templateId = activeTemplate(form, config.template_id);
    const defaults = issueTemplateInput(authority, { team_id: form.team_id, template_id: templateId, intake: true, title });
    const description = issueBody(defaults.description, answers);
    assert(description.length <= 20_000, 'Shorten the answers so they fit in an issue description.');
    const draft = { ...defaults, description };
    const issue = insertIssue(authority, draft, { submitter: actor || publicSubmitter, external: publicLink, formId: form.id });
    const submittedAt = now();
    run(`INSERT INTO intake_submissions(form_id, request_id, channel, submitter_id, submitted_at, issue_id, form_version, form_name, answers_json, contact_name, contact_email, submitted_title)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, form.id, input.request_id, channel, actor?.id ?? null, submittedAt, issue.id, form.published_version,
    config.name, JSON.stringify(answers), contact.name, contact.email, title);
    const followupToken = proof ? randomUUID() : null;
    if (followupToken) run('INSERT INTO customer_followup_links(form_id, request_id, token, submission_proof) VALUES (?, ?, ?, ?)', form.id, input.request_id, followupToken, proof);
    addRequestDeadlines(issue.id, form.team_id, submittedAt);
    recordActivity(issue.id, actor?.id || publicSubmitter.id, 'submitted this issue through a request form');
    return { id: input.request_id, issueId: issue.id, teamId: form.team_id, followupToken };
  });
}

export function intakeIssueSources(actor, issues) {
  const visible = new Set(issues.map(issue => issue.id));
  const reviewers = new Map();
  return all(`SELECT submission.form_id, submission.request_id, submission.issue_id, submission.channel, submission.form_name, submission.submitted_at, submission.contact_name, submission.contact_email,
    submission.submitter_id, form.team_id FROM intake_submissions AS submission
    JOIN intake_forms AS form ON form.id = submission.form_id WHERE submission.issue_id IS NOT NULL`)
    .filter(row => visible.has(row.issue_id) && canSeeTeam(actor, row.team_id))
    .map(({ team_id, contact_name, contact_email, ...row }) => {
      if (!reviewers.has(team_id)) reviewers.set(team_id, teamReviewer(actor, team_id));
      const reviewer = reviewers.get(team_id);
      const source = { ...row, can_view_answers: reviewer || row.submitter_id === actor.id };
      return reviewer ? { ...source, contact_name, contact_email,
        response_target: requestDeadline(row.issue_id), resolution_target: requestResolutionDeadline(row.issue_id, actor) } : source;
    });
}

export function readIntakeAnswers(actor, issueId) {
  const source = one(`SELECT submission.answers_json, submission.submitter_id, form.team_id FROM intake_submissions AS submission
    JOIN intake_forms AS form ON form.id = submission.form_id WHERE submission.issue_id = ?`, issueId);
  assert(source && canSeeTeam(actor, source.team_id) && (source.submitter_id === actor.id || teamReviewer(actor, source.team_id)),
    'Request answers unavailable.', 404);
  return JSON.parse(source.answers_json);
}
