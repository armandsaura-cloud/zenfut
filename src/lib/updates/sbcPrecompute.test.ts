import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

type Entries = Record<string, unknown>;
interface SolverRun extends Promise<void> { cancel(): void }
interface Deps {
  core: () => unknown;
  runSolver: (job: { sbcs: { id: number }[]; solvedAt: string }, tasks: { sbcId: number }[], onResult: (task: { sbcId: number }, entry: unknown) => void) => SolverRun;
  readData: (file: string) => Promise<unknown>; readBundled: (file: string) => Promise<unknown>;
  store: { readJson(rel: string): Promise<unknown>; writeJson(rel: string, data: unknown): Promise<void> };
  activeVersion: () => string | null; note: (text: string) => Promise<void> | void; onSaved?: () => void;
}
const { createSbcPrecompute } = createRequire(import.meta.url)('../../../electron/sbcPrecompute.cjs') as {
  createSbcPrecompute(d: Deps): { run(): Promise<void>; cancel(): void };
};

const SBCS = [{ id: 1 }, { id: 2 }, { id: 3 }];
/** The core functions it uses, reduced to their contract: an SBC is reused when a file (newest first) has its entry. */
const fakeCore = () => ({
  listSbcs: (data: { list: { id: number }[] }) => data.list,
  rowsToPlayers: () => [],
  todayUtc: () => '2026-12-02',
  planSbcReuse: (files: { entries: Entries }[], _players: unknown, _formations: unknown, sbcs: { id: number }[]) => {
    const entries = new Map<number, unknown>();
    const pending: number[] = [];
    for (const s of sbcs) {
      const found = files.map((f) => f.entries[String(s.id)]).find(Boolean);
      if (found) entries.set(s.id, found); else pending.push(s.id);
    }
    return { entries, pending, upgraded: 0 };
  },
  buildSolutionsFile: (entries: Map<number, unknown>) => ({
    fileVersion: 1, entries: Object.fromEntries([...entries].sort((a, b) => a[0] - b[0]).map(([id, e]) => [String(id), e])),
  }),
});

const fileOf = (ids: number[]) => ({ fileVersion: 1, entries: Object.fromEntries(ids.map((id) => [String(id), { id }])) });

/** A solver that answers each task when `step()` is called (or all at once with `finish()`), and can be cancelled. */
function fakeSolver() {
  const jobs: number[][] = [];
  let pendingTasks: { sbcId: number }[] = [];
  let answer: (task: { sbcId: number }) => void = () => undefined;
  let done: () => void = () => undefined;
  let fail: (err: Error) => void = () => undefined;
  const runSolver: Deps['runSolver'] = (job, tasks, onResult) => {
    jobs.push(job.sbcs.map((s) => s.id));
    pendingTasks = [...tasks];
    answer = (task) => onResult(task, { id: task.sbcId, solvedAt: job.solvedAt });
    const p = new Promise<void>((resolve, reject) => { done = resolve; fail = reject; }) as SolverRun;
    p.cancel = () => fail(new Error('cancelado'));
    return p;
  };
  const step = () => { const t = pendingTasks.shift(); if (t) answer(t); };
  return { runSolver, jobs, step, finish: () => { while (pendingTasks.length) step(); done(); }, cancel: () => fail(new Error('cancelado')) };
}

