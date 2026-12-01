import { describe, expect, it } from 'vitest';
import { MIN_FIT_HEIGHT, fitHeight } from './generatorFit';

describe('fitHeight', () => {
  it('gives the room left below the element inside the scroll area', () => {
    expect(fitHeight({ areaHeight: 932, paddingBottom: 40, offset: 135 })).toBe(757);
  });
  it('never goes below the minimum (short windows scroll instead of squashing)', () => {
    expect(fitHeight({ areaHeight: 500, paddingBottom: 40, offset: 300 })).toBe(MIN_FIT_HEIGHT);
  });
  it('ignores non finite input', () => {
    expect(fitHeight({ areaHeight: Number.NaN, paddingBottom: 0, offset: 0 })).toBe(MIN_FIT_HEIGHT);
  });
  it('rounds down to whole pixels', () => {
    expect(fitHeight({ areaHeight: 800.7, paddingBottom: 0, offset: 100.2 })).toBe(700);
  });
});
