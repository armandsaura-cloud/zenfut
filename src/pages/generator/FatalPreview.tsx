import type { MouseEvent } from 'react';
import { Pitch } from '../../components/Pitch';
import { PointsNumeral } from '../../components/PointsNumeral';
import type { DataBundle, FatalPlantilla } from '../../data/types';
import { MAX_TEAM_CHEM } from '../../engine/chemistry';
import type { FatalMode } from '../../engine/fatal';
import type { GeneratorResult } from '../../engine/optimizer';
import { AURORA_SOURCE_ATTR } from '../../lib/motion/auroraTransition';
import { bestCard } from '../../lib/fatal/fatalTiles';
import { formatPct } from '../../lib/generator/generatorView';
import { capLabel } from './fatalText';
import { GeneratingTile } from './GeneratingTile';
import { SeriesLogo } from './SeriesLogo';
import '../../styles/fatalPreview.css';

interface Props {
  mode: FatalMode;
  plantilla: FatalPlantilla;
  /** The computed squad, or null while it is not done (shows the «Generando…» tile instead). */
  result: GeneratorResult | null;
  mine: boolean;
  data: DataBundle;
  onOpen: (e: MouseEvent<HTMLElement>) => void;
  pendingLabel?: string;
}

const noChips = () => null;
const asSource = { [AURORA_SOURCE_ATTR]: '' };

/**
 * Large preview of the chosen plantilla beside the Fatal panel: series header, a mini pitch with the 11 cards, the key
 * numbers (points in the gold numeral) and the "Ver plantilla" button. A click anywhere on it opens the detail.
 */
export function FatalPreview({ mode, plantilla, result, mine, data, onOpen, pendingLabel }: Props) {
  if (!result) return <GeneratingTile plantilla={plantilla} label={pendingLabel} />;
  const { option, formation } = result;
  const squad = option?.players ?? [];
  const star = option ? bestCard(squad) : null;
  const label = `${capLabel(plantilla.cap)}${plantilla.points != null ? `, ${plantilla.points} puntos` : ''}`;
  return (
    // The root is a mouse convenience; keyboard and screen readers use the real button inside.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className="evo-tile fpv" {...asSource} onClick={onOpen}>
      <div className="fpv-head">
        <SeriesLogo cap={plantilla.cap} />
        <span className="fpv-cap">{capLabel(plantilla.cap)}</span>
        {mine && <span className="fg-mine-tag" title="Esta plantilla usa alguna de tus cartas LTM o evolucionadas">Tus cartas</span>}
      </div>
      <div className="fpv-body">
        {option && formation ? (
          <div className="fpv-pitch">
            <Pitch slots={formation.slots} squad={squad} cardStyles={data.cardStyles} renderChips={noChips} animateKey={`preview:${mode}:${plantilla.cap}`} />
          </div>
        ) : <p className="fpv-none">Sin plantilla con química {MAX_TEAM_CHEM}.</p>}
        <div className="fpv-side">
          {option && formation && (
            <dl className="fpv-stats">
              <Stat label="Formación" value={formation.name} />
              <Stat label="Victorias" value={formatPct(option.stats.win)} />
              <Stat label="Química" value={`${option.chemistry}/${MAX_TEAM_CHEM}`} />
              {plantilla.points != null && (
                <div className="fpv-stat pts"><dt>Puntos para ganar</dt><dd><PointsNumeral value={plantilla.points} size="lg" /></dd></div>
              )}
              {star && <Stat label="Mejor carta" value={star.name} wide />}
            </dl>
          )}
          <button type="button" className="fpv-open" aria-label={`Ver plantilla: ${label}`}>
            Ver plantilla <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  return <div className={`fpv-stat${wide ? ' wide' : ''}`}><dt>{label}</dt><dd>{value}</dd></div>;
}
