import { baseKeymap, chainCommands, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { history, redo, undo } from 'prosemirror-history';
import { inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, Plugin, Selection } from 'prosemirror-state';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, goToNextCell, isInTable, tableEditing } from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import { attachmentId, mentionPersonId } from './markdown-config.js';
import { richSchema as schema, richSerializer, richTextFromMarkdown, safeEditorLink } from './rich-markdown.js';

const { nodes, marks } = schema;
const serialize = doc => richSerializer.serialize(doc);
const nearest = ($position, ...types) => {
  for (let depth = $position.depth; depth > 0; depth -= 1) {
    const node = $position.node(depth);
    if (types.includes(node.type)) return { node, pos: $position.before(depth), depth };
  }
};

function listCommand(type, task = false) {
  return (state, dispatch) => {
    const item = nearest(state.selection.$from, nodes.list_item);
    const list = nearest(state.selection.$from, nodes.ordered_list, nodes.bullet_list);
    if (list?.node.type === type && !task && item?.node.attrs.task === null) return liftListItem(nodes.list_item)(state, dispatch);
    const edit = tr => {
      if (list && list.node.type !== type) tr.setNodeMarkup(list.pos, type, { tight: list.node.attrs.tight });
      const selected = nearest(tr.selection.$from, nodes.list_item);
      if (selected) {
        const value = task ? selected.node.attrs.task === null ? false : null : null;
        const { from, to } = tr.selection;
        if (from !== to) tr.doc.nodesBetween(from, to, (node, pos, parent) => {
          if (parent?.type === type && node.type === nodes.list_item && tr.doc.resolve(pos).depth === selected.depth - 1) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, task: value });
            return false;
          }
          return true;
        });
        if (from === to) tr.setNodeMarkup(selected.pos, undefined, { ...selected.node.attrs, task: value });
      }
      dispatch?.(tr);
    };
    if (list) {
      edit(state.tr);
      return true;
    }
    return wrapInList(type, { tight: true })(state, dispatch && edit);
  };
}

const splitList = (state, dispatch) => {
  const item = nearest(state.selection.$from, nodes.list_item);
  return splitListItem(nodes.list_item, { task: item?.node.attrs.task === null ? null : false })(state, dispatch);
};

function insertBreak(state, dispatch) {
  if (state.selection.$from.parent.type.spec.code) return false;
  if (dispatch) dispatch((isInTable(state) ? state.tr.insertText(' ') : state.tr.replaceSelectionWith(nodes.hard_break.create(), true)).scrollIntoView());
  return true;
}

function insertTable(state, dispatch) {
  if (isInTable(state)) return false;
  const cell = type => type.createAndFill();
  const row = type => nodes.table_row.create(null, [cell(type), cell(type)]);
  const table = nodes.table.create(null, [row(nodes.table_header), row(nodes.table_cell)]);
  if (dispatch) {
    const tr = state.tr.replaceSelectionWith(table);
    let position;
    tr.doc.descendants((node, pos) => {
      if (node === table) position = pos;
      return position === undefined;
    });
    if (position !== undefined) tr.setSelection(Selection.near(tr.doc.resolve(position + 4)));
    dispatch(tr.scrollIntoView());
  }
  return true;
}

