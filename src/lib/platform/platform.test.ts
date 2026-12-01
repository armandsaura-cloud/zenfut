import { describe, expect, it } from 'vitest';
import { basesFor, cdnFaceUrl, dataDateLabel } from './platform';
import { BRAND } from '../../brand';

describe('basesFor', () => {
  it('uses the zenfut:// protocol in the desktop app', () => {
    expect(basesFor(false)).toEqual({ data: 'zenfut://data', assets: 'zenfut://assets' });
  });
  it('uses paths relative to the page in the web build', () => {
    expect(basesFor(true)).toEqual({ data: './data', assets: '../cards/assets' });
  });
});

describe('cdnFaceUrl', () => {
  it('maps normal faces (n<id>) and special faces (p<id>) like the updater', () => {
    expect(cdnFaceUrl('n158023')).toBe(`${BRAND.cdnBase}/normalFacesSmall/158023.png`);
    expect(cdnFaceUrl('p1234')).toBe(`${BRAND.cdnBase}/faces/p1234_small.png`);
  });
});

describe('dataDateLabel', () => {
  it('prefers the update build time over the bundle generation time', () => {
    expect(dataDateLabel({ generatedAt: '2026-11-14T20:31:05', update: { builtAt: '2026-11-23T14:59:19.040Z' } })).toBe('Datos del 23/11/2026');
    expect(dataDateLabel({ generatedAt: '2026-11-14T20:31:05' })).toBe('Datos del 14/11/2026');
  });
  it('returns null without a usable date', () => {
    expect(dataDateLabel(null)).toBeNull();
    expect(dataDateLabel({})).toBeNull();
    expect(dataDateLabel({ generatedAt: 'nope' })).toBeNull();
  });
});
