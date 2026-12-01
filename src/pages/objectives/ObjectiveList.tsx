import { Card } from '../../components/Card';
import type { DataBundle, ObjectiveGroup } from '../../data/types';
import { doneCount, groupRewardCard, type ObjectivesDone, type ObjectivesTab } from '../../lib/objectives/objectives';

const THUMB_WIDTH = 40;
export const TAB_LABELS: Readonly<Record<ObjectivesTab, string>> = { new: 'Nuevos', pending: 'Sin completar', done: 'Completados' };
const TABS: readonly ObjectivesTab[] = ['new', 'pending', 'done'];

interface Props {
  className?: string;
  data: DataBundle;
  tab: ObjectivesTab;
  counts: Readonly<Record<ObjectivesTab, number>>;
  groups: readonly ObjectiveGroup[];
  done: ObjectivesDone;
  selectedId: string | null;
  onTab: (tab: ObjectivesTab) => void;
  onSelect: (group: ObjectiveGroup) => void;
}

/** Tabs (Nuevos / Sin completar / Completados) and the list of objective groups with their reward card. */
export function ObjectiveList({ className, data, tab, counts, groups, done, selectedId, onTab, onSelect }: Props) {
  return (
    <nav className={`sbc-list obj-list panel ${className ?? ''}`} aria-label="Grupos de objetivos">
      <div className="obj-tabs" role="tablist" aria-label="Filtro de grupos">
        {TABS.map((t) => (
          <button
            key={t} type="button" role="tab" aria-selected={t === tab} className={`obj-tab${t === tab ? ' on' : ''}`}
            onClick={() => onTab(t)}
          >
            {TAB_LABELS[t]}<span className="obj-tab-n">{counts[t]}</span>
          </button>
        ))}
      </div>
      <ul className="obj-groups">
        {groups.length === 0 && <li className="sbc-empty">{EMPTY_TEXT[tab]}</li>}
        {groups.map((g) => {
          const card = groupRewardCard(g, data.byId);
          const selected = g.id === selectedId;
          return (
            <li key={g.id}>
              <button
                type="button" className={`sbc-row obj-row${selected ? ' on' : ''}`} aria-current={selected ? 'true' : undefined}
                onClick={() => onSelect(g)}
              >
                <span className="obj-thumb">
                  {card && <Card player={card} style={data.cardStyles[card.cardBg]} width={THUMB_WIDTH} interactive={false} />}
                </span>
                <span className="sbc-row-text">
                  <span className="sbc-row-name">{g.name}</span>
                  <span className="sbc-row-sub">{g.categoryName}</span>
                </span>
                <span className="sbc-pill" title="Objetivos completados">{doneCount(g, done)}/{g.needed}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const EMPTY_TEXT: Readonly<Record<ObjectivesTab, string>> = {
  new: 'No hay grupos nuevos esta semana.',
  pending: 'No tienes grupos sin completar.',
  done: 'Todavía no has completado ningún grupo.',
};
