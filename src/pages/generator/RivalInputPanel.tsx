import { useId, useMemo, useState } from 'react';
import type { Player } from '../../data/types';
import { faceUrl, hideOnError } from '../../lib/cards/assets';
import { searchLockable, type LockIndexEntry } from '../../lib/generator/lockedPlayers';
import { cardLabel, strongest, type KnownRival } from '../../lib/guide/rivalCandidates';
import type { HintEntry, HintKind, RivalHint } from '../../lib/guide/rivalHints';
import { RivalHintPicker } from './RivalHintPicker';

/** What the rival input needs from the match: the searchable cards and the narrowing helpers. */
export interface RivalTools {
  hintIndex: readonly HintEntry[];
  /** Pitch positions to choose the slot from. */
  slots: readonly string[];
  /** Name index of the cards the rival may play (under its OVR cap). */
  knownIndex: readonly LockIndexEntry[];
  /** Cards that can play the slot and match the attribute (null while nothing narrows them). */
  candidatesOf: (slot: string | undefined, hints: readonly RivalHint[]) => readonly Player[] | null;
  /** "Espart 96" for a card id. */
  labelOf: (id: string) => string;
}

export interface RivalSelection { slot?: string; hints: readonly RivalHint[]; known?: KnownRival }

interface Props {
  tools: RivalTools;
  value: RivalSelection;
  onSlot: (slot: string | undefined) => void;
  onHint: (kind: HintKind, hint: RivalHint | null) => void;
  onKnown: (known: KnownRival | undefined) => void;
}

type Mode = 'clue' | 'known';
const MODES: readonly { value: Mode; label: string }[] = [
  { value: 'known', label: 'Sé qué carta es' },
  { value: 'clue', label: 'Acotar' },
];
const SUMMARY_SHOWN = 4;
const HINT_KINDS: readonly HintKind[] = ['nation', 'league', 'club', 'icon', 'hero'];

const CloseIcon = () => <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" /></svg>;

/** "Sé qué carta es": a name search over the cards the rival may play; the pick is the card it plays. */
function KnownCard({ tools, value, onKnown }: { tools: RivalTools; value?: KnownRival; onKnown: Props['onKnown'] }) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchLockable(tools.knownIndex, query), [tools.knownIndex, query]);
  const inputId = useId();
  if (value) {
    return (
      <div className="guide-hint">
        <span className="guide-hint-label">Carta del rival</span>
        <span className="guide-hint-chip">
          <span>{value.label}</span>
          <button type="button" className="gen-x" aria-label={`Quitar la carta ${value.label}`} onClick={() => onKnown(undefined)}>
            <CloseIcon />
          </button>
        </span>
      </div>
    );
  }
  const noMatch = query.trim().length >= 2 && results.length === 0;
  return (
    <div className="guide-hint">
      <label className="guide-hint-label" htmlFor={inputId}>Carta del rival</label>
      <input
        id={inputId} type="search" className="gen-lock-search" value={query} placeholder="Nombre del jugador…"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results.length) {
            e.preventDefault();
            onKnown({ id: results[0].id, label: cardLabel(results[0]) });
          }
        }}
      />
      {results.length > 0 && (
        <ul className="guide-hint-results" aria-label="Cartas encontradas">
          {results.map((p) => (
            <li key={p.id}>
              <button type="button" className="guide-card-row" onClick={() => onKnown({ id: p.id, label: cardLabel(p) })}>
                <img src={faceUrl(p.face)} alt="" width={22} height={22} loading="lazy" onError={hideOnError} />
                <span className="guide-hint-name">{p.name}</span>
                <small>{p.rating} · {p.pos}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className={noMatch ? 'gen-help' : 'sr-only'} role="status">
        {noMatch ? `Ninguna carta con «${query.trim()}» bajo el tope del rival.` : ''}
      </p>
    </div>
  );
}

/** Step 1 of "Acotar": the slot of the pitch where the rival has the card. */
function SlotGrid({ slots, value, onSlot }: { slots: readonly string[]; value?: string; onSlot: Props['onSlot'] }) {
  const labelId = useId();
  return (
    <div className="guide-hint">
      <span className="guide-hint-label" id={labelId}>1. Posición de su carta en el campo</span>
      <div className="guide-slots" role="group" aria-labelledby={labelId}>
        {slots.map((s) => (
          <button
            key={s} type="button" className={`guide-chipbtn${value === s ? ' on' : ''}`} aria-pressed={value === s}
            onClick={() => onSlot(value === s ? undefined : s)}
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

/** How many cards remain after narrowing, and the strongest of them. */
function Candidates({ cards }: { cards: readonly Player[] }) {
  if (!cards.length) return <p className="gen-help" role="status">Ninguna carta cumple eso bajo el tope del rival.</p>;
  const top = strongest(cards, SUMMARY_SHOWN).map(cardLabel).join(', ');
  const n = cards.length;
  return (
    <p className="guide-cands" role="status">
      Posibles: <b>{n} {n === 1 ? 'carta' : 'cartas'}</b> — {top}{n > SUMMARY_SHOWN ? '…' : ''}
    </p>
  );
}

/** What the user knows about the rival card: the exact card, or its slot and an attribute to narrow it down. */
export function RivalInputPanel({ tools, value, onSlot, onHint, onKnown }: Props) {
  const [mode, setMode] = useState<Mode>(value.known ? 'known' : 'clue');
  const labelId = useId();
  const cards = tools.candidatesOf(value.slot, value.hints);
  const change = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    onKnown(undefined);
    onSlot(undefined);
    HINT_KINDS.forEach((k) => onHint(k, null));
  };
  return (
    <div className="guide-block">
      <p className="guide-q" id={labelId}>¿Qué sabes de su carta? <small>(opcional)</small></p>
      <div className="guide-modes" role="group" aria-labelledby={labelId}>
        {MODES.map((m) => (
          <button
            key={m.value} type="button" aria-pressed={mode === m.value}
            className={`guide-btn${mode === m.value ? ' on' : ''}`} onClick={() => change(m.value)}
          >
            {m.label}
          </button>
        ))}
      </div>
      {mode === 'known' ? (
        <KnownCard tools={tools} value={value.known} onKnown={onKnown} />
      ) : (
        <>
          <SlotGrid slots={tools.slots} value={value.slot} onSlot={onSlot} />
          <RivalHintPicker index={tools.hintIndex} value={value.hints} onChange={onHint} label="2. País, liga o club" />
          {cards && <Candidates cards={cards} />}
        </>
      )}
    </div>
  );
}
