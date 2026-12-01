import type { CSSProperties } from 'react';
import { GameNumeral } from '../GameNumeral';

/**
 * Pop-art loaders (gold glow, CSS-only motion: transform / opacity only). All decorative (aria-hidden): the status
 * text lives next to them. Styles: styles/popart.css (BreathLoader's rings: styles/motion.css).
 */

interface LoaderProps {
  /** Side in px. */
  size?: number;
  className?: string;
}

const DOT_COUNT = 12;
const DOT_RING_RADIUS = 18.5;
const DOTS = Array.from({ length: DOT_COUNT }, (_, i) => {
  const angle = (i / DOT_COUNT) * Math.PI * 2;
  return { i, x: 22 + Math.sin(angle) * DOT_RING_RADIUS, y: 22 - Math.cos(angle) * DOT_RING_RADIUS };
});

/** Blocks shuffle: three squares slide around a 2x2 grid through the empty slot (the plantilla pieces arranging). */
export function BlocksLoader({ size = 26, className = '' }: LoaderProps) {
  return (
    <span className={`pa-loader pa-blocks ${className}`.trim()} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 17 17" focusable="false">
        <rect className="pa-blk pa-blk-a" width="8" height="8" rx="1.8" />
        <rect className="pa-blk pa-blk-b" width="8" height="8" rx="1.8" />
        <rect className="pa-blk pa-blk-c" width="8" height="8" rx="1.8" />
      </svg>
    </span>
  );
}

/**
 * Ring of 12 dots that scale and fade in a rotating wave (no arc). With `percent` the progress number sits inside the
 * ring (game numeral, gold); without it only the dots animate. role/aria stay on the status text next to it.
 */
export function DotsLoader({ size = 72, percent, className = '' }: LoaderProps & { percent?: number }) {
  const label = percent == null ? null : Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <span className={`pa-loader pa-dots ${className}`.trim()} style={{ width: size, height: size, '--pa-size': `${size}px` } as CSSProperties} aria-hidden="true">
      <svg viewBox="0 0 44 44" focusable="false">
        {DOTS.map((d) => (
          <circle key={d.i} className="pa-dot" cx={d.x.toFixed(2)} cy={d.y.toFixed(2)} r="2.5" style={{ animationDelay: `${(-d.i * 0.1).toFixed(1)}s` }} />
        ))}
      </svg>
      {label != null && <span className="pa-dots-pct" style={{ '--pa-k': label >= 100 ? 0.25 : 0.33 } as CSSProperties}><GameNumeral value={label} /><b>%</b></span>}
    </span>
  );
}
