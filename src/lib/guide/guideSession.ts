import type { DuelType } from '../../engine/fatal';
import type { Outcome, PlayLog, RivalClue } from '../../engine/myClubGuide';
import type { KnownRival, RivalInput } from './rivalCandidates';
import type { HintKind, RivalHint } from './rivalHints';

/** A duel as the guide stores it: rival plays keep the clue the user picked (turned into an engine clue later). */
export type SessionPlay =
  | { kind: 'mine'; cardId: string; type: DuelType; result: Outcome }
  | { kind: 'rival'; cardId: string; type: DuelType; hints: readonly RivalHint[]; slot?: string; known?: KnownRival; result: Outcome }
  | { kind: 'final'; result: Outcome };

export interface GuideSession {
  /** null until the user says who chooses first. */
  meStarts: boolean | null;
  plays: readonly SessionPlay[];
  /** Rival turn in progress: the stat it chose and the clue, until the user marks the result. */
  rivalStat: DuelType | null;
  /** Clues about the rival card, at most one per kind, in the order they were set. */
  hints: readonly RivalHint[];
  /** Pitch position of the rival card (with `hints`, it narrows the candidates) and the exact card when it is known. */
  slot?: string;
  known?: KnownRival;
}

export type GuideAction =
  | { type: 'start'; meStarts: boolean }
  | { type: 'rivalStat'; stat: DuelType }
  | { type: 'hint'; kind: HintKind; hint: RivalHint | null }
  | { type: 'slot'; slot: string | undefined }
  | { type: 'known'; known: KnownRival | undefined }
  | { type: 'record'; play: SessionPlay }
  | { type: 'undo' }
  | { type: 'reset' };

/** 10 duels plus duel 11. */
export const MAX_PLAYS = 11;
export const NEW_SESSION: GuideSession = { meStarts: null, plays: [], rivalStat: null, hints: [] };

/** The clues with `kind` set to `hint` (appended, replacing the one of that kind) or cleared when null. */
export const setHint = (hints: readonly RivalHint[], kind: HintKind, hint: RivalHint | null): RivalHint[] =>
  [...hints.filter((h) => h.kind !== kind), ...(hint ? [hint] : [])];

export function guideReducer(state: GuideSession, action: GuideAction): GuideSession {
  switch (action.type) {
    case 'start': return { ...NEW_SESSION, meStarts: action.meStarts };
    case 'rivalStat': return { ...state, rivalStat: action.stat };
    case 'hint': return { ...state, hints: setHint(state.hints, action.kind, action.hint) };
    case 'slot': return { ...state, slot: action.slot };
    case 'known': return { ...state, known: action.known };
    case 'record':
      return state.plays.length >= MAX_PLAYS ? state : { ...state, plays: [...state.plays, action.play], rivalStat: null, hints: [], slot: undefined, known: undefined };
    case 'undo':
      // One step at a time: a wrong clue can be fixed without choosing the stat again.
      if (state.known) return { ...state, known: undefined };
      if (state.hints.length) return { ...state, hints: state.hints.slice(0, -1) };
      if (state.slot) return { ...state, slot: undefined };
      if (state.rivalStat) return { ...state, rivalStat: null };
      return state.plays.length ? { ...state, plays: state.plays.slice(0, -1) } : NEW_SESSION;
    case 'reset': return NEW_SESSION;
  }
}

/** Whether the user told anything about the rival card (exact card, slot or attribute). */
export const hasClue = (c: RivalInput): boolean => Boolean(c.hints.length || c.slot || c.known);

/** The plays as the engine reads them (each clue resolved to the rival cards it fits). */
export function toPlayLogs(plays: readonly SessionPlay[], clueOf: (input: RivalInput) => RivalClue): PlayLog[] {
  return plays.map((p) => (p.kind === 'rival'
    ? { kind: 'rival', cardId: p.cardId, type: p.type, clue: hasClue(p) ? clueOf(p) : null, result: p.result }
    : p));
}
