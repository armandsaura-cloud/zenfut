import type { EvoData, FatalData, Formation, LtmData, Player } from '../data/types';
import type { FatalMode } from './fatal';
import { FATAL_MODES, FATAL_SQUADS_VERSION, fnv, fromEntry, type FatalSquadEntry, type FatalSquads, type SlotSquads } from './fatalSquads';
import { BEST_VERSION, type BestTag } from './bestPool';

/**
 * data/fatal_best.json: the 14 "Best" squads (7 plantillas x Sim / My Club) made with every card of the game, LTM at
 * their max rating and every evo at its last level. It never depends on the user's cards. Same entries as
 * fatal_squads.json, plus the cards that are not plain game cards (evolved / LTM-at-cap / elite final stage) stored
 * whole, so the file can be shown without rebuilding the pool (and old files still open after an evo leaves the game).
 */

export interface BestCustomCard { card: Player; tag: BestTag }
export interface BestEntry extends FatalSquadEntry { custom: BestCustomCard[] }
export interface BestSquadsFile {
  version: number;
  bestVersion: number;
  key: string;
  /** Rating cap of each plantilla, to tell whether an old file still lines up with this week's tiles. */
  caps: Record<FatalMode, number[]>;
  sim: BestEntry[];
  myclub: BestEntry[];
}
/**
 * The file with the plantillas done so far (null = not done yet): the work saved between two runs. `updatedAt` (ms) is
 * written by the precompute into the local copy only: it says when the work last moved (never part of the cloud document).
 */
export interface PartialBestFile { version: number; bestVersion: number; key: string; sim: (BestEntry | null)[]; myclub: (BestEntry | null)[]; updatedAt?: number }

/** Tags per plantilla: card id to why it is special. */
export type BestTags = Record<FatalMode, Map<string, BestTag>[]>;
export interface BestView { squads: FatalSquads; tags: BestTags }

/** Fingerprint of what the Best squads depend on: engine versions + cards + week (baseKey) + the evos and LTM rules. */
export function bestSquadsKey(baseKey: string, evos: EvoData, ltm: LtmData): string {
  const evoPart = JSON.stringify([
    evos.standard.map((e) => [e.id, e.name, e.points.length, e.requirements, e.upgrades, e.fullChem]),
    evos.elite.map((e) => [e.id, e.name, e.stages]),
  ]);
  const ltmPart = JSON.stringify(ltm.cards.map((c) => [c.id, c.startRating, c.maxRating, c.statsByRating]));
  const text = `${BEST_VERSION}|${baseKey}|${evoPart}|${ltmPart}`;
  return `best${BEST_VERSION}-${fnv(text, 0x811c9dc5).toString(16)}${fnv(text, 0x01000193).toString(16)}`;
}

const isEntry = (x: unknown): x is BestEntry => {
  const e = x as BestEntry | null;
  return !!e && typeof e === 'object' && Array.isArray(e.ids) && typeof e.formationsTried === 'number' && Array.isArray(e.custom)
    && (e.formation === null || typeof e.formation === 'string')
    && e.custom.every((c) => !!c && typeof c === 'object' && typeof c.card?.id === 'string' && typeof c.tag?.kind === 'string');
};
const isCaps = (x: unknown): boolean => Array.isArray(x) && x.every((n) => typeof n === 'number');

export const isBestFile = (x: unknown): x is BestSquadsFile => {
  const f = x as BestSquadsFile | null;
  return !!f && typeof f === 'object' && f.version === FATAL_SQUADS_VERSION && f.bestVersion === BEST_VERSION && typeof f.key === 'string'
    && isCaps(f.caps?.sim) && isCaps(f.caps?.myclub)
    && Array.isArray(f.sim) && Array.isArray(f.myclub) && f.sim.every(isEntry) && f.myclub.every(isEntry);
};

/** True when the file has one squad per plantilla of this week and the same rating caps. */
export const bestLinesUp = (file: BestSquadsFile, fatal: FatalData): boolean =>
  FATAL_MODES.every((mode) => file[mode].length === fatal[mode].plantillas.length
    && file.caps[mode].length === file[mode].length && file.caps[mode].every((cap, i) => cap === fatal[mode].plantillas[i].cap));

/** The squads of a Best file; null when it is malformed or a card of it is missing. Cards stored in the file win over the game's. */
export function readBest(file: unknown, byId: ReadonlyMap<string, Player>, formations: readonly Formation[]): BestView | null {
  if (!isBestFile(file)) return null;
  const squads: Partial<FatalSquads> = {};
  const tags: Partial<BestTags> = {};
  for (const mode of FATAL_MODES) {
    const results = [];
    const modeTags: Map<string, BestTag>[] = [];
    for (const entry of file[mode]) {
      const custom = new Map(entry.custom.map((c) => [c.card.id, c.card]));
      const result = fromEntry(entry, { get: (id) => custom.get(id) ?? byId.get(id) }, formations);
      if (!result) return null;
      results.push(result);
      modeTags.push(new Map(entry.custom.map((c) => [c.card.id, c.tag])));
    }
    squads[mode] = results;
    tags[mode] = modeTags;
  }
  return { squads: squads as FatalSquads, tags: tags as BestTags };
}

