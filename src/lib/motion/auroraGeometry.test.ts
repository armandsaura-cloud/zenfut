import { describe, expect, it } from 'vitest';
import {
  ARRIVAL_TTL_MS, createAuroraState, isCompactViewport, isUsableBox, liftPlan, liftScale, MAX_BUSY_MS, viewportBox, type Box,
} from './auroraGeometry';

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });

describe('isUsableBox', () => {
  it('rejects empty, tiny and non-finite boxes', () => {
    expect(isUsableBox(null)).toBe(false);
    expect(isUsableBox(box(0, 0, 0, 10))).toBe(false);
    expect(isUsableBox(box(Number.NaN, 0, 10, 10))).toBe(false);
    expect(isUsableBox(box(0, 0, 10, 10))).toBe(true);
  });
});

describe('viewportBox', () => {
  it('is the window below the title bar', () => {
    expect(viewportBox(1400, 860, 38)).toEqual(box(0, 38, 1400, 822));
  });
});

describe('liftScale', () => {
  const vp = viewportBox(1400, 860, 38);
  it('fits ~70% of the viewport for a card', () => {
    expect(liftScale(box(300, 200, 720, 480), vp)).toBeCloseTo(1.199, 2);
  });
  it('does not balloon a small card (max 1.6)', () => {
    expect(liftScale(box(10, 10, 100, 80), vp)).toBe(1.6);
  });
  it('keeps a card that nearly fills the viewport inside it', () => {
    expect(liftScale(box(0, 38, 1300, 800), vp)).toBe(1);
  });
  it('never shrinks, even for a card bigger than the viewport', () => {
    expect(liftScale(box(0, 0, 3000, 2000), vp)).toBe(1);
  });
  it('clamps on a small viewport', () => {
    const small = viewportBox(500, 400, 38);
    const s = liftScale(box(20, 60, 300, 200), small);
    expect(300 * s).toBeLessThanOrEqual(500 * 0.94 + 1e-6);
    expect(200 * s).toBeLessThanOrEqual(362 * 0.94 + 1e-6);
  });
});

describe('compact (phone) lift', () => {
  const phone = viewportBox(375, 812, 0);
  it('shrinks a tall tile so it stays within ~88% of the width and ~60% of the height', () => {
    const tile = box(16, 200, 343, 720);
    const s = liftScale(tile, phone, true);
    expect(s).toBeLessThan(1);
    expect(343 * s).toBeLessThanOrEqual(375 * 0.88 + 1e-6);
    expect(720 * s).toBeLessThanOrEqual(812 * 0.6 + 1e-6);
  });
  it('keeps the aspect: a single uniform scale', () => {
    expect(liftPlan(box(16, 200, 343, 720), phone, true).scale).toBeCloseTo(liftScale(box(16, 200, 343, 720), phone, true), 5);
  });
  it('only grows a small tile a little', () => {
    const s = liftScale(box(10, 10, 120, 160), phone, true);
    expect(s).toBeGreaterThanOrEqual(1);
    expect(s).toBeLessThanOrEqual(1.25);
    expect(160 * s).toBeLessThanOrEqual(812 * 0.6 + 1e-6);
  });
  it('never collapses below a legible minimum', () => {
    expect(liftScale(box(0, 0, 340, 5000), phone, true)).toBeGreaterThanOrEqual(0.35);
  });
  it('does not change the desktop plan', () => {
    const vp = viewportBox(1400, 860, 38);
    expect(liftScale(box(300, 200, 720, 480), vp, false)).toBe(liftScale(box(300, 200, 720, 480), vp));
  });
});

describe('isCompactViewport', () => {
  it('is true for narrow windows or coarse pointers, false for wide fine-pointer ones', () => {
    expect(isCompactViewport(375, false)).toBe(true);
    expect(isCompactViewport(900, false)).toBe(true);
    expect(isCompactViewport(1280, true)).toBe(true);
    expect(isCompactViewport(1280, false)).toBe(false);
  });
});

describe('liftPlan', () => {
  const vp = viewportBox(1400, 860, 38);
  it('moves the card centre to the viewport centre and tilts', () => {
    const from = box(100, 100, 400, 300);
    const plan = liftPlan(from, vp);
    expect(from.left + from.width / 2 + plan.dx).toBeCloseTo(700, 2);
    expect(from.top + from.height / 2 + plan.dy).toBeCloseTo(449, 2);
    expect(plan.tilt).toBe(true);
  });
});

describe('createAuroraState', () => {
  it('lets only one run go at a time and frees it on end', () => {
    const state = createAuroraState(() => 0);
    expect(state.tryBegin()).toBe(true);
    expect(state.tryBegin()).toBe(false);
    state.end();
    expect(state.tryBegin()).toBe(true);
  });
  it('stops blocking after a run that never ended', () => {
    let t = 0;
    const state = createAuroraState(() => t);
    state.tryBegin();
    t = MAX_BUSY_MS + 1;
    expect(state.isBusy()).toBe(false);
    expect(state.tryBegin()).toBe(true);
  });
  it('keeps the arrival flag only for a short time and until cleared', () => {
    let t = 1000;
    const state = createAuroraState(() => t);
    expect(state.arrivalActive()).toBe(false);
    state.markArrival();
    t += ARRIVAL_TTL_MS - 1;
    expect(state.arrivalActive()).toBe(true);
    t += 2;
    expect(state.arrivalActive()).toBe(false);
    state.markArrival();
    state.clearArrival();
    expect(state.arrivalActive()).toBe(false);
  });
});
