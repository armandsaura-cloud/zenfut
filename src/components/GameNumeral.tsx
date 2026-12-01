import '../styles/gameNumeral.css';

interface Props {
  value: number | string;
  /** `sm` = thinner outline for dense cells (table). */
  small?: boolean;
  className?: string;
}

/** Number drawn like the game's numerals (upright, outlined, glowing). Takes its colour from the CSS variable --c / --gn. */
export function GameNumeral({ value, small = false, className }: Props) {
  return <b className={`gnum${small ? ' gnum--sm' : ''}${className ? ` ${className}` : ''}`} data-text={value}>{value}</b>;
}
