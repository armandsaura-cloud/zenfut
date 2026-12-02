import type { CardStyle } from '../data/types';
import { buildUpdate, changeSummary, diffBundles, titleCase, type Bundle, type Changes } from './buildUpdate';
import { missingDesigns, pixelStats, styleFromDesign } from './cardStyle';
import { faceUrl } from './convert';
import { FATAL_SQUADS_VERSION, type FatalSquadsFile } from '../engine/fatalSquads';
import { fatalSquadsJobKey, type FatalSquadsJob } from './fatalSquadsJob';
import { asObjectives } from '../lib/objectives/objectives';
import { decodeDoc, docId, seasonNumber, type FsDocument } from './firestore';
import { BRAND } from '../brand';
import { assertAllowedUrl, cleanText, isAllowedUrl, isSafeId, resolveCdnUrl } from './safeInput';
import type { DataPackage, PackageWanted } from './packageInstall';

/**
 * The daily update run: look at the latest season 27 configuration on the game's server; when something was published
 * since the last run, download the changed documents and the new images and rebuild the update folder.
 * All disk and network access goes through RunnerIO (Electron in the app, in-memory in the tests).
 */
export const FIRESTORE = `https://firestore.googleapis.com/v1/projects/${BRAND.firestoreProject}/databases/(default)/documents`;
/** Game version the installed data was extracted from (sources/apk27). Change it when the APK is extracted again. */
export const BUNDLED_GAME_VERSION = '27.1';
const PAGE_SIZE = 300;
const MAX_PAGES = 10;
const DOWNLOADS_AT_ONCE = 4;
/** Firestore documents downloaded at once. */
const DOCS_AT_ONCE = 8;
/** Tries per card design image before falling back to the copy already downloaded. */
const DESIGN_ATTEMPTS = 2;
const DATA_FILES = { players: 'players.json', lookups: 'lookups.json', sbcs: 'sbcs.json', evos: 'evos.json', cardStyles: 'card_styles.json', fatal: 'fatal.json', objectives: 'objectives.json' } as const;
const NETWORK_ERROR = /fetch|network|HTTP|ENOTFOUND|ECONN|ETIMEDOUT|abort|timeout/i;

export interface RunnerIO {
  /** Throws on a network error or an HTTP error. */
  getJson(url: string): Promise<unknown>;
  /** null when the file does not exist (HTTP 404). */
  getBytes(url: string): Promise<Uint8Array | null>;
  decodePng(bytes: Uint8Array): { w: number; h: number; rgba: Uint8Array } | null;
  /** The data installed with the app (read-only). */
  bundled: { readJson(file: string): Promise<unknown>; hasAsset(rel: string): boolean };
  /** The update folder (paths relative to it). */
  store: {
    readJson(rel: string): Promise<unknown>;
    writeJson(rel: string, data: unknown): Promise<void>;
    writeBytes(rel: string, bytes: Uint8Array): Promise<void>;
    has(rel: string): boolean;
    listDirs(rel: string): Promise<string[]>;
    removeDir(rel: string): Promise<void>;
  };
  now(): Date;
  /**
   * The 14 automatic Fatal squads, computed off the main thread (they take about a minute and a half). Without it the
   * update leaves them out and the app computes them itself when it opens.
   */
  computeFatalSquads?(job: FatalSquadsJob): Promise<FatalSquadsFile>;
  /**
   * The newest signed data package made by the daily job on GitHub (see packageInstall.ts), downloaded and verified;
   * null when there is none newer than `want.lastSequence` or it is not for these installed data. Throws on a network or
   * verification failure. Without it only the game's server is used.
   */
  fetchPackage?(want: PackageWanted): Promise<DataPackage | null>;
}

const FATAL_SQUADS_FILE = 'fatal_squads.json';
const FIRST_SEEN_FILE = 'first_seen.json';
const SBC_SOLUTIONS_FILE = 'sbc_solutions.json';
/** first_seen.json entries older than this are dropped (the home screen only needs the last 7 days). */
const FIRST_SEEN_KEEP_DAYS = 30;

