import { useCallback, useMemo, useRef, useState } from 'react';
import { Card } from '../components/Card';
import { StatsPanel } from '../components/StatsPanel';
import type { DataBundle } from '../data/types';
import { draftImgUrl, hideOnError } from '../lib/cards/assets';
import { draftLeagueView, extraText, type DraftLeagueView, type DraftRewardView } from '../lib/objectives/draftView';
import { buildIndex, type IndexedPlayer } from '../lib/cards/playerFilters';
import { useCardFlight } from '../lib/motion/useCardFlight';
import { useElementWidth } from '../lib/platform/useElementWidth';
import { PlayerDetail } from './players/PlayerDetail';
import '../styles/players.css';
import '../styles/draft.css';

const MAX_CARD = 190;
const MIN_CARD = 92;
/** Horizontal room of one reward column besides the card (gaps + padding of the league box). */
const COLUMN_GAP = 16;
const BOX_PADDING = 44;

/** Card width so the 3 cards of a league fit side by side in the list width. */
const cardWidth = (listWidth: number): number =>
  Math.max(MIN_CARD, Math.min(MAX_CARD, Math.floor((listWidth - BOX_PADDING - COLUMN_GAP * 2) / 3)));

function Trophies({ count }: { count: number }) {
  return (
    <span className="draft-trophies" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <svg key={i} viewBox="0 0 24 24"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1a3 3 0 0 0 3 3M16 6h3v1a3 3 0 0 1-3 3M12 13v4M9 20h6M10 17h4" /></svg>
      ))}
    </span>
  );
}

interface RewardProps { reward: DraftRewardView; width: number; data: DataBundle; onOpen: (id: string) => void }

function DraftReward({ reward: r, width, data, onOpen }: RewardProps) {
  return (
    <li className={`draft-reward ${r.era}`}>
      <div className="draft-reward-goal">
        <Trophies count={r.wins} />
        <p className="draft-wins">{r.winsLabel}</p>
      </div>
      <div className="draft-reward-card" style={{ width }}>
        <span className="draft-era">{r.eraLabel}</span>
        {r.player
          ? <Card player={r.player} style={data.cardStyles[r.player.cardBg]} width={width} onClick={() => onOpen(r.player!.id)} />
          : <div className="draft-missing" style={{ width, height: Math.round(width * 1.38) }}>Carta no disponible en los datos</div>}
      </div>
      {/* The game stats (ATA / CON / DEF) under the card, like the home screen. */}
      {r.player && <div className="draft-reward-stats" style={{ width }}><StatsPanel player={r.player} /></div>}
    </li>
  );
}

function DraftLeagueBox({ view, width, data, onOpen }: { view: DraftLeagueView; width: number; data: DataBundle; onOpen: (id: string) => void }) {
  const { league } = view;
  const titleId = `draft-${league.id}`;
  return (
    <li className="panel draft-league reveal" aria-labelledby={titleId}>
      <div className="draft-league-head">
        {league.badge && (
          <img className="draft-badge" src={draftImgUrl(league.badge)} alt="" width={56} height={56} loading="lazy" onError={hideOnError} />
        )}
        <h2 id={titleId} className="draft-league-name">{league.name}</h2>
        {league.extras.length > 0 && (
          <ul className="draft-extras" aria-label={`Otros premios de ${league.name}`}>
            {league.extras.map((x) => <li key={extraText(x)}>{extraText(x)}</li>)}
          </ul>
        )}
      </div>
      <ol className="draft-rewards" aria-label={`Cartas de ${league.name}`}>
        {view.rewards.map((r) => <DraftReward key={r.wins} reward={r} width={width} data={data} onOpen={onOpen} />)}
      </ol>
    </li>
  );
}

/**
 * "Draft": the game's Draft Leagues mode. Each league gives 3 cards: one for winning it once, one for twice and one for
 * three times (the game tags them Future / Present / Past), plus some other rewards. A card opens its full sheet.
 */
export function DraftPage({ data }: { data: DataBundle }) {
  const leagues = useMemo(() => (data.draft?.leagues ?? []).map((l) => draftLeagueView(l, data.byId)), [data.draft, data.byId]);
  const index = useMemo(() => {
    const cards = leagues.flatMap((v) => v.rewards.flatMap((r) => (r.player ? [r.player] : [])));
    return new Map(buildIndex(cards, data.lookups).map((e) => [e.p.id, e]));
  }, [leagues, data.lookups]);
  const [selected, setSelected] = useState<IndexedPlayer | null>(null);
  const close = useCallback(() => setSelected(null), []);
  const flight = useCardFlight();
  const open = (id: string) => flight.launch(() => setSelected(index.get(id) ?? null));
  const listRef = useRef<HTMLOListElement>(null);
  const width = cardWidth(useElementWidth(listRef, 900));

  return (
    <section className="draft-page" aria-labelledby="draft-title">
      <header className="draft-head reveal">
        <p className="draft-kicker">ZENFUT · Draft Leagues</p>
        <h1 id="draft-title" className="draft-title">Draft</h1>
        <p className="draft-sub">
          Gana una liga del modo Draft Leagues para llevarte sus cartas: la primera al ganarla <b>1 vez</b>, la segunda
          a las <b>2</b> y la tercera a las <b>3</b>. Pulsa una carta para ver su ficha.
        </p>
      </header>
      {leagues.length === 0
        ? <p className="panel draft-empty">Los datos instalados no traen ligas del modo Draft.</p>
        : (
          <ol ref={listRef} className="draft-leagues" {...flight.bind}>
            {leagues.map((v) => <DraftLeagueBox key={v.league.id} view={v} width={width} data={data} onOpen={open} />)}
          </ol>
        )}
      {selected && <PlayerDetail entry={selected} cardStyle={data.cardStyles[selected.p.cardBg]} onClose={close} />}
    </section>
  );
}
