import { memo, type CSSProperties } from 'react';
import type { IndexedPlayer } from '../../lib/cards/playerFilters';
import { clubUrl, faceUrl, hideOnError, leagueUrl, nationUrl, silhouetteOnError } from '../../lib/cards/assets';
import { OriginTag } from './OriginTag';
import { StatBox } from './StatBox';

export const ROW_HEIGHT = 52;
const FC_KEYS = ['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY'] as const;
const MF_KEYS = ['att', 'ctl', 'def'] as const;
const DEFAULT_RARITY_COLOR = '#8e7e60';

interface Props {
  entry: IndexedPlayer;
  /** Zero-based position in the filtered list (aria-rowindex / roving focus). */
  index: number;
  /** Rarity colour of the card background (cardStyles[cardBg].accent). */
  accent: string | undefined;
  selected: boolean;
  offset: number;
  onOpen: (e: IndexedPlayer, row: HTMLElement) => void;
}


function PlayerRowView({ entry, index, accent, selected, offset, onOpen }: Props) {
  const { p } = entry;
  const style = {
    height: ROW_HEIGHT, transform: `translateY(${offset}px)`, '--rar': accent ?? DEFAULT_RARITY_COLOR,
  } as CSSProperties;
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- Enter/Space/arrows are handled once for all rows in PlayersTable (keydown delegation)
    <div
      role="row" tabIndex={0} data-index={index} aria-rowindex={index + 2} aria-selected={selected}
      className={`pl-row${index % 2 ? ' odd' : ''}${selected ? ' selected' : ''}`} style={style}
      aria-label={`${p.name}, ${p.rating}, ${p.pos}`}
      onClick={(ev) => onOpen(entry, ev.currentTarget)}
    >
      <div role="gridcell" className="pl-cell pl-cardcell">
        <span className="pl-face">
          <img src={faceUrl(p.face)} alt="" loading="lazy" decoding="async" draggable={false} onError={silhouetteOnError} />
        </span>
        <span className="pl-badges">
          <img src={nationUrl(p.nationId)} alt="" loading="lazy" draggable={false} onError={hideOnError} />
          <img src={leagueUrl(p.leagueId)} alt="" loading="lazy" draggable={false} onError={hideOnError} />
          <img src={clubUrl(p.clubId)} alt="" loading="lazy" draggable={false} onError={hideOnError} />
        </span>
      </div>
      <div role="gridcell" className="pl-cell pl-namecell">
        <b title={p.name}>{p.name}</b>
        <small title={entry.rarity}>{entry.rarity}</small>
      </div>
      <div role="gridcell" className="pl-cell pl-center"><StatBox value={p.rating} big /></div>
      <div role="gridcell" className="pl-cell pl-poscell">
        <b>{p.pos}</b>
        {p.alt.length > 0 && <small title={p.alt.join(', ')}>{p.alt.join(' ')}</small>}
      </div>
      <div role="gridcell" className="pl-cell pl-text" title={entry.nation}>{entry.nation}</div>
      <div role="gridcell" className="pl-cell pl-text" title={entry.league}>{entry.league}</div>
      <div role="gridcell" className="pl-cell pl-text" title={entry.club}>{entry.club}</div>
      {FC_KEYS.map((k) => (
        <div role="gridcell" key={k} className="pl-cell pl-center"><StatBox value={p[k]} /></div>
      ))}
      {MF_KEYS.map((k) => (
        <div role="gridcell" key={k} className={`pl-cell pl-center${k === 'att' ? ' pl-sep' : ''}`}><StatBox value={p[k]} /></div>
      ))}
      <div role="gridcell" className="pl-cell pl-center pl-sep"><OriginTag origin={entry.origin} /></div>
    </div>
  );
}

/** Memoised: while scrolling, rows that stay on screen are not re-rendered. */
export const PlayerRow = memo(PlayerRowView);
