import type { Player } from '../data/types';
import type { StatGains } from '../lib/evo/statGains';
import { GameNumeral } from './GameNumeral';
import './StatsPanel.css';

const MAX_STAT = 99;
const STATS = [
  { key: 'att', label: 'ATA', cls: 'att' },
  { key: 'ctl', label: 'CON', cls: 'ctl' },
  { key: 'def', label: 'DEF', cls: 'def' },
] as const;

const barPercent = (value: number) => Math.max(0, Math.min(100, (value / MAX_STAT) * 100));

interface Props {
  player: Pick<Player, 'att' | 'ctl' | 'def'>;
  /** What an evolution added to each stat: shown as a small green «+N» in its box. */
  gains?: StatGains;
  /** Stats to highlight (the ones the current ranking uses). */
  hot?: readonly string[];
}

/** Big visual game stats (ATA / CON / DEF, 0-99) for a card: large numbers over a coloured bar. */
export function StatsPanel({ player, gains, hot }: Props) {
  return (
    <dl className="mf-panel" aria-label="Estadísticas ZENFUT">
      {STATS.map(({ key, label, cls }) => {
        const gain = gains?.[key] ?? 0;
        return (
          <div key={key} className={`mf-stat mf-${cls}${hot?.includes(key) ? ' mf-hot' : ''}`}>
            <dt>{label}</dt>
            <dd><GameNumeral value={player[key]} /></dd>
            <span className="mf-bar" aria-hidden="true"><i style={{ width: `${barPercent(player[key])}%` }} /></span>
            {gain > 0 && <span className="mf-gain"><span className="sr-only">, sube </span>+{gain}</span>}
          </div>
        );
      })}
    </dl>
  );
}
