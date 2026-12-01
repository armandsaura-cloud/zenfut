import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathToFileURL } from 'node:url';
import { SyncError, createCloudSync, type CloudSync, type SyncTransport } from './cloudSync';
import { generateSyncCode, type SyncDoc, type SyncKey } from './syncDoc';
import { handleSync, type KvLike } from '../../../functions/_shared/syncHandler';

/**
 * Lote 2 (sync): two devices running the REAL client engine against the server code of this repo AND against the server as it
 * was deployed at commit 2af253f4 (per-key stamps, strict validation, no knowledge of items). The client must converge with
 * no lost items on both. The old server is reproduced by a fake with its semantics; when OLD_SYNC_HANDLER points to a copy of
 * `git show 2af253f4:functions/_shared/syncHandler.ts` the real old file runs too (see the loop at the bottom of the setup).
 */

class FakeKv implements KvLike {
  readonly data = new Map<string, string>();
  get(key: string) { return Promise.resolve(this.data.get(key) ?? null); }
  put(key: string, value: string) { this.data.set(key, value); return Promise.resolve(); }
}
type Handler = (request: Request, env: { USERDATA: KvLike }, now: number) => Promise<Response>;

/** The deployed (old) behaviour: same strict validation and per-key newest-stamp merge, nothing item-aware. */
const legacyFake: Handler = async (request, env, now) => {
  const { parseSyncDoc, mergeSyncDocs, emptyDoc } = await import('./syncDoc');
  const code = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  const key = `u1:${code}`;
  const stored = await env.USERDATA.get(key);
  const current = stored ? (parseSyncDoc(JSON.parse(stored)) as { ok: true; doc: SyncDoc }).doc : emptyDoc();
  if (request.method === 'GET') return Response.json(current);
  const parsed = parseSyncDoc(JSON.parse(await request.text()), { now });
  if (!parsed.ok) return Response.json({ error: parsed.reason }, { status: 400 });
  const merged = mergeSyncDocs(current, parsed.doc);
  await env.USERDATA.put(key, JSON.stringify(merged));
  return Response.json(merged);
};

const servers: [string, () => Promise<Handler>][] = [
  ['repo handleSync', () => Promise.resolve(handleSync)],
  ['server as of 2af253f4 (semantics)', () => Promise.resolve(legacyFake)],
];
if (process.env.OLD_SYNC_HANDLER) {
  const file = process.env.OLD_SYNC_HANDLER;
  servers.push(['server as of 2af253f4 (real file)', async () => (await import(/* @vite-ignore */ pathToFileURL(file).href) as { handleSync: Handler }).handleSync]);
}

let t = 1_700_000_000_000; // the server's clock
const code = generateSyncCode();

interface World { handler: Handler; kv: FakeKv; online: boolean; sendDate: boolean; puts: SyncDoc[] }

function transportFor(world: World, serverTimeOf: () => number | null): SyncTransport {
  let last: number | null = null;
  const call = async (method: string, c: string, doc?: SyncDoc): Promise<unknown> => {
    if (!world.online) throw new SyncError('network', 'offline');
    if (doc) world.puts.push(doc);
    const res = await world.handler(
      new Request('https://x.test/api/sync', { method, headers: { authorization: `Bearer ${c}` }, body: doc ? JSON.stringify(doc) : undefined }),
      { USERDATA: world.kv }, t,
    );
    last = world.sendDate ? Math.floor(t / 1000) * 1000 : serverTimeOf(); // the Date header has second resolution
    const body = await res.json() as { error?: string };
    if (res.status === 401) throw new SyncError('auth', '');
    if (!res.ok) throw new SyncError('rejected', body.error ?? '');
    return body;
  };
  return { get: (c) => call('GET', c), put: (c, d) => call('PUT', c, d), serverTime: () => last };
}

interface Device {
  sync: CloudSync; values: Map<SyncKey, unknown>; stamps: Map<SyncKey, number>; bases: Map<SyncKey, unknown>;
  stored: { code: string | null }; applied: string[];
  edit(key: SyncKey, value: unknown): void;
}

