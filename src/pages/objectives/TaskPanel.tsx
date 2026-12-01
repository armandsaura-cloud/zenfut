import type { DataBundle, ObjectiveTask } from '../../data/types';
import { cardBgUrl, hideOnError, rewardUrl } from '../../lib/cards/assets';
import { objectiveConditionText, taskSentence, taskTitle } from '../../lib/objectives/objectiveText';
import { rewardView } from '../../lib/sbc/rewardText';

const RING_RADIUS = 21;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

interface Props {
  task: ObjectiveTask;
  done: boolean;
  data: DataBundle;
  onToggle: () => void;
}

/** Progress circle of a task: all of it or nothing, since the game's own counters are not readable from here. */
function ProgressRing({ done, needed }: { done: boolean; needed: number }) {
  return (
    <div className={`obj-ring${done ? ' done' : ''}`} role="img" aria-label={`Progreso ${done ? needed : 0} de ${needed}`}>
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle className="obj-ring-track" cx="24" cy="24" r={RING_RADIUS} />
        <circle
          className="obj-ring-fill" cx="24" cy="24" r={RING_RADIUS}
          strokeDasharray={RING_LENGTH} strokeDashoffset={done ? 0 : RING_LENGTH}
        />
      </svg>
      <b>{done ? needed : 0}/{needed}</b>
    </div>
  );
}

function RewardChips({ task, data }: { task: ObjectiveTask; data: DataBundle }) {
  return (
    <ul className="obj-rewards" aria-label="Recompensas del objetivo">
      {task.rewards.map((r, i) => {
        const v = rewardView(r, data.rewards, data.lookups, data.byId);
        return (
          <li key={`${r.type}-${i}`} className="obj-reward" title={v.detail || undefined}>
            {v.img ? (
              <img src={rewardUrl(v.img)} alt="" loading="lazy" onError={hideOnError} />
            ) : v.cardBg ? (
              <img className="obj-reward-bg" src={cardBgUrl(v.cardBg)} alt="" loading="lazy" onError={hideOnError} />
            ) : null}
            <span>{v.title}{v.amount && <em> {v.amount}</em>}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** One objective like the game shows it: progress circle, title, sentence, rewards and its conditions. */
export function TaskPanel({ task, done, data, onToggle }: Props) {
  return (
    <li className={`obj-task panel${done ? ' is-done' : ''}`}>
      <ProgressRing done={done} needed={task.needed} />
      <div className="obj-task-body">
        <div className="obj-task-head">
          <h3 className="obj-task-title">{taskTitle(task.category)}</h3>
          {task.required && <span className="obj-required">Obligatorio</span>}
          <button type="button" className={`obj-check${done ? ' on' : ''}`} aria-pressed={done} onClick={onToggle}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" /></svg>
            {done ? 'Completado' : 'Marcar'}
          </button>
        </div>
        <p className="obj-task-text">{taskSentence(task, data.lookups)}</p>
        <RewardChips task={task} data={data} />
        {task.draftConditions.length > 0 && (
          <ul className="obj-conds" aria-label="Condiciones">
            {task.draftConditions.map((c, i) => {
              const text = objectiveConditionText(c, data.lookups);
              return (
                <li key={`${c.type}-${c.attr}-${i}`} className="obj-cond">
                  {text.icon ? <img src={text.icon} alt="" width={20} height={20} loading="lazy" onError={hideOnError} /> : <span className="sbc-req-dot" aria-hidden="true" />}
                  <span className="obj-cond-text"><span>{text.label}</span>: <b>{text.target}</b></span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </li>
  );
}
