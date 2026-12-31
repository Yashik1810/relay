export function markdownEngine(MarkdownIt) {
  return new MarkdownIt({ html: false, breaks: true, linkify: true });
}

export const attachmentPath = id => `/api/attachments/${id}`;
export const attachmentLimit = 10 * 1024 * 1024;

export function safeEditorLink(value) {
  if (!value || /[\u0000-\u0020\u007f]/.test(value)) return undefined;
  const url = URL.parse(value, 'https://relay.invalid/');
  return url && ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) && !url.username && !url.password ? value : undefined;
}

export function normalizedEditorLink(value) {
  const raw = value.trim();
  return safeEditorLink(/^[\w-]+(?:\.[\w-]+)+(?:[/:?#]|$)/.test(raw) ? `https://${raw}` : raw);
}

export function attachmentId(path) {
  return typeof path === 'string' && path.match(/^\/api\/attachments\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/)?.[1];
}

export function mentionPersonId(href) {
  return typeof href === 'string' && href.match(/^#person\/([a-z0-9-]+)$/)?.[1];
}

export function mentionText(person) {
  const name = person.name.replace(/\s+/g, ' ').replace(/[\\[\]]/g, '\\$&');
  return `[@${name}](#person/${person.id})`;
}
