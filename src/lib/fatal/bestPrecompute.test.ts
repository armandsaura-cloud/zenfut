import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

type Json = Record<string, unknown>;
interface Deps {
  core: () => Json; runWorker: (job: Json, o: { onEntry(e: { mode: string; index: number; entry: unknown }): void }) => Promise<Json> & { cancel(): void };
  readData: (file: string, optional?: boolean) => Promise<unknown>; store: { readJson(rel: string): Promise<unknown>; writeJson(rel: string, data: unknown): Promise<void> };
  activeVersion: () => string | null; note: (text: string) => Promise<void> | void; upload?: () => Promise<boolean>;
}
const { createBestPrecompute } = createRequire(import.meta.url)('../../../electron/bestPrecompute.cjs') as {
  createBestPrecompute(d: Deps): { run(): Promise<void> };
};

const KEY = 'k1';
const fakeCore = () => ({
  bestSeedsFromFiles: () => undefined,
  fatalSquadsJobKey: () => 'f',
  bestSquadsJobKey: () => KEY,
  readPartialBest: () => null,
  emptyPartialBest: (key: string) => ({ key, sim: [null, null, null], myclub: [null, null, null] }),
  withPartialBestEntry: (p: { key: string; sim: unknown[]; myclub: unknown[] }, mode: 'sim' | 'myclub', index: number, entry: unknown) => {
    const list = [...p[mode]];
    list[index] = entry;
    return { ...p, [mode]: list };
  },
});

/** A store whose writes take a moment, record how many run at once and can fail. */
function slowStore(failOn: (n: number) => boolean = () => false) {
  const writes: { rel: string; data: Json }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let n = 0;
  return {
    writes, maxInFlight: () => maxInFlight,
    readJson: async () => null,
    writeJson: async (rel: string, data: unknown) => {
      const call = ++n;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight -= 1;
      if (failOn(call)) throw new Error('disco lleno');
      writes.push({ rel, data: data as Json });
    },
  };
}

function setup(store: ReturnType<typeof slowStore>, finish: (emit: (i: number) => void) => Promise<void>) {
  const notes: string[] = [];
  const best = createBestPrecompute({
    core: fakeCore as unknown as Deps['core'],
    readData: async (file) => (file === 'fatal_best.json' ? null : file === 'fatal_squads.json' ? null : {}),
    store, activeVersion: () => 'v1', note: (t) => { notes.push(t); },
    runWorker: (_job, { onEntry }) => {
      const p = finish((i) => onEntry({ mode: 'sim', index: i, entry: { i } })).then(() => ({ key: KEY, sim: [], myclub: [] })) as Promise<Json> & { cancel(): void };
      p.cancel = () => undefined;
      return p;
    },
  });
  return { best, notes };
}

describe('Best precompute partial saves', () => {
  it('never has two partial writes in flight and always ends with the last state', async () => {
    const store = slowStore();
    const { best } = setup(store, async (emit) => { emit(0); emit(1); emit(2); });
    await best.run();
    expect(store.maxInFlight()).toBe(1);
    const partials = store.writes.filter((w) => w.rel.includes('/partial/'));
    const last = partials[partials.length - 1].data as { sim: unknown[] };
    expect(last.sim.filter(Boolean)).toHaveLength(3);
    // The final file is written after the last partial.
    expect(store.writes[store.writes.length - 1].rel).toBe('versions/v1/fatal_best.json');
  });

  it('a failed partial save is logged (not swallowed) and the next entry still saves', async () => {
    const store = slowStore((n) => n === 2); // call 1 = heartbeat, 2 = first entry
    const { best, notes } = setup(store, async (emit) => {
      emit(0);
      await new Promise((r) => setTimeout(r, 60));
      emit(1);
    });
    await best.run();
    expect(notes.join(' ')).toMatch(/no se pudo guardar.*disco lleno/);
    const partials = store.writes.filter((w) => w.rel.includes('/partial/'));
    expect((partials[partials.length - 1].data as { sim: unknown[] }).sim.filter(Boolean)).toHaveLength(2);
  });
});
