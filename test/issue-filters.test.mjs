import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactFilterRules, describeFilterRules, filterFieldValues, matchesFilterRules, replaceFilterValue, validFilterRules } from '../public/issue-filters.js';

const is = (field, ...values) => ({ field, op: 'is', values });
const not = (field, ...values) => ({ field, op: 'not', values });
const all = (...rules) => ({ match: 'all', rules });
const any = (...rules) => ({ match: 'any', rules });

test('nested filter groups combine conditions', () => {
  const matches = (rules, issue) => matchesFilterRules(rules, (field, value) => [issue[field]].flat().includes(value));
  const rules = all(is('status', 'Todo', 'Doing'), any(is('priority', '1'), all(is('label', 'bug'), not('assignee', 'sam'))));
  assert.ok(validFilterRules(rules));
  assert.equal(matches(rules, { status: 'Todo', priority: '1', label: [], assignee: 'sam' }), true);
  assert.equal(matches(rules, { status: 'Doing', priority: '3', label: ['bug', 'ui'], assignee: 'kim' }), true);
  assert.equal(matches(rules, { status: 'Doing', priority: '3', label: ['bug'], assignee: 'sam' }), false);
  assert.equal(matches(rules, { status: 'Done', priority: '1', label: ['bug'], assignee: 'kim' }), false);
  assert.equal(matches(all(not('label', 'bug', 'ui')), { label: ['ui'] }), false);
  assert.equal(matches(all(not('label', 'bug', 'ui')), { label: [] }), true);
});

test('unfinished conditions are dropped before a filter applies', () => {
  assert.equal(compactFilterRules(all(is('status'), any(is('label')))), null);
  assert.deepEqual(compactFilterRules(all(is('status'), any(is('label'), is('priority', '1')))), all(any(is('priority', '1'))));
});

test('filter values are found and replaced at every level', () => {
  const rules = all(is('status', 'a', 'b'), any(not('status', 'a'), is('label', 'a')));
  assert.deepEqual(filterFieldValues({ status: 'q', rules }, 'status'), ['q', 'a', 'b', 'a']);
  assert.deepEqual(filterFieldValues({}, 'status'), []);
  assert.deepEqual(replaceFilterValue(rules, 'status', value => value === 'a', 'b'), all(is('status', 'b'), any(not('status', 'b'), is('label', 'a'))));
  assert.equal(describeFilterRules(rules, (field, value) => value.toUpperCase()), 'Status is A or B, and (Status is not A, or Label is A)');
});
