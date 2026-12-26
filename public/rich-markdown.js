import MarkdownIt from 'markdown-it';
import { Schema } from 'prosemirror-model';
import { MarkdownParser, MarkdownSerializer, defaultMarkdownParser, defaultMarkdownSerializer, schema as commonMark } from 'prosemirror-markdown';
import { tableNodes } from 'prosemirror-tables';
import { attachmentId, markdownEngine, mentionPersonId } from './markdown-config.js';

const markdown = markdownEngine(MarkdownIt);

export function safeEditorLink(value) {
  if (!value || /[\u0000-\u0020\u007f]/.test(value)) return undefined;
  const url = URL.parse(value, 'https://relay.invalid/');
  return url && ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) && !url.username && !url.password ? value : undefined;
}

const imageSpec = {
  ...commonMark.spec.nodes.get('image'),
  parseDOM: [{ tag: 'img[src]', getAttrs(dom) {
    const src = dom.getAttribute('src');
    return attachmentId(src) ? { src, alt: dom.getAttribute('alt'), title: dom.getAttribute('title') } : false;
  } }],
  toDOM({ attrs }) {
    const alt = attrs.alt || 'Image attachment';
    return attachmentId(attrs.src)
      ? ['img', { class: 'markdown-image', src: attrs.src, alt, title: attrs.title }]
      : ['span', { class: 'rich-image-alternative', contenteditable: 'false' }, alt];
  },
};
const linkSpec = {
  ...commonMark.spec.marks.get('link'),
  parseDOM: [{ tag: 'a[href]', getAttrs(dom) {
    const href = safeEditorLink(dom.getAttribute('href'));
    return href ? { href, title: dom.getAttribute('title') } : false;
  } }],
  toDOM({ attrs }) {
    const href = safeEditorLink(attrs.href);
    if (!href) return ['span', 0];
    const className = mentionPersonId(href) ? 'markdown-mention' : attachmentId(href) ? 'markdown-file' : null;
    return ['a', { href, title: attrs.title, class: className }, 0];
  },
};
const listItemSpec = {
  ...commonMark.spec.nodes.get('list_item'),
  content: 'paragraph block*',
  attrs: { task: { default: null } },
  parseDOM: [
    { tag: 'li[data-task]', getAttrs(dom) { return { task: dom.dataset.task === 'checked' }; }, contentElement: '.rich-task-content' },
    { tag: 'li' },
  ],
  toDOM({ attrs }) {
    if (attrs.task === null) return ['li', 0];
    return ['li', { 'data-task': attrs.task ? 'checked' : 'unchecked' },
      ['button', { type: 'button', class: 'rich-task-toggle', contenteditable: 'false', role: 'checkbox',
        'aria-checked': String(attrs.task), 'aria-label': 'Complete task' }, attrs.task ? '✓' : ''],
      ['div', { class: 'rich-task-content' }, 0]];
  },
};

const tables = tableNodes({
  tableGroup: 'block',
  cellContent: 'paragraph',
  cellAttributes: {
    align: {
      default: null,
      getFromDOM(dom) {
        const align = dom.dataset.align || dom.style.textAlign || dom.getAttribute('align');
        return ['left', 'center', 'right'].includes(align) ? align : null;
      },
      setDOMAttr(align, attrs) { if (align) attrs['data-align'] = align; },
    },
  },
});

export const richSchema = new Schema({
  nodes: commonMark.spec.nodes
    .update('heading', { ...commonMark.spec.nodes.get('heading'), content: 'inline*' })
    .update('list_item', listItemSpec)
    .update('image', imageSpec)
    .addToEnd('soft_break', { inline: true, group: 'inline', selectable: false, toDOM: () => ['br'] })
    .append(tables),
  marks: commonMark.spec.marks.update('link', linkSpec).addToEnd('strike', {
    parseDOM: [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }, { style: 'text-decoration=line-through' }],
    toDOM: () => ['s', 0],
  }),
});

markdown.core.ruler.after('inline', 'relay_editor_structure', state => {
  state.tokens = state.tokens.flatMap((token, index, tokens) => {
    const previous = tokens[index - 1];
    if (token.type === 'inline' && ['th_open', 'td_open'].includes(previous?.type)) {
      return [new state.Token('paragraph_open', 'p', 1), token, new state.Token('paragraph_close', 'p', -1)];
    }
    if (token.type === 'inline' && previous?.type === 'paragraph_open' && tokens[index - 2]?.type === 'list_item_open') {
      const text = token.children?.[0];
      const marker = text?.type === 'text' && text.content.match(/^\[([ xX])\][ \t]+/);
      if (marker) {
        tokens[index - 2].attrSet('data-task', marker[1].toLowerCase() === 'x' ? 'checked' : 'unchecked');
        text.content = text.content.slice(marker[0].length);
      }
    }
    return [token];
  });
});

const cellAttrs = token => ({ align: (token.attrGet('style') || '').match(/text-align:\s*(left|right|center)/i)?.[1] || null });

export const richParser = new MarkdownParser(richSchema, markdown, {
  ...defaultMarkdownParser.tokens,
  image: { node: 'image', getAttrs: tok => ({ src: tok.attrGet('src'), title: tok.attrGet('title'),
    alt: tok.children?.map(child => child.content).join('') || tok.content || null }) },
  softbreak: { node: 'soft_break', noCloseToken: true },
  list_item: { block: 'list_item', getAttrs(tok) {
    const task = tok.attrGet('data-task');
    return { task: task === null ? null : task === 'checked' };
  } },
  s: { mark: 'strike' },
  table: { block: 'table' }, thead: { ignore: true }, tbody: { ignore: true },
  tr: { block: 'table_row' }, th: { block: 'table_header', getAttrs: cellAttrs }, td: { block: 'table_cell', getAttrs: cellAttrs },
});

const escapeTableCell = text => text.replace(/(\\*)\|/g, (_, slashes) => slashes + (slashes.length % 2 ? '|' : '\\|'));
const cellDelimiter = align => ({ left: ':---', right: '---:', center: ':---:' }[align] || '---');

export const richSerializer = new MarkdownSerializer({
  ...defaultMarkdownSerializer.nodes,
  soft_break(state) { state.write('\n'); },
  list_item(state, node) {
    if (node.attrs.task !== null) state.write(node.attrs.task ? '[x] ' : '[ ] ');
    state.renderContent(node);
  },
  table(state, node) {
    node.forEach((row, offset, index) => {
      const cells = [];
      const alignments = [];
      row.forEach(cell => {
        const content = richSerializer.serialize(richSchema.nodes.doc.create(null, cell.firstChild));
        cells.push(escapeTableCell(content.replace(/(?:\\)?\n/g, ' ')));
        alignments.push(cellDelimiter(cell.attrs.align));
      });
      state.write('| ' + cells.join(' | ') + ' |\n');
      if (index === 0) state.write('| ' + alignments.join(' | ') + ' |\n');
    });
    state.closeBlock(node);
  },
}, {
  ...defaultMarkdownSerializer.marks,
  strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
});

export function richTextFromMarkdown(value) {
  return richParser.parse(value) || richSchema.topNodeType.createAndFill();
}
