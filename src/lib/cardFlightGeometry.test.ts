import { describe, expect, it } from 'vitest';
import {
  CARD_ASPECT, MAX_BUSY_MS, SHAKE, cardShapedBox, createFlightGuard, flightPlan, flightTimes, impactAt, isLandable, liftScale,
  ringCycles, spinPlan, totalSeconds, wobble,
} from './cardFlightGeometry';

const VIEW = { left: 0, top: 40, width: 1666, height: 930 };
const DEST = { left: 300, top: 200, width: 300, height: 368 };

describe('flightTimes', () => {
  it('lasts about 2.1 s on desktop and about 1.6 s on a phone', () => {
    expect(totalSeconds(flightTimes(1666))).toBeCloseTo(2.13, 2);
    expect(totalSeconds(flightTimes(375))).toBeGreaterThan(1.5);
    expect(totalSeconds(flightTimes(375))).toBeLessThan(1.8);
  });
  it('impact is the end of lift + tornado + slam', () => {
    const t = flightTimes(1200);
    expect(impactAt(t)).toBeCloseTo(t.lift + t.tornado + t.slam, 6);
  });
});

describe('spinPlan', () => {
  for (const width of [1666, 375]) {
    const t = flightTimes(width);
    const s = spinPlan(t);
    it(`ends on a whole number of turns (${width}px)`, () => {
      expect(s.totalDeg % 360).toBe(0);
      expect(s.tornadoTurns + (s.peak * t.slam) / 2).toBeCloseTo(t.turns, 6);
    });
    it(`accelerates monotonically from slow to fast (${width}px)`, () => {
      expect(s.ease(0)).toBe(0);
      expect(s.ease(1)).toBeCloseTo(1, 9);
      let prev = 0;
      let prevStep = 0;
      for (let i = 1; i <= 20; i++) {
        const v = s.ease(i / 20);
        const step = v - prev;
        expect(step).toBeGreaterThan(prevStep);
        prev = v;
        prevStep = step;
      }
      expect(s.peak).toBeGreaterThan(5);
      expect(s.peak).toBeLessThan(6.5);
    });
  }
  it('starts at the slow speed (initial derivative)', () => {
    const t = flightTimes(1666);
    const s = spinPlan(t);
    const h = 1e-6;
    expect((s.ease(h) * s.tornadoTurns) / (h * t.tornado)).toBeCloseTo(0.6, 3);
  });
});

describe('liftScale / flightPlan', () => {
  it('keeps the sheet size when there is room, and caps at 42% of the height', () => {
    expect(liftScale(DEST, VIEW)).toBe(1);
    expect(liftScale(DEST, { ...VIEW, height: 600 })).toBeCloseTo((0.42 * 600) / 368, 2);
  });
  it('limits to 70% of a narrow viewport', () => {
    expect(liftScale(DEST, { left: 0, top: 0, width: 300, height: 812 })).toBeCloseTo(0.7, 2);
  });
  it('builds relative FLIP points around the sheet card', () => {
    const from = { left: 100, top: 100, width: 150, height: 184 };
    const plan = flightPlan(from, DEST, VIEW);
    expect(plan.landable).toBe(true);
    expect(plan.end).toEqual({ x: 0, y: 0, scale: 1 });
    expect(plan.start.scale).toBeCloseTo(0.5, 3);
    expect(plan.start.x).toBeCloseTo(175 - 450, 3);
    expect(plan.hold.x).toBeCloseTo(833 - 450, 3);
    expect(plan.hold.y).toBeCloseTo(505 - 384, 3);
    expect(plan.peakScale).toBeGreaterThanOrEqual(plan.hold.scale);
    expect(plan.peakScale).toBeLessThanOrEqual(1.1);
  });
  it('does not land on a card that is mostly off screen', () => {
    const off = { ...DEST, top: 900 };
    expect(isLandable(off, VIEW)).toBe(false);
    const plan = flightPlan({ left: 0, top: 0, width: 100, height: 120 }, off, VIEW);
    expect(plan.landable).toBe(false);
    expect(plan.end).toEqual({ ...plan.hold });
  });
  it('rejects unusable boxes', () => {
    expect(isLandable(null, VIEW)).toBe(false);
    expect(isLandable({ left: 0, top: 0, width: 0, height: 10 }, VIEW)).toBe(false);
  });
});

describe('helpers', () => {
  it('cardShapedBox is centred on the thumbnail with card proportions', () => {
    const b = cardShapedBox({ left: 10, top: 20, width: 40, height: 40 }, 46);
    expect(b.left + b.width / 2).toBeCloseTo(30, 6);
    expect(b.top + b.height / 2).toBeCloseTo(40, 6);
    expect(b.width / b.height).toBeCloseTo(CARD_ASPECT, 6);
  });
  it('ringCycles gets shorter and covers the phase', () => {
    const c = ringCycles(1, 0.5, 0.78);
    expect(c.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(1);
    expect(c[1]).toBeLessThan(c[0]);
    expect(Math.min(...ringCycles(10, 0.5, 0.5))).toBeGreaterThanOrEqual(0.1);
  });
  it('wobble is zero at both ends and grows in amplitude', () => {
    expect(wobble(0, 2.5, 3, 7)).toBe(0);
    expect(Math.abs(wobble(1, 2, 3, 7))).toBeLessThan(1e-9);
    expect(Math.abs(wobble(0.125, 2, 3, 7))).toBeGreaterThan(3);
  });
  it('shake ends at rest and never exceeds 3 px', () => {
    expect(SHAKE[SHAKE.length - 1]).toEqual([0, 0]);
    expect(Math.max(...SHAKE.flat().map(Math.abs))).toBeLessThanOrEqual(3);
  });
});

describe('createFlightGuard', () => {
  it('allows one flight at a time and frees on end', () => {
    const g = createFlightGuard(() => 0);
    expect(g.tryBegin()).toBe(true);
    expect(g.tryBegin()).toBe(false);
    g.end();
    expect(g.tryBegin()).toBe(true);
  });
  it('stops blocking a flight that never ended', () => {
    let now = 0;
    const g = createFlightGuard(() => now);
    g.tryBegin();
    now = MAX_BUSY_MS + 1;
    expect(g.isBusy()).toBe(false);
    expect(g.tryBegin()).toBe(true);
  });
});