export type RunStatus = 'updated' | 'unchanged' | 'failed';
export interface RunResult {
  status: RunStatus; summary: string; warnings: string[]; errors: string[]; changes: Changes | null;
  /** The new version is in use but its automatic Fatal squads still have to be computed (see completeFatalSquads). */
  fatalPending?: boolean;
}
/** What completeFatalSquads did: 'skipped' = nothing to do (none needed, no worker, or the version is no longer in use). */
export interface FatalCompletion { status: 'done' | 'skipped' | 'failed'; message: string }
export interface UpdateState {
  /** Folder (in versions/) of the update in use; null = the installed data. */
  current: string | null;
  previous: string | null;
  /** generatedAt of the installed data the update was built on. */
  baseBundle: string | null;
  /** Last configuration processed (configs/27_N). */
  configId: string | null;
  /** Game version already reported. */
  gameVersionSeen: string | null;
  /** updateTime of the evosStandard rotation already processed (it does not change the config, so it is tracked apart). */
  standardSeen: string | null;
  /** "<fatalSim updateTime>|<fatalMyClub updateTime>" of the Fatal weeks already processed (they rotate weekly, apart from the config). */
  fatalSeen: string | null;
  /** "<id>@<updateTime>" of the season 27 objective groups already processed (new groups do not always bump the config). */
  objectivesSeen: string | null;
  /**
   * Hash of "<collection>/<id>@<updateTime>" of every season 27 document of updates, sbcGroups, images and evosElite: an edit
   * of an existing document changes it. Not advanced while a source had cards that failed validation (they are retried).
   */
  sourcesSeen: string | null;
  /** FATAL_SQUADS_VERSION the in-use squads were computed with: a new generator recomputes them even with no new data. */
  fatalSquadsVersion: number | null;
  /** Sequence of the last data package from GitHub installed or looked at (packageInstall.ts); null = none yet. */
  packageSequence: number | null;
  lastCheck: string | null;
  lastResult: { status: RunStatus; summary: string; warnings: string[]; errors: string[]; at: string } | null;
  /** Last time something new arrived. */
  lastUpdate: { at: string; summary: string } | null;
}

const EMPTY_STATE: UpdateState = {
  current: null, previous: null, baseBundle: null, configId: null, gameVersionSeen: null, standardSeen: null,
  fatalSeen: null, objectivesSeen: null, sourcesSeen: null, fatalSquadsVersion: null, packageSequence: null, lastCheck: null, lastResult: null, lastUpdate: null,
};

export async function readState(io: RunnerIO): Promise<UpdateState> {
  const saved = await io.store.readJson('state.json');
  return { ...EMPTY_STATE, ...(saved && typeof saved === 'object' ? saved : {}) };
}

/** The update is used only when it was built on the data installed now (a newer app brings newer data). */
export const isActive = (state: UpdateState, meta: unknown): boolean =>
  state.current !== null && state.baseBundle === (meta as { generatedAt?: string } | null)?.generatedAt;

/** GET of a Firestore URL; only allowed hosts are ever contacted. */
async function fetchJson(io: RunnerIO, url: string): Promise<unknown> {
  assertAllowedUrl(url);
  return io.getJson(url);
}

/**
 * Names (and last change) of the season 27 documents of a collection; only names come back, not the contents.
 * A document whose id is not a plain id (it ends up in a file name) is skipped with a warning.
 */
async function listDocs(io: RunnerIO, collection: string, warnings: string[]): Promise<{ id: string; updateTime: string }[]> {
  const out: { id: string; updateTime: string }[] = [];
  let token = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${FIRESTORE}/${collection}?pageSize=${PAGE_SIZE}&mask.fieldPaths=id${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
    const res = (await fetchJson(io, url)) as { documents?: FsDocument[]; nextPageToken?: string } | null;
    out.push(...(res?.documents ?? []).map((d) => ({ id: docId(d), updateTime: d.updateTime ?? '' })));
    token = res?.nextPageToken ?? '';
    if (!token) break;
  }
  return out.filter((d) => {
    if (seasonNumber(d.id) === null) return false;
    if (isSafeId(d.id)) return true;
    warnings.push(`Documento «${cleanText(d.id, 40)}» de ${collection} ignorado: identificador no válido.`);
    return false;
  });
}

/** The most recently updated season-27 document of a collection (the current weekly rotation, e.g. fatalSim, evosStandard). */
async function latestSeasonRef(io: RunnerIO, collection: string, warnings: string[]): Promise<{ id: string; updateTime: string } | null> {
  const docs = await listDocs(io, collection, warnings);
  return docs.reduce<{ id: string; updateTime: string } | null>(
    (best, d) => (!best || d.updateTime > best.updateTime ? d : best), null);
}

