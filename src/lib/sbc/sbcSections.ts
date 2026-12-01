import type { SbcGroup } from '../../data/types';
import type { SbcSection } from './sbcList';
import { BRAND } from '../../brand';
import { LEGENDS_CATEGORY } from '../../updater/safeInput';
import { readStored, writeStoredJson } from '../storage/browserStorage';

/** The four "apartados" of the SBC list, in display order. */
export type ApartadoKey = 'players' | 'leagues' | 'upgrades' | 'loose';

export interface Apartado { key: ApartadoKey; title: string; sections: SbcSection[]; sbcCount: number }

const TITLES: Readonly<Record<ApartadoKey, string>> = { players: 'Jugadores', leagues: 'Ligas', upgrades: 'Mejoras', loose: 'Sueltos' };
const ORDER: readonly ApartadoKey[] = ['players', 'leagues', 'upgrades', 'loose'];

/** Which apartado a group belongs to: the game legends and player SBCs, leagues, or the rest (upgrades, foundations…). */
export function apartadoOfGroup(group: SbcGroup): Exclude<ApartadoKey, 'loose'> {
  // Committed data says 'legends'; updates saved before that change (and server data) carry the brand's own value.
  if (group.category === LEGENDS_CATEGORY || group.category === BRAND.gameId) return 'players';
  // League groups may carry a reward player id; they stay leagues.
  if (group.category === 'league') return 'leagues';
  return (group.players?.length ?? 0) > 0 ? 'players' : 'upgrades';
}

/** Splits the list sections into apartados; empty apartados are left out. The standalone section is the "Sueltos" one. */
export function buildApartados(sections: readonly SbcSection[]): Apartado[] {
  const buckets = new Map<ApartadoKey, SbcSection[]>(ORDER.map((k) => [k, []]));
  for (const s of sections) buckets.get(s.group ? apartadoOfGroup(s.group) : 'loose')!.push(s);
  return ORDER
    .map((key) => {
      const list = buckets.get(key)!;
      return { key, title: TITLES[key], sections: list, sbcCount: list.reduce((n, s) => n + s.sbcs.length, 0) };
    })
    .filter((a) => a.sections.length > 0);
}

const COLOURS: Readonly<Record<string, string>> = {
  purple: '#b784ff', gold: '#e3b04b', yellow: '#e3b04b', blue: '#5aa9ff', green: '#62e083', red: '#ff6b5e', orange: '#ffa23c',
  pink: '#ff7ac6', silver: '#c5ccd6', bronze: '#c98a55', cyan: '#4fd6e6', teal: '#3fd0b0', white: '#f0ece4',
};
const FALLBACK_COLOUR = '#e3b04b';

/** CSS colour for a group's `cellColor` (a game colour name); gold when unknown or absent. */
export function groupColour(cellColor: string | null | undefined): string {
  return COLOURS[(cellColor ?? '').trim().toLowerCase()] ?? FALLBACK_COLOUR;
}

const STORAGE_KEY = `${BRAND.gameId}.sbc.apartadosCerrados`;

/** Apartados the user collapsed (persisted; any storage failure just means "none"). */
export function loadCollapsed(storage: Pick<Storage, 'getItem'> | null): ReadonlySet<string> {
  return readStored(storage, STORAGE_KEY, (raw) => {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  }, new Set<string>());
}

export function saveCollapsed(storage: Pick<Storage, 'setItem'> | null, collapsed: ReadonlySet<string>): void {
  writeStoredJson(storage, STORAGE_KEY, [...collapsed]); // storage unavailable: not persisted
}

export function toggleKey(set: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
}
