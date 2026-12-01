import { ORIGIN_LABELS, type Origin } from '../../lib/cards/playerFilters';

/** Small coloured pill: Packs (cream), LTM (pink) or SBC & EVO & CUPS & OBJ (gold). */
export function OriginTag({ origin, big = false }: { origin: Origin; big?: boolean }) {
  return <span className={`pl-origin pl-origin--${origin}${big ? ' pl-origin--big' : ''}`}>{ORIGIN_LABELS[origin]}</span>;
}
