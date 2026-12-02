import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as daily from '../../daily';
import type { Formation, Sbc, SbcData } from '../../data/types';
import { buildSolutionsFile, listSbcs, sbcDefinitionKey, solveSbcEntry, type SbcSolutionEntry } from '../../engine/sbcSolutions';
import { rowsToPlayers } from '../../data/store';

interface PlayersFile { cols: string[]; rows: unknown[][] }
interface FakeIO { store: { readJson(p: string): Promise<unknown> }; bundled: { readJson(f: string): Promise<unknown> } }
interface SbcPlan { sbcs: Sbc[]; entries: Map<number, SbcSolutionEntry>; pending: { sbcId: number }[] }
const require = createRequire(import.meta.url);
const { planSbc } = require('../../../tools/daily/lib/sbc.cjs') as {
  planSbc(o: { io: FakeIO; dir: string; previousDir: string | null; force: boolean; daily: typeof daily }): Promise<SbcPlan>;
};

const dataDir = resolve(__dirname, '../../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const players = load<PlayersFile>('players.json');
const formations = load<Formation[]>('formations.json');
const all = listSbcs(load<SbcData>('sbcs.json'));
const smallA = all.find((s) => s.id === 10022) as Sbc;
const smallB = all.find((s) => s.id === 100029) as Sbc;
const cards = rowsToPlayers(players.cols, players.rows);
const entryA = solveSbcEntry(cards, formations, smallA, undefined, '2026-11-01');
const entryB = solveSbcEntry(cards, formations, smallB, undefined, '2026-11-01');

/** players.json of the next day: every card plus a new one (a copy of the first card with another id). */
const withNewCard = (): PlayersFile => {
  const id = players.cols.indexOf('id');
  return { cols: players.cols, rows: [...players.rows, players.rows[0].map((v, i) => (i === id ? 'zz-new-card' : v))] };
};

/** A runner state with the previous version (its sbc_solutions.json) and today's version (new data, no solutions yet). */
function fakeIO(today: { players: PlayersFile; sbcs: Sbc[] }, previousSolutions: unknown): FakeIO {
  const files: Record<string, unknown> = {
    'versions/v2/players.json': today.players,
    'versions/v2/sbcs.json': { groups: [], standalone: today.sbcs },
    'versions/v1/sbc_solutions.json': previousSolutions,
  };
  return {
    store: { readJson: async (p) => files[p] ?? null },
    bundled: { readJson: async (f) => { if (f === 'formations.json') return formations; throw new Error('absent'); } },
  };
}
const plan = (io: FakeIO, force = false) => planSbc({ io, dir: 'versions/v2', previousDir: 'versions/v1', force, daily });

describe('daily job: which SBC need solving (need_sbc = pending.length > 0)', () => {
  const previous = buildSolutionsFile(new Map([[smallA.id, entryA], [smallB.id, entryB]]));

  it('new cards alone solve nothing: every frozen solution is carried over', async () => {
    const result = await plan(fakeIO({ players: withNewCard(), sbcs: [smallA, smallB] }, previous));
    expect(result.pending).toEqual([]);
    expect(result.entries.get(smallB.id)).toEqual(entryB);
  });

  it('a new SBC or a changed one is solved; the others are kept', async () => {
    const changed = { ...smallA, formation: smallA.formation === '4-4-2' ? '4-3-3' : '4-4-2' };
    const fresh = { ...smallB, id: 999_999_001 };
    const result = await plan(fakeIO({ players: withNewCard(), sbcs: [changed, smallB, fresh] }, previous));
    expect(result.pending).toEqual([{ sbcId: smallA.id }, { sbcId: fresh.id }]);
    expect([...result.entries.keys()]).toEqual([smallB.id]);
  });

  it('no earlier file: everything is solved', async () => {
    expect((await plan(fakeIO({ players: players, sbcs: [smallA, smallB] }, null))).pending).toHaveLength(2);
  });

  it('a legacy file of the same cards is upgraded in place, without solving', async () => {
    const legacy = buildSolutionsFile(new Map([[smallB.id, { key: entryB.key, result: entryB.result }]]));
    const result = await plan(fakeIO({ players, sbcs: [smallB] }, legacy));
    expect(result.pending).toEqual([]);
    expect(result.entries.get(smallB.id)?.defKey).toBe(sbcDefinitionKey(smallB, formations));
  });

  it('--force (force_all) re-solves every SBC, frozen or not', async () => {
    expect((await plan(fakeIO({ players, sbcs: [smallA, smallB] }, previous), true)).pending).toHaveLength(2);
  });

  it('the worker writes frozen entries dated with the day of the run', () => {
    const solve = daily.createSbcSolver({ players, formations, sbcs: [smallB], solvedAt: '2026-12-24' });
    let reply: unknown = null;
    solve({ type: 'poolTask', id: 1, task: { sbcId: smallB.id } }, (m) => { reply = m; });
    expect(reply).toMatchObject({ type: 'poolDone', result: { defKey: entryB.defKey, solvedAt: '2026-12-24', key: entryB.key } });
  });
});
