import type { DataBundle, Player } from '../../data/types';
import { asksForKeepers, eliteStages, hasStatRequirement, totalPoints } from '../../engine/evolutions';
import { evoIconUrl } from '../../lib/cards/assets';
import { conditionText, MODE_OF, requirementText } from '../../lib/evo/evoText';
import type { EvoEntry } from '../../lib/evo/evoView';
import { RewardList } from '../sbcs/RewardList';

interface Props { entry: EvoEntry; card: Player | null; data: DataBundle }

export function EvoRequirements({ entry, data }: { entry: EvoEntry; data: DataBundle }) {
  const std = entry.standard;
  const base = entry.elite ? eliteStages(entry.elite, data.byId)[0] : null;
  return (
    <section className="sbc-card panel" aria-labelledby="evo-req-title">
      <h2 id="evo-req-title" className="gen-h2">Requisitos</h2>
      {base && <p className="evo-note">Solo puede hacerla una carta concreta: <b>{base.name} {base.rating}</b>.</p>}
      {std && (
        <ul className="sbc-reqs">
          {std.requirements.map((r) => {
            const t = requirementText(r, data.lookups);
            return (
              <li key={`${r.type}-${r.value}`} className="sbc-req evo-req">
                <span className="sbc-req-dot" aria-hidden="true" />
                <span className="sbc-req-label">{t.label}</span>
                <span className="sbc-req-target">{t.value}</span>
              </li>
            );
          })}
        </ul>
      )}
      {std && hasStatRequirement(std) && !asksForKeepers(std) && <p className="evo-note">Como pide una stat, el juego no admite porteros.</p>}
      {std?.requirements.some((r) => r.type === 'position') && <p className="evo-note">Cuenta solo la posición principal de la carta.</p>}
    </section>
  );
}

export function EvoUpgrades({ entry, data }: { entry: EvoEntry; data: DataBundle }) {
  const stages = entry.elite ? eliteStages(entry.elite, data.byId) : [];
  return (
    <section className="sbc-card panel" aria-labelledby="evo-up-title">
      <h2 id="evo-up-title" className="gen-h2">Mejoras por nivel <small>· {totalPoints(entry.points)} pts en total</small></h2>
      <table className="evo-up-table" aria-labelledby="evo-up-title">
        <thead>
          <tr>
            <th scope="col">Nivel</th><th scope="col">Puntos</th>
            {entry.standard ? (
              <>
                <th scope="col">Media + FC<span className="sr-only"> (media y las 6 stats FC)</span></th>
                <th scope="col">ATA</th><th scope="col">CON</th><th scope="col">DEF</th>
              </>
            ) : <th scope="col">Carta</th>}
          </tr>
        </thead>
        <tbody>
          {entry.points.map((pts, i) => (
            <tr key={i}>
              <th scope="row"><span className="sr-only">Nivel </span>{i + 1}</th>
              <td>{pts}</td>
              {entry.standard
                ? (entry.standard.upgrades[i] ?? []).map((v, j) => <td key={j} className="up">+{v}</td>)
                : <td>{stages[i + 1] ? `${stages[i + 1].name} ${stages[i + 1].rating}` : '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {entry.standard && <p className="evo-note">Las mejoras se acumulan nivel a nivel; ninguna stat pasa de 99.</p>}
    </section>
  );
}

export function EvoHowToEarn({ entry, card, data }: Props) {
  return (
    <section className="sbc-card panel" aria-labelledby="evo-earn-title">
      <h2 id="evo-earn-title" className="gen-h2">Cómo ganar puntos</h2>
      <ul className="evo-earn">
        {entry.conditions.map((c, i) => {
          const mode = MODE_OF[c.category];
          return (
            <li key={i}>
              {mode && <img src={evoIconUrl(mode.icon)} alt="" width={28} height={28} />}
              <span className="evo-earn-text">
                <span className="evo-earn-mode">{mode?.label ?? c.category}</span>
                {conditionText(c, data.lookups, card)}
              </span>
              <b className="evo-earn-pts">+{c.points}</b>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Side column: requirements, upgrades per level with their point cost, and rewards. */
export function EvoInfo({ entry, data }: { entry: EvoEntry; data: DataBundle }) {
  return (
    <div className="evo-info">
      <EvoRequirements entry={entry} data={data} />
      <EvoUpgrades entry={entry} data={data} />
      <RewardList title="Recompensas al completarla" rewards={entry.rewards} data={data} />
    </div>
  );
}
