import { describe, expect, it } from 'vitest';
import type { RivalClue } from '../../engine/myClubGuide';
import { guideReducer, NEW_SESSION, toPlayLogs, type GuideSession, type SessionPlay } from './guideSession';
import type { RivalHint } from './rivalHints';

const premier: RivalHint = { kind: 'league', id: 13, label: 'Premier League' };
const espart = { id: 'e', label: 'Espart 96' };
const answered: SessionPlay = { kind: 'rival', cardId: 'b', type: 'att', hints: [premier], result: 'loss' };

describe('My Club guide session: slot and exact card', () => {
  it('keeps the slot and the known card until the result is recorded', () => {
    let s: GuideSession = guideReducer(NEW_SESSION, { type: 'start', meStarts: false });
    s = guideReducer(s, { type: 'rivalStat', stat: 'att' });
    s = guideReducer(s, { type: 'slot', slot: 'ST' });
    s = guideReducer(s, { type: 'known', known: espart });
    expect(s).toEqual(expect.objectContaining({ slot: 'ST', known: espart }));
    s = guideReducer(s, { type: 'record', play: { ...answered, slot: 'ST', known: espart } });
    expect(s.slot).toBeUndefined();
    expect(s.known).toBeUndefined();
    expect(s.plays).toHaveLength(1);
  });

  it('undo clears the exact card, then the attribute, then the slot, then the stat', () => {
    let s: GuideSession = { meStarts: true, plays: [], rivalStat: 'def', hints: [premier], slot: 'ST', known: espart };
    s = guideReducer(s, { type: 'undo' });
    expect(s.known).toBeUndefined();
    s = guideReducer(s, { type: 'undo' });
    expect(s.hints).toEqual([]);
    s = guideReducer(s, { type: 'undo' });
    expect(s.slot).toBeUndefined();
    expect(s.rivalStat).toBe('def');
  });

  it('turns slot and known into engine clues; a play with none has no clue', () => {
    const clue: RivalClue = { fits: () => true, standIns: [] };
    const seen: unknown[] = [];
    const logs = toPlayLogs([
      { kind: 'rival', cardId: 'b', type: 'att', hints: [], slot: 'ST', result: 'win' },
      { kind: 'rival', cardId: 'c', type: 'att', hints: [], known: espart, result: 'win' },
      { kind: 'rival', cardId: 'd', type: 'att', hints: [], result: 'win' },
    ], (input) => { seen.push(input); return clue; });
    expect(seen).toHaveLength(2);
    expect(logs.map((l) => (l.kind === 'rival' ? l.clue : 'x'))).toEqual([clue, clue, null]);
  });
});
