import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setTimeout as realTimeout } from 'node:timers';
import { SyncError, createCloudSync, type CloudSync, type CodeStore, type SyncLocalStore, type SyncTransport } from './cloudSync';
import { generateSyncCode, type SyncDoc, type SyncKey } from './syncDoc';
import { handleSync, type KvLike } from '../../../functions/_shared/syncHandler';

class FakeKv implements KvLike {
  readonly data = new Map<string, string>();
  get(key: string) { return Promise.resolve(this.data.get(key) ?? null); }
  put(key: string, value: string) { this.data.set(key, value); return Promise.resolve(); }
}

interface Net { online: boolean; calls: string[] }

/** The real server function behind a switchable network. */
function serverTransport(kv: FakeKv, net: Net, clock: () => number): SyncTransport {
  const call = async (method: string, code: string, doc?: SyncDoc): Promise<unknown> => {
    if (!net.online) throw new SyncError('network', 'offline');
    net.calls.push(method);
    const res = await handleSync(
      new Request('https://x.test/api/sync', { method, headers: { authorization: `Bearer ${code}` }, body: doc ? JSON.stringify(doc) : undefined }),
      { USERDATA: kv }, clock(),
    );
    const body = await res.json() as unknown;
    if (res.status === 401) throw new SyncError('auth', '');
    if (!res.ok) throw new SyncError('rejected', JSON.stringify(body));
    return body;
  };
  return { get: (code) => call('GET', code), put: (code, doc) => call('PUT', code, doc) };
}

interface Device { sync: CloudSync; values: Map<SyncKey, unknown>; stamps: Map<SyncKey, number>; applied: SyncKey[]; code: { value: string | null } }

function device(kv: FakeKv, net: Net, clock: () => number, initial: Partial<Record<SyncKey, [unknown, number]>> = {}, code: string | null = null): Device {
  const values = new Map<SyncKey, unknown>();
  const stamps = new Map<SyncKey, number>();
  for (const [k, [v, at]] of Object.entries(initial) as [SyncKey, [unknown, number]][]) { values.set(k, v); stamps.set(k, at); }
  const applied: SyncKey[] = [];
  const stored = { value: code };
  const store: SyncLocalStore = {
    read: (k) => values.get(k),
    stamp: (k) => stamps.get(k) ?? 0,
    setStamp: (k, at) => { stamps.set(k, at); },
    apply: (k, v, at) => { values.set(k, v); stamps.set(k, at); applied.push(k); return true; },
  };
  const codes: CodeStore = {
    load: () => Promise.resolve(stored.value),
    save: (c) => { stored.value = c; return Promise.resolve(); },
    clear: () => { stored.value = null; return Promise.resolve(); },
  };
  const sync = createCloudSync({ store, codes, transport: serverTransport(kv, net, clock), now: clock, debounceMs: 1500, pollMs: 120_000, retryMs: 15_000 });
  return { sync, values, stamps, applied, code: stored };
}

/** Moves the fake clock, then lets the server's real (thread-backed) SHA-256 calls finish: they are not fake-timer driven. */
async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 10; i += 1) {
    await new Promise<void>((resolve) => { realTimeout(resolve, 3); });
    await vi.advanceTimersByTimeAsync(0);
  }
}

let kv: FakeKv;
let net: Net;
let t: number;
const clock = () => t;
const code = generateSyncCode();
beforeEach(() => { vi.useFakeTimers(); t = 1_700_000_000_000; kv = new FakeKv(); net = { online: true, calls: [] }; });
afterEach(() => { vi.useRealTimers(); });

describe('first sync', () => {
  it('a device with data and an empty cloud sends its data (legacy values get a real stamp)', async () => {
    const pc = device(kv, net, clock, { ltmRatings: [{ a: 85 }, 0] }, code);
    await pc.sync.start();
    expect(pc.sync.getState().status).toBe('ok');
    const phone = device(kv, net, clock, {}, code);
    await phone.sync.start();
    expect(phone.values.get('ltmRatings')).toEqual({ a: 85 });
    expect(phone.stamps.get('ltmRatings')).toBe(t);
  });

  it('an empty device takes the cloud data and the hooks are told', async () => {
    const pc = device(kv, net, clock, { evoChoices: [[{ evoId: 1, cardId: 'x' }], 50] }, code);
    await pc.sync.start();
    const phone = device(kv, net, clock, {}, code);
    await phone.sync.start();
    expect(phone.applied).toEqual(['evoChoices']);
    expect(phone.stamps.get('evoChoices')).toBe(50);
  });

  it('with data on both sides the newer wins; an unstamped PC value never beats the phone', async () => {
    const phone = device(kv, net, clock, { ltmRatings: [{ a: 99 }, t - 1000] }, code);
    await phone.sync.start();
    const pc = device(kv, net, clock, { ltmRatings: [{ a: 80 }, 0], objectivesDone: [{ g: [1] }, 0] }, code);
    await pc.sync.start();
    expect(pc.values.get('ltmRatings')).toEqual({ a: 99 }); // phone's newer value replaced the legacy one
    expect(pc.values.get('objectivesDone')).toEqual({ g: [1] }); // phone had none: PC's goes up
    const doc = await (await handleSync(new Request('https://x.test/api/sync', { headers: { authorization: `Bearer ${code}` } }), { USERDATA: kv }, t)).json() as SyncDoc;
    expect(doc.items.ltmRatings?.value).toEqual({ a: 99 });
    expect(doc.items.objectivesDone?.value).toEqual({ g: [1] });
  });
});

