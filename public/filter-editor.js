import { escape } from './accounts.js';
import { icon } from './icons.js';
import { compactFilterRules, filterRuleLimits, filterConditions, issueFilterFields } from './issue-filters.js';

const newCondition = () => ({ field: 'status', op: 'is', values: [] });
const pathOf = value => value ? value.split('.').map(Number) : [];
const nodeAt = (root, path) => path.reduce((node, index) => node.rules[index], root);
const option = (value, label, selected) => `<option value="${escape(value)}" ${value === selected ? 'selected' : ''}>${escape(label)}</option>`;

// Builds the nested filter form inside container and calls onChange after each edit. value() returns the finished rules, or null.
export function connectFilterEditor(container, rules, { fields, valueName, onChange }) {
  const root = rules ? structuredClone(rules) : { match: 'all', rules: [newCondition()] };
  const chosen = node => node.values.map(value => valueName(node.field, value)).join(' or ') || 'Choose values';

  function condition(node, path) {
    const items = (fields[node.field]?.[1] || []).map(item => ({ id: String(item.id), name: item.name }));
    const known = new Set(items.map(item => item.id));
    for (const value of node.values) if (!known.has(value)) items.unshift({ id: value, name: valueName(node.field, value) });
    const names = Object.keys(issueFilterFields).filter(field => fields[field] || field === node.field);
    return `<select class="filter-select" data-rule-field aria-label="Field">${names.map(field => option(field, issueFilterFields[field], node.field)).join('')}</select>
      <select class="filter-select" data-rule-op aria-label="Comparison">${option('is', 'is', node.op)}${option('not', 'is not', node.op)}</select>
      <details class="filter-values"><summary><span>${escape(chosen(node))}</span></summary><div class="filter-value-list">
        ${items.length > 8 ? '<input type="search" data-rule-search placeholder="Search values…" aria-label="Search values">' : ''}
        <div class="filter-value-options" role="group" aria-label="${escape(issueFilterFields[node.field])} values">${items.map(item => `<label><input type="checkbox" data-rule-value value="${escape(item.id)}" ${node.values.includes(item.id) ? 'checked' : ''}><span>${escape(item.name)}</span></label>`).join('')
          || '<p class="field-hint">Nothing to choose yet.</p>'}</div></div></details>
      <button type="button" class="icon-button" data-rule-action="remove" aria-label="Remove condition" title="Remove condition">${icon('close')}</button>`;
  }

  function group(node, path) {
    const nested = path.length > 0;
    return `<div class="filter-group${nested ? ' nested' : ''}" role="group" aria-label="${nested ? 'Nested filter group' : 'Filter conditions'}">
      <div class="filter-group-head"><label>Match <select class="filter-select" data-rule-match>${option('all', 'all', node.match)}${option('any', 'any', node.match)}</select> of these</label>
        ${nested ? `<button type="button" class="icon-button" data-rule-action="remove" aria-label="Remove group" title="Remove group">${icon('close')}</button>` : ''}</div>
      <ul class="filter-rules">${node.rules.map((rule, index) => {
        const child = [...path, index];
        return `<li data-path="${child.join('.')}"><span class="filter-joiner">${index ? node.match === 'any' ? 'or' : 'and' : 'Where'}</span>
          ${rule.rules ? group(rule, child) : `<div class="filter-rule">${condition(rule, child)}</div>`}</li>`;
      }).join('')}</ul>
      <div class="filter-group-actions"><button type="button" class="button compact" data-rule-action="condition">Add condition</button>
        ${path.length + 1 < filterRuleLimits.depth ? '<button type="button" class="button compact" data-rule-action="group">Add group</button>' : ''}</div></div>`;
  }

  const elementAt = path => path.length ? container.querySelector(`[data-path="${path.join('.')}"]`) : container;
  const locate = element => pathOf(element.closest('[data-path]')?.dataset.path);
  function render(path, selector, open = false) {
    container.innerHTML = group(root, []);
    const full = filterConditions(root).length >= filterRuleLimits.conditions;
    for (const button of container.querySelectorAll('[data-rule-action="condition"], [data-rule-action="group"]')) button.disabled = full;
    const target = elementAt(path)?.querySelector(selector);
    if (open) target?.closest('details')?.setAttribute('open', '');
    target?.focus();
    onChange();
  }

  container.addEventListener('change', event => {
    const { target } = event;
    const path = locate(target);
    const node = nodeAt(root, path);
    if (target.matches('[data-rule-match]')) {
      node.match = target.value;
      render(path, '[data-rule-match]');
    } else if (target.matches('[data-rule-field]')) {
      Object.assign(node, { field: target.value, values: [] });
      render(path, '[data-rule-field]');
    } else if (target.matches('[data-rule-op]')) {
      node.op = target.value;
      onChange();
    } else if (target.matches('[data-rule-value]')) {
      if (target.checked && node.values.length >= filterRuleLimits.values) target.checked = false;
      else node.values = target.checked ? [...node.values, target.value] : node.values.filter(value => value !== target.value);
      target.closest('details').querySelector('summary span').textContent = chosen(node);
      onChange();
    }
  });
  container.addEventListener('input', event => {
    if (!event.target.matches('[data-rule-search]')) return;
    const query = event.target.value.trim().toLowerCase();
    for (const label of event.target.closest('details').querySelectorAll('.filter-value-options label')) label.hidden = !label.textContent.toLowerCase().includes(query);
  });
  container.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input')) event.preventDefault();
  });
  container.addEventListener('click', event => {
    const button = event.target.closest('[data-rule-action]');
    if (!button) return;
    const path = locate(button);
    if (button.dataset.ruleAction === 'remove') {
      const parent = nodeAt(root, path.slice(0, -1));
      parent.rules.splice(path.at(-1), 1);
      const next = parent.rules.length ? [...path.slice(0, -1), Math.min(path.at(-1), parent.rules.length - 1)] : path.slice(0, -1);
      render(next, 'select, [data-rule-action="condition"]');
      return;
    }
    const node = nodeAt(root, path);
    node.rules.push(button.dataset.ruleAction === 'group' ? { match: node.match === 'all' ? 'any' : 'all', rules: [newCondition()] } : newCondition());
    render([...path, node.rules.length - 1], '[data-rule-field]');
  });
  const value = () => compactFilterRules(root);
  queueMicrotask(() => render([0], '[data-rule-field]'));
  return { value };
}
