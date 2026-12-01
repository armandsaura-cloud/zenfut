import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { CardStyle, Player } from '../data/types';
import { canPlay, isIcon } from '../engine/chemistry';
import { myClubReserve, type Bonus, type FatalMode } from '../engine/fatal';
import { replacementCandidates } from '../engine/replacements';
import { describeSquad } from '../lib/generator/generatorView';
import { useMissingCards } from '../lib/generator/missingCards';
import { useTeamImpact } from '../lib/generator/useTeamImpact';
import type { RivalSource } from '../workers/packsProtocol';
import { Pitch } from './Pitch';
import { SwapPicker } from './SwapPicker';
import { SlotChips } from '../pages/generator/SlotChips';

interface Props {
  slots: readonly string[];
  players: readonly Player[];
  /** The cards the user can choose from (their collection, LTM at saved rating); used for replacements and search. */
  pool: readonly Player[];
  bonuses: readonly Bonus[];
  mode: FatalMode;
  cardStyles: Record<string, CardStyle>;
  animateKey: string;
  /** Cards the user fixed in the advanced creator: they cannot be removed. */
  lockedIds?: ReadonlySet<string>;
  onChange: (players: Player[]) => void;
  /** What sits beside the pitch (summary, bonuses…); the replacement list takes its place while it is open. */
  aside: ReactNode;
  /** Icon limit of the plantilla (Fatal My Club with a cap: 5): replacements and search never go over it. */
  maxIcons?: number;
  /** What the Sim "equipo" badges need to rebuild the generator's rivals (inside a worker). */
  rivalSource?: RivalSource;
  /** Layout of the pitch + side column, and of the side column itself. */
  className?: string;
  asideClassName?: string;
  /** Only look: no × / "No la tengo" buttons and no swap list (the Best squads). */
  readOnly?: boolean;
  /** A small label drawn over a card (e.g. which evo made it); only for readOnly squads. */
  cardTag?: (index: number, player: Player) => ReactNode;
}

const SEARCH_MAX = 12;

/**
 * The generated squad on the pitch, editable, one card at a time. The × on a card removes it (leaving a grey "+" slot)
 * and opens the list of every card that keeps chemistry 33 there (highest effective stat first, plus a name search).
 * Another × switches to that card; closing the list puts the card back. The "No la tengo" button beside the × marks the
 * card as missing (the user does not own it) and removes it; the list never offers a missing card.
 */
export function EditableSquad({
  slots, players, pool, bonuses, mode, cardStyles, animateKey, lockedIds, onChange, aside, className = 'es', asideClassName = 'es-aside',
  maxIcons = Number.POSITIVE_INFINITY, rivalSource, readOnly = false, cardTag,
}: Props) {
  const [slot, setSlot] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState<{ slot: number; id: string; name: string } | null>(null);
  const missing = useMissingCards();
  const view = useMemo(() => describeSquad(slots, players, bonuses), [slots, players, bonuses]);
  const shown = useMemo(() => players.map((p, i) => (i === slot ? null : p)), [players, slot]);
  const open = slot !== null;
  // My Club: the card kept for duel 11 (left out of the 10 duels), marked on the pitch.
  const duel11 = useMemo(() => (mode === 'myclub' ? myClubReserve(view.cards) : -1), [mode, view.cards]);

  const options = useMemo(
    () => (slot !== null ? replacementCandidates(pool, slots, shown, slot, bonuses, maxIcons, missing.set) : []),
    [slot, pool, slots, shown, bonuses, maxIcons, missing.set],
  );
  const optionCards = useMemo(() => options.map((o) => o.card), [options]);
  // What each listed card does to the whole team (the list itself stays sorted by the card's best stat).
  const impact = useTeamImpact({ open, slots, squad: players, slot, options: optionCards, bonuses, mode, rivalSource });
  const results = useMemo(() => {
    if (slot === null || query.trim().length < 2) return [];
    const q = query.trim().toLowerCase();
    const others = players.filter((_, i) => i !== slot);
    const used = new Set(others.map((p) => p.baseId));
    const iconRoom = others.filter(isIcon).length < maxIcons;
    return pool.filter((p) => canPlay(p, slots[slot]) && !used.has(p.baseId) && (iconRoom || !isIcon(p)) && !missing.set.has(p.id) && p.name.toLowerCase().includes(q))
      .sort((a, b) => b.rating - a.rating).slice(0, SEARCH_MAX);
  }, [slot, query, pool, slots, players, maxIcons, missing.set]);

  const restore = useCallback(() => { setSlot(null); setQuery(''); setNotice(null); }, []);
  const choose = (card: Player) => { if (slot !== null) onChange(players.map((p, j) => (j === slot ? card : p))); restore(); };
  const remove = (i: number) => { setSlot(i); setQuery(''); };
  const markMissing = (i: number) => {
    missing.add([players[i].id]);
    setNotice({ slot: i, id: players[i].id, name: players[i].name });
    remove(i);
  };
  const undoMissing = () => {
    if (!notice) return;
    missing.remove([notice.id]);
    if (slot === notice.slot) setSlot(null);
    setNotice(null);
  };

  const panel = slot !== null ? (
    <SwapPicker
      slot={slots[slot]} options={options} results={results} currentId={players[slot].id} query={query}
      cardStyles={cardStyles} onQuery={setQuery} onPick={choose} onClose={restore} impact={impact} mode={mode}
    />
  ) : null;

  return (
    <div className={className}>
      <div className="es-pitch">
        <Pitch
          slots={slots} squad={shown} cardStyles={cardStyles} animateKey={animateKey}
          renderChips={(i) => (shown[i] ? <SlotChips chem={view.chem.players[i]} card={view.cards[i]} locked={!!lockedIds?.has(players[i].id)} duel11={i === duel11} /> : null)}
          overlay={(i) => (readOnly ? cardTag?.(i, players[i]) ?? null : lockedIds?.has(players[i].id) ? null : (
            <>
              <button
                type="button" className="es-missing" title="No tengo esta carta: no se usará en el generador"
                aria-label={`Marcar ${players[i].name} como carta faltante`} onClick={() => markMissing(i)}
              >
                <span className="es-missing-icon" aria-hidden="true">⊘</span>
                <span className="es-missing-text">No la tengo</span>
              </button>
              <button type="button" className="es-remove" title="Cambiar carta" aria-label={`Cambiar ${players[i].name}`} onClick={() => remove(i)}>×</button>
            </>
          ))}
          renderEmpty={(i) => (
            <button
              type="button" className="es-slot on" aria-label={`Elegir carta para ${slots[i]}`} aria-expanded={open}
              onClick={() => remove(i)}
            >
              <span aria-hidden="true">+</span>
            </button>
          )}
        />
      </div>
      <div className={asideClassName}>
        {notice && (
          <p className="es-removed es-notice" role="status">
            Marcada como faltante: {notice.name}.
            <button type="button" onClick={undoMissing}>Deshacer</button>
          </p>
        )}
        {panel ?? aside}
      </div>
    </div>
  );
}
