import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { generateSyncCode } from '../sync/syncDoc';
import { parseSquadsDoc } from './squadsDoc';
import { file } from './squadsFixtures';

interface Uploader { upload(name: string, payload: unknown, opts?: { force?: boolean }): Promise<boolean> }
const nodeRequire = createRequire(import.meta.url);
const { createSquadsUploader } = nodeRequire('../../../electron/squadsUpload.cjs') as { createSquadsUploader(o: Record<string, unknown>): Uploader };

const code = generateSyncCode();
function make(over: { code?: string | null; status?: number; clock?: { t: number } } = {}) {
  const clock = over.clock ?? { t: 1_000_000 };
  const calls: { url: string; init: RequestInit }[] = [];
  const timers: (() => void)[] = [];
  const notes: string[] = [];
  const uploader = createSquadsUploader({
    getCode: () => (over.code === undefined ? code : over.code),
    fetchImpl: (url: string, init: RequestInit) => { calls.push({ url, init }); return Promise.resolve(new Response('{}', { status: over.status ?? 200 })); },
    baseUrl: 'https://x.test', now: () => clock.t, minGapMs: 15_000,
    setTimer: (fn: () => void) => { timers.push(fn); return { unref: () => undefined }; }, clearTimer: () => undefined, note: (t: string) => notes.push(t),
  });
  return { uploader, calls, timers, notes, clock };
}
const state = (key: string, done: number, computing = true) => ({ key, file: file(key, done), computing });

describe('squads uploader (desktop)', () => {
  it('sends nothing without a sync code', async () => {
    const { uploader, calls } = make({ code: null });
    expect(await uploader.upload('personal', state('k', 1), { force: true })).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('PUTs a valid document with the code only in the Authorization header', async () => {
    const { uploader, calls } = make();
    expect(await uploader.upload('best', state('k', 2))).toBe(true);
    const [{ url, init }] = calls;
    expect(url).toBe('https://x.test/api/squads');
    expect(init.method).toBe('PUT');
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${code}`);
    expect(String(init.body)).not.toContain(code);
    const parsed = parseSquadsDoc(JSON.parse(String(init.body)), { requirePart: true });
    expect(parsed.ok && parsed.doc.best?.computing).toBe(true);
  });

  it('throttles: a second upload inside the gap waits for the timer, keeping only the latest state', async () => {
    const { uploader, calls, timers, clock } = make();
    await uploader.upload('personal', state('k', 1));
    clock.t += 3000;
    await uploader.upload('personal', state('k', 2));
    clock.t += 3000;
    await uploader.upload('personal', state('k', 3));
    expect(calls).toHaveLength(1);
    expect(timers).toHaveLength(1);
    clock.t += 20_000;
    timers[0]();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[1].init.body)).personal.file.sim.filter(Boolean).length + JSON.parse(String(calls[1].init.body)).personal.file.myclub.filter(Boolean).length).toBe(3);
  });

  it('force sends at once, and the same state is not sent twice', async () => {
    const { uploader, calls } = make();
    await uploader.upload('personal', state('k', 1));
    await uploader.upload('personal', state('k', 4, false), { force: true });
    await uploader.upload('personal', state('k', 4, false), { force: true });
    expect(calls).toHaveLength(2);
  });

  it('a failure is a note (without the code), never an exception', async () => {
    const { uploader, notes } = make({ status: 500 });
    expect(await uploader.upload('personal', state('k', 1))).toBe(false);
    expect(notes).toHaveLength(1);
    expect(notes[0]).not.toContain(code);
    const boom = createSquadsUploader({ getCode: () => code, fetchImpl: vi.fn().mockRejectedValue(new Error('offline')), note: (t: string) => notes.push(t) });
    expect(await boom.upload('best', state('k', 1))).toBe(false);
    expect(notes[1]).toContain('offline');
  });

  it('ignores unknown parts and malformed payloads', async () => {
    const { uploader, calls } = make();
    expect(await uploader.upload('other', state('k', 1))).toBe(false);
    expect(await uploader.upload('best', { file: null })).toBe(false);
    expect(calls).toHaveLength(0);
  });
});
