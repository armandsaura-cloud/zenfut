import type { SyntheticEvent } from 'react';
import { BASES, IS_WEB, cdnFaceUrl } from '../platform/platform';

const ASSETS = BASES.assets;

const seg = (v: string | number) => encodeURIComponent(String(v));

/** Local webp in the desktop app; the game's CDN in the web build (faces are not shipped there). */
export const faceUrl = (key: string) => (IS_WEB ? cdnFaceUrl(key) : `${ASSETS}/faces/${seg(key)}.webp`);
export const clubUrl = (id: number) => `${ASSETS}/img/club/${seg(id)}.png`;
export const nationUrl = (id: number) => `${ASSETS}/img/nation/${seg(id)}.png`;
export const leagueUrl = (id: number) => `${ASSETS}/img/league/${seg(id)}.png`;
export const pitchUrl = () => `${ASSETS}/img/ui/pitch.jpg`;
/** Fatal menu button of the game (wordmark + 7 empty round slots), cut out of the APK: img/ui/fatal/<mode>_panel.webp. */
export const fatalPanelUrl = (mode: string) => `${ASSETS}/img/ui/fatal/${seg(mode)}_panel.webp`;
/** The game's rating numeral that goes inside a slot (99 = «X», no cap): img/ui/fatal/<mode>_<cap>.webp. */
export const fatalRatingUrl = (mode: string, cap: number) => `${ASSETS}/img/ui/fatal/${seg(mode)}_${seg(cap)}.webp`;
/** Draft Leagues badges and pack images cut out of the APK (img/draft/<file>.webp). */
export const draftImgUrl = (file: string) => `${ASSETS}/img/draft/${seg(file)}`;
export const cardBgUrl = (bg: string) => `${ASSETS}/img/card/${seg(bg)}.png`;
/** Evolution mode icons from the APK (img/evo/<stem>.png, e.g. evos_mode_pack). */
export const evoIconUrl = (img: string) => `${ASSETS}/img/evo/${seg(img)}.png`;
/** Pack / pick / token / coins image extracted from the APK (img/reward/<stem>.png). */
export const rewardUrl = (img: string) => `${ASSETS}/img/reward/${seg(img)}.png`;
/** File name (without .png) of a badge: the last segment of a URL (absolute or `__CDN_BASE__/…`), else the drawable name. */
const badgeName = (badge: string): string => (badge.includes('/') ? (badge.split('/').pop() ?? '').replace(/\.png$/, '') : badge);

/** Offline only: remote badge URLs are mirrored locally under img/sbc/ by file name (tools/mirror_sbc_badges.py). */
export const sbcBadgeUrl = (badge: string) => {
  const name = badgeName(badge);
  return `${ASSETS}/img/sbc/${seg(name)}.png`;
};

const CREST_BADGE = /^(club|nation|league)_large_(\d+)$/;

/** Crest image to use when an SBC badge drawable is not bundled (club_large_N, nation_large_N, league_large_N), else null. */
export const sbcBadgeFallbackUrl = (badge: string): string | null => {
  const name = badgeName(badge);
  const m = CREST_BADGE.exec(name);
  if (!m) return null;
  const id = Number(m[2]);
  if (m[1] === 'club') return clubUrl(id);
  if (m[1] === 'nation') return nationUrl(id);
  return leagueUrl(id);
};

/** Neutral silhouette shown when a face image is missing (offline-safe data URI). */
export const SILHOUETTE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cbbd9f" stop-opacity=".55"/><stop offset="1" stop-color="#cbbd9f" stop-opacity=".1"/></linearGradient></defs><circle cx="50" cy="38" r="18" fill="url(#g)"/><path d="M14 100c2-22 17-34 36-34s34 12 36 34z" fill="url(#g)"/></svg>',
  );

/** <img onError> for badges, flags and logos: hide a missing image instead of showing a broken icon. */
export const hideOnError = (e: SyntheticEvent<HTMLImageElement>) => { e.currentTarget.style.visibility = 'hidden'; };

/** <img onError> for faces: fall back to the silhouette (once, so a broken silhouette cannot loop). */
export const silhouetteOnError = (e: SyntheticEvent<HTMLImageElement>) => {
  if (e.currentTarget.src !== SILHOUETTE) e.currentTarget.src = SILHOUETTE;
};

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
