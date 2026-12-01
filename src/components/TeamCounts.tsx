import type { Lookups } from '../data/types';
import type { ChemResult } from '../engine/chemistry';
import { teamCountEntries, type TeamCountKind } from '../lib/generator/generatorView';
import { hideOnError } from '../lib/cards/assets';

const GROUPS: readonly { kind: TeamCountKind; title: string; pick: (c: ChemResult) => ReadonlyMap<number, number> }[] = [
  { kind: 'nation', title: 'Naciones', pick: (c) => c.nationCounts },
  { kind: 'league', title: 'Ligas', pick: (c) => c.leagueCounts },
  { kind: 'club', title: 'Clubes', pick: (c) => c.clubCounts },
];

const MIN_COUNT = 2;


interface Props { chem: ChemResult; lookups: Lookups }

/** Nations, leagues and clubs that appear at least twice in the squad (the ones that give chemistry). */
export function TeamCounts({ chem, lookups }: Props) {
  return (
    <div className="gen-counts">
      {GROUPS.map((g) => {
        const entries = teamCountEntries(g.pick(chem), g.kind, lookups, MIN_COUNT);
        return (
          <section key={g.kind} className="gen-count-group" aria-label={g.title}>
            <h3>{g.title}</h3>
            {entries.length === 0 ? (
              <p className="gen-muted">Ninguno repetido</p>
            ) : (
              <ul>
                {entries.map((e) => (
                  <li key={e.id} className="gen-count-chip" title={`${e.name}: ${e.count}`}>
                    <img src={e.imgSrc} alt="" loading="lazy" onError={hideOnError} />
                    <span>{e.name}</span>
                    <b>{e.count}</b>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
