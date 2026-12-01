import { describe, expect, it } from 'vitest';
import {
  MAX_CLOCK_SKEW_MS, codeFromHash, emptyDoc, formatSyncCode, generateSyncCode, mergeSyncDocs, normalizeSyncCode, parseSyncDoc,
  MAX_BODY_BYTES, MAX_MISSING_CARDS, reconcile, SYNC_KEYS, syncLink, type SyncDoc,
} from './syncDoc';
import { BRAND } from '../../brand';

const doc = (items: SyncDoc['items']): SyncDoc => ({ version: 1, items });
const ltm = (value: Record<string, number>, updatedAt: number) => ({ value, updatedAt });

describe('parseSyncDoc', () => {
  it('accepts a well-formed document', () => {
    const raw = { version: 1, items: { ltmRatings: ltm({ a: 85 }, 5), evoChoices: { value: [{ evoId: 1, cardId: 'x' }], updatedAt: 7 }, objectivesDone: { value: { '27_1': [3] }, updatedAt: 0 } } };
    expect(parseSyncDoc(raw)).toEqual({ ok: true, doc: raw });
  });

  it.each([
    ['not an object', 5], ['array', []], ['extra top-level key', { version: 1, items: {}, x: 1 }], ['wrong version', { version: 2, items: {} }],
    ['items not an object', { version: 1, items: [] }], ['unknown item', { version: 1, items: { other: ltm({}, 1) } }],
    ['extra item key', { version: 1, items: { ltmRatings: { value: {}, updatedAt: 1, x: 1 } } }],
    ['missing value', { version: 1, items: { ltmRatings: { updatedAt: 1 } } }],
    ['negative stamp', { version: 1, items: { ltmRatings: ltm({}, -1) } }],
    ['fractional stamp', { version: 1, items: { ltmRatings: ltm({}, 1.5) } }],
    ['string stamp', { version: 1, items: { ltmRatings: { value: {}, updatedAt: '1' } } }],
    ['ltm value not numbers', { version: 1, items: { ltmRatings: ltm({ a: 'x' as unknown as number }, 1) } }],
    ['evo choice without card', { version: 1, items: { evoChoices: { value: [{ evoId: 1 }], updatedAt: 1 } } }],
    ['objectives with non-integers', { version: 1, items: { objectivesDone: { value: { g: [1.5] }, updatedAt: 1 } } }],
  ])('refuses %s', (_name, raw) => {
    expect(parseSyncDoc(raw).ok).toBe(false);
  });

  it('refuses timestamps far in the future only when a clock is given', () => {
    const raw = { version: 1, items: { ltmRatings: ltm({}, 1_000_000 + MAX_CLOCK_SKEW_MS + 1) } };
    expect(parseSyncDoc(raw).ok).toBe(true);
    expect(parseSyncDoc(raw, { now: 1_000_000 })).toEqual({ ok: false, reason: 'future_timestamp:ltmRatings' });
    expect(parseSyncDoc(raw, { now: 1_000_001 }).ok).toBe(true);
  });
});

describe('mergeSyncDocs (server side)', () => {
  it('keeps the strictly newer item per key and the base on a tie', () => {
    const base = doc({ ltmRatings: ltm({ a: 80 }, 10), objectivesDone: { value: {}, updatedAt: 5 } });
    const incoming = doc({ ltmRatings: ltm({ a: 90 }, 10), objectivesDone: { value: { g: [1] }, updatedAt: 6 }, evoChoices: { value: [], updatedAt: 1 } });
    expect(mergeSyncDocs(base, incoming).items).toEqual({
      ltmRatings: ltm({ a: 80 }, 10), objectivesDone: { value: { g: [1] }, updatedAt: 6 }, evoChoices: { value: [], updatedAt: 1 },
    });
    expect(mergeSyncDocs(emptyDoc(), emptyDoc())).toEqual(emptyDoc());
  });
});

describe('reconcile (device side)', () => {
  it('takes data from whichever side has it when the other is empty', () => {
    const mine = { ltmRatings: ltm({ a: 85 }, 0) };
    expect(reconcile(mine, {})).toEqual({ pull: {}, push: mine });
    expect(reconcile({}, mine)).toEqual({ pull: mine, push: {} });
  });

  it('newer wins per item, independently', () => {
    const local = { ltmRatings: ltm({ a: 85 }, 20), objectivesDone: { value: {}, updatedAt: 3 } };
    const remote = { ltmRatings: ltm({ a: 80 }, 10), objectivesDone: { value: { g: [1] }, updatedAt: 9 } };
    const { pull, push } = reconcile(local, remote);
    expect(Object.keys(push)).toEqual(['ltmRatings']);
    expect(Object.keys(pull)).toEqual(['objectivesDone']);
  });

  it('a value without stamp (0) is older than any stamped remote value', () => {
    const { pull, push } = reconcile({ ltmRatings: ltm({ a: 85 }, 0) }, { ltmRatings: ltm({ a: 70 }, 1) });
    expect(Object.keys(pull)).toEqual(['ltmRatings']);
    expect(push).toEqual({});
  });

  it('on an exact tie the server copy wins when the values differ, and nothing moves when they are equal', () => {
    expect(Object.keys(reconcile({ ltmRatings: ltm({ a: 1 }, 5) }, { ltmRatings: ltm({ a: 2 }, 5) }).pull)).toEqual(['ltmRatings']);
    expect(reconcile({ ltmRatings: ltm({ a: 1 }, 5) }, { ltmRatings: ltm({ a: 1 }, 5) })).toEqual({ pull: {}, push: {} });
  });
});

