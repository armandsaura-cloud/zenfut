import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { assertAllowedUrl } from '../../updater/safeInput';
import { FIRESTORE, readState, runUpdate, type RunnerIO } from '../../updater/runner';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
interface NodeIO extends RunnerIO { getJson(url: string): Promise<unknown> }
const require = createRequire(import.meta.url);
const { createNodeIO } = require('../../../tools/daily/lib/nodeIO.cjs') as {
  createNodeIO(o: { repoRoot: string; stateDir: string; core: { assertAllowedUrl(u: string): unknown }; fetchImpl: Fetch; retry?: object; now?: () => Date }): NodeIO;
};
const { decodePng } = require('../../../tools/daily/lib/png.cjs') as { decodePng(b: Uint8Array): { w: number; h: number; rgba: Uint8Array } | null };

const NO_WAIT = { sleep: async () => undefined, random: () => 0 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const core = { assertAllowedUrl };

describe('node RunnerIO with a mocked fetch', () => {
  let root = '';
  let state = '';
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'daily-repo-'));
    state = mkdtempSync(join(tmpdir(), 'daily-state-'));
    mkdirSync(join(root, 'data'));
    mkdirSync(join(root, 'assets', 'img'), { recursive: true });
    writeFileSync(join(root, 'data', 'meta.json'), JSON.stringify({ generatedAt: 'g1' }));
    writeFileSync(join(root, 'assets', 'img', 'a.png'), 'x');
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(state, { recursive: true, force: true });
  });
  const make = (fetchImpl: Fetch) => createNodeIO({ repoRoot: root, stateDir: state, core, fetchImpl, retry: NO_WAIT });

  it('reads the installed data and assets from the repository folders', async () => {
    const io = make(async () => json({}));
    expect(await io.bundled.readJson('meta.json')).toEqual({ generatedAt: 'g1' });
    expect(io.bundled.hasAsset('img/a.png')).toBe(true);
    expect(io.bundled.hasAsset('img/missing.png')).toBe(false);
  });

  it('only talks to allowed https hosts, never follows redirects, and sends a user agent', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const io = make(async (url, init) => { seen.push({ url, init }); return json({ ok: 1 }); });
    expect(await io.getJson(`${FIRESTORE}/configs`)).toEqual({ ok: 1 });
    expect(seen[0].init.redirect).toBe('error');
    expect((seen[0].init.headers as Record<string, string>)['User-Agent']).toMatch(/uso personal/);
    await expect(io.getJson('https://evil.example/x.json')).rejects.toThrow(/servidor no permitido/);
    await expect(io.getJson('http://firestore.googleapis.com/x')).rejects.toThrow(/https/);
    expect(seen).toHaveLength(1);
  });

  it('retries 5xx / 429 / network errors and gives up on other HTTP errors', async () => {
    let calls = 0;
    const flaky = make(async () => {
      calls += 1;
      if (calls === 1) return new Response('', { status: 503 });
      if (calls === 2) throw new TypeError('fetch failed');
      return json({ done: true });
    });
    expect(await flaky.getJson(`${FIRESTORE}/a`)).toEqual({ done: true });
    expect(calls).toBe(3);
    let notFound = 0;
    const missing = make(async () => { notFound += 1; return new Response('', { status: 404 }); });
    await expect(missing.getJson(`${FIRESTORE}/a`)).rejects.toThrow(/HTTP 404/);
    expect(notFound).toBe(1);
    expect(await missing.getBytes(`${FIRESTORE}/a`)).toBeNull(); // images: a miss is null, never an error
  });

  it('caps the size of what it downloads', async () => {
    const big = make(async () => new Response(new Uint8Array(6 * 1024 * 1024)));
    expect(await big.getBytes(`${FIRESTORE}/a`)).toBeNull(); // over the 5 MB image cap
    const ok = make(async () => new Response(new Uint8Array([1, 2, 3])));
    expect(Array.from((await ok.getBytes(`${FIRESTORE}/a`)) ?? [])).toEqual([1, 2, 3]);
  });

  it('the store lives under the state folder and cannot be left', async () => {
    const io = make(async () => json({}));
    await io.store.writeJson('versions/v1/a.json', { n: 1 });
    expect(JSON.parse(readFileSync(join(state, 'versions', 'v1', 'a.json'), 'utf-8'))).toEqual({ n: 1 });
    expect(await io.store.readJson('versions/v1/a.json')).toEqual({ n: 1 });
    expect(await io.store.readJson('versions/none.json')).toBeNull();
    expect(await io.store.listDirs('versions')).toEqual(['v1']);
    expect(() => io.store.writeJson('../escape.json', {})).toThrow(/ruta no válida/);
    await io.store.removeDir('versions/v1');
    expect(io.store.has('versions/v1/a.json')).toBe(false);
  });

  it('runs the real updater against the mocked server: lists the documents, saves state.json', async () => {
    const urls: string[] = [];
    const io = make(async (url) => { urls.push(url); return json({ documents: [] }); });
    const result = await runUpdate(io);
    expect(result.status).toBe('failed'); // a server with no configuration is an error, reported not thrown
    expect(result.errors.join(' ')).toMatch(/ninguna configuración/);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((u) => u.startsWith(FIRESTORE))).toBe(true);
    expect((await readState(io)).lastResult?.status).toBe('failed');
  });
});

describe('png decoder', () => {
  const crc = (buf: Buffer): number => {
    let c = ~0;
    for (const byte of buf) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  function png(w: number, h: number, colorType: number, rows: number[][]): Uint8Array {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = colorType;
    const raw = Buffer.from(rows.flatMap((row) => [0, ...row]));
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }

  it('decodes RGBA, RGB and gray images', () => {
    const rgba = decodePng(png(2, 1, 6, [[1, 2, 3, 4, 5, 6, 7, 8]]));
    expect(Array.from(rgba?.rgba ?? [])).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(Array.from(decodePng(png(1, 1, 2, [[9, 8, 7]]))?.rgba ?? [])).toEqual([9, 8, 7, 255]);
    expect(Array.from(decodePng(png(1, 1, 0, [[50]]))?.rgba ?? [])).toEqual([50, 50, 50, 255]);
  });

  it('applies the row filters', () => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(1, 0);
    ihdr.writeUInt32BE(2, 4);
    ihdr[8] = 8;
    ihdr[9] = 0;
    // row 0 filter "up" on nothing = raw; row 1 filter "up" adds the pixel above
    const raw = Buffer.from([2, 10, 2, 5]);
    const bytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
    expect(Array.from(decodePng(bytes)?.rgba ?? []).filter((_, i) => i % 4 === 0)).toEqual([10, 15]);
  });

  it('returns null for garbage, truncated data and oversized pictures', () => {
    expect(decodePng(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(decodePng(png(1, 1, 6, [[1, 2, 3, 4]]).subarray(0, 40))).toBeNull();
    expect(decodePng(png(3000, 1, 0, [Array.from({ length: 3000 }, () => 0)]))).toBeNull();
  });
});
