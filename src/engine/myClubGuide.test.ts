import { describe, expect, it } from 'vitest';
import type { DuelType, FatalCard } from './fatal';
import { compareCover, coverOf, plausibleCount, rankCandidates } from './myClubSafe';
import {
  adviseAnswer, adviseChoice, guideStatus, MISMATCH_WEIGHT, MYCLUB_CLINCH, replay, UNLIKELY_WEIGHT,
  type GuideSetup, type Outcome, type PlayLog, type RivalClue,
} from './myClubGuide';

const fc = (id: string, att: number, ctl: number, def: number, finalSum = att + ctl + def): FatalCard =>
  ({ id, att, ctl, def, total: att + ctl + def, finalSum, roles: ['att', 'ctl', 'def'], worth: Math.max(att, ctl, def) * 1000 + att + ctl + def });
const squad = (prefix: string, v: number) => Array.from({ length: 11 }, (_, i) => fc(`${prefix}${i}`, v, v, v));

const mine = (cardId: string, result: Outcome, type: DuelType = 'att'): PlayLog => ({ kind: 'mine', cardId, type, result });
const rival = (cardId: string, result: Outcome, clue: RivalClue | null = null): PlayLog =>
  ({ kind: 'rival', cardId, type: 'att', clue, result });

describe('My Club guide: turns and score', () => {
  const me = squad('m', 80);
  const setup: GuideSetup = { me, rivals: [squad('r', 80)], meStarts: true };

  it('starts with the first chooser and all 11 cards', () => {
    expect(guideStatus(setup, [])).toEqual({ phase: 'choose', duel: 0, score: { me: 0, opp: 0 }, hand: me });
    expect(guideStatus({ ...setup, meStarts: false }, []).phase).toBe('answer');
  });

  it('alternates turns, counts the results and drops the cards already played', () => {
    const s = guideStatus(setup, [mine('m0', 'win'), rival('m1', 'loss'), mine('m2', 'draw')]);
    expect(s.phase).toBe('answer');
    expect(s.duel).toBe(3);
    expect(s.score).toEqual({ me: 1, opp: 1 });
    expect(s.hand.map((c) => c.id)).not.toContain('m1');
    expect(s.hand).toHaveLength(8);
  });

  it('after 10 duels: duel 11 only when tied, then the match is over', () => {
    const notTied = Array.from({ length: 10 }, (_, i) => mine(`m${i}`, i < 3 ? 'win' : 'draw'));
    expect(guideStatus(setup, notTied).phase).toBe('over'); // 3-0
    const tied = Array.from({ length: 10 }, (_, i) => mine(`m${i}`, i % 2 === 0 ? 'win' : 'loss'));
    const atTen = guideStatus(setup, tied);
    expect(atTen.phase).toBe('final');
    expect(atTen.hand.map((c) => c.id)).toEqual(['m10']);
    const done = guideStatus(setup, [...tied, { kind: 'final', result: 'win' }]);
    expect(done.phase).toBe('over');
    expect(done.score).toEqual({ me: 6, opp: 5 });
  });
});

describe('My Club guide: first to 6 ends the match', () => {
  const setup: GuideSetup = { me: squad('m', 80), rivals: [squad('r', 80)], meStarts: true };
  const run = (results: Outcome[]) => results.map((r, i) => mine(`m${i}`, r));

  it('the clinch score is a majority of the 10 duels', () => {
    expect(MYCLUB_CLINCH).toBe(6);
  });

  it('is over as soon as I reach 6, before duel 10', () => {
    const plays = run(['win', 'win', 'win', 'loss', 'win', 'win', 'draw', 'win']);
    const s = guideStatus(setup, plays);
    expect(s.score).toEqual({ me: 6, opp: 1 });
    expect(s.phase).toBe('over');
    expect(guideStatus(setup, plays.slice(0, 7)).phase).not.toBe('over'); // 5-1
  });

  it('is over as soon as the rival reaches 6', () => {
    const plays = run(['loss', 'loss', 'win', 'loss', 'loss', 'loss', 'loss']);
    expect(guideStatus(setup, plays)).toEqual(expect.objectContaining({ phase: 'over', score: { me: 1, opp: 6 } }));
  });

  it('5-5 after 10 duels still goes to duel 11', () => {
    const plays = run(['win', 'loss', 'win', 'loss', 'win', 'loss', 'win', 'loss', 'win', 'loss']);
    expect(guideStatus(setup, plays)).toEqual(expect.objectContaining({ phase: 'final', score: { me: 5, opp: 5 } }));
  });
});