function setup(options: { own?: unknown; installed?: unknown; version?: () => string | null; solver?: ReturnType<typeof fakeSolver> } = {}) {
  const disk = new Map<string, unknown>();
  if (options.own) disk.set('versions/v1/sbc_solutions.json', options.own);
  const writes: string[] = [];
  const notes: string[] = [];
  let saved = 0;
  const solver = options.solver ?? fakeSolver();
  const pre = createSbcPrecompute({
    core: fakeCore,
    runSolver: solver.runSolver,
    readData: async (file) => (file === 'sbcs.json' ? { list: SBCS } : file === 'players.json' ? { cols: [], rows: [] } : []),
    readBundled: async () => { if (!options.installed) throw new Error('ENOENT'); return options.installed; },
    store: {
      readJson: async (rel) => (disk.has(rel) ? structuredClone(disk.get(rel)) : null),
      writeJson: async (rel, data) => { writes.push(rel); disk.set(rel, structuredClone(data)); },
    },
    activeVersion: options.version ?? (() => 'v1'),
    note: (t) => { notes.push(t); },
    onSaved: () => { saved += 1; },
  });
  return { pre, disk, writes, notes, solver, saved: () => saved, file: () => disk.get('versions/v1/sbc_solutions.json') as { entries: Entries } | undefined };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('SBC solutions precomputed by the app (electron/sbcPrecompute.cjs)', () => {
  it('does nothing, and logs nothing, while the installed data is in use (its file ships with the installer)', async () => {
    const s = setup({ version: () => null });
    await s.pre.run();
    expect(s.solver.jobs).toHaveLength(0);
    expect(s.writes).toHaveLength(0);
    expect(s.notes).toHaveLength(0);
  });

  it('does nothing when every SBC of the version in use already has its solution', async () => {
    const s = setup({ own: fileOf([1, 2, 3]) });
    await s.pre.run();
    expect(s.solver.jobs).toHaveLength(0);
    expect(s.writes).toHaveLength(0);
    expect(s.notes).toHaveLength(0);
    expect(s.saved()).toBe(0);
  });

  it('solves only the SBC without a stored solution, keeps the rest and tells the page once', async () => {
    const s = setup({ own: fileOf([1]), installed: fileOf([2]) });
    const done = s.pre.run();
    await tick();
    expect(s.solver.jobs).toEqual([[3]]); // 1 from the update's file, 2 from the installed one
    s.solver.finish();
    await done;
    expect(Object.keys(s.file()?.entries ?? {})).toEqual(['1', '2', '3']);
    expect(s.file()?.entries['3']).toEqual({ id: 3, solvedAt: '2026-12-02' });
    expect(s.saved()).toBe(1);
    expect(s.notes).toEqual([expect.stringMatching(/^1 de 3 SBC calculados en \d+ min$/)]);
  });

  it('writes the file without solving when the installed file covers every SBC the update lacks', async () => {
    const s = setup({ installed: fileOf([1, 2, 3]) });
    await s.pre.run();
    expect(s.solver.jobs).toHaveLength(0);
    expect(Object.keys(s.file()?.entries ?? {})).toEqual(['1', '2', '3']);
    expect(s.saved()).toBe(1);
  });

  it('a cancelled run keeps every solved SBC and the next run solves only the rest', async () => {
    const s = setup();
    const first = s.pre.run();
    await tick();
    s.solver.step();
    await tick();
    s.pre.cancel();
    await first;
    expect(Object.keys(s.file()?.entries ?? {})).toEqual(['1']);
    expect(s.notes[0]).toMatch(/no completadas \(cancelado; guardados 1\/3\); se retomarán/);
    const second = s.pre.run();
    await tick();
    expect(s.solver.jobs[1]).toEqual([2, 3]);
    s.solver.finish();
    await second;
    expect(Object.keys(s.file()?.entries ?? {})).toEqual(['1', '2', '3']);
  });

  it('never writes into a version that is no longer the one in use', async () => {
    let version: string | null = 'v1';
    const s = setup({ version: () => version });
    const run = s.pre.run();
    await tick();
    version = 'v2';
    s.solver.finish();
    await run;
    expect(s.writes.filter((rel) => rel.startsWith('versions/v1/'))).toHaveLength(0);
    expect(s.notes[0]).toMatch(/los datos en uso cambiaron/);
  });

  it('runs once at a time: a second call while running gets the same run', async () => {
    const s = setup();
    const a = s.pre.run();
    const b = s.pre.run();
    expect(b).toBe(a);
    await tick();
    s.solver.finish();
    await a;
    expect(s.solver.jobs).toHaveLength(1);
  });
});