/** A document, from the local copy when it has not changed on the server. */
async function getDoc(io: RunnerIO, collection: string, ref: { id: string; updateTime: string }): Promise<FsDocument> {
  if (!isSafeId(collection) || !isSafeId(ref.id)) throw new Error('identificador de documento no válido');
  const rel = `cache/${collection}/${ref.id}.json`;
  const cached = (await io.store.readJson(rel)) as { updateTime: string; doc: FsDocument } | null;
  if (cached && cached.updateTime === ref.updateTime) return cached.doc;
  const doc = (await fetchJson(io, `${FIRESTORE}/${collection}/${ref.id}`)) as FsDocument;
  await io.store.writeJson(rel, { updateTime: ref.updateTime, doc });
  return doc;
}

/** The documents, at most DOCS_AT_ONCE requests at a time (results in the order of `refs`). */
async function getAll(io: RunnerIO, collection: string, refs: { id: string; updateTime: string }[]): Promise<FsDocument[]> {
  const out: FsDocument[] = new Array(refs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(DOCS_AT_ONCE, refs.length) }, async () => {
    while (next < refs.length) {
      const i = next++;
      out[i] = await getDoc(io, collection, refs[i]);
    }
  }));
  return out;
}

/** Short stable hash (cyrb53) of a string, as hex: the fingerprint of a list of document versions. */
function hashText(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export async function readBundle(read: (file: string) => Promise<unknown>): Promise<Bundle> {
  const entries = await Promise.all(Object.entries(DATA_FILES).map(async ([k, f]) => [k, await read(f)] as const));
  const bundle = Object.fromEntries(entries) as unknown as Bundle;
  // Data written before the Objetivos page (installed or an older update folder) has no objectives.json.
  return { ...bundle, objectives: asObjectives(bundle.objectives) };
}

/** Runs the tasks a few at a time. */
async function pool<T>(items: readonly T[], task: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await task(item);
  }));
}

/** Download to the update folder; false when the server does not have the file (yet). */
async function download(io: RunnerIO, url: string, rel: string): Promise<boolean> {
  assertAllowedUrl(url);
  const bytes = await io.getBytes(url);
  if (bytes) await io.store.writeBytes(rel, bytes);
  return bytes !== null;
}

/** Card designs the installed data does not have: image + style. */
/**
 * Card designs the installed data does not have: image + style. A design whose download fails this time keeps the
 * style of the update in use when its image is already in the update folder (a CDN hiccup must not turn those cards
 * back into the generic "special" design).
 */
async function newDesigns(
  io: RunnerIO, images: FsDocument[], have: ReadonlySet<string>, warnings: string[], previous: Readonly<Record<string, CardStyle>>,
) {
  const designs = images.flatMap((d) => {
    const list = decodeDoc(d).images;
    return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
  });
  const styles: Record<string, CardStyle> = {};
  for (const d of designs) {
    if (typeof d.id === 'string' && !have.has(d.id) && !isSafeId(d.id)) warnings.push(`Diseño «${cleanText(d.id, 40)}» ignorado: identificador no válido.`);
  }
  for (const d of missingDesigns(designs, have)) {
    if (!isAllowedUrl(d.url)) {
      warnings.push(`Diseño de carta «${cleanText(d.name)}» ignorado: dirección de imagen no permitida.`);
      continue;
    }
    let bytes: Uint8Array | null = null;
    for (let attempt = 0; attempt < DESIGN_ATTEMPTS && !bytes; attempt++) bytes = await io.getBytes(d.url);
    const png = bytes && io.decodePng(bytes);
    if (!bytes || !png) {
      if (previous[d.id] && io.store.has(`assets/img/card/${d.id}.png`)) styles[d.id] = previous[d.id];
      else warnings.push(`No se pudo descargar el diseño de carta «${cleanText(d.name)}».`);
      continue;
    }
    await io.store.writeBytes(`assets/img/card/${d.id}.png`, bytes);
    styles[d.id] = styleFromDesign(designs.find((x) => x.id === d.id) ?? {}, png, pixelStats(png.rgba, png.w, png.h));
  }
  return styles;
}

