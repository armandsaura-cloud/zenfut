import type { KeyboardEvent } from 'react';
import type { FatalMode } from '../../engine/fatal';

interface ModeDef { id: FatalMode; label: string; help: string }

const MODES: readonly ModeDef[] = [
  {
    id: 'sim', label: 'Fatal Sim',
    help: 'Duelos automáticos al azar por línea: batallas de Control en el medio y Ataque contra Defensa.',
  },
  {
    id: 'myclub', label: 'Fatal My Club',
    help: '10 duelos alternos (y el 11 si hay empate), cada jugador una sola vez: tú eliges jugador y estadística. Con la plantilla, una guía te dice qué jugar en cada duelo.',
  },
];

interface Props { mode: FatalMode; onChange: (mode: FatalMode) => void }

/** Segmented control (radio group with arrow-key navigation) for the Fatal mode. */
export function ModeSelector({ mode, onChange }: Props) {
  const current = MODES.find((m) => m.id === mode) ?? MODES[0];

  const handleKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = MODES[(MODES.indexOf(current) + step + MODES.length) % MODES.length];
    onChange(next.id);
    (e.currentTarget.parentElement?.querySelector(`[data-mode="${next.id}"]`) as HTMLElement | null)?.focus();
  };

  return (
    <div className="gen-field">
      <div className="gen-label" id="gen-mode-label">Modo</div>
      <div className="gen-seg" role="radiogroup" aria-labelledby="gen-mode-label">
        {MODES.map((m) => (
          <button
            key={m.id} type="button" role="radio" data-mode={m.id} aria-checked={m.id === mode}
            tabIndex={m.id === mode ? 0 : -1} className={m.id === mode ? 'on' : ''}
            onClick={() => onChange(m.id)} onKeyDown={handleKey}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="gen-help">{current.help}</p>
    </div>
  );
}
