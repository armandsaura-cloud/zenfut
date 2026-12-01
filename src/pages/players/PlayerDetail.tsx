import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import gsap from 'gsap';
import { GameNumeral } from '../../components/GameNumeral';
import { Card } from '../../components/Card';
import { FLAG_HERO, FLAG_ICON, FLAG_SPECIAL, type CardStyle } from '../../data/types';
import { cardFlightAttach, skipCardFlight } from '../../lib/motion/cardFlight';
import { clubUrl, hideOnError, leagueUrl, nationUrl, prefersReducedMotion } from '../../lib/cards/assets';
import type { IndexedPlayer, Origin } from '../../lib/cards/playerFilters';
import { statTier } from '../../lib/cards/playerTable';
import { OriginTag } from './OriginTag';
import '../../styles/playerDetail.css';

const CARD_WIDTH = 300;
const FC_STATS = [['PAC', 'Ritmo'], ['SHO', 'Tiro'], ['PAS', 'Pase'], ['DRI', 'Regate'], ['DEF', 'Defensa'], ['PHY', 'Físico']] as const;
const MF_STATS = [['att', 'Ataque'], ['ctl', 'Control'], ['def', 'Defensa']] as const;
const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
const ORIGIN_TEXT: Readonly<Record<Origin, string>> = {
  packs: 'Packs, picks y mercado',
  ltm: 'Carta LTM (se mejora con puntos)',
  rewards: 'SBC, evos, copas u objetivos',
};

interface Props {
  entry: IndexedPlayer;
  cardStyle: CardStyle | undefined;
  onClose: () => void;
}

function cardTypes(flags: number): string[] {
  const out: string[] = [];
  if (flags & FLAG_ICON) out.push('Icono');
  if (flags & FLAG_HERO) out.push('Héroe');
  if (flags & FLAG_SPECIAL) out.push('Especial');
  return out;
}

