import type {
  EliteEvo, EvoCondition, EvoRequirement, FatalPlantilla, FatalWeek, ObjectiveGroup, ObjectivePackCondition, ObjectiveTask, Sbc, SbcCondition,
  SbcGroup, SbcReward, StandardEvo,
} from '../data/types';
import { HERO_CLUBS, ICON_LEAGUE } from '../engine/chemistry';
import type { Bonus, TeamKind } from '../engine/fatal';
import { decodeDoc, docId, type FsDocument } from './firestore';
import { readPlayers, type ServerPlayer } from './serverData';
import { BRAND } from '../brand';
import { neutralCategory, neutralCdnUrl } from './safeInput';

/**
 * Server documents → app data, the same conversion as tools/build_data.py (the parity tests compare both).
 */
export const CDN = BRAND.cdnBase;
/** Colours of the base card set; any other colour is a special card. */
const BASE_COLORS: ReadonlySet<string> = new Set([
  'rare_gold', 'gold', 'rare_silver', 'silver', 'rare_bronze', 'bronze', 'ucl_rare', 'ucl', 'libertadores', 'sudamericana',
]);
const EVO_COLORS: ReadonlySet<string> = new Set(['evo', 'evo_elite']);

export type PlayerRow = unknown[];

/** Draft Leagues cards use draft_league + _past (packable -8) / _present (-9) / _future (else), like the game's CardBig. */
const DRAFT_ERA: Readonly<Record<number, string>> = { [-8]: 'past', [-9]: 'present' };

/** Card background: one for this exact card, else its colour, else the generic special / default one. */
export function cardBackground(p: Pick<ServerPlayer, 'color' | 'baseId'> & { packable?: number }, available: ReadonlySet<string>): string {
  if (p.color === 'draft_league') {
    const era = `draft_league_${DRAFT_ERA[p.packable ?? 0] ?? 'future'}`;
    if (available.has(era)) return era;
  }
  for (const key of [`${p.color}_${p.baseId}`, p.color]) if (available.has(key)) return key;
  return !BASE_COLORS.has(p.color) && available.has('special') ? 'special' : 'default';
}

/** bit0 icon, bit1 hero / Hall of FUT, bit2 special (not a base colour). */
const playerFlags = (p: ServerPlayer): number =>
  (p.leagueId === ICON_LEAGUE ? 1 : 0) | (HERO_CLUBS.has(p.clubId) ? 2 : 0) | (BASE_COLORS.has(p.color) ? 0 : 4);

/** p<card id> = special face, n<real player id> = normal face. */
export const faceKey = (p: ServerPlayer): string => (p.url ? `p${p.id.slice(2)}` : `n${p.baseId}`);

export function faceUrl(key: string): string {
  return key.startsWith('n') ? `${CDN}/normalFacesSmall/${key.slice(1)}.png` : `${CDN}/faces/${key}_small.png`;
}

/** One row of players.json (columns in tools/build_data.py PLAYER_COLS order). */
export function playerRow(p: ServerPlayer, backgrounds: ReadonlySet<string>): PlayerRow {
  return [
    p.id, p.name, p.rating, p.position, p.altPositions.split(',').filter(Boolean), p.color, p.nationId, p.leagueId,
    p.clubId, p.PAC, p.SHO, p.PAS, p.DRI, p.DEF, p.PHY, p.attack, p.control, p.defense, p.baseId, p.itemId,
    p.totwNumber, p.packable, p.tradable, p.inTokens, p.inPicks, p.specialChem, p.date, faceKey(p),
    cardBackground(p, backgrounds), playerFlags(p),
  ];
}

type Raw = Record<string, unknown>;
const asRaw = (x: unknown): Raw => (x && typeof x === 'object' ? (x as Raw) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown): string => (typeof x === 'string' ? x : '');
const textOrNull = (x: unknown): string | null => (typeof x === 'string' ? x : null);
const num = (x: unknown, fallback: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : fallback);

/** Server condition {type, minmax, attribute, value} → app condition. */
function condition(c: Raw): SbcCondition {
  return { type: text(c.type), op: text(c.minmax), attr: String(c.attribute ?? ''), value: num(c.value, 0) };
}

const plainReward = (r: Raw): SbcReward => ({ type: text(r.type), amount: num(r.amount, 0) });

function sbcFromServer(s: Raw): Sbc {
  return {
    id: num(s.id, 0), name: text(s.name), desc: text(s.description), badge: neutralCdnUrl(text(s.url)),
    formation: textOrNull(s.formation) as string, category: textOrNull(s.category), difficulty: textOrNull(s.difficulty),
    numAvailable: num(s.numAvailable, 1), conditions: list(s.conditions).map((c) => condition(asRaw(c))),
    rewards: list(s.rewards).map((r) => plainReward(asRaw(r))),
  };
}

