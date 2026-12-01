import type { CardStyle, EliteEvo, EvoData, FatalData, LookupEntry, Lookups, ObjectiveGroup, ObjectivesData, SbcData, SbcGroup, StandardEvo } from '../data/types';
import { cardBackground, eliteEvoFromServer, fatalWeekFromServer, groupFromServer, objectiveGroupFromServer, playerRow, standardEvoFromServer } from './convert';
import { decodeDoc, docId, isSeasonDoc, seasonNumber, type FsDocument } from './firestore';
import { readPlayers, type ServerPlayer } from './serverData';
import { neutralCategory, neutralCdnUrl, resolveCdnUrl } from './safeInput';
import { APP_NAMED_REWARDS, CHANCE_PACK_RX } from '../lib/sbc/rewardText';

/**
 * The daily update: the installed data + everything of season 27 on the server → the data the app uses.
 * It is rebuilt from scratch every time (never patched), so a bad run cannot pile up; nothing is ever deleted.
 */
export interface PlayersFile { cols: string[]; rows: unknown[][] }
export interface Bundle {
  players: PlayersFile;
  lookups: Lookups;
  sbcs: SbcData;
  evos: EvoData;
  cardStyles: Record<string, CardStyle>;
  fatal: FatalData;
  objectives: ObjectivesData;
}
export interface ServerSnapshot {
  /** The latest configs/27_N document (decoded). */
  config: Record<string, unknown>;
  updates: FsDocument[];
  sbcGroups: FsDocument[];
  evosElite: FsDocument | null;
  /** Current "choose your card" rotation: the most recently updated evosStandard document (not season-tagged). */
  evosStandard: FsDocument | null;
  /** Current week's Fatal bonuses: the latest season-27 document of each mode. */
  fatalSim: FsDocument | null;
  fatalMyClub: FsDocument | null;
  images: FsDocument[];
  /** Objective groups (season 27 only is used). */
  objectives: FsDocument[];
  /** Styles of the new card designs, computed from their images (see cardStyle.ts). */
  newStyles: Record<string, CardStyle>;
}
export interface UpdateOptions {
  /** Reward types with an official name in rewards.json. */
  knownRewards: ReadonlySet<string>;
  /** Game version the installed data was extracted from. */
  gameVersion: string;
  /** Whether a flag / league logo / club badge image is installed (new ids). */
  hasImage?: (kind: 'nation' | 'league' | 'club', id: number) => boolean;
}
export interface NewCard { id: string; name: string; rating: number; color: string }
export interface Changes {
  newCards: NewCard[];
  changedCards: number;
  newGroups: { id: number; name: string }[];
  changedGroups: { id: number; name: string }[];
  /** New player evolutions (evosElite) by name. */
  newEvos: string[];
  /** New "choose your card" evolutions (evosStandard) by name. */
  newEvosStandard: string[];
  /** The "choose your card" rotation changed at all (replaced, since these evos rotate instead of accumulating). */
  standardChanged: boolean;
  /** The weekly Fatal bonuses / rating caps changed (they rotate weekly, so the current week replaces the installed one). */
  fatalChanged: boolean;
  /** New and changed objective groups, by name. */
  newObjectives: string[];
  changedObjectives: string[];
  newRarities: string[];
  /** A game version newer than the installed data (its evos, LTM and fixed SBCs only come with the APK). */
  gameVersion: string | null;
}
export interface Problems { errors: string[]; warnings: string[] }
/** Server collections whose cards go into the data (a rejected card there makes the run retry that collection next time). */
export type CardSource = 'updates' | 'sbcGroups' | 'objectives' | 'evosElite';
export interface UpdateResult {
  bundle: Bundle; changes: Changes; problems: Problems;
  /** Collections with at least one card that failed validation (their valid cards are still installed). */
  rejectedFrom: CardSource[];
}

export const NO_CHANGES: Changes = {
  newCards: [], changedCards: 0, newGroups: [], changedGroups: [], newEvos: [], newEvosStandard: [],
  standardChanged: false, fatalChanged: false, newObjectives: [], changedObjectives: [], newRarities: [], gameVersion: null,
};

const LOOKUP_KINDS = [
  { kind: 'nations', col: 'nationId', image: 'nation', label: 'Nación' },
  { kind: 'leagues', col: 'leagueId', image: 'league', label: 'Liga' },
  { kind: 'clubs', col: 'clubId', image: 'club', label: 'Club' },
] as const;

