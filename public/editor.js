import { escape } from './accounts.js';
import { attachmentLimit, normalizedEditorLink } from './markdown-config.js';
import { renderMarkdown } from './markdown.js';

const commands = {
  bold: { name: 'Bold', symbol: 'B', before: '**', after: '**', sample: 'bold text', shortcut: 'B' },
  italic: { name: 'Italic', symbol: 'I', before: '_', after: '_', sample: 'italic text', shortcut: 'I' },
  link: { name: 'Link', symbol: 'Link', shortcut: 'K' },
  heading: { name: 'Heading', symbol: 'H', prefix: '## ', sample: 'Heading' },
  bullet: { name: 'Bulleted list', symbol: '• List', prefix: '- ', sample: 'List item' },
  number: { name: 'Numbered list', symbol: '1. List', prefix: '1. ', sample: 'List item' },
  task: { name: 'Checklist', symbol: 'Task', prefix: '- [ ] ', sample: 'Task' },
  quote: { name: 'Quote', symbol: 'Quote', prefix: '> ', sample: 'Quote' },
  code: { name: 'Inline code', symbol: 'Code', before: '`', after: '`', sample: 'code' },
  'code block': { name: 'Code block', symbol: 'Code block', before: '```\n', after: '\n```', sample: 'code', block: true },
  table: { name: 'Table', symbol: 'Table', sample: '| Column 1 | Column 2 |\n| --- | --- |\n| Value | Value |', block: true },
  strike: { name: 'Strikethrough', visual: true },
  'add row': { name: 'Add table row', visual: true },
  'add column': { name: 'Add table column', visual: true },
  'delete row': { name: 'Delete table row', visual: true },
  'delete column': { name: 'Delete table column', visual: true },
  undo: { name: 'Undo', visual: true },
  redo: { name: 'Redo', visual: true },
};
const primary = ['bold', 'italic', 'link', 'bullet', 'task'];
const more = Object.keys(commands).filter(key => !primary.includes(key));
let referenceSuggestions;
let linkPickerSequence = 0;
const uploads = new WeakMap();
const richSurfaces = new Map();
const richRanges = new WeakMap();
const linkSelections = new WeakMap();
const loadingVisual = new WeakSet();
let editorModule;
const detachObserver = new MutationObserver(() => {
  for (const [editor, surface] of richSurfaces) {
    if (!editor.isConnected) {
      surface.destroy();
      richSurfaces.delete(editor);
    }
  }
  if (!richSurfaces.size) detachObserver.disconnect();
});

export function connectEditorReferences(suggest) {
  referenceSuggestions = suggest;
}

function formatButton(key, label) {
  const command = commands[key];
  return `<button type="button" class="markdown-format" data-format="${key}"${command.visual ? ' data-visual-format' : ''} aria-label="${command.name}" title="${command.name}${command.shortcut ? ` (Ctrl/⌘${command.shortcut})` : ''}">${label || command.symbol}</button>`;
}

