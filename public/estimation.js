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
