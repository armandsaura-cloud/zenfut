import { changeSummary, diffBundles, titleCase, type Bundle } from './buildUpdate';
import { fatalSquadsJobKey } from './fatalSquadsJob';
import { carrySbcSolutions, isActive, newImages, readBundle, readState, runUpdate, saveResult, tryRead, type RunnerIO, type RunResult, type UpdateState } from './runner';

/**
 * The signed data package made twice a day by the GitHub job (tools/daily, .github/workflows/daily-data.yml), installed
 * as a version of the update folder. The app no longer has to compute the data, the Fatal and Best squads and the SBC
 * solutions itself: it downloads them. The download and the signature check live in the main process
 * (electron/packageSource.cjs, electron/packageVerify.cjs); this file only sees a package that already checked out.
 * Then the usual check against the game's server runs (runUpdate): it finds nothing new when the package is current,
 * and computes on this PC only what the package did not bring (the fallback when the GitHub job did not run).
 */

/** What the app asks the package source for. */
export interface PackageWanted {
  /** Sequence of the last package already installed or looked at; only a newer one is wanted. */
  lastSequence: number | null;
  /** generatedAt of the data installed with the app: a package built on other installed data is of no use. */
  baseBundle: string;
}
/** A verified package: the signed manifest fields the app needs and its files (path -> bytes). */
export interface DataPackage {
  manifest: { sequence: number; generatedAt: string; baseBundle: string; versionName: string };
  files: ReadonlyMap<string, Uint8Array>;
}
export type PackageOutcome =
  | { status: 'installed'; result: RunResult }
  | { status: 'skipped' | 'failed'; message: string };

const RUNNER_STATE_PATH = 'data/runner_state.json';
const VERSION_NAME_RX = /^v[A-Za-z0-9._-]{1,63}$/;
/** Data files a package must carry (the ones runUpdate writes) and the ones it may carry. */
const REQUIRED_DATA = ['players.json', 'lookups.json', 'sbcs.json', 'evos.json', 'card_styles.json', 'fatal.json', 'objectives.json', 'meta.json', 'first_seen.json'];
const OPTIONAL_DATA = ['fatal_squads.json', 'fatal_best.json', 'sbc_solutions.json'];
const IMAGE_RX = /^assets\/img\/(card|sbc)\/[A-Za-z0-9_-]{1,64}\.png$/;
const RUNNER_TEXT_FIELDS = ['configId', 'gameVersionSeen', 'standardSeen', 'fatalSeen', 'objectivesSeen', 'sourcesSeen'] as const;
const MAX_RUNNER_TEXT = 4000;

type RunnerFields = Pick<UpdateState, (typeof RUNNER_TEXT_FIELDS)[number] | 'fatalSquadsVersion'>;

const decoder = new TextDecoder('utf-8', { fatal: true });
const parseJson = (bytes: Uint8Array, name: string): unknown => {
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    throw new Error(`${name} no es JSON válido`);
  }
};

/**
 * The runner fields of data/runner_state.json (what the GitHub job already checked on the game's server): exactly the
 * known fields with the right types, else throws. Same rules as tools/daily/lib/runnerState.cjs.
 */
export function parseRunnerFields(raw: unknown): RunnerFields {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('runner_state.json no válido');
  const known = new Set<string>([...RUNNER_TEXT_FIELDS, 'fatalSquadsVersion']);
  if (Object.keys(raw).some((k) => !known.has(k))) throw new Error('runner_state.json con campos desconocidos');
  const obj = raw as Record<string, unknown>;
  const out: Record<string, string | number | null> = {};
  for (const key of RUNNER_TEXT_FIELDS) {
    const v = obj[key];
    if (v != null && (typeof v !== 'string' || v.length > MAX_RUNNER_TEXT)) throw new Error(`runner_state.json: ${key} no válido`);
    out[key] = typeof v === 'string' ? v : null;
  }
  const version = obj.fatalSquadsVersion;
  if (version != null && !Number.isInteger(version)) throw new Error('runner_state.json: fatalSquadsVersion no válido');
  out.fatalSquadsVersion = Number.isInteger(version) ? (version as number) : null;
  return out as unknown as RunnerFields;
}

