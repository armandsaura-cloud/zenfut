import { memo, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import gsap from 'gsap';
import { Card } from '../../components/Card';
import { StatsPanel } from '../../components/StatsPanel';
import type { CardStyle, LtmCard, Player } from '../../data/types';
import { LTM_FC_STATS, ltmCardAt, upgradeCost } from '../../engine/ltm';
import { prefersReducedMotion } from '../../lib/cards/assets';
import { statRows, type StatRow } from '../../lib/evo/evoView';
import { formatPoints } from '../../lib/cards/ltmView';

const CARD_WIDTH = 184;
const FC_KEYS: ReadonlySet<string> = new Set(LTM_FC_STATS);

interface Props {
  card: LtmCard;
  /** The original game card (start rating). */
  base: Player;
  rating: number;
  costToNext: Readonly<Record<string, number>>;
  style: CardStyle | undefined;
  onRating: (cardId: string, rating: number) => void;
  /** Opens the player sheet of the card as shown (at the current rating). */
  onOpen: (card: Player) => void;
}

/** Stat values at the current rating, with the change over the original card. */
function StatGroup({ title, rows }: { title: string; rows: readonly StatRow[] }) {
  return (
    <div className="ltm-stat-group">
      <h3 className="ltm-stat-title">{title}</h3>
      <ul className="ltm-stats">
        {rows.map((s) => {
          const change = s.after - s.before;
          const tone = change > 0 ? ' up' : change < 0 ? ' down' : '';
          return (
            <li key={s.key}>
              <span className="ltm-stat-label">{s.label}</span>
              <b>{s.after}</b>
              <span className={`ltm-gain${tone}`}>{change > 0 ? `+${change}` : change < 0 ? `−${-change}` : '—'}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A button that stays focusable at the limit (aria-disabled), so keyboard users keep their place. */
function StepButton({ off, label, className, onPress, children }: {
  off: boolean; label?: string; className: string; onPress: () => void; children: ReactNode;
}) {
  return (
    <button type="button" className={className} aria-label={label} aria-disabled={off} onClick={() => { if (!off) onPress(); }}>
      {children}
    </button>
  );
}

const points = (n: number | null) => (n === null ? '—' : formatPoints(n));

/** One LTM card with −/+ on its rating: card, 9 stats and points update live. */
export const LtmCardPanel = memo(function LtmCardPanel({ card, base, rating, costToNext, style, onRating, onOpen }: Props) {
  const artRef = useRef<HTMLDivElement>(null);
  const current = useMemo(() => ltmCardAt(base, card, rating), [base, card, rating]);
  const stats = statRows(base, current).filter((s) => s.key !== 'rating');
  const spent = upgradeCost(costToNext, card.startRating, rating);
  const total = upgradeCost(costToNext, card.startRating, card.maxRating);
  const left = upgradeCost(costToNext, rating, card.maxRating);
  const atStart = rating <= card.startRating;
  const atMax = rating >= card.maxRating;
  const next = atMax ? null : upgradeCost(costToNext, rating, rating + 1);
  const titleId = `ltm-title-${card.id}`;
  const set = (r: number) => onRating(card.id, r);

  useLayoutEffect(() => {
    const el = artRef.current;
    if (!el || prefersReducedMotion()) return undefined;
    const tween = gsap.fromTo(el, { scale: 0.96, autoAlpha: 0.7 }, { scale: 1, autoAlpha: 1, duration: 0.26, ease: 'power2.out', clearProps: 'all' });
    return () => { tween.kill(); };
  }, [rating]);

  return (
    <article className="ltm-card panel" aria-labelledby={titleId} style={style?.accent ? ({ '--rim-c': style.accent } as CSSProperties) : undefined}>
      <header className="ltm-card-head">
        <h2 id={titleId} className="gen-h2">{card.name}</h2>
        <span className="ltm-range">{card.position} · media {card.startRating} → {card.maxRating}</span>
      </header>

      <div ref={artRef} className="ltm-art">
        <Card player={current} style={style} width={CARD_WIDTH} onClick={onOpen} />
      </div>

      <StatsPanel player={current} />

      <div className="ltm-stepper" role="group" aria-label={`Media de ${card.name}`}>
        <StepButton className="ltm-jump" off={atStart} label={`${card.name}: media inicial`} onPress={() => set(card.startRating)}>Base</StepButton>
        <StepButton className="ltm-step" off={atStart} label={`Bajar la media de ${card.name}`} onPress={() => set(rating - 1)}>
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5h6" /></svg>
        </StepButton>
        <output className="ltm-ovr">
          <span className="sr-only">{card.name}: media </span>
          <b>{rating}</b>
          <span aria-hidden="true">media</span>
        </output>
        <StepButton className="ltm-step" off={atMax} label={`Subir la media de ${card.name}`} onPress={() => set(rating + 1)}>
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5h6M5 2v6" /></svg>
        </StepButton>
        <StepButton className="ltm-jump" off={atMax} label={`${card.name}: media máxima`} onPress={() => set(card.maxRating)}>Máx.</StepButton>
      </div>

      <div className="ltm-stat-group">
        <h3 className="ltm-stat-title">Puntos</h3>
        <dl className="ltm-cost">
          <div><dt>Acumulado</dt><dd className="ltm-spent">{points(spent)}</dd></div>
          <div><dt>Siguiente +1</dt><dd>{atMax ? 'Máxima' : points(next)}</dd></div>
          <div><dt>Hasta {card.maxRating}</dt><dd>{points(left)}</dd></div>
        </dl>
        {spent !== null && total !== null && total > 0 && (
          <div
            className="ltm-bar"
            role="progressbar"
            aria-label={`Puntos gastados en ${card.name}`}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={spent}
            aria-valuetext={`${formatPoints(spent)} de ${formatPoints(total)} puntos`}
          >
            <span style={{ transform: `scaleX(${spent / total})` }} />
          </div>
        )}
      </div>

      <StatGroup title="Stats FC" rows={stats.filter((s) => FC_KEYS.has(s.key))} />
      <StatGroup title="Stats del juego" rows={stats.filter((s) => !FC_KEYS.has(s.key))} />
    </article>
  );
});
