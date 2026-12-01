import { COUNTER, type DuelType, type FatalCard, type MatchScore } from '../../engine/fatal';
import { MYCLUB_CLINCH, type Advice, type Outcome } from '../../engine/myClubGuide';
import { LOST_TO_SHOWN } from '../../engine/myClubSafe';
import { formatPct } from '../generator/generatorView';
import type { SessionPlay } from './guideSession';

/** Texts of the Fatal My Club guide. */
export const STAT_NAME: Readonly<Record<DuelType, string>> = { att: 'ATAQUE', ctl: 'CONTROL', def: 'DEFENSA' };
export const STAT_SHORT: Readonly<Record<DuelType, string>> = { att: 'ATA', ctl: 'CON', def: 'DEF' };
export const RESULT_TEXT: Readonly<Record<Outcome, string>> = { win: 'Ganado', draw: 'Empate', loss: 'Perdido' };

/** One of my cards: its name and its duel values. */
export interface CardInfo { name: string; card: FatalCard }

export const scoreText = (s: MatchScore): string => `Tú ${s.me} – ${s.opp} Rival`;

export function endText(s: MatchScore): { tone: Outcome; text: string } {
  // 6 of the 10 duels decide the match; a 6-5 can only come from duel 11 (after 5-5), so it keeps the plain text.
  if (s.me >= MYCLUB_CLINCH && s.opp < MYCLUB_CLINCH - 1) return { tone: 'win', text: `Has llegado a ${MYCLUB_CLINCH}: partido ganado, ya puedes simularlo.` };
  if (s.opp >= MYCLUB_CLINCH && s.me < MYCLUB_CLINCH - 1) return { tone: 'loss', text: `El rival ha llegado a ${MYCLUB_CLINCH}: partido perdido, ya puedes simularlo.` };
  if (s.me > s.opp) return { tone: 'win', text: `Has ganado ${s.me}–${s.opp}` };
  if (s.me < s.opp) return { tone: 'loss', text: `Has perdido ${s.me}–${s.opp}` };
  return { tone: 'draw', text: `Empate ${s.me}–${s.opp}` };
}

/** "Elige CONTROL con Zidane (95)" on my turn, "Responde con Maldini en DEFENSA (94)" on the rival's. */
export function adviceText(phase: 'choose' | 'answer', a: Advice, info: CardInfo): string {
  const value = info.card[a.type];
  return phase === 'choose'
    ? `Elige ${STAT_NAME[a.type]} con ${info.name} (${value})`
    : `Responde con ${info.name} en ${STAT_NAME[a.type]} (${value})`;
}

/** Below half a percent, draws are not worth a mention. */
const MIN_DRAW = 0.005;

/** A share of simulated matches against modelled rivals, not a promise: hence "Estimación". */
export const oddsText = (a: Advice): string =>
  `Estimación: ganas el ${formatPct(a.win)} de los partidos simulados${a.draw >= MIN_DRAW ? ` (empate ${formatPct(a.draw)})` : ''}`;

/**
 * What the user said about the rival card: " · Espart 96 (conocida)" for an exact card, " · ST · España" for a slot
 * and an attribute, " (España · Premier League)" for the attributes alone; nothing without a clue.
 */
export function clueText(c: { hints: readonly { label: string }[]; slot?: string; known?: { label: string } }): string {
  if (c.known) return ` · ${c.known.label} (conocida)`;
  const labels = c.hints.map((h) => h.label);
  if (c.slot) return ` · ${[c.slot, ...labels].join(' · ')}`;
  return labels.length ? ` (${labels.join(' · ')})` : '';
}

/**
 * What a safe answer covers: "Con Zidane ganas contra 9 de 11 posibles (pierdes contra Espart 96, X y 2 más)".
 * `label` names a candidate card by id.
 */
export function coverText(a: Advice, mineName: string, label: (id: string) => string): string | null {
  const c = a.cover;
  if (!c) return null;
  const lost = c.lostTo.slice(0, LOST_TO_SHOWN).map(label);
  const more = c.lostTo.length - lost.length;
  const list = more > 0 ? `${lost.join(', ')} y ${more} más` : lost.join(', ');
  const draws = c.draws ? ` (${c.draws} en empate)` : '';
  const head = `Con ${mineName} ganas contra ${c.wins} de ${c.total} posibles${draws}`;
  return c.lostTo.length ? `${head} (pierdes contra ${list})` : `${head}: ninguna te gana`;
}

/** A line of the history; `lastCardId` is my card left for duel 11. */
export function playText(p: SessionPlay, info: (id: string) => CardInfo | undefined, lastCardId?: string): string {
  if (p.kind === 'final') {
    const last = lastCardId ? info(lastCardId) : undefined;
    return last ? `Duelo 11: ${last.name} (suma ${last.card.finalSum})` : 'Duelo 11';
  }
  const mine = info(p.cardId);
  if (p.kind === 'mine') return `Tú: ${STAT_SHORT[p.type]} con ${mine?.name ?? '?'} (${mine?.card[p.type] ?? '?'})`;
  const counter = COUNTER[p.type];
  return `Rival: ${STAT_SHORT[p.type]}${clueText(p)} → ${STAT_SHORT[counter]} con ${mine?.name ?? '?'} (${mine?.card[counter] ?? '?'})`;
}
