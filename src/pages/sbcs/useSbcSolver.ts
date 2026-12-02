import { useEffect, useRef, useState } from 'react';
import type { DataBundle, Sbc } from '../../data/types';
import { cardFilter, squadSize } from '../../engine/sbcModel';
import type { SbcSolveResult } from '../../engine/sbcSolver';
import { fromStoredResult, lookupSbcSolution } from '../../engine/sbcSolutions';
import type { SolverMessage } from '../../workers/sbcProtocol';
import SbcWorker from '../../workers/sbc.worker.ts?worker&inline';

export type SolveState =
  | { status: 'solving'; sbcId: number; fraction: number }
  | { status: 'done'; sbcId: number; result: SbcSolveResult }
  | { status: 'error'; sbcId: number; message: string };

/** Wait this long after a selection before starting a worker (fast clicking through the list). */
const START_DELAY_MS = 200;

/**
 * Solves the selected SBC in a Web Worker, unless the data package already brings its solution (sbc_solutions.json,
 * computed once per SBC by the GitHub job and then frozen: accepted while this SBC definition is the same, see sbcSolutions.ts).
 * Results are cached per SBC for the session (the solver is deterministic); selecting another SBC terminates the running worker. While `active` is false (page
 * hidden) nothing new starts and the last state is kept.
 */
/** The stored (frozen) solution of this SBC, or null (missing, changed SBC definition, a stored card gone). */
function precomputed(data: DataBundle, sbc: Sbc): SbcSolveResult | null {
  if (!data.sbcSolutions) return null;
  try {
    const stored = lookupSbcSolution(data.sbcSolutions, data.players, data.formations, sbc);
    return stored ? fromStoredResult(stored, data.byId) : null;
  } catch {
    return null; // a damaged file: solve as usual
  }
}

export function useSbcSolver(data: DataBundle, sbc: Sbc | null, active: boolean): SolveState | null {
  const cache = useRef(new Map<number, SbcSolveResult>());
  const [state, setState] = useState<SolveState | null>(null);

  useEffect(() => {
    if (!sbc || !active) return undefined;
    const cached = cache.current.get(sbc.id);
    if (cached) { setState({ status: 'done', sbcId: sbc.id, result: cached }); return undefined; }
    const stored = precomputed(data, sbc);
    if (stored) {
      cache.current.set(sbc.id, stored);
      setState({ status: 'done', sbcId: sbc.id, result: stored });
      return undefined;
    }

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
          cache.current.set(sbc.id, msg.result);
          setState({ status: 'done', sbcId: sbc.id, result: msg.result });
          w.terminate();
        }
      };
      w.onerror = (event: ErrorEvent) => fail(event.message || 'El cálculo se detuvo de forma inesperada.');
      // Only the cards that can take part in this SBC are copied to the worker (the solver keeps the tradable ones plus
      // untradable cards of a card type the SBC asks for, like World POTM Nominee).
      const players = data.players.filter(cardFilter(sbc.conditions, squadSize(sbc)));
      w.postMessage({ type: 'solve', players, formations: data.formations, sbc });
    }, START_DELAY_MS);
    return () => { window.clearTimeout(timer); worker?.terminate(); };
  }, [sbc, active, data]);

  return state && sbc && state.sbcId === sbc.id ? state : null;
}
