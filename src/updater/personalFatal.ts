import { rowsToPlayers } from '../data/store';
import type { EvoData, LtmData } from '../data/types';
import {
  computeFatalSquads, fatalSquadsKey, planFatalSquads, userCardsSignature, withLtmKey, type FatalSquadEntry, type FatalSquadsFile, type LtmChoice,
} from '../engine/fatalSquads';
import type { FatalMode } from '../engine/fatal';
import { parseStoredEvoChoices, resolveEvoCards } from '../lib/evo/evoChoices';
import { parseStoredLtmRatings, resolveLtmRatings } from '../lib/cards/ltmRatings';
import { parseStoredMissing } from '../lib/generator/missingCards';
import type { SquadPlan } from '../engine/squadPlan';
import type { FatalSquadsJob } from './fatalSquadsJob';

/**
 * The Fatal squads made with the user's own cards (LTM ratings, evolved cards, missing cards), precomputed by the daily
 * headless update so the app opens with them ready. The inputs and the key are derived exactly as the renderer does
 * (App.tsx → fatalSquadsService.configureFatalSquads), so the renderer finds the file in the durable cache.
 */
export interface PersonalFatalJob extends FatalSquadsJob {
  ltm: LtmData;
  evos: EvoData;
  /** The raw values of user-data.json (ltmRatings, evoChoices, missingCards); each is parsed like the hooks parse theirs. */
  userData: Readonly<Record<string, unknown>>;
  /** The default squads file (reused for the plantillas the user's cards do not touch). */
  defaults?: unknown;
  /** A partial file of the same key from an earlier run. */
  resume?: unknown;
}

const toText = (value: unknown): string | null => (value === undefined ? null : JSON.stringify(value));

function inputsOf(job: PersonalFatalJob) {
  const players = rowsToPlayers(job.players.cols, job.players.rows);
  const choice: LtmChoice = { ltm: job.ltm, ratings: resolveLtmRatings(job.ltm.cards, parseStoredLtmRatings(toText(job.userData.ltmRatings))) };
  const byId = new Map(players.map((p) => [p.id, p]));
  const evoCards = resolveEvoCards(parseStoredEvoChoices(toText(job.userData.evoChoices)), job.evos, byId);
  const missingIds = parseStoredMissing(toText(job.userData.missingCards));
  return { players, choice, evoCards, missingIds, sig: userCardsSignature(choice, evoCards, missingIds) };
}

/** The key the personalized file must carry, or null when the user has no cards that change the pool (nothing to precompute). */
export function planPersonalFatal(job: PersonalFatalJob): { key: string } | null {
  const { players, sig } = inputsOf(job);
  return sig ? { key: withLtmKey(fatalSquadsKey(players, job.fatal), sig) } : null;
}

/** The personalized squads; `onEntry` is called as each plantilla is done so the caller can save the partial work. */
export function computePersonalFatal(
  job: PersonalFatalJob, onEntry?: (mode: FatalMode, index: number, entry: FatalSquadEntry) => void,
): FatalSquadsFile {
  const { players, choice, evoCards, missingIds } = inputsOf(job);
  return computeFatalSquads(players, job.formations, job.fatal, undefined, choice, {
    evoCards, missingIds, defaults: job.defaults, resume: job.resume, onEntry,
  });
}

/** The plan of the personalized squads (resume / defaults of the job decide which plantillas are already known). */
export function planPersonalFatalJob(job: PersonalFatalJob): SquadPlan<FatalSquadEntry, FatalSquadsFile> {
  const { players, choice, evoCards, missingIds } = inputsOf(job);
  return planFatalSquads(players, job.formations, job.fatal, choice, { evoCards, missingIds, defaults: job.defaults, resume: job.resume });
}
