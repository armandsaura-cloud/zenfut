import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EvoData, Player, StandardEvo } from '../data/types';
import { eligibilityTest, evolveCard } from '../engine/evolutions';
import { restoreUserValue, saveUserValue, subscribeUserValue } from './userData';
import { BRAND } from '../brand';

/**
 * One "a tu elección" evolution applied (all levels) to one of the user's cards. `evo` keeps a copy of the evolution as
 * it was when added: these evos rotate weekly, but the card stays evolved in the game after the evo leaves.
 */
export interface EvoChoice { evoId: number; cardId: string; evo?: StandardEvo }
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Where the user's evolved cards are kept between sessions (per-device browser storage of the app window). */
export const EVO_CHOICES_KEY = `${BRAND.storagePrefix}.evoChoices`;

const isChoice = (x: unknown): x is EvoChoice => {
  const c = x as EvoChoice | null;
  return !!c && typeof c === 'object' && typeof c.evoId === 'number' && Number.isFinite(c.evoId)
    && typeof c.cardId === 'string' && c.cardId.length > 0;
};

const sameChoice = (a: EvoChoice, b: EvoChoice) => a.evoId === b.evoId && a.cardId === b.cardId;

const isNumberList = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => typeof n === 'number' && Number.isFinite(n));

/** A saved copy of an evo: only what evolving a card needs is checked; anything else malformed = no copy. */
function storedEvo(x: unknown, evoId: number): StandardEvo | undefined {
  const e = x as Partial<StandardEvo> | null;
  if (!e || typeof e !== 'object' || e.id !== evoId || typeof e.name !== 'string' || !isNumberList(e.points)) return undefined;
  if (!Array.isArray(e.upgrades) || !e.upgrades.every(isNumberList) || typeof e.fullChem !== 'boolean') return undefined;
  return {
    id: e.id, name: e.name, points: e.points, upgrades: e.upgrades, fullChem: e.fullChem,
    requirements: Array.isArray(e.requirements) ? e.requirements : [], conditions: Array.isArray(e.conditions) ? e.conditions : [],
    rewards: Array.isArray(e.rewards) ? e.rewards : [],
  };
}

/** Saved text → unique {evoId, cardId} pairs; anything malformed counts as nothing saved (bad entries are dropped). */
export function parseStoredEvoChoices(raw: string | null): EvoChoice[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isChoice).map((c): EvoChoice => {
    const evo = storedEvo(c.evo, c.evoId);
    return evo ? { evoId: c.evoId, cardId: c.cardId, evo } : { evoId: c.evoId, cardId: c.cardId };
  })
    .filter((c, i, all) => all.findIndex((o) => sameChoice(o, c)) === i);
}

/** The list with `choice` added (same list when already there). */
export function withEvoChoice(list: readonly EvoChoice[], choice: EvoChoice): readonly EvoChoice[] {
  return list.some((c) => sameChoice(c, choice)) ? list : [...list, choice];
}

/** The list without `choice` (same list when it was not there). */
export function withoutEvoChoice(list: readonly EvoChoice[], choice: EvoChoice): readonly EvoChoice[] {
  return list.some((c) => sameChoice(c, choice)) ? list.filter((c) => !sameChoice(c, choice)) : list;
}

/** The evo of a choice: the current one while it is offered, else the copy saved when the card was added. */
export const choiceEvo = (choice: EvoChoice, evos: EvoData): StandardEvo | undefined =>
  evos.standard.find((e) => e.id === choice.evoId) ?? choice.evo;

/**
 * The evolved card of a choice: the card after ALL levels, with an id of its own (card id + evo id, so two evos on one
 * card never clash). An evo that left the weekly rotation still evolves the card from its saved copy (it was eligible
 * when added). null when the card no longer exists, there is no evo data, or (evo still offered) it is not eligible.
 */
export function evolvedCardFor(choice: EvoChoice, evos: EvoData, byId: ReadonlyMap<string, Player>): Player | null {
  const current = evos.standard.find((e) => e.id === choice.evoId);
  const evo = current ?? choice.evo;
  const card = byId.get(choice.cardId);
  if (!evo || !card || evo.points.length === 0 || (current && !eligibilityTest(current)(card))) return null;
  return { ...evolveCard(card, evo, evo.points.length), id: `${card.id}evo${evo.id}` };
}

/** The user's evolved cards (stale choices are skipped, never deleted from storage). */
export function resolveEvoCards(choices: readonly EvoChoice[], evos: EvoData, byId: ReadonlyMap<string, Player>): Player[] {
  return choices.flatMap((c) => evolvedCardFor(c, evos, byId) ?? []);
}

export function readStoredEvoChoices(storage: StorageLike | null): EvoChoice[] {
  try {
    return parseStoredEvoChoices(storage?.getItem(EVO_CHOICES_KEY) ?? null);
  } catch {
    return []; // storage blocked: start with none
  }
}

/** False when nothing could be saved (no storage, blocked or full); the choices still work for this session. */
export function writeStoredEvoChoices(storage: StorageLike | null, choices: readonly EvoChoice[]): boolean {
  if (!storage) return false;
  try {
    storage.setItem(EVO_CHOICES_KEY, JSON.stringify(choices));
    return true;
  } catch {
    return false;
  }
}

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface EvoChoices {
  choices: readonly EvoChoice[];
  /** The evolved cards, ready for the generators (null data = none yet). */
  evoCards: readonly Player[];
  add: (choice: EvoChoice) => void;
  remove: (choice: EvoChoice) => void;
}

/** The user's evolved cards, shared by the whole app (Evos page, generators) and restored on the next start. */
export function useEvoChoices(evos: EvoData | null, byId: ReadonlyMap<string, Player> | null): EvoChoices {
  const [choices, setChoices] = useState<readonly EvoChoice[]>(
    () => restoreUserValue('evoChoices', parseStoredEvoChoices, () => readStoredEvoChoices(browserStorage())),
  );
  const ref = useRef(choices);
  const evoCards = useMemo(() => (evos && byId ? resolveEvoCards(choices, evos, byId) : []), [choices, evos, byId]);

  // Choices that arrive from the cloud sync (already stored by userData) show up live.
  useEffect(() => subscribeUserValue('evoChoices', (raw) => {
    const next = parseStoredEvoChoices(JSON.stringify(raw));
    ref.current = next;
    setChoices(next);
  }), []);

  const update = useCallback((next: readonly EvoChoice[]) => {
    if (next === ref.current) return;
    ref.current = next;
    setChoices(next);
    saveUserValue('evoChoices', next);
    writeStoredEvoChoices(browserStorage(), next);
  }, []);
  const add = useCallback((c: EvoChoice) => update(withEvoChoice(ref.current, c)), [update]);
  const remove = useCallback((c: EvoChoice) => update(withoutEvoChoice(ref.current, c)), [update]);

  return { choices, evoCards, add, remove };
}