export function markdownEditor({ name, label, value, id = '', placeholder = '', rows = 3, max = 20_000, required = false, hiddenLabel = false, mentionTeam, mentionDocument = false, attachments = false }) {
  const inputId = id || `markdown-${name}`;
  const linkOptionsId = `editor-link-options-${++linkPickerSequence}`;
  return `<div class="markdown-editor"${mentionTeam === undefined ? '' : ` data-mention-team="${escape(mentionTeam)}"`}${mentionDocument ? ' data-mention-document' : ''}>
    <label for="${inputId}" id="${inputId}-label" class="${hiddenLabel ? 'visually-hidden' : 'markdown-label'}">${escape(label)}</label>
    <div class="markdown-toolbar" role="group" aria-label="${escape(label)} formatting">
      <div class="markdown-tools">
        ${primary.map(key => formatButton(key)).join('')}
        <details class="markdown-more"><summary aria-label="More formatting" title="More formatting">⋯</summary>
          <div>${more.map(key => formatButton(key, commands[key].name)).join('')}</div>
        </details>
        ${attachments ? '<button type="button" class="markdown-format" data-attach-file aria-label="Attach files" title="Attach files">Attach</button><input type="file" multiple data-attachment-files hidden>' : ''}
      </div>
      <div class="markdown-modes" role="group" aria-label="Editor mode"><button type="button" class="markdown-format" data-markdown-mode="visual" aria-pressed="false">Visual</button>
        <button type="button" class="markdown-format" data-markdown-mode="source" aria-pressed="true">Markdown</button>
        <button type="button" class="markdown-format markdown-preview-toggle" data-markdown-preview aria-pressed="false">Preview</button></div>
    </div>
    <textarea class="markdown-source" id="${inputId}" name="${name}" rows="${rows}" maxlength="${max}" placeholder="${escape(placeholder)}"
      aria-autocomplete="list" aria-controls="${inputId}-suggestions" ${required ? 'required' : ''}>${escape(value)}</textarea>
    <div class="rich-surface" hidden></div>
    <div class="rich-link-panel" hidden aria-label="Edit link">
      <label>Link address<input type="text" placeholder="Paste a URL or find an issue or document" maxlength="2048" autocomplete="off" role="combobox"
        aria-autocomplete="list" aria-expanded="false" aria-controls="${linkOptionsId}" data-rich-href></label>
      <label data-rich-link-text>Link text<input type="text" maxlength="160" data-rich-link-label></label>
      <div id="${linkOptionsId}" class="editor-link-options" role="listbox" aria-label="Link suggestions" hidden></div>
      <div><button type="button" class="button compact primary" data-rich-link="apply">Apply link</button>
        <button type="button" class="button compact" data-rich-link="remove">Remove link</button>
        <button type="button" class="button compact" data-rich-link="close">Cancel</button></div></div>
    <p class="rich-status" role="status" hidden></p>
    <div class="markdown-content markdown-preview" aria-label="${escape(label)} preview" hidden></div>
    ${attachments ? '<div class="editor-upload" hidden><p role="status" tabindex="-1"></p><button class="button compact" type="button" data-cancel-upload hidden>Cancel upload</button></div>' : ''}
    <div class="markdown-slash" id="${inputId}-suggestions" role="listbox" aria-label="Insert formatting" hidden></div>
  </div>`;
}

export function hasPendingUploads(form) {
  const status = form.querySelector('[data-uploading] [role="status"]');
  status?.focus({ preventScroll: true });
  return Boolean(status);
}

function insertAttachment(editor, file) {
  const surface = richSurfaces.get(editor);
  if (surface) {
    const added = surface.insertAttachment(file);
    if (added && editor.querySelector('[data-markdown-preview][aria-pressed="true"]')) preview(editor, true);
    return added;
  }
  const input = editor.querySelector('textarea');
  const name = file.name.replace(/[\\[\]]/g, '\\$&');
  const start = input.selectionEnd;
  const before = start > 0 && input.value[start - 1] !== '\n' ? '\n' : '';
  const entry = `${before}${file.image ? '!' : ''}[${name}](${file.url})\n`;
  if (input.value.length + entry.length > input.maxLength) return false;
  input.setRangeText(entry, start, start, 'end');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  if (input.hidden) preview(editor, true);
  return true;
}

export async function uploadFile(file, path = '/api/attachments', signal) {
  if (file.size > attachmentLimit) throw new Error('Files can be up to 10 MB.');
  const response = await fetch(path, {
    method: 'POST', body: file, signal,
    headers: { 'Content-Type': 'application/octet-stream', 'X-Relay-Filename': encodeURIComponent(file.name) },
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'Upload failed.'), { status: response.status });
  return result;
}

async function uploadFiles(editor, files) {
  if (!files.length || uploads.has(editor)) return;
  const controller = new AbortController();
  uploads.set(editor, controller);
  editor.dataset.uploading = '';
  const output = editor.querySelector('.editor-upload');
  const status = output.querySelector('[role="status"]');
  const cancel = output.querySelector('[data-cancel-upload]');
  const attach = editor.querySelector('[data-attach-file]');
  const errors = [];
  let added = 0;
  output.hidden = cancel.hidden = false;
  attach.disabled = true;
  for (const file of files) {
    if (!editor.isConnected || controller.signal.aborted) break;
    status.textContent = `Uploading ${file.name}…`;
    try {
      const result = await uploadFile(file, undefined, controller.signal);
      if (!editor.isConnected || controller.signal.aborted) break;
      if (insertAttachment(editor, result)) added += 1;
      else errors.push(`${file.name} could not fit in this field.`);
    } catch (error) {
      if (controller.signal.aborted) break;
      errors.push(`${file.name} · ${error.message}`);
    }
  }
  uploads.delete(editor);
  delete editor.dataset.uploading;
  cancel.hidden = true;
  attach.disabled = false;
  status.textContent = [added ? `${added} ${added === 1 ? 'file' : 'files'} attached.` : '', controller.signal.aborted ? 'Upload canceled.' : '', ...errors].filter(Boolean).join(' ');
}

