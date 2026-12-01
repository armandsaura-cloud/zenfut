import { describe, expect, it, vi } from 'vitest';
import { SQUADS_FRESH_MS, type SquadsDoc } from './squadsDoc';
import { followCloudPart, fetchSquadsDoc } from './squadsFollow';
import { part } from './squadsFixtures';

const NOW = 5_000_000;
const flush = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };

function setup(docs: (SquadsDoc | null)[], opts: { complete?: boolean } = {}) {
  const queue = [...docs];
  const timers: (() => void)[] = [];
  const events: string[] = [];
  let clock = NOW;
  const follower = followCloudPart({
    part: 'personal', key: 'k',
    fetchDoc: () => Promise.resolve(queue.length > 1 ? queue.shift()! : queue[0]),
    onPartial: (f, done) => events.push(`partial:${done}:${f === null ? 'null' : 'file'}`),
    onComplete: () => { events.push('complete'); return opts.complete ?? true; },
    onGiveUp: (f) => events.push(`giveup:${f === null ? 'null' : 'file'}`),
    now: () => clock, schedule: (fn) => { timers.push(fn); return timers.length; }, unschedule: () => undefined,
  });
  return { follower, events, timers, advance: async (ms = 60_000) => { clock += ms; timers.shift()?.(); await flush(); } };
}
const doc = (p: ReturnType<typeof part>): SquadsDoc => ({ version: 1, personal: p });

describe('followCloudPart', () => {
  it('uses a complete file at once', async () => {
    const { events, timers } = setup([doc(part('k', 4, NOW - 10, false))]);
    await flush();
    expect(events).toEqual(['complete']);
    expect(timers).toHaveLength(0);
  });

  it('gives up straight away when the cloud has nothing for this key (the page computes itself)', async () => {
    const other = setup([doc(part('other', 4, NOW))]);
    await flush();
    expect(other.events).toEqual(['giveup:null']);
    const offline = setup([null]);
    await flush();
    expect(offline.events).toEqual(['giveup:null']);
  });

  it('follows a fresh partial: shows it, checks again, finishes when the PC finishes', async () => {
    const { events, advance, timers } = setup([doc(part('k', 1, NOW)), doc(part('k', 3, NOW + 60_000)), doc(part('k', 4, NOW + 120_000, false))]);
    await flush();
    expect(events).toEqual(['partial:1:file']);
    expect(timers).toHaveLength(1);
    await advance();
    await advance();
    expect(events).toEqual(['partial:1:file', 'partial:3:file', 'complete']);
  });

  it('takes over with the partial work when the PC stops computing (stale or computing=false)', async () => {
    const stale = setup([doc(part('k', 2, NOW - SQUADS_FRESH_MS - 1))]);
    await flush();
    expect(stale.events).toEqual(['partial:2:file', 'giveup:file']);
    const stopped = setup([doc(part('k', 2, NOW, false))]);
    await flush();
    expect(stopped.events).toEqual(['partial:2:file', 'giveup:file']);
  });

  it('keeps judging by the last part seen when a check fails, and takes over once it is stale', async () => {
    const { events, advance } = setup([doc(part('k', 2, NOW)), null]);
    await flush();
    await advance(10 * 60_000);
    expect(events).toEqual(['partial:2:file', 'partial:2:file']);
    await advance(SQUADS_FRESH_MS);
    expect(events.at(-1)).toBe('giveup:file');
  });

  it('gives up when the page cannot use the complete file', async () => {
    const { events } = setup([doc(part('k', 4, NOW, false))], { complete: false });
    await flush();
    expect(events).toEqual(['complete', 'giveup:null']);
  });

  it('stop() ends the following', async () => {
    const { follower, events, advance } = setup([doc(part('k', 1, NOW))]);
    await flush();
    follower.stop();
    await advance();
    expect(events).toEqual(['partial:1:file']);
  });
});

describe('fetchSquadsDoc', () => {
  const ok = (body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
  it('sends the code as Bearer and returns a valid document', async () => {
    const f = ok({ version: 1, personal: part('k', 1, 5) });
    const result = await fetchSquadsDoc('CODE', f as unknown as typeof fetch);
    expect(result?.personal?.key).toBe('k');
    expect((f.mock.calls[0][1] as RequestInit).headers).toMatchObject({ authorization: 'Bearer CODE' });
  });
  it('is null for errors, network failures and malformed documents', async () => {
    expect(await fetchSquadsDoc('C', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })) as unknown as typeof fetch)).toBeNull();
    expect(await fetchSquadsDoc('C', vi.fn().mockRejectedValue(new Error('x')) as unknown as typeof fetch)).toBeNull();
    expect(await fetchSquadsDoc('C', ok({ version: 1, personal: { key: 1 } }) as unknown as typeof fetch)).toBeNull();
  });
});
