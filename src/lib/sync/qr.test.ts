import { describe, expect, it } from 'vitest';
import { qrImage } from './qr';
import { generateSyncCode, syncLink } from './syncDoc';
import { BRAND } from '../../brand';

describe('qrImage', () => {
  it('encodes the private link locally into a square SVG path', () => {
    const img = qrImage(syncLink(BRAND.siteUrl, generateSyncCode()));
    expect(img.size).toBeGreaterThanOrEqual(33 + 8); // version >= 4 for 66 bytes
    expect(img.path.startsWith('M')).toBe(true);
    expect(img.path.length).toBeGreaterThan(500);
  });

  it('is deterministic', () => {
    expect(qrImage('https://x.test/#sync=ABC')).toEqual(qrImage('https://x.test/#sync=ABC'));
  });
});
