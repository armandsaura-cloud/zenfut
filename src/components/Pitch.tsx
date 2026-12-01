import { useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import gsap from 'gsap';
import { Card } from './Card';
import type { CardStyle, Player } from '../data/types';
import { pitchUrl, prefersReducedMotion } from '../lib/cards/assets';
import { cardWidthFraction, slotCoordinates, type PitchPoint } from '../lib/generator/formationLayout';
import { useElementWidth } from '../lib/platform/useElementWidth';

const FALLBACK_WIDTH = 540;
const STAGGER_S = 0.045;

/** Position of a slot; rows nearer the opponent goal stack above the ones behind them so their chips stay visible. */
const slotStyle = (point: PitchPoint): CSSProperties =>
  ({ left: `${point.x * 100}%`, top: `${point.y * 100}%`, '--z': Math.round((1 - point.y) * 100) }) as CSSProperties;

interface Props {
  slots: readonly string[];
  /** A null entry is an empty slot (the card-swap editor renders a placeholder there via `renderEmpty`). */
  squad: readonly (Player | null)[];
  cardStyles: Record<string, CardStyle>;
  /** Chip row under the card in slot `index` (chemistry diamonds, duel values…). */
  renderChips: (index: number) => ReactNode;
  /** Changing this value replays the entrance animation (new run or another option). */
  animateKey: string;
  /** Optional controls drawn over the card in slot `index` (e.g. the card-swap remove button). */
  overlay?: (index: number, player: Player) => ReactNode;
  /** What to render in an empty slot (null entry); without it an empty slot is blank. */
  renderEmpty?: (index: number) => ReactNode;
}

/** Vertical pitch with the 11 cards laid out by formation and a chip row under each card. */
export function Pitch({ slots, squad, cardStyles, renderChips, animateKey, overlay, renderEmpty }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref, FALLBACK_WIDTH);
  const points = useMemo(() => slotCoordinates(slots), [slots]);
  const cardWidth = Math.round(width * cardWidthFraction(slots));

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return undefined;
    const ctx = gsap.context(() => {
      const targets = gsap.utils.toArray<HTMLElement>('.gen-slot-inner');
      gsap.fromTo(
        targets,
        { autoAlpha: 0, y: 18, scale: 0.9 },
        {
          autoAlpha: 1, y: 0, scale: 1, duration: 0.45, ease: 'power2.out', stagger: STAGGER_S,
          onComplete: () => { gsap.set(targets, { clearProps: 'transform,opacity,visibility' }); },
        },
      );
    }, el);
    return () => ctx.revert();
  }, [animateKey]);

  return (
    <div ref={ref} className="gen-pitch" role="group" aria-label="Alineación sobre el campo" style={{ backgroundImage: `url(${pitchUrl()})` }}>
      {squad.map((p, i) => (
        <div key={p ? p.id : `empty-${i}`} className="gen-slot" style={slotStyle(points[i])}>
          <div className="gen-slot-inner" style={{ '--card-w': `${cardWidth}px` } as CSSProperties}>
            {p ? (
              <>
                <Card player={p} style={cardStyles[p.cardBg]} width={cardWidth} />
                {overlay?.(i, p)}
                {renderChips(i)}
              </>
            ) : (
              renderEmpty?.(i)
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