/** Structural equality of JSON values (key order does not matter). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length
    && ka.every((k) => sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** "27.0.10" > "27.0.6" (numeric parts); an older server version than the installed data is not news. */
export function isNewerVersion(candidate: string, installed: string): boolean {
  const a = candidate.split('.').map(Number);
  const b = installed.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (Number.isNaN(x) || Number.isNaN(y)) return candidate !== installed;
    if (x !== y) return x > y;
  }
  return false;
}

const bySeason = (docs: readonly FsDocument[]) => docs.filter(isSeasonDoc)
  .sort((a, b) => (seasonNumber(docId(a)) ?? 0) - (seasonNumber(docId(b)) ?? 0));
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
export const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Upsert the server cards into the installed rows (by id); new ones go at the end. */
function mergePlayers(base: PlayersFile, incoming: readonly ServerPlayer[], backgrounds: ReadonlySet<string>): unknown[][] {
  const rows = [...base.rows];
  const index = new Map(rows.map((r, i) => [r[0] as string, i]));
  for (const p of incoming) {
    const row = playerRow(p, backgrounds);
    const at = index.get(p.id);
    if (at === undefined) {
      index.set(p.id, rows.length);
      rows.push(row);
    } else {
      rows[at] = row;
    }
  }
  return rows;
}

/** Cards of a colour that just got its own background use it (they had the generic special one). */
function restyle(cols: string[], rows: unknown[][], added: ReadonlySet<string>, backgrounds: ReadonlySet<string>) {
  if (!added.size) return rows;
  const [color, baseId, bg, packable] = ['color', 'baseId', 'cardBg', 'packable'].map((c) => cols.indexOf(c));
  return rows.map((r) => {
    const key = cardBackground({ color: r[color] as string, baseId: r[baseId] as number, packable: r[packable] as number }, backgrounds);
    return added.has(key) && r[bg] !== key ? r.map((v, i) => (i === bg ? key : v)) : r;
  });
}

/** Cards per nation / league / club / rarity, names kept from the installed data. */
function recount(base: Lookups, cols: string[], rows: unknown[][], rarityNames: ReadonlyMap<string, string>,
  hasImage: NonNullable<UpdateOptions['hasImage']>): Lookups {
  const out = { ...base };
  for (const { kind, col, image, label } of LOOKUP_KINDS) {
    const c = cols.indexOf(col);
    const counts = new Map<number, number>();
    for (const r of rows) counts.set(r[c] as number, (counts.get(r[c] as number) ?? 0) + 1);
    const table: Record<string, LookupEntry> = {};
    for (const [id, cards] of [...counts.entries()].sort((a, b) => a[0] - b[0])) {
      const known = base[kind][String(id)];
      table[String(id)] = known
        ? { ...known, cards }
        : { name: `${label} ${id}`, nameSource: null, img: hasImage(image, id), cards };
    }
    out[kind] = table;
  }
  const colorCol = cols.indexOf('color');
  const colors = new Map<string, number>();
  for (const r of rows) colors.set(r[colorCol] as string, (colors.get(r[colorCol] as string) ?? 0) + 1);
  out.rarities = Object.fromEntries([...colors.entries()].sort((a, b) => b[1] - a[1]).map(([c, cards]) => [
    c, { name: base.rarities[c]?.name ?? rarityNames.get(c) ?? titleCase(c), cards },
  ]));
  return out;
}

/** Server groups replace the installed ones with the same id; new ones are added. */
function mergeGroups(base: SbcData, docs: readonly Record<string, unknown>[], warnings: string[]): SbcData {
  const groups = new Map<number, SbcGroup>(base.groups.map((g) => [g.id, g]));
  for (const doc of docs) {
    const g = groupFromServer(doc);
    if (g) groups.set(g.id, g);
    else warnings.push('Un grupo de SBC del servidor no tiene id o nombre: se ha ignorado.');
  }
  return { groups: [...groups.values()].sort((a, b) => a.id - b.id), standalone: base.standalone };
}

/**
 * Server objective groups replace the installed ones with the same id; the installed groups the server does not
 * list (the ones built into the game, `updatedAt: null`) are kept. Newest (highest id) first.
 */
