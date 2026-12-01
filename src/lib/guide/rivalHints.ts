import type { Lookups, Player } from '../../data/types';
import { HERO_CLUBS, ICON_LEAGUE, isHero, isIcon } from '../../engine/chemistry';
import { rivalCard } from '../../engine/fatal';
import type { RivalClue } from '../../engine/myClubGuide';
import { clubUrl, leagueUrl, nationUrl } from '../cards/assets';
import { normalizeText } from '../cards/playerFilters';

/**
 * The clue the game shows about the rival card on its turn: its league, nation or club. Icons show their own symbol as
 * league and club; heroes / Hall of FUT show it as club but keep their real league. Both are also clues of their own.
 */
export type HintKind = 'nation' | 'league' | 'club' | 'icon' | 'hero';
export interface RivalHint { kind: HintKind; id: number; label: string }
export interface HintEntry { hint: RivalHint; search: string; cards: number }

export const HINT_RESULTS = 6;
/** Best matching cards under the rival cap, used when a sampled rival squad has none that matches. */
export const STAND_INS = 15;
const MIN_QUERY = 2;
/** The "Icons" club every icon card belongs to (the icon symbol, never a real club clue). */
const ICON_CLUB = 112658;
/** The "Heroes" club: its badge is the hero symbol. */
const HERO_BADGE_CLUB = 114605;

export const ICON_HINT: RivalHint = { kind: 'icon', id: 0, label: 'Icono' };
export const HERO_HINT: RivalHint = { kind: 'hero', id: 0, label: 'Héroe' };

/** Search entries: every nation, league and club, plus Icono / Héroe instead of their symbol league and clubs. */
export function buildHintIndex(lookups: Lookups): HintEntry[] {
  const table = (kind: 'nation' | 'league' | 'club', rows: Lookups['nations'], skip: (id: number) => boolean) =>
    Object.entries(rows).map(([key, e]) => ({ id: Number(key), e })).filter(({ id }) => !skip(id))
      .map(({ id, e }) => ({ hint: { kind, id, label: e.name }, search: normalizeText(e.name), cards: e.cards }));
  const heroCards = [...HERO_CLUBS].reduce((sum, id) => sum + (lookups.clubs[String(id)]?.cards ?? 0), 0);
  return [
    { hint: ICON_HINT, search: 'icono icons', cards: lookups.leagues[String(ICON_LEAGUE)]?.cards ?? 0 },
    { hint: HERO_HINT, search: 'heroe heroes hall of fut', cards: heroCards },
    ...table('nation', lookups.nations, () => false),
    ...table('league', lookups.leagues, (id) => id === ICON_LEAGUE),
    ...table('club', lookups.clubs, (id) => id === ICON_CLUB || HERO_CLUBS.has(id)),
  ];
}

/** Clues (of one `kind`, when given) whose name contains the query (names that start with it first, then the ones with more cards). */
export function searchHints(index: readonly HintEntry[], query: string, limit = HINT_RESULTS, kind?: HintKind): RivalHint[] {
  const q = normalizeText(query);
  // Without a kind a short query matches too much; inside one kind an empty query lists its biggest entries.
  if (q.length < (kind ? 0 : MIN_QUERY)) return [];
  const starts = (e: HintEntry) => (e.search.startsWith(q) || e.search.includes(` ${q}`) ? 0 : 1);
  return index.filter((e) => (!kind || e.hint.kind === kind) && e.search.includes(q))
    .sort((a, b) => starts(a) - starts(b) || b.cards - a.cards)
    .slice(0, limit).map((e) => e.hint);
}

/** The symbol shown next to a clue (flag, league logo, club badge, icon / hero symbol). */
export function hintImgSrc(hint: RivalHint): string {
  switch (hint.kind) {
    case 'icon': return leagueUrl(ICON_LEAGUE);
    case 'hero': return clubUrl(HERO_BADGE_CLUB);
    case 'nation': return nationUrl(hint.id);
    case 'league': return leagueUrl(hint.id);
    case 'club': return clubUrl(hint.id);
  }
}

export function matchesHint(p: Player, hint: RivalHint): boolean {
  switch (hint.kind) {
    case 'icon': return isIcon(p);
    case 'hero': return isHero(p);
    case 'nation': return p.nationId === hint.id;
    // Heroes and Hall of FUT keep their real league and nation (only their club is the hero symbol): a league clue includes them.
    case 'league': return p.leagueId === hint.id && !isIcon(p);
    case 'club': return p.clubId === hint.id && !isIcon(p) && !isHero(p);
  }
}

/** Every clue matches the card (no clues match everything). */
export const matchesHints = (p: Player, hints: readonly RivalHint[]): boolean => hints.every((h) => matchesHint(p, h));

/** The clue for the guide: which rival cards it fits (all the hints at once), and the best matching cards under the cap. */
export function hintClue(hints: readonly RivalHint[], players: readonly Player[], byId: ReadonlyMap<string, Player>, maxOvr: number): RivalClue {
  const standIns = players.filter((p) => p.rating <= maxOvr && matchesHints(p, hints))
    .sort((a, b) => b.rating - a.rating).slice(0, STAND_INS).map((p) => rivalCard(p));
  return {
    fits: (card) => {
      const p = byId.get(card.id);
      return p !== undefined && matchesHints(p, hints);
    },
    standIns,
  };
}
