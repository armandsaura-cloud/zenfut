import { BRAND } from '../../brand';
/**
 * Where the app runs: inside Electron (data and images served by the `zenfut://` protocol) or as the static PWA built by
 * vite.web.config.ts (everything relative to the page; faces come straight from the game's CDN).
 */
export interface Bases { data: string; assets: string }

export const ELECTRON_BASES: Bases = { data: 'zenfut://data', assets: 'zenfut://assets' };
export const WEB_BASES: Bases = { data: './data', assets: '../cards/assets' };
/** The game's own CDN, the only place faces are loaded from in the web build (they are never shipped: 133 MB). */
export const FACE_CDN = BRAND.cdnBase;

export const basesFor = (web: boolean): Bases => (web ? WEB_BASES : ELECTRON_BASES);

/** Same naming as src/updater/convert.ts faceUrl: n<real player id> = normal face, p<card id> = special face. */
export const cdnFaceUrl = (key: string): string =>
  key.startsWith('n') ? `${FACE_CDN}/normalFacesSmall/${encodeURIComponent(key.slice(1))}.png` : `${FACE_CDN}/faces/${encodeURIComponent(key)}_small.png`;

/** True in the PWA build (`vite build --mode web`). */
// `?.`: the Node bundle of the updater (esbuild, CJS) has no import.meta.env; Vite replaces the whole object.
export const IS_WEB: boolean = import.meta.env?.MODE === 'web';
export const BASES: Bases = basesFor(IS_WEB);

interface MetaLike { generatedAt?: unknown; update?: { builtAt?: unknown } }

const DAY = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** "Datos del 23/11/2026" from data/meta.json (the update's build time when the data came from a daily update). */
export function dataDateLabel(meta: unknown): string | null {
  if (typeof meta !== 'object' || meta === null) return null;
  const m = meta as MetaLike;
  const raw = typeof m.update?.builtAt === 'string' ? m.update.builtAt : m.generatedAt;
  if (typeof raw !== 'string') return null;
  const when = new Date(raw);
  return Number.isNaN(when.getTime()) ? null : `Datos del ${DAY.format(when)}`;
}
