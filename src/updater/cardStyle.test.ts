import { describe, expect, it } from 'vitest';
import { missingDesigns, pixelStats, styleFromDesign } from './cardStyle';
import { decodeDoc, type FsDocument } from './firestore';
import { BRAND } from '../brand';
import { loadFixture } from './fixtures/loadFixture';

const imagesDoc: FsDocument = loadFixture<FsDocument>('images_27_3.json');
const designs = decodeDoc(imagesDoc).images as Record<string, unknown>[];

/** A w × h RGBA image filled with one colour. */
const solid = (w: number, h: number, rgba: [number, number, number, number]) => {
  const px = new Uint8Array(w * h * 4);
  for (let i = 0; i < px.length; i += 4) px.set(rgba, i);
  return px;
};

describe('new card designs', () => {
  it('only the designs the app does not have yet, with the big image to download', () => {
    expect(missingDesigns(designs, new Set(['heritage']))).toEqual([
      { id: 'halloween', name: 'Ultimate Scream', url: `${BRAND.cdnBase}/cards/halloween_big.png` },
      { id: 'halloween_hero', name: 'Ultimate Scream Hero', url: `${BRAND.cdnBase}/cards/halloween_hero_big.png` },
    ]);
  });

  it('brightness and accent colour of the card body (transparent pixels ignored)', () => {
    const white = pixelStats(solid(40, 50, [255, 255, 255, 255]), 40, 50);
    expect(white.lum).toBeCloseTo(1, 5);
    const red = pixelStats(solid(40, 50, [200, 20, 30, 255]), 40, 50);
    expect(red.accent).toEqual([200, 20, 30]);
    expect(pixelStats(solid(10, 10, [255, 255, 255, 0]), 10, 10).lum).toBe(0);
  });

  it('uses the game text colours of the design; dark text only on light cards', () => {
    const heritage = designs.find((d) => d.id === 'heritage')!;
    const style = styleFromDesign(heritage, { w: 645, h: 791 }, { lum: 0.7, accent: [236, 190, 155] });
    expect(style).toEqual({
      w: 645, h: 791, text: '#2a2416', accent: '#ecbe9b', light: true, official: true,
      top: heritage.top_text_color, middle: heritage.middle_text_color, bottom: heritage.bottom_text_color,
      bottom2: heritage.bottom_2_text_color, altOutline: heritage.alt_pos_outline, altBg: heritage.alt_pos_background,
      altText: heritage.alt_pos_text,
    });
    expect(styleFromDesign(heritage, { w: 1, h: 1 }, { lum: 0.2, accent: [0, 0, 0] }).text).toBe('#f7f3ea');
  });
});
