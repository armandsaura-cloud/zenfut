import { NO_CAP } from './fatalText';

/** Geometry of the game's Fatal menu button (original art 1103x448): where the 7 round slots sit. */
const ART_W = 1103;
const ART_H = 448;
const FIRST_X = 122;
const STEP_X = 143.5;
const CENTER_Y = 271;
const DIAMETER = 126;
/** Slots of the game's button. */
export const PANEL_SLOTS = 7;

export interface SlotBox { left: number; centerY: number; size: number; height: number }

/** Centre (as % of the panel box) and diameter (% of its width) of slot `i`. */
export function slotBox(i: number): SlotBox {
  return { left: ((FIRST_X + STEP_X * i) / ART_W) * 100, centerY: (CENTER_Y / ART_H) * 100, size: (DIAMETER / ART_W) * 100, height: (DIAMETER / ART_H) * 100 };
}

/** Accessible name of a slot. */
export const slotLabel = (cap: number): string => (cap >= NO_CAP ? 'Sin tope de media' : `Media máx. ${cap}`);
/** Text shown if the numeral image fails to load. */
export const slotFallbackText = (cap: number): string => (cap >= NO_CAP ? 'Sin tope' : String(cap));

export type Direction = 'left' | 'right';
/** Side the stage content comes from: moving to a circle on the right makes the tile enter from the right. */
export const travelDirection = (from: number | null, to: number): Direction => (from !== null && to < from ? 'left' : 'right');

/** Next index for an arrow / Home / End key inside a row of `count` slots (null = key not handled). */
export function keyTarget(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') return Math.min(count - 1, index + 1);
  if (key === 'ArrowLeft' || key === 'ArrowUp') return Math.max(0, index - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

const memory = new Map<string, number>();
export const selectionKey = (scope: string, mode: string, week: string | number): string => `${scope}:${mode}:${week}`;
/** Last circle chosen for this page+mode+week (survives the grid unmounting while the detail is open). */
export const getSelection = (key: string): number | null => memory.get(key) ?? null;
export function setSelection(key: string, index: number | null): void {
  if (index === null) memory.delete(key);
  else memory.set(key, index);
}
