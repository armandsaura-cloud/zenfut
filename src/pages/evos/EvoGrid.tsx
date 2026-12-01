import type { DataBundle } from '../../data/types';
import type { EvoEntry, EvolvedPair } from '../../lib/evo/evoView';
import { EvoTile } from './EvoTile';

interface Props {
  entries: readonly EvoEntry[];
  /** Eligible cards per evo key. */
  eligibleCount: ReadonlyMap<string, number>;
  /** Card shown on each standard tile, per evo key (missing when no card can do the evo). */
  representative: ReadonlyMap<string, EvolvedPair>;
  data: DataBundle;
  emptyText: string;
  onOpen: (key: string) => void;
}

/** Responsive grid of evolution boxes. */
export function EvoGrid({ entries, eligibleCount, representative, data, emptyText, onOpen }: Props) {
  if (entries.length === 0) return <p className="evo-empty panel">{emptyText}</p>;
  return (
    <ul className="evo-bgrid">
      {entries.map((e) => (
        <li key={e.key}><EvoTile entry={e} eligibleCount={eligibleCount.get(e.key) ?? 0} pair={representative.get(e.key)} data={data} onOpen={onOpen} /></li>
      ))}
    </ul>
  );
}