/** Card id -> ISO date, ignoring anything else. */
function asDateMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([, at]) => typeof at === 'string')) as Record<string, string>;
}

/** The package's first_seen.json joined with the one in use: the earlier date of a card wins (it is not "new" again). */
function mergeFirstSeen(fromPackage: unknown, inUse: unknown): Record<string, string> {
  const merged = { ...asDateMap(fromPackage) };
  for (const [id, at] of Object.entries(asDateMap(inUse))) if (id in merged && at < merged[id]) merged[id] = at;
  return merged;
}

/**
 * Splits and checks the package files: data files by name, images by path. A file this app does not know (a newer job
 * may add data files; breaking changes raise minAppVersion instead) is left out, never written.
 */
function sortFiles(pkg: DataPackage): { data: Map<string, unknown>; images: Map<string, Uint8Array>; runner: RunnerFields } {
  const data = new Map<string, unknown>();
  const images = new Map<string, Uint8Array>();
  let runner: RunnerFields | null = null;
  for (const [path, bytes] of pkg.files) {
    if (path === RUNNER_STATE_PATH) runner = parseRunnerFields(parseJson(bytes, 'runner_state.json'));
    else if (path.startsWith('data/') && [...REQUIRED_DATA, ...OPTIONAL_DATA].includes(path.slice(5))) data.set(path.slice(5), parseJson(bytes, path));
    else if (IMAGE_RX.test(path)) images.set(path, bytes);
  }
  const missing = REQUIRED_DATA.find((name) => !data.has(name));
  if (missing) throw new Error(`al paquete le falta ${missing}`);
  if (!runner) throw new Error(`al paquete le falta ${RUNNER_STATE_PATH}`);
  return { data, images, runner };
}

/** Remembers the package sequence without installing it (so it is not downloaded again). */
async function markSeen(io: RunnerIO, state: UpdateState, sequence: number): Promise<void> {
  await io.store.writeJson('state.json', { ...state, packageSequence: sequence });
}

/**
 * Installs a verified package as the version in use. Skipped when it is not for the installed data, is not newer than
 * the last one, or the data in use were built here after it. Everything is written before state.json, so a failure
 * halfway leaves the version in use as it was. Never throws: problems come back as 'failed'.
 */
