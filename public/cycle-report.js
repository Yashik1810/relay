import { escape } from './accounts.js';
import { insightPath } from './insights.js';
import { cycleProgressView } from './cycle-progress.js';

export const cycleCapacityLink = (team, id) => `${insightPath(team)}?${new URLSearchParams({ capacity: id || 'current' })}`;

function availabilitySection(cycle, availability) {
  const hours = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
  const display = minutes => minutes == null ? '—' : hours.format(minutes / 60);
  return `<section class="cycle-report-section" aria-labelledby="cycle-availability-title"><h3 id="cycle-availability-title" tabindex="-1">Working availability</h3>
    <p>${availability.configured ? `${display(availability.availableMinutes)} available hours across ${availability.configured} of ${availability.people.length} current team members.`
      : 'No availability plans have been set.'} Hours reflect planned working days and days off for this cycle.</p>
    ${availability.people.length ? `<div class="cycle-report-table"><table><thead><tr><th scope="col">Member</th><th scope="col">Scheduled</th>
      <th scope="col">Time off</th><th scope="col">Available</th><th scope="col">Plan</th></tr></thead><tbody>
      ${availability.people.map(person => `<tr><th scope="row">${escape(person.name)}</th><td>${display(person.scheduledMinutes)}</td>
        <td>${display(person.unavailableMinutes)}</td><td>${display(person.availableMinutes)}</td><td>${person.canEdit
          ? `<button type="button" class="button compact" data-action="edit-cycle-availability" data-cycle="${escape(cycle.id)}"
            data-person="${escape(JSON.stringify(person))}" aria-label="${person.version ? 'Edit' : 'Set'} availability for ${escape(person.name)}">${person.version ? 'Edit' : 'Set'}</button>`
          : person.version ? 'Set' : 'Not set'}</td></tr>`).join('')}
    </tbody></table></div>` : '<p>Add team members to plan their availability.</p>'}
  </section>`;
}

export function cycleCapacityPage(cycles, selected, unit, teamName, teamId) {
  if (!cycles.length) return '<section class="insights-page"><h2>Cycle capacity</h2><p class="insights-empty">No cycles in this scope.</p></section>';
  return `<section class="insights-page" aria-label="Cycle capacity">
    <form id="cycle-capacity-filters" class="insights-filters">
      <label class="form-field">Cycle<select name="capacity">${cycles.map(cycle => `<option value="${escape(cycle.id)}" ${cycle.id === selected ? 'selected' : ''}>
        ${escape(cycle.name)}${teamId ? '' : ` · ${escape(teamName(cycle.team_id))}`}${cycle.archived_at ? ' · Archived' : ''} (${cycle.start_date})</option>`).join('')}</select></label>
      <label class="form-field">Unit<select name="unit">
        <option value="">Team default</option><option value="issues" ${unit === 'issues' ? 'selected' : ''}>Issues</option>
        <option value="points" ${unit === 'points' ? 'selected' : ''}>Estimate points</option>
      </select></label>
      <button type="submit" class="button primary">Run report</button>
    </form>
    <div id="cycle-capacity-results" aria-busy="true"><p class="loading" role="status">Loading cycle capacity…</p></div>
  </section>`;
}

export function cycleCapacityResults(report) {
  const { cycle, totals, forecast, people } = report;
  const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const number = value => value == null ? '—' : format.format(value);
  const unit = report.unit === 'points' ? 'Estimate points' : 'Issues';
  const csv = new URLSearchParams({ cycle: cycle.id, unit: report.unit });
  return `<header class="insights-summary">
      <div><h2 id="insights-title" tabindex="-1">${escape(cycle.name)} capacity</h2><p>${cycle.start_date} through ${cycle.end_date} (${escape(cycle.timezone)}) · ${unit}</p></div>
      <div class="insights-actions"><a class="button compact" href="#cycles/${encodeURIComponent(cycle.id)}">Open cycle</a>
        <a class="button compact" href="/api/insights/capacity/export?${escape(csv.toString())}" download>Export CSV</a></div>
    </header>
    <div class="cycle-report-summary">
      <dl>${[['Planned', totals?.planned], ['Completed', totals?.completed], ['Open', totals?.open], ['Forecast', forecast]]
        .map(([label, value]) => `<div><dt>${label}</dt><dd>${number(value)}</dd></div>`).join('')}</dl>
      ${totals ? '' : `<p>${report.unit === 'points' ? 'Estimate points are unavailable for this cycle.' : 'No final totals were recorded for this cycle.'}</p>`}
      ${report.recordedAt ? `<p>Recorded <time datetime="${escape(report.recordedAt)}">${escape(new Date(report.recordedAt).toLocaleString())}</time></p>` : ''}
      ${report.delayedFinal ? '<p>The final totals were recorded late and are excluded from forecasts. Days without a snapshot remain blank.</p>' : ''}
      <p>${forecast === null ? 'The forecast needs a recorded prior cycle of the same length and unit.' : `Forecast uses the average completed work from ${report.sample.length} comparable ${report.sample.length === 1 ? 'cycle' : 'cycles'}.`}</p>
      ${report.carryover ? `<p>${number(report.carryover.issues)} ${report.carryover.issues === 1 ? 'issue carried' : 'issues carried'} to the <a class="text-button" href="#cycles/${encodeURIComponent(report.carryover.into)}">next cycle</a>.</p>` : ''}
    </div>
    ${availabilitySection(cycle, report.availability)}
    ${people.length ? `<section class="cycle-report-section" aria-labelledby="cycle-capacity-assignees"><h3 id="cycle-capacity-assignees">By assignee</h3>
      <div class="cycle-report-table"><table><thead><tr><th scope="col">Assignee</th><th scope="col">Planned</th><th scope="col">Completed</th>
        <th scope="col">Open</th><th scope="col">Forecast</th></tr></thead>
      <tbody>${people.map(person => `<tr><th scope="row">${escape(person.name)}</th><td>${number(person.planned)}</td><td>${number(person.completed)}</td>
        <td>${number(person.open)}</td><td>${number(person.forecast)}</td></tr>`).join('')}</tbody></table></div>
      ${report.detailedSampleCount ? `<p>Assignee forecasts use ${report.detailedSampleCount} ${report.detailedSampleCount === 1 ? 'cycle with' : 'cycles with'} recorded assignments. Each average includes cycles with zero completed work for that assignee.</p>` : ''}
    </section>` : ''}
    <section class="cycle-report-section" aria-labelledby="cycle-progress-title"><h3 id="cycle-progress-title">Progress history</h3>
      ${cycleProgressView(report)}
    </section>
    ${report.sample.length ? `<section class="cycle-report-section" aria-labelledby="cycle-forecast-sample"><h3 id="cycle-forecast-sample">Forecast sample</h3>
      <div class="cycle-report-table"><table><thead><tr><th scope="col">Cycle</th><th scope="col">End date</th><th scope="col">Completed</th></tr></thead>
      <tbody>${report.sample.map(item => `<tr><th scope="row"><a href="${cycleCapacityLink(cycle.team_id, item.id)}">${escape(item.name)}</a></th>
        <td>${item.end}</td><td>${number(item.completed)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
}
