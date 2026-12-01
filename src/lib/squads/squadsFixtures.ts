import type { SquadsFile, SquadsPart } from './squadsDoc';

/** Test helpers: tiny squads files (2 + 2 plantillas) and cloud parts. */
export const entry = (n = 0) => ({ formation: '4-4-2', ids: ['a', 'b'], rating: 80 + n, chemistry: 33, stats: { win: 0.5 }, formationsTried: 3, message: null });

/** A file of `total` plantillas (half Sim, half My Club) with the first `done` of them filled. */
export const file = (key: string, done: number, total = 4): SquadsFile => ({
  version: 7, key,
  sim: Array.from({ length: total / 2 }, (_, i) => (i < done ? entry(i) : null)),
  myclub: Array.from({ length: total / 2 }, (_, i) => (i + total / 2 < done ? entry(i) : null)),
});

/** A part; done < 0 = no file yet. */
export const part = (key: string, done: number, updatedAt: number, computing = true): SquadsPart =>
  ({ key, file: done < 0 ? null : file(key, done), updatedAt, computing });
