import { describe, expect, it } from 'vitest';
import { MAX_BODY_BYTES, generateSyncCode } from './syncDoc';
import { handleSync, type KvLike } from '../../../functions/_shared/syncHandler';

class FakeKv implements KvLike {
  readonly data = new Map<string, string>();
  puts = 0;
  get(key: string) { return Promise.resolve(this.data.get(key) ?? null); }
  put(key: string, value: string) { this.puts += 1; this.data.set(key, value); return Promise.resolve(); }
}

const NOW = 1_700_000_000_000;
const URL_ = 'https://x.test/api/sync';
const code = generateSyncCode();
const call = (kv: FakeKv, method: string, opts: { code?: string | null; body?: unknown; raw?: string } = {}) => {
  const headers: Record<string, string> = {};
  const c = opts.code === undefined ? code : opts.code;
  if (c !== null) headers.authorization = `Bearer ${c}`;
  const body = opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
  return handleSync(new Request(URL_, { method, headers, body }), { USERDATA: kv }, NOW);
};
const put = (kv: FakeKv, items: Record<string, unknown>, c?: string) => call(kv, 'PUT', { code: c, body: { version: 1, items } });
const item = (value: unknown, updatedAt: number) => ({ value, updatedAt });

describe('/api/sync auth', () => {
  it('401 without a code, with a short code or a malformed one (and never touches KV)', async () => {
    const kv = new FakeKv();
    for (const c of [null, 'ABC', code.toLowerCase(), `${code}A`, '']) {
      const res = await call(kv, 'GET', { code: c });
      expect(res.status).toBe(401);
    }
    expect(kv.data.size).toBe(0);
  });

  it('405 for other methods, 500 when KV is not bound', async () => {
    expect((await call(new FakeKv(), 'DELETE')).status).toBe(405);
    expect((await call(new FakeKv(), 'POST', { body: {} })).headers.get('allow')).toBe('GET, PUT');
    const res = await handleSync(new Request(URL_, { headers: { authorization: `Bearer ${code}` } }), {}, NOW);
    expect(res.status).toBe(500);
  });
});

describe('/api/sync GET/PUT', () => {
  it('GET on a new code returns an empty document', async () => {
    const res = await call(new FakeKv(), 'GET');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ version: 1, items: {} });
  });

  it('stores under the hash of the code, never the code itself', async () => {
    const kv = new FakeKv();
    await put(kv, { ltmRatings: item({ a: 85 }, NOW) });
    const [key] = [...kv.data.keys()];
    expect(key).toMatch(/^u1:[0-9a-f]{64}$/);
    expect(key).not.toContain(code);
    expect([...kv.data.values()].join('')).not.toContain(code);
  });

  it('PUT merges per item (newest wins) and returns the merged document; GET returns it', async () => {
    const kv = new FakeKv();
    await put(kv, { ltmRatings: item({ a: 80 }, 100), objectivesDone: item({ g: [1] }, 300) });
    const res = await put(kv, { ltmRatings: item({ a: 90 }, 200), objectivesDone: item({}, 100), evoChoices: item([], 5) });
    const merged = await res.json() as { items: Record<string, unknown> };
    expect(merged.items).toEqual({
      ltmRatings: item({ a: 90 }, 200), evoChoices: item([], 5), objectivesDone: item({ g: [1] }, 300),
    });
    expect(await (await call(kv, 'GET')).json()).toEqual(merged);
  });

  it('keeps every code isolated from the others', async () => {
    const kv = new FakeKv();
    await put(kv, { ltmRatings: item({ a: 85 }, 100) });
    const other = await call(kv, 'GET', { code: generateSyncCode() });
    expect(await other.json()).toEqual({ version: 1, items: {} });
  });

  it('does not write to KV when nothing changed', async () => {
    const kv = new FakeKv();
    await put(kv, { ltmRatings: item({ a: 85 }, 100) });
    await put(kv, { ltmRatings: item({ a: 85 }, 100) });
    await put(kv, { ltmRatings: item({ a: 1 }, 50) });
    await call(kv, 'GET');
    expect(kv.puts).toBe(1);
  });
});

describe('/api/sync validation', () => {
  it('400 for bad JSON, wrong shape, unknown items and future timestamps', async () => {
    const kv = new FakeKv();
    expect((await call(kv, 'PUT', { raw: '{nope' })).status).toBe(400);
    expect((await call(kv, 'PUT', { body: { version: 1 } })).status).toBe(400);
    expect((await call(kv, 'PUT', { body: { version: 1, items: { hack: item({}, 1) } } })).status).toBe(400);
    expect((await put(kv, { ltmRatings: item({ a: 'x' }, 1) })).status).toBe(400);
    const future = await put(kv, { ltmRatings: item({}, NOW + 3_600_000) });
    expect(future.status).toBe(400);
    expect(await future.json()).toEqual({ error: 'future_timestamp:ltmRatings' });
    expect(kv.puts).toBe(0);
  });

  it('413 above the body limit', async () => {
    const kv = new FakeKv();
    const big = { version: 1, items: { evoChoices: item([{ evoId: 1, cardId: 'x', evo: { pad: 'x'.repeat(MAX_BODY_BYTES) } }], 1) } };
    const res = await call(kv, 'PUT', { body: big });
    expect(res.status).toBe(413);
    expect(kv.puts).toBe(0);
  });

  it('treats unreadable stored data as empty instead of failing', async () => {
    const kv = new FakeKv();
    await put(kv, { ltmRatings: item({ a: 1 }, 1) });
    const key = [...kv.data.keys()][0];
    kv.data.set(key, 'garbage');
    expect(await (await call(kv, 'GET')).json()).toEqual({ version: 1, items: {} });
  });
});
