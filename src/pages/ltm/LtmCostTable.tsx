import { useMemo } from 'react';
import type { LtmData } from '../../data/types';
import { costTable } from '../../engine/ltm';
import { formatPoints } from '../../lib/cards/ltmView';

interface Props {
  data: LtmData;
  /** Current rating per LTM card id (highlighted in its column). */
  ratings: Readonly<Record<string, number>>;
  onRating: (cardId: string, rating: number) => void;
}

/** The game's points table: cost of each +1 OVR and each card's running total (click a total to jump there). */
export function LtmCostTable({ data, ratings, onRating }: Props) {
  const rows = useMemo(() => costTable(data), [data]);
  return (
    <section className="ltm-table-panel panel reveal" aria-labelledby="ltm-table-title">
      <h2 id="ltm-table-title" className="gen-h2">Puntos por cada punto de media</h2>
      <p className="evo-note">
        Coste de cada subida y <b>acumulado</b> desde la media inicial de cada carta. Pulsa un acumulado para poner la carta en esa media.
        En gris, subidas que el juego tiene definidas pero que ninguna de estas cartas usa.
      </p>
      <div className="ltm-table-scroll">
        <table className="ltm-table" aria-labelledby="ltm-table-title">
          <thead>
            <tr>
              <th scope="col">Subida</th>
              <th scope="col">Puntos</th>
              {data.cards.map((c) => <th key={c.id} scope="col">{c.name}<small>acumulado</small></th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.from} className={row.cumulative.every((v) => v === null) ? 'off' : undefined}>
                <th scope="row">{row.from} → {row.to}</th>
                <td className="ltm-step-cost">{formatPoints(row.cost)}</td>
                {row.cumulative.map((total, i) => {
                  const c = data.cards[i];
                  if (total === null) return <td key={c.id} className="ltm-na">—</td>;
                  const on = ratings[c.id] === row.to;
                  return (
                    <td key={c.id} className={on ? 'on' : undefined}>
                      <button
                        type="button"
                        aria-pressed={on}
                        aria-label={`${c.name} a media ${row.to}: ${formatPoints(total)} puntos`}
                        onClick={() => onRating(c.id, row.to)}
                      >
                        {formatPoints(total)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