describe('My Club guide: advice', () => {
  it('only suggests unused cards and gives a chance between 0 and 1', () => {
    const setup: GuideSetup = { me: squad('m', 82), rivals: [squad('a', 80), squad('b', 84), squad('c', 82)], meStarts: true };
    const plays = [mine('m3', 'win'), rival('m7', 'loss')];
    const advice = adviseChoice(setup, plays)!;
    expect(['m3', 'm7']).not.toContain(advice.cardId);
    expect(setup.me.some((c) => c.id === advice.cardId)).toBe(true);
    expect(advice.win).toBeGreaterThanOrEqual(0);
    expect(advice.win + advice.draw).toBeLessThanOrEqual(1);
  });

  it('keeps the best card when every option wins anyway', () => {
    const me = [...squad('m', 90).slice(0, 10), fc('star', 99, 99, 99)];
    const advice = adviseChoice({ me, rivals: [squad('a', 60), squad('b', 61)], meStarts: true }, [])!;
    expect(advice.cardId).not.toBe('star');
    expect(advice.win).toBe(1);
  });

  it('answers a rival stat with its counter (ATA ↔ DEF, CON ↔ CON)', () => {
    const setup: GuideSetup = { me: squad('m', 85), rivals: [squad('a', 84)], meStarts: false };
    expect(adviseAnswer(setup, [], 'att', null)!.type).toBe('def');
    expect(adviseAnswer(setup, [], 'ctl', null)!.type).toBe('ctl');
    expect(adviseAnswer(setup, [], 'def', null)!.type).toBe('att');
  });

  it('uses the clue (league / nation / club) to guess which rival card is coming', () => {
    // The rival model would attack with S (96, nobody stops it); the clue says it is M (92), which X (DEF 93) stops.
    const me = [fc('X', 40, 40, 93), ...Array.from({ length: 10 }, (_, i) => fc(`m${i}`, 80, 80, 50))];
    const rivals = [[fc('S', 96, 40, 40), fc('M', 92, 40, 40), ...Array.from({ length: 9 }, (_, i) => fc(`w${i}`, 40, 40, 40))]];
    const setup: GuideSetup = { me, rivals, meStarts: false };
    const clue: RivalClue = { fits: (c) => c.id === 'M', standIns: [] };
    expect(adviseAnswer(setup, [], 'att', clue)!.cardId).toBe('X');
    expect(adviseAnswer(setup, [], 'att', null)!.cardId).not.toBe('X');
  });
});

describe('My Club guide: what the results say about the rival', () => {
  const me = squad('m', 90);

  it('a result the rival squad could not produce makes that squad less likely', () => {
    const weak = squad('w', 40);
    const strong = [fc('D1', 40, 40, 95), fc('D2', 40, 40, 97), ...squad('s', 40).slice(2)];
    const particles = replay({ me, rivals: [weak, strong], meStarts: true }, [mine('m0', 'loss')]);
    expect(particles[0].weight).toBe(MISMATCH_WEIGHT);
    expect(particles[1].weight).toBe(1);
    // The rival stopped my 90 with the cheapest card able to do it.
    expect(particles[1].theirs.map((c) => c.id)).not.toContain('D1');
    expect(particles[1].theirs.map((c) => c.id)).toContain('D2');
  });

  it('a win also says something: a squad whose cheapest answer would have beaten me weighs less', () => {
    const strong = [fc('D', 40, 40, 97), ...squad('s', 40).slice(1)];
    const weak = squad('w', 40);
    const [s, w] = replay({ me, rivals: [strong, weak], meStarts: true }, [mine('m0', 'win')]);
    // The rival does not see my value, so it may have kept D: likely less, not impossible.
    expect(s.weight).toBe(UNLIKELY_WEIGHT);
    expect(s.theirs.map((c) => c.id)).toContain('D');
    expect(w.weight).toBe(1);
  });

  it('a rival play with a clue removes the matching card; with no match, a stand-in plays and one card goes', () => {
    const rivals = [[fc('M', 92, 40, 40), ...squad('w', 40).slice(1)]];
    const clue: RivalClue = { fits: (c) => c.id === 'M', standIns: [] };
    const [p] = replay({ me, rivals, meStarts: false }, [rival('m0', 'loss', clue)]); // M (ATA 92) beat my DEF 90
    expect(p.theirs.map((c) => c.id)).not.toContain('M');
    expect(p.theirs).toHaveLength(10);
    expect(p.weight).toBe(1);
    const away: RivalClue = { fits: () => false, standIns: [fc('Z', 70, 40, 40)] };
    const [q] = replay({ me, rivals, meStarts: false }, [rival('m0', 'win', away)]);
    expect(q.theirs).toHaveLength(10);
    expect(q.weight).toBe(1);
  });
});

