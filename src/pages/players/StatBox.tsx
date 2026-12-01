import { GameNumeral } from '../../components/GameNumeral';
import { statTier } from '../../lib/cards/playerTable';

interface Props {
  value: number;
  /** Larger filled variant used for the overall rating. */
  big?: boolean;
}

/** Value box coloured by tier (>=90 teal ... <60 red). Colour is never the only cue: the number is always shown. */
export function StatBox({ value, big = false }: Props) {
  return <span className={`pl-stat pl-stat--${statTier(value)}${big ? ' pl-stat--big' : ''}`}><GameNumeral value={value} small={!big} /></span>;
}