function preview(editor, show) {
  const input = editor.querySelector('textarea');
  const output = editor.querySelector('.markdown-preview');
  const button = editor.querySelector('[data-markdown-preview]');
  const tools = editor.querySelector('.markdown-tools');
  const surface = richSurfaces.get(editor);
  tools.hidden = show;
  hideSuggestions(surface?.dom || input);
  input.hidden = show && !surface;
  editor.querySelector('.rich-surface').hidden = !surface || show;
  editor.querySelector('.rich-link-panel').hidden = true;
  output.hidden = !show;
  if (show) loadingVisual.delete(editor);
  editor.querySelector('[data-markdown-mode="visual"]').setAttribute('aria-pressed', String(!show && Boolean(surface)));
  editor.querySelector('[data-markdown-mode="source"]').setAttribute('aria-pressed', String(!show && !surface));
  button.setAttribute('aria-pressed', String(show));
  button.textContent = show ? 'Write' : 'Preview';
  if (show) output.innerHTML = input.value.trim() ? renderMarkdown(input.value) : '<p class="muted">Nothing to preview.</p>';
  else if (surface) surface.focus();
  else input.focus();
}

function slashRange(input) {
  const end = input.selectionStart;
  const lineStart = end > 0 ? input.value.lastIndexOf('\n', end - 1) + 1 : 0;
  const line = input.value.slice(lineStart, end);
  const match = line.match(/^\s*\/([a-z ]*)$/i);
  return match && { start: lineStart + line.indexOf('/'), end, query: match[1].toLowerCase() };
}

function referenceRange(input) {
  if (input.selectionStart !== input.selectionEnd) return null;
  const end = input.selectionStart;
  const line = input.value.slice(0, end).split('\n').at(-1);
  return referenceAt(line, end);
}

