import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';

interface Limits {
  readBodyCapped(res: Response, max: number): Promise<Uint8Array>;
  pngSize(bytes: Uint8Array): { w: number; h: number } | null;
  isPngWithinLimit(bytes: Uint8Array, maxSide?: number): boolean;
  MAX_IMAGE_BYTES: number; MAX_JSON_BYTES: number; MAX_PNG_SIDE: number;
}
const limits = createRequire(import.meta.url)('../../../electron/netLimits.cjs') as Limits;

/** The header of a PNG of w x h (only what the size check reads; the rest is a dummy IDAT). */
function png(w: number, h: number): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type), data, Buffer.alloc(4)]);
  };
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.alloc(8)))]);
}

const streamOf = (chunks: number, size: number, pulled: { n: number }, headers: Record<string, string> = {}) =>
  new Response(new ReadableStream<Uint8Array>({
    pull(c) {
      if (pulled.n >= chunks) { c.close(); return; }
      pulled.n += 1;
      c.enqueue(new Uint8Array(size).fill(1));
    },
  }), { headers });

describe('readBodyCapped', () => {
  it('returns bodies up to the cap', async () => {
    const body = await limits.readBodyCapped(new Response('{"a":1}'), 100);
    expect(new TextDecoder().decode(body)).toBe('{"a":1}');
    expect((await limits.readBodyCapped(new Response(null), 100)).length).toBe(0);
  });

  it('stops reading a stream without Content-Length once it passes the cap', async () => {
    const pulled = { n: 0 };
    await expect(limits.readBodyCapped(streamOf(10_000, 1024, pulled), 5000)).rejects.toThrow(/demasiado grande/);
    expect(pulled.n).toBeLessThan(20);
  });

  it('refuses at once when the declared length is already over the cap', async () => {
    const pulled = { n: 0 };
    await expect(limits.readBodyCapped(streamOf(3, 10, pulled, { 'content-length': '999999' }), 1000)).rejects.toThrow(/demasiado grande/);
    expect(pulled.n).toBeLessThanOrEqual(1);
  });

  it('has the agreed caps: 5 MB per image, 25 MB per JSON, 2048 px per side', () => {
    expect([limits.MAX_IMAGE_BYTES, limits.MAX_JSON_BYTES, limits.MAX_PNG_SIDE]).toEqual([5 * 1024 * 1024, 25 * 1024 * 1024, 2048]);
  });
});

describe('PNG size from the header', () => {
  it('reads the size without decoding and accepts up to 2048 per side', () => {
    expect(limits.pngSize(png(300, 420))).toEqual({ w: 300, h: 420 });
    expect(limits.isPngWithinLimit(png(2048, 2048))).toBe(true);
  });

  it('rejects a bigger picture, a decompression bomb header, zero size and non-PNG bytes', () => {
    expect(limits.isPngWithinLimit(png(2049, 100))).toBe(false);
    expect(limits.isPngWithinLimit(png(100, 2049))).toBe(false);
    expect(limits.isPngWithinLimit(png(0xffffffff, 0xffffffff))).toBe(false);
    expect(limits.isPngWithinLimit(png(0, 10))).toBe(false);
    expect(limits.isPngWithinLimit(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(limits.isPngWithinLimit(new Uint8Array(40))).toBe(false);
  });
});
