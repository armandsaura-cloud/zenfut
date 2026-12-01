import { hideOnError } from '../../lib/cards/assets';
import { HERO_HINT, hintImgSrc, ICON_HINT, type HintEntry, type HintKind, type RivalHint } from '../../lib/guide/rivalHints';
import { HintCombobox } from './HintCombobox';

interface Props {
  index: readonly HintEntry[];
  /** The clues set so far (at most one per kind). */
  value: readonly RivalHint[];
  /** Sets (or clears, with null) the clue of one kind. */
  onChange: (kind: HintKind, hint: RivalHint | null) => void;
  /** Heading of the field group. */
  label?: string;
}

const FIELDS: readonly { kind: 'nation' | 'league' | 'club'; label: string; placeholder: string }[] = [
  { kind: 'nation', label: 'País', placeholder: 'Elegir país…' },
  { kind: 'league', label: 'Liga', placeholder: 'Elegir liga…' },
  { kind: 'club', label: 'Club', placeholder: 'Elegir club…' },
];

const HintImg = ({ hint }: { hint: RivalHint }) => (
  <img src={hintImgSrc(hint)} alt="" width={18} height={18} loading="lazy" onError={hideOnError} />
);

/** Optional clues about the rival card: country, league and club in parallel (all must match), plus icon / hero. */
export function RivalHintPicker({ index, value, onChange, label = 'Pistas del rival' }: Props) {
  const of = (kind: HintKind) => value.find((h) => h.kind === kind);
  const toggle = (hint: RivalHint) => onChange(hint.kind, of(hint.kind) ? null : hint);
  return (
    <div className="guide-hint">
      <span className="guide-hint-label">{label} <small>(opcional, se combinan)</small></span>
      <div className="guide-combos">
        {FIELDS.map((f) => (
          <HintCombobox
            key={f.kind} index={index} kind={f.kind} label={f.label} placeholder={f.placeholder}
            value={of(f.kind)} onChange={(hint) => onChange(f.kind, hint)}
          />
        ))}
      </div>
      <div className="guide-hint-row">
        {[ICON_HINT, HERO_HINT].map((h) => (
          <button
            key={h.kind} type="button" className={`guide-chipbtn${of(h.kind) ? ' on' : ''}`}
            aria-pressed={Boolean(of(h.kind))} onClick={() => toggle(h)}
          >
            <HintImg hint={h} />{h.label}
          </button>
        ))}
      </div>
    </div>
  );
}
