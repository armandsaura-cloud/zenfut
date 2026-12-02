import { describe, expect, it } from 'vitest';
import { appliedMessage, nextThemeIndex } from './themeGrid';

describe('theme picker keyboard', () => {
  it('moves to the next / previous theme with the arrows and wraps around', () => {
    expect(nextThemeIndex('ArrowRight', 0, 15)).toBe(1);
    expect(nextThemeIndex('ArrowDown', 14, 15)).toBe(0);
    expect(nextThemeIndex('ArrowLeft', 0, 15)).toBe(14);
    expect(nextThemeIndex('ArrowUp', 5, 15)).toBe(4);
  });

  it('jumps to the ends with Home / End and ignores other keys', () => {
    expect(nextThemeIndex('Home', 7, 15)).toBe(0);
    expect(nextThemeIndex('End', 7, 15)).toBe(14);
    expect(nextThemeIndex('Enter', 7, 15)).toBeNull();
    expect(nextThemeIndex('a', 7, 15)).toBeNull();
    expect(nextThemeIndex('ArrowRight', 0, 0)).toBeNull();
  });
});

describe('theme applied message', () => {
  it('says whether the choice was saved', () => {
    expect(appliedMessage('Volcanic', true)).toBe('Tema «Volcanic» aplicado.');
    expect(appliedMessage('Volcanic', false)).toMatch(/no se pudo guardar/);
  });
});
