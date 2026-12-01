import { describe, expect, it } from 'vitest';
import { decodeDoc, type FsDocument } from './firestore';

describe('decodeDoc with hostile keys', () => {
  it('drops __proto__, constructor and prototype at every level and never touches Object.prototype', () => {
    const doc = JSON.parse(`{"name":"projects/p/documents/c/27_1","fields":{
      "__proto__":{"mapValue":{"fields":{"polluted":{"booleanValue":true}}}},
      "ok":{"stringValue":"yes"},
      "nested":{"mapValue":{"fields":{"constructor":{"stringValue":"x"},"prototype":{"stringValue":"y"},"keep":{"integerValue":"3"}}}}
    }}`) as FsDocument;
    const out = decodeDoc(doc);
    expect(out).toEqual({ ok: 'yes', nested: { keep: 3 } });
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
