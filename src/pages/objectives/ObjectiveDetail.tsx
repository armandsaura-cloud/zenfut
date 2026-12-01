import { useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { Card } from '../../components/Card';
import type { DataBundle, ObjectiveGroup } from '../../data/types';
import { prefersReducedMotion } from '../../lib/cards/assets';
import { doneCount, extraRewards, groupRewardCard, type ObjectivesDone } from '../../lib/objectives/objectives';
import { usePlayerSheet } from '../players/usePlayerSheet';
import { RewardList } from '../sbcs/RewardList';
import { TaskPanel } from './TaskPanel';

const HERO_CARD_WIDTH = 104;

interface Props {
  group: ObjectiveGroup;
  data: DataBundle;
  done: ObjectivesDone;
  onToggle: (groupId: string, taskId: number) => void;
}

/** One group: reward card, group rewards, progress and one panel per objective. */
export function ObjectiveDetail({ group, data, done, onToggle }: Props) {
  const ref = useRef<HTMLElement>(null);
  const sheet = usePlayerSheet(data);
  const card = groupRewardCard(group, data.byId);
  const count = doneCount(group, done);
  const marked = done[group.id] ?? [];

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return undefined;
    const tween = gsap.fromTo(el, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.35, ease: 'power2.out', clearProps: 'all' });
    return () => { tween.kill(); };
  }, []);

  return (
    <article ref={ref} className="sbc-detail" aria-labelledby="obj-title" {...sheet.bind}>
      <header className="sbc-hero obj-hero panel">
        {card && <Card player={card} style={data.cardStyles[card.cardBg]} width={HERO_CARD_WIDTH} interactive={false} onClick={sheet.open} />}
        <div className="sbc-hero-text obj-hero-text">
          <p className="sbc-crumb">{group.categoryName}</p>
          <h2 id="obj-title" className="sbc-title">{group.name}</h2>
          <p className="sbc-desc">
            Completa {group.needed} de los {group.tasks.length} objetivos para conseguir la carta y las recompensas del grupo.
          </p>
          <div className="obj-progress">
            <span className="obj-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (count / group.needed) * 100)}%` }} /></span>
            <b>{count}/{group.needed} objetivos</b>
          </div>
        </div>
      </header>
      <div className="sbc-body">
        <ul className="obj-tasks" aria-label="Objetivos">
          {group.tasks.map((t) => (
            <TaskPanel key={t.id} task={t} done={marked.includes(t.id)} data={data} onToggle={() => onToggle(group.id, t.id)} />
          ))}
        </ul>
        <aside className="sbc-aside">
          <RewardList
            title="Recompensas del grupo" rewards={[...group.rewards.filter((r) => r.type === 'card'), ...extraRewards(group)]} data={data}
            note={`Al completar ${group.needed} objetivos.`} onOpenCard={sheet.open}
          />
        </aside>
      </div>
      {sheet.sheet}
    </article>
  );
}
