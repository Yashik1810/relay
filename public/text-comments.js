import { escape } from './accounts.js';
import { icon } from './icons.js';
import { renderMarkdown } from './markdown.js';

const quoteLimit = 1_000;
const contextLength = 40;

// Offsets count the visible text, so formatting inside the selection doesn't matter.
export function selectedQuote(container) {
  const selection = getSelection();
  if (!selection.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0).cloneRange();
  if (!container.contains(range.startContainer)) return null;
  if (!container.contains(range.endContainer)) range.setEndAfter(container.lastChild);
  const before = document.createRange();
  before.setStart(container, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const text = range.toString();
  const quote = text.trim().slice(0, quoteLimit).trim();
  if (!quote) return null;
  const start = before.toString().length + text.indexOf(quote);
  return { quote, quote_before: container.textContent.slice(Math.max(0, start - contextLength), start), rect: range.getBoundingClientRect() };
}

function sharedEnding(left, right) {
  let length = 0;
  while (length < left.length && length < right.length && left.at(-1 - length) === right.at(-1 - length)) length += 1;
  return length;
}

export function findQuote(text, quote, before = '') {
  let best = -1;
  let score = -1;
  for (let index = text.indexOf(quote); index >= 0; index = text.indexOf(quote, index + 1)) {
    const match = sharedEnding(text.slice(Math.max(0, index - contextLength), index), before);
    if (match > score) [best, score] = [index, match];
  }
  return best;
}

function markText(container, start, end, comment) {
  const nodes = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  for (let offset = 0; walker.nextNode() && offset < end;) {
    const node = walker.currentNode;
    if (offset + node.length > start && node.data.trim()) nodes.push([node, Math.max(0, start - offset), Math.min(node.length, end - offset)]);
    offset += node.length;
  }
  for (const [node, from, to] of nodes) {
    const part = from ? node.splitText(from) : node;
    if (to - from < part.length) part.splitText(to - from);
    const mark = document.createElement('mark');
    mark.className = `quoted-text${comment.resolved_at ? ' resolved' : ''}`;
    mark.dataset.quote = comment.id;
    mark.tabIndex = -1;
    if (!comment.resolved_at && !part.parentElement.closest('a')) {
      mark.dataset.action = 'open-quoted-comment';
      mark.title = 'Show comment';
    }
    part.replaceWith(mark);
    mark.append(part);
  }
}

export function markQuotes(container, comments, discussion) {
  if (!container) return;
  const text = container.textContent;
  for (const comment of comments) {
    if (!comment.quote) continue;
    const start = findQuote(text, comment.quote, comment.quote_before);
    if (start >= 0) markText(container, start, start + comment.quote.length, comment);
    else {
      const control = discussion.querySelector(`.comment-quote[data-id="${CSS.escape(comment.id)}"]`);
      if (!control) continue;
      control.disabled = true;
      control.insertAdjacentHTML('afterend', '<small class="muted comment-quote-note">This text has changed or was removed.</small>');
    }
  }
}

export function showQuotedText(id) {
  const mark = document.querySelector(`mark[data-quote="${CSS.escape(id)}"]`);
  mark?.focus({ preventScroll: true });
  mark?.scrollIntoView({ block: 'center' });
}

export function quoteBlock(comment) {
  return comment.quote ? `<button type="button" class="comment-quote" data-action="show-quoted-text" data-id="${escape(comment.id)}" title="Show in text">${escape(comment.quote)}</button>` : '';
}

function excerpt(comment) {
  if (comment.deleted_at) return 'Comment deleted';
  const template = document.createElement('template');
  template.innerHTML = renderMarkdown(comment.body);
  const text = template.content.textContent.replace(/\s+/g, ' ').trim();
  return text.length > 100 ? `${text.slice(0, 100).trimEnd()}…` : text;
}

// A resolved thread folds to one line. The reply that settled it stays readable underneath.
export function resolvedThread(comment, { contents, author, resolver, time, resolution, open, writable, key }) {
  return `<details class="resolved-thread" data-resolved="${escape(key)}" ${open ? 'open' : ''}>
      <summary>${icon('check')}<span><strong>${resolver ? `Resolved by ${escape(resolver)}` : 'Resolved'}</strong> <time datetime="${escape(comment.resolved_at)}">${escape(time)}</time>
        <span class="resolved-excerpt">${escape(`${author ? `${author}: ` : ''}${excerpt(comment)}`)}</span></span></summary>
      ${contents}${writable ? `<button type="button" class="button compact reopen-thread" data-action="reopen-thread" data-id="${escape(comment.id)}">Reopen thread</button>` : ''}
    </details>${resolution ? `<div class="thread-resolution"><strong>${escape(resolution.author)}</strong><div class="activity-comment markdown-content">${renderMarkdown(resolution.body)}</div></div>` : ''}`;
}
