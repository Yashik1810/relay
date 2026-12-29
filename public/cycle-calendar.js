import { escape } from './accounts.js';

const formatters = new Map();
const weekdayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dayMs = 86_400_000;
const dateString = time => new Date(time).toISOString().split('T')[0].replace(/^\+0*/, '');

export function cycleCalendarDay(time = Date.now(), timezone = 'UTC') {
  if (typeof time === 'string') return time;
  if (!formatters.has(timezone)) formatters.set(timezone, new Intl.DateTimeFormat('en', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }));
  const parts = Object.fromEntries(formatters.get(timezone).formatToParts(time).map(({ type, value }) => [type, value]));
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`;
}

export function cycleCalendarMonth(cycles, requested, today) {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested || '') && !requested.startsWith('0000-') ? requested : today.slice(0, 7);
  const first = new Date(month + '-01T00:00:00Z');
  const nextDate = new Date(first);
  nextDate.setUTCMonth(first.getUTCMonth() + 1);
  const previousDate = new Date(first);
  previousDate.setUTCMonth(first.getUTCMonth() - 1);
  const last = dateString(+nextDate - dayMs);
  const firstMonday = +first - ((first.getUTCDay() + 6) % 7) * dayMs;
  const visible = cycles.filter(cycle => !cycle.archived_at && cycle.start_date <= last && cycle.end_date >= month + '-01')
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  let cycleIndex = 0;
  const weeks = [];
  for (let start = firstMonday; start < +nextDate; start += 7 * dayMs) {
    const days = [];
    const spans = [];
    for (let index = 0; index < 7; index++) {
      const time = start + index * dayMs;
      const date = dateString(time);
      const inMonth = time >= +first && time < +nextDate;
      const current = inMonth && date === today;
      days.push({ date, inMonth, current, day: new Date(time).getUTCDate() });
      if (inMonth) {
        while (visible[cycleIndex]?.end_date < date) cycleIndex += 1;
      }
      const cycle = inMonth && visible[cycleIndex]?.start_date <= date ? visible[cycleIndex] : null;
      const previous = spans.at(-1);
      if (previous && previous.inMonth === inMonth && previous.cycle === cycle) {
        previous.end = date;
        previous.days += 1;
        previous.current ||= current;
      } else spans.push({ cycle, start: date, end: date, days: 1, inMonth, current });
    }
    weeks.push({ days, spans });
  }
  return { month, today, weeks, hasCycles: visible.length > 0,
    previous: previousDate.getUTCFullYear() >= 1 ? dateString(previousDate).slice(0, 7) : null,
    next: nextDate.getUTCFullYear() <= 9999 ? dateString(nextDate).slice(0, 7) : null };
}

const monthLabel = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const spanLabel = (start, end) => start === end ? dayLabel.format(new Date(start)) : dayLabel.formatRange(new Date(start), new Date(end));
const calendarHref = (id, month) => `#team/${encodeURIComponent(id)}/cycles/calendar${month ? `?month=${encodeURIComponent(month)}` : ''}`;

export function cycleCalendarView(team, cycles, month, today, cycleState) {
  const calendar = cycleCalendarMonth(cycles, month, today);
  const label = monthLabel.format(new Date(calendar.month + '-01'));
  function control(target, text, action, description) {
    return target ? `<a class="button compact" href="${calendarHref(team.id, target)}" data-calendar-control="${action}" aria-label="${description}">${text}</a>`
      : `<span class="button compact" aria-hidden="true">${text}</span>`;
  }
  function spanItem(span, agenda = false) {
    const range = spanLabel(span.start, span.end);
    if (!span.cycle) {
      return agenda ? `<span class="cycle-calendar-gap">No cycle scheduled</span><span class="cycle-calendar-span-dates">${range}</span>`
        : `<span class="cycle-calendar-gap" aria-label="No cycle scheduled, ${range}">No cycle</span>`;
    }
    const { cycle } = span;
    const status = cycleState(cycle);
    const clipped = `${span.start > cycle.start_date ? ' cycle-continues-from' : ''}${span.end < cycle.end_date ? ' cycle-continues-through' : ''}`;
    return `<a class="cycle-calendar-event${clipped}" data-cycle-state="${status}" data-calendar-event="${escape(cycle.id)}:${span.start}" href="#cycles/${encodeURIComponent(cycle.id)}"
      aria-label="${escape(cycle.name)}, ${status}, ${range}" title="${escape(cycle.name)} · ${status} · ${range}">
      <span class="cycle-calendar-event-name">${escape(cycle.name)}</span>
      ${agenda || span.days >= 2 ? `<span class="cycle-calendar-event-status">${status}</span>` : ''}
      ${agenda ? `<span class="cycle-calendar-span-dates">${range}</span>` : ''}
    </a>`;
  }
  return `<section class="cycle-calendar-view" aria-labelledby="cycle-calendar-month">
    <header class="cycle-calendar-toolbar">
      <div><h2 id="cycle-calendar-month" tabindex="-1">${label}</h2><p>${escape(team.cycle_timezone || 'UTC')}</p></div>
      <nav class="cycle-calendar-controls" aria-label="Calendar month">
        ${control(calendar.previous, '‹', 'previous', 'Previous month')}
        ${control(calendar.today.slice(0, 7), 'Today', 'today', 'Today')}
        ${control(calendar.next, '›', 'next', 'Next month')}
      </nav>
    </header>
    ${calendar.hasCycles ? '' : '<p class="cycle-calendar-empty">No cycles scheduled this month.</p>'}
    <table class="cycle-calendar-grid" aria-labelledby="cycle-calendar-month">
      <thead><tr>${weekdayNames.map(day => `<th scope="col">${day}</th>`).join('')}</tr></thead>
      ${calendar.weeks.map(week => `<tbody>
        <tr class="cycle-calendar-days">${week.days.map(day => `<td class="${day.inMonth ? '' : 'cycle-calendar-outside'}"><time datetime="${day.date}" ${day.current ? 'aria-current="date" tabindex="-1"' : ''}>${day.day}</time></td>`).join('')}</tr>
        <tr class="cycle-calendar-events">${week.spans.map(span => `<td colspan="${span.days}" class="${span.inMonth ? '' : 'cycle-calendar-outside'}">
          ${span.inMonth ? spanItem(span) : ''}</td>`).join('')}</tr>
      </tbody>`).join('')}
    </table>
    <div class="cycle-calendar-agenda">
      ${calendar.weeks.map(week => {
        const days = week.days.filter(day => day.inMonth);
        return `<section><h3>${spanLabel(days[0].date, days.at(-1).date)}</h3><ul>
          ${week.spans.filter(span => span.inMonth).map(span => `<li>${span.current ? `<time class="cycle-calendar-agenda-today" datetime="${today}" aria-current="date" tabindex="-1">Today · ${dayLabel.format(new Date(today))}</time>` : ''}
            ${spanItem(span, true)}</li>`).join('')}
        </ul></section>`;
      }).join('')}
    </div>
  </section>`;
}

export const cycleCalendarLink = calendarHref;
