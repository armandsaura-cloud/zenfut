/** "263.400": dot thousands separator even for 4-digit numbers, so the points table lines up ("2.200", not "2200"). */
export function formatPoints(points: number): string {
  const sign = points < 0 ? '−' : '';
  return sign + String(Math.abs(Math.round(points))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
