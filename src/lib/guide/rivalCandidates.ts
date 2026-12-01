import type { Formation, Player } from '../../data/types';
import { canPlay } from '../../engine/chemistry';
import { rivalCard } from '../../engine/fatal';
import type { RivalClue } from '../../engine/myClubGuide';
import { matchesHints, STAND_INS, type RivalHint } from './rivalHints';

/**
 * What the user can tell the guide about the rival card, besides the stat it chose:
 *   - `known`: the exact card (a name search), and
 *   - `slot` (the pitch position where the rival has the card) plus attribute `hints` (nation, league, club, icon, hero),
 *     which narrow it down to the candidates that can play that slot and match the attribute.
 */
export interface KnownRival { id: string; /** "Espart 96": name and rating, as shown to the user. */ label: string }
export interface RivalInput { hints: readonly RivalHint[]; slot?: string; known?: KnownRival }

/** Pitch positions, in the order they are offered (goalkeeper to striker). */
const SLOT_ORDER: readonly string[] = ['GK', 'LB', 'LWB', 'CB', 'RB', 'RWB', 'CDM', 'LM', 'CM', 'RM', 'CAM', 'LW', 'CF', 'RW', 'LF', 'RF', 'ST'];

/** The positions of the app's formations (what the user sees on the pitch), in pitch order. */
export function slotOptions(formations: readonly Formation[]): string[] {
  const present = new Set(formations.flatMap((f) => f.slots));
  const known = SLOT_ORDER.filter((s) => present.has(s));
  const extra = [...present].filter((s) => !SLOT_ORDER.includes(s)).sort();
  return [...known, ...extra];
}

/** The label the guide shows for a card: "Espart 96". */
export const cardLabel = (p: Player): string => `${p.name} ${p.rating}`;

/** Cards the rival may play: under the rival cap, able to play the slot, matching every attribute (each part optional). */
export function candidatePlayers(players: readonly Player[], maxOvr: number, slot: string | undefined, hints: readonly RivalHint[]): Player[] {
  return players.filter((p) => p.rating <= maxOvr && (!slot || canPlay(p, slot)) && matchesHints(p, hints));
}

const strength = (p: Player) => p.rating * 1000 + p.att + p.ctl + p.def;

/** The strongest cards first (the ones to show in "Posibles: …"). */
export function strongest(cards: readonly Player[], count: number): Player[] {
  return [...cards].sort((a, b) => strength(b) - strength(a)).slice(0, count);
}

/** The clue for a slot + attribute: every candidate (the answer is chosen to be safe against them), the best as stand-ins. */
export function candidatesClue(candidates: readonly Player[]): RivalClue {
  const ids = new Set(candidates.map((p) => p.id));
  return {
    fits: (card) => ids.has(card.id),
    standIns: strongest(candidates, STAND_INS).map((p) => rivalCard(p)),
    candidates: candidates.map((p) => rivalCard(p)),
  };
}

/** The clue for a card the user knows: it is the one the rival plays. */
export function knownClue(p: Player): RivalClue {
  const card = rivalCard(p);
  return { fits: (c) => c.id === p.id, standIns: [card], known: card };
}
