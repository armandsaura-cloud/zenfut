import { describe, expect, it } from 'vitest';
import type { RivalClue } from '../../engine/myClubGuide';
import { guideReducer, NEW_SESSION, toPlayLogs, type GuideSession, type SessionPlay } from './guideSession';
import type { RivalHint } from './rivalHints';

const premier: RivalHint = { kind: 'league', id: 13, label: 'Premier League' };
const mine: SessionPlay = { kind: 'mine', cardId: 'a', type: 'ctl', result: 'win' };
const answered: SessionPlay = { kind: 'rival', cardId: 'b', type: 'att', hints: [premier], result: 'loss' };

describe('My Club guide session', () => {
  it('starts when the user says who chooses first', () => {
    expect(NEW_SESSION.meStarts).toBeNull();
    expect(guideReducer(NEW_SESSION, { type: 'start', meStarts: false })).toEqual({ ...NEW_SESSION, meStarts: false });
  });

  it('keeps the rival stat and clue until the result is recorded', () => {
    let s: GuideSession = guideReducer(NEW_SESSION, { type: 'start', meStarts: false });
    s = guideReducer(s, { type: 'rivalStat', stat: 'att' });
    s = guideReducer(s, { type: 'hint', kind: 'league', hint: premier });
    expect(s).toEqual(expect.objectContaining({ rivalStat: 'att', hints: [premier] }));
    s = guideReducer(s, { type: 'record', play: answered });
    expect(s).toEqual({ meStarts: false, plays: [answered], rivalStat: null, hints: [] });
  });

  it('undo clears the pending clue, then the rival stat, then the last play, then who starts; reset starts over', () => {
    let s: GuideSession = { meStarts: true, plays: [mine], rivalStat: 'def', hints: [premier] };
    s = guideReducer(s, { type: 'undo' });
    expect(s).toEqual({ meStarts: true, plays: [mine], rivalStat: 'def', hints: [] });
    s = guideReducer(s, { type: 'undo' });
    expect(s).toEqual({ meStarts: true, plays: [mine], rivalStat: null, hints: [] });
    s = guideReducer(s, { type: 'undo' });
    expect(s.plays).toEqual([]);
    s = guideReducer(s, { type: 'undo' });
    expect(s).toEqual(NEW_SESSION);
    expect(guideReducer({ meStarts: true, plays: [mine, answered], rivalStat: null, hints: [] }, { type: 'reset' })).toEqual(NEW_SESSION);
  });

  it('keeps one clue per kind: a new one replaces the old, null clears only that kind', () => {
    const spain: RivalHint = { kind: 'nation', id: 45, label: 'España' };
    const city: RivalHint = { kind: 'league', id: 14, label: 'Otra liga' };
    let s: GuideSession = { ...NEW_SESSION, meStarts: true };
    s = guideReducer(s, { type: 'hint', kind: 'league', hint: premier });
    s = guideReducer(s, { type: 'hint', kind: 'nation', hint: spain });
    expect(s.hints).toEqual([premier, spain]);
    s = guideReducer(s, { type: 'hint', kind: 'league', hint: city });
    expect(s.hints).toEqual([spain, city]);
    s = guideReducer(s, { type: 'hint', kind: 'nation', hint: null });
    expect(s.hints).toEqual([city]);
  });

  it('undo removes the last clue added, one at a time', () => {
    const spain: RivalHint = { kind: 'nation', id: 45, label: 'España' };
    let s: GuideSession = { meStarts: true, plays: [], rivalStat: 'def', hints: [premier, spain] };
    s = guideReducer(s, { type: 'undo' });
    expect(s.hints).toEqual([premier]);
    s = guideReducer(s, { type: 'undo' });
    expect(s.hints).toEqual([]);
    expect(s.rivalStat).toBe('def');
  });

  it('never records more than 11 plays', () => {
    const full: GuideSession = { meStarts: true, plays: Array.from({ length: 11 }, () => mine), rivalStat: null, hints: [] };
    expect(guideReducer(full, { type: 'record', play: mine })).toBe(full);
  });

  it('turns the clues of the rival plays into engine clues', () => {
    const clue: RivalClue = { fits: () => true, standIns: [] };
    const logs = toPlayLogs([mine, answered, { kind: 'rival', cardId: 'c', type: 'ctl', hints: [], result: 'draw' }], () => clue);
    expect(logs[0]).toEqual(mine);
    expect(logs[1]).toEqual({ kind: 'rival', cardId: 'b', type: 'att', clue, result: 'loss' });
    expect(logs[2]).toEqual({ kind: 'rival', cardId: 'c', type: 'ctl', clue: null, result: 'draw' });
  });
});