/** Faces of the cards and SBC badges that neither the app nor the update folder has. */
export async function newImages(io: RunnerIO, bundle: Bundle, cardIds: ReadonlySet<string>, warnings: string[]) {
  const face = bundle.players.cols.indexOf('face');
  const faceKeys = bundle.players.rows.filter((r) => cardIds.has(r[0] as string)).map((r) => r[face] as string);
  const faces = faceKeys.filter(isSafeId)
    .filter((key) => !io.bundled.hasAsset(`faces/${key}.webp`) && !io.store.has(`assets/faces/${key}.png`));
  const unsafeFaces = faceKeys.filter((key) => !isSafeId(key)).length;
  if (unsafeFaces) warnings.push(`${unsafeFaces} cara(s) ignorada(s): nombre de imagen no válido.`);
  let missing = 0;
  await pool([...new Set(faces)], async (key) => {
    if (!(await download(io, faceUrl(key), `assets/faces/${key}.png`))) missing += 1;
  });
  if (missing) {
    warnings.push(missing === 1
      ? '1 cara todavía no está en el servidor de imágenes; se volverá a intentar.'
      : `${missing} caras todavía no están en el servidor de imágenes; se volverá a intentar.`);
  }
  // Badge URLs come from the server data (absolute) or from the installed data (relative to the CDN base).
  const wanted = bundle.sbcs.groups.flatMap((g) => [g.badge, ...g.sbcs.map((s) => s.badge)]).map(resolveCdnUrl).filter((b) => b.startsWith('https://'));
  const badges: { url: string; name: string }[] = [];
  let refused = 0;
  for (const url of new Set(wanted)) {
    const name = (url.split('/').pop() ?? '').replace(/\.png$/, '');
    if (!isAllowedUrl(url) || !isSafeId(name)) refused += 1;
    else if (!io.bundled.hasAsset(`img/sbc/${name}.png`) && !io.store.has(`assets/img/sbc/${name}.png`)) badges.push({ url, name });
  }
  if (refused) warnings.push(`${refused} insignia(s) de SBC ignorada(s): dirección o nombre no permitidos.`);
  await pool(badges, async ({ url, name }) => { await download(io, url, `assets/img/sbc/${name}.png`); });
}

/** A JSON file that may be missing (null) — the installed fatal_squads.json is optional. */
export async function tryRead(read: () => Promise<unknown>): Promise<unknown> {
  try {
    return await read();
  } catch {
    return null;
  }
}

/**
 * The automatic Fatal squads of a new data version when they need no computing: the installed file or the update in use
 * was computed from the same data. Returns false when they still have to be computed (completeFatalSquads, after the
 * new data is already in use: a ~15 min computation must never hold the new cards back).
 */
async function reuseFatalSquads(io: RunnerIO, dir: string, bundle: Bundle, inUse: string | null): Promise<boolean> {
  const key = fatalSquadsJobKey(bundle);
  const candidates = [
    await tryRead(() => io.bundled.readJson(FATAL_SQUADS_FILE)),
    inUse ? await io.store.readJson(`versions/${inUse}/${FATAL_SQUADS_FILE}`) : null,
  ];
  const ready = candidates.find((f) => (f as { key?: unknown } | null)?.key === key);
  if (!ready) return false;
  await io.store.writeJson(`${dir}/${FATAL_SQUADS_FILE}`, ready);
  return true;
}

/**
 * Computes (in a worker) the automatic Fatal squads of the update in use when it has none yet, and stores them with it.
 * Run after runUpdate (result.fatalPending). Written only if that version is still the one in use when they are ready
 * (a rollback or a newer update meanwhile drops them). A failure is only a message: the app then computes them itself.
 */
export async function completeFatalSquads(io: RunnerIO): Promise<FatalCompletion> {
  const state = await readState(io);
  const meta = await io.bundled.readJson('meta.json');
  if (!isActive(state, meta) || !io.computeFatalSquads) return { status: 'skipped', message: 'sin datos nuevos en uso' };
  const version = state.current as string;
  const dir = `versions/${version}`;
  const players = (await io.store.readJson(`${dir}/players.json`)) as Bundle['players'] | null;
  const fatal = (await io.store.readJson(`${dir}/fatal.json`)) as Bundle['fatal'] | null;
  if (!players || !fatal) return { status: 'skipped', message: 'la versión en uso no tiene datos' };
  const key = fatalSquadsJobKey({ players, fatal });
  if ((await io.store.readJson(`${dir}/${FATAL_SQUADS_FILE}`) as { key?: unknown } | null)?.key === key) {
    return { status: 'skipped', message: 'ya estaban calculadas' };
  }
  try {
    const formations = (await io.bundled.readJson('formations.json')) as FatalSquadsJob['formations'];
    const file = await io.computeFatalSquads({ players, formations, fatal });
    if ((await readState(io)).current !== version) return { status: 'skipped', message: 'los datos en uso cambiaron mientras se calculaban' };
    if (file.key !== key) throw new Error('el resultado no corresponde a estos datos');
    await io.store.writeJson(`${dir}/${FATAL_SQUADS_FILE}`, file);
    return { status: 'done', message: 'plantillas del Fatal calculadas' };
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    return { status: 'failed', message: `Las plantillas del Fatal no se han podido precalcular (${why}): la app las calculará ella misma.` };
  }
}

