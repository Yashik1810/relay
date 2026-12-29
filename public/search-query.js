export function searchTerms(query) {
  return [...query.matchAll(/(-?)(?:"([^"]*)"|([^\s"]+))/gu)].flatMap(([, minus, phrase, word]) => {
    const value = (phrase ?? word).trim().toLowerCase();
    return value ? [{ value, exclude: minus === '-' }] : [];
  });
}

export function matchesTerms(text, terms) {
  const normalized = text.toLowerCase();
  return terms.every(({ value, exclude }) => normalized.includes(value) !== exclude);
}
