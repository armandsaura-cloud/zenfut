import { newBonusDraft, type BonusDraft } from '../../lib/generator/generatorForm';
import type { FilterOptions } from '../players/filterOptions';
import { BonusRow } from './BonusRow';

interface Props {
  bonuses: readonly BonusDraft[];
  options: FilterOptions;
  onChange: (next: readonly BonusDraft[]) => void;
}

/** List of combinable bonuses added by the user (per nation / league / club, or per number of different ones). */
export function BonusEditor({ bonuses, options, onChange }: Props) {
  const replace = (next: BonusDraft) => onChange(bonuses.map((b) => (b.key === next.key ? next : b)));
  const remove = (key: number) => onChange(bonuses.filter((b) => b.key !== key));
  const add = () => onChange([...bonuses, newBonusDraft(bonuses)]);

  return (
    <div className="gen-field">
      <div className="gen-label-row">
        <div className="gen-label" id="gen-bonus-label">Bonuses</div>
        <button type="button" className="gen-add" onClick={add}>
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5h7M5 1.5v7" /></svg>
          Añadir bonus
        </button>
      </div>
      {bonuses.length === 0 ? (
        <p className="gen-help">
          Sin bonuses. Suman Ataque, Control o Defensa (−5 a +10) a las cartas de una nación, liga, club o tipo de carta,
          o a las 11 si la plantilla tiene un mínimo o un máximo de tipos de carta, naciones, ligas o clubes distintos.
        </p>
      ) : (
        <ul className="gen-bonus-list" aria-labelledby="gen-bonus-label">
          {bonuses.map((b, i) => (
            <BonusRow key={b.key} draft={b} index={i + 1} options={options} onChange={replace} onRemove={remove} />
          ))}
        </ul>
      )}
    </div>
  );
}
