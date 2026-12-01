import { PillTabs, pillPanelId, pillTabId } from '../../components/PillTabs';

export type EvoTab = 'elite' | 'standard' | 'mine';

export interface TabDef { id: EvoTab; label: string; count: number }

interface Props {
  tabs: readonly TabDef[];
  active: EvoTab;
  onSelect: (tab: EvoTab) => void;
}

const PREFIX = 'evo';
export const tabId = (id: EvoTab) => pillTabId(PREFIX, id);
export const panelId = (id: EvoTab) => pillPanelId(PREFIX, id);

/** The evolutions page tabs: label plus how many evolutions each holds. */
export function EvoTabs({ tabs, active, onSelect }: Props) {
  const labelled = tabs.map((t) => ({ id: t.id, label: `${t.label} · ${t.count}` }));
  return <PillTabs idPrefix={PREFIX} ariaLabel="Tipo de evolución" tabs={labelled} active={active} onSelect={onSelect} className="evo-tabs" />;
}
