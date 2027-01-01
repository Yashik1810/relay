export const estimateScales = {
  fibonacci: { name: 'Fibonacci', points: [1, 2, 3, 5, 8, 13, 21] },
  exponential: { name: 'Exponential', points: [1, 2, 4, 8, 16, 32, 64] },
  sequential: { name: 'Sequential', points: [1, 2, 3, 4, 5, 6, 7] },
  sizes: { name: 'T-shirt sizes', points: [1, 2, 3, 5, 8, 13, 21], labels: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'] },
};

export function estimateOptions(settings) {
  if (!settings?.estimate_enabled) return [];
  const scale = estimateScales[settings.estimate_scale];
  const values = scale.points.slice(0, settings.estimate_extended ? 7 : 5).map((id, index) => ({ id, name: scale.labels?.[index] ?? String(id) }));
  return settings.estimate_allow_zero ? [{ id: 0, name: '0' }, ...values] : values;
}

export function effortPoints(estimate, settings) {
  if (!settings?.estimate_enabled) return 1;
  return estimate ?? (settings.estimate_include_unestimated ? 1 : 0);
}

export function pointsScaleKey(settings) {
  return settings?.estimate_enabled ? JSON.stringify([settings.estimate_scale, Number(settings.estimate_include_unestimated)]) : null;
}

export function comparableCycles(cycle, history, unit, scaleKey) {
  const duration = work => Date.parse(work.end_date) - Date.parse(work.start_date);
  return history.filter(prior => prior.team_id === cycle.team_id && prior.end_date < cycle.start_date
    && duration(prior) === duration(cycle)
    && (unit === 'issues' || scaleKey && prior.pointsKey === scaleKey))
    .sort((a, b) => b.end_date.localeCompare(a.end_date)).slice(0, 3);
}

export function averageCompleted(sample, unit) {
  if (!sample.length) return null;
  return Math.round(10 * sample.reduce((sum, prior) => sum + prior[unit].completed, 0) / sample.length) / 10;
}