function referenceAt(line, end) {
  const typed = line.match(/(?:^|[\s(])([@#])([\p{L}\p{N}._-]*)$/u);
  const identifier = line.match(/(?:^|[\s(])([a-z][a-z0-9]*-[0-9]*)$/i);
  const value = typed ? typed[1] + typed[2] : identifier?.[1];
  if (!value) return null;
  return { start: end - value.length, end, kind: typed?.[1] === '@' ? 'people' : 'issues', query: (typed?.[2] ?? value).toLowerCase() };
}

function hideSuggestions(input) {
  input.closest('.markdown-editor').querySelector('.markdown-slash').hidden = true;
  input.removeAttribute('aria-activedescendant');
}

function activateSuggestion(input, button) {
  button.parentElement.querySelector('[aria-selected="true"]')?.removeAttribute('aria-selected');
  button.setAttribute('aria-selected', 'true');
  input.setAttribute('aria-activedescendant', button.id);
}

function showSuggestions(input) {
  showEditorSuggestions(input, input.selectionStart === input.selectionEnd ? slashRange(input) : null, referenceRange(input));
}

function showEditorSuggestions(control, formatting, reference) {
  const editor = control.closest('.markdown-editor');
  const input = editor.querySelector('.markdown-source');
  const menu = editor.querySelector('.markdown-slash');
  const team = editor.dataset.mentionTeam || input.form?.elements.team_id?.value;
  const canMention = Object.hasOwn(editor.dataset, 'mentionTeam');
  const documentMention = editor.hasAttribute('data-mention-document');
  let labels = '';
  if (formatting) {
    menu.setAttribute('aria-label', 'Insert formatting');
    labels = Object.keys(commands).filter(key => (!commands[key].visual || richSurfaces.has(editor)) && commands[key].name.toLowerCase().includes(formatting.query))
      .map(key => formatButton(key, commands[key].name)).join('');
  }
  if (!formatting && reference && (reference.kind === 'issues' || documentMention || canMention && team)) {
    menu.setAttribute('aria-label', reference.kind === 'issues' ? 'Reference an issue' : 'Mention a teammate');
    labels = (referenceSuggestions?.(reference.kind, reference.query, team, documentMention) || []).map(item =>
      `<button type="button" class="markdown-format markdown-suggestion" data-reference="${escape(item.value)}">${item.identifier ? `<span>${escape(item.identifier)}</span>` : ''}<strong>${escape(item.label)}</strong></button>`).join('');
  }
  if (!labels) {
    hideSuggestions(control);
    return;
  }
  menu.innerHTML = labels;
  for (const [index, button] of Array.from(menu.children).entries()) {
    button.setAttribute('role', 'option');
    button.tabIndex = -1;
    button.id = `${menu.id}-${index}`;
  }
  menu.hidden = false;
  activateSuggestion(control, menu.firstElementChild);
}

function richSelection(editor, view) {
  const menu = editor.querySelector('.markdown-slash');
  const { empty, $from } = view.state.selection;
  if (!empty || $from.parent.type.spec.code || view.composing || editor.querySelector('.rich-surface').hidden) {
    richRanges.delete(editor);
    hideSuggestions(view.dom);
    return;
  }
  const line = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n').split('\n').at(-1);
  const slash = line.match(/^\s*\/([a-z ]*)$/i);
  const formatting = slash && { from: $from.pos - line.length + line.indexOf('/'), to: $from.pos, query: slash[1].toLowerCase() };
  const typed = formatting ? null : referenceAt(line, $from.pos);
  if (formatting || typed) richRanges.set(editor, formatting || { from: typed.start, to: typed.end });
  else richRanges.delete(editor);
  showEditorSuggestions(view.dom, formatting, typed);
  if (!menu.hidden) {
    const caret = view.coordsAtPos($from.pos);
    const bounds = editor.getBoundingClientRect();
    menu.style.top = `${caret.bottom - bounds.top + 4}px`;
    menu.style.insetInlineStart = `${Math.max(0, Math.min(caret.left - bounds.left, bounds.width - menu.offsetWidth))}px`;
  }
}

function showRichStatus(editor, message) {
  const status = editor.querySelector('.rich-status');
  status.textContent = message;
  status.hidden = !message;
}

function openRichLink(editor, selection) {
  const panel = editor.querySelector('.rich-link-panel');
  const href = panel.querySelector('[data-rich-href]');
  linkSelections.set(editor, selection);
  panel.querySelector('[data-rich-link-text]').hidden = selection.from !== selection.to;
  panel.querySelector('[data-rich-link-label]').value = '';
  panel.querySelector('[data-rich-link="remove"]').hidden = !selection.href;
  href.value = selection.href || '';
  showRichStatus(editor, '');
  hideSuggestions(richSurfaces.get(editor)?.dom || editor.querySelector('textarea'));
  editor.querySelector('.markdown-more').open = false;
  panel.hidden = false;
  renderLinkSuggestions(panel);
  href.focus();
  href.select();
}

function renderLinkSuggestions(panel) {
  const address = panel.querySelector('[data-rich-href]');
  const list = panel.querySelector('.editor-link-options');
  const query = address.value.trim();
  const normalized = normalizedEditorLink(query);
  const choices = normalized?.startsWith('https://') && normalized !== query ? [{ value: normalized, label: normalized }] : [];
  if (query && !/^(?:https?:|mailto:|tel:|[#/])/i.test(query)) choices.push(...(referenceSuggestions?.('links', query.toLowerCase()) || []));
  list.innerHTML = choices.map((item, i) => `<button type="button" role="option" tabindex="-1" aria-selected="false"
    id="${list.id}-${i}" data-link-option="${escape(item.value)}" data-link-label="${escape(item.identifier ? item.label : '')}">
    ${item.identifier ? `<small>${escape(item.identifier)}</small>` : ''}<span>${escape(item.label)}</span></button>`).join('');
  list.hidden = !choices.length;
  address.setAttribute('aria-expanded', String(Boolean(choices.length)));
  address.removeAttribute('aria-activedescendant');
}

function chooseLinkOption(option) {
  const panel = option.closest('.rich-link-panel');
  const address = panel.querySelector('[data-rich-href]');
  const name = panel.querySelector('[data-rich-link-label]');
  address.value = option.dataset.linkOption;
  if (!name.value) name.value = option.dataset.linkLabel;
  renderLinkSuggestions(panel);
  address.focus();
}

function finishRichLink(editor, action) {
  const surface = richSurfaces.get(editor);
  const panel = editor.querySelector('.rich-link-panel');
  const href = panel.querySelector('[data-rich-href]');
  const value = href.value.trim();
  const label = panel.querySelector('[data-rich-link-label]').value;
  const selection = linkSelections.get(editor);
  const input = editor.querySelector('textarea');
  const destination = normalizedEditorLink(value);
  let applied = action === 'close';
  if (!applied && surface && (action === 'remove' || destination)) {
    applied = surface.setLink(action === 'remove' ? '' : destination, selection, label);
  } else if (!applied && action === 'apply' && destination && selection.source === input.value) {
    const caption = (input.value.slice(selection.from, selection.to) || label.trim() || destination).replace(/\s+/g, ' ').replace(/[\\[\]]/g, '\\$&');
    const encoded = destination.replace(/[<>\\]/g, character => encodeURIComponent(character));
    const markdown = `[${caption}](<${encoded}>)`;
    if (input.value.length - (selection.to - selection.from) + markdown.length <= input.maxLength) {
      input.setRangeText(markdown, selection.from, selection.to, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      applied = true;
    }
  }
  if (!applied) {
    showRichStatus(editor, 'Enter a valid link address.');
    href.focus();
    return;
  }
  panel.hidden = true;
  showRichStatus(editor, '');
  (surface || input).focus();
}

function richMarks(editor, values = {}) {
  for (const button of editor.querySelectorAll('.markdown-tools [data-format]')) {
    const value = values[button.dataset.format];
    if (value === undefined) button.removeAttribute('aria-pressed');
    else button.setAttribute('aria-pressed', String(value));
  }
}

async function showVisual(editor) {
  const input = editor.querySelector('.markdown-source');
  const button = editor.querySelector('[data-markdown-mode="visual"]');
  const mount = editor.querySelector('.rich-surface');
  if (richSurfaces.has(editor)) {
    preview(editor, false);
    return;
  }
  button.disabled = true;
  loadingVisual.add(editor);
  try {
    const { createRichEditor } = await (editorModule ??= import('/rich-editor.js').catch(error => {
      editorModule = undefined;
      throw error;
    }));
    if (!editor.isConnected || !loadingVisual.has(editor)) return;
    const view = createRichEditor(mount, {
      value: input.value, max: input.maxLength, label: `${input.id}-label`, menu: `${input.id}-suggestions`,
      placeholder: input.placeholder, required: input.required,
      selection: view => richSelection(editor, view), marks: values => richMarks(editor, values),
      link: selection => openRichLink(editor, selection), status: message => showRichStatus(editor, message),
      keydown: event => navigateSuggestions(event, mount.firstElementChild),
      change(value) {
        input.value = value;
        showRichStatus(editor, '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      },
    });
    richSurfaces.set(editor, view);
    detachObserver.observe(document.body, { childList: true, subtree: true });
    editor.dataset.visualEditor = '';
    input.classList.add('visually-hidden');
    input.setAttribute('aria-hidden', 'true');
    input.tabIndex = -1;
    preview(editor, false);
  } catch {
    if (loadingVisual.has(editor)) showRichStatus(editor, 'Couldn’t load visual editing.');
  } finally {
    loadingVisual.delete(editor);
    button.disabled = false;
  }
}

function showMarkdownSource(editor) {
  loadingVisual.delete(editor);
  const surface = richSurfaces.get(editor);
  if (surface) {
    hideSuggestions(surface.dom);
    surface.destroy();
    richSurfaces.delete(editor);
    delete editor.dataset.visualEditor;
    const input = editor.querySelector('.markdown-source');
    input.classList.remove('visually-hidden');
    input.removeAttribute('aria-hidden');
    input.removeAttribute('tabindex');
    editor.querySelector('.markdown-slash').removeAttribute('style');
    showRichStatus(editor, '');
    richMarks(editor);
  }
  preview(editor, false);
}

export function resetEditorSource(input, value) {
  input.value = value;
  const editor = input.closest('.markdown-editor');
  richSurfaces.get(editor)?.reset(value);
  if (editor?.querySelector('[data-markdown-preview][aria-pressed="true"]')) preview(editor, true);
}

function insertFormat(editor, key, slash = false) {
  const input = editor.querySelector('textarea');
  const range = slash ? slashRange(input) : null;
  if (input.hidden || slash && !range) return;
  let start = range?.start ?? input.selectionStart;
  const end = range?.end ?? input.selectionEnd;
  const selected = range ? '' : input.value.slice(start, end);
  const command = commands[key];
  let result;
  let selectionStart;
  let selectionEnd;
  if (key === 'link') {
    if (range) {
      input.setRangeText('', start, end, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    openRichLink(editor, { from: start, to: range ? start : end, source: input.value });
    return;
  } else if (command.prefix) {
    if (!range) start = start > 0 ? input.value.lastIndexOf('\n', start - 1) + 1 : 0;
    const lines = range ? '' : input.value.slice(start, end);
    result = (lines || command.sample).split('\n').map(line => command.prefix + line).join('\n');
    selectionStart = lines ? result.length : command.prefix.length;
    selectionEnd = result.length;
  } else {
    const before = command.before || '';
    const after = command.after || '';
    const text = key === 'table' ? command.sample : selected || command.sample;
    const leading = command.block && start > 0 && input.value[start - 1] !== '\n' ? '\n\n' : '';
    const trailing = command.block ? '\n\n' : '';
    result = leading + before + text + after + trailing;
    selectionStart = leading.length + before.length;
    selectionEnd = selectionStart + text.length;
  }
  if (input.value.length - (end - start) + result.length > input.maxLength) return;
  input.setRangeText(result, start, end);
  input.focus();
  input.setSelectionRange(start + selectionStart, start + selectionEnd);
  editor.querySelector('.markdown-more').open = false;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function insertReference(input, value) {
  const range = referenceRange(input);
  if (!range || input.value.length - (range.end - range.start) + value.length + 1 > input.maxLength) return;
  input.setRangeText(`${value} `, range.start, range.end, 'end');
  input.focus();
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

document.addEventListener('click', event => {
  const linkOption = event.target.closest?.('[data-link-option]');
  if (linkOption) return chooseLinkOption(linkOption);
  const richLink = event.target.closest?.('[data-rich-link]');
  if (richLink) {
    finishRichLink(richLink.closest('.markdown-editor'), richLink.dataset.richLink);
    return;
  }
  const upload = event.target.closest?.('[data-attach-file], [data-cancel-upload]');
  if (upload) {
    const editor = upload.closest('.markdown-editor');
    if (upload.hasAttribute('data-attach-file')) editor.querySelector('[data-attachment-files]').click();
    else uploads.get(editor)?.abort();
    return;
  }
  const button = event.target.closest?.('[data-format], [data-markdown-preview], [data-markdown-mode], [data-reference]');
  if (!button) return;
  const editor = button.closest('.markdown-editor');
  const surface = richSurfaces.get(editor);
  const command = button.dataset.format;
  if (button.dataset.markdownMode === 'visual' || button.dataset.markdownMode === 'source') {
    editor.querySelector('.rich-link-panel').hidden = true;
    showRichStatus(editor, '');
    if (button.dataset.markdownMode === 'visual') showVisual(editor);
    else showMarkdownSource(editor);
  }
  else if (surface && button.dataset.reference) {
    const range = richRanges.get(editor);
    if (range) surface.insertReference({ value: button.dataset.reference }, range);
  } else if (surface && command) {
    surface.format(command, button.closest('.markdown-slash') ? richRanges.get(editor) : null);
    editor.querySelector('.markdown-more').open = false;
  } else if (button.dataset.reference) insertReference(editor.querySelector('textarea'), button.dataset.reference);
  else if (command) insertFormat(editor, command, Boolean(button.closest('.markdown-slash')));
  else preview(editor, button.getAttribute('aria-pressed') !== 'true');
});

document.addEventListener('pointerdown', event => {
  const editor = event.target.closest?.('.markdown-editor[data-visual-editor]');
  if (editor && event.target.closest('.markdown-slash button, .markdown-toolbar [data-format], .markdown-toolbar [data-attach-file]')) event.preventDefault();
});

document.addEventListener('change', event => {
  const input = event.target.closest?.('[data-attachment-files]');
  if (!input) return;
  const files = [...input.files];
  input.value = '';
  uploadFiles(input.closest('.markdown-editor'), files);
});

document.addEventListener('paste', event => {
  const editor = event.target.closest?.('.markdown-editor');
  const files = [...(event.clipboardData?.files || [])];
  if (editor?.querySelector('[data-attachment-files]') && files.length) {
    event.preventDefault();
    event.stopPropagation();
    uploadFiles(editor, files);
  }
}, true);

for (const type of ['dragover', 'drop']) document.addEventListener(type, event => {
  const editor = event.target.closest?.('.markdown-editor');
  if (!editor?.querySelector('[data-attachment-files]') || !event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  if (type === 'drop') {
    event.stopPropagation();
    uploadFiles(editor, [...event.dataTransfer.files]);
  }
}, true);

document.addEventListener('submit', event => {
  if (!hasPendingUploads(event.target)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);

document.addEventListener('input', event => {
  if (event.target.matches?.('[data-rich-href]') && !event.isComposing) renderLinkSuggestions(event.target.closest('.rich-link-panel'));
  const input = event.target.closest?.('.markdown-source');
  if (input && !event.isComposing && !richSurfaces.has(input.closest('.markdown-editor'))) showSuggestions(input);
});

document.addEventListener('focusout', event => {
  const editor = event.target.closest?.('.markdown-editor');
  if (editor && !editor.contains(event.relatedTarget)) hideSuggestions(richSurfaces.get(editor)?.dom || editor.querySelector('textarea'));
});

document.addEventListener('invalid', event => {
  const input = event.target.closest?.('.markdown-source');
  if (!input) return;
  const editor = input.closest('.markdown-editor');
  if (richSurfaces.has(editor)) {
    event.preventDefault();
    preview(editor, false);
    showRichStatus(editor, input.validationMessage);
  } else if (input.hidden) preview(editor, false);
}, true);

function navigateSuggestions(event, control) {
  const menu = control.closest('.markdown-editor').querySelector('.markdown-slash');
  if (event.isComposing) return false;
  if (!menu.hidden && (event.shiftKey || ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(event.key))) {
    hideSuggestions(control);
    return false;
  }
  if (menu.hidden || !['ArrowDown', 'ArrowUp', 'Escape', 'Enter'].includes(event.key)) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.key === 'Escape') hideSuggestions(control);
  else {
    const active = menu.querySelector('[aria-selected="true"]');
    if (event.key === 'Enter') active?.click();
    else {
      const next = event.key === 'ArrowDown' ? active?.nextElementSibling || menu.firstElementChild : active?.previousElementSibling || menu.lastElementChild;
      activateSuggestion(control, next);
      next.scrollIntoView({ block: 'nearest' });
    }
  }
  return true;
}

document.addEventListener('keydown', event => {
  const link = event.target.closest?.('.rich-link-panel');
  if (link && event.isComposing) return;
  if (link && event.target.matches('[data-rich-href]')) {
    const address = event.target;
    const options = [...link.querySelectorAll('[data-link-option]')];
    const current = options.findIndex(option => option.id === address.getAttribute('aria-activedescendant'));
    if (options.length && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      const next = options[(current < 0 && offset < 0 ? options.length - 1 : current + offset + options.length) % options.length];
      options[current]?.setAttribute('aria-selected', 'false');
      next.setAttribute('aria-selected', 'true');
      address.setAttribute('aria-activedescendant', next.id);
      next.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (options.length && event.key === 'Enter' && (current >= 0 || !/^(?:https?:|mailto:|tel:|[#/])/i.test(address.value.trim()))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      chooseLinkOption(options[Math.max(0, current)]);
      return;
    }
  }
  if (link && ['Enter', 'Escape'].includes(event.key)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    finishRichLink(link.closest('.markdown-editor'), event.key === 'Enter' ? 'apply' : 'close');
    return;
  }
  const input = event.target.closest?.('.markdown-source');
  if (!input || event.isComposing) return;
  const editor = input.closest('.markdown-editor');
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    const shortcut = Object.keys(commands).find(key => commands[key].shortcut === event.key.toUpperCase());
    if (shortcut) {
      event.preventDefault();
      event.stopImmediatePropagation();
      insertFormat(editor, shortcut);
    }
    return;
  }
  navigateSuggestions(event, input);
}, true);
