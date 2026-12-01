import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { FatalData, Formation, Player } from '../data/types';
import type { FatalMode } from './fatal';
import {
  completeFromPartial, computeFatalSquads, emptyPartialFatal, fatalFileState, fatalSquadsKey, fillFromDefaults, partialDone,
  readFatalSquads, readPartialFatal, withPartialEntry, FATAL_SQUADS_VERSION, type FatalSquadEntry, type FatalSquadsFile,
} from './fatalSquads';

const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const raw = read('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const formations: Formation[] = read('formations.json');
const fatal: FatalData = read('fatal.json');
const shipped: FatalSquadsFile = read('fatal_squads.json');
const key = fatalSquadsKey(players, fatal);

describe('partial Fatal squads file', () => {
  it('an empty partial file has one empty slot per plantilla and is valid for its key', () => {
    const empty = emptyPartialFatal(key, fatal);
    expect(empty.sim).toHaveLength(fatal.sim.plantillas.length);
    expect(empty.myclub).toHaveLength(fatal.myclub.plantillas.length);
    expect(readPartialFatal(empty, key, fatal)).toEqual(empty);
    expect(fatalFileState(empty, key, fatal)).toBe('partial');
    expect(partialDone(empty)).toBe(0);
  });

  it('a slot done is counted and stored without changing the file it came from', () => {
    const empty = emptyPartialFatal(key, fatal);
    const one = withPartialEntry(empty, 'myclub', 2, shipped.myclub[2]);
    expect(one.myclub[2]).toEqual(shipped.myclub[2]);
    expect(empty.myclub[2]).toBeNull();
    expect(partialDone(one)).toBe(1);
    expect(fatalFileState(one, key, fatal)).toBe('partial');
  });

  it('a file with every slot done is complete, and the shipped file counts as complete', () => {
    expect(fatalFileState(shipped, key, fatal)).toBe('complete');
    expect(completeFromPartial(shipped)).not.toBeNull();
    expect(completeFromPartial(emptyPartialFatal(key, fatal))).toBeNull();
  });

  it('rejects another key, another version, wrong lengths and damaged entries', () => {
    const empty = emptyPartialFatal(key, fatal);
    expect(readPartialFatal(null, key, fatal)).toBeNull();
    expect(readPartialFatal(empty, 'otra', fatal)).toBeNull();
    expect(readPartialFatal({ ...empty, version: FATAL_SQUADS_VERSION + 1 }, key, fatal)).toBeNull();
    expect(readPartialFatal({ ...empty, sim: empty.sim.slice(1) }, key, fatal)).toBeNull();
    expect(readPartialFatal({ ...empty, myclub: empty.myclub.map((_, i) => (i === 0 ? { ids: 'x' } : null)) }, key, fatal)).toBeNull();
    expect(readPartialFatal({ ...empty, sim: 'no' }, key, fatal)).toBeNull();
  });

  it('a partial file is never read as squads (no crash on the empty slots)', () => {
    const one = withPartialEntry(emptyPartialFatal(key, fatal), 'sim', 0, shipped.sim[0]);
    expect(readFatalSquads(one, key, fatal, byId, formations)).toBeNull();
  });

  it('empty slots take the default squads of the same plantillas; the finished ones stay', () => {
    const mine: FatalSquadEntry = { ...shipped.sim[0], rating: 1 };
    const filled = fillFromDefaults(withPartialEntry(emptyPartialFatal(key, fatal), 'sim', 0, mine), shipped, key);
    expect(filled.sim[0]).toEqual(mine);
    expect(filled.sim[1]).toEqual(shipped.sim[1]);
    expect(completeFromPartial(filled)).not.toBeNull();
    // Defaults of other data are never used.
    expect(fillFromDefaults(emptyPartialFatal(key, fatal), { ...shipped, key: 'otra' }, key).sim[1]).toBeNull();
  });
});

describe('computeFatalSquads resume', () => {
  const plantilla = (mode: FatalMode) => fatal[mode].plantillas[0];
  const tiny: FatalData = {
    sim: { ...fatal.sim, plantillas: [plantilla('sim')] }, myclub: { ...fatal.myclub, plantillas: [plantilla('myclub')] },
  };
  const tinyKey = fatalSquadsKey(players, tiny);
  let full: FatalSquadsFile;
  const calls: [FatalMode, number][] = [];
  beforeAll(() => {
    full = computeFatalSquads(players, formations, tiny, undefined, null, { onEntry: (mode, i) => calls.push([mode, i]) });
  }, 600_000);

  it('reports each plantilla as soon as it is done, in order', () => {
    expect(calls).toEqual([['sim', 0], ['myclub', 0]]);
    expect(full.key).toBe(tinyKey);
  });

  it('keeps a finished entry instead of computing it again, and the result equals a full compute', () => {
    const resume = withPartialEntry(emptyPartialFatal(tinyKey, tiny), 'sim', 0, full.sim[0]);
    const seen: [FatalMode, number][] = [];
    const done: number[] = [];
    const resumed = computeFatalSquads(players, formations, tiny, (d, _t, phase) => { if (phase === 'Listo') done.push(d); }, null, {
      resume, onEntry: (mode, i) => seen.push([mode, i]),
    });
    expect(resumed).toEqual(full);
    expect(seen).toEqual([['sim', 0], ['myclub', 0]]);
    expect(done[0]).toBe(1); // the resumed plantilla counts as done at once
  }, 600_000);

  it('does not recompute a resumed entry (a marked entry comes back untouched)', () => {
    const marked: FatalSquadEntry = { ...full.myclub[0], message: 'guardada en otra sesión' };
    const resume = withPartialEntry(withPartialEntry(emptyPartialFatal(tinyKey, tiny), 'sim', 0, full.sim[0]), 'myclub', 0, marked);
    let computing = 0;
    const result = computeFatalSquads(players, formations, tiny, (_d, _t, phase) => { if (phase !== 'Listo') computing += 1; }, null, { resume });
    expect(result.myclub[0]).toEqual(marked);
    expect(computing).toBe(0); // nothing was searched: every plantilla came from the resume file
  });

  it('ignores a resume file of another key', () => {
    const marked: FatalSquadEntry = { ...full.sim[0], message: 'de otros datos' };
    const resume = withPartialEntry(emptyPartialFatal('otra-clave', tiny), 'sim', 0, marked);
    const result = computeFatalSquads(players, formations, { sim: { ...tiny.sim, plantillas: [] }, myclub: { ...tiny.myclub, plantillas: [] } }, undefined, null, { resume });
    expect(result.sim).toEqual([]);
  });
});