export async function installPackage(io: RunnerIO, pkg: DataPackage): Promise<PackageOutcome> {
  try {
    const state = await readState(io);
    const meta = (await io.bundled.readJson('meta.json')) as { generatedAt: string };
    const { manifest } = pkg;
    if (manifest.baseBundle !== meta.generatedAt) return { status: 'skipped', message: 'el paquete es para otra versión de la app' };
    if (state.packageSequence !== null && manifest.sequence <= state.packageSequence) return { status: 'skipped', message: 'ya instalado' };
    if (!VERSION_NAME_RX.test(manifest.versionName)) throw new Error('nombre de versión no válido');
    const active = isActive(state, meta);
    const inUseDir = active ? `versions/${state.current}` : null;
    const builtAt = inUseDir ? ((await io.store.readJson(`${inUseDir}/meta.json`)) as { update?: { builtAt?: unknown } } | null)?.update?.builtAt : null;
    if (manifest.versionName === state.current || manifest.versionName === state.previous
        || (typeof builtAt === 'string' && builtAt > manifest.generatedAt)) {
      await markSeen(io, state, manifest.sequence);
      return { status: 'skipped', message: 'los datos en uso ya son igual de recientes' };
    }

    const { data, images, runner } = sortFiles(pkg);
    const dir = `versions/${manifest.versionName}`;
    await io.store.removeDir(dir); // a half-written copy of an earlier try
    const inUseFirstSeen = inUseDir ? await io.store.readJson(`${inUseDir}/first_seen.json`) : await tryRead(() => io.bundled.readJson('first_seen.json'));
    for (const [name, json] of data) {
      await io.store.writeJson(`${dir}/${name}`, name === 'first_seen.json' ? mergeFirstSeen(json, inUseFirstSeen) : json);
    }
    // A package without SBC solutions (an older or partial job run) keeps the frozen ones in use.
    if (!data.has('sbc_solutions.json')) await carrySbcSolutions(io, dir, active ? state.current : null);
    for (const [path, bytes] of images) await io.store.writeBytes(path, bytes);

    const warnings: string[] = [];
    const bundle = await readBundle((f) => io.store.readJson(`${dir}/${f}`));
    const installed = (await io.bundled.readJson('players.json')) as Bundle['players'];
    const installedIds = new Set(installed.rows.map((r) => r[0] as string));
    // Faces do not travel in the package: the ones of cards the installed app does not have come from the image server.
    await newImages(io, bundle, new Set(bundle.players.rows.map((r) => r[0] as string).filter((id) => !installedIds.has(id))), warnings);

    const previousBundle = inUseDir ? await readBundle((f) => io.store.readJson(`${inUseDir}/${f}`)) : await readBundle((f) => io.bundled.readJson(f));
    const reported = runner.gameVersionSeen !== state.gameVersionSeen ? runner.gameVersionSeen : null;
    const news = diffBundles(previousBundle, bundle, reported, (id) => bundle.lookups.rarities[id]?.name ?? titleCase(id));
    const summary = changeSummary(news);
    const squads = data.get('fatal_squads.json') as { key?: unknown } | undefined;
    const fatalPending = squads?.key !== fatalSquadsJobKey(bundle) && io.computeFatalSquads !== undefined;

    const nextPrevious = state.current && state.current !== manifest.versionName ? state.current : state.previous;
    const next: UpdateState = {
      ...state, ...runner, current: manifest.versionName, previous: nextPrevious, baseBundle: manifest.baseBundle, packageSequence: manifest.sequence,
    };
    const status = summary === 'Sin novedades' ? 'unchanged' : 'updated';
    const result = await saveResult(io, next, { status, summary, warnings, errors: [], changes: news, fatalPending });
    // Only once the new state is saved: never remove the version in use, the one rollback goes back to, or the new one.
    const keep = new Set([manifest.versionName, nextPrevious].filter(Boolean));
    for (const old of await io.store.listDirs('versions')) if (!keep.has(old)) await io.store.removeDir(`versions/${old}`);
    return { status: 'installed', result };
  } catch (err) {
    return { status: 'failed', message: err instanceof Error ? err.message : String(err) };
  }
}

/** Downloads (io.fetchPackage) and installs the newest package, if any. Never throws. */
export async function checkPackage(io: RunnerIO): Promise<PackageOutcome> {
  if (!io.fetchPackage) return { status: 'skipped', message: 'sin origen de paquetes' };
  try {
    const state = await readState(io);
    const meta = (await io.bundled.readJson('meta.json')) as { generatedAt: string };
    const pkg = await io.fetchPackage({ lastSequence: state.packageSequence, baseBundle: meta.generatedAt });
    if (!pkg) return { status: 'skipped', message: 'no hay un paquete más nuevo' };
    return await installPackage(io, pkg);
  } catch (err) {
    return { status: 'failed', message: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * One full update run: the GitHub package first, then the check against the game's server (which computes here only
 * what is still missing). When the package brought the news and the server check found nothing more, the run reports
 * the package's news; a server check that failed after a package was installed is only a warning.
 */
export async function runUpdateWithPackage(io: RunnerIO, options: { force?: boolean } = {}): Promise<{ result: RunResult; pkg: PackageOutcome }> {
  const pkg = await checkPackage(io);
  const local = await runUpdate(io, options);
  if (pkg.status !== 'installed') return { result: local, pkg };
  if (local.status === 'updated') {
    // The server moved after the GitHub run: both brought news (the server's are measured against the package's version).
    const summary = pkg.result.status === 'updated' ? `${pkg.result.summary} Después: ${local.summary}` : local.summary;
    const both: RunResult = { ...local, summary, fatalPending: local.fatalPending || pkg.result.fatalPending };
    return { result: await saveResult(io, await readState(io), both), pkg };
  }
  const merged: RunResult = {
    ...pkg.result,
    warnings: [...pkg.result.warnings, ...local.warnings, ...local.errors],
    fatalPending: pkg.result.fatalPending || local.fatalPending,
  };
  return { result: await saveResult(io, await readState(io), merged), pkg };
}
