import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Card } from '../components/Card';
import { StatsPanel } from '../components/StatsPanel';
import type { DataBundle, Player } from '../data/types';
import { isSpecialCard } from '../engine/sbcConditions';
import { releaseOf } from '../lib/cards/cardRelease';
import { BIG_COUNT, NEW_DAYS, homeSections, newCards, rarityChips } from '../lib/cards/newPlayers';
import { EXCLUDED_TYPES, groupByType } from '../lib/cards/newPlayersByType';
import { buildIndex, type IndexedPlayer } from '../lib/cards/playerFilters';
import { useCardFlight } from '../lib/motion/useCardFlight';
import { useElementWidth } from '../lib/platform/useElementWidth';
import heroUrl from '../assets/zenfut-hero.webp';
import { PlayerDetail } from './players/PlayerDetail';
import '../styles/players.css';
import '../styles/home.css';

const MAX_BIG_WIDTH = 236;
const MIN_BIG_WIDTH = 110;
const BIG_GAP = 16;
const SMALL_WIDTH = 124;

/** A tile starts rendering its cards this far before it scrolls into view (and keeps them once seen). */
const LAZY_MARGIN = '600px 0px';
/** Placeholder height of an unseen tile: about 7 cards per row, about 190px per row. */
const EST_PER_ROW = 7;
const EST_ROW_PX = 190;

/** Below this row width (a phone) the big cards wrap into rows of two instead of five in a line. */
const NARROW_ROW = 640;
const NARROW_COLUMNS = 2;
const NARROW_GAP = 12;

export function bigWidth(rowWidth: number): number {
  const narrow = rowWidth < NARROW_ROW;
  const columns = narrow ? NARROW_COLUMNS : BIG_COUNT;
  const gap = narrow ? NARROW_GAP : BIG_GAP;
  return Math.max(MIN_BIG_WIDTH, Math.min(MAX_BIG_WIDTH, Math.floor((rowWidth - gap * (columns - 1)) / columns)));
}

type View = 'rating' | 'type';

interface Tile { key: string; title: string; players: Player[] }

/** Generic evolution-stage cards and base Icon/Hero cards are not seasonal releases: left out of the by-type view. */
const isCollectible = (p: Player) => isSpecialCard(p) && p.color !== 'evo' && !EXCLUDED_TYPES.includes(p.color);

/** The nearest ancestor that scrolls (the app's main pane), or null for the page itself: an observer needs it as its root. */
function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const overflow = getComputedStyle(el).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return el;
  }
  return null;
}

/** A boxed group of cards that renders them only once it is near the viewport (about 1000 cards in all). */
function LazyTile({ tile, children }: { tile: Tile; children: () => ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const node = ref.current;
    if (seen || !node) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { root: scrollParent(node), rootMargin: LAZY_MARGIN });
    io.observe(node);
    return () => io.disconnect();
  }, [seen]);
  const id = `home-tile-${tile.key}`;
  const rows = Math.ceil(tile.players.length / EST_PER_ROW);
  return (
    <section ref={ref} className="panel home-day" aria-labelledby={id}>
      <h2 id={id} className="home-day-title">
        {tile.title} <span>{tile.players.length}</span>
      </h2>
      {seen ? children() : <div className="home-day-skeleton" style={{ height: rows * EST_ROW_PX }} aria-hidden="true" />}
    </section>
  );
}

