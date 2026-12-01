/** Pure maths behind the pointer effects (border light, card tilt). No DOM access, so it is unit tested. */

export interface Box { left: number; top: number; width: number; height: number }

export interface EdgeLight {
  /** Pointer position inside the box, in px (may be outside [0, size] when the pointer is away). */
  x: number;
  y: number;
  /** 0 (too far, no light) to 1 (pointer over the box). */
  strength: number;
}

export interface TiltAngles { rotateX: number; rotateY: number }

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * How much a gold light at (px, py) reaches the border of `box`: full strength while the pointer is over the box,
 * fading with the distance to its nearest edge until `radius`, where it is gone. Neighbour tiles glow a little.
 */
export function edgeLight(box: Box, px: number, py: number, radius: number): EdgeLight {
  const x = px - box.left;
  const y = py - box.top;
  const dx = Math.max(0, -x, x - box.width);
  const dy = Math.max(0, -y, y - box.height);
  const dist = Math.hypot(dx, dy);
  const fade = radius > 0 ? clamp(1 - dist / radius, 0, 1) : 0;
  // Squared fade: the light drops quickly near the pointer and lingers softly further out.
  const strength = Math.round(fade * fade * 100) / 100;
  return { x: Math.round(x), y: Math.round(y), strength };
}

/** Card tilt for a pointer at (px, py): degrees around each axis, clamped to ±maxDeg (0 at the centre). */
export function tiltAngles(box: Box, px: number, py: number, maxDeg: number): TiltAngles {
  if (box.width <= 0 || box.height <= 0) return { rotateX: 0, rotateY: 0 };
  const nx = clamp((px - box.left) / box.width - 0.5, -0.5, 0.5);
  const ny = clamp((py - box.top) / box.height - 0.5, -0.5, 0.5);
  // `+ 0` turns a -0 into 0.
  return { rotateX: clamp(-ny * 2 * maxDeg, -maxDeg, maxDeg) + 0, rotateY: clamp(nx * 2 * maxDeg, -maxDeg, maxDeg) + 0 };
}

/** Pointer position inside the box as percentages (0–100), for the moving sheen. */
export function sheenPosition(box: Box, px: number, py: number): { x: number; y: number } {
  if (box.width <= 0 || box.height <= 0) return { x: 50, y: 50 };
  return {
    x: Math.round(clamp(((px - box.left) / box.width) * 100, 0, 100)),
    y: Math.round(clamp(((py - box.top) / box.height) * 100, 0, 100)),
  };
}
