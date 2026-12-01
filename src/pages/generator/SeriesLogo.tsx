/** The cap as the game draws it: a neon-outlined slanted number with "SERIES" beside it (e.g. "70 SERIES"). */
export function SeriesLogo({ cap, size = 'row' }: { cap: number; size?: 'row' | 'hero' }) {
  return (
    <span className={`fg-series ${size}`} aria-hidden="true">
      <b>{cap}</b>
      <i>SERIES</i>
    </span>
  );
}
