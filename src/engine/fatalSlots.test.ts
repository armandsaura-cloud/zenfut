import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rowsToPlayers } from '../data/store';
import type { FatalData, Formation, Player } from '../data/types';
import { mineFlags } from '../lib/fatal/fatalTiles';
import { readFatalSquads, readPartialFatal, readPartialSlots, slotsDone, type FatalSquadsFile, type PartialFatalSquadsFile } from './fatalSquads';

const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const raw = read('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const fatal: FatalData = read('fatal.json');
const formations: Formation[] = read('formations.json');
const shipped: FatalSquadsFile = read('fatal_squads.json');

// The shipped file may belong to older data than players.json: these tests only need entries that read.
const usable = readFatalSquads(shipped, shipped.key, fatal, byId, formations, null, []) !== null;
const partial = (doneSim: number, doneMyclub: number): PartialFatalSquadsFile => ({
  ...shipped, sim: shipped.sim.map((e, i) => (i < doneSim ? e : null)), myclub: shipped.myclub.map((e, i) => (i < doneMyclub ? e : null)),
});

describe.skipIf(!usable)('progressive tiles (partial squads)', () => {
  it('shows only the finished plantillas; the rest are null (a «Generando…» tile), never a default squad', () => {
    const slots = readPartialSlots(partial(3, 1), fatal, byId, formations);
    expect(slotsDone(slots)).toBe(4);
    expect(slots.sim.map((r) => r !== null)).toEqual([true, true, true, false, false, false, false]);
    expect(slots.myclub.map((r) => r !== null)).toEqual([true, false, false, false, false, false, false]);
  });

  it('a missing file means nothing is done; a complete file means everything is', () => {
    expect(slotsDone(readPartialSlots(null, fatal, byId, formations))).toBe(0);
    expect(slotsDone(readPartialSlots(partial(7, 7), fatal, byId, formations))).toBe(14);
    expect(slotsDone(null)).toBe(0);
  });

  it('an entry whose card is gone counts as not done instead of breaking the others', () => {
    const broken = partial(2, 0);
    broken.sim[0] = { ...broken.sim[0]!, ids: ['no-such-card', ...broken.sim[0]!.ids.slice(1)] };
    expect(readPartialSlots(broken, fatal, byId, formations).sim.map((r) => r !== null).slice(0, 2)).toEqual([false, true]);
  });

  it('reads a partial of its own key only (what the cloud / cache hand over)', () => {
    expect(readPartialFatal(partial(2, 2), shipped.key, fatal)).not.toBeNull();
    expect(readPartialFatal(partial(2, 2), `${shipped.key}x`, fatal)).toBeNull();
  });

  it('mineFlags ignores the plantillas that are not done', () => {
    const flags = mineFlags(readPartialSlots(partial(2, 0), fatal, byId, formations), byId);
    expect(flags.sim).toEqual(Array(7).fill(false));
    expect(mineFlags(null, byId)).toEqual({ sim: [], myclub: [] });
  });
});