/** Start screen: cards added in the last 7 days (best 5 big with the game stats), or every season special card by type (TOTW per team), newest first. */
export function HomePage({ data }: { data: DataBundle }) {
  const list = useMemo(() => newCards(data.players, data.firstSeen, new Date()), [data.players, data.firstSeen]);
  const specials = useMemo(() => data.players.filter(isCollectible), [data.players]);
  const evoSkipped = useMemo(() => data.players.filter((p) => isSpecialCard(p) && p.color === 'evo').length, [data.players]);
  const [view, setView] = useState<View>('rating');
  const source = view === 'rating' ? list.players : specials;
  const chips = useMemo(() => rarityChips(source), [source]);
  const [promo, setPromo] = useState<string | null>(null);
  const active = chips.some((c) => c.color === promo) ? promo : null;
  const sections = useMemo(() => homeSections(list.players, active), [list.players, active]);
  const shown = useMemo(() => (active === null ? specials : specials.filter((p) => p.color === active)), [specials, active]);
  const rarityName = useCallback((color: string) => data.lookups.rarities[color]?.name ?? color, [data.lookups]);
  const tiles = useMemo<Tile[]>(() => {
    if (view === 'type') {
      const when = (p: Player) => releaseOf(p, data.releaseDates ?? null, data.firstSeen)?.at ?? null;
      return groupByType(shown, when, rarityName).map((g) => ({ key: `t-${g.key}`, title: g.title, players: g.players }));
    }
    return [];
  }, [view, shown, data.releaseDates, data.firstSeen, rarityName]);
  const index = useMemo(() => {
    const entries = buildIndex(source, data.lookups);
    return new Map(entries.map((e) => [e.p.id, e]));
  }, [source, data.lookups]);
  const [selected, setSelected] = useState<IndexedPlayer | null>(null);
  const close = useCallback(() => setSelected(null), []);
  const rowRef = useRef<HTMLDivElement>(null);
  const width = bigWidth(useElementWidth(rowRef, 800));
  const flight = useCardFlight();
  const open = (id: string) => flight.launch(() => setSelected(index.get(id) ?? null));
  const total = source.length;
  const toggle = (next: View) => setView((v) => (v === next ? 'rating' : next));
  const tiled = view !== 'rating';
  const shownCount = tiles.reduce((n, t) => n + t.players.length, 0);

  let subtitle: ReactNode;
  if (view === 'type') {
    subtitle = <><b>{shownCount}</b> cartas especiales de la temporada, de la más nueva a la más antigua (sin Icon ni Hero).</>;
  } else if (list.fallback) {
    subtitle = <>No ha llegado ninguna carta en los últimos {NEW_DAYS} días: aquí van las <b>{total}</b> más recientes.</>;
  } else {
    subtitle = <><b>{total}</b> {total === 1 ? 'carta' : 'cartas'} · Cartas añadidas en los últimos {NEW_DAYS} días.</>;
  }

  return (
    <section className="home-page" aria-labelledby="home-title">
      <div className="home-hero reveal">
        <img src={heroUrl} alt="ZENFUT" width={1200} height={675} decoding="async" fetchPriority="high" />
      </div>

      <header className="home-head reveal">
        <p className="home-kicker">ZENFUT · Novedades</p>
        <h1 id="home-title" className="home-title">{tiled ? 'Cartas especiales' : 'Cartas nuevas'}</h1>
        <p className="home-sub">
          {subtitle} Pulsa una para ver su ficha.
          {tiled && evoSkipped > 0 && <span className="home-note"> ({evoSkipped} cartas de evolución genéricas no se cuentan.)</span>}
        </p>
      </header>

      {total > 0 ? (
        <>
          <div className="home-chips reveal" role="group" aria-label="Filtrar por promo">
            <button type="button" className="home-chip" aria-pressed={active === null} onClick={() => setPromo(null)}>
              Todas <span>{total}</span>
            </button>
            {chips.map((c) => (
              <button key={c.color} type="button" className="home-chip" aria-pressed={active === c.color} onClick={() => setPromo(c.color)}>
                {rarityName(c.color)} <span>{c.count}</span>
              </button>
            ))}
            <button type="button" className="home-chip home-chip-day home-chip-type" aria-pressed={view === 'type'} onClick={() => toggle('type')}>
              Por tipo
            </button>
          </div>

          {tiled && (
            <div className="home-days reveal">
              {tiles.map((t) => (
                <LazyTile key={t.key} tile={t}>
                  {() => (
                    <ul className="home-day-cards" {...flight.bind}>
                      {t.players.map((p) => (
                        <li key={p.id} className="home-item">
                          <Card player={p} style={data.cardStyles[p.cardBg]} width={SMALL_WIDTH} onClick={() => open(p.id)} />
                        </li>
                      ))}
                    </ul>
                  )}
                </LazyTile>
              ))}
              {tiles.length === 0 && <p className="home-empty panel" role="status">No hay cartas especiales para mostrar.</p>}
            </div>
          )}

          <div ref={rowRef} className="home-big reveal" hidden={tiled} {...flight.bind}>
            {sections.big.map((p) => (
              <div key={p.id} className="home-big-item" style={{ width }}>
                <Card player={p} style={data.cardStyles[p.cardBg]} width={width} onClick={() => open(p.id)} />
                <StatsPanel player={p} />
              </div>
            ))}
          </div>

          {!tiled && sections.small.length > 0 && (
            <ul className="home-small" {...flight.bind}>
              {sections.small.map((p) => (
                <li key={p.id} className="home-item">
                  <Card player={p} style={data.cardStyles[p.cardBg]} width={SMALL_WIDTH} onClick={() => open(p.id)} />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="home-empty panel" role="status">Los datos no traen cartas nuevas: solo hay cartas base.</p>
      )}

      {selected && <PlayerDetail entry={selected} cardStyle={data.cardStyles[selected.p.cardBg]} onClose={close} />}
    </section>
  );
}