function device(world: World, opts: { skew?: number; initial?: Partial<Record<SyncKey, [unknown, number]>>; code?: string | null; transport?: SyncTransport } = {}): Device {
  const skew = opts.skew ?? 0;
  const clock = () => t + skew;
  const values = new Map<SyncKey, unknown>();
  const stamps = new Map<SyncKey, number>();
  const bases = new Map<SyncKey, unknown>();
  const applied: string[] = [];
  for (const [k, [v, at]] of Object.entries(opts.initial ?? {}) as [SyncKey, [unknown, number]][]) { values.set(k, v); stamps.set(k, at); }
  const stored = { code: opts.code === undefined ? code : opts.code };
  const sync = createCloudSync({
    store: {
      read: (k) => values.get(k),
      stamp: (k) => stamps.get(k) ?? 0,
      setStamp: (k, at) => { stamps.set(k, at); },
      apply: (k, v, at) => { values.set(k, v); stamps.set(k, at); applied.push(k); return true; },
      base: (k) => bases.get(k),
      setBase: (k, v) => { if (v === undefined) bases.delete(k); else bases.set(k, v); },
    },
    codes: {
      load: () => Promise.resolve(stored.code),
      save: (c) => { stored.code = c; return Promise.resolve(); },
      clear: () => { stored.code = null; return Promise.resolve(); },
    },
    transport: opts.transport ?? transportFor(world, () => null),
    now: clock, debounceMs: 1_000_000, pollMs: 1_000_000, retryMs: 1_000_000,
  });
  return {
    sync, values, stamps, bases, stored, applied,
    edit(key, value) { values.set(key, value); sync.noteLocalChange(key); },
  };
}

const serverDoc = async (world: World): Promise<SyncDoc> =>
  (await (await world.handler(new Request('https://x.test/api/sync', { headers: { authorization: `Bearer ${code}` } }), { USERDATA: world.kv }, t)).json()) as SyncDoc;
const sorted = (x: unknown) => [...(x as string[])].sort();

beforeEach(() => { vi.useFakeTimers(); t = 1_700_000_000_000; });
afterEach(() => { vi.useRealTimers(); });