function mergeObjectives(base: ObjectivesData, docs: readonly FsDocument[], warnings: string[]): ObjectivesData {
  const fromServer: ObjectiveGroup[] = [];
  for (const doc of docs) {
    const g = objectiveGroupFromServer(docId(doc), decodeDoc(doc), doc.updateTime ?? null);
    if (g) fromServer.push(g);
    else if (doc.fields) warnings.push(`El grupo de objetivos ${docId(doc)} del servidor no se ha podido leer: se ha ignorado.`);
  }
  const serverIds = new Set(fromServer.map((g) => g.id));
  const kept = base.groups.filter((g) => !serverIds.has(g.id));
  const groups = [...kept, ...fromServer];
  return { groups: groups.sort((a, b) => (seasonNumber(b.id) ?? 0) - (seasonNumber(a.id) ?? 0)) };
}

/**
 * A group in one canonical form for comparing: badge URLs and the legends category are written in two spellings
 * (neutral in the installed data and new updates, absolute / brand value in updates saved earlier). Same meaning = equal.
 */
const canonGroup = (g: SbcGroup): SbcGroup => ({
  ...g,
  badge: neutralCdnUrl(resolveCdnUrl(g.badge)),
  category: neutralCategory(g.category),
  sbcs: g.sbcs.map((s) => ({ ...s, badge: neutralCdnUrl(resolveCdnUrl(s.badge)) })),
});

/**
 * What changed from one bundle to the next (installed data → update, or one update → the next one, for the
 * notification). `rarityName` names a new card design.
 */
export function diffBundles(prev: Bundle, next: Bundle, gameVersion: string | null, rarityName: (id: string) => string): Changes {
  const cols = next.players.cols;
  const [name, rating, color] = ['name', 'rating', 'color'].map((c) => cols.indexOf(c));
  const before = new Map(prev.players.rows.map((r) => [r[0] as string, r]));
  const newCards: NewCard[] = [];
  let changedCards = 0;
  for (const r of next.players.rows) {
    const old = before.get(r[0] as string);
    if (!old) newCards.push({ id: r[0] as string, name: r[name] as string, rating: r[rating] as number, color: r[color] as string });
    else if (!sameJson(old, r)) changedCards += 1;
  }
  const groupsBefore = new Map(prev.sbcs.groups.map((g) => [g.id, g]));
  const pick = (g: SbcGroup) => ({ id: g.id, name: g.name });
  const objectivesBefore = new Map(prev.objectives.groups.map((g) => [g.id, g]));
  const evosBefore = new Set(prev.evos.elite.map((e) => e.id));
  const standardBefore = new Set(prev.evos.standard.map((e) => e.id));
  return {
    newCards, changedCards,
    newGroups: next.sbcs.groups.filter((g) => !groupsBefore.has(g.id)).map(pick),
    changedGroups: next.sbcs.groups.filter((g) => groupsBefore.has(g.id) && !sameJson(canonGroup(groupsBefore.get(g.id) as SbcGroup), canonGroup(g))).map(pick),
    newEvos: next.evos.elite.filter((e) => !evosBefore.has(e.id)).map((e) => e.name),
    newEvosStandard: next.evos.standard.filter((e) => !standardBefore.has(e.id)).map((e) => e.name),
    standardChanged: !sameJson(prev.evos.standard, next.evos.standard),
    fatalChanged: !sameJson(prev.fatal, next.fatal),
    newObjectives: next.objectives.groups.filter((g) => !objectivesBefore.has(g.id)).map((g) => g.name),
    changedObjectives: next.objectives.groups.filter((g) => objectivesBefore.has(g.id) && !sameJson(objectivesBefore.get(g.id), g)).map((g) => g.name),
    newRarities: Object.keys(next.cardStyles).filter((id) => !(id in prev.cardStyles)).map(rarityName)
      .sort((a, b) => a.localeCompare(b, 'es')),
    gameVersion,
  };
}

const rewardTypes = (sbcs: SbcData, elite: readonly EliteEvo[], standard: readonly StandardEvo[], objectives: ObjectivesData) => new Set([
  ...objectives.groups.flatMap((g) => [...g.rewards, ...g.tasks.flatMap((t) => t.rewards)]),
  ...sbcs.groups.flatMap((g) => [...g.rewards, ...g.sbcs.flatMap((s) => s.rewards)]),
  ...sbcs.standalone.flatMap((s) => s.rewards),
  ...elite.flatMap((e) => e.rewards),
  ...standard.flatMap((e) => e.rewards),
].map((r) => r.type));

