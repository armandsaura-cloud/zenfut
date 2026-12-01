import type { Formation, Player } from '../../data/types';
import type { Bonus, ElementBonus, FatalMode, TeamBonus } from '../../engine/fatal';
import type { GeneratorInput } from '../../engine/optimizer';

/** nation / league / club: one target; colors / nations / leagues / clubs: how many different ones the squad has. */
export type BonusKind = Bonus['kind'];
export type ElementKind = ElementBonus['kind'];
export type TeamKind = TeamBonus['kind'];
export type StatKey = 'att' | 'ctl' | 'def';

export const ELEMENT_KINDS: readonly ElementKind[] = ['nation', 'league', 'club', 'color'];
export const TEAM_KINDS: readonly TeamKind[] = ['colors', 'nations', 'leagues', 'clubs'];
export const isTeamKind = (kind: BonusKind): kind is TeamKind => (TEAM_KINDS as readonly string[]).includes(kind);

export const BONUS_MIN = -5;
export const BONUS_MAX = 10;
export const OVR_BOUNDS = { min: 45, max: 99 } as const;
/** How many different card types / nations… a team bonus can ask for (a squad has 11 cards). */
export const COUNT_BOUNDS = { min: 1, max: 11 } as const;
export const DEFAULT_FORMATION = '4-3-3';
/** Formation value meaning "let the generator pick the best one". */
export const AUTO_FORMATION = '';

/**
 * One editable bonus row. Nation / league / club rows use `id` (null until picked); team rows use `op` + `count`
 * ("min 6" = 6 or more, "max 1" = 1 or fewer, as the game shows "6+" / "Max 1").
 */
export interface BonusDraft {
  key: number;
  kind: BonusKind;
  /** nation / league / club: numeric id. color (card type): the colour string. Null until picked. */
  id: number | string | null;
  op: TeamBonus['op'];
  count: number;
  att: number;
  ctl: number;
  def: number;
}

export interface GeneratorFormState {
  mode: FatalMode;
  formationName: string;
  bonuses: readonly BonusDraft[];
  ovr: { min: number; max: number };
  /** Ids of the cards that must be in the squad (ticked in the mini search, at most 11). */
  locked: readonly string[];
}

export const DEFAULT_FORM: GeneratorFormState = {
  mode: 'sim',
  formationName: AUTO_FORMATION,
  bonuses: [],
  ovr: { min: 70, max: 99 },
  locked: [],
};

export const KIND_LABELS: Readonly<Record<BonusKind, string>> = {
  nation: 'Nación', league: 'Liga', club: 'Club', color: 'Tipo',
  colors: 'Tipos de carta', nations: 'Naciones', leagues: 'Ligas', clubs: 'Clubes', special_cards: 'Cartas especiales',
  same_nation: 'Misma nación', same_league: 'Misma liga', same_club: 'Mismo club',
};

export const clampBonus = (value: number): number => Math.min(BONUS_MAX, Math.max(BONUS_MIN, Math.round(value)));
export const clampCount = (value: number): number => Math.min(COUNT_BOUNDS.max, Math.max(COUNT_BOUNDS.min, Math.round(value)));

export const nextBonusKey = (bonuses: readonly BonusDraft[]): number =>
  bonuses.reduce((max, b) => Math.max(max, b.key), 0) + 1;

export const newBonusDraft = (bonuses: readonly BonusDraft[]): BonusDraft =>
  ({ key: nextBonusKey(bonuses), kind: 'nation', id: null, op: 'min', count: 1, att: 0, ctl: 0, def: 0 });

/** Bonuses ready for the generator; nation / league / club rows without a target are ignored. */
export function activeBonuses(drafts: readonly BonusDraft[]): Bonus[] {
  return drafts.flatMap((d): Bonus[] => {
    const stats = { att: d.att, ctl: d.ctl, def: d.def };
    if (isTeamKind(d.kind)) return [{ kind: d.kind, op: d.op, value: d.count, ...stats }];
    return d.id === null ? [] : [{ kind: d.kind, id: d.id, ...stats }];
  });
}

/** The chosen formation, or null when the generator should pick the best one. */
export function pickFormation(formations: readonly Formation[], name: string): Formation | null {
  if (name === AUTO_FORMATION) return null;
  return formations.find((f) => f.name === name) ?? formations.find((f) => f.name === DEFAULT_FORMATION) ?? formations[0];
}

/**
 * `ltmCards`: the LTM cards at the ratings saved on the LTM page (they replace the originals in the user's pool).
 * `locked`: the locked cards inside the rating range (the ones outside it are not used).
 * `evoCards`: the user's evolved cards, added to the pool (their originals stay available).
 * `excludeIds`: the cards the user does not own (never in the pool).
 */
export function buildInput(
  form: GeneratorFormState, formation: Formation | null, ltmCards: readonly Player[], locked: readonly Player[],
  evoCards: readonly Player[] = [], excludeIds: readonly string[] = [],
): GeneratorInput {
  return {
    formation,
    ovrMin: form.ovr.min,
    ovrMax: form.ovr.max,
    bonuses: activeBonuses(form.bonuses),
    mode: form.mode,
    // The rival is capped at the same maximum rating chosen for the squad (no separate control).
    opponentMaxOvr: form.ovr.max,
    poolOverrides: ltmCards,
    ...(evoCards.length > 0 ? { poolAdditions: evoCards } : {}),
    ...(excludeIds.length > 0 ? { excludeIds } : {}),
    locked,
  };
}

/** "+3", "0" or "−2" (typographic minus) for stepper values. */
export const formatSigned = (value: number): string =>
  value > 0 ? `+${value}` : value < 0 ? `\u2212${Math.abs(value)}` : '0';
