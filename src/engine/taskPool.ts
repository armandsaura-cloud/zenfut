/**
 * A small generic pool: N workers pull the next task from one shared queue as soon as they are free (dynamic dispatch,
 * so a slow plantilla never holds the others back). It knows nothing about threads: `spawn` creates a worker for the
 * platform (Web Worker, worker_threads, or a fake one in tests) and the pool only exchanges the messages below.
 */
export interface PoolRequest<T> { type: 'poolTask'; id: number; task: T }
export type PoolReply<R> =
  | { type: 'poolProgress'; id: number; phase: string; fraction: number }
  | { type: 'poolDone'; id: number; result: R }
  | { type: 'poolError'; id: number; message: string };

export interface PoolEvents<R> {
  /** A message from the worker. */
  onReply(reply: PoolReply<R>): void;
  /** The worker itself broke (script error, crash, exit): never silent, it fails the whole run. */
  onFailure(message: string): void;
}
export interface PoolWorker<T> { post(request: PoolRequest<T>): void; terminate(): void }
export type SpawnPoolWorker<T, R> = (events: PoolEvents<R>) => PoolWorker<T>;

export interface PoolOptions<T, R> {
  tasks: readonly T[];
  /** Upper bound of workers (never more than tasks). */
  size: number;
  spawn: SpawnPoolWorker<T, R>;
  /** Called once per finished task, as soon as it finishes. */
  onResult(task: T, result: R): void;
  onProgress?(task: T, phase: string, fraction: number): void;
}
export interface PoolRun { promise: Promise<void>; cancel(): void }

export const CANCELLED_MESSAGE = 'cancelado';

/** Workers to use: all cores but one (the app keeps one), at most 6 on desktop and 3 on web/mobile; at least 1. */
export function poolSize(cores: number | undefined, web: boolean): number {
  const count = Number.isFinite(cores) && (cores as number) > 0 ? Math.floor(cores as number) : 1;
  return Math.max(1, Math.min(count - 1, web ? 3 : 6));
}

export function runPool<T, R>(options: PoolOptions<T, R>): PoolRun {
  const queue = [...options.tasks];
  const running = new Map<number, T>();
  const workers: PoolWorker<T>[] = [];
  let left = queue.length;
  let nextId = 0;
  let settled = false;
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  const finish = (error?: Error) => {
    if (settled) return;
    settled = true;
    workers.forEach((w) => w.terminate());
    if (error) reject(error); else resolve();
  };
  const feed = (worker: PoolWorker<T>) => {
    if (settled || queue.length === 0) return;
    const task = queue.shift() as T;
    const id = nextId++;
    running.set(id, task);
    worker.post({ type: 'poolTask', id, task });
  };
  const handle = (worker: PoolWorker<T>, reply: PoolReply<R>) => {
    if (settled) return;
    const task = running.get(reply.id);
    if (reply.type === 'poolError') return finish(new Error(reply.message));
    if (task === undefined) return;
    if (reply.type === 'poolProgress') return options.onProgress?.(task, reply.phase, reply.fraction);
    running.delete(reply.id);
    try {
      options.onResult(task, reply.result);
    } catch (err) {
      return finish(err instanceof Error ? err : new Error(String(err)));
    }
    left -= 1;
    if (left === 0) finish(); else feed(worker);
  };
  if (left === 0) {
    finish();
  } else {
    try {
      for (let i = 0; i < Math.max(1, Math.min(options.size, left)); i++) {
        const slot: { worker?: PoolWorker<T> } = {};
        const worker = options.spawn({
          onReply: (reply) => slot.worker && handle(slot.worker, reply),
          onFailure: (message) => finish(new Error(message)),
        });
        slot.worker = worker;
        workers.push(worker);
        feed(worker);
      }
    } catch (err) {
      finish(err instanceof Error ? err : new Error(String(err)));
    }
  }
  return { promise, cancel: () => finish(new Error(CANCELLED_MESSAGE)) };
}
