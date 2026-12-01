import { FilterPopover } from '../../components/FilterPopover';
import { RangeSlider, type RangeValue } from '../../components/RangeSlider';
import type { Range, StatKey } from '../../lib/cards/playerFilters';
import { STAT_FIELDS } from './filterOptions';

type Ranges = Partial<Record<StatKey, Range>>;

interface Props {
  ranges: Ranges;
  bounds: Record<StatKey, Range>;
  onChange: (next: Ranges) => void;
}

const isNarrowed = (r: Range | undefined, b: Range): boolean => r !== undefined && (r.min > b.min || r.max < b.max);

/** "Stats" chip: one dual-thumb slider per stat. A slider spanning the full bounds removes its filter. */
export function StatsFilter({ ranges, bounds, onChange }: Props) {
  const active = STAT_FIELDS.filter((f) => isNarrowed(ranges[f.key], bounds[f.key])).length;

  const setRange = (key: StatKey, value: RangeValue) => {
    const next: Ranges = { ...ranges };
    if (value.min <= bounds[key].min && value.max >= bounds[key].max) delete next[key];
    else next[key] = value;
    onChange(next);
  };

  return (
    <FilterPopover label="Stats" count={active} width={460}>
      <div className="sf-grid">
        {STAT_FIELDS.map((f) => (
          <RangeSlider
            key={f.key} label={f.label} min={bounds[f.key].min} max={bounds[f.key].max}
            value={ranges[f.key] ?? bounds[f.key]} onChange={(v) => setRange(f.key, v)}
          />
        ))}
      </div>
      <div className="sf-foot">
        <button type="button" className="ms-clear" disabled={active === 0} onClick={() => onChange({})}>Restablecer rangos</button>
      </div>
    </FilterPopover>
  );
}
