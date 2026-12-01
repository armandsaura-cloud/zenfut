import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

interface KeyInput { type: string; key: string; code?: string; control?: boolean; meta?: boolean; alt?: boolean }
interface ZoomModule {
  nextZoomPercent(current: number, direction: 'in' | 'out'): number;
  zoomKeyAction(input: KeyInput): 'in' | 'out' | 'reset' | null;
}
const { nextZoomPercent, zoomKeyAction } = createRequire(import.meta.url)('../../../electron/zoom.cjs') as ZoomModule;

describe('nextZoomPercent', () => {
  it('moves in steps of 10 %', () => {
    expect(nextZoomPercent(100, 'in')).toBe(110);
    expect(nextZoomPercent(100, 'out')).toBe(90);
  });
  it('snaps off-grid values to the grid', () => {
    expect(nextZoomPercent(105, 'in')).toBe(110);
    expect(nextZoomPercent(105, 'out')).toBe(100);
    expect(nextZoomPercent(119.99999, 'in')).toBe(130);
  });
  it('stays between 50 % and 200 %', () => {
    expect(nextZoomPercent(200, 'in')).toBe(200);
    expect(nextZoomPercent(50, 'out')).toBe(50);
    expect(nextZoomPercent(10, 'in')).toBe(50);
  });
  it('falls back to 100 % for a bad value', () => {
    expect(nextZoomPercent(Number.NaN, 'in')).toBe(110);
  });
});

describe('zoomKeyAction', () => {
  const press = (key: string, extra: Partial<KeyInput> = {}): KeyInput => ({ type: 'keyDown', key, control: true, ...extra });
  it('maps Ctrl + plus / minus / 0', () => {
    expect(zoomKeyAction(press('+'))).toBe('in');
    expect(zoomKeyAction(press('='))).toBe('in');
    expect(zoomKeyAction(press('-'))).toBe('out');
    expect(zoomKeyAction(press('0'))).toBe('reset');
  });
  it('accepts the numpad keys', () => {
    expect(zoomKeyAction(press('+', { code: 'NumpadAdd' }))).toBe('in');
    expect(zoomKeyAction(press('-', { code: 'NumpadSubtract' }))).toBe('out');
    expect(zoomKeyAction(press('0', { code: 'Numpad0' }))).toBe('reset');
  });
  it('ignores keys without Ctrl, key releases and Alt combos', () => {
    expect(zoomKeyAction({ type: 'keyDown', key: '+' })).toBeNull();
    expect(zoomKeyAction(press('+', { type: 'keyUp' }))).toBeNull();
    expect(zoomKeyAction(press('+', { alt: true }))).toBeNull();
    expect(zoomKeyAction(press('a'))).toBeNull();
  });
});
