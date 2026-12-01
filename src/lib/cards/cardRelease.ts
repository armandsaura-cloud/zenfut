import type { Player } from '../../data/types';
import type { FirstSeen } from './newPlayers';

/** data/release_dates.json: the game's launch and, per release number, when its batch was published (UTC ISO). */
export interface ReleaseDates {
  launch: string;
  numbers: Readonly<Record<string, string>>;
}

export interface CardRelease {
  at: Date;
  /** True when the date is the one of the closest earlier known release, not the card's own. */
  approx: boolean;
}

/** Reads release_dates.json defensively; anything unusable gives null (the app then relies on first_seen only). */
export function parseReleaseDates(raw: unknown): ReleaseDates | null {
  if (!raw || typeof raw !== 'object') return null;
  const { launch, numbers } = raw as { launch?: unknown; numbers?: unknown };
  if (typeof launch !== 'string' || !Number.isFinite(Date.parse(launch))) return null;
  const out: Record<string, string> = {};
  if (numbers && typeof numbers === 'object' && !Array.isArray(numbers)) {
    for (const [n, at] of Object.entries(numbers as Record<string, unknown>)) {
      if (/^\d+$/.test(n) && typeof at === 'string' && Number.isFinite(Date.parse(at))) out[n] = at;
    }
  }
  return { launch, numbers: out };
}

const exact = (iso: string): CardRelease => ({ at: new Date(iso), approx: false });

/**
 * When a card was released. In order: its release number's batch date (exact); the day the daily updater first saw it
 * (exact, stamped within hours); a number below the first known batch is launch content (exact); otherwise the date of the
 * greatest known number below it (approx). Null when nothing is known.
 */
export function releaseOf(player: Pick<Player, 'id' | 'date'>, releaseDates: ReleaseDates | null, firstSeen: FirstSeen): CardRelease | null {
  const n = player.date;
  const own = releaseDates?.numbers[String(n)];
  if (own) return exact(own);
  const seen = firstSeen[player.id];
  if (seen && Number.isFinite(Date.parse(seen))) return exact(seen);
  if (!releaseDates) return null;
  const known = Object.keys(releaseDates.numbers).map(Number).sort((a, b) => a - b);
  if (known.length === 0 || n < known[0]) return exact(releaseDates.launch);
  const below = known.filter((k) => k < n).pop();
  return below === undefined ? null : { at: new Date(releaseDates.numbers[String(below)]), approx: true };
}
