import { describe, expect, it } from 'vitest';
import { generateSyncCode } from '../sync/syncDoc';
import { MAX_SQUADS_BODY_BYTES } from './squadsDoc';
import { handleSquads } from '../../../functions/_shared/squadsHandler';
import type { KvLike } from '../../../functions/_shared/syncHandler';
import { file } from './squadsFixtures';

class FakeKv implements KvLike {
  readonly data = new Map<string, string>();
  get(key: string) { return Promise.resolve(this.data.get(key) ?? null); }
  put(key: string, value: string) { this.data.set(key, value); return Promise.resolve(); }
}

const code = generateSyncCode();
const CLOCK = 1_700_000_000_000;
const call = (kv: FakeKv, method: string, opts: { code?: string | null; body?: unknown; raw?: string; at?: number } = {}) => {
  const headers: Record<string, string> = {};
  const c = opts.code === undefined ? code : opts.code;
  if (c !== null) headers.authorization = `Bearer ${c}`;
  const body = opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
  return handleSquads(new Request('https://x.test/api/squads', { method, headers, body }), { USERDATA: kv }, opts.at ?? CLOCK);
};
const personal = (key: string, done: number, computing = true) => ({ key, file: file(key, done), updatedAt: 1, computing });
const put = (kv: FakeKv, parts: Record<string, unknown>, at?: number) => call(kv, 'PUT', { body: { version: 1, ...parts }, at });

describe('/api/squads', () => {
  it('401 without a valid code (KV untouched), 405 for other methods, 500 without KV', async () => {
    const kv = new FakeKv();
    for (const c of [null, 'ABC', code.toLowerCase(), '']) expect((await call(kv, 'GET', { code: c })).status).toBe(401);
    expect(kv.data.size).toBe(0);
    expect((await call(kv, 'POST', { body: {} })).status).toBe(405);
    const res = await handleSquads(new Request('https://x.test/api/squads', { headers: { authorization: `Bearer ${code}` } }), {}, CLOCK);
    expect(res.status).toBe(500);
  });

  it('GET on a new code returns an empty document, never cached', async () => {
    const res = await call(new FakeKv(), 'GET');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ version: 1 });
  });

  it('stores under a hash (own prefix), never the code, and stamps the time with the server clock', async () => {
    const kv = new FakeKv();
    const res = await put(kv, { personal: personal('k', 2) });
    const doc = await res.json() as { personal: { updatedAt: number } };
    expect(doc.personal.updatedAt).toBe(CLOCK);
    const [key] = [...kv.data.keys()];
    expect(key).toMatch(/^s1:[0-9a-f]{64}$/);
    expect([...kv.data.values()].join('') + key).not.toContain(code);
    expect(await (await call(kv, 'GET')).json()).toEqual(doc);
  });

  it('refuses bad shapes with 400 and bad JSON with 400', async () => {
    const kv = new FakeKv();
    expect((await put(kv, {})).status).toBe(400);
    expect((await put(kv, { personal: { ...personal('k', 1), evil: 1 } })).status).toBe(400);
    expect((await put(kv, { personal: { ...personal('k', 1), key: 'other' } })).status).toBe(400);
    expect((await call(kv, 'PUT', { raw: '{nope' })).status).toBe(400);
    expect(kv.data.size).toBe(0);
  });

  it('413 over the size limit, by header or by actual size', async () => {
    const kv = new FakeKv();
    const big = JSON.stringify({ version: 1, pad: 'x'.repeat(MAX_SQUADS_BODY_BYTES) });
    expect((await call(kv, 'PUT', { raw: big })).status).toBe(413);
    const res = await handleSquads(new Request('https://x.test/api/squads', {
      method: 'PUT', headers: { authorization: `Bearer ${code}`, 'content-length': String(MAX_SQUADS_BODY_BYTES + 1) }, body: '{}',
    }), { USERDATA: kv }, CLOCK);
    expect(res.status).toBe(413);
  });

  it('a partial upload never replaces a newer complete one of the same key; a complete one replaces a partial', async () => {
    const kv = new FakeKv();
    await put(kv, { personal: personal('k', 4, false) }, CLOCK);
    const late = await put(kv, { personal: personal('k', 2) }, CLOCK + 60_000);
    expect(((await late.json()) as { personal: { file: unknown; updatedAt: number } }).personal).toMatchObject({ file: file('k', 4), updatedAt: CLOCK });
    const kv2 = new FakeKv();
    await put(kv2, { personal: personal('k', 2) }, CLOCK);
    const done = await put(kv2, { personal: personal('k', 4, false) }, CLOCK + 5);
    expect(((await done.json()) as { personal: { computing: boolean } }).personal.computing).toBe(false);
  });

  it('keeps the other part when only one is sent; another key from the PC replaces it', async () => {
    const kv = new FakeKv();
    await put(kv, { personal: personal('a', 4, false), best: personal('b', 1) });
    const res = await put(kv, { best: personal('b', 3) }, CLOCK + 10);
    const doc = await res.json() as { personal: { key: string }; best: { key: string } };
    expect(doc.personal.key).toBe('a');
    const swapped = await put(kv, { personal: personal('z', 1) }, CLOCK + 20);
    expect(((await swapped.json()) as { personal: { key: string } }).personal.key).toBe('z');
  });
});
