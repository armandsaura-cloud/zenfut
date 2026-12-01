import { useState, type ReactNode, type RefObject } from 'react';
import { auroraArrivalActive } from '../lib/motion/auroraTransition';
import '../styles/aurora.css';

interface Props {
  className?: string;
  children: ReactNode;
  /** The detail's root element (e.g. the scope of its Escape handling). */
  rootRef?: RefObject<HTMLDivElement>;
}

/**
 * Root of a plantilla detail. When the detail was opened through the aurora transition (tile / "Ver plantilla" click) it
 * gets `aurora-enter` for this mount only: the content emerges from blur and the hero box gets a travelling rim light.
 * Back navigation, tab switches and any other way of arriving render it plain.
 */
export function AuroraArrive({ className, children, rootRef }: Props) {
  const [arrived] = useState(auroraArrivalActive);
  return <div ref={rootRef} className={`${className ?? ''}${arrived ? ' aurora-enter' : ''}`.trim()}>{children}</div>;
}
