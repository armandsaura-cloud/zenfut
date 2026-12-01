import type { FatalData } from '../data/types';
import type { FatalMode } from '../engine/fatal';
import { FATAL_MODE_LIST, type SquadPlan, type SquadTask } from '../engine/squadPlan';

/**
 * Splitting the 14 plantillas of a squads file (Best) across machines: every plantilla is independent and deterministic,
 * so a shard computes only its tasks, writes them as a partial file, and `mergeShards` assembles the final file with the
 * plan's own `assemble` (the same bytes as one unsharded run).
 */
export const taskId = (t: SquadTask): string => `${t.mode}:${t.index}`;

/** Sim #0, My Club #0, My Club #1, Sim #1, Sim #2, ...: the modes alternate in a snake, so even splits (i/2, i/4) still mix both. */
export function interleavedTasks(fatal: FatalData): SquadTask[] {
  const longest = Math.max(...FATAL_MODE_LIST.map((m) => fatal[m].plantillas.length));
  const out: SquadTask[] = [];
  for (let index = 0; index < longest; index++) {
    const modes = index % 2 === 0 ? FATAL_MODE_LIST : [...FATAL_MODE_LIST].reverse();
    for (const mode of modes) if (index < fatal[mode].plantillas.length) out.push({ mode, index });
  }
  return out;
}

/** "sim:0,myclub:3" -> tasks; throws on anything that is not a plantilla of this data. */
export function parseOnly(text: string, fatal: FatalData): SquadTask[] {
  const seen = new Set<string>();
  const tasks = text.split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
    const m = /^(sim|myclub):(\d+)$/.exec(part);
    if (!m) throw new Error(`plantilla no válida: «${part}» (use sim:0,myclub:3)`);
    const mode = m[1] as FatalMode;
    const index = Number(m[2]);
    if (index >= fatal[mode].plantillas.length) throw new Error(`no existe la plantilla ${part}`);
    return { mode, index };
  }).filter((t) => !seen.has(taskId(t)) && seen.add(taskId(t)));
  if (!tasks.length) throw new Error('--best-only vacío');
  return tasks;
}

/** "i/n" (i from 0 to n-1) -> the tasks of shard i of n (round-robin over the interleaved order). */
export function parseShard(text: string, fatal: FatalData): SquadTask[] {
  const m = /^(\d+)\/(\d+)$/.exec(text.trim());
  if (!m) throw new Error(`--shard no válido: «${text}» (use i/n, con i desde 0)`);
  const [i, n] = [Number(m[1]), Number(m[2])];
  if (n < 1 || i >= n) throw new Error(`--shard ${text}: i debe estar entre 0 y n-1`);
  return interleavedTasks(fatal).filter((_, position) => position % n === i);
}

export interface ShardSlots<E> { key: string; sim: (E | null)[]; myclub: (E | null)[] }

/** A file with one slot per plantilla: the given entries in their places, null elsewhere. */
export function shardFile<E>(key: string, fatal: FatalData, entries: ReadonlyMap<string, E>): ShardSlots<E> {
  const slots = (mode: FatalMode) => fatal[mode].plantillas.map((_, index) => entries.get(taskId({ mode, index })) ?? null);
  return { key, sim: slots('sim'), myclub: slots('myclub') };
}

/**
 * The final file from the shard files. Every shard must carry the plan's key; a plantilla present in two shards must be
 * identical; every plantilla must be present in at least one. Throws a message that names what is missing.
 */
export function mergeShards<E, F>(plan: Pick<SquadPlan<E, F>, 'key' | 'assemble'>, fatal: FatalData, shards: readonly ShardSlots<E>[]): F {
  if (!shards.length) throw new Error('no hay partes que unir');
  const merged: Record<FatalMode, E[]> = { sim: [], myclub: [] };
  const missing: string[] = [];
  for (const shard of shards) {
    if (shard.key !== plan.key) throw new Error('una parte no corresponde a estos datos (clave distinta)');
  }
  for (const mode of FATAL_MODE_LIST) {
    fatal[mode].plantillas.forEach((_, index) => {
      const found = shards.map((s) => s[mode][index]).filter((e): e is E => e !== null && e !== undefined);
      if (!found.length) {
        missing.push(`${mode}:${index}`);
        return;
      }
      if (found.some((e) => JSON.stringify(e) !== JSON.stringify(found[0]))) throw new Error(`la plantilla ${mode}:${index} difiere entre partes`);
      merged[mode][index] = found[0];
    });
  }
  if (missing.length) throw new Error(`faltan plantillas: ${missing.join(', ')}`);
  return plan.assemble(merged);
}
