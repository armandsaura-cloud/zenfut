import { describe, expect, it } from 'vitest';
import { keepsCurrentRun, waitsForMainProcess } from './fatalWait';

describe('waiting for the default Fatal squads the main process is computing', () => {
  it('waits only when the page has no default squads and the main process is computing them', () => {
    expect(waitsForMainProcess(false, true)).toBe(true);
    expect(waitsForMainProcess(true, true)).toBe(false);
    expect(waitsForMainProcess(false, false)).toBe(false);
  });

  it('the same data keeps the running work, unless it was waiting and no longer has to', () => {
    expect(keepsCurrentRun(true, false, false)).toBe(true);
    expect(keepsCurrentRun(true, true, true)).toBe(true);
    // The squads arrived (or the main process gave up): start now.
    expect(keepsCurrentRun(true, true, false)).toBe(false);
    expect(keepsCurrentRun(false, false, false)).toBe(false);
  });
});
