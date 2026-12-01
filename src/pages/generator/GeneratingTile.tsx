import type { FatalPlantilla } from '../../data/types';
import { BlocksLoader } from '../../components/popart/PopLoaders';
import '../../styles/popart.css';
import { PointsNumeral } from '../../components/PointsNumeral';
import { capLabel } from './fatalText';
import { SeriesLogo } from './SeriesLogo';

interface Props {
  plantilla: FatalPlantilla;
  /** What the tile says: «Generando…» while somebody is computing it, «Pendiente» when nobody is. */
  label?: string;
}

/** A plantilla that is not done yet: same size as a FatalTile, not clickable (it cannot be opened until it is ready). */
export function GeneratingTile({ plantilla, label = 'Generando…' }: Props) {
  const points = plantilla.points != null ? `, ${plantilla.points} puntos` : '';
  return (
    <div className="evo-tile fg-tile fg-generating" role="group" aria-busy="true" aria-label={`${capLabel(plantilla.cap)}${points}: ${label}`}>
      <span className="evo-tile-head">
        <SeriesLogo cap={plantilla.cap} />
        <span className="evo-tile-name">{capLabel(plantilla.cap)}</span>
        {plantilla.points != null && <PointsNumeral value={plantilla.points} size="sm" />}
      </span>
      <span className="fg-generating-body">
        <span className="fg-generating-row">
          <span className="fg-generating-card" aria-hidden="true" />
          <span className="fg-generating-lines" aria-hidden="true">
            <span className="fg-generating-line" />
            <span className="fg-generating-line short" />
          </span>
        </span>
        <BlocksLoader size={26} className="fg-generating-loader" />
        <span className="evo-tile-count">{label}</span>
      </span>
    </div>
  );
}