/** Errors that stop the update (the installed data stays). */
export function validateBundle(base: Bundle, next: Bundle): Problems {
  const errors: string[] = [];
  if (!sameJson(base.players.cols, next.players.cols)) errors.push('Las columnas de las cartas no coinciden.');
  const lost = base.players.rows.length - next.players.rows.length;
  if (lost > 0) errors.push(`Faltarían ${lost} cartas respecto a los datos instalados.`);
  const seen = new Set<string>();
  const twice: string[] = [];
  for (const r of next.players.rows) {
    const id = r[0] as string;
    if (seen.has(id)) twice.push(id);
    seen.add(id);
  }
  if (twice.length) errors.push(`Hay ids de carta repetidos: ${twice.slice(0, 5).join(', ')}.`);
  for (const e of next.evos.elite) {
    const missing = e.stages.filter((id) => !seen.has(id));
    if (missing.length) errors.push(`La evo élite ${e.name} usa cartas que no existen: ${missing.join(', ')}.`);
  }
  const groupIds = next.sbcs.groups.map((g) => g.id);
  if (new Set(groupIds).size !== groupIds.length) errors.push('Hay grupos de SBC con el mismo id.');
  const standardIds = next.evos.standard.map((e) => e.id);
  if (new Set(standardIds).size !== standardIds.length) errors.push('Hay evos a tu elección con el mismo id.');
  return { errors, warnings: [] };
}

