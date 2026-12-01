import { describe, expect, it } from 'vitest';
import type { Sbc, SbcGroup } from '../../data/types';
import type { SbcSection } from './sbcList';
import { apartadoOfGroup, buildApartados, groupColour, loadCollapsed, saveCollapsed, toggleKey } from './sbcSections';
import { BRAND } from '../../brand';

const group = (id: number, over: Partial<SbcGroup>): SbcGroup =>
  ({ id, name: `G${id}`, desc: '', badge: `g${id}`, category: 'standard', rewards: [], sbcs: [], ...over });
const section = (g: SbcGroup | null, n = 1): SbcSection =>
  ({ key: g ? `g${g.id}` : 'standalone', title: g?.name ?? 'Sueltos', desc: '', badge: 'b', group: g, sbcs: Array.from({ length: n }, (_, i) => ({ id: i }) as Sbc) });

describe('apartadoOfGroup', () => {
  it('players: with players or game legends, even in other categories', () => {
    expect(apartadoOfGroup(group(1, { players: ['x'] }))).toBe('players');
    expect(apartadoOfGroup(group(2, { category: BRAND.gameId }))).toBe('players');
    expect(apartadoOfGroup(group(3, { category: 'other', players: ['x'] }))).toBe('players');
  });
  it("accepts the neutral 'legends' category of the committed data and the brand's own value of older updates", () => {
    expect(apartadoOfGroup(group(8, { category: 'legends' }))).toBe('players');
    expect(apartadoOfGroup(group(9, { category: BRAND.gameId }))).toBe('players');
  });
  it('leagues and the rest', () => {
    expect(apartadoOfGroup(group(7, { category: 'league', players: ['id011'] }))).toBe('leagues');
    expect(apartadoOfGroup(group(4, { category: 'league' }))).toBe('leagues');
    expect(apartadoOfGroup(group(5, { category: 'standard', players: [] }))).toBe('upgrades');
    expect(apartadoOfGroup(group(6, { category: null }))).toBe('upgrades');
  });
});

describe('buildApartados', () => {
  it('orders apartados, counts SBCs and hides empty ones', () => {
    const a = buildApartados([
      section(group(1, { category: 'league' }), 2), section(group(2, {}), 3), section(group(3, { category: BRAND.gameId }), 4), section(null, 5),
    ]);
    expect(a.map((x) => x.key)).toEqual(['players', 'leagues', 'upgrades', 'loose']);
    expect(a.map((x) => x.sbcCount)).toEqual([4, 2, 3, 5]);
    expect(buildApartados([section(group(2, {}))]).map((x) => x.key)).toEqual(['upgrades']);
    expect(buildApartados([])).toEqual([]);
  });
});

describe('groupColour', () => {
  it('maps names and falls back to gold', () => {
    expect(groupColour('Purple')).toBe('#b784ff');
    expect(groupColour(null)).toBe('#e3b04b');
    expect(groupColour('weird')).toBe('#e3b04b');
  });
});

describe('collapsed persistence', () => {
  it('round-trips and survives broken storage', () => {
    const mem: Record<string, string> = {};
    const store = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; } };
    saveCollapsed(store, new Set(['leagues']));
    expect([...loadCollapsed(store)]).toEqual(['leagues']);
    expect(loadCollapsed({ getItem: () => '{bad' }).size).toBe(0);
    expect(loadCollapsed({ getItem: () => { throw new Error('x'); } }).size).toBe(0);
    expect(loadCollapsed(null).size).toBe(0);
    expect(() => saveCollapsed({ setItem: () => { throw new Error('x'); } }, new Set(['a']))).not.toThrow();
  });
  it('toggleKey is immutable', () => {
    const a = new Set(['x']);
    expect([...toggleKey(a, 'y')]).toEqual(['x', 'y']);
    expect([...toggleKey(a, 'x')]).toEqual([]);
    expect([...a]).toEqual(['x']);
  });
});