describe('My Club guide: rival card known or narrowed down', () => {
  // P stops anything up to 92 (DEF 93, expensive); Q only up to 79 (DEF 80, cheaper); the rest are weak fillers.
  const me = [fc('P', 40, 40, 93), fc('Q', 40, 40, 80), ...Array.from({ length: 9 }, (_, i) => fc(`f${i}`, 50, 50, 50))];
  const weak = (i: number) => fc(`w${i}`, 70, 40, 40);
  const strongCard = fc('S', 90, 40, 40);
  const filler = Array.from({ length: 9 }, (_, i) => fc(`x${i}`, 30, 30, 30));
  const rivals = [[weak(0), ...filler, fc('y', 30, 30, 30)], [weak(1), ...filler, fc('z', 30, 30, 30)]];
  const setup: GuideSetup = { me, rivals, meStarts: false };
  const candidates = [strongCard, ...Array.from({ length: 10 }, (_, i) => weak(i))];
  const ids = new Set(candidates.map((c) => c.id));

  it('a known card is the one the rival plays: the cheapest card that stops it', () => {
    const asS: RivalClue = { fits: (c) => c.id === 'S', standIns: [strongCard], known: strongCard };
    expect(adviseAnswer(setup, [], 'att', asS)!.cardId).toBe('P'); // only P (DEF 93) stops ATA 90
    const asW: RivalClue = { fits: (c) => c.id === 'w0', standIns: [weak(0)], known: weak(0) };
    expect(adviseAnswer(setup, [], 'att', asW)!.cardId).not.toBe('P'); // a cheaper card is enough for ATA 70
  });

  it('a known card that is in a sampled squad leaves that squad for the next duels', () => {
    const known: RivalClue = { fits: (c) => c.id === 'w0', standIns: [weak(0)], known: weak(0) };
    const [p, q] = replay(setup, [rival('P', 'win', known)]);
    expect(p.theirs.map((c) => c.id)).not.toContain('w0');
    expect(p.theirs).toHaveLength(10);
    expect(p.weight).toBe(1);
    expect(q.theirs).toHaveLength(10); // the squad without it loses a stand-in instead
  });

  it('the plain clue keeps the cheap answer; the safe rule covers the strongest plausible candidate', () => {
    const plain: RivalClue = { fits: (c) => ids.has(c.id), standIns: [weak(0)] };
    const safe: RivalClue = { ...plain, candidates };
    // Without the candidate list the sampled squads only hold weak cards: Q stops them and costs less than P.
    expect(adviseAnswer(setup, [], 'att', plain)!.cardId).toBe('Q');
    // With it, Q loses to S (ATA 90 > DEF 80) and P does not: P is the safe answer.
    const advice = adviseAnswer(setup, [], 'att', safe)!;
    expect(advice.cardId).toBe('P');
    expect(advice.cover).toEqual(expect.objectContaining({ total: 11, wins: 11, draws: 0, lostTo: [], worst: 1 }));
  });

  it('when nothing beats the strongest candidates, it covers the rest and keeps the stronger card for later', () => {
    const big = [fc('S1', 99, 40, 40), fc('S2', 98, 40, 40), ...Array.from({ length: 9 }, (_, i) => weak(i))];
    const bigClue: RivalClue = { fits: (c) => big.some((b) => b.id === c.id), standIns: [], candidates: big };
    const advice = adviseAnswer({ ...setup, me }, [], 'att', bigClue)!;
    // P and Q both lose to the 98-99 cards (worst = loss) and beat the other 9: the cheaper Q is played.
    expect(advice.cardId).toBe('Q');
    expect(advice.cover).toEqual(expect.objectContaining({ wins: 9, lostTo: ['S1', 'S2'], worst: -1 }));
  });
});

describe('My Club guide: safe answer rule', () => {
  it('ranks candidates by the chosen stat, strongest first, and takes the top 5 (ties at the cut included)', () => {
    const cards = [50, 90, 70, 90, 80, 60, 60, 60, 40].map((v, i) => fc(`c${i}`, v, 0, 0));
    const ranked = rankCandidates(cards, 'att');
    expect(ranked.map((c) => c.att)).toEqual([90, 90, 80, 70, 60, 60, 60, 50, 40]);
    expect(plausibleCount(ranked, 'att')).toBe(7); // the 5th is a 60, tied with two more
    expect(plausibleCount(ranked.slice(0, 3), 'att')).toBe(3);
  });

  it('worst case first, then how many it beats', () => {
    const ranked = rankCandidates([fc('a', 90, 0, 0), fc('b', 70, 0, 0), fc('c', 60, 0, 0)], 'att');
    const hi = coverOf(fc('hi', 0, 0, 95), 'att', ranked);
    const mid = coverOf(fc('mid', 0, 0, 80), 'att', ranked);
    const low = coverOf(fc('low', 0, 0, 65), 'att', ranked);
    expect(hi).toEqual({ total: 3, wins: 3, draws: 0, lostTo: [], worst: 1 });
    expect(mid).toEqual({ total: 3, wins: 2, draws: 0, lostTo: ['a'], worst: -1 });
    expect(compareCover(hi, mid)).toBeGreaterThan(0);
    expect(compareCover(mid, low)).toBeGreaterThan(0); // same worst case (loss), mid beats more
  });
});
