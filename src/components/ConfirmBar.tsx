import { useEffect, useRef, type ReactNode } from 'react';

interface Props {
  /** What will happen and what is lost, in plain words. */
  question: ReactNode;
  /** Label of the button that goes ahead ("Sí, …"). */
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * In-panel confirmation for an action that cannot be undone from the app: the question with "Sí, …" and "Cancelar".
 * Focus starts on "Cancelar", so a stray Enter never confirms.
 */
export function ConfirmBar({ question, confirmLabel, onConfirm, onCancel }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancelRef.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="updates-confirm" role="alert">
      <p>{question}</p>
      <div className="updates-actions">
        <button type="button" className="updates-danger" onClick={onConfirm}>{confirmLabel}</button>
        <button type="button" ref={cancelRef} className="updates-secondary" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}
