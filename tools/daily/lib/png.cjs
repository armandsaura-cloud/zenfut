const zlib = require('node:zlib');
const { pngSize } = require('../../../electron/netLimits.cjs');

/**
 * Minimal PNG decoder (8-bit, not interlaced: gray, gray+alpha, RGB, RGBA, palette) for the card designs of the headless
 * daily job, where Electron's nativeImage is not there. Returns { w, h, rgba } (straight alpha), or null for anything
 * else. The size is read from the header first so a huge picture is never inflated.
 */
const SIGNATURE_LENGTH = 8;
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function unfilter(data, w, h, bpp) {
  const stride = w * bpp;
  const out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const type = data[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const raw = data[src + x];
      const left = x >= bpp ? out[dst + x - bpp] : 0;
      const up = y > 0 ? out[dst - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? out[dst - stride + x - bpp] : 0;
      let value;
      if (type === 0) value = raw;
      else if (type === 1) value = raw + left;
      else if (type === 2) value = raw + up;
      else if (type === 3) value = raw + ((left + up) >> 1);
      else if (type === 4) value = raw + paeth(left, up, upLeft);
      else return null;
      out[dst + x] = value & 0xff;
    }
  }
  return out;
}

function decodePng(bytes, maxSide = 2048) {
  const buf = Buffer.from(bytes);
  const size = pngSize(buf);
  if (!size || size.w === 0 || size.h === 0 || size.w > maxSide || size.h > maxSide) return null;
  const { w, h } = size;
  const bitDepth = buf[24];
  const colorType = buf[25];
  const interlace = buf[28];
  if (bitDepth !== 8 || interlace !== 0 || !CHANNELS[colorType]) return null;
  const channels = CHANNELS[colorType];
  const idat = [];
  let palette = null;
  let transparency = null;
  for (let pos = SIGNATURE_LENGTH; pos + 8 <= buf.length;) {
    const length = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + length);
    if (type === 'IDAT') idat.push(body);
    else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') transparency = body;
    else if (type === 'IEND') break;
    pos += 12 + length;
  }
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (w * channels + 1) * h });
  } catch {
    return null;
  }
  if (raw.length < (w * channels + 1) * h) return null;
  const pixels = unfilter(raw, w, h, channels);
  if (!pixels) return null;
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = i * channels;
    const d = i * 4;
    if (colorType === 6) {
      rgba.set(pixels.subarray(s, s + 4), d);
    } else if (colorType === 2) {
      rgba.set(pixels.subarray(s, s + 3), d);
      rgba[d + 3] = 255;
    } else if (colorType === 0) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = pixels[s];
      rgba[d + 3] = 255;
    } else if (colorType === 4) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = pixels[s];
      rgba[d + 3] = pixels[s + 1];
    } else {
      const index = pixels[s];
      if (!palette || index * 3 + 2 >= palette.length) return null;
      rgba[d] = palette[index * 3];
      rgba[d + 1] = palette[index * 3 + 1];
      rgba[d + 2] = palette[index * 3 + 2];
      rgba[d + 3] = transparency && index < transparency.length ? transparency[index] : 255;
    }
  }
  return { w, h, rgba };
}

module.exports = { decodePng };
