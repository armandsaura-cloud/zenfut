import { useId, useState } from 'react';
import { DUEL_TYPES, type DuelType, type FatalCard } from '../../engine/fatal';
import type { Advice, GuideStatus, Outcome } from '../../engine/myClubGuide';
import type { GuideSession } from '../../lib/guide/guideSession';
import { coverText, endText, oddsText, STAT_NAME, STAT_SHORT, type CardInfo } from '../../lib/guide/guideText';
import type { KnownRival } from '../../lib/guide/rivalCandidates';
import type { HintKind, RivalHint } from '../../lib/guide/rivalHints';
import { RivalInputPanel, type RivalTools } from './RivalInputPanel';

const RESULTS: readonly { value: Outcome; label: string }[] = [
  { value: 'win', label: 'Gané' },
  { value: 'draw', label: 'Empate' },
  { value: 'loss', label: 'Perdí' },
];
const STAT_LABELS: Readonly<Record<DuelType, string>> = { att: 'Ataque', ctl: 'Control', def: 'Defensa' };

/** The card (and, on my turn, the stat) really played when it was not the advised one. */
export interface Played { cardId: string; type: DuelType }

export interface StepProps {
  status: GuideStatus;
  session: GuideSession;
  /** null while it is being computed (or before the rival stat is known). */
  advice: Advice | null;
  pending: boolean;
  info: (id: string) => CardInfo | undefined;
  rivalTools: RivalTools;
  onRivalStat: (stat: DuelType) => void;
  onHint: (kind: HintKind, hint: RivalHint | null) => void;
  onSlot: (slot: string | undefined) => void;
  onKnown: (known: KnownRival | undefined) => void;
  onResult: (result: Outcome, played: Played | null) => void;
  onReset: () => void;
}

