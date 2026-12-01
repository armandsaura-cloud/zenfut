import { describe, expect, it } from 'vitest';
import { fatalPanelUrl, fatalRatingUrl, sbcBadgeFallbackUrl, sbcBadgeUrl } from './assets';

describe('sbcBadgeFallbackUrl', () => {
  it('maps club/nation/league drawables to crests', () => {
    expect(sbcBadgeFallbackUrl('club_large_110752')).toBe('zenfut://assets/img/club/110752.png');
    expect(sbcBadgeFallbackUrl('nation_large_10')).toBe('zenfut://assets/img/nation/10.png');
    expect(sbcBadgeFallbackUrl('league_large_13')).toBe('zenfut://assets/img/league/13.png');
  });
  it('handles remote URLs by last segment', () => {
    expect(sbcBadgeFallbackUrl('https://x.test/a/club_large_300.png')).toBe('zenfut://assets/img/club/300.png');
  });
  it('returns null for other badges', () => {
    expect(sbcBadgeFallbackUrl('sbc_hero')).toBeNull();
    expect(sbcBadgeFallbackUrl('club_large_abc')).toBeNull();
  });
});

describe('SBC badges stored relative to the CDN base', () => {
  it('resolves __CDN_BASE__/… and the old absolute URLs to the same local file, and drawable names as before', () => {
    const local = 'zenfut://assets/img/sbc/hybridGold.png';
    expect(sbcBadgeUrl('__CDN_BASE__/sbc/hybridGold.png')).toBe(local);
    expect(sbcBadgeUrl('https://old.example/27/sbc/hybridGold.png')).toBe(local);
    expect(sbcBadgeUrl('sbc_group_badge_totw')).toBe('zenfut://assets/img/sbc/sbc_group_badge_totw.png');
  });
  it('finds the crest fallback from a placeholder URL too', () => {
    expect(sbcBadgeFallbackUrl('__CDN_BASE__/sbc/club_large_300.png')).toBe('zenfut://assets/img/club/300.png');
  });
});

describe('fatal panel urls', () => {
  it('points at the panel and rating numerals under img/ui/fatal', () => {
    expect(fatalPanelUrl('sim')).toBe('zenfut://assets/img/ui/fatal/sim_panel.webp');
    expect(fatalRatingUrl('myclub', 99)).toBe('zenfut://assets/img/ui/fatal/myclub_99.webp');
  });
});
