import { describe, expect, it } from 'vitest';
import { parseReleaseDates, releaseOf, type ReleaseDates } from './cardRelease';

const dates: ReleaseDates = {
  launch: '2026-09-23T19:07:39.719Z',
  numbers: { '9': '2026-09-23T19:06:01.505Z', '10': '2026-09-28T12:24:01.211Z', '16': '2026-10-07T17:15:47.665Z' },
};
const card = (id: string, date: number) => ({ id, date });

describe('releaseOf', () => {
  it('uses the exact date of the release number', () => {
    expect(releaseOf(card('a', 10), dates, {})).toEqual({ at: new Date('2026-09-28T12:24:01.211Z'), approx: false });
  });

  it('prefers the number over first_seen, and uses first_seen when the number is not mapped', () => {
    const seen = { a: '2026-11-01T10:00:00Z', b: '2026-11-02T10:00:00Z' };
    expect(releaseOf(card('a', 10), dates, seen)?.at.toISOString()).toBe('2026-09-28T12:24:01.211Z');
    expect(releaseOf(card('b', 12), dates, seen)).toEqual({ at: new Date('2026-11-02T10:00:00Z'), approx: false });
  });

  it('numbers below the first known batch are launch content (exact), including 0', () => {
    expect(releaseOf(card('a', 3), dates, {})).toEqual({ at: new Date(dates.launch), approx: false });
    expect(releaseOf(card('a', 0), dates, {})?.approx).toBe(false);
  });

  it('an unmapped number takes the date of the greatest known number below it, approximate', () => {
    expect(releaseOf(card('a', 12), dates, {})).toEqual({ at: new Date('2026-09-28T12:24:01.211Z'), approx: true });
    expect(releaseOf(card('a', 99), dates, {})).toEqual({ at: new Date('2026-10-07T17:15:47.665Z'), approx: true });
  });

  it('without release dates only first_seen counts; no data gives null', () => {
    expect(releaseOf(card('a', 5), null, {})).toBeNull();
    expect(releaseOf(card('a', 5), null, { a: '2026-11-01T10:00:00Z' })?.approx).toBe(false);
  });
});

describe('parseReleaseDates', () => {
  it('keeps valid entries and rejects garbage', () => {
    expect(parseReleaseDates(null)).toBeNull();
    expect(parseReleaseDates({ launch: 'x' })).toBeNull();
    expect(parseReleaseDates({ launch: dates.launch, numbers: { '9': 'bad', '10': dates.numbers['10'], x: dates.launch } }))
      .toEqual({ launch: dates.launch, numbers: { '10': dates.numbers['10'] } });
    expect(parseReleaseDates({ launch: dates.launch })).toEqual({ launch: dates.launch, numbers: {} });
  });
});
