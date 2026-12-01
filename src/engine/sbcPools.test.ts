import { describe, expect, it } from 'vitest';
import type { Player, SbcCondition } from '../data/types';
import { cardTier, poolText, ratingBand, RATING_BANDS, requiredSpecials, stagesFor, tierPool, withSpecialCap } from './sbcPools';

const card = (rating: number, color: string): Player => ({ rating, color }) as Player;
const cond = (type: string, op: 'min' | 'max' | 'exactly', value: number, attr?: string): SbcCondition => ({ type, op, value, ...(attr ? { attr } : {}) });

describe('card tiers', () => {
  it('base cards are tiered by rating, everything else is special', () => {
    expect(cardTier(card(47, 'rare_bronze'))).toBe('bronze');
    expect(cardTier(card(64, 'bronze'))).toBe('bronze');
    expect(cardTier(card(65, 'rare_silver'))).toBe('silver');
    expect(cardTier(card(74, 'silver'))).toBe('silver');
    expect(cardTier(card(75, 'rare_gold'))).toBe('goldLow');
    expect(cardTier(card(88, 'gold'))).toBe('goldLow');
    expect(cardTier(card(89, 'rare_gold'))).toBe('goldHigh');
    expect(cardTier(card(91, 'rare_gold'))).toBe('goldHigh');
    for (const color of ['totw_gold', 'icon', 'hero', 'otw', 'ltm']) expect(cardTier(card(80, color))).toBe('special');
  });
});

describe('pool stages', () => {
  const names = (order: 'gold' | 'low') => stagesFor(order).map((s) => [...s].sort().join('+'));
  it('option 1 grows gold 75-88 -> silver -> bronze -> gold 89+', () => {
    expect(names('gold')).toEqual(['goldLow', 'goldLow+silver', 'bronze+goldLow+silver', 'bronze+goldHigh+goldLow+silver']);
  });
  it('option 2 grows bronze -> silver -> gold 75-88 -> gold 89+', () => {
    expect(names('low')).toEqual(['bronze', 'bronze+silver', 'bronze+goldLow+silver', 'bronze+goldHigh+goldLow+silver']);
  });
  it('tierPool keeps the tiers, and specials only when allowed', () => {
    const cards = [card(80, 'rare_gold'), card(60, 'rare_bronze'), card(80, 'totw_gold')];
    expect(tierPool(cards, new Set(['goldLow']), false)).toHaveLength(1);
    expect(tierPool(cards, new Set(['goldLow']), true)).toHaveLength(2);
    expect(tierPool(cards, new Set(['bronze']), true).map((p) => p.color)).toEqual(['rare_bronze', 'totw_gold']);
  });
  it('pool texts are in Spanish', () => {
    expect(poolText(new Set(['goldLow']), 0)).toBe('solo oros 75-88');
    expect(poolText(new Set(['bronze', 'silver']), 0)).toBe('bronces y platas');
    expect(poolText(new Set(['bronze', 'silver', 'goldLow', 'goldHigh']), 2)).toBe('bronces, platas, oros 75-88 y oros 89+ y 2 especiales');
  });
});

describe('required specials', () => {
  it('is zero when the SBC does not ask for special cards', () => {
    expect(requiredSpecials([cond('rating', 'min', 81), cond('icons_and_heroes', 'max', 1), cond('color', 'min', 3, 'rare_bronze')])).toBe(0);
  });
  it('takes the minimum of special / icon+hero / non-base colour conditions', () => {
    expect(requiredSpecials([cond('special_cards', 'min', 2)])).toBe(2);
    expect(requiredSpecials([cond('special_cards', 'exactly', 3)])).toBe(3);
    expect(requiredSpecials([cond('icons_and_heroes', 'min', 1)])).toBe(1);
    expect(requiredSpecials([cond('color', 'exactly', 1, 'totw_gold')])).toBe(1);
    expect(requiredSpecials([cond('color', 'min', 1, 'totw_gold'), cond('color', 'min', 2, 'otw')])).toBe(3);
    expect(requiredSpecials([cond('special_cards', 'min', 4), cond('color', 'min', 1, 'totw_gold')])).toBe(4);
  });
});

describe('special cap', () => {
  it('adds a max-specials condition, or leaves the SBC alone when uncapped', () => {
    const sbc = { conditions: [cond('rating', 'min', 80)] } as never;
    expect(withSpecialCap(sbc, 2).conditions.at(-1)).toEqual({ type: 'special_cards', op: 'max', attr: '', value: 2 });
    expect(withSpecialCap(sbc, null)).toBe(sbc);
  });
});

describe('rating band', () => {
  it('surrounds the minimum and / or maximum team rating, and widens until there is no band', () => {
    expect(ratingBand([cond('rating', 'min', 85)], 3)).toEqual({ lo: 82, hi: 88 });
    expect(ratingBand([cond('rating', 'max', 70)], 5)).toEqual({ lo: 65, hi: 75 });
    expect(ratingBand([cond('rating', 'min', 80), cond('rating', 'max', 84)], 2)).toEqual({ lo: 78, hi: 86 });
    expect(ratingBand([cond('chemistry', 'min', 25)], 3)).toBeNull();
    expect(ratingBand([cond('rating', 'min', 85)], null)).toBeNull();
    expect(RATING_BANDS.at(-1)).toBeNull();
  });
});
