import './PointsNumeral.css';
import { GameNumeral } from './GameNumeral';

interface Props {
  value: number;
  size?: 'sm' | 'md' | 'lg';
  /** Hides the small "PTS" label (when the context already says what the number is). */
  bare?: boolean;
}

/** Points of a plantilla drawn like the game's numerals: heavy upright digits, double gold outline and glow. */
export function PointsNumeral({ value, size = 'md', bare = false }: Props) {
  return (
    <span className={`pts-num ${size}`} role="img" aria-label={`${value} puntos`}>
      <span aria-hidden="true" className="pts-num-v"><GameNumeral value={value} /></span>
      {!bare && <i aria-hidden="true">PTS</i>}
    </span>
  );
}
