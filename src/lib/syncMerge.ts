import { MAX_MISSING_CARDS, type SyncKey } from './syncDoc';

/**
 * Per-item merge of one synced value, done on the CLIENT. The wire format only has one stamp per key, and the deployed
 * server keeps the whole value with the newest stamp, so two devices that edit the same collection offline would lose
 * one side. Instead the client merges both copies item by item and sends the result with a stamp newer than the
 * server's, which wins on any server (old or new) without it having to know about items.
 *
 * Every collection is seen as a set of ENTRIES (id -> comparable value):
 *   ltmRatings      id = card name,                value = rating
 *   evoChoices      id = [evoId, cardId],          value = the choice
 *   objectivesDone  id = [groupId, taskId],        value = true
 *   missingCards    id = card id,                  value = true
 *
 * Rules (L = this device now, R = the server's copy, B = the BASELINE: the value both sides had after the last
 * successful sync, kept on this device next to the stamps; "tombstones" are derived from it: an id in B that is no
 * longer in L was removed here since the last sync, one that is no longer in R was removed there):
 *   1. In L and R, same value            -> kept.
 *   2. In L and R, different values      -> if only one side changed it since B, that side; else (both changed, or no B)
 *                                           the side whose KEY stamp is newer wins THAT ENTRY only (tie: the server).
 *   3. Only in L: in B -> removed on the server: dropped, unless the value was edited here since B (then kept).
 *                 not in B (or no B) -> added here: kept.
 *   4. Only in R: in B -> removed here: stays removed, unless the server's value was edited since B (then kept).
 *                 not in B (or no B) -> added there: kept.
 *   5. No baseline (first sync after the upgrade, first link of a code, baseline lost): nothing is ever deleted, the
 *      result is the union (rules 1, 2, 3 and 4 with "not in B"). Never wipes data.
 */

export type Entries = Map<string, unknown>;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The entries of a value, or null when it does not have the shape of `key`. */
export function toEntries(key: SyncKey, value: unknown): Entries | null {
  const out: Entries = new Map();
  if (key === 'ltmRatings') {
    if (!isObj(value)) return null;
    for (const [name, rating] of Object.entries(value)) out.set(name, rating);
  } else if (key === 'evoChoices') {
    if (!Array.isArray(value)) return null;
    for (const c of value as unknown[]) {
      if (!isObj(c)) return null;
      out.set(JSON.stringify([c.evoId, c.cardId]), c);
    }
  } else if (key === 'objectivesDone') {
    if (!isObj(value)) return null;
    for (const [group, ids] of Object.entries(value)) {
      if (!Array.isArray(ids)) return null;
      for (const id of ids as unknown[]) out.set(JSON.stringify([group, id]), true);
    }
  } else {
    if (!Array.isArray(value)) return null;
    for (const id of value as unknown[]) out.set(String(id), true);
  }
  return out;
}

/** The value of `key` for these entries (same shape the features and the server expect). */
export function fromEntries(key: SyncKey, entries: Entries): unknown {
  if (key === 'ltmRatings') return Object.fromEntries(entries);
  if (key === 'evoChoices') return [...entries.values()];
  if (key === 'objectivesDone') {
    const groups = new Map<string, number[]>();
    for (const id of entries.keys()) {
      const [group, task] = JSON.parse(id) as [string, number];
      groups.set(group, [...(groups.get(group) ?? []), task]);
    }
    return Object.fromEntries(groups);
  }
  return [...entries.keys()].sort(byText).slice(0, MAX_MISSING_CARDS);
}

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export function entriesEqual(a: Entries, b: Entries): boolean {
  if (a.size !== b.size) return false;
  for (const [id, v] of a) if (!b.has(id) || !same(v, b.get(id))) return false;
  return true;
}

export interface MergeInput {
  local: Entries;
  remote: Entries;
  /** Last value both sides agreed on, or undefined when unknown (then nothing is deleted). */
  base: Entries | undefined;
  localStamp: number;
  remoteStamp: number;
}

/** Merges two copies of one collection (see the rules at the top of the file). Returns a new map. */
export function mergeEntries({ local, remote, base, localStamp, remoteStamp }: MergeInput): Entries {
  const out: Entries = new Map();
  const remoteIsNewer = remoteStamp >= localStamp; // a tie goes to the server
  for (const [id, l] of local) {
    if (remote.has(id)) {
      const r = remote.get(id);
      if (same(l, r)) out.set(id, l);
      else if (base?.has(id) && same(l, base.get(id))) out.set(id, r); // only the server changed it
      else if (base?.has(id) && same(r, base.get(id))) out.set(id, l); // only this device changed it
      else out.set(id, remoteIsNewer ? r : l);
    } else if (!base?.has(id) || !same(l, base.get(id))) {
      out.set(id, l); // added here (or edited here after the server removed it)
    } // else: removed on the server since the last sync
  }
  for (const [id, r] of remote) {
    if (local.has(id)) continue;
    if (!base?.has(id) || !same(r, base.get(id))) out.set(id, r); // added there (or edited there after we removed it)
  } // else: removed here since the last sync, stays removed
  return out;
}
