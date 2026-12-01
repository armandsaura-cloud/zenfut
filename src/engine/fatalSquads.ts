import type { FatalData, FatalPlantilla, Formation, LtmData, Player } from '../data/types';
import type { FatalMode, WinStats } from './fatal';
import { ltmCardsForCap } from './ltm';
import { generate, type GeneratorResult } from './optimizer';
import { runPlanSequential, type SquadPlan } from './squadPlan';
import { betterOf, resultScore } from './squadRank';

/**
 * The 14 automatic Fatal squads (7 caps × Sim / My Club), computed once per data version instead of on every visit:
 * at build time (data/fatal_squads.json), by the daily updater (in a worker thread) and, as a last resort, by the app
 * in a Web Worker. A file is only used when its key matches the data it was computed from.
 */

/**
 * Bump when the optimizer changes its results, so old files are recomputed (the Best files check it too).
 * 8: Fatal Sim keeps its common random numbers across void combats (every combat consumes 4 draws).
 */
export const FATAL_SQUADS_VERSION = 8;
const SEED = 27;
export const FATAL_MODES: readonly FatalMode[] = ['sim', 'myclub'];
/** Fatal My Club plantillas with a rating cap allow at most 5 icons (the uncapped one has no limit). */
export const MYCLUB_MAX_ICONS = 5;
const NO_CAP = 99;
export const fatalMaxIcons = (mode: FatalMode, cap: number): number | undefined =>
  (mode === 'myclub' && cap < NO_CAP ? MYCLUB_MAX_ICONS : undefined);

/** A squad as stored on disk: card ids and the formation by name (the cards are looked up in players.json). */
export interface FatalSquadEntry {
  formation: string | null;
  ids: string[];
  rating: number;
  chemistry: number;
  stats: WinStats | null;
  formationsTried: number;
  message: string | null;
}
export interface FatalSquadsFile { version: number; key: string; sim: FatalSquadEntry[]; myclub: FatalSquadEntry[] }
export type FatalSquads = Record<FatalMode, GeneratorResult[]>;
/** The user's LTM cards and saved ratings: their squads use them (a maxed LTM card can be lowered to the cap). */
export interface LtmChoice { ltm: LtmData; ratings: Readonly<Record<string, number>> }

/** "id:rating" of every LTM card the user has moved from its start rating; '' = the default (precomputed) squads. */
export function ltmSignature(choice: LtmChoice | null | undefined): string {
  if (!choice) return '';
  return choice.ltm.cards.filter((c) => (choice.ratings[c.id] ?? c.startRating) !== c.startRating)
    .map((c) => `${c.id}:${choice.ratings[c.id]}`).sort().join(',');
}

/**
 * "id:rating.att.ctl.def.color.specialChem" of every evolved card the user added: part of the key, so another evo
 * recomputes. Everything an evo changes on the card is in it (the rest is the base card, already in the base key); the
 * special chemistry matters because a maxed full-chem evo plays at full chemistry in any slot.
 */
export function evoSignature(evoCards: readonly Player[] | null | undefined): string {
  return (evoCards ?? []).map((c) => `${c.id}:${c.rating}.${c.att}.${c.ctl}.${c.def}.${c.color}.${c.specialChem}`).sort().join(',');
}

/**
 * Fingerprint of the LTM cards (ltm.json) the personal squads are made from: whenever the user has cards of their own,
 * every LTM card enters the pool at its saved (or start) rating with the stats of ltm.json, so new LTM data recomputes.
 */
export function ltmDataSignature(choice: LtmChoice | null | undefined): string {
  if (!choice) return '';
  const text = JSON.stringify(choice.ltm.cards);
  return `${fnv(text, 0x811c9dc5).toString(16)}${fnv(text, 0x01000193).toString(16)}`;
}

/**
 * Everything of the user's that changes the pool: LTM ratings, evolved cards and missing cards ('' when none = the
 * default squads, so the shipped file stays valid). A non-empty signature also carries the LTM data it was made from.
 */
export function userCardsSignature(
  choice: LtmChoice | null | undefined, evoCards: readonly Player[] | null | undefined, missingIds: readonly string[] = [],
): string {
  const evo = evoSignature(evoCards);
  const base = evo ? `${ltmSignature(choice)}|evo|${evo}` : ltmSignature(choice);
  const missing = missingSignature(missingIds);
  const user = missing ? `${base}|miss|${missing}` : base;
  const ltmData = ltmDataSignature(choice);
  return user && ltmData ? `${user}|ltmdata|${ltmData}` : user;
}

