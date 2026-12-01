import type { DataBundle } from '../../data/types';
import { auroraOpen } from '../../lib/motion/auroraTransition';
import type { FatalMode } from '../../engine/fatal';
import type { SlotSquads } from '../../engine/fatalSquads';
import { FatalPanel } from './FatalPanel';
import { PANEL_SLOTS } from './fatalPanelLayout';
import { FatalTile } from './FatalTile';
import { GeneratingTile } from './GeneratingTile';

interface Props {
  mode: FatalMode;
  /** Per plantilla: the squad, or null while it is not done (shown as a «Generando…» tile). */
  squads: SlotSquads | null;
  mine: readonly boolean[];
  data: DataBundle;
  onOpen: (index: number) => void;
  /** Label of the tiles that are not done (default «Generando…»; «Pendiente» when nobody is computing them). */
  pendingLabel?: string;
  /** Page showing the grid, so each page remembers its own selected circle. */
  scope?: string;
}

/**
 * The week's plantillas of one Fatal mode as the game's own button (7 round slots, tap one to see its tile). A week with
 * more plantillas than the button has slots falls back to a plain responsive grid of tiles.
 */
export function FatalGrid(props: Props) {
  const { mode, data, scope = 'fatal' } = props;
  const week = data.fatal[mode];
  if (week.plantillas.length > PANEL_SLOTS) return <PlainGrid {...props} />;
  return <FatalPanel key={`${scope}:${mode}:${week.week}`} {...props} scope={scope} />;
}

/** Responsive grid of tiles: finished ones open, the others wait as placeholders. */
function PlainGrid({ mode, squads, mine, data, onOpen, pendingLabel }: Props) {
  return (
    <ul className="evo-grid" data-mode={mode}>
      {data.fatal[mode].plantillas.map((p, index) => {
        const result = squads?.[mode][index] ?? null;
        return (
          <li key={p.cap}>
            {result
              ? <FatalTile plantilla={p} result={result} mine={mine[index] ?? false} data={data} onOpen={(e) => auroraOpen(e, () => onOpen(index))} />
              : <GeneratingTile plantilla={p} label={pendingLabel} />}
          </li>
        );
      })}
    </ul>
  );
}