/**
 * The SBC solutions a new data version starts from: the file of the update in use, else the installed one (the installer
 * ships it). SBC solutions are frozen per SBC definition (src/engine/sbcSolutions.ts), so every entry stays valid for the
 * SBC that did not change; only the new or changed ones are solved afterwards (electron/sbcPrecompute.cjs, the daily job).
 * Without this a local update (no GitHub package) left the new version without any solution. Nothing to carry: no file.
 */
export async function carrySbcSolutions(io: RunnerIO, dir: string, inUse: string | null): Promise<void> {
  const inUseFile = inUse ? await io.store.readJson(`versions/${inUse}/${SBC_SOLUTIONS_FILE}`) : null;
  const file = inUseFile ?? (await tryRead(() => io.bundled.readJson(SBC_SOLUTIONS_FILE)));
  if (file && typeof file === 'object') await io.store.writeJson(`${dir}/${SBC_SOLUTIONS_FILE}`, file);
}

/** Reads a first_seen.json map; anything that is not a map of id -> string is ignored. */
function asFirstSeen(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([, at]) => typeof at === 'string')) as Record<string, string>;
}

/**
 * When each card first showed up in the app's data (home screen "Cartas nuevas"): the map of the update in use (else the
 * installed one) plus every card of the new bundle that neither that map nor the installed players know, stamped now.
 * Earlier dates are kept. An entry older than FIRST_SEEN_KEEP_DAYS is dropped only when it is no longer needed: its card
 * is installed with the app (never stamped) or no longer in the data. A card that is still new to the installed data keeps
 * its old stamp, otherwise it would be stamped "now" again and reappear as new (the file stays bounded by the cards an
 * update adds on top of the installed data).
 */
async function saveFirstSeen(io: RunnerIO, dir: string, bundle: Bundle, inUse: string | null): Promise<void> {
  const now = io.now();
  const inUseMap = inUse ? await io.store.readJson(`versions/${inUse}/${FIRST_SEEN_FILE}`) : null;
  const previous = asFirstSeen(inUseMap ?? (await tryRead(() => io.bundled.readJson(FIRST_SEEN_FILE))));
  const installed = (await io.bundled.readJson('players.json')) as Bundle['players'];
  const installedIds = new Set(installed.rows.map((r) => r[0] as string));
  const merged: Record<string, string> = { ...previous };
  for (const row of bundle.players.rows) {
    const id = row[0] as string;
    if (!(id in merged) && !installedIds.has(id)) merged[id] = now.toISOString();
  }
  const oldest = now.getTime() - FIRST_SEEN_KEEP_DAYS * 86_400_000;
  const inBundle = new Set(bundle.players.rows.map((r) => r[0] as string));
  const kept = Object.entries(merged).filter(([id, at]) => Date.parse(at) >= oldest || (inBundle.has(id) && !installedIds.has(id)));
  await io.store.writeJson(`${dir}/${FIRST_SEEN_FILE}`, Object.fromEntries(kept));
}

/** Anything in the data itself (a new game version alone needs no new data folder). */
const hasDataChanges = (c: Changes) => c.newCards.length > 0 || c.changedCards > 0 || c.newGroups.length > 0
  || c.changedGroups.length > 0 || c.newObjectives.length > 0 || c.changedObjectives.length > 0 || c.newEvos.length > 0 || c.standardChanged || c.fatalChanged || c.newRarities.length > 0;

const versionName = (d: Date) => `v${d.toISOString().replace(/[:.]/g, '-')}`;

export async function saveResult(io: RunnerIO, state: UpdateState, result: RunResult): Promise<RunResult> {
  const at = io.now().toISOString();
  const next: UpdateState = {
    ...state, lastCheck: at,
    lastResult: { status: result.status, summary: result.summary, warnings: result.warnings, errors: result.errors, at },
    lastUpdate: result.status === 'updated' ? { at, summary: result.summary } : state.lastUpdate,
  };
  await io.store.writeJson('state.json', next);
  return result;
}

