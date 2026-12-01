import type { WinStats } from '../../engine/fatal';
import { formatPct } from '../../lib/generator/generatorView';

interface Props { stats: WinStats }

/** Stacked win / draw / loss bar. */
export function StatsBar({ stats }: Props) {
  const label = `${formatPct(stats.win)} victorias, ${formatPct(stats.draw)} empates, ${formatPct(stats.loss)} derrotas`;
  return (
    <div className="gen-wdl" role="img" aria-label={label}>
      <span className="win" style={{ flexGrow: stats.win }} />
      <span className="draw" style={{ flexGrow: stats.draw }} />
      <span className="loss" style={{ flexGrow: stats.loss }} />
    </div>
  );
}
