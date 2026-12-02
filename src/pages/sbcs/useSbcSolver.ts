import { useEffect, useMemo, useState } from 'react';
import type { DataBundle, Sbc } from '../../data/types';
import { cardFilter, squadSize } from '../../engine/sbcModel';
import type { SbcSolveResult } from '../../engine/sbcSolver';
import type { SolverMessage } from '../../workers/sbcProtocol';
import SbcWorker from '../../workers/sbc.worker.ts?worker&inline';
import { currentSolveState, storedSolveResult, type SolveState } from './sbcSolveState';

export type { SolveState } from './sbcSolveState';

/** Wait this long after a selection before starting a worker (fast clicking through the list). */
const START_DELAY_MS = 200;

/**
 * The solution of the selected SBC. Precomputed SBC (sbc_solutions.json: shipped with the installer, brought by the data
 * package, or completed by the app in the background, see electron/sbcPrecompute.cjs; frozen per SBC definition, see
 * sbcSolutions.ts) are 'done' on the very first render: no worker, no empty frame. Any other SBC is solved in a Web
 * Worker; its result is kept for the session (the solver is deterministic) and selecting another SBC terminates the
 * running worker. While `active` is false (page hidden) nothing new starts and the last state is kept. A solution that
 * arrives while a worker runs (the background precompute finished) replaces it at once.
 */
export function useSbcSolver(data: DataBundle, sbc: Sbc | null, active: boolean): SolveState | null {
  const { sbcSolutions, players, formations, byId } = data;
  const [solved, setSolved] = useState<ReadonlyMap<number, SbcSolveResult>>(() => new Map());
  const [state, setState] = useState<SolveState | null>(null);
  const stored = useMemo(
    () => (sbc ? storedSolveResult(sbcSolutions, players, formations, byId, sbc) : null),
    [sbcSolutions, players, formations, byId, sbc],
  );
  const ready = stored ?? (sbc ? solved.get(sbc.id) ?? null : null);

  useEffect(() => {
    if (!sbc || !active || ready) return undefined;
    setState({ status: 'solving', sbcId: sbc.id, fraction: 0 });
    let worker: Worker | null = null;
    const timer = window.setTimeout(() => {
      const w = new SbcWorker();
      worker = w;
      const fail = (message: string) => { setState({ status: 'error', sbcId: sbc.id, message }); w.terminate(); };
      w.onmessage = (event: MessageEvent<SolverMessage>) => {
        const msg = event.data;
        if (msg.type === 'progress') setState({ status: 'solving', sbcId: sbc.id, fraction: msg.fraction });
        else if (msg.type === 'error') fail(msg.message);
        else {
          setSolved((prev) => new Map(prev).set(sbc.id, msg.result));
          setState({ status: 'done', sbcId: sbc.id, result: msg.result });
          w.terminate();
        }
      };
      w.onerror = (event: ErrorEvent) => fail(event.message || 'El cálculo se detuvo de forma inesperada.');
      // Only the cards that can take part in this SBC are copied to the worker (the solver keeps the tradable ones plus
      // untradable cards of a card type the SBC asks for, like World POTM Nominee).
      w.postMessage({ type: 'solve', players: players.filter(cardFilter(sbc.conditions, squadSize(sbc))), formations, sbc });
    }, START_DELAY_MS);
    return () => { window.clearTimeout(timer); worker?.terminate(); };
  }, [sbc, active, ready, players, formations]);

  return currentSolveState(sbc, ready, state);
}
