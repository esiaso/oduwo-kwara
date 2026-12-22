/** Splits a name into comparable words: lower case, without accents or titles. */
function words(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f']/g, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 1 && !['mr', 'mrs', 'ms', 'dr', 'prof', 'rev'].includes(word));
}

/** True for equal words, and for longer words one letter apart ("Achieng" and "Achieing"). */
function alike(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < short.length && short[i] === long[i]) i += 1;
  return short.length === long.length ? short.slice(i + 1) === long.slice(i + 1) : short.slice(i) === long.slice(i + 1);
}

/** The share of the shorter name found in the longer one, in any order. */
export function nameOverlap(a: string, b: string): { share: number; matched: number } {
  const left = words(a);
  const right = words(b);
  const shorter = Math.min(left.length, right.length);
  if (shorter === 0) return { share: 0, matched: 0 };
  const remaining = [...right];
  let matched = 0;
  for (const word of left) {
    const index = remaining.findIndex((other) => alike(word, other));
    if (index === -1) continue;
    remaining.splice(index, 1);
    matched += 1;
  }
  return { share: matched / shorter, matched };
}
