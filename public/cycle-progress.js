import { escape } from './accounts.js';

const dayMs = 86_400_000;
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const observationLabel = point => point.delayed ? 'Late final' : point.closed ? 'Final' : point.live ? 'Live' : '';
const series = [
  { id: 'planned', label: 'Planned', color: '--cycle-progress-planned', dash: [] },
  { id: 'completed', label: 'Completed', color: '--cycle-progress-completed', dash: [6, 3] },
  { id: 'open', label: 'Open', color: '--cycle-progress-open', dash: [2, 3] },
  { id: 'forecast', label: 'Forecast total', color: '--cycle-progress-forecast', dash: [9, 4, 2, 4] },
];

export function cycleProgressWindow(trend, days) {
  if (!days || !trend.length) return trend;
  const first = Date.parse(trend.at(-1).day) - (days - 1) * dayMs;
  return trend.filter(point => Date.parse(point.day) >= first);
}

export function cycleProgressPositions(points) {
  const first = Date.parse(points[0]?.day);
  const span = Date.parse(points.at(-1)?.day) - first;
  return points.map((point, index) => {
    const time = Date.parse(point.day);
    return { offset: span ? (time - first) / span : 0.5,
      connected: index > 0 && time - Date.parse(points[index - 1].day) === dayMs };
  });
}

export function cycleProgressView(report) {
  const { trend, cycle } = report;
  if (!trend.length) return '<p>No progress history was recorded for this cycle.</p>';
  const choices = series.filter(item => item.id !== 'forecast' || report.forecast !== null);
  return `<div class="cycle-progress" data-cycle-progress>
    <div class="cycle-progress-controls">
      <fieldset><legend class="visually-hidden">Chart series</legend>
      ${choices.map(item => `<label class="cycle-progress-series" data-progress-series="${item.id}">
        <input type="checkbox" name="${item.id}" data-progress-focus="${item.id}" ${item.id === 'forecast' ? '' : 'checked'}>${item.label}</label>`).join('')}</fieldset>
      <label class="cycle-progress-window">Date range<select data-progress-focus="window" name="window">
        <option value="0">All recorded dates</option><option value="14">Last 14 days</option><option value="7">Last 7 days</option>
      </select></label>
    </div>
    <canvas class="cycle-progress-canvas" aria-hidden="true"></canvas>
    <label class="cycle-progress-scrubber">Recorded date <input type="range" name="date" data-progress-focus="date" min="0" step="1" aria-describedby="cycle-progress-description"></label>
    <div class="cycle-progress-readout"><h4 data-progress-date></h4><dl>
      ${series.slice(0, 3).map(item => `<div><dt>${item.label}</dt><dd data-progress-value="${item.id}"></dd></div>`).join('')}
      <div><dt>Scope change</dt><dd data-progress-value="change"></dd></div>
      ${report.forecast === null ? '' : `<div><dt>Forecast total</dt><dd>${number.format(report.forecast)}</dd></div>`}
    </dl></div>
    <p id="cycle-progress-description">Use the arrow keys to inspect recorded dates. Gaps show days without an observation.</p>
    <details class="cycle-progress-table"><summary data-progress-focus="table">View data table</summary>
      <div class="cycle-report-table"><table><thead><tr><th scope="col">Cycle date</th><th scope="col">Planned</th><th scope="col">Completed</th><th scope="col">Open</th><th scope="col">Scope change</th></tr></thead>
      <tbody>${trend.map((point, index) => {
        const change = index ? point.planned - trend[index - 1].planned : null;
        const label = observationLabel(point);
        return `<tr><th scope="row">${point.day}${label ? ` · ${label}` : ''}${point.timezone === cycle.timezone ? '' : ` (${escape(point.timezone)})`}</th>
          <td>${number.format(point.planned)}</td><td>${number.format(point.completed)}</td><td>${number.format(point.open)}</td>
          <td>${changeText(change)}</td></tr>`;
      }).join('')}</tbody></table></div>
    </details>
  </div>`;
}

function changeText(value) {
  if (value === null) return '—';
  return (value > 0 ? '+' : '') + number.format(value);
}

const controllers = new WeakMap();

export function disconnectCycleProgress(root) {
  if (root) controllers.get(root)?.disconnect();
}

