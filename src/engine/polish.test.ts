import { describe, expect, it } from 'vitest';
import type { FatalCard } from './fatal';
import { dominanceGain } from './polish';

const card = (att: number, ctl: number, def: number): FatalCard =>
  ({ id: `${att}-${ctl}-${def}`, att, ctl, def, total: att + ctl + def, finalSum: att + ctl + def, roles: ['att', 'ctl', 'def'], worth: 0 });

describe('dominance: a card beaten in everything it uses never stays', () => {
  it('the case seen in the app: 72/74/72 beats 70/74/68 in both modes', () => {
    const slots = ['CM'];
    expect(dominanceGain('myclub', slots, [card(70, 74, 68)], [card(72, 74, 72)])).toBeGreaterThan(0);
    expect(dominanceGain('sim', slots, [card(70, 74, 68)], [card(72, 74, 72)])).toBeGreaterThan(0);
  });

  it('worse in any used stat, or no better at all, is not a dominance', () => {
    expect(dominanceGain('myclub', ['CM'], [card(70, 74, 68)], [card(72, 73, 90)])).toBeNull();
    expect(dominanceGain('myclub', ['CM'], [card(70, 74, 68)], [card(70, 74, 68)])).toBeNull();
  });

  it('Sim only looks at the duels the slot plays (plus the total): a striker never controls', () => {
    // Better attack and total, worse control: better for a Sim striker, not for My Club (any card plays any duel).
    expect(dominanceGain('sim', ['ST'], [card(85, 40, 30)], [card(86, 30, 50)])).toBeGreaterThan(0);
    expect(dominanceGain('myclub', ['ST'], [card(85, 40, 30)], [card(86, 30, 50)])).toBeNull();
    // A Sim centre-back only defends: more control is no gain, less defence is a loss.
    expect(dominanceGain('sim', ['CB'], [card(40, 50, 80)], [card(40, 90, 79)])).toBeNull();
  });

  it('every card of the squad counts: a swap that lowers another card (lost bonus or chemistry) is not a dominance', () => {
    const before = [card(70, 74, 68), card(80, 80, 80)];
    expect(dominanceGain('myclub', ['CM', 'CB'], before, [card(72, 74, 72), card(79, 79, 79)])).toBeNull();
  });
});
