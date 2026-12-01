import { Card } from '../../components/Card';
import { StatsPanel } from '../../components/StatsPanel';
import type { DataBundle, Player } from '../../data/types';
import { evoIconUrl } from '../../lib/cards/assets';
import { levelLines, requirementChips } from '../../lib/evo/evoBox';
import { eligibleLabel, eliteSummary, pointsLabel } from '../../lib/evo/evoTiles';
import type { EvoEntry, EvolvedPair } from '../../lib/evo/evoView';

const TILE_CARD_WIDTH = 184;

interface Props {
  entry: EvoEntry;
  /** Eligible cards of a standard evo (elite evos are a single fixed card). */
  eligibleCount: number;
  /** Best card of the evo before and after it (standard evos with at least one eligible card). */
  pair: EvolvedPair | undefined;
  data: DataBundle;
  onOpen: (key: string) => void;
}

/** The card the box shows (the evo's final card) with the card it starts from. */
function finalPair(entry: EvoEntry, pair: EvolvedPair | undefined, data: DataBundle): { base: Player | null; final: Player | null } {
  if (entry.kind === 'elite') return eliteSummary(entry, data.byId);
  return { base: pair?.base ?? null, final: pair?.evolved ?? null };
}

function Stage({ entry, eligibleCount, pair, data }: { entry: EvoEntry; eligibleCount: number; pair: EvolvedPair | undefined; data: DataBundle }) {
  const { base, final } = finalPair(entry, pair, data);
  if (!final) {
    return (
      <div className="evo-box-stage empty">
        <p className="evo-box-none">{entry.kind === 'elite' ? 'Cartas no disponibles en los datos actuales' : 'Ninguna carta puede hacer esta evolución ahora'}</p>
      </div>
    );
  }
  return (
    <>
      <div className="evo-box-stage">
        <Card player={final} style={data.cardStyles[final.cardBg]} width={TILE_CARD_WIDTH} interactive={false} />
      </div>
      <p className="evo-box-change" title="Carta base y carta final de la evolución">
        <span className="evo-box-from">{base?.name ?? final.name}</span>
        <b>{base?.rating ?? '?'} <i aria-hidden="true">→</i> <em>{final.rating}</em></b>
      </p>
      <StatsPanel player={final} />
      {entry.kind === 'standard' && <p className="evo-box-count">{eligibleLabel(eligibleCount)}</p>}
    </>
  );
}

/** One evolution as a big box: name and points, its final card with ATA / CON / DEF, requirements and upgrades per level. */
export function EvoTile({ entry, eligibleCount, pair, data, onOpen }: Props) {
  const reqs = requirementChips(entry, data.lookups, data.byId);
  const levels = levelLines(entry, data.byId);
  return (
    <div className={`evo-tile evo-box ${entry.kind}`}>
      <button type="button" className="evo-box-hit" aria-label={`${entry.name}, ${pointsLabel(entry)}. Ver detalles`} onClick={() => onOpen(entry.key)} />
      <header className="evo-tile-head">
        {entry.fullChem && (
          <img className="evo-tile-icon" src={evoIconUrl('evos_list_spcial_chem')} alt="" width={20} height={20} onError={(e) => { e.currentTarget.hidden = true; }} />
        )}
        <h3 className="evo-tile-name">{entry.name}</h3>
        <span className="evo-tile-pts">{pointsLabel(entry)}</span>
      </header>
      <Stage entry={entry} eligibleCount={eligibleCount} pair={pair} data={data} />
      {reqs.length > 0 && (
        <section className="evo-box-sec" aria-label="Requisitos">
          <h4 className="evo-box-h">Requisitos</h4>
          <ul className="evo-box-chips">
            {reqs.map((r) => (
              <li key={`${r.label}-${r.value}`}><span>{r.label}</span> <b>{r.value}</b></li>
            ))}
          </ul>
        </section>
      )}
      {levels.length > 0 && (
        <section className="evo-box-sec" aria-label="Mejoras por nivel">
          <h4 className="evo-box-h">Mejoras por nivel</h4>
          <ol className="evo-box-levels">
            {levels.map((l) => (
              <li key={l.level}>
                <span className="evo-box-lv"><span className="sr-only">Nivel </span>{l.level}</span>
                <span className="evo-box-parts">{l.parts.join(' · ')}</span>
                <span className="evo-box-lpts">{l.points}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
