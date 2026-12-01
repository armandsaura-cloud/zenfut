import { describe, expect, it } from 'vitest';
import { pressPoint } from './pressMotion';

describe('pressPoint', () => {
  it('measures the press from the top-left corner of the button', () => {
    expect(pressPoint({ left: 100, top: 40 }, 130, 52)).toEqual({ x: 30, y: 12 });
  });
  it('rounds to whole pixels', () => {
    expect(pressPoint({ left: 10.4, top: 20.6 }, 15, 25)).toEqual({ x: 5, y: 4 });
  });
});
