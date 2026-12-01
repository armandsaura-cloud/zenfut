import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import type { DataBundle, Sbc } from '../../data/types';
import { evaluateSbc } from '../../engine/sbcConditions';
import { squadSize } from '../../engine/sbcModel';
import { SbcBadge } from '../../components/SbcBadge';
import { prefersReducedMotion } from '../../lib/cards/assets';
import type { SbcSection } from '../../lib/sbc/sbcList';
import { sbcTags } from '../../lib/sbc/sbcText';
import { Requirements } from './Requirements';
import { RewardList } from './RewardList';
import { SolutionView } from './SolutionView';
import type { SolveState } from './useSbcSolver';


const FULL_SQUAD = 11;

interface Props { className?: string; sbc: Sbc; section: SbcSection; data: DataBundle; state: SolveState | null }

/** One SBC: header, solution (pitch or card list), requirements with live check, SBC and group rewards. */
export function SbcDetail({ className, sbc, section, data, state }: Props) {
  const ref = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState(0);
  const result = state?.status === 'done' ? state.result : null;
  const solution = result?.solutions[selected] ?? null;
  const evaluation = useMemo(
    () => (result && solution ? evaluateSbc(sbc.conditions, result.slots, solution.players) : null),
    [result, solution, sbc.conditions],
  );
  const size = squadSize(sbc);
  // A full 11-card squad is drawn on the pitch: on wide windows the pitch gets its own column sized from the window height.
  const hasPitch = result?.slots.length === FULL_SQUAD && solution !== null;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return undefined;
    const tween = gsap.fromTo(el, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.35, ease: 'power2.out', clearProps: 'all' });
    return () => { tween.kill(); };
  }, []);

  const tags = sbcTags(sbc, size);

  return (
    <article ref={ref} className={`sbc-detail ${className ?? ''}`} aria-labelledby="sbc-title">
      <header className="sbc-hero panel">
        <SbcBadge badge={sbc.badge} size={60} />
        <div className="sbc-hero-text">
          <p className="sbc-crumb">{section.title}</p>
          <h2 id="sbc-title" className="sbc-title" tabIndex={-1}>{sbc.name}</h2>
          {sbc.desc && <p className="sbc-desc" lang="en" title={sbc.desc}>{sbc.desc}</p>}
        </div>
        <ul className="sbc-tags">{tags.map((t) => <li key={t}>{t}</li>)}</ul>
      </header>
      <div className={`sbc-body${hasPitch ? ' has-pitch' : ''}`}>
        <div className="sbc-main">
          <SolutionView sbc={sbc} state={state} data={data} selected={selected} onSelect={setSelected} />
        </div>
        <aside className="sbc-aside">
          <Requirements conditions={sbc.conditions} lookups={data.lookups} evaluation={evaluation} size={size} />
          <RewardList title="Recompensas" rewards={sbc.rewards} data={data} />
          {section.group && (
            <RewardList
              title="Recompensa del grupo" rewards={section.group.rewards} data={data}
              note={`Al completar los ${section.group.sbcs.length} SBCs de «${section.title}».`}
            />
          )}
        </aside>
      </div>
    </article>
  );
}
