import { beforeEach, describe, expect, it } from 'vitest';
import { getSelection, keyTarget, selectionKey, setSelection, slotBox, slotFallbackText, slotLabel, travelDirection } from './fatalPanelLayout';

describe('slotBox', () => {
  it('places slot 0 and 6 from the art geometry', () => {
    const a = slotBox(0);
    expect(a.left).toBeCloseTo((122 / 1103) * 100, 5);
    expect(a.centerY).toBeCloseTo((271 / 448) * 100, 5);
    expect(a.size).toBeCloseTo((126 / 1103) * 100, 5);
    expect(a.height).toBeCloseTo((126 / 448) * 100, 5);
    expect(slotBox(6).left).toBeCloseTo(((122 + 143.5 * 6) / 1103) * 100, 5);
  });
});

describe('labels', () => {
  it('names capped and uncapped slots', () => {
    expect(slotLabel(70)).toBe('Media máx. 70');
    expect(slotLabel(99)).toBe('Sin tope de media');
    expect(slotFallbackText(99)).toBe('Sin tope');
    expect(slotFallbackText(88)).toBe('88');
  });
});

describe('travelDirection', () => {
  it('enters from the side of travel', () => {
    expect(travelDirection(null, 3)).toBe('right');
    expect(travelDirection(2, 5)).toBe('right');
    expect(travelDirection(5, 2)).toBe('left');
  });
});

describe('keyTarget', () => {
  it('moves within bounds and ignores other keys', () => {
    expect(keyTarget('ArrowRight', 6, 7)).toBe(6);
    expect(keyTarget('ArrowLeft', 0, 7)).toBe(0);
    expect(keyTarget('ArrowRight', 2, 7)).toBe(3);
    expect(keyTarget('Home', 4, 7)).toBe(0);
    expect(keyTarget('End', 4, 7)).toBe(6);
    expect(keyTarget('a', 1, 7)).toBeNull();
  });
});

describe('selection memory', () => {
  beforeEach(() => setSelection('t', null));
  it('remembers per key and clears', () => {
    const k = selectionKey('best', 'sim', 12);
    expect(k).toBe('best:sim:12');
    expect(getSelection(k)).toBeNull();
    setSelection(k, 3);
    expect(getSelection(k)).toBe(3);
    expect(getSelection(selectionKey('fatal', 'sim', 12))).toBeNull();
    setSelection(k, null);
    expect(getSelection(k)).toBeNull();
  });
});
