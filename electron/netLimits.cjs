/**
 * Limits for what the updater downloads: a byte cap read from the stream (a server that lies about, or omits, the
 * Content-Length is cut as soon as it goes over) and the size of a PNG read from its header before it is decoded.
 */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_JSON_BYTES = 25 * 1024 * 1024;
/** A card image is a few hundred pixels per side; anything bigger would only be an attempt to exhaust memory. */
const MAX_PNG_SIDE = 2048;

class TooLargeError extends Error {
  constructor(max) {
    super(`respuesta demasiado grande (más de ${max} bytes)`);
    this.name = 'TooLargeError';
  }
}

/** The whole body of a fetch Response as a Uint8Array; throws TooLargeError over `max` bytes (the stream is cancelled). */
async function readBodyCapped(res, max) {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => undefined);
    throw new TooLargeError(max);
  }
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new TooLargeError(max);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** { w, h } from the IHDR chunk of a PNG, or null when the bytes are not a PNG. Nothing is decoded. */
function pngSize(bytes) {
  if (bytes.length < 24 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  // The first chunk must be IHDR (bytes 12-15), followed by width and height as big-endian uint32.
  if (String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { w: view.getUint32(16), h: view.getUint32(20) };
}

/** True for a PNG whose header says it is at most `maxSide` pixels per side (and not empty). */
function isPngWithinLimit(bytes, maxSide = MAX_PNG_SIDE) {
  const size = pngSize(bytes);
  return size !== null && size.w > 0 && size.h > 0 && size.w <= maxSide && size.h <= maxSide;
}

module.exports = { readBodyCapped, pngSize, isPngWithinLimit, TooLargeError, MAX_IMAGE_BYTES, MAX_JSON_BYTES, MAX_PNG_SIDE };