/** The sorted ids of the cards the user does not own ('' when none): another set recomputes the squads. */
export function missingSignature(missingIds: readonly string[] | null | undefined): string {
  return [...new Set(missingIds ?? [])].sort().join(',');
}
export type FatalSquadsProgress = (done: number, total: number, phase: string, fraction: number) => void;

/** FNV-1a (32-bit) of a string, from a given offset basis. */
export function fnv(text: string, basis: number): number {
  let h = basis >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Fingerprint of everything the squads depend on: engine version, cards (all fields) and the week's plantillas. */
export function fatalSquadsKey(players: readonly Player[], fatal: FatalData, ltmSig = ''): string {
  const text = `${FATAL_SQUADS_VERSION}|${JSON.stringify(fatal)}|${JSON.stringify(players)}`;
  return withLtmKey(`${FATAL_SQUADS_VERSION}-${fnv(text, 0x811c9dc5).toString(16)}${fnv(text, 0x01000193).toString(16)}-${players.length}`, ltmSig);
}

/** The key of the squads made with the user's LTM ratings, from the key of the default ones (no rehash of the cards). */
export const withLtmKey = (baseKey: string, ltmSig: string): string =>
  (ltmSig ? `${baseKey}~ltm${fnv(ltmSig, 0x811c9dc5).toString(16)}` : baseKey);

export function toEntry(r: GeneratorResult): FatalSquadEntry {
  return {
    formation: r.formation?.name ?? null,
    ids: r.option?.players.map((p) => p.id) ?? [],
    rating: r.option?.rating ?? 0,
    chemistry: r.option?.chemistry ?? 0,
    stats: r.option?.stats ?? null,
    formationsTried: r.formationsTried,
    message: r.message,
  };
}

/** Where a stored squad finds its cards by id (the game cards, or the user's LTM cards as they play under a cap). */
export interface CardLookup { get(id: string): Player | undefined }

/** Back to a GeneratorResult; null when a card or the formation no longer exists (the file is then stale). */
export function fromEntry(e: FatalSquadEntry, byId: CardLookup, formations: readonly Formation[]): GeneratorResult | null {
  const formation = e.formation === null ? null : formations.find((f) => f.name === e.formation) ?? null;
  if (e.formation !== null && !formation) return null;
  if (!formation || !e.stats || !e.ids.length) {
    return { option: null, formation, formationsTried: e.formationsTried, message: e.message };
  }
  const players = e.ids.map((id) => byId.get(id));
  if (players.some((p) => !p) || players.length !== formation.slots.length) return null;
  return {
    option: { players: players as Player[], chemistry: e.chemistry, rating: e.rating, stats: e.stats },
    formation, formationsTried: e.formationsTried, message: e.message,
  };
}

/** The best squad for one plantilla: every card (and every rival card) at or below the cap, the week's bonuses applied. */
export function fatalSquad(
  players: readonly Player[], formations: readonly Formation[], mode: FatalMode, p: FatalPlantilla,
  onProgress?: (phase: string, fraction: number) => void, poolOverrides: readonly Player[] = [],
  poolAdditions: readonly Player[] = [], excludeIds: readonly string[] = [],
): GeneratorResult {
  return generate(players, formations, {
    formation: null, ovrMin: 0, ovrMax: p.cap, bonuses: p.bonuses, mode, opponentMaxOvr: p.cap, seed: SEED,
    maxIcons: fatalMaxIcons(mode, p.cap), poolOverrides, poolAdditions, excludeIds,
  }, onProgress);
}

/**
 * True when the user's cards change the pool under `cap`: an LTM card that differs from the game card (and either of
 * them plays under the cap), or an evolved card at or below the cap. Otherwise the squad is the default one.
 */
export function userCardsChangePool(
  byId: ReadonlyMap<string, Player>, overrides: readonly Player[], additions: readonly Player[], cap: number,
): boolean {
  if (additions.some((c) => c.rating <= cap)) return true;
  return overrides.some((o) => {
    const base = byId.get(o.id);
    return base !== o && (o.rating <= cap || (base !== undefined && base.rating <= cap));
  });
}

export interface ComputeOptions {
  /** The user's evolved cards, added to their pool (the originals stay). */
  evoCards?: readonly Player[];
  /** The default squads file; its entries are reused for the plantillas the user's cards do not touch. */
  defaults?: unknown;
  /** Card ids the user does not own: never in their squads (a default squad using one is recomputed). */
  missingIds?: readonly string[];
  /** A partial file of the SAME key (see readPartialFatal): its finished entries are reused, not computed again. */
  resume?: unknown;
  /** Called as soon as each plantilla is done (computed or reused), so a caller can save the work done so far. */
  onEntry?: (mode: FatalMode, index: number, entry: FatalSquadEntry) => void;
}

/** True when the default squad uses a card the user does not own (so it must be recomputed without it). */
export function squadUsesMissing(entry: FatalSquadEntry, missing: ReadonlySet<string>): boolean {
  return missing.size > 0 && entry.ids.some((id) => missing.has(id));
}

const reusableDefaults = (defaults: FatalSquadsFile | null, fatal: FatalData, mode: FatalMode): FatalSquadEntry[] | null =>
  (defaults && defaults[mode].length === fatal[mode].plantillas.length ? defaults[mode] : null);

/**
 * The default squad of a plantilla as the user can field it, or null: it uses a card the user does not own, or an LTM
 * card the user plays at another rating than the game card (its stored stats would not be theirs).
 */
export function fieldableDefault(
  entry: FatalSquadEntry | null | undefined, missing: ReadonlySet<string>, overrides: readonly Player[],
  byId: ReadonlyMap<string, Player>, formations: readonly Formation[],
): GeneratorResult | null {
  if (!entry || squadUsesMissing(entry, missing)) return null;
  const changed = new Set(overrides.filter((o) => byId.get(o.id) !== o).map((o) => o.id));
  return entry.ids.some((id) => changed.has(id)) ? null : fromEntry(entry, byId, formations);
}

/** The plan of the 14 squads: which plantillas are known (resumed / default) and how to search one. See squadPlan.ts. */
export interface FatalPlanOptions extends ComputeOptions {
  /** fatalSquadsKey(players, fatal) when the caller already has it (it hashes every card, so it is not recomputed). */
  baseKey?: string;
}

export function planFatalSquads(
  players: readonly Player[], formations: readonly Formation[], fatal: FatalData, ltm?: LtmChoice | null,
  options: FatalPlanOptions = {},
): SquadPlan<FatalSquadEntry, FatalSquadsFile> {
  const total = FATAL_MODES.reduce((n, m) => n + fatal[m].plantillas.length, 0);
  const evoCards = options.evoCards ?? [];
  const missingIds = [...new Set(options.missingIds ?? [])];
  const missing = new Set(missingIds);
  const sig = userCardsSignature(ltm, evoCards, missingIds);
  const byId = new Map(players.map((pl) => [pl.id, pl]));
  const baseKey = options.baseKey ?? fatalSquadsKey(players, fatal);
  const defaults = isFile(options.defaults) && options.defaults.key === baseKey ? options.defaults : null;
  const key = withLtmKey(baseKey, sig);
  const resume = readPartialFatal(options.resume, key, fatal);
  // Only the user's own cards change the pool (never the rivals'); the default squads use the game cards.
  const overridesFor = (cap: number) => (ltm && sig ? ltmCardsForCap(ltm.ltm, byId, ltm.ratings, cap) : []);
  return {
    key, total,
    known(mode, i) {
      const resumed = resume?.[mode][i] ?? null;
      if (resumed) return resumed;
      const reusable = reusableDefaults(defaults, fatal, mode);
      const cap = fatal[mode].plantillas[i].cap;
      const reuse = reusable && !userCardsChangePool(byId, overridesFor(cap), evoCards, cap) && !squadUsesMissing(reusable[i], missing);
      return reuse ? reusable[i] : null;
    },
    compute: (mode, i, onProgress) => {
      const p = fatal[mode].plantillas[i];
      const overrides = overridesFor(p.cap);
      const found = fatalSquad(players, formations, mode, p, onProgress, overrides, evoCards, missingIds);
      // The bigger pool (evos, LTM) can make the search land below the default squad: keep that one when the user can field it.
      const fallback = fieldableDefault(reusableDefaults(defaults, fatal, mode)?.[i], missing, overrides, byId, formations);
      return toEntry(betterOf(found, fallback, (r) => resultScore(mode, p.bonuses, r)));
    },
    assemble: (entries) => ({ version: FATAL_SQUADS_VERSION, key, sim: [...entries.sim], myclub: [...entries.myclub] }),
  };
}

/** One plantilla on its own (no resume / defaults): the same entry computeFatalSquads gives for it. */
export const computeFatalEntry = (
  players: readonly Player[], formations: readonly Formation[], fatal: FatalData, mode: FatalMode, index: number,
  ltm?: LtmChoice | null, options: ComputeOptions = {},
): FatalSquadEntry => planFatalSquads(players, formations, fatal, ltm, { ...options, resume: undefined, defaults: undefined }).compute(mode, index);

/** All 14 squads (Sim first, then My Club) for the data given; deterministic for the same input. */
export function computeFatalSquads(
  players: readonly Player[], formations: readonly Formation[], fatal: FatalData, onProgress?: FatalSquadsProgress,
  ltm?: LtmChoice | null, options: ComputeOptions = {},
): FatalSquadsFile {
  const plan = planFatalSquads(players, formations, fatal, ltm, options);
  return runPlanSequential(fatal, plan, { onProgress, onEntry: options.onEntry, announceKnown: true });
}

const isEntry = (x: unknown): x is FatalSquadEntry => {
  const e = x as FatalSquadEntry | null;
  return !!e && typeof e === 'object' && Array.isArray(e.ids) && typeof e.formationsTried === 'number'
    && (e.formation === null || typeof e.formation === 'string');
};

const isFile = (x: unknown): x is FatalSquadsFile => {
  const f = x as FatalSquadsFile | null;
  return !!f && typeof f === 'object' && f.version === FATAL_SQUADS_VERSION && typeof f.key === 'string'
    && Array.isArray(f.sim) && Array.isArray(f.myclub) && f.sim.every(isEntry) && f.myclub.every(isEntry);
};

/** A file of one key with the plantillas done so far (null = not done yet): the work saved between two sessions. */
export interface PartialFatalSquadsFile { version: number; key: string; sim: (FatalSquadEntry | null)[]; myclub: (FatalSquadEntry | null)[] }

/** The partial file when it is of this exact version and key and has one slot per plantilla; otherwise null. */
export function readPartialFatal(file: unknown, key: string, fatal: FatalData): PartialFatalSquadsFile | null {
  const f = file as PartialFatalSquadsFile | null;
  if (!f || typeof f !== 'object' || f.version !== FATAL_SQUADS_VERSION || f.key !== key) return null;
  for (const mode of FATAL_MODES) {
    const slots = f[mode];
    if (!Array.isArray(slots) || slots.length !== fatal[mode].plantillas.length || !slots.every((e) => e === null || isEntry(e))) return null;
  }
  return f;
}

/** A partial file with nothing done yet. */
export const emptyPartialFatal = (key: string, fatal: FatalData): PartialFatalSquadsFile => ({
  version: FATAL_SQUADS_VERSION, key,
  sim: fatal.sim.plantillas.map(() => null), myclub: fatal.myclub.plantillas.map(() => null),
});

/** The partial file with one more plantilla done (a new object). */
export function withPartialEntry(file: PartialFatalSquadsFile, mode: FatalMode, index: number, entry: FatalSquadEntry): PartialFatalSquadsFile {
  return { ...file, [mode]: file[mode].map((e, i) => (i === index ? entry : e)) };
}

/** How many plantillas of a partial file are done. */
export const partialDone = (file: PartialFatalSquadsFile): number =>
  FATAL_MODES.reduce((n, mode) => n + file[mode].filter((e) => e !== null).length, 0);

/** The complete file when every slot of the partial one is done, else null. */
export function completeFromPartial(file: PartialFatalSquadsFile): FatalSquadsFile | null {
  const { sim, myclub } = file;
  return sim.every((e) => e !== null) && myclub.every((e) => e !== null) ? { ...file, sim, myclub } as FatalSquadsFile : null;
}

/** The partial file with its empty slots filled from the default squads of the same plantillas (null slots stay when there are none). */
export function fillFromDefaults(file: PartialFatalSquadsFile, defaults: unknown, baseKey: string): PartialFatalSquadsFile {
  if (!isFile(defaults) || defaults.key !== baseKey) return file;
  const fill = (mode: FatalMode) => file[mode].map((e, i) => e ?? (defaults[mode].length === file[mode].length ? defaults[mode][i] : null));
  return { ...file, sim: fill('sim'), myclub: fill('myclub') };
}

/** 'complete' = a whole file of this key, 'partial' = some plantillas done, 'none' = nothing usable. */
export function fatalFileState(file: unknown, key: string, fatal: FatalData): 'complete' | 'partial' | 'none' {
  const partial = readPartialFatal(file, key, fatal);
  if (!partial) return 'none';
  return completeFromPartial(partial) ? 'complete' : 'partial';
}

/**
 * The cards of one plantilla: with the user's LTM ratings, each LTM card as it plays under that cap (a maxed one at
 * min(max, cap), e.g. 96 in the uncapped plantilla), so the squad shows the rating and stats it was computed with.
 */
/** The cards as the user plays them in one plantilla: LTM at their rating for this cap, their evolved cards, the rest. */
export function plantillaCards(
  byId: ReadonlyMap<string, Player>, ltm: LtmChoice | null | undefined, evoCards: readonly Player[], cap: number,
): CardLookup {
  const hasLtm = ltmSignature(ltm) !== '';
  if (!hasLtm && evoCards.length === 0) return byId;
  const ltmCards = new Map((hasLtm ? ltmCardsForCap(ltm!.ltm, byId, ltm!.ratings, cap) : []).map((p) => [p.id, p]));
  // Evolved ids (e.g. "<id>evo3") are not in the game data: they come from the user's own evolved cards.
  const evo = new Map(evoCards.map((p) => [p.id, p]));
  return { get: (id) => ltmCards.get(id) ?? evo.get(id) ?? byId.get(id) };
}

/**
 * The squads of a stored file when it was computed from exactly this data (same key, same number of plantillas, every
 * card still there); otherwise null and the caller computes them again. `ltm` = the user's LTM ratings the file was
 * computed with (its key carries them), `evoCards` = the user's evolved cards: the LTM cards come back at the rating they play at in each plantilla.
 */
export function readFatalSquads(
  file: unknown, key: string, fatal: FatalData, byId: ReadonlyMap<string, Player>, formations: readonly Formation[],
  ltm?: LtmChoice | null, evoCards: readonly Player[] = [],
): FatalSquads | null {
  if (!isFile(file) || file.key !== key) return null;
  const out: Partial<FatalSquads> = {};
  for (const mode of FATAL_MODES) {
    if (file[mode].length !== fatal[mode].plantillas.length) return null;
    const results = file[mode].map((e, i) => fromEntry(e, plantillaCards(byId, ltm, evoCards, fatal[mode].plantillas[i].cap), formations));
    if (results.some((r) => r === null)) return null;
    out[mode] = results as GeneratorResult[];
  }
  return out as FatalSquads;
}

/** The squads shown tile by tile: null = that plantilla is not done yet (a "Generando…" tile), never a default squad. */
export type SlotSquads = Record<FatalMode, (GeneratorResult | null)[]>;

/** How many plantillas of the slots are done. */
export const slotsDone = (slots: SlotSquads | null): number =>
  slots ? FATAL_MODES.reduce((n, mode) => n + slots[mode].filter((r) => r !== null).length, 0) : 0;

/**
 * The finished plantillas of a partial file (null file = none), each read like readFatalSquads reads a whole one; an entry
 * that no longer reads (a card or formation is gone) counts as not done. Nothing is filled from the default squads.
 */
export function readPartialSlots(
  file: PartialFatalSquadsFile | null, fatal: FatalData, byId: ReadonlyMap<string, Player>, formations: readonly Formation[],
  ltm?: LtmChoice | null, evoCards: readonly Player[] = [],
): SlotSquads {
  const slot = (mode: FatalMode, i: number): GeneratorResult | null => {
    const entry = file?.[mode][i];
    return entry ? fromEntry(entry, plantillaCards(byId, ltm, evoCards, fatal[mode].plantillas[i].cap), formations) : null;
  };
  const mode = (m: FatalMode) => fatal[m].plantillas.map((_, i) => slot(m, i));
  return { sim: mode('sim'), myclub: mode('myclub') };
}

/**
 * The user's squads with each plantilla raised to the default squad when that one scores higher and the user can field
 * it (files computed before that rule, see planFatalSquads). The same object when nothing changes.
 */
export function withDefaultFloor(
  file: PartialFatalSquadsFile, defaults: unknown, baseKey: string, fatal: FatalData, byId: ReadonlyMap<string, Player>,
  formations: readonly Formation[], ltm: LtmChoice | null, evoCards: readonly Player[], missingIds: readonly string[],
): PartialFatalSquadsFile {
  if (!isFile(defaults) || defaults.key !== baseKey) return file;
  const missing = new Set(missingIds);
  const floor = (mode: FatalMode) => file[mode].map((entry, i) => {
    const p = fatal[mode].plantillas[i];
    const fallbackEntry = reusableDefaults(defaults, fatal, mode)?.[i];
    const overrides = ltm ? ltmCardsForCap(ltm.ltm, byId, ltm.ratings, p.cap) : [];
    const fallback = entry ? fieldableDefault(fallbackEntry, missing, overrides, byId, formations) : null;
    const own = entry ? fromEntry(entry, plantillaCards(byId, ltm, evoCards, p.cap), formations) : null;
    if (!fallback || !own || !fallbackEntry) return entry;
    return resultScore(mode, p.bonuses, fallback) > resultScore(mode, p.bonuses, own) ? fallbackEntry : entry;
  });
  const next = { ...file, sim: floor('sim'), myclub: floor('myclub') };
  const changed = FATAL_MODES.some((mode) => next[mode].some((e, i) => e !== file[mode][i]));
  return changed ? next : file;
}
