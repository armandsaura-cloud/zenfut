import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Formation } from '../../data/types';
import { CARD_WIDTH_FRACTION, cardWidthFraction, MIN_CARD_SPACING, slotCoordinates, type PitchPoint } from './formationLayout';

const formations: Formation[] = JSON.parse(
  readFileSync(resolve(__dirname, '../../../data/formations.json'), 'utf-8'),
) as Formation[];
const byName = (name: string): Formation => formations.find((f) => f.name === name)!;

const distinct = (points: PitchPoint[]) => new Set(points.map((p) => `${p.x.toFixed(3)}:${p.y.toFixed(3)}`)).size;
const inBounds = (points: PitchPoint[]) => points.every((p) => p.x > 0.05 && p.x < 0.95 && p.y > 0.05 && p.y < 0.95);
/** True when two cards sit closer than 0.08 in both axes (they would cover each other). */
const collide = (a: PitchPoint, b: PitchPoint) => Math.abs(a.x - b.x) < 0.08 && Math.abs(a.y - b.y) < 0.08;
const hasCollision = (points: PitchPoint[]) =>
  points.some((a, i) => points.some((b, j) => j > i && collide(a, b)));

describe('slotCoordinates', () => {
  it.each(['4-3-3', '3-5-2', '5-2-1-2'])('%s gives 11 distinct, in-bounds, non-overlapping points', (name) => {
    const points = slotCoordinates(byName(name).slots);
    expect(points).toHaveLength(11);
    expect(distinct(points)).toBe(11);
    expect(inBounds(points)).toBe(true);
    expect(hasCollision(points)).toBe(false);
  });

  it('places the goalkeeper lowest and the full-backs on opposite touchlines', () => {
    const f = byName('4-3-3');
    const points = slotCoordinates(f.slots);
    const gk = points[f.slots.indexOf('GK')];
    expect(points.every((p) => p.y <= gk.y)).toBe(true);
    expect(gk.x).toBeCloseTo(0.5);
    expect(gk.y).toBeCloseTo(0.88);
    const lb = points[f.slots.indexOf('LB')];
    const rb = points[f.slots.indexOf('RB')];
    expect(lb.x).toBeCloseTo(0.12);
    expect(rb.x).toBeCloseTo(0.88);
    expect(lb.x).toBeLessThan(rb.x);
  });

  it('spreads the centre-backs evenly between the full-backs', () => {
    const f = byName('4-4-2');
    const points = slotCoordinates(f.slots);
    const cbs = points.filter((_, i) => f.slots[i] === 'CB').map((p) => p.x).sort((a, b) => a - b);
    expect(cbs[0]).toBeCloseTo(0.12 + (0.88 - 0.12) / 3);
    expect(cbs[1]).toBeCloseTo(0.12 + (2 * (0.88 - 0.12)) / 3);
  });

  it('keeps wingers slightly lower than the striker and wide', () => {
    const f = byName('4-3-3');
    const points = slotCoordinates(f.slots);
    const st = points[f.slots.indexOf('ST')];
    const lw = points[f.slots.indexOf('LW')];
    const rw = points[f.slots.indexOf('RW')];
    expect(lw.y).toBeGreaterThan(st.y);
    expect(lw.x).toBeCloseTo(0.16);
    expect(rw.x).toBeCloseTo(0.84);
    expect(st.x).toBeCloseTo(0.5);
  });

  it('keeps the output aligned with the input slot order', () => {
    const points = slotCoordinates(['GK', 'ST']);
    expect(points[0].y).toBeGreaterThan(points[1].y);
  });

  it('works for every formation in the data: distinct, in bounds, spaced within a row', () => {
    expect(formations).toHaveLength(30);
    expect(formations.some((f) => f.name === "4-3-3 (5)")).toBe(false); // no longer in the game
    for (const f of formations) {
      const points = slotCoordinates(f.slots);
      expect(points, f.name).toHaveLength(f.slots.length);
      expect(distinct(points), f.name).toBe(f.slots.length);
      expect(inBounds(points), f.name).toBe(true);
      expect(hasCollision(points), f.name).toBe(false);
      for (const [i, a] of points.entries()) {
        for (const b of points.slice(i + 1)) {
          if (Math.abs(a.y - b.y) < 0.05) expect(Math.abs(a.x - b.x), f.name).toBeGreaterThanOrEqual(MIN_CARD_SPACING - 1e-9);
        }
      }
    }
  });

  it('shrinks the cards only when six rows share the pitch', () => {
    expect(cardWidthFraction(byName('4-4-2').slots)).toBe(CARD_WIDTH_FRACTION);
    expect(cardWidthFraction(byName('3-5-2').slots)).toBeLessThan(CARD_WIDTH_FRACTION);
    for (const f of formations) expect(cardWidthFraction(f.slots), f.name).toBeLessThanOrEqual(MIN_CARD_SPACING);
  });

  it('falls back to the midfield row for unknown positions', () => {
    const [p] = slotCoordinates(['XX']);
    expect(p.y).toBeCloseTo(0.47);
    expect(p.x).toBeCloseTo(0.5);
  });
});
