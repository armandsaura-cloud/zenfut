import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import type { Formation, Player, Sbc, SbcData } from '../data/types';
import { evaluateSbc } from './sbcConditions';
import { solveSbc } from './sbcSolver';

/**
 * Opt-in full scan of every SBC of the game (slow): SBC_SCAN=1 npx vitest run src/engine/sbcScan.test.ts
 * SBC_DIR=<an updates/versions/<v> folder> scans the downloaded data instead (its players.json + sbcs.json).
 */
const bundledDir = resolve(__dirname, '../../data');
const dataDir = process.env.SBC_DIR ?? bundledDir;
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(f === 'formations.json' ? bundledDir : dataDir, f), 'utf-8')) as T;

describe.runIf(process.env.SBC_SCAN)('every SBC', () => {
  it('is solved with valid squads or reported as unsolvable', () => {
    const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
    const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
    const formations = load<Formation[]>('formations.json');
    const data = load<SbcData>('sbcs.json');
    const all: Sbc[] = [...data.groups.flatMap((g) => g.sbcs), ...data.standalone];
    const lines: string[] = [];
    for (const sbc of all) {
      const t0 = performance.now();
      const res = solveSbc(players, formations, sbc);
      const ms = Math.round(performance.now() - t0);
      for (const s of res.solutions) expect(evaluateSbc(sbc.conditions, res.slots, s.players).ok).toBe(true);
      const sol = res.solutions.map((s) => `${s.rating}/${s.chemistry}/c${Math.round(s.cost)}`).join(' ');
      const spread = res.solutions[0]?.players.map((p) => p.rating).sort((a, b) => b - a).join(',') ?? '';
      const unmet = res.unmet.map((g) => `${g.cond.type}${g.cond.attr ? `(${g.cond.attr})` : ''}=${g.value.toFixed(2)}`).join(',');
      lines.push(`${sbc.id} ${sbc.name.padEnd(26)} ${String(ms).padStart(6)}ms n=${res.solutions.length} ${sol} [${spread}] ${res.message ?? ''} ${unmet}`);
    }
    process.stdout.write(`\n${lines.join('\n')}\n`);
  }, 900_000);
});