/** "¿Cómo ha ido?": the result of the duel, which also moves the guide to the next one. */
function ResultButtons({ onResult }: { onResult: (result: Outcome) => void }) {
  const labelId = useId();
  return (
    <div className="guide-block">
      <p className="guide-q" id={labelId}>¿Cómo ha ido el duelo?</p>
      <div className="guide-row" role="group" aria-labelledby={labelId}>
        {RESULTS.map((r) => (
          <button key={r.value} type="button" className={`guide-btn ${r.value}`} onClick={() => onResult(r.value)}>
            {r.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The card and stat to play, its duel value, and the simulated chance of winning the match. */
function Pick({ answer, advice, info, labelOf }: { answer: boolean; advice: Advice; info: CardInfo; labelOf: (id: string) => string }) {
  const cover = coverText(advice, info.name, labelOf);
  const stat = <b className={advice.type}>{STAT_NAME[advice.type]}</b>;
  const value = <span className={`guide-val ${advice.type}`}>{info.card[advice.type]}</span>;
  return (
    <div className="guide-pick">
      <p className="guide-pick-main">
        {answer
          ? <>Responde con <b>{info.name}</b> en {stat} {value}</>
          : <>Elige {stat} con <b>{info.name}</b> {value}</>}
      </p>
      {cover && <p className="guide-cover">{cover}</p>}
      <p className="guide-odds">{oddsText(advice)}</p>
    </div>
  );
}

interface OtherProps {
  hand: readonly FatalCard[];
  info: (id: string) => CardInfo | undefined;
  advice: Advice;
  /** My turn: the stat can differ too. On the rival's turn it is always the counter stat. */
  chooseStat: boolean;
  value: Played | null;
  onChange: (played: Played) => void;
}

/** "¿Has jugado otra carta?": record the card really played, so the rest of the guide stays right. */
function OtherCard({ hand, info, advice, chooseStat, value, onChange }: OtherProps) {
  const current = value ?? { cardId: advice.cardId, type: advice.type };
  const changed = current.cardId !== advice.cardId || current.type !== advice.type;
  const picked = info(current.cardId);
  const pickType = (raw: string) => DUEL_TYPES.find((t) => t === raw) ?? current.type;
  return (
    <>
      <details className="guide-other">
        <summary>¿Has jugado otra carta?</summary>
        <div className="guide-other-row">
          <select
            className="guide-select" aria-label="Carta que has jugado" value={current.cardId}
            onChange={(e) => onChange({ ...current, cardId: e.target.value })}
          >
            {hand.map((c) => (
              <option key={c.id} value={c.id}>{info(c.id)?.name ?? c.id} · {STAT_SHORT[current.type]} {c[current.type]}</option>
            ))}
          </select>
          {chooseStat && (
            <select
              className="guide-select" aria-label="Stat que has elegido" value={current.type}
              onChange={(e) => onChange({ ...current, type: pickType(e.target.value) })}
            >
              {DUEL_TYPES.map((t) => <option key={t} value={t}>{STAT_NAME[t]}</option>)}
            </select>
          )}
        </div>
      </details>
      {changed && picked && (
        <p className="guide-note">
          Se apuntará <b>{picked.name}</b> en {STAT_NAME[current.type]} ({picked.card[current.type]}).
        </p>
      )}
    </>
  );
}

const Calculating = () => <p className="guide-calc">Calculando…</p>;

/** Rival turn: the stat it chose, the optional clue, then the card to answer with. */
function RivalTurn(props: StepProps & { played: Played | null; onPlayed: (p: Played) => void }) {
  const { status, session, advice, pending, info, rivalTools, onRivalStat, onHint, onSlot, onKnown, onResult, played, onPlayed } = props;
  const labelId = useId();
  const pickInfo = advice ? info(advice.cardId) : undefined;
  let answer = null;
  if (session.rivalStat) {
    answer = pending || !advice || !pickInfo ? <Calculating /> : (
      <>
        <Pick answer advice={advice} info={pickInfo} labelOf={rivalTools.labelOf} />
        <OtherCard hand={status.hand} info={info} advice={advice} chooseStat={false} value={played} onChange={onPlayed} />
        <ResultButtons onResult={(r) => onResult(r, played)} />
      </>
    );
  }
  return (
    <>
      <div className="guide-block">
        <p className="guide-q" id={labelId}>¿Qué stat ha elegido el rival?</p>
        <div className="guide-row" role="group" aria-labelledby={labelId}>
          {DUEL_TYPES.map((t) => (
            <button
              key={t} type="button" aria-pressed={session.rivalStat === t} aria-label={STAT_LABELS[t]}
              className={`guide-btn ${t}${session.rivalStat === t ? ' on' : ''}`} onClick={() => onRivalStat(t)}
            >
              {STAT_SHORT[t]}
            </button>
          ))}
        </div>
      </div>
      <RivalInputPanel
        tools={rivalTools} value={{ slot: session.slot, hints: session.hints, known: session.known }}
        onSlot={onSlot} onHint={onHint} onKnown={onKnown}
      />
      {answer}
    </>
  );
}

/** The current step of the match: my turn, the rival's, duel 11 or the final score. Keyed by duel, so it starts clean. */
export function GuideStep(props: StepProps) {
  const { status, advice, pending, info, rivalTools, onResult, onReset } = props;
  const [played, setPlayed] = useState<Played | null>(null);
  const { phase, score } = status;

  if (phase === 'over') {
    const end = endText(score);
    return (
      <>
        <p className={`guide-end ${end.tone}`}>{end.text}</p>
        <button type="button" className="guide-btn" onClick={onReset}>Nuevo partido</button>
      </>
    );
  }

  if (phase === 'final') {
    const last = status.hand[0] ? info(status.hand[0].id) : undefined;
    return (
      <>
        <span className="guide-turn">Duelo 11</span>
        <p className="guide-q">Empate a {score.me} tras 10 duelos: se juega el duelo 11, sin elegir stat.</p>
        {last && (
          <p className="guide-pick-main">
            Tu último jugador: <b>{last.name}</b> <span className="guide-val">suma {last.card.finalSum}</span>
          </p>
        )}
        <p className="guide-help">Gana la suma más alta de ATA + CON + DEF (con química, sin bonus).</p>
        <ResultButtons onResult={(r) => onResult(r, null)} />
      </>
    );
  }

  const n = status.duel + 1;
  if (phase === 'answer') {
    return (
      <>
        <span className="guide-turn rival">Turno del rival · duelo {n}</span>
        <RivalTurn {...props} played={played} onPlayed={setPlayed} />
      </>
    );
  }

  const pickInfo = advice ? info(advice.cardId) : undefined;
  return (
    <>
      <span className="guide-turn">Tu turno · duelo {n}</span>
      {pending || !advice || !pickInfo ? <Calculating /> : (
        <>
          <Pick answer={false} advice={advice} info={pickInfo} labelOf={rivalTools.labelOf} />
          <OtherCard hand={status.hand} info={info} advice={advice} chooseStat value={played} onChange={setPlayed} />
          <ResultButtons onResult={(r) => onResult(r, played)} />
        </>
      )}
    </>
  );
}