export function buildUpdate(base: Bundle, server: ServerSnapshot, options: UpdateOptions): UpdateResult {
  const warnings: string[] = [];
  const groupDocs = bySeason(server.sbcGroups).map(decodeDoc);
  const objectiveDocs = bySeason(server.objectives).filter((d) => d.fields);
  const eliteDoc = server.evosElite && isSeasonDoc(server.evosElite) ? decodeDoc(server.evosElite) : null;
  const designs = bySeason(server.images).flatMap((d) => list(decodeDoc(d).images)) as Record<string, unknown>[];
  const rarityNames = new Map(designs.flatMap((d) => (typeof d.id === 'string' && typeof d.name === 'string' ? [[d.id, d.name] as const] : [])));

  // Card designs: only the ones the installed data does not have.
  const added = Object.entries(server.newStyles).filter(([id]) => !(id in base.cardStyles));
  const cardStyles = { ...base.cardStyles, ...Object.fromEntries(added) };
  const backgrounds = new Set(Object.keys(cardStyles));

  // Cards: batches in order, then the cards of the SBC groups and of the elite evos.
  const rejectedFrom = new Set<CardSource>();
  let rejected = 0;
  const readCards = (source: CardSource, cards: unknown) => {
    const read = readPlayers(cards);
    if (read.rejected) rejectedFrom.add(source);
    rejected += read.rejected;
    return read.players;
  };
  // The reward cards of objective groups are only published inside the group (e.g. the World POTM nominees).
  const incoming = [
    ...bySeason(server.updates).flatMap((d) => readCards('updates', decodeDoc(d).players)),
    ...groupDocs.flatMap((g) => readCards('sbcGroups', g.players)),
    ...objectiveDocs.flatMap((d) => readCards('objectives', decodeDoc(d).players)),
    ...list(eliteDoc?.evos).flatMap((e) => readCards('evosElite', (e as Record<string, unknown> | null)?.players)),
  ];
  if (rejected) warnings.push(`${rejected} cartas del servidor venían incompletas y se han ignorado (se volverá a intentar en la próxima actualización).`);
  const merged = mergePlayers(base.players, incoming, backgrounds);
  const rows = restyle(base.players.cols, merged, new Set(added.map(([id]) => id)), backgrounds);
  const players = { cols: base.players.cols, rows };

  const sbcs = mergeGroups(base.sbcs, groupDocs, warnings);
  const objectives = mergeObjectives(base.objectives, objectiveDocs, warnings);
  const serverElite = list(eliteDoc?.evos).map(eliteEvoFromServer).filter((e): e is EliteEvo => e !== null);
  if (eliteDoc && !serverElite.length) warnings.push('Las evos élite del servidor no se han podido leer: se mantienen las instaladas.');
  const elite = serverElite.length ? serverElite : base.evos.elite;

  // "Choose your card" evos rotate (old ones leave the game), so the current rotation replaces the installed set.
  const standardDoc = server.evosStandard ? decodeDoc(server.evosStandard) : null;
  const serverStandard = list(standardDoc?.evos).map(standardEvoFromServer).filter((e): e is StandardEvo => e !== null);
  if (standardDoc && !serverStandard.length) warnings.push('Las evos a tu elección del servidor no se han podido leer: se mantienen las instaladas.');
  const standard = serverStandard.length ? serverStandard : base.evos.standard;
  const evos = { standard, elite };

  // Fatal weekly bonuses rotate (new caps + boosts each week), so the current week replaces the installed one.
  // A mode whose document is missing or malformed keeps the installed data (never invent bonuses).
  const simWeek = fatalWeekFromServer(server.fatalSim);
  const myclubWeek = fatalWeekFromServer(server.fatalMyClub);
  if (server.fatalSim && !simWeek) warnings.push('Los bonuses del Fatal Sim del servidor no se han podido leer: se mantienen los instalados.');
  if (server.fatalMyClub && !myclubWeek) warnings.push('Los bonuses del Fatal My Club del servidor no se han podido leer: se mantienen los instalados.');
  const fatal: FatalData = { sim: simWeek ?? base.fatal.sim, myclub: myclubWeek ?? base.fatal.myclub };

  const version = typeof server.config.updateAndroid === 'string' ? server.config.updateAndroid : null;
  const gameVersion = version && isNewerVersion(version, options.gameVersion) ? version : null;
  if (gameVersion) {
    warnings.push(`Hay una versión nueva del juego (${gameVersion}): sus evos normales, LTM y SBCs fijos solo vienen en el APK.`);
  }
  // "n% <card type> Pack" rewards (inc_/guar_) are named from the card type, so they are not unknown.
  const unknown = [...rewardTypes(sbcs, elite, standard, objectives)]
    .filter((t) => t !== 'card' && !options.knownRewards.has(t) && !APP_NAMED_REWARDS.has(t) && !CHANCE_PACK_RX.test(t)).sort();
  if (unknown.length) warnings.push(`Premios sin nombre oficial en la app: ${unknown.join(', ')}.`);

  const lookups = recount(base.lookups, players.cols, rows, rarityNames, options.hasImage ?? (() => false));
  const bundle = { players, lookups, sbcs, evos, cardStyles, fatal, objectives };
  const changes = diffBundles(base, bundle, gameVersion, (id) => rarityNames.get(id) ?? titleCase(id));
  return { bundle, changes, problems: { errors: validateBundle(base, bundle).errors, warnings }, rejectedFrom: [...rejectedFrom] };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "12 cartas nuevas · 1 grupo de SBC nuevo · 1 evo nueva", or "Sin novedades". */
export function changeSummary(c: Changes): string {
  const parts = [
    c.newCards.length && plural(c.newCards.length, 'carta nueva', 'cartas nuevas'),
    c.changedCards && plural(c.changedCards, 'carta actualizada', 'cartas actualizadas'),
    c.newGroups.length && plural(c.newGroups.length, 'grupo de SBC nuevo', 'grupos de SBC nuevos'),
    c.changedGroups.length && plural(c.changedGroups.length, 'grupo de SBC actualizado', 'grupos de SBC actualizados'),
    c.newEvos.length && plural(c.newEvos.length, 'evo de jugador nueva', 'evos de jugador nuevas'),
    c.newEvosStandard.length && plural(c.newEvosStandard.length, 'evo a tu elección nueva', 'evos a tu elección nuevas'),
    c.newObjectives.length && plural(c.newObjectives.length, 'grupo de objetivos nuevo', 'grupos de objetivos nuevos'),
    c.changedObjectives.length && plural(c.changedObjectives.length, 'grupo de objetivos actualizado', 'grupos de objetivos actualizados'),
    c.fatalChanged && 'bonuses del Fatal nuevos',
    c.newRarities.length && plural(c.newRarities.length, 'diseño de carta nuevo', 'diseños de carta nuevos'),
    c.gameVersion && `versión nueva del juego (${c.gameVersion})`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Sin novedades';
}