export function connectCycleProgress(root, report, state) {
  if (!root || !report.trend.length) return;
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const slider = root.querySelector('[name=date]');
  const windowSelect = root.querySelector('[name=window]');
  const table = root.querySelector('details');
  const toggles = [...root.querySelectorAll('input[type=checkbox]')];
  const title = root.querySelector('[data-progress-date]');
  const values = new Map([...root.querySelectorAll('[data-progress-value]')].map(element => [element.dataset.progressValue, element]));
  const previous = new Map(report.trend.map((point, index) => [point.day, report.trend[index - 1]]));
  let points = [];
  let positions = [];
  let selected = 0;
  let hover = null;
  let inset = 36;
  let plotWidth = 1;
  windowSelect.value = String(state.days || 0);
  table.open = state.table || false;
  for (const toggle of toggles) toggle.checked = state.series ? state.series.includes(toggle.name) : toggle.name !== 'forecast';

  function draw() {
    if (!ctx || !canvas.clientWidth || !canvas.clientHeight) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.scale(ratio, ratio);
    const style = getComputedStyle(root);
    const color = name => style.getPropertyValue(name).trim();
    const shown = series.filter(item => toggles.some(toggle => toggle.name === item.id && toggle.checked));
    const peak = points.reduce((highest, point) => Math.max(highest, ...shown.map(item =>
      item.id === 'forecast' ? report.forecast : point[item.id])), 1);
    const step = Math.max(1, Math.ceil(peak / 4));
    const maximum = step * 4;
    const top = 10;
    const bottom = height - 29;
    ctx.font = '11px system-ui, sans-serif';
    inset = Math.ceil(ctx.measureText(number.format(maximum)).width) + 12;
    plotWidth = Math.max(1, width - inset - 13);
    const x = index => inset + positions[index].offset * plotWidth;
    const y = value => bottom - value / maximum * (bottom - top);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let tick = 0; tick <= 4; tick++) {
      const level = tick * step;
      const line = y(level);
      ctx.strokeStyle = color('--divider');
      ctx.beginPath();
      ctx.moveTo(inset, line);
      ctx.lineTo(inset + plotWidth, line);
      ctx.stroke();
      ctx.fillStyle = color('--muted');
      ctx.fillText(number.format(level), inset - 6, line);
    }
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.fillText(date.format(new Date(points[0].day)), inset, height - 3);
    if (points.length > 1) {
      ctx.textAlign = 'right';
      ctx.fillText(date.format(new Date(points.at(-1).day)), inset + plotWidth, height - 3);
    }
    const active = hover ?? selected;
    ctx.strokeStyle = color('--muted');
    ctx.beginPath();
    ctx.moveTo(x(active), top);
    ctx.lineTo(x(active), bottom);
    ctx.stroke();
    for (const item of shown) {
      ctx.strokeStyle = ctx.fillStyle = color(item.color);
      ctx.lineWidth = 1.8;
      ctx.setLineDash(item.dash);
      ctx.beginPath();
      if (item.id === 'forecast') {
        ctx.moveTo(inset, y(report.forecast));
        ctx.lineTo(inset + plotWidth, y(report.forecast));
      } else {
        points.forEach((point, index) => {
          if (positions[index].connected) ctx.lineTo(x(index), y(point[item.id]));
          else ctx.moveTo(x(index), y(point[item.id]));
        });
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (item.id !== 'forecast') {
        for (let index = 0; index < points.length; index++) {
          ctx.beginPath();
          ctx.arc(x(index), y(points[index][item.id]), index === active ? 4 : 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function readout(index) {
    const point = points[index];
    const prior = previous.get(point.day);
    const label = observationLabel(point);
    title.textContent = point.day + (label ? ` · ${label}` : '');
    for (const item of series.slice(0, 3)) values.get(item.id).textContent = number.format(point[item.id]);
    values.get('change').textContent = changeText(prior ? point.planned - prior.planned : null);
    draw();
  }

  function select(index) {
    selected = index;
    hover = null;
    const point = points[index];
    state.day = index === points.length - 1 ? null : point.day;
    slider.value = index;
    const label = observationLabel(point);
    slider.setAttribute('aria-valuetext', `${point.day}${label ? ', ' + label.toLowerCase() : ''}, ${point.planned} planned, ${point.completed} completed, ${point.open} open`);
    readout(index);
  }

  function setWindow() {
    state.days = Number(windowSelect.value);
    points = cycleProgressWindow(report.trend, state.days);
    positions = cycleProgressPositions(points);
    const index = points.findIndex(point => point.day === state.day);
    slider.max = points.length - 1;
    slider.disabled = points.length < 2;
    select(index === -1 ? points.length - 1 : index);
  }

  function nearest(event) {
    const relative = (event.clientX - canvas.getBoundingClientRect().left - inset) / plotWidth;
    return positions.reduce((closest, point, index) => Math.abs(point.offset - relative) < Math.abs(positions[closest].offset - relative) ? index : closest, 0);
  }

  slider.addEventListener('input', () => select(Number(slider.value)));
  windowSelect.addEventListener('change', setWindow);
  root.addEventListener('cycle-progress-theme', draw);
  table.addEventListener('toggle', () => { state.table = table.open; });
  for (const toggle of toggles) toggle.addEventListener('change', () => {
    state.series = toggles.filter(item => item.checked).map(item => item.name);
    draw();
  });
  canvas.addEventListener('click', event => select(nearest(event)));
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    const index = nearest(event);
    if (hover === index) return;
    hover = index;
    readout(index);
  });
  canvas.addEventListener('pointerleave', () => {
    hover = null;
    readout(selected);
  });
  setWindow();
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  controllers.set(root, observer);
}
