import { useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { fatalPanelUrl, fatalRatingUrl } from '../../lib/cards/assets';
import { auroraOpen } from '../../lib/motion/auroraTransition';
import { useFit } from '../../lib/generator/generatorFitHook';
import type { DataBundle } from '../../data/types';
import type { FatalMode } from '../../engine/fatal';
import type { SlotSquads } from '../../engine/fatalSquads';
import { FATAL_MODE_INFO } from './fatalText';
import { FatalPreview } from './FatalPreview';
import {
  getSelection, keyTarget, selectionKey, setSelection, slotBox, slotFallbackText, slotLabel, travelDirection,
  type Direction,
} from './fatalPanelLayout';
import '../../styles/fatalPanel.css';

interface Props {
  mode: FatalMode;
  squads: SlotSquads | null;
  mine: readonly boolean[];
  data: DataBundle;
  onOpen: (index: number) => void;
  pendingLabel?: string;
  /** Page that shows the panel (best, fatal): the last circle chosen is remembered per page + mode + week. */
  scope: string;
}

interface Pick { index: number; dir: Direction; first: boolean }

/** The game's own Fatal menu button: 7 round slots; tapping one shows that plantilla's tile below the panel. */
export function FatalPanel({ mode, squads, mine, data, onOpen, pendingLabel, scope }: Props) {
  const week = data.fatal[mode];
  const plantillas = week.plantillas;
  const memKey = selectionKey(scope, mode, week.week);
  const [pick, setPick] = useState<Pick | null>(() => {
    const saved = getSelection(memKey);
    // The last circle chosen (coming back from the detail), else the first plantilla so the preview is never empty.
    // Either way no grow/reveal of a first open: the preview is just there.
    const index = saved !== null && saved < plantillas.length ? saved : 0;
    return plantillas.length > 0 ? { index, dir: 'right', first: false } : null;
  });
  const slotRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const fit = useFit(rootRef);

  const open = (e: MouseEvent<HTMLElement>, index: number) => auroraOpen(e, () => onOpen(index));
  const choose = (index: number) => {
    setSelection(memKey, index);
    setPick((prev) => (prev?.index === index ? prev : { index, dir: travelDirection(prev?.index ?? null, index), first: prev === null }));
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = keyTarget(e.key, index, plantillas.length);
    if (next === null) return;
    e.preventDefault();
    slotRefs.current[next]?.focus();
    choose(next);
  };

  const selected = pick ? plantillas[pick.index] : null;
  const result = pick ? squads?.[mode][pick.index] ?? null : null;
  const caretX = pick ? slotBox(pick.index).left : 0;
  const style = { '--fpn-cx': `${caretX}%`, ...(fit && { '--fpn-h': `${fit.height}px`, '--fpn-w': `${fit.width}px` }) } as CSSProperties;

  return (
    <div ref={rootRef} className={`fpn ${mode}`} data-mode={mode} data-scope={scope} style={style}>
      <div className="fpn-layout">
        <div className="fpn-left">
          <div className="fpn-panel" role="group" aria-label={FATAL_MODE_INFO[mode].label}>
            <img className="fpn-art" src={fatalPanelUrl(mode)} alt="" decoding="async" draggable={false} />
            {plantillas.map((p, index) => {
              const box = slotBox(index);
              const pending = !squads?.[mode][index];
              const on = pick?.index === index;
              return (
                <button
                  key={p.cap} type="button" ref={(el) => { slotRefs.current[index] = el; }}
                  className={`fpn-slot${on ? ' on' : ''}${pending ? ' pending' : ''}`}
                  style={{ left: `${box.left}%`, top: `${box.centerY}%`, width: `${box.size}%`, height: `${box.height}%` }}
                  aria-label={slotLabel(p.cap)} aria-pressed={on}
                  onClick={() => choose(index)} onKeyDown={(e) => onKey(e, index)}
                >
                  <span className="fpn-ring" aria-hidden="true" />
                  <RatingImage mode={mode} cap={p.cap} />
                </button>
              );
            })}
          </div>
          <div className="fpn-caret" aria-hidden="true" data-on={pick ? 'true' : 'false'}><span /></div>
        </div>
        <div className="fpn-stage">
          {selected && pick ? (
            <div className={`fpn-grow${pick.first ? ' first' : ''}`}>
              <div className="fpn-clip">
                <div key={pick.index} className="fpn-tile" data-dir={pick.dir} data-first={pick.first ? 'true' : 'false'}>
                  <FatalPreview
                    mode={mode} plantilla={selected} result={result} mine={mine[pick.index] ?? false} data={data}
                    onOpen={(e) => open(e, pick.index)} pendingLabel={pendingLabel}
                  />
                </div>
              </div>
            </div>
          ) : <p className="fpn-hint">Elige una media para ver su plantilla.</p>}
        </div>
      </div>
    </div>
  );
}

/** The game's numeral for the cap; plain text if the image is missing. */
function RatingImage({ mode, cap }: { mode: FatalMode; cap: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="fpn-num-text" aria-hidden="true">{slotFallbackText(cap)}</span>;
  return <img className="fpn-num" src={fatalRatingUrl(mode, cap)} alt="" decoding="async" draggable={false} onError={() => setFailed(true)} />;
}
