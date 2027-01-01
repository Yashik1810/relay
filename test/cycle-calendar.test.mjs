import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cycleCalendarMonth, cycleCalendarView } from '../public/cycle-calendar.js';

test('cycle calendar clips week and month boundaries, including leap day and schedule gaps', () => {
  const cycles = [
    { id: 'crossing', name: 'Build & ship', start_date: '2028-02-26', end_date: '2028-03-03' },
    { id: 'archived', name: 'Archived', start_date: '2028-02-01', end_date: '2028-02-05', archived_at: '2029-01-01' },
  ];
  const february = cycleCalendarMonth(cycles, '2028-02', '2028-02-29');
  assert.equal(february.previous, '2028-01');
  assert.equal(february.next, '2028-03');
  assert.deepEqual(february.weeks.flatMap(week => week.days).filter(day => day.current).map(day => day.date), ['2028-02-29']);
  assert.ok(february.weeks.every(week => week.spans.reduce((sum, span) => sum + span.days, 0) === 7));
  assert.deepEqual(february.weeks.flatMap(week => week.spans).filter(span => span.cycle).map(({ start, end }) => [start, end]), [
    ['2028-02-26', '2028-02-27'], ['2028-02-28', '2028-02-29'],
  ]);
  const march = cycleCalendarMonth(cycles, '2028-03', '2028-02-29');
  assert.deepEqual(march.weeks.flatMap(week => week.spans).filter(span => span.cycle).map(({ start, end }) => [start, end]), [
    ['2028-03-01', '2028-03-03'],
  ]);
  const markup = cycleCalendarView({ id: 'studio', cycle_timezone: 'America/New_York' }, cycles, '2028-02', '2028-02-29', () => 'Current');
  assert.match(markup, /Build &amp; ship, Current/);
  assert.match(markup, /aria-current="date"/);
  assert.match(markup, /No cycle scheduled/);
  assert.doesNotMatch(markup, /#cycles\/archived/);
});

test('empty or invalid calendar months keep navigation and valid date ranges', () => {
  const empty = cycleCalendarMonth([], '2028-13', '2028-02-29');
  assert.equal(empty.hasCycles, false);
  assert.equal(empty.month, '2028-02');
  assert.equal(empty.weeks.flatMap(week => week.days).filter(day => day.inMonth).length, 29);
  assert.equal(cycleCalendarMonth([], '0001-01', '2028-02-29').previous, null);
  assert.equal(cycleCalendarMonth([], '9999-12', '2028-02-29').next, null);
  assert.match(cycleCalendarView({ id: 'studio' }, [], '2028-02', '2028-02-29', () => 'Past'), /No cycles scheduled this month/);
});
