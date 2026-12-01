import { useCallback, useEffect, useRef, useState } from 'react';
import { restoreUserValue, saveUserValue, subscribeUserValue } from './userData';
import type { ObjectiveGroup, ObjectivesData, Player, SbcReward } from '../data/types';
import { BRAND } from '../brand';

/** Where the objectives the user marked as done are kept between sessions (per-device storage of the app window). */
export const OBJECTIVES_DONE_KEY = `${BRAND.storagePrefix}.objectivesDone`;
/** A group counts as "Nuevo" for this many days after the server last changed it. */
export const NEW_GROUP_DAYS = 7;
const DAY_MS = 86_400_000;

/** Group id ('27_6') -> ids of the tasks marked as done. */
export type ObjectivesDone = Readonly<Record<string, readonly number[]>>;
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
export type ObjectivesTab = 'new' | 'pending' | 'done';

/** objectives.json, or no groups when it is missing or malformed (data older than the Objetivos page). */
export function asObjectives(raw: unknown): ObjectivesData {
  const groups = (raw as { groups?: unknown } | null)?.groups;
  return { groups: Array.isArray(groups) ? (groups as ObjectivesData['groups']) : [] };
}

/** Saved text → { groupId: [taskId…] } with only whole numbers; anything malformed counts as nothing saved. */
export function parseStoredDone(raw: string | null): ObjectivesDone {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  const out: Record<string, number[]> = {};
  for (const [group, ids] of Object.entries(parsed)) {
    if (!Array.isArray(ids)) continue;
    const valid = [...new Set(ids.filter((id): id is number => Number.isInteger(id)))];
    if (valid.length) out[group] = valid;
  }
  return out;
}

export function readStoredDone(storage: StorageLike | null): ObjectivesDone {
  try {
    return parseStoredDone(storage?.getItem(OBJECTIVES_DONE_KEY) ?? null);
  } catch {
    return {}; // storage blocked: start with nothing marked
  }
}

/** False when nothing could be saved (no storage, blocked or full); the marks still work for this session. */
export function writeStoredDone(storage: StorageLike | null, done: ObjectivesDone): boolean {
  if (!storage) return false;
  try {
    storage.setItem(OBJECTIVES_DONE_KEY, JSON.stringify(done));
    return true;
  } catch {
    return false;
  }
}

/** The marks after toggling one task (a new object; empty groups are dropped). */
export function toggleDone(done: ObjectivesDone, groupId: string, taskId: number): ObjectivesDone {
  const current = done[groupId] ?? [];
  const next = current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId];
  const others = Object.entries(done).filter(([id]) => id !== groupId);
  return Object.fromEntries(next.length ? [...others, [groupId, next]] : others);
}

/** Tasks of the group marked as done (marks of tasks that no longer exist are ignored). */
export function doneCount(group: ObjectiveGroup, done: ObjectivesDone): number {
  const marked = done[group.id] ?? [];
  return group.tasks.filter((t) => marked.includes(t.id)).length;
}

/** A group is complete when at least `needed` of its tasks are done. */
export const isGroupComplete = (group: ObjectiveGroup, done: ObjectivesDone): boolean => doneCount(group, done) >= group.needed;

export function isNewGroup(group: ObjectiveGroup, now: Date): boolean {
  const at = group.updatedAt ? Date.parse(group.updatedAt) : Number.NaN;
  return Number.isFinite(at) && now.getTime() - at <= NEW_GROUP_DAYS * DAY_MS;
}

/**
 * The groups of a tab, like the game: "Nuevos" = not started (no task marked), "Sin completar" = started but not finished,
 * "Completados" = at least `needed` tasks done. `now` is kept for callers (the "changed this week" badge uses isNewGroup).
 */
export function groupsForTab(groups: readonly ObjectiveGroup[], tab: ObjectivesTab, done: ObjectivesDone, _now?: Date): ObjectiveGroup[] {
  return groups.filter((g) => {
    if (isGroupComplete(g, done)) return tab === 'done';
    return tab === (doneCount(g, done) === 0 ? 'new' : 'pending');
  });
}

/** The reward card of a group: the first card reward with a fixed card. */
export function groupRewardCard(group: ObjectiveGroup, byId: ReadonlyMap<string, Player>): Player | null {
  for (const reward of group.rewards) {
    const card = reward.type === 'card' ? (reward.ids ?? []).map((id) => byId.get(id)).find((p) => p !== undefined) : undefined;
    if (card) return card;
  }
  return null;
}

/** Group rewards that are not the reward card itself (packs, coins…). */
export const extraRewards = (group: ObjectiveGroup): SbcReward[] =>
  group.rewards.filter((r) => !(r.type === 'card' && (r.ids?.length ?? 0) > 0));

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The tasks the user marked as done, restored on the next start; saved at the moment of each change. */
export function useObjectivesDone(): [ObjectivesDone, (groupId: string, taskId: number) => void] {
  const [done, setDone] = useState<ObjectivesDone>(
    () => restoreUserValue('objectivesDone', parseStoredDone, () => readStoredDone(browserStorage())),
  );
  const ref = useRef(done);
  // Marks that arrive from the cloud sync (already stored by userData) show up live.
  useEffect(() => subscribeUserValue('objectivesDone', (raw) => {
    const next = parseStoredDone(JSON.stringify(raw));
    ref.current = next;
    setDone(next);
  }), []);
  const toggle = useCallback((groupId: string, taskId: number) => {
    const next = toggleDone(ref.current, groupId, taskId);
    ref.current = next;
    setDone(next);
    saveUserValue('objectivesDone', next);
    writeStoredDone(browserStorage(), next);
  }, []);
  return [done, toggle];
}
