import { useCallback, useEffect, useRef, useState } from 'react';
import type { DataBundle } from '../../data/types';
import type { GeneratorInput, GeneratorResult } from '../../engine/optimizer';
import type { WorkerMessage } from '../../workers/generatorProtocol';
import GeneratorWorker from '../../workers/generator.worker.ts?worker&inline';

export type RunStatus = 'idle' | 'running';

export interface Progress { phase: string; fraction: number }

/** A finished run together with the exact input it was computed from (the form may change afterwards). */
export interface RunOutcome {
  runId: number;
  input: GeneratorInput;
  result: GeneratorResult;
}

export interface GeneratorRun {
  status: RunStatus;
  progress: Progress;
  outcome: RunOutcome | null;
  error: string | null;
  run: (input: GeneratorInput) => void;
  cancel: () => void;
}

const START: Progress = { phase: 'Preparando datos', fraction: 0 };

/** Runs the squad generator in a Web Worker; a new run or unmounting terminates the previous worker. */
export function useGenerator(data: DataBundle): GeneratorRun {
  const [status, setStatus] = useState<RunStatus>('idle');
  const [progress, setProgress] = useState<Progress>(START);
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const runCounter = useRef(0);

  const stop = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  const run = useCallback((input: GeneratorInput) => {
    stop();
    const worker = new GeneratorWorker();
    const runId = runCounter.current + 1;
    runCounter.current = runId;
    workerRef.current = worker;
    setStatus('running');
    setProgress(START);
    setError(null);

    const finish = () => {
      if (workerRef.current === worker) stop();
      setStatus('idle');
    };
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.type === 'progress') {
        setProgress({ phase: message.phase, fraction: message.fraction });
      } else if (message.type === 'result') {
        setOutcome({ runId, input, result: message.result });
        finish();
      } else if (message.type === 'error') {
        setError(message.message);
        finish();
      }
    };
    worker.onerror = (event: ErrorEvent) => {
      setError(event.message || 'El generador se detuvo de forma inesperada.');
      finish();
    };
    worker.postMessage({ type: 'run', players: data.players, formations: data.formations, input });
  }, [data.players, data.formations, stop]);

  const cancel = useCallback(() => {
    stop();
    setStatus('idle');
  }, [stop]);

  return { status, progress, outcome, error, run, cancel };
}
