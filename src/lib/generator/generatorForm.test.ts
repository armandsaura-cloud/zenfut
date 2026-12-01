import { describe, expect, it } from 'vitest';
import type { Formation } from '../../data/types';
import type { Player } from '../../data/types';
import {
  activeBonuses, AUTO_FORMATION, BONUS_MAX, BONUS_MIN, buildInput, clampBonus, clampCount, COUNT_BOUNDS, DEFAULT_FORM,
  formatSigned, isTeamKind, newBonusDraft, pickFormation, type BonusDraft,
} from './generatorForm';

const f433: Formation = { name: '4-3-3', slots: ['ST'], links: null };
const f442: Formation = { name: '4-4-2', slots: ['ST'], links: null };
const draft = (over: Partial<BonusDraft>): BonusDraft =>
  ({ key: 1, kind: 'nation', id: 1, op: 'min', count: 1, att: 0, ctl: 0, def: 0, ...over });

describe('clampBonus', () => {
  it('keeps values in the -5..+10 range and rounds', () => {
    expect(clampBonus(-9)).toBe(BONUS_MIN);
    expect(clampBonus(42)).toBe(BONUS_MAX);
    expect(clampBonus(2.6)).toBe(3);
    expect(clampBonus(0)).toBe(0);
  });
});

describe('activeBonuses', () => {
  it('drops nation / league / club rows without a target and strips the editor key', () => {
    const out = activeBonuses([draft({ key: 1, id: null }), draft({ key: 2, kind: 'club', id: 7, att: 3, def: -1 })]);
    expect(out).toEqual([{ kind: 'club', id: 7, att: 3, ctl: 0, def: -1 }]);
  });

  it('team bonuses (how many card types / nations / leagues / clubs) need no target: min or max and a count', () => {
    const out = activeBonuses([draft({ kind: 'colors', id: null, op: 'max', count: 1, att: 5, ctl: 5, def: 5 })]);
    expect(out).toEqual([{ kind: 'colors', op: 'max', value: 1, att: 5, ctl: 5, def: 5 }]);
    expect(isTeamKind('nations')).toBe(true);
    expect(isTeamKind('nation')).toBe(false);
  });

  it('a card-type (colour) bonus is a per-card bonus keyed by the colour string', () => {
    const out = activeBonuses([draft({ kind: 'color', id: 'future_icon', att: 2, def: 2 })]);
    expect(out).toEqual([{ kind: 'color', id: 'future_icon', att: 2, ctl: 0, def: 2 }]);
    expect(isTeamKind('color')).toBe(false);
  });

  it('counts stay between 1 and 11 players', () => {
    expect(clampCount(0)).toBe(COUNT_BOUNDS.min);
    expect(clampCount(14)).toBe(COUNT_BOUNDS.max);
    expect(clampCount(6.4)).toBe(6);
  });
});

describe('newBonusDraft', () => {
  it('assigns a unique key and neutral values', () => {
    const d = newBonusDraft([draft({ key: 4 }), draft({ key: 2 })]);
    expect(d.key).toBe(5);
    expect(d).toMatchObject({ kind: 'nation', id: null, op: 'min', count: 1, att: 0, ctl: 0, def: 0 });
  });
});

describe('pickFormation', () => {
  it('automatic by default (null = the generator picks the best one)', () => {
    expect(DEFAULT_FORM.formationName).toBe(AUTO_FORMATION);
    expect(pickFormation([f433, f442], AUTO_FORMATION)).toBeNull();
  });

  it('finds by name, then falls back to 4-3-3, then to the first formation', () => {
    expect(pickFormation([f433, f442], '4-4-2')).toBe(f442);
    expect(pickFormation([f442, f433], 'nope')).toBe(f433);
    expect(pickFormation([f442], 'nope')).toBe(f442);
  });
});

describe('buildInput', () => {
  it('maps the form to the generator input, with the LTM cards at their saved rating and the locked cards', () => {
    const ltm = [{ id: 'id0002', rating: 90 } as Player];
    const form = { ...DEFAULT_FORM, mode: 'myclub' as const, ovr: { min: 80, max: 95 }, bonuses: [draft({ id: 5, att: 2 })] };
    const locked = [{ id: 'id0001', rating: 85 } as Player];
    // The rival cap follows the squad's maximum rating (ovr.max), not a separate field.
    expect(buildInput(form, f433, ltm, locked)).toEqual({
      formation: f433, ovrMin: 80, ovrMax: 95, mode: 'myclub', opponentMaxOvr: 95, poolOverrides: ltm, locked,
      bonuses: [{ kind: 'nation', id: 5, att: 2, ctl: 0, def: 0 }],
    });
    expect(buildInput(DEFAULT_FORM, null, [], []).formation).toBeNull();
    expect(DEFAULT_FORM.locked).toEqual([]);
  });
});

describe('formatSigned', () => {
  it('prefixes positives and uses a typographic minus', () => {
    expect(formatSigned(3)).toBe('+3');
    expect(formatSigned(0)).toBe('0');
    expect(formatSigned(-2)).toBe('\u22122');
  });
});