describe.each(servers)('two devices against %s', (_name, load) => {
  let world: World;
  beforeEach(async () => { world = { handler: await load(), kv: new FakeKv(), online: true, sendDate: true, puts: [] }; });

  /** PC and phone start in sync with the same data (so both hold a baseline). */
  async function pair(initial: Partial<Record<SyncKey, unknown>>) {
    const pc = device(world, { initial: Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, [v, t]])) });
    await pc.sync.start();
    const phone = device(world);
    await phone.sync.start();
    expect(phone.values.get('missingCards')).toEqual(initial.missingCards);
    return { pc, phone };
  }
  const converge = async (...devices: Device[]) => {
    for (let round = 0; round < 2; round += 1) for (const d of devices) { t += 1000; await d.sync.syncNow(); }
  };

  it('missing cards marked offline on both devices are all kept (5 + 3)', async () => {
    const { pc, phone } = await pair({ missingCards: ['c1', 'c2'] });
    world.online = false;
    t += 1000; phone.edit('missingCards', ['c1', 'c2', 'p1', 'p2', 'p3', 'p4', 'p5']);
    t += 1000; pc.edit('missingCards', ['c1', 'c2', 'q1', 'q2', 'q3']);
    await phone.sync.syncNow(); // offline: fails quietly
    world.online = true;
    await converge(phone, pc, phone);
    const expected = ['c1', 'c2', 'p1', 'p2', 'p3', 'p4', 'p5', 'q1', 'q2', 'q3'];
    expect(sorted(pc.values.get('missingCards'))).toEqual(expected);
    expect(sorted(phone.values.get('missingCards'))).toEqual(expected);
    expect(sorted((await serverDoc(world)).items.missingCards?.value)).toEqual(expected);
  });

  it('a removal on one device is not resurrected, an add on the other one is kept', async () => {
    const { pc, phone } = await pair({ missingCards: ['a', 'b', 'c'] });
    world.online = false;
    t += 1000; pc.edit('missingCards', ['a', 'c']); // removes b
    t += 1000; phone.edit('missingCards', ['a', 'b', 'c', 'n']); // adds n
    world.online = true;
    await converge(pc, phone, pc);
    for (const d of [pc, phone]) expect(sorted(d.values.get('missingCards'))).toEqual(['a', 'c', 'n']);
    expect(sorted((await serverDoc(world)).items.missingCards?.value)).toEqual(['a', 'c', 'n']);
  });

  it('removed on both devices stays removed; the removal reaches a device that was offline', async () => {
    const { pc, phone } = await pair({ missingCards: ['a', 'b', 'c'] });
    world.online = false;
    t += 1000; pc.edit('missingCards', ['a', 'c']);
    t += 1000; phone.edit('missingCards', ['a', 'c']);
    world.online = true;
    await converge(pc, phone);
    for (const d of [pc, phone]) expect(sorted(d.values.get('missingCards'))).toEqual(['a', 'c']);
    // a later removal on the phone alone reaches the PC
    t += 1000; phone.edit('missingCards', ['a']);
    await converge(phone, pc);
    expect(sorted(pc.values.get('missingCards'))).toEqual(['a']);
  });

  it('ratings: different cards edited on each device both survive; the same card goes to the newer edit', async () => {
    const { pc, phone } = await pair({ ltmRatings: { x: 80, y: 80, z: 80 } } as never);
    expect(phone.values.get('ltmRatings')).toEqual({ x: 80, y: 80, z: 80 });
    world.online = false;
    t += 1000; pc.edit('ltmRatings', { x: 90, y: 80, z: 85 });
    t += 1000; phone.edit('ltmRatings', { x: 80, y: 70, z: 99 }); // newer: wins z
    world.online = true;
    await converge(pc, phone, pc);
    for (const d of [pc, phone]) expect(d.values.get('ltmRatings')).toEqual({ x: 90, y: 70, z: 99 });
  });

  it('evo choices and objectives merge per item too', async () => {
    const e = (evoId: number, cardId: string) => ({ evoId, cardId });
    const { pc, phone } = await pair({ evoChoices: [e(1, 'a')], objectivesDone: { g: [1] } } as never);
    world.online = false;
    t += 1000; pc.edit('evoChoices', [e(1, 'a'), e(2, 'b')]); pc.edit('objectivesDone', { g: [1, 2] });
    t += 1000; phone.edit('evoChoices', [e(1, 'a'), e(3, 'c')]); phone.edit('objectivesDone', { g: [1], h: [7] });
    world.online = true;
    await converge(pc, phone, pc);
    for (const d of [pc, phone]) {
      expect((d.values.get('evoChoices') as { cardId: string }[]).map((c) => c.cardId).sort()).toEqual(['a', 'b', 'c']);
      expect(d.values.get('objectivesDone')).toEqual({ g: [1, 2], h: [7] });
    }
  });

  it('first link of a code with local data and no stamps: union, nothing replaced, then pushed', async () => {
    const owner = device(world, { initial: { missingCards: [['r1', 'r2'], t] } });
    await owner.sync.start();
    const fresh = device(world, { code: null, initial: { missingCards: [['l1', 'l2', 'r1'], 0], ltmRatings: [{ a: 80 }, 0] } });
    await fresh.sync.setCode(code);
    expect(sorted(fresh.values.get('missingCards'))).toEqual(['l1', 'l2', 'r1', 'r2']);
    expect(fresh.values.get('ltmRatings')).toEqual({ a: 80 });
    const doc = await serverDoc(world);
    expect(sorted(doc.items.missingCards?.value)).toEqual(['l1', 'l2', 'r1', 'r2']);
    expect(doc.items.ltmRatings?.value).toEqual({ a: 80 });
    await converge(owner);
    expect(sorted(owner.values.get('missingCards'))).toEqual(['l1', 'l2', 'r1', 'r2']);
  });

  it('first sync after the upgrade (stamps but no baseline) never wipes data', async () => {
    const a = device(world, { initial: { missingCards: [['a', 'b', 'x'], t - 5000] } });
    const b = device(world, { initial: { missingCards: [['a', 'b', 'y'], t - 1000] } });
    await a.sync.start();
    await b.sync.start();
    await converge(a, b, a);
    for (const d of [a, b]) expect(sorted(d.values.get('missingCards'))).toEqual(['a', 'b', 'x', 'y']);
    expect(a.bases.get('missingCards')).toEqual(['a', 'b', 'x', 'y']); // the baseline exists from now on
  });

  it('ignores keys it does not know in what the server sends (a newer server / client stored them)', async () => {
    const inner = world.handler;
    // a newer server: every answer also carries an item of a key this version does not know, and an extra field
    world.handler = async (request, env, now) => {
      const res = await inner(request, env, now);
      if (!res.ok) return res;
      const doc = await res.json() as { items: Record<string, unknown> };
      return Response.json({ ...doc, extra: 1, items: { ...doc.items, futureKey: { value: [1], updatedAt: t, more: true } } });
    };
    const owner = device(world, { initial: { missingCards: [['a'], t] } });
    await owner.sync.start();
    expect(owner.sync.getState().status).toBe('ok');
    const other = device(world);
    await other.sync.start();
    expect(other.sync.getState().status).toBe('ok');
    expect(other.values.get('missingCards')).toEqual(['a']);
    t += 1000; other.edit('missingCards', ['a', 'b']);
    await converge(other, owner);
    expect(sorted(owner.values.get('missingCards'))).toEqual(['a', 'b']);
    expect(world.puts.every((d) => Object.keys(d.items).every((k) => k !== 'futureKey'))).toBe(true); // never sent back
  });

  describe('clock skew', () => {
    it('a device whose clock is 2 hours ahead syncs (stamps use the server time)', async () => {
      const ahead = device(world, { skew: 2 * 3_600_000, transport: transportFor(world, () => null) });
      await ahead.sync.start();
      t += 1000; ahead.edit('missingCards', ['a', 'b']);
      await ahead.sync.syncNow();
      expect(ahead.sync.getState().status).toBe('ok');
      const doc = await serverDoc(world);
      expect(doc.items.missingCards?.updatedAt).toBeLessThanOrEqual(t + 1000);
      expect(doc.items.missingCards?.updatedAt).toBeGreaterThan(t - 5000);
      const other = device(world);
      await other.sync.start();
      expect(other.values.get('missingCards')).toEqual(['a', 'b']);
    });

    it('a device whose clock is 2 hours BEHIND still wins with a fresh edit over an older one', async () => {
      const old = device(world, { initial: { missingCards: [['a'], t - 60_000] } });
      await old.sync.start();
      const behind = device(world, { skew: -2 * 3_600_000 });
      await behind.sync.start();
      t += 5000; behind.edit('ltmRatings', { z: 1 });
      t += 5000; old.edit('ltmRatings', { z: 2 });
      await converge(behind, old, behind);
      expect(behind.values.get('ltmRatings')).toEqual({ z: 2 }); // the later edit (by the server's time) wins
    });

    it('stamps made while the clock was wrong and unknown are pulled back after the server answers', async () => {
      const ahead = device(world, { skew: 3_600_000, initial: { ltmRatings: [{ a: 1 }, t + 3_600_000] } });
      await ahead.sync.start();
      expect(ahead.sync.getState().status).toBe('ok');
      expect((await serverDoc(world)).items.ltmRatings?.updatedAt).toBeLessThanOrEqual(t + 1000);
      expect(ahead.stamps.get('ltmRatings')).toBeLessThanOrEqual(t + 1000);
    });

    it('rejected as future_timestamp when the Date header was unavailable: learns the time, re-stamps, retries once', async () => {
      world.sendDate = false;
      let known: number | null = null;
      // the first answers carry no Date; the refresh GET after the rejection does
      const base = transportFor(world, () => known);
      const transport: SyncTransport = {
        get: async (c) => { const r = await base.get(c); if (puts > 0) known = Math.floor(t / 1000) * 1000; return r; },
        put: async (c, d) => { puts += 1; return base.put(c, d); },
        serverTime: () => known,
      };
      let puts = 0;
      const ahead = device(world, { skew: 3 * 3_600_000, transport });
      await ahead.sync.start();
      t += 1000; ahead.edit('missingCards', ['a']);
      await ahead.sync.syncNow();
      expect(ahead.sync.getState().status).toBe('ok');
      expect(puts).toBe(2); // one rejected, one accepted
      expect((await serverDoc(world)).items.missingCards?.value).toEqual(['a']);
    });

    it('never blocks forever: with no way to learn the time it ends in a clear error state', async () => {
      world.sendDate = false;
      const ahead = device(world, { skew: 3 * 3_600_000 });
      await ahead.sync.start();
      t += 1000; ahead.edit('missingCards', ['a']);
      await ahead.sync.syncNow();
      expect(ahead.sync.getState().status).toBe('error');
      expect(ahead.sync.getState().error).toContain('fecha y hora');
      const putsBefore = world.puts.length;
      await ahead.sync.syncNow(); // still retried later, not stuck
      expect(world.puts.length).toBeGreaterThan(putsBefore);
    });
  });
});

