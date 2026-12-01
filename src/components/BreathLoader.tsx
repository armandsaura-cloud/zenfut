import { DotsLoader } from './popart/PopLoaders';
import '../styles/popart.css';

interface Props {
  /** Diameter in px. */
  size?: number;
  /** Progress 0-100 shown inside the ring when known. */
  percent?: number;
  className?: string;
}

/** The app's generic wait: a ring of 12 gold dots (with the % inside when there is progress). Decorative: put the status text next to it. */
export function BreathLoader({ size = 72, percent, className = '' }: Props) {
  return <DotsLoader size={size} percent={percent} className={`breath-loader ${className}`.trim()} />;
}