/** Big stat tile coloured by tier (the number is always shown, colour is never the only cue). */
function StatTile({ label, value, size, hint }: { label: string; value: number; size: 'xl' | 'lg'; hint?: string }) {
  return (
    <div className={`pdx-tile pdx-tile--${size} pdx-tile--${statTier(value)}`}>
      <span className="pdx-tile-label">{label}</span>
      <GameNumeral className="pdx-tile-value" value={value} small={size === 'lg'} />
      {hint && <span className="pdx-tile-hint">{hint}</span>}
    </div>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pdx-info">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function WithLogo({ src, name }: { src: string; name: string }) {
  return (
    <span className="pdx-logo">
      <img src={src} alt="" onError={hideOnError} />
      <span>{name}</span>
    </span>
  );
}

/** Centred player sheet: big card on the left, big stats and details on the right. Closes with X, Escape or the backdrop. */
export function PlayerDetail({ entry, cardStyle, onClose }: Props) {
  const { p } = entry;
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closing = useRef(false);
  const flying = useRef(false);

  // Opened through the card flight: the sheet stays hidden until the card slams into it (lib/motion/cardFlight.ts).
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    const card = panel?.querySelector<HTMLElement>('.pdx-card .card') ?? null;
    const handle = panel && backdrop && card
      ? cardFlightAttach({ panel, backdrop, card, focus: () => closeRef.current?.focus({ preventScroll: true }) })
      : null;
    if (handle) {
      flying.current = true;
      return handle.detach;
    }
    flying.current = false;
    if (prefersReducedMotion()) return undefined;
    const ctx = gsap.context(() => {
      gsap.fromTo(backdropRef.current, { opacity: 0 }, { opacity: 1, duration: 0.2, ease: 'power1.out' });
      // opacity (not autoAlpha): a visibility:hidden panel could not receive the initial focus.
      gsap.fromTo(panelRef.current, { scale: 0.96, y: 12, opacity: 0 }, { scale: 1, y: 0, opacity: 1, duration: 0.3, ease: 'power3.out' });
    });
    return () => ctx.revert();
  }, []);

  const requestClose = useCallback(() => {
    if (skipCardFlight()) return; // Escape / backdrop during the flight: jump to the end state first
    if (closing.current) return;
    closing.current = true;
    if (prefersReducedMotion()) { onClose(); return; }
    gsap.timeline({ onComplete: onClose })
      .to(panelRef.current, { scale: 0.97, y: 8, opacity: 0, duration: 0.18, ease: 'power2.in' }, 0)
      .to(backdropRef.current, { opacity: 0, duration: 0.18 }, 0);
  }, [onClose]);

  // While open, the app behind the sheet can be neither focused nor clicked (the sheet lives outside #root) and focus
  // moves into the sheet. On close: first make the app interactive again, then give focus back to whatever opened it.
  useEffect(() => {
    const appRoot = document.getElementById('root');
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    appRoot?.setAttribute('inert', '');
    if (!flying.current) closeRef.current?.focus({ preventScroll: true });
    return () => {
      appRoot?.removeAttribute('inert');
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // Escape closes; Tab cycles inside the sheet even when focus was lost to <body> (e.g. after clicking plain text).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = panelRef.current.contains(document.activeElement);
      if (!inside) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [requestClose]);

  const types = cardTypes(p.flags);
  return createPortal(
    <div className="pdx-root">
      <div ref={backdropRef} className="pdx-backdrop" onClick={requestClose} aria-hidden="true" />
      <div ref={panelRef} className="pdx-panel" role="dialog" aria-modal="true" aria-labelledby="pdx-title">
        <button ref={closeRef} type="button" className="pdx-close" aria-label="Cerrar ficha" onClick={requestClose}>
          <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" /></svg>
        </button>
        {/* Only the body scrolls, so the close button always stays visible. */}
        <div className="pdx-body">
          <div className="pdx-card">
            <Card player={p} style={cardStyle} width={CARD_WIDTH} />
            <OriginTag origin={entry.origin} big />
          </div>

          <div className="pdx-main">
            <header className="pdx-head">
              <h2 id="pdx-title" className="pdx-title">{p.name}</h2>
              <p className="pdx-sub">{entry.rarity} · {p.pos}{p.alt.length > 0 ? ` (${p.alt.join(', ')})` : ''}</p>
            </header>

            <section aria-labelledby="pdx-mf">
              <h3 id="pdx-mf" className="pdx-h3">Stats del juego</h3>
              <div className="pdx-tiles pdx-tiles--mf">
                {MF_STATS.map(([k, name]) => <StatTile key={k} label={name} value={p[k]} size="xl" />)}
              </div>
            </section>

            <section aria-labelledby="pdx-fc">
              <h3 id="pdx-fc" className="pdx-h3">Stats FC</h3>
              <div className="pdx-tiles pdx-tiles--fc">
                <StatTile label="Media" value={p.rating} size="lg" hint="GRL" />
                {FC_STATS.map(([k, name]) => <StatTile key={k} label={k} value={p[k]} size="lg" hint={name} />)}
              </div>
            </section>

            <dl className="pdx-infos">
              <Info label="Rareza">{entry.rarity}</Info>
              <Info label="Origen">{ORIGIN_TEXT[entry.origin]}</Info>
              <Info label="Nación"><WithLogo src={nationUrl(p.nationId)} name={entry.nation} /></Info>
              <Info label="Liga"><WithLogo src={leagueUrl(p.leagueId)} name={entry.league} /></Info>
              <Info label="Club"><WithLogo src={clubUrl(p.clubId)} name={entry.club} /></Info>
              <Info label="Posiciones"><b>{p.pos}</b>{p.alt.length > 0 && <span className="pdx-dim"> · {p.alt.join(', ')}</span>}</Info>
              {types.length > 0 && <Info label="Tipo">{types.join(', ')}</Info>}
            </dl>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
