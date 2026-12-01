import { describe, expect, it } from 'vitest';
import { MIN_HOLD_S, clunkShake, dollyScale, holdRemaining, pulseCycles, shutterLayout, shutterTimes, slatTileHeight, totalSeconds } from './shutterGeometry';

describe('shutterTimes', () => {
  it('holds 1.5 s on desktop and less on phones', () => {
    expect(shutterTimes(false).holdS).toBe(1.5);
    expect(shutterTimes(true).holdS).toBeLessThan(1.5);
  });
  it('keeps the whole run between 4 and 5.2 s on desktop', () => {
    const total = totalSeconds(shutterTimes(false));
    expect(total).toBeGreaterThanOrEqual(4);
    expect(total).toBeLessThanOrEqual(5.2);
  });
  it('lets the curtain land before the swap pause', () => {
    const t = shutterTimes(false);
    expect(t.dropAt + t.dropS + t.clunkS).toBeLessThanOrEqual(t.swapAt);
  });
});

describe('holdRemaining', () => {
  it('subtracts the mount wait but never goes under the minimum', () => {
    expect(holdRemaining(1.5, 0.2)).toBeCloseTo(1.3);
    expect(holdRemaining(1.5, 5)).toBe(MIN_HOLD_S);
    expect(holdRemaining(1.5, -1)).toBe(1.5);
  });
});

describe('dollyScale', () => {
  it('pushes the frame beyond every viewport edge', () => {
    const s = dollyScale(600, 430, { width: 1666, height: 970 });
    expect(600 * s).toBeGreaterThan(1666);
    expect(430 * s).toBeGreaterThan(970);
  });
  it('is driven by the tighter axis and survives bad sizes', () => {
    expect(dollyScale(100, 100, { width: 1000, height: 200 }, 1)).toBe(10);
    expect(dollyScale(0, 100, { width: 1000, height: 200 })).toBe(1);
  });
});

describe('clunkShake', () => {
  it('stays within the amplitude, decays and ends at rest', () => {
    const s = clunkShake(3, 6);
    expect(s).toHaveLength(6);
    expect(Math.max(...s.map((p) => Math.hypot(p.x, p.y)))).toBeLessThanOrEqual(3.01);
    expect(Math.abs(s[0].y)).toBeGreaterThan(Math.abs(s[4].y));
    expect(s[5]).toEqual({ x: 0, y: 0 });
  });
  it('alternates direction', () => {
    const s = clunkShake(2.5, 5);
    expect(Math.sign(s[0].y)).toBe(-Math.sign(s[1].y));
  });
});

describe('pulseCycles', () => {
  it('fits whole cycles in the time', () => {
    const c = pulseCycles(1.5, 0.75);
    expect(c).toHaveLength(2);
    expect(c.reduce((a, b) => a + b, 0)).toBeCloseTo(1.5);
  });
  it('is empty for nothing to fill', () => {
    expect(pulseCycles(0, 0.7)).toEqual([]);
    expect(pulseCycles(1, 0)).toEqual([]);
  });
});

describe('shutterLayout', () => {
  it('square card: contiguous pieces, logo centred, lock plate on the bottom edge', () => {
    const l = shutterLayout(750, 751);
    expect(l.upper.top).toBeGreaterThan(0);
    expect(l.fill.height).toBeCloseTo(l.upper.top);
    expect(l.gap.top).toBeCloseTo(l.upper.top + l.upper.height);
    expect(l.lower.top).toBeCloseTo(l.gap.top + l.gap.height);
    expect(l.lower.top + l.lower.height).toBeCloseTo(751);
    expect(Math.abs(l.ringY - 751 / 2)).toBeLessThan(1);
  });
  it('fits a whole number of tile repeats in the gap, within a few % of the natural size', () => {
    const l = shutterLayout(750, 751);
    expect(l.gap.height / l.gap.tile).toBeCloseTo(Math.round(l.gap.height / l.gap.tile));
    expect(l.gap.tile / slatTileHeight(750)).toBeGreaterThan(0.85);
    expect(l.gap.tile / slatTileHeight(750)).toBeLessThan(1.15);
  });
  it('short cards pack the picture to the bottom with no gap', () => {
    const l = shutterLayout(600, 300);
    expect(l.gap.height).toBe(0);
    expect(l.lower.top + l.lower.height).toBeCloseTo(300);
    expect(l.fill.height).toBe(0);
  });
  it('never scales the picture non-uniformly: one scale for every piece', () => {
    const l = shutterLayout(375, 500);
    expect(l.boxW / l.scale).toBeCloseTo(434);
  });
});
