import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuroraArrive } from '../../components/AuroraArrive';
import { BackHeader, UNSAVED_ESCAPE_NOTICE } from '../../components/BackHeader';
import { scrollMainTop } from '../../components/MobileBack';
import { DotsLoader } from '../../components/popart/PopLoaders';
import '../../styles/popart.css';
import type { DataBundle } from '../../data/types';
import { bestSquadsKey, chooseBest, resolveBest } from '../../engine/bestFile';
import type { FatalMode } from '../../engine/fatal';
import { FATAL_MODES } from '../../engine/fatalSquads';
import { useEscapeBack } from '../../hooks/useEscapeBack';
import { uploadSquads } from '../../lib/squads/squadsCloud';
import { BestPlantillaView } from './BestPlantilla';
import { bestProgressNotice } from './bestText';
import { useBestCandidates } from './useBestCandidates';
import { usePersonalBestFloor } from './usePersonalBestFloor';
import { FatalGrid } from './FatalGrid';
import { baseKeyOf } from './fatalSquadsService';
import '../../styles/evoTiles.css';
import '../../styles/best.css';

interface Props { data: DataBundle }
interface Open { mode: FatalMode; index: number }

const NO_MINE: readonly boolean[] = [];
const MODE_TITLE: Record<FatalMode, string> = { sim: 'Fatal Sim', myclub: 'My Club' };

/**
 * "Best": the best squad possible for each of the week's 14 plantillas (7 Sim + 7 My Club) with every card of the game,
 * LTM at their max and evos at their last level. Computed ahead of time (data/fatal_best.json), never here, and it
 * ignores the user's cards. A tile opens a read-only detail.
 */
export function BestGenerator({ data }: Props) {
  const key = useMemo(() => bestSquadsKey(baseKeyOf(data), data.evos, data.ltm), [data]);
  const best = useMemo(
    () => resolveBest(data.fatalBest, key, data.fatal, data.byId, data.formations),
    [data.fatalBest, key, data.fatal, data.byId, data.formations],
  );
  const candidates = useBestCandidates(key, best.status !== 'ready');
  const shown = useMemo(
    () => chooseBest(best, candidates, key, data.fatal, data.byId, data.formations),
    [best, candidates, key, data.fatal, data.byId, data.formations],
  );
  // Desktop: this week's Best, once it exists, also goes to the cloud (the phone may not have it yet; the main process throttles).
  useEffect(() => {
    if (best.status === 'ready') uploadSquads('best', key, data.fatalBest, false);
  }, [best.status, key, data.fatalBest]);
  const [open, setOpen] = useState<Open | null>(null);
  const show = useCallback((mode: FatalMode, index: number) => { setOpen({ mode, index }); scrollMainTop(); }, []);
  const close = useCallback(() => { setOpen(null); scrollMainTop(); }, []);
  const detailRef = useRef<HTMLDivElement>(null);
  const askingToLeave = useEscapeBack(open !== null, close, detailRef);

  // Never below a squad the user already has with no evolved card (engine/bestPersonalFloor.ts).
  const floored = usePersonalBestFloor(data, shown);
  const { squads, tags, progress } = floored;
  if (open && squads && tags) {
    const plantilla = data.fatal[open.mode].plantillas[open.index];
    const result = squads[open.mode][open.index];
    if (plantilla && result) {
      return (
        <AuroraArrive className="evo-detail" rootRef={detailRef}>
          <BackHeader backLabel="Best" onBack={close} notice={askingToLeave ? UNSAVED_ESCAPE_NOTICE : null} />
          <BestPlantillaView
            key={`${open.mode}:${open.index}`} result={result} plantilla={plantilla} mode={open.mode} week={data.fatal[open.mode].week}
            data={data} tags={tags[open.mode][open.index]}
          />
        </AuroraArrive>
      );
    }
  }
  return (
    <>
      <p className="best-intro">
        Las mejores plantillas posibles con todas las cartas del juego y las LTM a su media máxima (sin evos).
        No tienen en cuenta tus cartas.
      </p>
      {shown.status === 'old' && (
        <p className="fg-status warn best-note" role="status">
          De la semana anterior: las de esta semana se calculan con la actualización diaria de datos y aparecerán aquí al terminar.
        </p>
      )}
      {shown.status === 'missing' && (
        <div className="gen-empty panel" role="status">
          <DotsLoader size={88} />
          <h2 className="gen-h2">Aún no hay plantillas Best de esta semana</h2>
          <p>Se calculan con la actualización diaria de datos (puede tardar un buen rato). Vuelve más tarde.</p>
        </div>
      )}
      {progress && (
        <div className="fg-status" role="status">
          <p>{bestProgressNotice(progress.done, progress.total, progress.computing)}</p>
          <div
            className="sbc-progress" role="progressbar" aria-label="Progreso de las plantillas Best" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={Math.round((progress.done / progress.total) * 100)}
          >
            <span style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
          </div>
        </div>
      )}
      {squads && (
        // Sim and My Club side by side: both banners on top at the same size, each preview right under its banner.
        <div className="best-pair">
          {FATAL_MODES.map((mode) => (
            <section key={mode} className="best-section" aria-labelledby={`best-${mode}`}>
              <h2 id={`best-${mode}`} className="sr-only">{MODE_TITLE[mode]}: {data.fatal[mode].plantillas.length} plantillas</h2>
              <FatalGrid mode={mode} squads={squads} mine={NO_MINE} data={data} onOpen={(index) => show(mode, index)} pendingLabel={progress?.computing === false ? 'Pendiente' : undefined} scope="best" />
            </section>
          ))}
        </div>
      )}
    </>
  );
}
