import type { EvoCondition, EvoRequirement, Lookups, Player } from '../../data/types';
import { parseRange } from '../../engine/evolutions';

/**
 * Spanish texts for evolutions, following the game's own wording [g5/q.onBindViewHolder]:
 * "Pack a X. You can use any packs.", "Draft a X. You must complete the Draft.",
 * "Score a goal / Provide an assist / Make a tackle in a Draft Cup match with a X",
 * "Keep a clean sheet in a Draft Cup match with min N X in your starting 11.",
 * "Win a Fatal duel with a X", "Use a X in any SBC. You must complete the SBC."
 */
const POSITION_GROUP_LABELS: Readonly<Record<string, string>> = {
  defenders: 'defensa (LB, RB, CB)',
  midfielders: 'centrocampista (CM, CDM, CAM, LM, RM)',
  attackers: 'delantero (LW, RW, ST)',
};
/** Rarity groups inside a sentence ("una carta de oro") and as a requirement value ("Oro (normal o raro)"). */
const COLOR_GROUP_LABELS: Readonly<Record<string, string>> = {
  all_gold: 'de oro', all_silver: 'de plata', all_bronze: 'de bronce', all_special: 'especial', all_ucl: 'UCL',
};
const COLOR_GROUP_VALUES: Readonly<Record<string, string>> = {
  all_gold: 'Oro (normal o raro)', all_silver: 'Plata (normal o rara)', all_bronze: 'Bronce (normal o raro)',
  all_special: 'Cualquier especial', all_ucl: 'UCL (normal o rara)',
};
const RANGE_TYPES: ReadonlySet<string> = new Set(['rating', 'PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY', 'attack', 'control', 'defense']);
const STAT_LABELS: Readonly<Record<string, string>> = {
  rating: 'Media', PAC: 'PAC', SHO: 'SHO', PAS: 'PAS', DRI: 'DRI', DEF: 'DEF', PHY: 'PHY',
  attack: 'Ataque', control: 'Control', defense: 'Defensa',
};

const nameIn = (table: Lookups['nations'], id: string) => table[id]?.name ?? `#${id}`;
const rarityName = (lookups: Lookups, color: string) => COLOR_GROUP_LABELS[color] ?? lookups.rarities[color]?.name ?? color;

function rangeText(value: string): string {
  const [lo, hi] = parseRange(value);
  if (hi >= 99) return `${lo} o más`;
  return lo === hi ? `${lo}` : `${lo}–${hi}`;
}

/** Requirement as "label: value", e.g. "Nación: Germany", "Media: 70–82", "Posición principal: defensa". */
export function requirementText(req: EvoRequirement, lookups: Lookups): { label: string; value: string } {
  const v = req.value;
  switch (req.type) {
    case 'nation': return { label: 'Nación', value: nameIn(lookups.nations, v) };
    case 'league': return { label: 'Liga', value: nameIn(lookups.leagues, v) };
    case 'club': return { label: 'Club', value: nameIn(lookups.clubs, v) };
    case 'position': return { label: 'Posición principal', value: POSITION_GROUP_LABELS[v] ?? v };
    case 'color': return { label: 'Tipo de carta', value: COLOR_GROUP_VALUES[v === 'rare_silver' ? 'all_silver' : v] ?? rarityName(lookups, v) };
    default:
      if (RANGE_TYPES.has(req.type)) return { label: STAT_LABELS[req.type] ?? req.type, value: rangeText(v) };
      return { label: `Requisito desconocido (${req.type})`, value: v };
  }
}

/** The card a condition talks about ("de Germany", "del Real Madrid"…); "?" = the evolving card's own value. */
export function conditionSubject(c: EvoCondition, lookups: Lookups, card: Player | null): string {
  const own = c.attr === '?';
  const attr = c.attr ?? '';
  switch (c.type) {
    case 'nation':
      if (!own) return `de ${nameIn(lookups.nations, attr)}`;
      return card ? `de ${nameIn(lookups.nations, String(card.nationId))} (su nación)` : 'de su misma nación';
    case 'league':
      if (!own) return `de ${nameIn(lookups.leagues, attr)}`;
      return card ? `de ${nameIn(lookups.leagues, String(card.leagueId))} (su liga)` : 'de su misma liga';
    case 'club':
      if (!own) return `del ${nameIn(lookups.clubs, attr)}`;
      return card ? `del ${nameIn(lookups.clubs, String(card.clubId))} (su club)` : 'de su mismo club';
    case 'position':
      if (!own) return `de posición ${attr}`;
      return card ? `de posición ${card.pos} (la suya)` : 'de su misma posición';
    case 'color':
      if (!own) return rarityName(lookups, attr);
      return card ? `${rarityName(lookups, card.color)} (su tipo)` : 'de su mismo tipo';
    case 'player':
      if (!own) return `de ${attr.split(',')[0]}`;
      return card ? `de ${card.name} (el propio jugador)` : 'del propio jugador';
    default: return attr;
  }
}

export interface EvoModeInfo { label: string; icon: string }
export const MODE_OF: Readonly<Record<string, EvoModeInfo>> = {
  pack: { label: 'Sobres', icon: 'evos_mode_pack' },
  draft: { label: 'Draft', icon: 'evos_mode_draft' },
  draftGoal: { label: 'Draft · gol', icon: 'evos_mode_draft' },
  draftAssist: { label: 'Draft · asistencia', icon: 'evos_mode_draft' },
  draftTackle: { label: 'Draft · entrada', icon: 'evos_mode_draft' },
  draftCleanSheet: { label: 'Draft · portería a cero', icon: 'evos_mode_draft' },
  fatalDuel: { label: 'Fatal · duelo', icon: 'evos_mode_fatal' },
  sbc: { label: 'SBC', icon: 'evos_mode_sbc' },
};

/** How to earn the condition's points, in Spanish. */
export function conditionText(c: EvoCondition, lookups: Lookups, card: Player | null): string {
  const x = `una carta ${conditionSubject(c, lookups, card)}`;
  switch (c.category) {
    case 'pack': return `Consigue ${x} en un sobre (vale cualquier sobre).`;
    case 'draft': return `Elige ${x} en un Draft y complétalo.`;
    case 'draftGoal': return `Marca un gol con ${x} en un partido de Draft Cup.`;
    case 'draftAssist': return `Da una asistencia con ${x} en un partido de Draft Cup.`;
    case 'draftTackle': return `Haz una entrada con ${x} en un partido de Draft Cup.`;
    case 'draftCleanSheet':
      return `Deja la portería a cero en un partido de Draft Cup con al menos ${c.value ?? 1} ${x.replace('una carta', 'carta(s)')} en el once.`;
    case 'fatalDuel': return `Gana un duelo de Fatal con ${x}.`;
    case 'sbc': return `Usa ${x} en cualquier SBC (tienes que completarlo).`;
    default: return `${c.category}: ${x}.`;
  }
}
