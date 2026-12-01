import { describe, expect, it } from 'vitest';
import { CANCELLED_MESSAGE, poolSize, runPool, type PoolEvents, type PoolReply, type PoolRequest, type PoolWorker } from './taskPool';

/** A worker that answers only when the test tells it to, so the order of events is under control. */
class FakeWorker implements PoolWorker<number> {
  received: PoolRequest<number>[] = [];
  terminated = false;
  constructor(readonly events: PoolEvents<string>) {}
  post(request: PoolRequest<number>): void { this.received.push(request); }
  terminate(): void { this.terminated = true; }
  answer(reply: PoolReply<string>): void { this.events.onReply(reply); }
  finishLast(): void {
    const last = this.received[this.received.length - 1];
    this.answer({ type: 'poolDone', id: last.id, result: `r${last.task}` });
  }
}

function setup(tasks: number[], size: number) {
  const workers: FakeWorker[] = [];
  const results: [number, string][] = [];
  const progress: [number, string, number][] = [];
  const run = runPool<number, string>({
    tasks, size,
    spawn: (events) => { const w = new FakeWorker(events); workers.push(w); return w; },
    onResult: (task, result) => results.push([task, result]),
    onProgress: (task, phase, fraction) => progress.push([task, phase, fraction]),
  });
  return { workers, results, progress, run };
}

describe('poolSize', () => {
  it('uses all cores but one, at most 6 on desktop and 3 on web', () => {
    expect(poolSize(8, false)).toBe(6);
    expect(poolSize(4, false)).toBe(3);
    expect(poolSize(32, false)).toBe(6);
    expect(poolSize(8, true)).toBe(3);
    expect(poolSize(3, true)).toBe(2);
  });
  it('is at least 1 and survives a missing core count', () => {
    expect(poolSize(1, false)).toBe(1);
    expect(poolSize(2, true)).toBe(1);
    expect(poolSize(undefined, false)).toBe(1);
    expect(poolSize(Number.NaN, true)).toBe(1);
  });
});

describe('runPool', () => {
  it('starts min(size, tasks) workers and hands each the next task of one shared queue', () => {
    const { workers } = setup([10, 11, 12, 13, 14], 3);
    expect(workers).toHaveLength(3);
    expect(workers.map((w) => w.received[0].task)).toEqual([10, 11, 12]);
    expect(setup([1], 6).workers).toHaveLength(1);
  });

  it('gives the next task to whichever worker frees first (dynamic dispatch)', () => {
    const { workers } = setup([0, 1, 2, 3, 4], 2);
    workers[1].finishLast(); // the worker with task 1 is free first
    expect(workers[1].received.map((r) => r.task)).toEqual([1, 2]);
    workers[1].finishLast();
    expect(workers[1].received.map((r) => r.task)).toEqual([1, 2, 3]);
    workers[0].finishLast();
    expect(workers[0].received.map((r) => r.task)).toEqual([0, 4]);
  });

  it('reports each result as soon as it arrives, resolves after the last and terminates every worker', async () => {
    const { workers, results, run } = setup([0, 1, 2], 2);
    workers[1].finishLast();
    expect(results).toEqual([[1, 'r1']]);
    workers[0].finishLast();
    workers[1].finishLast();
    workers[0].finishLast();
    await run.promise;
    expect(results.map(([t]) => t).sort()).toEqual([0, 1, 2]);
    expect(workers.every((w) => w.terminated)).toBe(true);
  });

  it('forwards progress with the task it belongs to', () => {
    const { workers, progress } = setup([7, 8], 2);
    workers[1].answer({ type: 'poolProgress', id: workers[1].received[0].id, phase: 'Optimizando', fraction: 0.4 });
    expect(progress).toEqual([[8, 'Optimizando', 0.4]]);
  });

  it('resolves at once with no tasks, without starting a worker (everything was skipped as done)', async () => {
    const { workers, run } = setup([], 4);
    await run.promise;
    expect(workers).toHaveLength(0);
  });

  it('cancel terminates every worker and rejects', async () => {
    const { workers, run } = setup([0, 1, 2], 2);
    run.cancel();
    await expect(run.promise).rejects.toThrow(CANCELLED_MESSAGE);
    expect(workers.every((w) => w.terminated)).toBe(true);
  });

  it('a failing task fails the whole run with its message and stops the other workers', async () => {
    const { workers, results, run } = setup([0, 1, 2], 2);
    workers[0].answer({ type: 'poolError', id: workers[0].received[0].id, message: 'sin química' });
    await expect(run.promise).rejects.toThrow('sin química');
    expect(workers.every((w) => w.terminated)).toBe(true);
    workers[1].finishLast(); // a late answer is ignored
    expect(results).toEqual([]);
  });

  it('a worker that crashes fails the run (never a silent loss)', async () => {
    const { workers, run } = setup([0, 1], 2);
    workers[1].events.onFailure('el cálculo terminó con código 1');
    await expect(run.promise).rejects.toThrow('código 1');
  });

  it('a spawn that throws fails the run and terminates the workers already started', async () => {
    let count = 0;
    const started: FakeWorker[] = [];
    const run = runPool<number, string>({
      tasks: [0, 1, 2], size: 3, onResult: () => undefined,
      spawn: (events) => {
        if (count++ === 1) throw new Error('sin memoria');
        const w = new FakeWorker(events); started.push(w); return w;
      },
    });
    await expect(run.promise).rejects.toThrow('sin memoria');
    expect(started.every((w) => w.terminated)).toBe(true);
  });

  it('an error thrown by onResult fails the run', async () => {
    const workers: FakeWorker[] = [];
    const run = runPool<number, string>({
      tasks: [0], size: 1, spawn: (e) => { const w = new FakeWorker(e); workers.push(w); return w; },
      onResult: () => { throw new Error('no se pudo guardar'); },
    });
    workers[0].finishLast();
    await expect(run.promise).rejects.toThrow('no se pudo guardar');
  });
});