describe('sync code', () => {
  it('generates 26 base32 characters from 128 random bits', () => {
    const code = generateSyncCode((b) => b.fill(255));
    expect(code).toMatch(/^[A-Z2-7]{26}$/);
    expect(generateSyncCode()).not.toBe(generateSyncCode());
    expect(generateSyncCode((b) => b.fill(0))).toBe('A'.repeat(26));
  });

  it('normalizes what people type and rejects the rest', () => {
    const code = generateSyncCode();
    expect(normalizeSyncCode(formatSyncCode(code).toLowerCase())).toBe(code);
    expect(normalizeSyncCode(` ${code.slice(0, 13)} ${code.slice(13)} `)).toBe(code);
    expect(normalizeSyncCode(code.slice(1))).toBeNull();
    expect(normalizeSyncCode(`${code.slice(0, 25)}1`)).toBeNull();
  });

  it('builds and reads the private link', () => {
    const code = generateSyncCode();
    const link = syncLink(BRAND.siteUrl, code);
    expect(link).toBe(`${BRAND.siteUrl}#sync=${code}`);
    expect(codeFromHash(new URL(link).hash)).toBe(code);
    expect(codeFromHash('#sync=short')).toBeNull();
    expect(codeFromHash('')).toBeNull();
  });
});

describe('missingCards in the sync document', () => {
  const missing = (value: unknown, updatedAt: number) => ({ value, updatedAt });

  it('accepts a list of ids, and old documents without the key still parse', () => {
    const raw = { version: 1, items: { missingCards: missing(['id1', 'id2'], 9) } };
    expect(parseSyncDoc(raw)).toEqual({ ok: true, doc: raw });
    expect(parseSyncDoc({ version: 1, items: { ltmRatings: ltm({ a: 85 }, 5) } }).ok).toBe(true);
    expect(SYNC_KEYS).toContain('missingCards');
  });

  it.each([
    ['an object', {}], ['numbers', [1, 2]], ['empty ids', ['']], ['a huge id', ['x'.repeat(65)]],
    ['too many ids', Array.from({ length: MAX_MISSING_CARDS + 1 }, (_, i) => `id${i}`)],
  ])('refuses %s', (_name, value) => {
    expect(parseSyncDoc({ version: 1, items: { missingCards: missing(value, 1) } }).ok).toBe(false);
  });

  it('the newest copy wins per key', () => {
    const merged = mergeSyncDocs(doc({ missingCards: missing(['a'], 5) }), doc({ missingCards: missing(['a', 'b'], 6) }));
    expect(merged.items.missingCards).toEqual(missing(['a', 'b'], 6));
    expect(mergeSyncDocs(doc({ missingCards: missing(['a'], 7) }), doc({ missingCards: missing([], 6) })).items.missingCards?.value).toEqual(['a']);
    const { pull, push } = reconcile({ missingCards: missing(['a'], 3) }, { ltmRatings: ltm({}, 1) });
    expect(Object.keys(pull)).toEqual(['ltmRatings']);
    expect(Object.keys(push)).toEqual(['missingCards']);
  });

  it('the biggest allowed list fits in the request body limit', () => {
    const ids = Array.from({ length: MAX_MISSING_CARDS }, (_, i) => `id${50_000_000 + i}`);
    const body = JSON.stringify({ version: 1, items: { missingCards: missing(ids, Date.now()) } });
    expect(body.length).toBeLessThan(MAX_BODY_BYTES);
  });
});

describe('parseSyncDoc lenient (what a client reads)', () => {
  const raw = { version: 1, extra: true, items: { missingCards: { value: ['a'], updatedAt: 5, more: 1 }, futureKey: { value: 1, updatedAt: 9 } } };
  it('ignores unknown keys and fields, keeps the known ones', () => {
    const parsed = parseSyncDoc(raw, { lenient: true });
    expect(parsed).toEqual({ ok: true, doc: { version: 1, items: { missingCards: { value: ['a'], updatedAt: 5 } } } });
  });
  it('the server side stays strict', () => {
    expect(parseSyncDoc(raw)).toMatchObject({ ok: false });
    expect(parseSyncDoc({ version: 1, items: { futureKey: { value: 1, updatedAt: 9 } } })).toMatchObject({ ok: false, reason: 'unknown_item:futureKey' });
  });
  it('still refuses a wrong version or a malformed known item', () => {
    expect(parseSyncDoc({ version: 2, items: {} }, { lenient: true })).toMatchObject({ ok: false });
    expect(parseSyncDoc({ version: 1, items: { missingCards: { value: 'x', updatedAt: 1 } } }, { lenient: true })).toMatchObject({ ok: false });
  });
});
