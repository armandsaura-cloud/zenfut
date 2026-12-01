import type { Player } from '../../data/types';

export type StatKey = 'att' | 'ctl' | 'def';
/** What an evolution adds to each game stat (only the stats that went up). */
export type StatGains = Readonly<Partial<Record<StatKey, number>>>;

const KEYS: readonly StatKey[] = ['att', 'ctl', 'def'];

/** Positive differences of ATA / CON / DEF between a card and its base; empty when nothing went up. */
export function statGains(shown: Pick<Player, StatKey>, base: Pick<Player, StatKey>): StatGains {
  const out: Partial<Record<StatKey, number>> = {};
  for (const key of KEYS) {
    const gain = shown[key] - base[key];
    if (gain > 0) out[key] = gain;
  }
  return out;
}
