import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The updater fixtures (updates_27_13, sbcGroups_27_14, evosElite_27_4, images_27_3…) were captured when the installed
 * data was the 27.0.5 one; the bundled data now already contains their cards and designs. Tests rebuild that
 * "installed before" state from the current files: only the 27.0.5 cards, and without the 3 designs the fixtures add.
 */
const IDS: ReadonlySet<string> = new Set(JSON.parse(readFileSync(resolve(__dirname, 'installed_ids_27_0_5.json'), 'utf-8')) as string[]);
export const FIXTURE_DESIGNS = ['halloween', 'halloween_hero', 'heritage'] as const;

export const installedPlayers = <T extends { cols: string[]; rows: unknown[][] }>(players: T): T =>
  ({ ...players, rows: players.rows.filter((r) => IDS.has(r[0] as string)) });

export function installedStyles<T>(styles: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(styles).filter(([id]) => !(FIXTURE_DESIGNS as readonly string[]).includes(id)));
}