describe('a cycle that started before the code changed', () => {
  it('its response is ignored: nothing is applied, stamped or sent under the new code', async () => {
    const kv = new FakeKv();
    const world: World = { handler: handleSync, kv, online: true, sendDate: true, puts: [] };
    const oldCode = code;
    const newCode = generateSyncCode();
    // another device already filled the OLD account
    const other = device(world, { initial: { missingCards: [['from-old-account'], t] } });
    await other.sync.start();
    world.puts.length = 0;

    const base = transportFor(world, () => null);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let hold = true;
    const slow: SyncTransport = {
      get: async (c) => { const r = await base.get(c); if (hold && c === oldCode) { hold = false; await gate; } return r; },
      put: base.put,
      serverTime: () => base.serverTime?.() ?? null,
    };
    const dev = device(world, { transport: slow });
    const starting = dev.sync.start(); // the GET of the old code is now waiting on the gate
    await vi.waitFor(() => { expect(hold).toBe(false); });
    const changing = dev.sync.setCode(newCode); // the user changes the code meanwhile
    release();
    await Promise.all([starting, changing]);
    expect(dev.values.get('missingCards')).toBeUndefined(); // the old account's data was never applied
    expect(dev.applied).toEqual([]);
    expect(world.puts.length).toBe(0);
    expect(dev.stored.code).toBe(newCode);
    expect(dev.sync.getState()).toMatchObject({ code: newCode, status: 'ok' });
  });

  it('disable() during a cycle: the late response changes nothing', async () => {
    const kv = new FakeKv();
    const world: World = { handler: handleSync, kv, online: true, sendDate: true, puts: [] };
    const other = device(world, { initial: { ltmRatings: [{ a: 1 }, t] } });
    await other.sync.start();
    const base = transportFor(world, () => null);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let waiting = false;
    const slow: SyncTransport = { get: async (c) => { const r = await base.get(c); waiting = true; await gate; return r; }, put: base.put };
    const dev = device(world, { transport: slow });
    const starting = dev.sync.start();
    await vi.waitFor(() => { expect(waiting).toBe(true); });
    await dev.sync.disable();
    release();
    await starting;
    expect(dev.values.size).toBe(0);
    expect(dev.sync.getState().status).toBe('off');
  });
});