describe('ongoing sync', () => {
  it('pushes a local change after the debounce, and the other device pulls it on its next check', async () => {
    const pc = device(kv, net, clock, {}, code);
    const phone = device(kv, net, clock, {}, code);
    await pc.sync.start();
    await phone.sync.start();

    pc.values.set('ltmRatings', { a: 90 });
    t += 10;
    pc.sync.noteLocalChange('ltmRatings');
    await advance(1000);
    expect(net.calls.filter((c) => c === 'PUT')).toHaveLength(0); // still inside the 1.5 s debounce
    await advance(600);
    expect(net.calls.filter((c) => c === 'PUT')).toHaveLength(1);

    await phone.sync.syncNow();
    expect(phone.values.get('ltmRatings')).toEqual({ a: 90 });
  });

  it('several quick changes make one push; newest change per item wins across devices', async () => {
    const pc = device(kv, net, clock, {}, code);
    const phone = device(kv, net, clock, {}, code);
    await pc.sync.start();
    await phone.sync.start();
    net.calls.length = 0;
    for (const v of [80, 81, 82]) { pc.values.set('ltmRatings', { a: v }); t += 5; pc.sync.noteLocalChange('ltmRatings'); await advance(300); }
    await advance(1600);
    expect(net.calls.filter((c) => c === 'PUT')).toHaveLength(1);

    t += 1000;
    phone.values.set('ltmRatings', { a: 70 });
    phone.sync.noteLocalChange('ltmRatings');
    await advance(1600);
    await pc.sync.syncNow();
    expect(pc.values.get('ltmRatings')).toEqual({ a: 70 });
  });

  it('checks again every 2 minutes (GET only when nothing changed)', async () => {
    const pc = device(kv, net, clock, {}, code);
    await pc.sync.start();
    net.calls.length = 0;
    await advance(120_000);
    expect(net.calls).toEqual(['GET']);
  });
});

describe('offline', () => {
  it('keeps going quietly, retries, and sends what was changed meanwhile when the connection returns', async () => {
    const pc = device(kv, net, clock, {}, code);
    await pc.sync.start();
    net.online = false;
    pc.values.set('objectivesDone', { g: [2] });
    pc.sync.noteLocalChange('objectivesDone');
    await advance(2000);
    expect(pc.sync.getState().status).toBe('offline');
    await advance(60_000);
    expect(pc.sync.getState().status).toBe('offline');

    net.online = true;
    await advance(120_000);
    expect(pc.sync.getState().status).toBe('ok');
    const phone = device(kv, net, clock, {}, code);
    await phone.sync.start();
    expect(phone.values.get('objectivesDone')).toEqual({ g: [2] });
  });

  it('a change made while the app was closed is sent at the next start (the stamp is persisted)', async () => {
    const pc = device(kv, net, clock, { ltmRatings: [{ a: 77 }, t - 5] }, code);
    await pc.sync.start();
    const later = device(kv, net, clock, { ltmRatings: [{ a: 78 }, t + 10] }, code);
    t += 20;
    await later.sync.start();
    await pc.sync.syncNow();
    expect(pc.values.get('ltmRatings')).toEqual({ a: 78 });
  });
});

describe('codes', () => {
  it('a device without a code never calls the server, even after local changes', async () => {
    const pc = device(kv, net, clock, { ltmRatings: [{ a: 1 }, 5] });
    await pc.sync.start();
    pc.sync.noteLocalChange('ltmRatings');
    await pc.sync.syncNow();
    await advance(300_000);
    expect(net.calls).toEqual([]);
    expect(pc.sync.getState().status).toBe('off');
    expect(pc.stamps.get('ltmRatings')).toBe(t); // the change is still stamped for when sync is turned on
  });

  it('two different codes never see each other', async () => {
    const a = device(kv, net, clock, { ltmRatings: [{ a: 1 }, 5] }, code);
    const b = device(kv, net, clock, {}, generateSyncCode());
    await a.sync.start();
    await b.sync.start();
    expect(b.values.size).toBe(0);
  });

  it('setCode saves the code and syncs; disable forgets it and stops the traffic', async () => {
    const pc = device(kv, net, clock, { ltmRatings: [{ a: 1 }, 5] });
    await pc.sync.setCode(code);
    expect(pc.code.value).toBe(code);
    expect(pc.sync.getState().status).toBe('ok');
    await pc.sync.disable();
    expect(pc.code.value).toBeNull();
    net.calls.length = 0;
    await advance(300_000);
    expect(net.calls).toEqual([]);
    expect(pc.sync.getState()).toMatchObject({ code: null, status: 'off' });
  });

  it('reports a wrong code and stops retrying', async () => {
    const bad = createCloudSync({
      store: { read: () => undefined, stamp: () => 0, setStamp: () => undefined, apply: () => true },
      codes: { load: () => Promise.resolve('x'), save: () => Promise.resolve(), clear: () => Promise.resolve() },
      transport: serverTransport(kv, net, clock),
      now: clock,
    });
    await bad.start();
    expect(bad.getState()).toMatchObject({ status: 'badcode', error: 'El código de sincronización no es válido.' });
    net.calls.length = 0;
    await advance(300_000);
    expect(net.calls).toEqual([]);
  });
});
