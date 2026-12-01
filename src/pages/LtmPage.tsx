import { useMemo } from 'react';
import type { DataBundle } from '../data/types';
import { ltmDataProblems } from '../engine/ltm';
import type { LtmRatings } from '../lib/cards/ltmRatings';
import { LtmCardPanel } from './ltm/LtmCardPanel';
import { LtmCostTable } from './ltm/LtmCostTable';
import { usePlayerSheet } from './players/usePlayerSheet';
import '../styles/generator.css';
import '../styles/generatorResults.css';
import '../styles/evos.css';
import '../styles/ltm.css';
import '../styles/evoBoxes.css';

interface Props {
  data: DataBundle;
  /** Shared with the rest of the app and saved between sessions (see useLtmRatings). */
  ratings: LtmRatings;
  onRating: (cardId: string, rating: number) => void;
}

/** Apartado 4: the 3 LTM cards with −/+ on their rating and the game's points table. */
export function LtmPage({ data, ratings, onRating }: Props) {
  const { ltm, byId } = data;
  const sheet = usePlayerSheet(data);
  const problems = useMemo(() => ltmDataProblems(ltm, byId), [ltm, byId]);
  // Cards with incomplete data are left out (and listed in the warning) instead of showing wrong stats or costs.
  const usable = useMemo(
    () => ({ ...ltm, cards: ltm.cards.filter((c) => ltmDataProblems({ ...ltm, cards: [c] }, byId).length === 0) }),
    [ltm, byId],
  );
  return (
    <section className="ltm-page">
      <header className="gen-head reveal">
        <h1 className="page-title">Cartas LTM</h1>
        <p className="gen-sub">Sube o baja la media de cada carta: stats FC, Ataque / Control / Defensa y puntos al momento. Las medias se guardan aunque cierres la app.</p>
      </header>

      {problems.length > 0 && (
        <div className="gen-warning panel" role="alert">
          <h2 className="gen-h2">Datos LTM incompletos</h2>
          {problems.map((p) => <p key={p}>{p}</p>)}
        </div>
      )}

      <div className="ltm-grid reveal" {...sheet.bind}>
        {usable.cards.map((c) => {
          const base = byId.get(c.id)!;
          return (
            <LtmCardPanel
              key={c.id}
              card={c}
              base={base}
              rating={ratings[c.id] ?? c.startRating}
              costToNext={ltm.costToNext}
              style={data.cardStyles[base.cardBg]}
              onRating={onRating}
              onOpen={sheet.open}
            />
          );
        })}
      </div>
      <p className="evo-note reveal">
        En la media inicial se muestra la carta original del juego; desde la primera subida, todas las stats salen de la tabla oficial de cada
        carta (como hace el juego).
      </p>

      {usable.cards.length > 0 && <LtmCostTable data={usable} ratings={ratings} onRating={onRating} />}
      {sheet.sheet}
    </section>
  );
}
