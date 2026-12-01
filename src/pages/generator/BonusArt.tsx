import type { CSSProperties } from 'react';
import type { DataBundle } from '../../data/types';
import { isTeamBonus, type Bonus, type TeamKind } from '../../engine/fatal';
import { cardBgUrl, clubUrl, hideOnError, leagueUrl, nationUrl } from '../../lib/cards/assets';

/** Small line icons of the team bonuses (they count card types, nations, leagues, clubs or players of one group). */
const TEAM_ICONS: Readonly<Record<'cards' | 'globe' | 'shield' | 'group', string>> = {
  cards: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 8h6M9 12h6',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  shield: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z',
  group: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3 3-5 6-5s6 2 6 5M16 11a2.5 2.5 0 1 0 0-5M17 15c2.5 0 4 1.5 4 5',
};
const TEAM_ICON_OF: Readonly<Record<TeamKind, keyof typeof TEAM_ICONS>> = {
  colors: 'cards', special_cards: 'cards', nations: 'globe', same_nation: 'globe',
  leagues: 'shield', clubs: 'shield', same_league: 'group', same_club: 'group',
};

interface Props { bonus: Bonus; data: DataBundle; cardBgOf: ReadonlyMap<string, string> }

/** Card background (file stem) of the first card of each rarity a bonus targets, to draw a mini card of that type. */
export function rarityBackgrounds(bonuses: readonly Bonus[], data: DataBundle): Map<string, string> {
  const wanted = new Set(bonuses.filter((b) => !isTeamBonus(b) && b.kind === 'color').map((b) => String((b as { id: number | string }).id)));
  const found = new Map<string, string>();
  for (const p of data.players) {
    if (found.size === wanted.size) break;
    if (wanted.has(p.color) && !found.has(p.color)) found.set(p.color, p.cardBg);
  }
  return found;
}

/** Visual of a weekly bonus: mini card of that type, crest / league logo / flag, or an icon for team-wide conditions. */
export function BonusArt({ bonus, data, cardBgOf }: Props) {
  if (isTeamBonus(bonus)) {
    return (
      <span className="fg-bonus-art team" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d={TEAM_ICONS[TEAM_ICON_OF[bonus.kind]]} /></svg>
      </span>
    );
  }
  if (bonus.kind === 'color') {
    const bg = cardBgOf.get(String(bonus.id));
    const style = bg ? data.cardStyles[bg] : undefined;
    const tint: CSSProperties | undefined = style
      ? { background: `linear-gradient(160deg, ${style.top}, ${style.bottom})` } : undefined;
    return (
      <span className="fg-bonus-art card" style={tint} aria-hidden="true">
        {bg && <img src={cardBgUrl(bg)} alt="" loading="lazy" onError={hideOnError} />}
      </span>
    );
  }
  const src = bonus.kind === 'club' ? clubUrl(Number(bonus.id)) : bonus.kind === 'league' ? leagueUrl(Number(bonus.id)) : nationUrl(Number(bonus.id));
  return (
    <span className={`fg-bonus-art ${bonus.kind}`} aria-hidden="true">
      <img src={src} alt="" loading="lazy" onError={hideOnError} />
    </span>
  );
}
