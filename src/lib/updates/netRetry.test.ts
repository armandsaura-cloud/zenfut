import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

interface Opts { attempts?: number; delays?: number[]; sleep?: (ms: number) => Promise<void>; random?: () => number }
const { HttpError, isTransient, withRetry } = createRequire(import.meta.url)('../../../electron/netRetry.cjs') as {
  HttpError: new (status: number) => Error & { status: number };
  isTransient(err: unknown): boolean;
  withRetry<T>(task: () => Promise<T>, o?: Opts): Promise<T>;
};

const noWait = (waited: number[]) => async (ms: number) => { waited.push(ms); };
const named = (name: string, message = 'x') => Object.assign(new Error(message), { name });

describe('isTransient', () => {
  it('retries network errors, timeouts, 429 and 5xx', () => {
    expect(isTransient(new TypeError('fetch failed'))).toBe(true);
    expect(isTransient(named('TimeoutError'))).toBe(true);
    expect(isTransient(named('AbortError'))).toBe(true);
    expect(isTransient(new Error('net::ERR_CONNECTION_RESET'))).toBe(true);
    for (const status of [429, 500, 502, 503, 504]) expect(isTransient(new HttpError(status))).toBe(true);
  });

  it('never retries other 4xx, oversized bodies, bad JSON or unknown errors', () => {
    for (const status of [400, 401, 403, 404, 410]) expect(isTransient(new HttpError(status))).toBe(false);
    expect(isTransient(named('TooLargeError'))).toBe(false);
    expect(isTransient(new SyntaxError('bad json'))).toBe(false);
    expect(isTransient(new Error('URL no permitida'))).toBe(false);
    expect(isTransient(null)).toBe(false);
  });
});

describe('withRetry', () => {
  it('returns at once when the first try works', async () => {
    const waited: number[] = [];
    expect(await withRetry(async () => 'ok', { sleep: noWait(waited) })).toBe('ok');
    expect(waited).toEqual([]);
  });

  it('retries a 503 twice with ~2 s then ~6 s of backoff (plus jitter) and then succeeds', async () => {
    const waited: number[] = [];
    let calls = 0;
    const result = await withRetry(async () => {
      calls += 1;
      if (calls < 3) throw new HttpError(503);
      return 'ok';
    }, { sleep: noWait(waited), random: () => 0.5 });
    expect(result).toBe('ok');
    expect(calls).toBe(3);
    expect(waited).toHaveLength(2);
    expect(waited[0]).toBeGreaterThanOrEqual(2000);
    expect(waited[0]).toBeLessThan(3000);
    expect(waited[1]).toBeGreaterThanOrEqual(6000);
    expect(waited[1]).toBeLessThan(7000);
  });

  it('gives up after 3 attempts with the last error', async () => {
    let calls = 0;
    await expect(withRetry(async () => { calls += 1; throw new HttpError(500); }, { sleep: noWait([]) })).rejects.toMatchObject({ status: 500 });
    expect(calls).toBe(3);
  });

  it('does not retry a 404 or a non-transient error', async () => {
    let calls = 0;
    await expect(withRetry(async () => { calls += 1; throw new HttpError(404); }, { sleep: noWait([]) })).rejects.toMatchObject({ status: 404 });
    expect(calls).toBe(1);
  });
});
