import type { Lookups, Sbc, SbcCondition } from '../../data/types';
import { BRONZE_MAX_RATING, playerName } from '../../engine/sbcConditions';
import { clubUrl, leagueUrl, nationUrl } from '../cards/assets';

/** One SBC requirement in plain Spanish: what is counted, the target, and an optional badge image. */
export interface ConditionText { label: string; target: string; icon: string | null }

const OP_TEXT: Readonly<Record<string, string>> = { exactly: 'Exactamente', min: 'Mín.', max: 'Máx.' };

const COUNT_LABELS: Readonly<Record<string, string>> = {
  players: 'Jugadores',
  rating: 'Media del equipo',
  chemistry: 'Química',
  nations: 'Naciones distintas',
  leagues: 'Ligas distintas',
  clubs: 'Clubes distintos',
  colors: 'Tipos de carta distintos',
  special_cards: 'Cartas especiales',
  icons_and_heroes: 'Icons y héroes',
  same_nation: 'Jugadores de la misma nación',
  same_league: 'Jugadores de la misma liga',
  same_club: 'Jugadores del mismo club',
  bronze_cards: `Cartas de bronce (media ${BRONZE_MAX_RATING} o menos)`,
};

const nameOf = (table: Lookups['nations'], id: string) => table[id]?.name ?? `#${id}`;

export function targetText(c: SbcCondition): string {
  return `${OP_TEXT[c.op ?? ''] ?? c.op ?? ''} ${c.value ?? ''}`.trim();
}

export function conditionText(c: SbcCondition, lookups: Lookups): ConditionText {
  const target = targetText(c);
  const attr = c.attr ?? '';
  switch (c.type) {
    case 'nation': return { label: `Jugadores de ${nameOf(lookups.nations, attr)}`, target, icon: nationUrl(Number(attr)) };
    case 'league': return { label: `Jugadores de ${nameOf(lookups.leagues, attr)}`, target, icon: leagueUrl(Number(attr)) };
    case 'club': return { label: `Jugadores del ${nameOf(lookups.clubs, attr)}`, target, icon: clubUrl(Number(attr)) };
    case 'color': return { label: `Cartas ${lookups.rarities[attr]?.name ?? attr}`, target, icon: null };
    case 'position': return { label: `Jugadores en posición ${attr}`, target, icon: null };
    case 'player_rating': return { label: `Cartas de media ${attr}+`, target, icon: null };
    case 'player': return { label: `Cartas de ${playerName(attr)}`, target, icon: null };
    default: return { label: COUNT_LABELS[c.type] ?? c.type, target, icon: null };
  }
}

/** Short summary for list rows, e.g. "Media 81 · Química 25". */
export function sbcSummary(conditions: readonly SbcCondition[]): string {
  const parts: string[] = [];
  const rating = conditions.find((c) => c.type === 'rating');
  const chem = conditions.find((c) => c.type === 'chemistry');
  if (rating) parts.push(`Media ${rating.value}`);
  if (chem) parts.push(`Química ${chem.value}`);
  return parts.join(' · ');
}

/** "Normal" rather than "Media" so it is not confused with the team rating ("media"). */
export const DIFFICULTY_LABELS: Readonly<Record<string, string>> = { easy: 'Fácil', medium: 'Normal', hard: 'Difícil' };

/** Header chips: number of cards, formation (full squads), difficulty, repeatable. */
export function sbcTags(sbc: Sbc, size: number): string[] {
  return [
    size === 1 ? '1 carta' : `${size} cartas`,
    size === 11 ? sbc.formation : null,
    sbc.difficulty ? `Dificultad ${DIFFICULTY_LABELS[sbc.difficulty]?.toLowerCase() ?? sbc.difficulty}` : null,
    sbc.numAvailable > 1 ? `Repetible ×${sbc.numAvailable}` : null,
  ].filter((t): t is string => t !== null);
}
