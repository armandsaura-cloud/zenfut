import type { DraftEra, DraftExtra, DraftLeague, Player } from '../../data/types';

/** What the "Draft" page shows of one league of the game's Draft Leagues mode. */
export interface DraftRewardView {
  wins: number;
  era: DraftEra;
  eraLabel: string;
  winsLabel: string;
  /** null when the card is not in the loaded data (it is still listed, as unavailable). */
  player: Player | null;
}
export interface DraftLeagueView { league: DraftLeague; rewards: DraftRewardView[] }

/** The tag the game prints on the side of each reward card. */
export const ERA_LABELS: Readonly<Record<DraftEra, string>> = { future: 'Futuro', present: 'Presente', past: 'Pasado' };

export const winsText = (wins: number): string => `Gana la liga ${wins} ${wins === 1 ? 'vez' : 'veces'}`;

const THOUSANDS = new Intl.NumberFormat('es-ES');

function coinsText(amount: number): string {
  if (amount >= 1000 && amount % 1000 === 0) return `${amount / 1000}K monedas`;
  return `${THOUSANDS.format(amount)} monedas`;
}

/** One of the other rewards of a league (player pick, packs, coins, items) in Spanish. */
export function extraText(extra: DraftExtra): string {
  switch (extra.kind) {
    case 'pick': return `Elección de jugador ${extra.rating} ×${extra.count}`;
    case 'pack': return `Sobre ${extra.label} ×${extra.count}`;
    case 'coins': return coinsText(extra.amount);
    case 'item': return `${extra.label} ×${extra.count}`;
  }
}

/** The league with its 3 cards in the order they are won (1, 2, 3 league titles). */
export function draftLeagueView(league: DraftLeague, byId: ReadonlyMap<string, Player>): DraftLeagueView {
  const rewards = [...league.rewards].sort((a, b) => a.wins - b.wins).map((r) => ({
    wins: r.wins, era: r.era, eraLabel: ERA_LABELS[r.era], winsLabel: winsText(r.wins), player: byId.get(r.playerId) ?? null,
  }));
  return { league, rewards };
}
