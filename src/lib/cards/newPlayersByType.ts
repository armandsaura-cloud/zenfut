import type { Player } from '../../data/types';

export interface TypeGroup {
  /** Stable key: the card type, or `totw-<team>` for one TOTW team. */
  key: string;
  /** Card type (rarity colour key). */
  color: string;
  /** Block title ("TOTW · Equipo 11" or the card type's name). */
  title: string;
  /** Newest release first, then best rating first. */
  players: Player[];
}

/** Base Icon and Hero cards are not seasonal releases; their promo variants (thunderstruck_icon, halloween_hero...) stay. */
export const EXCLUDED_TYPES: readonly string[] = ['icon', 'hero'];

const TOTW_COLOR = 'totw_gold';

const timeOf = (when: (p: Player) => Date | null, p: Player): number => when(p)?.getTime() ?? 0;

/**
 * Groups cards into blocks, newest first. TOTW is split in one block per team ("TOTW · Equipo 11", "... 10"...);
 * every other type is a single block. Blocks go by their latest release (ties by title), cards inside by release
 * (newest first) then rating. Base Icon/Hero cards are left out.
 */
export function groupByType(
  players: readonly Player[],
  when: (p: Player) => Date | null,
  nameOf: (color: string) => string,
): TypeGroup[] {
  const blocks = new Map<string, TypeGroup>();
  for (const p of players) {
    if (EXCLUDED_TYPES.includes(p.color)) continue;
    const isTeam = p.color === TOTW_COLOR && p.totw > 0;
    const key = isTeam ? `totw-${p.totw}` : p.color;
    const title = isTeam ? `TOTW · Equipo ${p.totw}` : nameOf(p.color);
    const block = blocks.get(key) ?? { key, color: p.color, title, players: [] };
    blocks.set(key, { ...block, players: [...block.players, p] });
  }
  const latest = (g: TypeGroup) => Math.max(...g.players.map((p) => timeOf(when, p)));
  return [...blocks.values()]
    .map((g) => ({
      ...g,
      players: [...g.players].sort((a, b) => timeOf(when, b) - timeOf(when, a) || b.rating - a.rating || a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => latest(b) - latest(a) || a.title.localeCompare(b.title, 'es', { numeric: true }));
}
