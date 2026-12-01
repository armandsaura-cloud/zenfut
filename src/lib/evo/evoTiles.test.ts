import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { EvoData, Lookups, Player } from '../../data/types';
import { eligibleCards } from '../../engine/evolutions';
import { countByKind, defaultKind, eligibleLabel, eliteSummary, pointsLabel, representativePairs, summarizeRequirements } from './evoTiles';
import { evoEntries, topEvolved } from './evoView';

const dataDir = resolve(__dirname, '../../../data');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const lookups = load<Lookups>('lookups.json');
const entries = evoEntries(load<EvoData>('evos.json'));
const elite = entries.find((e) => e.kind === 'elite');
const standard = entries.find((e) => e.kind === 'standard' && (e.standard?.requirements.length ?? 0) > 0)!;

describe('evo tiles helpers', () => {
  it('counts evolutions per kind', () => {
    const counts = countByKind(entries);
    expect(counts.elite + counts.standard).toBe(entries.length);
    expect(counts.elite).toBe(entries.filter((e) => e.kind === 'elite').length);
  });

  it('opens on player evos when there are some, otherwise on "a tu elección"', () => {
    expect(defaultKind({ elite: 2, standard: 5 })).toBe('elite');
    expect(defaultKind({ elite: 0, standard: 5 })).toBe('standard');
  });

  it('lists at most two requirements and reports how many were left out', () => {
    const total = standard.standard!.requirements.length;
    const summary = summarizeRequirements(standard, lookups);
    expect(summary.shown).toHaveLength(Math.min(2, total));
    expect(summary.more).toBe(Math.max(0, total - 2));
  });

  it('shows no requirements for an elite evo', () => {
    expect(summarizeRequirements(elite!, lookups)).toEqual({ shown: [], more: 0 });
  });

  it('gives the first and last stage cards of an elite evo', () => {
    const { base, final } = eliteSummary(elite!, byId);
    const ids = elite!.elite!.stages;
    expect(base?.id).toBe(ids[0]);
    expect(final?.id).toBe(ids[ids.length - 1]);
  });

  it('gives no stage cards for a standard evo', () => {
    expect(eliteSummary(standard, byId)).toEqual({ base: null, final: null });
  });

  it('formats points and eligible-card labels', () => {
    expect(pointsLabel({ ...standard, points: [10, 20, 30] })).toBe('60 pts');
    expect(eligibleLabel(1)).toBe('1 carta elegible');
    expect(eligibleLabel(0)).toBe('0 cartas elegibles');
    expect(eligibleLabel(12)).toBe('12 cartas elegibles');
  });

  it('gives each standard evo its #1 General card at max level, and no elite evo', () => {
    const eligible = new Map(entries.map((e) => [e.key, e.standard ? eligibleCards(players, e.standard) : []]));
    const pairs = representativePairs(entries, eligible, byId);
    expect(pairs.has(elite!.key)).toBe(false);
    const first = topEvolved(standard, eligible.get(standard.key)!, byId, 1, 'general')[0];
    expect(pairs.get(standard.key)?.evolved.id).toBe(first.evolved.id);
  });

  it('gives no pair to a standard evo without eligible cards', () => {
    expect(representativePairs([standard], new Map([[standard.key, []]]), byId).size).toBe(0);
  });
});
