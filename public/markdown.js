import MarkdownIt from '/vendor/markdown-it.mjs';
import { attachmentId, markdownEngine, mentionPersonId } from './markdown-config.js';

const markdown = markdownEngine(MarkdownIt);
let referenceLinks;

export function connectMarkdownReferences(resolvers) {
  referenceLinks = resolvers;
}

markdown.core.ruler.after('inline', 'task_items', state => {
  const tokens = state.tokens;
  for (let index = 2; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type !== 'inline' || tokens[index - 1].type !== 'paragraph_open' || tokens[index - 2].type !== 'list_item_open') continue;
    const text = token.children?.[0];
    const task = text?.type === 'text' && text.content.match(/^\[([ xX])\][ \t]+/);
    if (!task) continue;
    text.content = text.content.slice(task[0].length);
    const checkbox = new state.Token('task_checkbox', 'input', 0);
    checkbox.meta = { checked: task[1].toLowerCase() === 'x' };
    token.children.unshift(checkbox);
    tokens[index - 2].attrJoin('class', 'markdown-task');
  }
});

markdown.renderer.rules.task_checkbox = (tokens, index) => tokens[index].meta.checked
  ? '<input type="checkbox" disabled checked aria-label="Completed task"> '
  : '<input type="checkbox" disabled aria-label="Incomplete task"> ';

markdown.core.ruler.after('text_join', 'references', state => {
  for (const { children } of state.tokens) {
    if (!children) continue;
    const inline = [];
    let inLink = false;
    for (let index = 0; index < children.length; index += 1) {
      const token = children[index];
      if (token.type === 'link_open') {
        if (attachmentId(token.attrGet('href'))) {
          token.attrJoin('class', 'markdown-file');
          token.attrSet('href', `${token.attrGet('href')}?download=1`);
        }
        const personId = mentionPersonId(token.attrGet('href'));
        if (personId) {
          const mention = new state.Token('person_mention', 'span', 0);
          mention.content = referenceLinks?.person(personId)?.name || 'Unavailable member';
          inline.push(mention);
          while (children[index + 1] && children[index + 1].type !== 'link_close') index += 1;
          index += 1;
          continue;
        }
        inLink = true;
      } else if (token.type === 'link_close') inLink = false;
      if (!inLink && token.type === 'text' && referenceLinks) {
        let offset = 0;
        for (const match of token.content.matchAll(/\b[A-Z][A-Z0-9]*-\d+\b/gi)) {
          const href = referenceLinks.issue(match[0]);
          if (!href) continue;
          const text = new state.Token('text', '', 0);
          text.content = token.content.slice(offset, match.index);
          const reference = new state.Token('issue_reference', 'a', 0);
          reference.content = match[0];
          reference.attrSet('href', href);
          inline.push(text, reference);
          offset = match.index + match[0].length;
        }
        if (offset) {
          const tail = new state.Token('text', '', 0);
          tail.content = token.content.slice(offset);
          inline.push(tail);
          continue;
        }
      }
      inline.push(token);
    }
    children.splice(0, children.length, ...inline);
  }
});

markdown.renderer.rules.person_mention = (tokens, index) =>
  `<span class="markdown-mention">@${markdown.utils.escapeHtml(tokens[index].content)}</span>`;
markdown.renderer.rules.issue_reference = (tokens, index) => {
  const token = tokens[index];
  const { escapeHtml } = markdown.utils;
  return `<a class="markdown-reference" href="${escapeHtml(token.attrGet('href'))}">${escapeHtml(token.content)}</a>`;
};
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const src = token.attrGet('src');
  const alt = markdown.utils.escapeHtml(renderer.renderInlineAsText(token.children, options, env) || 'Image attachment');
  return attachmentId(src) ? `<img class="markdown-image" src="${markdown.utils.escapeHtml(src)}" alt="${alt}" loading="lazy">` : alt;
};

export function renderMarkdown(text) {
  return markdown.render(text || '');
}
