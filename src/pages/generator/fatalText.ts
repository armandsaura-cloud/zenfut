import type { Lookups } from '../../data/types';
import { isTeamBonus, type Bonus, type FatalMode } from '../../engine/fatal';
import { formatSigned } from '../../lib/generator/generatorForm';
import { teamBonusText } from '../../lib/generator/generatorView';

/** A rating cap of 99 means the plantilla has no team-average limit. */
export const NO_CAP = 99;

export const capLabel = (cap: number): string => (cap >= NO_CAP ? 'Sin tope de media' : `Media máx. ${cap}`);
export const capShort = (cap: number): string => (cap >= NO_CAP ? 'Libre' : `${cap}`);

/** Name, short tag and one-line rules of each Fatal mode. */
export const FATAL_MODE_INFO: Record<FatalMode, { label: string; tag: string; help: string }> = {
  sim: { label: 'Fatal Sim', tag: 'SIM', help: 'Duelos automáticos por línea: control en el medio y ataque contra defensa.' },
  myclub: { label: 'Fatal My Club', tag: 'MC', help: '10 duelos alternos: quien elige pone jugador y estadística. Si empatan, duelo 11 con la carta que queda: gana la mayor suma ATA + CON + DEF.' },
};

const ELEMENT_TABLE = {
  nation: (l: Lookups) => l.nations,
  league: (l: Lookups) => l.leagues,
  club: (l: Lookups) => l.clubs,
} as const;

/** Human name of what a bonus applies to: a nation / league / club / card-type, or the team-wide condition text. */
export function bonusTarget(b: Bonus, lookups: Lookups): string {
  if (isTeamBonus(b)) return teamBonusText(b);
  if (b.kind === 'color') return lookups.rarities[String(b.id)]?.name ?? String(b.id);
  return ELEMENT_TABLE[b.kind](lookups)[String(b.id)]?.name ?? `#${b.id}`;
}

/** "+2 ATA · +1 DEF" of a bonus (only the stats that change). */
export function bonusStats(b: Bonus): string {
  const parts = [
    b.att && `${formatSigned(b.att)} ATA`,
    b.ctl && `${formatSigned(b.ctl)} CON`,
    b.def && `${formatSigned(b.def)} DEF`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'sin cambio';
}

/** Notice above the tiles while the squads are being generated (here, or by the PC when you look from the phone). */
export const generatingNotice = (done: number, total: number, personal: boolean): string =>
  `Se están generando ${personal ? 'tus' : 'las'} plantillas${personal ? '' : ' de esta semana'} (${done}/${total}). Puede tardar un rato; van apareciendo a medida que terminan.`;
