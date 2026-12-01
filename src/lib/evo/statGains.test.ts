import { describe, expect, it } from 'vitest';
import { statGains } from './statGains';

describe('statGains', () => {
  it('returns only the stats that went up', () => {
    expect(statGains({ att: 92, ctl: 91, def: 56 }, { att: 83, ctl: 79, def: 56 })).toEqual({ att: 9, ctl: 12 });
  });
  it('is empty for identical or lower stats', () => {
    expect(statGains({ att: 80, ctl: 70, def: 60 }, { att: 80, ctl: 75, def: 61 })).toEqual({});
  });
});
