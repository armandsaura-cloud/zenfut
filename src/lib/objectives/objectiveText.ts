import type { Lookups, ObjectivePackCondition, ObjectiveTask, SbcCondition } from '../../data/types';
import { clubUrl, leagueUrl, nationUrl } from '../cards/assets';
import { conditionText, type ConditionText } from '../sbc/sbcText';

/** Title of a task by its category, as the game groups them ("DRAFT · BUILDER", "SOBRES"…). */
const TITLES: Readonly<Record<string, string>> = {
  draft: 'DRAFT · BUILDER',
  draftEasy: 'DRAFT EASY · BUILDER',
  draftGoals: 'DRAFT · GOLES',
  draftAssists: 'DRAFT · ASISTENCIAS',
  draftCleanSheets: 'DRAFT · PORTERÍA A CERO',
  pack: 'SOBRES',
  packAny: 'SOBRES',
  fatalMyClubWins: 'FATAL MY CLUB · VICTORIAS',
  fatalMyClubDuels: 'FATAL MY CLUB · DUELOS',
  fatalDraftDuels: 'FATAL DRAFT · DUELOS',
};

export const taskTitle = (category: string): string => TITLES[category] ?? category.toUpperCase();

const OP_SHORT: Readonly<Record<string, string>> = { min: 'mín.', max: 'máx.', exactly: 'exacto' };
const COUNT_SHORT: Readonly<Record<string, string>> = {
  chemistry: 'Química', nations: 'Naciones', leagues: 'Ligas', clubs: 'Clubes', colors: 'Tipos de carta',
  same_club: 'Mismo club', same_nation: 'Misma nación', same_league: 'Misma liga',
};

const nameOf = (table: Lookups['nations'], id: string) => table[id]?.name ?? `#${id}`;
const rarityName = (lookups: Lookups, id: string) => lookups.rarities[id]?.name ?? id;

/** One draft condition of a task, short like the game shows it: "Serie A: mín. 8", "Cartas 91+: mín. 2", "Química: mín. 30". */
export function objectiveConditionText(c: SbcCondition, lookups: Lookups): ConditionText {
  const attr = c.attr ?? '';
  const target = `${OP_SHORT[c.op ?? ''] ?? c.op ?? ''} ${c.value ?? ''}`.trim();
  const counted = COUNT_SHORT[c.type];
  if (counted) return { label: counted, target, icon: null };
  switch (c.type) {
    case 'nation': return { label: nameOf(lookups.nations, attr), target, icon: nationUrl(Number(attr)) };
    case 'league': return { label: nameOf(lookups.leagues, attr), target, icon: leagueUrl(Number(attr)) };
    case 'club': return { label: nameOf(lookups.clubs, attr), target, icon: clubUrl(Number(attr)) };
    case 'player_rating': return { label: `Cartas ${attr}+`, target, icon: null };
    case 'position': return { label: `Posición ${attr}`, target, icon: null };
    case 'color': return { label: rarityName(lookups, attr), target, icon: null };
    default: return conditionText(c, lookups);
  }
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `${n} ${one}` : `${n} ${many}`);

/** "de España", "de la liga Serie A", "de Real Madrid", "en posición CAM"; null for a type without wording. */
function whoPhrase(c: SbcCondition, lookups: Lookups): string | null {
  const attr = c.attr ?? '';
  switch (c.type) {
    case 'nation': return `de ${nameOf(lookups.nations, attr)}`;
    case 'league': return `de la liga ${nameOf(lookups.leagues, attr)}`;
    case 'club': return `de ${nameOf(lookups.clubs, attr)}`;
    case 'position': return `en posición ${attr}`;
    case 'color': return `de tipo ${rarityName(lookups, attr)}`;
    default: return null;
  }
}

/** " con jugadores de España" / " con al menos 6 jugadores de España"; '' when the task has no filter. */
function withFilter(task: ObjectiveTask, lookups: Lookups): string {
  const c = task.condition;
  const who = c && whoPhrase(c, lookups);
  if (!c || !who) return '';
  const [one, many] = c.type === 'color' ? ['carta', 'cartas'] : ['jugador', 'jugadores'];
  const n = c.value ?? 1;
  if (c.op === 'max') return ` con como máximo ${plural(n, one, many)} ${who}`;
  return n <= 1 ? ` con ${many} ${who}` : ` con al menos ${n} ${many} ${who}`;
}

/** One pack filter ("club" + "1745") → words, e.g. "de Como", "de media 83+", "CM". */
function packPart(type: string, attr: string, lookups: Lookups): string {
  switch (type) {
    case 'position': return attr;
    case 'rating': return `de media ${attr}+`;
    case 'club': return `de ${nameOf(lookups.clubs, attr)}`;
    case 'nation': return `de ${nameOf(lookups.nations, attr)}`;
    case 'league': return `de la liga ${nameOf(lookups.leagues, attr)}`;
    default: return attr ? `${type} ${attr}` : '';
  }
}

/** "una carta World POTM Nominee CAM de Como": what one pack must contain. */
export function packConditionText(c: ObjectivePackCondition, lookups: Lookups): string {
  const parts = [c.type1 && packPart(c.type1, c.attr1, lookups), c.type2 && packPart(c.type2, c.attr2, lookups)].filter(Boolean);
  // Card type and position read as adjectives of "carta"; the rest ("de media 83+", "de Como") follow.
  const adjectives = parts.filter((p) => !p.startsWith('de '));
  const rest = parts.filter((p) => p.startsWith('de '));
  const kind = [c.color ? rarityName(lookups, c.color) : '', ...adjectives].filter(Boolean).join(' ');
  const noun = c.amount === 1 ? 'una carta' : `${c.amount} cartas`;
  return [noun, kind, ...rest].filter(Boolean).join(' ');
}

/** The sentence that explains a task in Spanish (the game ships empty descriptions). */
export function taskSentence(task: ObjectiveTask, lookups: Lookups): string {
  const n = task.needed;
  switch (task.category) {
    case 'draft':
    case 'draftEasy':
      return n === 1 ? 'Completa 1 draft que cumpla todas estas condiciones' : `Completa ${n} drafts que cumplan todas estas condiciones`;
    case 'draftGoals': return `Marca ${plural(n, 'gol', 'goles')} en drafts${withFilter(task, lookups)}`;
    case 'draftAssists': return `Da ${plural(n, 'asistencia', 'asistencias')} en drafts${withFilter(task, lookups)}`;
    case 'draftCleanSheets':
      return `Mantén la portería a cero ${n === 1 ? '1 vez' : `${n} veces`} en drafts${withFilter(task, lookups)}`;
    case 'fatalMyClubWins': return `Gana ${plural(n, 'partido', 'partidos')} de Fatal My Club${withFilter(task, lookups)}`;
    case 'fatalMyClubDuels': return `Gana ${plural(n, 'duelo', 'duelos')} en Fatal My Club${withFilter(task, lookups)}`;
    case 'fatalDraftDuels': return `Gana ${plural(n, 'duelo', 'duelos')} en Fatal Draft${withFilter(task, lookups)}`;
    case 'pack':
    case 'packAny': {
      const wants = task.packConditions.map((c) => packConditionText(c, lookups)).join(' y ');
      const where = task.category === 'pack' ? 'en un sobre' : 'en cualquier sobre';
      const times = n > 1 ? ` (${n} veces)` : '';
      return `Consigue ${where} ${wants || 'una carta'}${times}`;
    }
    default: return taskTitle(task.category);
  }
}
