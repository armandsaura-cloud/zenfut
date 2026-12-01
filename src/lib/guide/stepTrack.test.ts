import { describe, expect, it } from 'vitest';
import type { Outcome } from '../../engine/myClubGuide';
import { stepTrackModel } from './stepTrack';

const repeat = (result: Outcome, n: number): Outcome[] => Array.from({ length: n }, () => result);

describe('stepTrackModel', () => {
  it('starts with duel 1 current and 9 pending', () => {
    const steps = stepTrackModel([], 'choose');
    expect(steps).toHaveLength(10);
    expect(steps[0]).toEqual({ n: 1, state: 'current' });
    expect(steps.slice(1).every((s) => s.state === 'pending')).toBe(true);
  });
  it('marks played duels done with their result and the next one current', () => {
    const steps = stepTrackModel(['win', 'loss', 'draw'], 'answer');
    expect(steps.slice(0, 3).map((s) => [s.state, s.result])).toEqual([['done', 'win'], ['done', 'loss'], ['done', 'draw']]);
    expect(steps[3].state).toBe('current');
    expect(steps[4].state).toBe('pending');
  });
  it('adds duel 11 as current when the match is tied after 10', () => {
    const tied: Outcome[] = [...repeat('win', 5), ...repeat('loss', 5)];
    const steps = stepTrackModel(tied, 'final');
    expect(steps).toHaveLength(11);
    expect(steps[9].state).toBe('done');
    expect(steps[10]).toEqual({ n: 11, state: 'current' });
  });
  it('keeps duel 11 once played and leaves nothing current when over', () => {
    const steps = stepTrackModel(repeat('win', 11), 'over');
    expect(steps).toHaveLength(11);
    expect(steps.every((s) => s.state === 'done')).toBe(true);
  });
  it('has no duel 11 and nothing current when decided within 10 duels', () => {
    const steps = stepTrackModel(repeat('win', 6), 'over');
    expect(steps).toHaveLength(10);
    expect(steps.filter((s) => s.state === 'current')).toHaveLength(0);
    expect(steps[6].state).toBe('pending');
  });
});
