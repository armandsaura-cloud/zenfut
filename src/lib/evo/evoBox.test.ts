import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { EvoData, Lookups, Player } from '../../data/types';
import { levelLines, requirementChips } from './evoBox';
import { evoEntries } from './evoView';

const dataDir = resolve(__dirname, '../../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const lookups = load<Lookups>('lookups.json');
const entries = evoEntries(load<EvoData>('evos.json'));
const standard = entries.find((e) => e.kind === 'standard' && (e.standard?.requirements.length ?? 0) > 1)!;
const elite = entries.find((e) => e.kind === 'elite')!;

describe('evo box helpers', () => {
  it('lists every requirement of a standard evo, not just two', () => {
    const chips = requirementChips(standard, lookups, byId);
    expect(chips).toHaveLength(standard.standard!.requirements.length);
    expect(chips[0].label).not.toBe('');
  });

  it('shows the fixed base card as the only requirement of an elite evo', () => {
    const chips = requirementChips(elite, lookups, byId);
    expect(chips.length).toBeLessThanOrEqual(1);
    if (chips.length === 1) expect(chips[0].label).toBe('Carta');
  });

  it('describes each level of a standard evo with its non-zero upgrades', () => {
    const lines = levelLines(standard, byId);
    expect(lines).toHaveLength(standard.points.length);
    expect(lines[0].level).toBe(1);
    expect(lines[0].points).toBe(standard.points[0]);
    for (const l of lines) for (const p of l.parts) expect(p).toMatch(/^\+\d+ /);
  });

  it('describes each level of an elite evo by the card it gives', () => {
    const lines = levelLines(elite, byId);
    expect(lines).toHaveLength(elite.points.length);
    for (const l of lines) expect(l.parts).toHaveLength(1);
  });
});
