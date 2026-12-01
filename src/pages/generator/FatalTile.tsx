import type { MouseEvent } from 'react';
import { Card } from '../../components/Card';
import { PointsNumeral } from '../../components/PointsNumeral';
import type { DataBundle, FatalPlantilla } from '../../data/types';
import type { GeneratorResult } from '../../engine/optimizer';
import { bestCard, squadSummary } from '../../lib/fatal/fatalTiles';
import { capLabel } from './fatalText';
import { SeriesLogo } from './SeriesLogo';

const TILE_CARD_WIDTH = 90;

interface Props {
  plantilla: FatalPlantilla;
  /** The computed squad, or null while it is being calculated. */
  result: GeneratorResult | null;
  /** The squad uses one of the user's LTM / evolved cards. */
  mine: boolean;
  data: DataBundle;
  /** Receives the click so the caller can start the aurora transition at the pressed point. */
  onOpen: (e: MouseEvent<HTMLElement>) => void;
}

/** One plantilla as a box: cap, points, formation and win rate, and the squad's best card. */
export function FatalTile({ plantilla, result, mine, data, onOpen }: Props) {
  const summary = squadSummary(result);
  const star = result?.option ? bestCard(result.option.players) : null;
  const points = plantilla.points != null ? `, ${plantilla.points} puntos` : '';
  const label = `${capLabel(plantilla.cap)}${points}, ${summary}${mine ? ', usa tus cartas' : ''}. Ver plantilla`;
  const text = (
    <span className="evo-tile-std">
      {mine && <span className="fg-mine-tag" title="Esta plantilla usa alguna de tus cartas LTM o evolucionadas">Tus cartas</span>}
      <span className="evo-tile-count" title={result?.option ? 'Formación · victorias simuladas' : undefined}>{summary}</span>
      {star && <span className="evo-tile-meta">Mejor carta</span>}
      {star && <b className="evo-tile-ovr">{star.name}</b>}
    </span>
  );
  return (
    <button type="button" className="evo-tile fg-tile" aria-label={label} onClick={onOpen}>
      <span className="evo-tile-head">
        <SeriesLogo cap={plantilla.cap} />
        <span className="evo-tile-name">{capLabel(plantilla.cap)}</span>
        {plantilla.points != null && <PointsNumeral value={plantilla.points} size="sm" />}
      </span>
      {star ? (
        <span className="evo-tile-elite">
          <Card player={star} style={data.cardStyles[star.cardBg]} width={TILE_CARD_WIDTH} interactive={false} />
          {text}
        </span>
      ) : text}
    </button>
  );
}