export type ServerGroup = SbcGroup & { cellColor: string | null; source: 'server'; players: string[] };

/** A server SBC group; its "rewardQuery" reward is the group's own player card(s). Null if it has no id or name. */
export function groupFromServer(g: Raw): ServerGroup | null {
  if (typeof g.id !== 'number' || typeof g.name !== 'string') return null;
  const players = readPlayers(g.players).players.map((p) => p.id);
  const reward = (r: Raw): SbcReward => (r.type === 'rewardQuery'
    ? { type: 'card', color: null, min: 0, max: 0, ids: players, amount: num(r.amount, 0) }
    : plainReward(r));
  return {
    id: g.id, name: g.name, desc: text(g.description), badge: neutralCdnUrl(text(g.url)), category: neutralCategory(textOrNull(g.category)),
    cellColor: textOrNull(g.cellColor), source: 'server', players,
    sbcs: list(g.sbcs).map((s) => sbcFromServer(asRaw(s))),
    rewards: list(g.rewards).filter(Boolean).map((r) => reward(asRaw(r))),
  };
}

/** Evo points rule; op / value are kept only when they are not the usual "at least 1". */
function evoCondition(c: Raw): EvoCondition {
  const inner = asRaw(c.condition);
  const base = { category: text(c.category), points: num(c.points, 0), type: text(inner.type), attr: String(inner.attribute ?? '') };
  const usual = inner.minmax === 'min' && inner.value === 1;
  return usual ? base : { ...base, op: textOrNull(inner.minmax), value: num(inner.value, 0) };
}

/** Evo and Fatal rewards: a "rewardQuery" is a card of a colour and rating range (or fixed ids). */
function queryReward(r: Raw): SbcReward {
  if (r.type !== 'rewardQuery') return plainReward(r);
  const q = asRaw(r.rewardQuery);
  return {
    type: 'card', color: textOrNull(q.color), min: num(q.minRating, 0), max: num(q.maxRating, 0),
    ids: list(q.ids).filter((i): i is string => typeof i === 'string' && i !== ''), amount: num(r.amount, 0),
  };
}

/** One "type,value" requirement string ("rating,70-82") → {type, value}; split on the first comma only. */
function evoRequirement(s: string): EvoRequirement {
  const i = s.indexOf(',');
  return i < 0 ? { type: s, value: '' } : { type: s.slice(0, i), value: s.slice(i + 1) };
}

/**
 * A server standard evo (the "choose your card" rotation of evosStandard): requirements the card must meet and the
 * per-level stat upgrades. Same conversion as the standard branch of tools/build_data.py. Null when malformed.
 */
export function standardEvoFromServer(x: unknown): StandardEvo | null {
  const e = asRaw(x);
  if (typeof e.id !== 'number' || typeof e.name !== 'string') return null;
  return {
    id: e.id, name: e.name, points: list(e.points).map((p) => num(p, 0)),
    requirements: list(e.standardRequirements).map((r) => evoRequirement(text(r))),
    upgrades: list(e.standardUpgrades).map((u) => text(u).split(',').map((n) => num(Number(n), 0))),
    fullChem: Boolean(e.fullChem),
    conditions: list(e.conditions).map((c) => evoCondition(asRaw(c))),
    rewards: list(e.rewards).map((r) => queryReward(asRaw(r))),
  };
}

// ---- FATAL weekly bonuses (fatalSim / fatalMyClub), same mapping as tools/build_data.py build_fatal ----
const ELEMENT_KINDS: ReadonlySet<string> = new Set(['nation', 'league', 'club', 'color']);
const TEAM_KINDS: ReadonlySet<string> = new Set(['nations', 'leagues', 'clubs', 'colors', 'special_cards', 'same_nation', 'same_league', 'same_club']);
const FATAL_PLANTILLAS = 7;

/** "attack,1"/"defense,1"/"all_stats,2" summed into {att,ctl,def}. */
function boostStats(amounts: unknown): { att: number; ctl: number; def: number } {
  const out = { att: 0, ctl: 0, def: 0 };
  for (const a of list(amounts)) {
    const [name, n] = text(a).split(',');
    const v = num(Number(n), 0);
    if (name === 'all_stats') { out.att += v; out.ctl += v; out.def += v; }
    else if (name === 'attack') out.att += v;
    else if (name === 'control') out.ctl += v;
    else if (name === 'defense') out.def += v;
  }
  return out;
}

