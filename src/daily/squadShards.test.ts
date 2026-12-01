import { describe, expect, it } from 'vitest';
import type { FatalData } from '../data/types';
import { allSquadTasks, type SquadPlan } from '../engine/squadPlan';
import { interleavedTasks, mergeShards, parseOnly, parseShard, shardFile, taskId, type ShardSlots } from './squadShards';

const plantillas = (n: number) => Array.from({ length: n }, (_, i) => ({ cap: 80 + i })) as unknown as FatalData['sim']['plantillas'];
/** 7 plantillas in each mode, like the real data. */
const fatal = { sim: { plantillas: plantillas(7) }, myclub: { plantillas: plantillas(7) } } as unknown as FatalData;

interface Entry { ids: string[]; n: number }
const KEY = 'fake-key';
/** A deterministic fake plan: the entry depends only on (mode, index), like the real ones. */
const plan: Pick<SquadPlan<Entry, { key: string; sim: Entry[]; myclub: Entry[] }>, 'key' | 'assemble' | 'compute'> = {
  key: KEY,
  compute: (mode, index) => ({ ids: [`${mode}-${index}`], n: index * (mode === 'sim' ? 1 : 10) }),
  assemble: (entries) => ({ key: KEY, sim: [...entries.sim], myclub: [...entries.myclub] }),
};

function runShard(tasks: { mode: 'sim' | 'myclub'; index: number }[]): ShardSlots<Entry> {
  return shardFile(KEY, fatal, new Map(tasks.map((t) => [taskId(t), plan.compute(t.mode, t.index)])));
}

describe('squad shards', () => {
  it('interleaves Sim and My Club and covers all 14 plantillas once', () => {
    const tasks = interleavedTasks(fatal);
    expect(tasks.slice(0, 4).map(taskId)).toEqual(['sim:0', 'myclub:0', 'myclub:1', 'sim:1']);
    expect(new Set(tasks.map(taskId)).size).toBe(14);
    expect(tasks.map(taskId).sort()).toEqual(allSquadTasks(fatal).map(taskId).sort());
  });

  it('parseOnly accepts plantillas of this data and rejects the rest', () => {
    expect(parseOnly('sim:0, myclub:3,sim:0', fatal).map(taskId)).toEqual(['sim:0', 'myclub:3']);
    expect(() => parseOnly('sim:7', fatal)).toThrow(/no existe/);
    expect(() => parseOnly('other:1', fatal)).toThrow(/no válida/);
    expect(() => parseOnly(' ', fatal)).toThrow(/vacío/);
  });

  it('an even split gives each shard both modes', () => {
    for (const i of [0, 1]) expect(new Set(parseShard(`${i}/2`, fatal).map((t) => t.mode)).size).toBe(2);
  });

  it('parseShard splits the 14 plantillas into disjoint parts that add up to all of them', () => {
    for (const n of [1, 2, 3, 5, 14, 20]) {
      const parts = Array.from({ length: n }, (_, i) => parseShard(`${i}/${n}`, fatal).map(taskId));
      expect(parts.flat().sort()).toEqual(allSquadTasks(fatal).map(taskId).sort());
    }
    expect(() => parseShard('3/3', fatal)).toThrow(/entre 0 y n-1/);
    expect(() => parseShard('x', fatal)).toThrow(/no válido/);
  });

  it('merged shards give exactly the JSON of an unsharded run, whatever the split or order', () => {
    const all = allSquadTasks(fatal);
    const unsharded = plan.assemble({ sim: all.filter((t) => t.mode === 'sim').map((t) => plan.compute(t.mode, t.index)), myclub: all.filter((t) => t.mode === 'myclub').map((t) => plan.compute(t.mode, t.index)) });
    for (const n of [2, 3, 4]) {
      const shards = Array.from({ length: n }, (_, i) => runShard(parseShard(`${i}/${n}`, fatal))).reverse();
      expect(JSON.stringify(mergeShards(plan, fatal, shards))).toBe(JSON.stringify(unsharded));
    }
    // --best-only pieces too, overlapping with identical content
    const pieces = [runShard(parseOnly('sim:0,sim:1,sim:2,sim:3,sim:4,sim:5,sim:6,myclub:0', fatal)), runShard(parseOnly('myclub:0,myclub:1,myclub:2,myclub:3,myclub:4,myclub:5,myclub:6', fatal))];
    expect(JSON.stringify(mergeShards(plan, fatal, pieces))).toBe(JSON.stringify(unsharded));
  });

  it('refuses a merge with a missing plantilla, a wrong key or conflicting entries', () => {
    expect(() => mergeShards(plan, fatal, [runShard(parseShard('0/2', fatal))])).toThrow(/faltan plantillas/);
    expect(() => mergeShards(plan, fatal, [{ ...runShard(parseShard('0/1', fatal)), key: 'other' }])).toThrow(/clave distinta/);
    const a = runShard(parseShard('0/1', fatal));
    const b = { ...a, sim: a.sim.map((e, i) => (i === 0 && e ? { ...e, n: 99 } : e)) };
    expect(() => mergeShards(plan, fatal, [a, b])).toThrow(/difiere/);
    expect(() => mergeShards(plan, fatal, [])).toThrow(/no hay partes/);
  });
});
