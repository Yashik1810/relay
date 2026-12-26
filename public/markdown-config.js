export function markdownEngine(MarkdownIt) {
  return new MarkdownIt({ html: false, breaks: true, linkify: true });
}

export const attachmentPath = id => `/api/attachments/${id}`;
export const attachmentLimit = 10 * 1024 * 1024;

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