/** One boostCondition + its boost amount → engine Bonus (element by id, or team by distinct count). Null if unknown. */
function fatalBonus(c: SbcCondition, amount: unknown): Bonus | null {
  const stats = boostStats(amount);
  if (ELEMENT_KINDS.has(c.type)) {
    const id = c.type === 'color' ? (c.attr ?? '') : Number(c.attr);
    return { kind: c.type as 'nation' | 'league' | 'club' | 'color', id, ...stats };
  }
  if (TEAM_KINDS.has(c.type)) {
    return { kind: c.type as TeamKind, op: c.op === 'max' ? 'max' : 'min', value: c.value ?? 0, ...stats };
  }
  return null;
}

/** One Fatal series entry → a plantilla, or null when its conditions and boost amounts do not pair up. */
function fatalPlantilla(s: Raw): FatalPlantilla | null {
  const conditions = list(s.boostConditions).map((c) => condition(asRaw(c)));
  const amounts = [s.boostAmountOne, s.boostAmountTwo].filter((a) => Array.isArray(a) && a.length > 0);
  if (conditions.length !== amounts.length || typeof s.rating !== 'number') return null;
  const bonuses = conditions.map((c, i) => fatalBonus(c, amounts[i]));
  if (bonuses.some((b) => b === null)) return null;
  return {
    cap: s.rating, points: typeof s.pointsNeeded === 'number' ? s.pointsNeeded : null,
    bonuses: bonuses as Bonus[], conditions, rewards: list(s.rewards).map((r) => queryReward(asRaw(r))),
  };
}

/**
 * The current week's 7 Fatal plantillas of one mode (fatalSim / fatalMyClub). Null when the document is missing or its
 * shape is off (wrong number of plantillas, or a bonus that does not pair up) — the caller then keeps the installed data.
 */
export function fatalWeekFromServer(doc: FsDocument | null): FatalWeek | null {
  if (!doc) return null;
  const series = list(decodeDoc(doc).series);
  if (series.length !== FATAL_PLANTILLAS) return null;
  const plantillas = series.map((s) => fatalPlantilla(asRaw(s)));
  if (plantillas.some((p) => p === null)) return null;
  return { week: docId(doc), updatedAt: doc.updateTime ?? '', plantillas: plantillas as FatalPlantilla[] };
}

/** A server elite evo: its base card first, then the evolved stages by rating. Null when malformed. */
export function eliteEvoFromServer(x: unknown): EliteEvo | null {
  const e = asRaw(x);
  const cards = readPlayers(e.players).players;
  const base = cards.find((p) => !EVO_COLORS.has(p.color));
  if (typeof e.id !== 'number' || typeof e.name !== 'string' || !base) return null;
  const stages = cards.filter((p) => EVO_COLORS.has(p.color)).sort((a, b) => a.rating - b.rating);
  return {
    id: e.id, name: e.name, points: list(e.points).map((p) => num(p, 0)), stages: [base.id, ...stages.map((p) => p.id)],
    conditions: list(e.conditions).map((c) => evoCondition(asRaw(c))), rewards: list(e.rewards).map((r) => queryReward(asRaw(r))),
  };
}

// ---- Objectives (objectives/27_N), same mapping as tools/build_data.py build_objectives ----
/** An empty server condition ({type: ""}) means "no filter". */
const optionalCondition = (c: unknown): SbcCondition | null => {
  const raw = asRaw(c);
  return text(raw.type) ? condition(raw) : null;
};

function packCondition(c: Raw): ObjectivePackCondition {
  return {
    type1: text(c.type1), attr1: String(c.attribute1 ?? ''), type2: text(c.type2), attr2: String(c.attribute2 ?? ''),
    color: text(c.color), amount: num(c.amount, 1),
  };
}

function objectiveTask(t: Raw): ObjectiveTask | null {
  if (typeof t.id !== 'number' || typeof t.category !== 'string') return null;
  return {
    id: t.id, category: t.category, needed: num(t.needed, 1), secondary: num(t.secondaryNum, 0), required: Boolean(t.isRequired),
    condition: optionalCondition(t.condition),
    draftConditions: list(t.draftConditions).map((c) => condition(asRaw(c))),
    packConditions: list(t.packConditions).map((c) => packCondition(asRaw(c))),
    rewards: list(t.rewards).filter(Boolean).map((r) => queryReward(asRaw(r))),
  };
}

/** A server objective group; `id` is the document id ("27_6"). Null when it has no name or no usable objective. */
export function objectiveGroupFromServer(id: string, doc: Raw, updatedAt: string | null): ObjectiveGroup | null {
  if (typeof doc.name !== 'string') return null;
  const tasks = list(doc.objectives).map((t) => objectiveTask(asRaw(t))).filter((t): t is ObjectiveTask => t !== null);
  if (!tasks.length) return null;
  return {
    id, name: doc.name, color: text(doc.category), categoryName: text(doc.categoryName), needed: num(doc.needed, tasks.length),
    updatedAt, rewards: list(doc.rewards).filter(Boolean).map((r) => queryReward(asRaw(r))), tasks,
  };
}
