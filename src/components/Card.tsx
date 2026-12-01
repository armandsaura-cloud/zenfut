import { useRef, type CSSProperties } from 'react';
import { useCardTilt } from '../hooks/useCardTilt';
import type { CardStyle, Player } from '../data/types';
import { cardBgUrl, clubUrl, faceUrl, hideOnError, leagueUrl, nationUrl, silhouetteOnError } from '../lib/cards/assets';
import './Card.css';

const FC_STATS = ['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY'] as const;
const DEFAULT_STYLE: CardStyle = {
  w: 645, h: 791, text: '#f7f3ea', accent: '#00e5ff', light: false, official: false,
  top: '#f7f3ea', middle: '#f7f3ea', bottom: '#f7f3ea', bottom2: '#f7f3ea',
};

interface Props {
  player: Player;
  style?: CardStyle;
  width?: number;
  interactive?: boolean;
  showStats?: boolean;
  onClick?: (p: Player) => void;
}


/** Reusable game card: real rarity background + face + FC stats + nation/league/club badges. */
export function Card({ player: p, style = DEFAULT_STYLE, width = 180, interactive = true, showStats = false, onClick }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const artIncluded = p.cardBg.startsWith('ltm_'); // LTM backgrounds already contain the player art

  useCardTilt(ref, interactive);

  const vars = {
    width, '--card-text': style.text, '--card-accent': style.accent, '--card-top': style.top,
    '--card-middle': style.middle, '--card-bottom': style.bottom, '--card-bottom2': style.bottom2,
  } as CSSProperties;
  return (
    <figure className="card-wrap" style={{ width }}>
      <div
        ref={ref}
        className={`card${style.official ? ' card-official' : ''}${style.light ? ' card-light' : ''}${interactive ? ' card-interactive' : ''}`}
        style={vars}
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        aria-label={`${p.name}, ${p.rating} ${p.pos}`}
        onClick={onClick ? () => onClick(p) : undefined}
        onKeyDown={onClick ? (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(p); }
        } : undefined}
      >
        <img className="card-bg" src={cardBgUrl(p.cardBg)} alt="" draggable={false} />
        {!artIncluded && (
          <img key={p.face} className="card-face" src={faceUrl(p.face)} alt="" loading="lazy" draggable={false} onError={silhouetteOnError} />
        )}
        <div className="card-rating">{p.rating}</div>
        <div className="card-pos">{p.pos}</div>
        <div className="card-name" title={p.name}>{p.name}</div>
        <div className="card-stats">
          {FC_STATS.map((k) => (
            <div key={k} className="card-stat"><span>{k}</span><b>{p[k]}</b></div>
          ))}
        </div>
        <div className="card-badges">
          {[nationUrl(p.nationId), leagueUrl(p.leagueId), clubUrl(p.clubId)].map((src) => (
            <img key={src} src={src} alt="" loading="lazy" onError={hideOnError} />
          ))}
        </div>
        <div className="card-shine" aria-hidden="true" />
      </div>
      {showStats && (
        <figcaption className="card-mf">
          <span className="mf-att">ATA <b>{p.att}</b></span>
          <span className="mf-ctl">CON <b>{p.ctl}</b></span>
          <span className="mf-def">DEF <b>{p.def}</b></span>
        </figcaption>
      )}
    </figure>
  );
}
