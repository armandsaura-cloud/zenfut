import { BONUS_MAX, BONUS_MIN, formatSigned } from '../../lib/generator/generatorForm';

interface Props {
  /** Visible label ("Ataque"). */
  label: string;
  /** Extra context for screen readers ("del bonus 2"). */
  context: string;
  value: number;
  onChange: (value: number) => void;
  /** Defaults: the −5..+10 stat bonus range, shown signed ("+3") and coloured by sign. */
  min?: number;
  max?: number;
  signed?: boolean;
}

/** Compact −/+ stepper (a stat bonus by default, or any small whole number such as a count). */
export function Stepper({ label, context, value, onChange, min = BONUS_MIN, max = BONUS_MAX, signed = true }: Props) {
  const name = `${label.toLowerCase()} ${context}`;
  const tone = !signed ? '' : value > 0 ? ' pos' : value < 0 ? ' neg' : '';
  const set = (next: number) => onChange(Math.min(max, Math.max(min, Math.round(next))));
  return (
    <div className="gen-step" role="group" aria-label={signed ? `Bonus de ${name}` : name}>
      <span className="gen-step-label">{label}</span>
      <div className="gen-step-ctl">
        <button type="button" aria-label={`Disminuir ${name}`} disabled={value <= min} onClick={() => set(value - 1)}>
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5h6" /></svg>
        </button>
        <output className={`gen-step-val${tone}`} aria-live="polite">{signed ? formatSigned(value) : value}</output>
        <button type="button" aria-label={`Aumentar ${name}`} disabled={value >= max} onClick={() => set(value + 1)}>
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 5h6M5 2v6" /></svg>
        </button>
      </div>
    </div>
  );
}
