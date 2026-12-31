import assert from 'node:assert/strict';
import { test } from 'node:test';
import { insightsTableCsv } from '../insights.mjs';
import { parseCsv, readIssueCsv } from '../public/issue-transfer.js';

test('CSV parsing keeps quotes, commas and line breaks inside values', () => {
  assert.deepEqual(parseCsv('\uFEFFTitle,Notes\r\n"A, ""b""","one\ntwo"\r\n\r\nLast,'), [['Title', 'Notes'], ['A, "b"', 'one\ntwo'], ['Last', '']]);
  assert.throws(() => parseCsv('Title\n"open'), /never closed/);
});

test('issue CSV maps known columns, reports the rest, and undoes export escaping', () => {
  const file = insightsTableCsv([['ID', 'Title', 'Status'], ['PRD-1', '=SUM(A1)', 'Todo'], ['PRD-2', "'quoted' name", '']]);
  assert.deepEqual(readIssueCsv(file), { ignored: ['ID'], rows: [{ title: '=SUM(A1)', status: 'Todo' }, { title: "'quoted' name", status: '' }] });
  assert.throws(() => readIssueCsv('Status\nTodo'), /Title column/);
  assert.throws(() => readIssueCsv('Title,Name\na,b'), /same issue field/);
  assert.throws(() => readIssueCsv('Title\n'), /no issues/);
});