/** How the Best file in hand relates to the data in use: this week's, last week's (still lines up), or nothing usable. */
export type BestStatus = 'ready' | 'old' | 'missing';
export interface BestState { status: BestStatus; view: BestView | null }

export function resolveBest(
  file: unknown, key: string, fatal: FatalData, byId: ReadonlyMap<string, Player>, formations: readonly Formation[],
): BestState {
  const view = readBest(file, byId, formations);
  if (!view || !isBestFile(file)) return { status: 'missing', view: null };
  if (file.key === key) return { status: 'ready', view };
  return bestLinesUp(file, fatal) ? { status: 'old', view } : { status: 'missing', view: null };
}

/** A partial file of this exact version and key with one slot per plantilla; otherwise null. */
export function readPartialBest(file: unknown, key: string, fatal: FatalData): PartialBestFile | null {
  const f = file as PartialBestFile | null;
  if (!f || typeof f !== 'object' || f.version !== FATAL_SQUADS_VERSION || f.bestVersion !== BEST_VERSION || f.key !== key) return null;
  for (const mode of FATAL_MODES) {
    const slots = f[mode];
    if (!Array.isArray(slots) || slots.length !== fatal[mode].plantillas.length || !slots.every((e) => e === null || isEntry(e))) return null;
  }
  return f;
}

export const emptyPartialBest = (key: string, fatal: FatalData): PartialBestFile => ({
  version: FATAL_SQUADS_VERSION, bestVersion: BEST_VERSION, key,
  sim: fatal.sim.plantillas.map(() => null), myclub: fatal.myclub.plantillas.map(() => null),
});

export const withPartialBestEntry = (file: PartialBestFile, mode: FatalMode, index: number, entry: BestEntry): PartialBestFile =>
  ({ ...file, [mode]: file[mode].map((e, i) => (i === index ? entry : e)) });

/** A partial file shown tile by tile: the finished plantillas (null = not done) and the tags of their special cards. */
export function readPartialBestSlots(file: PartialBestFile, byId: ReadonlyMap<string, Player>, formations: readonly Formation[]): { squads: SlotSquads; tags: BestTags } {
  const squads: Partial<SlotSquads> = {};
  const tags: Partial<BestTags> = {};
  for (const mode of FATAL_MODES) {
    squads[mode] = file[mode].map((entry) => {
      if (!entry) return null;
      const custom = new Map(entry.custom.map((c) => [c.card.id, c.card]));
      return fromEntry(entry, { get: (id) => custom.get(id) ?? byId.get(id) }, formations);
    });
    tags[mode] = file[mode].map((entry) => new Map((entry?.custom ?? []).map((c) => [c.card.id, c.tag])));
  }
  return { squads: squads as SlotSquads, tags: tags as BestTags };
}

/** A file that may hold Best squads (the update folder's partial copy, or what the cloud has) and whether its author is still computing. */
export interface BestCandidate { file: unknown; computing: boolean }
/** What the Best tab shows: this week's complete set, last week's, the plantillas done so far, or nothing. */
export interface BestShown {
  status: BestStatus | 'partial';
  /** Per plantilla; null = "Generando…". Null as a whole = nothing to show. */
  squads: SlotSquads | null;
  tags: BestTags | null;
  /** Only while `status` is 'partial': how many are done and whether somebody is computing the rest right now. */
  progress: { done: number; total: number; computing: boolean } | null;
}

const slotCount = (f: PartialBestFile): number => f.sim.length + f.myclub.length;
const doneSlots = (f: PartialBestFile): number => f.sim.concat(f.myclub).filter((e) => e !== null).length;

/**
 * Picks what to show from the shipped file and the extra candidates (cloud / update-folder partial): a complete file of this
 * key wins, then the candidate with most plantillas done (a partial of this key is shown as soon as one plantilla is done,
 * or while its author is computing), then last week's file, then nothing.
 */
export function chooseBest(
  shipped: BestState, candidates: readonly BestCandidate[], key: string, fatal: FatalData,
  byId: ReadonlyMap<string, Player>, formations: readonly Formation[],
): BestShown {
  const ready = (state: BestState): BestShown | null =>
    state.status === 'ready' && state.view ? { status: 'ready', squads: state.view.squads, tags: state.view.tags, progress: null } : null;
  const complete = ready(shipped) ?? candidates.map((c) => ready(resolveBest(c.file, key, fatal, byId, formations))).find((s) => s !== null);
  if (complete) return complete;

  let best: { file: PartialBestFile; computing: boolean } | null = null;
  for (const c of candidates) {
    const file = readPartialBest(c.file, key, fatal);
    if (!file || (doneSlots(file) === 0 && !c.computing)) continue;
    if (!best || doneSlots(file) > doneSlots(best.file) || (doneSlots(file) === doneSlots(best.file) && c.computing && !best.computing)) best = { file, computing: c.computing };
  }
  if (best) {
    const { squads, tags } = readPartialBestSlots(best.file, byId, formations);
    return { status: 'partial', squads, tags, progress: { done: doneSlots(best.file), total: slotCount(best.file), computing: best.computing } };
  }
  return { status: shipped.status, squads: shipped.view?.squads ?? null, tags: shipped.view?.tags ?? null, progress: null };
}
