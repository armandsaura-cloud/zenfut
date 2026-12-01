import { describe, expect, it } from 'vitest';
import { localPoint, MAX_ACTIVE_RIMS, pickActive, rimOpacity, rimPhaseSeconds, rimTurnSeconds } from './boxMotion';

describe('rimOpacity', () => {
  it('is subtler for small boxes than for big panels', () => {
    expect(rimOpacity(200, 60)).toBe(0.85);
    expect(rimOpacity(900, 500)).toBe(1);
    expect(rimOpacity(300, 150)).toBeGreaterThan(rimOpacity(200, 60));
  });
  it('survives empty boxes', () => {
    expect(rimOpacity(0, 0)).toBe(0.85);
    expect(rimOpacity(-5, 10)).toBe(0.85);
  });
});

describe('rimTurnSeconds / rimPhaseSeconds', () => {
  it('stays between 8 and 10 seconds per turn', () => {
    for (let i = 0; i < 200; i += 1) {
      const t = rimTurnSeconds(i);
      expect(t).toBeGreaterThanOrEqual(8);
      expect(t).toBeLessThanOrEqual(10);
    }
  });
  it('spreads the phase as a negative delay inside one turn', () => {
    const seen = new Set<number>();
    for (let i = 1; i < 50; i += 1) {
      const d = rimPhaseSeconds(i, 9);
      expect(d).toBeLessThanOrEqual(0);
      expect(d).toBeGreaterThan(-9);
      seen.add(d);
    }
    expect(seen.size).toBeGreaterThan(40);
  });
});

describe('localPoint', () => {
  it('is the pointer relative to the box, rounded', () => {
    expect(localPoint(100, 50, 160.4, 70.6)).toEqual({ x: 60, y: 21 });
  });
});

describe('pickActive', () => {
  it('rotates only the first rims on screen, up to the cap', () => {
    const onScreen = Array.from({ length: 30 }, (_, i) => i);
    expect(pickActive(onScreen, MAX_ACTIVE_RIMS)).toEqual(onScreen.slice(0, MAX_ACTIVE_RIMS));
    expect(MAX_ACTIVE_RIMS).toBeLessThanOrEqual(16);
  });

  it('a rim waiting behind the cap rotates once another one leaves the screen', () => {
    const before = pickActive([1, 2, 3], 2);
    const after = pickActive([2, 3], 2);
    expect(before).not.toContain(3);
    expect(after).toContain(3);
    expect(pickActive([1, 2], 0)).toEqual([]);
  });
});