/** One update run (the scheduled task, or "Actualizar ahora"). Never throws: failures come back as status 'failed'. */
export async function runUpdate(io: RunnerIO, options: { force?: boolean } = {}): Promise<RunResult> {
  const state = await readState(io);
  const warnings: string[] = [];
  try {
    const meta = (await io.bundled.readJson('meta.json')) as { generatedAt: string };
    const configs = await listDocs(io, 'configs', warnings);
    const latest = configs.sort((a, b) => (seasonNumber(b.id) ?? 0) - (seasonNumber(a.id) ?? 0))[0];
    if (!latest) throw new Error('el servidor no tiene ninguna configuración de la temporada 27');
    // "Choose your card" evos and the Fatal bonuses rotate without touching the config, so each is checked on its own.
    const standardRef = await latestSeasonRef(io, 'evosStandard', warnings);
    const standardSeen = standardRef?.updateTime ?? null;
    const [fatalSimRef, fatalMyclubRef] = await Promise.all([latestSeasonRef(io, 'fatalSim', warnings), latestSeasonRef(io, 'fatalMyClub', warnings)]);
    const fatalSeen = `${fatalSimRef?.updateTime ?? ''}|${fatalMyclubRef?.updateTime ?? ''}`;
    const objectiveRefs = await listDocs(io, 'objectives', warnings);
    const objectivesSeen = objectiveRefs.length ? objectiveRefs.map((r) => `${r.id}@${r.updateTime}`).sort().join('|') : null;
    // Documents edited in place (same id, new updateTime) do not touch the config either: fingerprint their versions.
    const [updates, sbcGroups, images, eliteRefs] = await Promise.all(
      ['updates', 'sbcGroups', 'images', 'evosElite'].map((c) => listDocs(io, c, warnings)),
    );
    const sourcesSeen = hashText([['updates', updates], ['sbcGroups', sbcGroups], ['images', images], ['evosElite', eliteRefs]]
      .flatMap(([c, refs]) => (refs as { id: string; updateTime: string }[]).map((r) => `${c}/${r.id}@${r.updateTime}`)).sort().join('|'));
    if (!options.force && state.configId === latest.id && state.baseBundle === meta.generatedAt
        && state.sourcesSeen === sourcesSeen && state.standardSeen === standardSeen && state.fatalSeen === fatalSeen && state.objectivesSeen === objectivesSeen
        && state.fatalSquadsVersion === FATAL_SQUADS_VERSION) {
      return await saveResult(io, state, { status: 'unchanged', summary: 'Sin novedades', warnings: [], errors: [], changes: null });
    }

    const config = decodeDoc(await getDoc(io, 'configs', latest));
    const eliteRef = eliteRefs.find((r) => seasonNumber(r.id) === config.evosElite);
    const [updateDocs, groupDocs, imageDocs, objectiveDocs, eliteDocs, standardDoc, fatalSimDoc, fatalMyclubDoc] = await Promise.all([
      getAll(io, 'updates', updates), getAll(io, 'sbcGroups', sbcGroups), getAll(io, 'images', images),
      getAll(io, 'objectives', objectiveRefs),
      getAll(io, 'evosElite', eliteRef ? [eliteRef] : []),
      standardRef ? getDoc(io, 'evosStandard', standardRef) : Promise.resolve(null),
      fatalSimRef ? getDoc(io, 'fatalSim', fatalSimRef) : Promise.resolve(null),
      fatalMyclubRef ? getDoc(io, 'fatalMyClub', fatalMyclubRef) : Promise.resolve(null),
    ]);

    const base = await readBundle((f) => io.bundled.readJson(f));
    const inUseStyles = isActive(state, meta)
      ? ((await io.store.readJson(`versions/${state.current}/card_styles.json`)) as Record<string, CardStyle> | null) ?? {}
      : {};
    const newStyles = await newDesigns(io, imageDocs, new Set(Object.keys(base.cardStyles)), warnings, inUseStyles);
    const knownRewards = new Set(Object.keys((await io.bundled.readJson('rewards.json')) as object));
    const result = buildUpdate(base, {
      config, updates: updateDocs, sbcGroups: groupDocs, evosElite: eliteDocs[0] ?? null, evosStandard: standardDoc,
      fatalSim: fatalSimDoc, fatalMyClub: fatalMyclubDoc, images: imageDocs, objectives: objectiveDocs, newStyles,
    }, { knownRewards, gameVersion: BUNDLED_GAME_VERSION, hasImage: (kind, id) => io.bundled.hasAsset(`img/${kind}/${id}.png`) });
    warnings.push(...result.problems.warnings);
    // A source with cards that failed validation is not marked as seen: the next run looks at it again.
    const retrySources = result.rejectedFrom.includes('updates') || result.rejectedFrom.includes('sbcGroups') || result.rejectedFrom.includes('evosElite');
    const retryObjectives = result.rejectedFrom.includes('objectives');
    if (result.problems.errors.length) {
      return await saveResult(io, state, { status: 'failed', summary: 'No se ha actualizado', warnings, errors: result.problems.errors, changes: null });
    }
    await newImages(io, result.bundle, new Set(result.changes.newCards.map((c) => c.id)), warnings);

    // News since the last update (or since the installed data), for the notification.
    const previous = isActive(state, meta) ? await readBundle((f) => io.store.readJson(`versions/${state.current}/${f}`)) : base;
    const reported = result.changes.gameVersion !== state.gameVersionSeen ? result.changes.gameVersion : null;
    const news = diffBundles(previous, result.bundle, reported, (id) => result.bundle.lookups.rarities[id]?.name ?? titleCase(id));
    const summary = changeSummary(news);

    // A new version folder only when the data really changed since the one in use (or the installed data), or when it is
    // asked for (force, a newer Fatal generator, an update built on older installed data). Otherwise the one in use stays.
    const active = isActive(state, meta);
    const rebuild = options.force === true || state.fatalSquadsVersion !== FATAL_SQUADS_VERSION || !active;
    let current: string | null = active ? state.current : null;
    let fatalPending = false;
    if (!hasDataChanges(result.changes)) {
      current = null; // the data equals the installed one
    } else if (rebuild || hasDataChanges(news)) {
      current = versionName(io.now());
      for (const [key, file] of Object.entries(DATA_FILES)) await io.store.writeJson(`versions/${current}/${file}`, result.bundle[key as keyof Bundle]);
      await io.store.writeJson(`versions/${current}/meta.json`, { ...meta, update: { configId: latest.id, builtAt: io.now().toISOString() } });
      await saveFirstSeen(io, `versions/${current}`, result.bundle, active ? state.current : null);
      await carrySbcSolutions(io, `versions/${current}`, active ? state.current : null);
      const reused = await reuseFatalSquads(io, `versions/${current}`, result.bundle, active ? state.current : null);
      fatalPending = !reused && io.computeFatalSquads !== undefined;
    }
    const nextPrevious = state.current && state.current !== current ? state.current : state.previous;
    // Never remove the version in use, the one rollback goes back to, or the one just written.
    const keep = new Set([current, state.current, nextPrevious].filter(Boolean));
    for (const dir of await io.store.listDirs('versions')) if (!keep.has(dir)) await io.store.removeDir(`versions/${dir}`);

    const next: UpdateState = {
      ...state, current, previous: nextPrevious,
      baseBundle: meta.generatedAt, configId: latest.id, gameVersionSeen: result.changes.gameVersion, standardSeen, fatalSeen,
      objectivesSeen: retryObjectives ? state.objectivesSeen : objectivesSeen, sourcesSeen: retrySources ? state.sourcesSeen : sourcesSeen,
      fatalSquadsVersion: FATAL_SQUADS_VERSION,
    };
    const status: RunStatus = summary === 'Sin novedades' ? 'unchanged' : 'updated';
    return await saveResult(io, next, { status, summary, warnings, errors: [], changes: news, fatalPending });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    const error = NETWORK_ERROR.test(why) ? `No se pudo conectar con el servidor del juego (${why}).` : `Error al actualizar: ${why}.`;
    return saveResult(io, state, { status: 'failed', summary: 'No se ha actualizado', warnings: [], errors: [error], changes: null });
  }
}

/** Back to the previous update, or to the installed data when there is none. */
export async function rollback(io: RunnerIO): Promise<UpdateState> {
  const state = await readState(io);
  if (state.previous && !(await io.store.listDirs('versions')).includes(state.previous)) {
    throw new Error('La versión anterior ya no existe: no se puede volver atrás.');
  }
  const next = { ...state, current: state.previous, previous: null };
  await io.store.writeJson('state.json', next);
  return next;
}
