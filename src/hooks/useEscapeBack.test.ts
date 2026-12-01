import { describe, expect, it } from 'vitest';
import { escapeStep } from './useEscapeBack';

describe('escapeStep', () => {
  it('leaves at once when nothing would be lost', () => {
    expect(escapeStep(false, false)).toBe('back');
  });

  it('asks first when the detail has unsaved work', () => {
    expect(escapeStep(true, false)).toBe('ask');
  });

  it('leaves on the second Escape once the user was asked', () => {
    expect(escapeStep(true, true)).toBe('back');
  });
});
