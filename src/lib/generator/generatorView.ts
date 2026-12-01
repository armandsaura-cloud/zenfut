import type { LookupEntry, Lookups, Player } from '../../data/types';
import { computeChemistry, type ChemReason, type ChemResult } from '../../engine/chemistry';
import { toFatalCards, type Bonus, type FatalCard, type TeamBonus } from '../../engine/fatal';
import { clubUrl, leagueUrl, nationUrl } from '../cards/assets';

/** Everything the results view needs about one squad laid out on its formation. */
export interface SquadView {
  chem: ChemResult;
  /** Effective duel values per slot (base stat + bonuses + chemistry bonus). */
  cards: FatalCard[];
}

export function describeSquad(slots: readonly string[], squad: readonly Player[], bonuses: readonly Bonus[]): SquadView {
  return { chem: computeChemistry(slots, squad), cards: toFatalCards(slots, squad, bonuses) };
}

export const REASON_LABELS: Readonly<Record<ChemReason, string>> = {
  empty: 'Vacío',
  'out-of-position': 'Fuera de posición',
  icon: 'Icon',
  hero: 'Hero',
  self: 'Especial',
  normal: 'Normal',
};

const percent = new Intl.NumberFormat('es-ES', { style: 'percent', minimumFractionDigits: 0, maximumFractionDigits: 1 });
/** 0.713 -> "71,3 %" */
export const formatPct = (fraction: number): string => percent.format(fraction);

export type TeamCountKind = 'nation' | 'league' | 'club';

export interface TeamCountEntry { id: number; name: string; count: number; imgSrc: string }

const TABLES: Readonly<Record<TeamCountKind, { table: (l: Lookups) => Record<string, LookupEntry>; img: (id: number) => string }>> = {
  nation: { table: (l) => l.nations, img: nationUrl },
  league: { table: (l) => l.leagues, img: leagueUrl },
  club: { table: (l) => l.clubs, img: clubUrl },
};

/** Nations / leagues / clubs that count at least `minCount` times in the squad, biggest first. */
export function teamCountEntries(
  counts: ReadonlyMap<number, number>, kind: TeamCountKind, lookups: Lookups, minCount = 2,
): TeamCountEntry[] {
  const { table, img } = TABLES[kind];
  const names = table(lookups);
  return [...counts.entries()]
    .filter(([, count]) => count >= minCount)
    .map(([id, count]) => ({ id, count, name: names[String(id)]?.name ?? `#${id}`, imgSrc: img(id) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'));
}

const TEAM_NOUNS: Readonly<Record<TeamBonus['kind'], readonly [string, string]>> = {
  colors: ['tipo de carta', 'tipos de carta'],
  nations: ['nación', 'naciones'],
  leagues: ['liga', 'ligas'],
  clubs: ['club', 'clubes'],
  special_cards: ['carta especial', 'cartas especiales'],
  same_nation: ['jugador de la misma nación', 'jugadores de la misma nación'],
  same_league: ['jugador de la misma liga', 'jugadores de la misma liga'],
  same_club: ['jugador del mismo club', 'jugadores del mismo club'],
};

/** "6+ tipos de carta" / "Máx. 1 tipo de carta": how the game writes series conditions. */
export function teamBonusText(b: Pick<TeamBonus, 'kind' | 'op' | 'value'>): string {
  const [one, many] = TEAM_NOUNS[b.kind];
  const noun = b.value === 1 ? one : many;
  return b.op === 'min' ? `${b.value}+ ${noun}` : `Máx. ${b.value} ${noun}`;
}
