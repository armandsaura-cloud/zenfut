import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { EvoData, FatalData, Formation, LtmData, Player } from '../data/types';
import { emptyPartialBest, withPartialBestEntry, type BestEntry } from './bestFile';
import { computeBestSquads, planBestSquads } from './bestSquads';
import {
  computeFatalEntry, computeFatalSquads, emptyPartialFatal, planFatalSquads, withPartialEntry, type FatalSquadEntry, type FatalSquadsFile,
} from './fatalSquads';
import { runSquadsParallel, serveSquadTask } from './parallelSquads';
import type { SquadPlan, SquadTask } from './squadPlan';
import type { PoolWorker, SpawnPoolWorker } from './taskPool';

const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const raw = read('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const formations: Formation[] = read('formations.json');
const fatal: FatalData = read('fatal.json');
const evos: EvoData = read('evos.json');
const ltm: LtmData = read('ltm.json');
/** One plantilla per mode keeps the real optimizer affordable in a test. */
const tiny: FatalData = {
  sim: { ...fatal.sim, plantillas: [fatal.sim.plantillas[0]] }, myclub: { ...fatal.myclub, plantillas: [fatal.myclub.plantillas[0]] },
};

/** Workers that live in this thread: each task runs the real plan, one tick after it was posted; `log` records who got what. */
function inProcess<E, F>(plan: SquadPlan<E, F>, log: SquadTask[][] = []): SpawnPoolWorker<SquadTask, E> {
  return (events) => {
    const mine: SquadTask[] = [];
    log.push(mine);
    const worker: PoolWorker<SquadTask> = {
      post: (request) => {
        mine.push(request.task);
        setTimeout(() => serveSquadTask(plan, request, (reply) => events.onReply(reply)), 0);
      },
      terminate: () => undefined,
    };
    return worker;
  };
}

describe('Fatal plantillas solved on their own equal the sequential computation', () => {
  let sequential: FatalSquadsFile;
  beforeAll(() => { sequential = computeFatalSquads(players, formations, tiny); }, 900_000);

  it('computeFatalEntry (no state carried over) gives the same entry as the sequential loop, in any order', () => {
    const myclubFirst = computeFatalEntry(players, formations, tiny, 'myclub', 0);
    const simSecond = computeFatalEntry(players, formations, tiny, 'sim', 0);
    expect(myclubFirst).toEqual(sequential.myclub[0]);
    expect(simSecond).toEqual(sequential.sim[0]);
  }, 900_000);

  it('the parallel run (2 workers, results in any order) assembles the identical file and reports each entry once', async () => {
    const plan = planFatalSquads(players, formations, tiny);
    const seen: string[] = [];
    const progress: number[] = [];
    const log: SquadTask[][] = [];
    const run = runSquadsParallel({
      fatal: tiny, plan, size: 2, spawn: inProcess(plan, log), announceKnown: true,
      onEntry: (mode, index) => seen.push(`${mode}${index}`), onProgress: (done) => progress.push(done),
    });
    const file = await run.promise;
    expect(file).toEqual(sequential);
    expect(seen.sort()).toEqual(['myclub0', 'sim0']);
    expect(log.map((l) => l.length)).toEqual([1, 1]);
    expect(Math.max(...progress)).toBe(2);
  }, 900_000);

  it('skips what is already in the resume file (no task sent for it) and still reports it', async () => {
    const resume = withPartialEntry(emptyPartialFatal(sequential.key, tiny), 'sim', 0, sequential.sim[0]);
    const plan = planFatalSquads(players, formations, tiny, null, { resume });
    const seen: string[] = [];
    const log: SquadTask[][] = [];
    const file = await runSquadsParallel({
      fatal: tiny, plan, size: 4, spawn: inProcess(plan, log), announceKnown: true, onEntry: (mode, index) => seen.push(`${mode}${index}`),
    }).promise;
    expect(file).toEqual(sequential);
    expect(seen).toEqual(['sim0', 'myclub0']);
    expect(log.flat()).toEqual([{ mode: 'myclub', index: 0 }]);
  }, 900_000);

  it('a failing plantilla rejects the run with its error', async () => {
    const plan = planFatalSquads(players, formations, tiny);
    const broken = { ...plan, compute: () => { throw new Error('plantilla rota'); } };
    await expect(runSquadsParallel({ fatal: tiny, plan, size: 2, spawn: inProcess(broken), announceKnown: true }).promise).rejects.toThrow('plantilla rota');
  });
});

describe('Best plan', () => {
  const entry = (n: number): BestEntry => ({
    formation: null, ids: [`c${n}`], rating: n, chemistry: 33, stats: null, formationsTried: 1, message: null, custom: [],
  });
  const plan = () => planBestSquads(players, formations, tiny, evos, ltm);

  it('knows only what the resume file holds, and builds no pool for that (no card is searched)', () => {
    const base = plan();
    expect(base.known('sim', 0)).toBeNull();
    const resume = withPartialBestEntry(emptyPartialBest(base.key, tiny), 'sim', 0, entry(1));
    const resumed = planBestSquads(players, formations, tiny, evos, ltm, { resume });
    expect(resumed.known('sim', 0)).toEqual(entry(1));
    expect(resumed.known('myclub', 0)).toBeNull();
  });

  it('a fully resumed run needs no worker and equals computeBestSquads on the same resume file', async () => {
    const base = plan();
    const resume = withPartialBestEntry(withPartialBestEntry(emptyPartialBest(base.key, tiny), 'sim', 0, entry(1)), 'myclub', 0, entry(2));
    const resumed = planBestSquads(players, formations, tiny, evos, ltm, { resume });
    const log: SquadTask[][] = [];
    const seen: string[] = [];
    const file = await runSquadsParallel({
      fatal: tiny, plan: resumed, size: 4, spawn: inProcess(resumed, log), announceKnown: false, onEntry: (m, i) => seen.push(`${m}${i}`),
    }).promise;
    expect(log).toEqual([]);
    expect(seen).toEqual([]);
    expect(file).toEqual(computeBestSquads(players, formations, tiny, evos, ltm, { resume }));
    expect(file.caps).toEqual({ sim: [tiny.sim.plantillas[0].cap], myclub: [tiny.myclub.plantillas[0].cap] });
  });
});

describe('FatalSquadEntry typing sanity', () => {
  it('assemble keeps the order Sim then My Club', () => {
    const plan = planFatalSquads(players, formations, tiny);
    const e = (rating: number): FatalSquadEntry => ({ formation: null, ids: [], rating, chemistry: 0, stats: null, formationsTried: 0, message: null });
    expect(plan.assemble({ sim: [e(1)], myclub: [e(2)] }).sim[0].rating).toBe(1);
  });
});
