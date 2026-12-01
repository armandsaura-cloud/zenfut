import { useId, useMemo } from 'react';
import type { Formation } from '../../data/types';
import { slotCoordinates } from '../../lib/generator/formationLayout';
import { AUTO_FORMATION } from '../../lib/generator/generatorForm';

const VIEW_W = 64;
const VIEW_H = 82;
const DOT_R = 3.3;

/** Tiny top-down preview of the formation (one dot per slot, goalkeeper highlighted). */
function FormationDots({ formation }: { formation: Formation }) {
  const points = useMemo(() => slotCoordinates(formation.slots), [formation.slots]);
  return (
    <svg
      className="gen-dots" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="img"
      aria-label={`Vista previa de la formación ${formation.name}`}
    >
      <rect x="1" y="1" width={VIEW_W - 2} height={VIEW_H - 2} rx="5" className="gen-dots-pitch" />
      <line x1="1" x2={VIEW_W - 1} y1={VIEW_H / 2} y2={VIEW_H / 2} className="gen-dots-line" />
      <circle cx={VIEW_W / 2} cy={VIEW_H / 2} r="7" className="gen-dots-line" />
      {points.map((p, i) => (
        <circle
          key={`${formation.slots[i]}-${i}`} cx={p.x * VIEW_W} cy={p.y * VIEW_H} r={DOT_R}
          className={formation.slots[i] === 'GK' ? 'gen-dot gk' : 'gen-dot'}
        />
      ))}
    </svg>
  );
}

interface Props {
  formations: readonly Formation[];
  /** A formation name, or AUTO_FORMATION to let the generator pick the best one. */
  value: string;
  onChange: (name: string) => void;
}

export function FormationPicker({ formations, value, onChange }: Props) {
  const id = useId();
  const helpId = useId();
  const selected = value === AUTO_FORMATION ? null : formations.find((f) => f.name === value) ?? formations[0];
  return (
    <div className="gen-field">
      <label className="gen-label" htmlFor={id}>Formación</label>
      <div className="gen-formation">
        <select
          id={id} className="gen-select" value={selected?.name ?? AUTO_FORMATION} aria-describedby={selected ? undefined : helpId}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value={AUTO_FORMATION}>Mejor formación (automática)</option>
          {formations.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
        </select>
        {selected ? <FormationDots formation={selected} /> : <span className="gen-auto" aria-hidden="true">AUTO</span>}
      </div>
      {!selected && (
        <p id={helpId} className="gen-help">Se prueban las {formations.length} formaciones y se queda la que más partidos gana.</p>
      )}
    </div>
  );
}
