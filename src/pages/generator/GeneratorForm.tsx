import { RangeSlider } from '../../components/RangeSlider';
import type { Formation, Lookups, Player } from '../../data/types';
import type { LockIndexEntry } from '../../lib/generator/lockedPlayers';
import { OVR_BOUNDS, type GeneratorFormState } from '../../lib/generator/generatorForm';
import type { FilterOptions } from '../players/filterOptions';
import { BonusEditor } from './BonusEditor';
import { FormationPicker } from './FormationPicker';
import { LockedPlayers } from './LockedPlayers';
import { ModeSelector } from './ModeSelector';
import { RunControls } from './RunControls';
import type { GeneratorRun } from './useGenerator';

interface Props {
  form: GeneratorFormState;
  formations: readonly Formation[];
  options: FilterOptions;
  /** LTM cards at the ratings saved on the LTM page (they enter the user's pool like that). */
  ltmCards: readonly Player[];
  /** Mini search of locked cards: searchable cards, the locked ones and those now outside the rating range. */
  lock: { index: readonly LockIndexEntry[]; locked: readonly Player[]; outside: readonly Player[]; lookups: Lookups };
  run: Pick<GeneratorRun, 'status' | 'progress' | 'error' | 'cancel'>;
  onPatch: (patch: Partial<GeneratorFormState>) => void;
  onRun: () => void;
  className?: string;
}

/** Left panel: every generator parameter plus the run controls (always visible at the bottom). */
export function GeneratorForm({ form, formations, options, ltmCards, lock, run, onPatch, onRun, className = '' }: Props) {
  return (
    <aside className={`gen-form panel ${className}`.trim()} aria-label="Parámetros del generador">
      <div className="gen-form-body">
        <ModeSelector mode={form.mode} onChange={(mode) => onPatch({ mode })} />
        <FormationPicker formations={formations} value={form.formationName} onChange={(formationName) => onPatch({ formationName })} />
        <BonusEditor bonuses={form.bonuses} options={options} onChange={(bonuses) => onPatch({ bonuses })} />
        <div className="gen-field">
          <RangeSlider
            label="valoración por jugador" min={OVR_BOUNDS.min} max={OVR_BOUNDS.max} value={form.ovr}
            onChange={(ovr) => onPatch({ ovr })}
            summary={(lo, hi) => <>Cada jugador entre <b>{lo}</b> y <b>{hi}</b></>}
          />
          {ltmCards.length > 0 && (
            <p className="gen-help">
              Cartas LTM con tu media: {ltmCards.map((p) => `${p.name} ${p.rating}`).join(' · ')}. Se cambian en Cartas LTM.
            </p>
          )}
        </div>
        <LockedPlayers
          index={lock.index} locked={lock.locked} outside={lock.outside} range={form.ovr} lookups={lock.lookups}
          onChange={(locked) => onPatch({ locked })}
        />
      </div>
      <RunControls status={run.status} progress={run.progress} error={run.error} onRun={onRun} onCancel={run.cancel} hasLocks={lock.locked.length > lock.outside.length} />
    </aside>
  );
}
