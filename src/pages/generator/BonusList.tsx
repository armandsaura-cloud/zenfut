import { useMemo } from 'react';
import type { DataBundle, FatalPlantilla } from '../../data/types';
import { isTeamBonus } from '../../engine/fatal';
import { BonusArt, rarityBackgrounds } from './BonusArt';
import { bonusStats, bonusTarget } from './fatalText';

/** The week's bonuses of one plantilla, each with a visual (card type, crest, league logo, flag or team icon). */
export function BonusList({ plantilla, data }: { plantilla: FatalPlantilla; data: DataBundle }) {
  const cardBgOf = useMemo(() => rarityBackgrounds(plantilla.bonuses, data), [plantilla.bonuses, data]);
  return (
    <section className="sbc-card panel" aria-label="Bonus de la semana">
      <h2 className="gen-h2">Bonus de la semana</h2>
      {plantilla.bonuses.length === 0 ? (
        <p className="sbc-free">Esta semana esta plantilla no tiene bonus.</p>
      ) : (
        <ul className="fg-bonus-list">
          {plantilla.bonuses.map((b, i) => (
            // The list is fixed for a plantilla (two identical rows are allowed), so the index is a stable key.
            <li key={i} className={isTeamBonus(b) ? 'team' : 'elem'}>
              <BonusArt bonus={b} data={data} cardBgOf={cardBgOf} />
              <span className="fg-bonus-text">
                <span className="fg-bonus-target">{isTeamBonus(b) ? `${bonusTarget(b, data.lookups)} → a las 11` : `Cartas de ${bonusTarget(b, data.lookups)}`}</span>
                <span className="fg-bonus-stats">{bonusStats(b)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