const rules = () => inputRules({ rules: [
  textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading, match => ({ level: match[1].length })),
  textblockTypeInputRule(/^```([\w+-]*)\s$/, nodes.code_block, match => ({ params: match[1] })),
  wrappingInputRule(/^\s*>\s$/, nodes.blockquote),
  wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list, { tight: true }),
  wrappingInputRule(/^(\d+)\.\s$/, nodes.ordered_list, match => ({ order: Number(match[1]), tight: true })),
] });

function linkSelection(state) {
  const { $from, from, to, empty } = state.selection;
  const mark = marks.link.isInSet(empty ? ($from.nodeBefore?.marks || $from.marks()) : $from.marks());
  if (!empty || !mark) return { from, to, href: mark?.attrs.href };
  const parentStart = $from.start();
  const ranges = [];
  $from.parent.forEach((node, offset) => {
    if (!mark.isInSet(node.marks)) return;
    const start = parentStart + offset;
    if (ranges.at(-1)?.to === start) ranges.at(-1).to += node.nodeSize;
    else ranges.push({ from: start, to: start + node.nodeSize, href: mark.attrs.href });
  });
  return ranges.find(range => range.from <= from && range.to >= from) || { from, to };
}

function pasteMarkup(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const node of template.content.querySelectorAll('script, style, link, iframe, frame, embed, object, svg, math, meta')) node.remove();
  for (const link of template.content.querySelectorAll('a[href]')) {
    if (!safeEditorLink(link.getAttribute('href'))) link.removeAttribute('href');
  }
  for (const img of template.content.querySelectorAll('img')) {
    if (!attachmentId(img.getAttribute('src'))) img.replaceWith(document.createTextNode(img.getAttribute('alt') || ''));
  }
  for (const node of template.content.querySelectorAll('td, th')) {
    node.removeAttribute('colspan');
    node.removeAttribute('rowspan');
    node.removeAttribute('data-colwidth');
  }
  return template.innerHTML;
}

export function createRichEditor(mount, options) {
  let view;
  const reportChange = () => {
    const { selection, storedMarks } = view.state;
    options.selection(view);
    options.marks({
      bold: selection.empty ? Boolean(marks.strong.isInSet(storedMarks || selection.$from.marks())) : view.state.doc.rangeHasMark(selection.from, selection.to, marks.strong),
      italic: selection.empty ? Boolean(marks.em.isInSet(storedMarks || selection.$from.marks())) : view.state.doc.rangeHasMark(selection.from, selection.to, marks.em),
      strike: selection.empty ? Boolean(marks.strike.isInSet(storedMarks || selection.$from.marks())) : view.state.doc.rangeHasMark(selection.from, selection.to, marks.strike),
      code: selection.empty ? Boolean(marks.code.isInSet(storedMarks || selection.$from.marks())) : view.state.doc.rangeHasMark(selection.from, selection.to, marks.code),
    });
  };
  const openLink = () => { options.link(linkSelection(view.state)); return true; };
  const indent = (state, dispatch) => {
    if (isInTable(state)) {
      if (goToNextCell(1)(state, dispatch)) return true;
      return addRowAfter(state, dispatch) && goToNextCell(1)(view.state, view.dispatch);
    }
    return sinkListItem(nodes.list_item)(state, dispatch);
  };
  const keys = {
    'Mod-b': toggleMark(marks.strong), 'Mod-i': toggleMark(marks.em), 'Mod-k': openLink,
    'Mod-z': undo, 'Mod-Shift-z': redo, 'Mod-y': redo, 'Shift-Enter': insertBreak,
    Enter: splitList, Backspace: undoInputRule, Tab: indent,
    'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(nodes.list_item)),
  };
  const plugins = [rules(), history(), keymap(keys), keymap(baseKeymap), dropCursor(), gapCursor(), tableEditing(),
    new Plugin({ filterTransaction(transaction, state) {
      if (!transaction.docChanged) return true;
      const length = serialize(transaction.doc).length;
      if (length <= options.max || length < serialize(state.doc).length) return true;
      options.status(`Text must be at most ${options.max.toLocaleString()} characters.`);
      return false;
    } }),
  ];
  const makeState = value => EditorState.create({ doc: richTextFromMarkdown(value), plugins });
  view = new EditorView(mount, {
    state: makeState(options.value),
    attributes: { class: 'markdown-content rich-content', role: 'textbox', 'aria-multiline': 'true',
      'aria-labelledby': options.label, 'aria-controls': options.menu, 'aria-autocomplete': 'list',
      'aria-required': String(options.required), 'aria-placeholder': options.placeholder || '',
      'data-placeholder': options.placeholder || '' },
    transformPastedHTML: pasteMarkup,
    handleKeyDown(_view, event) { return options.keydown(event); },
    handleDOMEvents: {
      focus() { reportChange(); return false; },
      pointerdown(_view, event) {
        if (!event.target.closest('.rich-task-toggle, a')) return false;
        event.preventDefault();
        return false;
      },
      click(_view, event) {
        const checkbox = event.target.closest('.rich-task-toggle');
        if (checkbox) {
          event.preventDefault();
          const pos = view.posAtDOM(checkbox.closest('li'), 0);
          const item = nearest(view.state.doc.resolve(pos), nodes.list_item);
          if (item) view.dispatch(view.state.tr.setNodeMarkup(item.pos, undefined, { ...item.node.attrs, task: !item.node.attrs.task }));
          return true;
        }
        if (event.target.closest('a')) { event.preventDefault(); return true; }
        return false;
      },
    },
    dispatchTransaction(transaction) {
      const next = view.state.apply(transaction);
      if (next === view.state) return;
      const changed = !next.doc.eq(view.state.doc);
      view.updateState(next);
      if (changed) options.change(serialize(next.doc));
      if (view.hasFocus()) reportChange();
    },
  });

  const commands = {
    bold: toggleMark(marks.strong), italic: toggleMark(marks.em), strike: toggleMark(marks.strike), code: toggleMark(marks.code),
    heading: (state, dispatch) => state.selection.$from.parent.type === nodes.heading
      ? setBlockType(nodes.paragraph)(state, dispatch) : setBlockType(nodes.heading, { level: 2 })(state, dispatch),
    bullet: listCommand(nodes.bullet_list), number: listCommand(nodes.ordered_list), task: listCommand(nodes.bullet_list, true),
    quote: (state, dispatch) => nearest(state.selection.$from, nodes.blockquote) ? lift(state, dispatch) : wrapIn(nodes.blockquote)(state, dispatch),
    'code block': (state, dispatch) => setBlockType(state.selection.$from.parent.type === nodes.code_block ? nodes.paragraph : nodes.code_block)(state, dispatch),
    table: insertTable, 'add row': addRowAfter, 'add column': addColumnAfter, 'delete row': deleteRow, 'delete column': deleteColumn,
    undo, redo,
  };

  function insertAttachment(file) {
    const element = file.image ? nodes.image.create({ src: file.url, alt: file.name })
      : schema.text(file.name, [marks.link.create({ href: file.url })]);
    const tr = view.state.tr;
    if (tr.selection.$from.parent.type.spec.code) {
      tr.insert(tr.selection.$from.after(), nodes.paragraph.create(null, element));
    } else tr.replaceSelectionWith(element, false);
    const next = serialize(tr.doc);
    if (next.length > options.max) return false;
    view.dispatch(tr.scrollIntoView());
    return true;
  }

  return {
    focus: () => { view.focus(); reportChange(); },
    get dom() { return view.dom; },
    destroy: () => view.destroy(),
    reset(value) { view.updateState(makeState(value)); },
    format(command, range) {
      if (range) view.dispatch(view.state.tr.delete(range.from, range.to));
      if (command === 'link') return openLink();
      const changed = commands[command]?.(view.state, view.dispatch);
      view.focus();
      if (!changed) options.status('This format is unavailable at the cursor.');
      return changed;
    },
    setLink(value, selection, label) {
      const { from, to } = selection;
      const raw = value.trim();
      const href = safeEditorLink(/^[\w-]+(?:\.[\w-]+)+(?:[/:?#]|$)/.test(raw) ? 'https://' + raw : raw);
      if (raw && !href) return false;
      const tr = view.state.tr.removeMark(from, to, marks.link);
      if (href) {
        const mark = marks.link.create({ href });
        if (from === to) tr.insert(from, schema.text(label.trim() || href, [mark]));
        else tr.addMark(from, to, mark);
      }
      view.dispatch(tr.scrollIntoView());
      view.focus();
      return true;
    },
    insertReference(option, range) {
      const tr = view.state.tr;
      const source = richTextFromMarkdown(option.value).firstChild?.firstChild;
      if (source?.marks.some(mark => mentionPersonId(mark.attrs.href))) {
        tr.replaceWith(range.from, range.to, source);
        tr.replaceWith(range.from + source.nodeSize, range.from + source.nodeSize, schema.text(' '));
        tr.setSelection(Selection.near(tr.doc.resolve(range.from + source.nodeSize + 1)));
      } else tr.insertText(option.value + ' ', range.from, range.to);
      view.dispatch(tr.scrollIntoView());
      view.focus();
    },
    insertAttachment,
  };
}
