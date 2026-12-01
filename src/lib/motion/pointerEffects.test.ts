import { describe, expect, it } from 'vitest';
import { clamp, edgeLight, sheenPosition, tiltAngles } from './pointerEffects';

const BOX = { left: 100, top: 100, width: 200, height: 100 };

describe('edgeLight', () => {
  it('is full strength with the pointer inside the box', () => {
    expect(edgeLight(BOX, 150, 130, 200)).toEqual({ x: 50, y: 30, strength: 1 });
  });
  it('fades with the distance to the nearest edge', () => {
    const near = edgeLight(BOX, 350, 150, 200).strength; // 50 px right of the box
    const far = edgeLight(BOX, 450, 150, 200).strength; // 150 px right of the box
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
  });
  it('is zero at or beyond the radius', () => {
    expect(edgeLight(BOX, 500, 150, 200).strength).toBe(0);
    expect(edgeLight(BOX, 900, 900, 200).strength).toBe(0);
  });
  it('measures diagonal distance from the nearest corner', () => {
    const corner = edgeLight(BOX, 330, 230, 200); // 30 px right and 30 px below the corner
    const straight = edgeLight(BOX, 330, 150, 200); // 30 px right only
    expect(corner.strength).toBeLessThan(straight.strength);
  });
  it('gives no light when the radius is not positive', () => {
    expect(edgeLight(BOX, 150, 130, 0).strength).toBe(0);
  });
});

describe('tiltAngles', () => {
  it('is flat at the centre', () => {
    expect(tiltAngles(BOX, 200, 150, 10)).toEqual({ rotateX: 0, rotateY: 0 });
  });
  it('reaches the maximum at the corners with the right signs', () => {
    expect(tiltAngles(BOX, 300, 100, 10)).toEqual({ rotateX: 10, rotateY: 10 }); // top-right
    expect(tiltAngles(BOX, 100, 200, 10)).toEqual({ rotateX: -10, rotateY: -10 }); // bottom-left
  });
  it('clamps a pointer outside the box', () => {
    expect(tiltAngles(BOX, 5000, -5000, 8)).toEqual({ rotateX: 8, rotateY: 8 });
  });
  it('is flat for an empty box', () => {
    expect(tiltAngles({ left: 0, top: 0, width: 0, height: 0 }, 5, 5, 10)).toEqual({ rotateX: 0, rotateY: 0 });
  });
});

describe('sheenPosition', () => {
  it('maps the pointer to percentages and clamps', () => {
    expect(sheenPosition(BOX, 200, 150)).toEqual({ x: 50, y: 50 });
    expect(sheenPosition(BOX, 0, 999)).toEqual({ x: 0, y: 100 });
  });
  it('centres an empty box', () => {
    expect(sheenPosition({ left: 0, top: 0, width: 0, height: 0 }, 1, 1)).toEqual({ x: 50, y: 50 });
  });
});

describe('clamp', () => {
  it('limits to the range', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
  });
});
