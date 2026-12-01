import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LtmCard, LtmData, Player } from '../data/types';
import { clampLtmRating, ltmCardAt, ltmDataProblems } from '../engine/ltm';
import { restoreUserValue, saveUserValue, subscribeUserValue } from './userData';
import { BRAND } from '../brand';

/** Rating chosen for each LTM card, by card id. */
export type LtmRatings = Readonly<Record<string, number>>;
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** Where the chosen LTM ratings are kept between sessions (per-device browser storage of the app window). */
export const LTM_RATINGS_KEY = `${BRAND.storagePrefix}.ltmRatings`;

/** Saved text → { cardId: rating } with only finite numbers; anything malformed counts as nothing saved. */
export function parseStoredLtmRatings(raw: string | null): LtmRatings {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)));
}

/** Every card gets its saved rating (clamped to its range) or, if none, its minimum (start) rating. */
export function resolveLtmRatings(cards: readonly LtmCard[], saved: LtmRatings): LtmRatings {
  return Object.fromEntries(cards.map((c) => [c.id, Object.hasOwn(saved, c.id) ? clampLtmRating(c, saved[c.id]) : c.startRating]));
}

/** Each LTM card at its rating (the generator uses these instead of the originals); cards with bad data are left out. */
export function ratedLtmCards(ltm: LtmData, byId: ReadonlyMap<string, Player>, ratings: LtmRatings): Player[] {
  return ltm.cards.flatMap((card) => {
    const base = byId.get(card.id);
    if (!base || ltmDataProblems({ ...ltm, cards: [card] }, byId).length > 0) return [];
    return [ltmCardAt(base, card, ratings[card.id] ?? card.startRating)];
  });
}

/** The saved choices after picking `rating` for `card` (clamped). Choices for other cards, even unknown ones, are kept. */
export function withLtmChoice(saved: LtmRatings, card: LtmCard, rating: number): LtmRatings {
  const value = clampLtmRating(card, rating);
  return saved[card.id] === value ? saved : { ...saved, [card.id]: value };
}

export function readStoredLtmRatings(storage: StorageLike | null): LtmRatings {
  try {
    return parseStoredLtmRatings(storage?.getItem(LTM_RATINGS_KEY) ?? null);
  } catch {
    return {}; // storage blocked: start from the minimum ratings
  }
}

/** False when nothing could be saved (no storage, blocked or full); the ratings still work for this session. */
export function writeStoredLtmRatings(storage: StorageLike | null, ratings: LtmRatings): boolean {
  if (!storage) return false;
  try {
    storage.setItem(LTM_RATINGS_KEY, JSON.stringify(ratings));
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

/**
 * The LTM ratings shared by the whole app (LTM page now, generator later), restored on the next start. Only the user's
 * own choices are saved, at the moment they are made: never the defaults, and never a value clamped by a data update.
 * `ltm` is null while the data is still loading.
 */
export function useLtmRatings(ltm: LtmData | null): [LtmRatings, (cardId: string, rating: number) => void] {
  const [saved, setSaved] = useState<LtmRatings>(
    () => restoreUserValue('ltmRatings', parseStoredLtmRatings, () => readStoredLtmRatings(browserStorage())),
  );
  const savedRef = useRef(saved);
  const ratings = useMemo(() => resolveLtmRatings(ltm?.cards ?? [], saved), [ltm, saved]);

  // Ratings that arrive from the cloud sync (already stored by userData) show up live.
  useEffect(() => subscribeUserValue('ltmRatings', (raw) => {
    const next = parseStoredLtmRatings(JSON.stringify(raw));
    savedRef.current = next;
    setSaved(next);
  }), []);

  const setRating = useCallback((cardId: string, rating: number) => {
    const card = ltm?.cards.find((c) => c.id === cardId);
    if (!card) return;
    const next = withLtmChoice(savedRef.current, card, rating);
    if (next === savedRef.current) return;
    savedRef.current = next;
    setSaved(next);
    saveUserValue('ltmRatings', next);
    writeStoredLtmRatings(browserStorage(), next);
  }, [ltm]);

  return [ratings, setRating];
}
