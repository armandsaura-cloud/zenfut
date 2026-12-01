import { describe, expect, it, vi } from 'vitest';
import {
  cleanUserData, initUserData, initialUserValue, mergeWithLocalStorage, restoreUserValue, saveUserValue,
  type UserDataBridge, type UserDataSnapshot,
} from './userData';
import { parseStoredLtmRatings } from '../cards/ltmRatings';
import { BRAND } from '../../brand';

const K = {
  evoChoices: `${BRAND.storagePrefix}.evoChoices`,
  ltmRatings: `${BRAND.storagePrefix}.ltmRatings`,
  objectivesDone: `${BRAND.storagePrefix}.objectivesDone`,
};

const storage = (items: Record<string, string>) => ({ getItem: (k: string) => items[k] ?? null });

describe('migration from localStorage', () => {
  it('takes localStorage values only for keys the file does not have', () => {
    const { merged, migrated } = mergeWithLocalStorage(
      { evoChoices: [{ evoId: 1, cardId: 'x' }] },
      storage({ [K.evoChoices]: '[]', [K.ltmRatings]: '{"a":85}', [K.objectivesDone]: '{"27_1":[3]}' }),
    );
    expect(merged).toEqual({ evoChoices: [{ evoId: 1, cardId: 'x' }], ltmRatings: { a: 85 }, objectivesDone: { '27_1': [3] } });
    expect(migrated).toEqual(['ltmRatings', 'objectivesDone']);
  });

  it('an empty value in the file counts as saved (the user cleared it)', () => {
    const { merged, migrated } = mergeWithLocalStorage({ evoChoices: [] }, storage({ [K.evoChoices]: '[{"evoId":1,"cardId":"x"}]' }));
    expect(merged.evoChoices).toEqual([]);
    expect(migrated).toEqual([]);
  });

  it('ignores malformed or blocked localStorage and malformed file fields', () => {
    expect(mergeWithLocalStorage({}, storage({ [K.ltmRatings]: '[1]', [K.evoChoices]: 'x' })).merged).toEqual({});
    expect(mergeWithLocalStorage({}, { getItem: () => { throw new Error('denied'); } }).merged).toEqual({});
    expect(mergeWithLocalStorage({}, null).merged).toEqual({});
    expect(cleanUserData({ ltmRatings: 5, evoChoices: {}, junk: 1, objectivesDone: {}, missingCards: {} })).toEqual({ objectivesDone: {} });
    expect(cleanUserData({ missingCards: ['id1'] })).toEqual({ missingCards: ['id1'] });
  });
});

describe('startup load and saving through the bridge', () => {
  it('restores the file values, migrates the rest to the file and saves later changes', async () => {
    const saved: UserDataSnapshot[] = [];
    const bridge: UserDataBridge = {
      load: () => Promise.resolve({ ltmRatings: { a: 90, bad: 'x' } }),
      save: (p) => { saved.push(p); return Promise.resolve(true); },
    };
    await initUserData(bridge, storage({ [K.objectivesDone]: '{"27_1":[3]}' }));
    expect(initialUserValue('ltmRatings')).toEqual({ a: 90, bad: 'x' });
    expect(restoreUserValue('ltmRatings', parseStoredLtmRatings, () => ({}))).toEqual({ a: 90 }); // re-validated by the feature
    expect(saved).toEqual([{ objectivesDone: { '27_1': [3] } }]);
    saveUserValue('ltmRatings', { a: 91 });
    expect(saved[1]).toEqual({ ltmRatings: { a: 91 } });
    expect(initialUserValue('ltmRatings')).toEqual({ a: 91 });
  });

  it('works without a bridge: the feature reads localStorage', async () => {
    await initUserData(undefined, storage({}));
    expect(initialUserValue('evoChoices')).toBeUndefined();
    expect(restoreUserValue('evoChoices', () => ['from-parse'], () => ['from-storage'])).toEqual(['from-storage']);
    expect(() => saveUserValue('evoChoices', [])).not.toThrow();
  });

  it('never writes the localStorage copy into the file when load() fails or times out', async () => {
    const save = vi.fn(() => Promise.resolve(true));
    await initUserData({ load: () => Promise.reject(new Error('ipc')), save }, storage({ [K.ltmRatings]: '{"a":85}', [K.evoChoices]: '[]' }));
    expect(save).not.toHaveBeenCalled();
    expect(initialUserValue('ltmRatings')).toEqual({ a: 85 }); // still shown from localStorage

    vi.useFakeTimers();
    try {
      const slow: UserDataBridge = { load: () => new Promise(() => undefined), save };
      const starting = initUserData(slow, storage({ [K.ltmRatings]: '{"a":1}' }));
      await vi.advanceTimersByTimeAsync(5000);
      await starting;
      expect(save).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('still migrates when load() succeeds and reports the file empty', async () => {
    const save = vi.fn(() => Promise.resolve(true));
    await initUserData({ load: () => Promise.resolve({}), save }, storage({ [K.ltmRatings]: '{"a":85}' }));
    expect(save).toHaveBeenCalledWith({ ltmRatings: { a: 85 } });
  });

  it('a failing load falls back to localStorage', async () => {
    const bridge: UserDataBridge = { load: () => Promise.reject(new Error('ipc')), save: () => Promise.resolve(true) };
    await initUserData(bridge, storage({ [K.ltmRatings]: '{"a":85}' }));
    expect(initialUserValue('ltmRatings')).toEqual({ a: 85 });
  });
});
