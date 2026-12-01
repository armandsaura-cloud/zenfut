import type { Lookups, SbcCondition } from '../../data/types';
import type { SbcEvaluation } from '../../engine/sbcConditions';
import { conditionText } from '../../lib/sbc/sbcText';
import { hideOnError } from '../../lib/cards/assets';


interface Props {
  conditions: readonly SbcCondition[];
  lookups: Lookups;
  /** Check of the squad currently shown (null while solving or when there is no solution). */
  evaluation: SbcEvaluation | null;
  size: number;
}

/** SBC requirements in plain Spanish; with a squad selected, each line shows its value and ✓ / ✗. */
export function Requirements({ conditions, lookups, evaluation, size }: Props) {
  return (
    <section className="sbc-card panel" aria-labelledby="sbc-req-title">
      <h2 id="sbc-req-title" className="gen-h2">Requisitos</h2>
      {conditions.length === 0 ? (
        <p className="sbc-free">Entrega {size === 1 ? '1 carta repetida' : `${size} cartas repetidas`} cualesquiera: no hay más requisitos.</p>
      ) : (
        <ul className="sbc-reqs">
          {conditions.map((c, i) => {
            const text = conditionText(c, lookups);
            const res = evaluation?.results[i];
            const state = res ? (res.ok ? 'ok' : 'fail') : 'idle';
            return (
              <li key={`${c.type}-${c.attr}-${i}`} className={`sbc-req ${state}`}>
                {text.icon ? <img src={text.icon} alt="" width={20} height={20} onError={hideOnError} /> : <span className="sbc-req-dot" aria-hidden="true" />}
                <span className="sbc-req-label">{text.label}</span>
                <span className="sbc-req-target">{text.target}</span>
                {res && (
                  <span className="sbc-req-value">
                    {res.value}<i aria-hidden="true">{res.ok ? '✓' : '✗'}</i>
                    <span className="sr-only">{res.ok ? 'cumple' : 'no cumple'}</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
