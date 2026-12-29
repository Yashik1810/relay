import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cycleProgressPositions, cycleProgressView, cycleProgressWindow } from '../public/cycle-progress.js';

test('cycle chart uses calendar spacing and leaves missing days disconnected', () => {
  const points = ['2028-02-21', '2028-02-22', '2028-02-29', '2028-03-01'].map(day => ({ day }));
  assert.deepEqual(cycleProgressPositions(points), [
    { offset: 0, connected: false }, { offset: 1 / 9, connected: true },
    { offset: 8 / 9, connected: false }, { offset: 1, connected: true },
  ]);
  assert.deepEqual(cycleProgressWindow(points, 7), points.slice(2));
  assert.deepEqual(cycleProgressPositions(points.slice(-1)), [{ offset: 0.5, connected: false }]);
  assert.equal(cycleProgressView({ trend: [] }), '<p>No progress history was recorded for this cycle.</p>');
});

test('cycle chart keeps final observations, zeros, and negative scope changes in its data table', () => {
  const trend = [
    { day: '2028-02-29', timezone: 'Asia/Tokyo', planned: 5, completed: 0, open: 5 },
    { day: '2028-03-01', timezone: 'UTC', closed: true, planned: 3, completed: 3, open: 0 },
  ];
  const markup = cycleProgressView({ trend, cycle: { timezone: 'UTC' }, forecast: 0 });
  assert.match(markup, /2028-02-29 \(Asia\/Tokyo\)<\/th>\s*<td>5<\/td><td>0<\/td><td>5<\/td>/);
  assert.match(markup, /2028-03-01 · Final<\/th>\s*<td>3<\/td><td>3<\/td><td>0<\/td>\s*<td>-2<\/td>/);
  assert.match(markup, /Forecast total<\/dt><dd>0<\/dd>/);
});
