import { asObjectives } from '../lib/objectives/objectives';
import { parseReleaseDates } from '../lib/cards/cardRelease';
import { parseFirstSeen } from '../lib/cards/newPlayers';
import { BASES } from '../lib/platform/platform';
import type { CardStyle, DataBundle, DraftData, EvoData, FatalData, Formation, LtmData, Lookups, Player, RewardInfo, SbcData } from './types';

const DATA_URL = BASES.data;

async function getJson<T>(file: string): Promise<T> {
  const res = await fetch(`${DATA_URL}/${file}`);
  if (!res.ok) throw new Error(`No se pudo cargar ${file} (${res.status})`);
  return (await res.json()) as T;
}

/** A file the app can live without (it falls back to computing the data itself): null when missing or unreadable. */
async function getOptionalJson(file: string, init?: RequestInit): Promise<unknown> {
  try {
    const res = await fetch(`${DATA_URL}/${file}`, init);
    return res.ok ? ((await res.json()) as unknown) : null;
  } catch {
    return null;
  }
}

/** players.json is columnar ({cols, rows}); turn each row into a typed object once at startup. */
/** Like the optional files above but never from the HTTP cache: for files that change while the app is open (a partial Best). */
export async function loadFreshOptionalJson(file: string): Promise<unknown> {
  try {
    const res = await fetch(`${DATA_URL}/${file}`, { cache: 'no-store' });
    return res.ok ? ((await res.json()) as unknown) : null;
  } catch {
    return null;
  }
}

/** data/meta.json (date of the data), for the web build's "Datos del …" label. */
export const loadMeta = (): Promise<unknown> => getOptionalJson('meta.json');
/** The default Fatal squads again, fresh (they are written to the update in use after the page loaded it). */
export const loadFatalSquads = (): Promise<unknown> => getOptionalJson('fatal_squads.json', { cache: 'no-store' });
/** The SBC solutions again, fresh (the main process completes them in the update in use after the page loaded them). */
export const loadSbcSolutions = (): Promise<unknown> => loadFreshOptionalJson('sbc_solutions.json');

export function rowsToPlayers(cols: string[], rows: unknown[][]): Player[] {
  return rows.map((row) => {
    const p: Record<string, unknown> = {};
    cols.forEach((c, i) => { p[c] = row[i]; });
    return p as unknown as Player;
  });
}

/** draft.json, or null when it is missing or has no leagues (the Draft page then shows nothing). */
export function asDraft(raw: unknown): DraftData | null {
  const leagues = (raw as { leagues?: unknown } | null)?.leagues;
  return Array.isArray(leagues) && leagues.length ? (raw as DraftData) : null;
}

export async function loadData(): Promise<DataBundle> {
  const [players, lookups, cardStyles, formations, sbcs, rewards, evos, ltm, fatal, fatalSquads, fatalBest, firstSeen, objectives, draft, releaseDates, sbcSolutions] = await Promise.all([
    getJson<{ cols: string[]; rows: unknown[][] }>('players.json'),
    getJson<Lookups>('lookups.json'),
    getJson<Record<string, CardStyle>>('card_styles.json'),
    getJson<Formation[]>('formations.json'),
    getJson<SbcData>('sbcs.json'),
    getJson<Record<string, RewardInfo>>('rewards.json'),
    getJson<EvoData>('evos.json'),
    getJson<LtmData>('ltm.json'),
    getJson<FatalData>('fatal.json'),
    getOptionalJson('fatal_squads.json'),
    getOptionalJson('fatal_best.json'),
    getOptionalJson('first_seen.json'),
    getOptionalJson('objectives.json'),
    getOptionalJson('draft.json'),
    getOptionalJson('release_dates.json'),
    getOptionalJson('sbc_solutions.json'),
  ]);
  const list = rowsToPlayers(players.cols, players.rows);
  return {
    players: list, byId: new Map(list.map((p) => [p.id, p])), lookups, cardStyles, formations, sbcs, rewards, evos, ltm,
    fatal, fatalSquads, fatalBest, firstSeen: { ...parseFirstSeen(firstSeen) }, objectives: asObjectives(objectives),
    draft: asDraft(draft), releaseDates: parseReleaseDates(releaseDates), sbcSolutions,
  };
}
