import { useDeferredValue, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import { StepTrack } from '../../components/StepTrack';
import type { DataBundle, Player } from '../../data/types';
import type { FatalCard } from '../../engine/fatal';
import {
  adviseAnswer, adviseChoice, GUIDE_RIVALS, guideStatus, type Advice, type GuideStatus, type Outcome, type RivalClue,
} from '../../engine/myClubGuide';
import { sampleOpponents } from '../../engine/optimizer';
import { guideReducer, hasClue, NEW_SESSION, toPlayLogs, type GuideAction, type GuideSession, type SessionPlay } from '../../lib/guide/guideSession';
import { adviceText, coverText, endText, playText, RESULT_TEXT, scoreText, type CardInfo } from '../../lib/guide/guideText';
import { buildLockIndex } from '../../lib/generator/lockedPlayers';
import {
  candidatePlayers, candidatesClue, cardLabel, knownClue, slotOptions, type RivalInput,
} from '../../lib/guide/rivalCandidates';
import { buildHintIndex, hintClue, type RivalHint } from '../../lib/guide/rivalHints';
import { GuideStep, type Played } from './GuideStep';
import type { RivalTools } from './RivalInputPanel';

/** The guide's rival squads: same model as the generator's opponents, another sample. */
const GUIDE_SEED = 1127;

/** Cache key of a set of clues (one per kind, in any order). */
const hintsKey = (hints: readonly RivalHint[]): string =>
  hints.map((h) => `${h.kind}:${h.id}`).sort().join(',');

interface Props {
  /** My squad (slot order) and its duel cards (same order). */
  squad: readonly Player[];
  cards: readonly FatalCard[];
  data: DataBundle;
  opponentMaxOvr: number;
}

/** The advice for a session state (the slow part: ~0.2 s at the start of a match). */
function adviceFor(
  s: GuideSession, me: readonly FatalCard[], rivals: readonly (readonly FatalCard[])[], clueOf: (input: RivalInput) => RivalClue,
): Advice | null {
  if (s.meStarts === null) return null;
  const setup = { me, rivals, meStarts: s.meStarts };
  const logs = toPlayLogs(s.plays, clueOf);
  const { phase } = guideStatus(setup, logs);
  if (phase === 'choose') return adviseChoice(setup, logs);
  if (phase !== 'answer' || !s.rivalStat) return null;
  return adviseAnswer(setup, logs, s.rivalStat, hasClue(s) ? clueOf(s) : null);
}

/** What a screen reader hears when the step changes: the score, then what to do (the step shows more detail). */
function liveText(
  status: GuideStatus | null, session: GuideSession, advice: Advice | null, info: (id: string) => CardInfo | undefined,
  labelOf: (id: string) => string,
) {
  if (!status) return '';
  if (status.phase === 'over') return endText(status.score).text;
  const score = scoreText(status.score);
  if (status.phase === 'final') {
    const last = status.hand[0] ? info(status.hand[0].id) : undefined;
    return `${score}. Duelo 11${last ? `: tu último jugador es ${last.name}, suma ${last.card.finalSum}` : ''}`;
  }
  const pick = advice ? info(advice.cardId) : undefined;
  if (advice && pick) return `${score}. ${adviceText(status.phase, advice, pick)}. ${coverText(advice, pick.name, labelOf) ?? ''}`.trim();
  return status.phase === 'answer' && !session.rivalStat ? `${score}. Turno del rival: ¿qué stat ha elegido?` : '';
}

function History({ plays, info, lastCardId }: {
  plays: readonly SessionPlay[]; info: (id: string) => CardInfo | undefined; lastCardId?: string;
}) {
  if (!plays.length) return null;
  return (
    <ol className="guide-log" aria-label="Duelos jugados">
      {plays.map((p, i) => (
        // Plays are only appended or removed from the end, so the position is a stable key.
        <li key={i} className={p.result}>
          <span className="guide-log-n">{i + 1}</span>
          <span>{playText(p, info, lastCardId)}</span>
          <b>{RESULT_TEXT[p.result]}</b>
        </li>
      ))}
    </ol>
  );
}

/**
 * Fatal My Club, duel by duel: who starts, then on my turn the card and stat to play; on the rival's, the stat it
 * chose (and an optional clue) and the card to answer with. The user marks each result; duel 11 if tied after 10.
 */
export function MyClubGuide({ squad, cards, data, opponentMaxOvr }: Props) {
  const [session, dispatch] = useReducer(guideReducer, NEW_SESSION);
  // The advice follows a deferred copy: the step changes at once and shows "Calculando…" while it is computed.
  const deferred = useDeferredValue(session);
  const pending = deferred !== session;
  const [confirmReset, setConfirmReset] = useState(false);
  const titleId = useId();
  const stepRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const refocus = useRef(false);

  const rivals = useMemo(
    () => sampleOpponents(data.players, data.formations, opponentMaxOvr, GUIDE_RIVALS, GUIDE_SEED),
    [data.players, data.formations, opponentMaxOvr],
  );
  const hintIndex = useMemo(() => buildHintIndex(data.lookups), [data.lookups]);
  const { rivalTools, clueOf } = useMemo(() => {
    const allowed = data.players.filter((p) => p.rating <= opponentMaxOvr);
    // Candidates (slot + attribute) and clues are computed the first time they are used.
    const candidates = new Map<string, readonly Player[]>();
    const clues = new Map<string, RivalClue>();
    const candidatesOf = (slot: string | undefined, hints: readonly RivalHint[]) => {
      if (!slot && !hints.length) return null;
      const key = `${slot ?? ''}|${hintsKey(hints)}`;
      let found = candidates.get(key);
      if (!found) {
        found = candidatePlayers(allowed, opponentMaxOvr, slot, hints);
        candidates.set(key, found);
      }
      return found;
    };
    const makeClue = (input: RivalInput): RivalClue => {
      const known = input.known ? data.byId.get(input.known.id) : undefined;
      if (known) return knownClue(known);
      if (input.slot) return candidatesClue(candidatesOf(input.slot, input.hints) ?? []);
      if (input.hints.length) return hintClue(input.hints, data.players, data.byId, opponentMaxOvr);
      return { fits: () => true, standIns: [] };
    };
    const clueOf = (input: RivalInput) => {
      const key = `${input.known?.id ?? ''}|${input.slot ?? ''}|${hintsKey(input.hints)}`;
      let clue = clues.get(key);
      if (!clue) {
        clue = makeClue(input);
        clues.set(key, clue);
      }
      return clue;
    };
    const labelOf = (id: string) => {
      const p = data.byId.get(id);
      return p ? cardLabel(p) : id;
    };
    const rivalTools: RivalTools = {
      hintIndex, slots: slotOptions(data.formations), knownIndex: buildLockIndex(allowed), candidatesOf, labelOf,
    };
    return { rivalTools, clueOf };
  }, [data.players, data.byId, data.formations, hintIndex, opponentMaxOvr]);
  const info = useMemo(() => {
    const names = new Map(squad.map((p) => [p.id, p.name]));
    const byId = new Map(cards.map((c) => [c.id, { name: names.get(c.id) ?? c.id, card: c }]));
    return (id: string) => byId.get(id);
  }, [squad, cards]);

  const setup = useMemo(
    () => (session.meStarts === null ? null : { me: cards, rivals, meStarts: session.meStarts }),
    [cards, rivals, session.meStarts],
  );
  const logs = useMemo(() => toPlayLogs(session.plays, clueOf), [session.plays, clueOf]);
  const status = useMemo(() => (setup ? guideStatus(setup, logs) : null), [setup, logs]);
  const deferredAdvice = useMemo(() => adviceFor(deferred, cards, rivals, clueOf), [deferred, cards, rivals, clueOf]);
  const advice = pending ? null : deferredAdvice;

  // A button that disappears (the step changed) takes the focus with it: give it to the new step instead.
  const act = (action: GuideAction) => {
    refocus.current = true;
    dispatch(action);
  };
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    if (!rootRef.current?.contains(document.activeElement)) stepRef.current?.focus({ preventScroll: true });
  });

  /** The result of the duel, with the card really played (the advised one unless the user said otherwise). */
  const record = (result: Outcome, played: Played | null) => {
    if (!status) return;
    if (status.phase === 'final') {
      act({ type: 'record', play: { kind: 'final', result } });
      return;
    }
    if (!advice) return;
    const cardId = played?.cardId ?? advice.cardId;
    if (status.phase === 'choose') act({ type: 'record', play: { kind: 'mine', cardId, type: played?.type ?? advice.type, result } });
    else if (session.rivalStat) act({
      type: 'record',
      play: { kind: 'rival', cardId, type: session.rivalStat, hints: session.hints, slot: session.slot, known: session.known, result },
    });
  };
  // A whole match is slow to enter again: Reiniciar asks for a second click.
  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    act({ type: 'reset' });
  };

  let progress = '';
  if (status) progress = status.phase === 'over' ? 'Final' : status.phase === 'final' ? 'Duelo 11' : `Duelo ${status.duel + 1} de 10`;

  return (
    // A match in progress is lost when the detail is left: Escape asks first (hooks/useEscapeBack).
    <section className="guide" ref={rootRef} aria-labelledby={titleId} data-unsaved={status && status.phase !== 'over' ? '' : undefined}>
      <header className="guide-head">
        <h2 className="gen-h2" id={titleId}>Guía del partido</h2>
        {status && (
          <div className="guide-tools">
            <button type="button" className="guide-tool" onClick={() => act({ type: 'undo' })}>Deshacer</button>
            <button
              type="button" className={`guide-tool${confirmReset ? ' danger' : ''}`} onClick={handleReset}
              onBlur={() => setConfirmReset(false)}
            >
              {confirmReset ? '¿Borrar el partido? Pulsa otra vez' : 'Reiniciar'}
            </button>
          </div>
        )}
      </header>
      {status && (
        <div className="guide-score">
          <span>{progress}</span>
          <span className="guide-score-num"><small>Tú</small> <b>{status.score.me} – {status.score.opp}</b> <small>Rival</small></span>
        </div>
      )}
      {status && <StepTrack results={session.plays.map((p) => p.result)} phase={status.phase} />}
      <div className="guide-step" ref={stepRef} tabIndex={-1} role="group" aria-label="Paso actual del partido">
        {status ? (
          <GuideStep
            key={session.plays.length}
            status={status} session={session} advice={advice} pending={pending} info={info} rivalTools={rivalTools}
            onRivalStat={(stat) => act({ type: 'rivalStat', stat })} onHint={(kind, hint) => act({ type: 'hint', kind, hint })}
            onSlot={(slot) => act({ type: 'slot', slot })} onKnown={(known) => act({ type: 'known', known })}
            onResult={record} onReset={() => act({ type: 'reset' })}
          />
        ) : (
          <>
            <p className="guide-q">¿Quién elige primero?</p>
            <div className="guide-row">
              <button type="button" className="guide-btn" onClick={() => act({ type: 'start', meStarts: true })}>Empiezo yo</button>
              <button type="button" className="guide-btn" onClick={() => act({ type: 'start', meStarts: false })}>Empieza el rival</button>
            </div>
            <p className="guide-help">
              Te digo qué carta y qué stat usar en cada duelo con esta plantilla. Tras cada duelo marca si ganaste,
              empataste o perdiste: la guía usa el marcador real y el duelo 11 si vais empatados.
            </p>
          </>
        )}
      </div>
      <History plays={session.plays} info={info} lastCardId={status?.hand[0]?.id} />
      <p className="sr-only" aria-live="polite">{pending ? '' : liveText(status, session, advice, info, rivalTools.labelOf)}</p>
    </section>
  );
}
