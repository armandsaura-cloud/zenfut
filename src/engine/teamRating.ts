/**
 * Game squad rating [e6/a.E + caller float-to-int], replicated with 32-bit float maths:
 *   S = Σr ; avg = S/n ; excess = Σ_{r>avg}(r − avg) ; q = Math.round(S + excess)
 *   v = q / n ; v2 = rint(v·100)/100 (half-to-even) ; rating = trunc(v2)
 */
const f = Math.fround;

/** Java Math.round(float): floor(x + 0.5) evaluated in float. */
const javaRoundFloat = (x: number): number => Math.floor(f(x + 0.5));

/** Java Math.rint: round half to even. */
function rint(x: number): number {
  const r = Math.round(x);
  return Math.abs(x - Math.trunc(x)) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** Exact game rating with decimals (before the final truncation), or 0 for an empty squad. */
export function teamRatingExact(ratings: readonly number[]): number {
  const n = ratings.length;
  if (n === 0) return 0;
  const sum = f(ratings.reduce((s, r) => s + r, 0));
  const nf = f(n);
  const avg = f(sum / nf);
  let excess = f(0);
  for (const r of ratings) {
    const rf = f(r);
    if (rf > avg) excess = f(excess + f(rf - avg));
  }
  const q = javaRoundFloat(f(sum + excess));
  const v = f(f(q) / nf);
  const scale = f(100);
  return f(f(rint(f(v * scale))) / scale);
}

/** Squad rating shown by the game (integer). */
export function teamRating(ratings: readonly number[]): number {
  return Math.trunc(teamRatingExact(ratings));
}
