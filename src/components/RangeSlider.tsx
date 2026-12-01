import type { ChangeEvent, CSSProperties, ReactNode } from 'react';
import './RangeSlider.css';

export interface RangeValue { min: number; max: number }

interface Props {
  label: string;
  min: number;
  max: number;
  value: RangeValue;
  onChange: (next: RangeValue) => void;
  /** Replaces the default "label va de a a b" line (e.g. "Cada jugador entre a y b"). */
  summary?: (lo: number, hi: number) => ReactNode;
}

const fraction = (v: number, min: number, max: number): number => (max > min ? (v - min) / (max - min) : 0);

/**
 * Dual-thumb integer range slider: two native range inputs overlaid on one track
 * (keyboard, screen-reader and touch support for free). Thumbs can touch but never cross.
 */
export function RangeSlider({ label, min, max, value, onChange, summary }: Props) {
  const lo = Math.min(Math.max(value.min, min), max);
  const hi = Math.max(Math.min(value.max, max), lo);
  const style = { '--from': fraction(lo, min, max), '--to': fraction(hi, min, max) } as CSSProperties;
  // When both thumbs overlap in the upper half, the min thumb must be reachable (max cannot go higher).
  const minOnTop = lo >= (min + max) / 2 && lo === hi;

  const handleMin = (e: ChangeEvent<HTMLInputElement>) => onChange({ min: Math.min(Number(e.target.value), hi), max: hi });
  const handleMax = (e: ChangeEvent<HTMLInputElement>) => onChange({ min: lo, max: Math.max(Number(e.target.value), lo) });

  return (
    <div className="rs" style={style}>
      <div className="rs-title">Rango de {label}</div>
      <div className="rs-text" aria-live="polite">
        {summary ? summary(lo, hi) : <>{label} va de <b>{lo}</b> a <b>{hi}</b></>}
      </div>
      <div className="rs-track">
        <span className="rs-rail" aria-hidden="true" />
        <span className="rs-active" aria-hidden="true" />
        <input
          type="range" className={`rs-input${minOnTop ? ' rs-top' : ''}`} min={min} max={max} step={1}
          value={lo} onChange={handleMin} aria-label={`${label}, valor mínimo`}
        />
        <input
          type="range" className="rs-input" min={min} max={max} step={1}
          value={hi} onChange={handleMax} aria-label={`${label}, valor máximo`}
        />
      </div>
    </div>
  );
}
