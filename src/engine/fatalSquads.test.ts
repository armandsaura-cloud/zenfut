import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../data/store';
import { eligibleCards, evolveCard } from './evolutions';
import type { FatalData, Formation, LtmData, Player } from '../data/types';
import { canPlay, computeChemistry, isIcon } from './chemistry';
import { toFatalCards } from './fatal';
import { buildPool, DEFAULT_SEED, finalRivals, shownScore } from './optimizer';
import { replacementCandidates, teamImpact } from './replacements';
import { dominanceGain } from './polish';
import {
  computeFatalSquads, evoSignature, FATAL_MODES, FATAL_SQUADS_VERSION, fatalMaxIcons, fatalSquadsKey, fromEntry, ltmSignature,
  MYCLUB_MAX_ICONS, missingSignature, readFatalSquads, squadUsesMissing, toEntry, userCardsChangePool, userCardsSignature, withLtmKey, type FatalSquadsFile,
} from './fatalSquads';

const dataDir = resolve(__dirname, '../../data');
const read = (f: string) => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8'));
const raw = read('players.json');
const players: Player[] = rowsToPlayers(raw.cols, raw.rows);
const byId = new Map(players.map((p) => [p.id, p]));
const formations: Formation[] = read('formations.json');
const fatal: FatalData = read('fatal.json');
const shipped: FatalSquadsFile = read('fatal_squads.json');
const key = fatalSquadsKey(players, fatal);

// vitest >= 5 enforces timeouts on synchronous tests (older versions never did): limits are ~3x the time measured on the dev machine (2026-12).
const RECOMPUTE_ONE_TIMEOUT_MS = 250_000; // measured ~69-81 s
const LTM_SQUADS_TIMEOUT_MS = 800_000; // measured ~264 s
const EVOLVED_SQUADS_TIMEOUT_MS = 420_000; // measured ~134 s
const MISSING_SQUADS_TIMEOUT_MS = 750_000; // measured ~250 s

describe('precomputed Fatal squads (data/fatal_squads.json)', () => {
  it('the shipped file matches the shipped data, so the app shows the squads at once', () => {
    expect(shipped.version).toBe(FATAL_SQUADS_VERSION);
    expect(shipped.key).toBe(key);
    expect(readFatalSquads(shipped, key, fatal, byId, formations)).not.toBeNull();
  });

  it('every shipped squad has chemistry 33, 11 different players and no card above its plantilla cap', () => {
    const squads = readFatalSquads(shipped, key, fatal, byId, formations)!;
    for (const mode of FATAL_MODES) {
      squads[mode].forEach((r, i) => {
        const cap = fatal[mode].plantillas[i].cap;
        expect(r.option, `${mode} ${cap}`).not.toBeNull();
        const squad = r.option!.players;
        expect(computeChemistry(r.formation!.slots, squad).total, `${mode} ${cap} chem`).toBe(33);
        expect(new Set(squad.map((p) => p.baseId)).size).toBe(11);
        expect(Math.max(...squad.map((p) => p.rating)), `${mode} ${cap} max card`).toBeLessThanOrEqual(cap);
      });
    }
  });

  it('My Club plantillas with a rating cap use at most 5 icons (the uncapped one has no limit)', () => {
    const squads = readFatalSquads(shipped, key, fatal, byId, formations)!;
    squads.myclub.forEach((r, i) => {
      const cap = fatal.myclub.plantillas[i].cap;
      const icons = r.option!.players.filter(isIcon).length;
      if (cap < 99) expect(icons, `myclub ${cap}`).toBeLessThanOrEqual(MYCLUB_MAX_ICONS);
      expect(fatalMaxIcons('myclub', cap)).toBe(cap < 99 ? MYCLUB_MAX_ICONS : undefined);
    });
    expect(fatalMaxIcons('sim', 70)).toBeUndefined();
  });

  it('no squad keeps a card that another valid card (chemistry 33, cap, icons) beats in everything it uses', () => {
    const squads = readFatalSquads(shipped, key, fatal, byId, formations)!;
    for (const mode of FATAL_MODES) {
      squads[mode].forEach((r, k) => {
        const p = fatal[mode].plantillas[k];
        const slots = r.formation!.slots;
        const squad = r.option!.players;
        const maxIcons = fatalMaxIcons(mode, p.cap) ?? Number.POSITIVE_INFINITY;
        const before = toFatalCards(slots, squad, p.bonuses);
        squad.forEach((old, i) => {
          for (const c of players) {
            if (c.rating > p.cap || c.id === old.id || !canPlay(c, slots[i])) continue;
            if (squad.some((q, j) => j !== i && q.baseId === c.baseId)) continue;
            const trial = squad.map((q, j) => (j === i ? c : q));
            if (trial.filter(isIcon).length > maxIcons) continue;
            if (dominanceGain(mode, slots, before, toFatalCards(slots, trial, p.bonuses)) === null) continue;
            expect(computeChemistry(slots, trial).total, `${mode} ${p.cap}: ${old.name} beaten by ${c.name}`).not.toBe(33);
          }
        });
      });
    }
  }, 120_000);

  it('no card of the swap list improves the team on the measure the app shows (the list badge never says better)', () => {
    const squads = readFatalSquads(shipped, key, fatal, byId, formations)!;
    for (const [mode, k] of [['sim', 4], ['myclub', 5]] as const) {
      const p = fatal[mode].plantillas[k];
      const maxIcons = fatalMaxIcons(mode, p.cap);
      const input = { formation: null, ovrMin: 0, ovrMax: p.cap, bonuses: p.bonuses, mode, opponentMaxOvr: p.cap, maxIcons };
      const finalOpp = finalRivals(players, formations, input);
      const { formation, option } = squads[mode][k];
      const slots = formation!.slots;
      const squad = option!.players;
      const measure = (s: readonly Player[]) => shownScore(mode, slots, s, p.bonuses, finalOpp, DEFAULT_SEED);
      const pool = buildPool(players, [], 0, p.cap);
      squad.forEach((_, i) => {
        const holed = squad.map((c, j) => (j === i ? null : c));
        const cards = replacementCandidates(pool, slots, holed, i, p.bonuses, maxIcons).map((r) => r.card);
        const best = Math.max(...teamImpact(squad, i, cards, measure).values());
        expect(best, `${mode} ${p.cap} ${slots[i]}`).toBeLessThanOrEqual(1e-9);
      });
    }
  }, 600_000);

  it('is deterministic: recomputing a plantilla gives exactly the stored squad', () => {
    const one: FatalData = { sim: { ...fatal.sim, plantillas: fatal.sim.plantillas.slice(0, 1) }, myclub: { ...fatal.myclub, plantillas: [] } };
    const file = computeFatalSquads(players, formations, one);
    expect(file.sim[0]).toEqual(shipped.sim[0]);
  }, RECOMPUTE_ONE_TIMEOUT_MS);
});

describe('fatal squads key and validation', () => {
  it('the key changes with any card change or another week of bonuses', () => {
    const changed = players.map((p, i) => (i === 0 ? { ...p, rating: p.rating + 1 } : p));
    expect(fatalSquadsKey(changed, fatal)).not.toBe(key);
    const otherWeek = { ...fatal, sim: { ...fatal.sim, week: '27_999' } };
    expect(fatalSquadsKey(players, otherWeek)).not.toBe(key);
    expect(fatalSquadsKey(players, fatal)).toBe(key);
  });

  it('a stale, damaged or foreign file is rejected (the app then computes the squads itself)', () => {
    expect(readFatalSquads(null, key, fatal, byId, formations)).toBeNull();
    expect(readFatalSquads({ ...shipped, key: 'otro' }, key, fatal, byId, formations)).toBeNull();
    expect(readFatalSquads({ ...shipped, version: FATAL_SQUADS_VERSION + 1 }, key, fatal, byId, formations)).toBeNull();
    expect(readFatalSquads({ ...shipped, sim: shipped.sim.slice(1) }, key, fatal, byId, formations)).toBeNull();
    const missingCard = { ...shipped, sim: shipped.sim.map((e, i) => (i === 0 ? { ...e, ids: ['no-existe', ...e.ids.slice(1)] } : e)) };
    expect(readFatalSquads(missingCard, key, fatal, byId, formations)).toBeNull();
  });

  it('an entry survives the round trip to disk; a plantilla without a squad stays without one', () => {
    const r = fromEntry(shipped.myclub[2], byId, formations)!;
    expect(toEntry(r)).toEqual(shipped.myclub[2]);
    const none = fromEntry({ formation: null, ids: [], rating: 0, chemistry: 0, stats: null, formationsTried: 30, message: 'sin química' }, byId, formations);
    expect(none?.option).toBeNull();
    expect(none?.message).toBe('sin química');
  });
});

describe("squads with the user's LTM cards", () => {
  const ltm: LtmData = read('ltm.json');
  const start = Object.fromEntries(ltm.cards.map((c) => [c.id, c.startRating]));

  it('LTM cards left at their start rating give the default squads (same key, the shipped file is used)', () => {
    expect(ltmSignature({ ltm, ratings: start })).toBe('');
    expect(withLtmKey(key, '')).toBe(key);
    expect(fatalSquadsKey(players, fatal, '')).toBe(key);
  });

  it('a changed LTM rating gives its own key, derived from the default one', () => {
    const maxed = { ...start, [ltm.cards[0].id]: ltm.cards[0].maxRating };
    const sig = ltmSignature({ ltm, ratings: maxed });
    expect(sig).toBe(`${ltm.cards[0].id}:${ltm.cards[0].maxRating}`);
    expect(withLtmKey(key, sig)).not.toBe(key);
    expect(withLtmKey(key, sig).startsWith(key)).toBe(true);
    expect(fatalSquadsKey(players, fatal, sig)).toBe(withLtmKey(key, sig));
  });

  it('maxed LTM cards play and SHOW at min(max, cap): their max in the uncapped plantilla, the cap in the others', () => {
    const maxed = Object.fromEntries(ltm.cards.map((c) => [c.id, c.maxRating]));
    const choice = { ltm, ratings: maxed };
    const picked = [fatal.sim.plantillas.find((p) => p.cap >= 99)!, fatal.sim.plantillas.find((p) => p.cap === 90)!];
    const two: FatalData = { sim: { ...fatal.sim, plantillas: picked }, myclub: { ...fatal.myclub, plantillas: [] } };
    const file = computeFatalSquads(players, formations, two, undefined, choice);
    const fileKey = withLtmKey(fatalSquadsKey(players, two), userCardsSignature(choice, []));
    expect(file.key).toBe(fileKey);
    const squads = readFatalSquads(file, fileKey, two, byId, formations, choice)!;
    const maxOf = new Map(ltm.cards.map((c) => [c.id, c.maxRating]));
    let shown = 0;
    squads.sim.forEach((r, i) => {
      for (const p of r.option!.players.filter((x) => maxOf.has(x.id))) {
        expect(p.rating, `${p.name} in cap ${picked[i].cap}`).toBe(Math.min(maxOf.get(p.id)!, picked[i].cap));
        shown += 1;
      }
    });
    expect(shown).toBeGreaterThan(0); // the uncapped squad does use maxed LTM cards
    // Read without the LTM ratings, the same ids would show the start-rating game cards (the bug this guards against).
    const plain = readFatalSquads(file, fileKey, two, byId, formations)!;
    const ltmInPlain = plain.sim[0].option!.players.filter((x) => maxOf.has(x.id));
    for (const p of ltmInPlain) expect(p.rating).toBe(byId.get(p.id)!.rating);
  }, LTM_SQUADS_TIMEOUT_MS);
});

describe("squads with the user's evolved cards", () => {
  const ltm: LtmData = read('ltm.json');
  const start = Object.fromEntries(ltm.cards.map((c) => [c.id, c.startRating]));
  const evo = read('evos.json').standard[0];
  const evolved: Player = { ...evolveCard(eligibleCards(players, evo)[0], evo, evo.points.length), id: 'testevo3' };

  it('with no evolved cards the signature, and so the key, is the default one (the shipped file stays valid)', () => {
    expect(userCardsSignature({ ltm, ratings: start }, [])).toBe('');
    expect(userCardsSignature(null, undefined)).toBe('');
    expect(evoSignature([])).toBe('');
    expect(withLtmKey(key, userCardsSignature({ ltm, ratings: start }, []))).toBe(key);
  });

  it('LTM-only signatures start with the LTM ratings and carry the LTM data they were made from', () => {
    const maxed = { ...start, [ltm.cards[0].id]: ltm.cards[0].maxRating };
    const sig = userCardsSignature({ ltm, ratings: maxed }, []);
    expect(sig.startsWith(`${ltmSignature({ ltm, ratings: maxed })}|ltmdata|`)).toBe(true);
  });

  it('new LTM data (ltm.json) changes the signature and the key, so stale personal squads are not served', () => {
    const maxed = { ...start, [ltm.cards[0].id]: ltm.cards[0].maxRating };
    const sig = userCardsSignature({ ltm, ratings: maxed }, []);
    const [first, ...rest] = ltm.cards;
    const ratingKey = String(first.startRating);
    const changedStats = { ...first.statsByRating, [ratingKey]: { ...first.statsByRating[ratingKey], PAC: first.statsByRating[ratingKey].PAC + 1 } };
    const newLtm: LtmData = { ...ltm, cards: [{ ...first, statsByRating: changedStats }, ...rest] };
    const changed = userCardsSignature({ ltm: newLtm, ratings: maxed }, []);
    expect(changed).not.toBe(sig);
    expect(withLtmKey(key, changed)).not.toBe(withLtmKey(key, sig));
    // The data of the LTM cards is in the key of any personal squads (evos or missing cards only too), never the default.
    expect(userCardsSignature({ ltm: newLtm, ratings: start }, [], ['x'])).not.toBe(userCardsSignature({ ltm, ratings: start }, [], ['x']));
    expect(userCardsSignature({ ltm: newLtm, ratings: start }, [])).toBe('');
  });

  it("an evolved card's special chemistry changes the signature and the key", () => {
    const sig = userCardsSignature({ ltm, ratings: start }, [evolved]);
    const otherChem = userCardsSignature({ ltm, ratings: start }, [{ ...evolved, specialChem: evolved.specialChem === 'full' ? '' : 'full' }]);
    expect(otherChem).not.toBe(sig);
    expect(withLtmKey(key, otherChem)).not.toBe(withLtmKey(key, sig));
  });

  it('an evo choice changes the signature and the key; another evolved card changes it again', () => {
    const sig = userCardsSignature({ ltm, ratings: start }, [evolved]);
    expect(sig).not.toBe('');
    expect(withLtmKey(key, sig)).not.toBe(key);
    expect(userCardsSignature({ ltm, ratings: start }, [{ ...evolved, att: evolved.att - 1 }])).not.toBe(sig);
    const maxed = { ...start, [ltm.cards[0].id]: ltm.cards[0].maxRating };
    expect(userCardsSignature({ ltm, ratings: maxed }, [evolved])).not.toBe(sig);
  });

  it('the evolved cards change the pool only under a cap they fit in', () => {
    expect(userCardsChangePool(byId, [], [evolved], evolved.rating)).toBe(true);
    expect(userCardsChangePool(byId, [], [evolved], evolved.rating - 1)).toBe(false);
    expect(userCardsChangePool(byId, [], [], 99)).toBe(false);
    const game = ltm.cards.map((c) => byId.get(c.id)!);
    expect(userCardsChangePool(byId, game, [], 99)).toBe(false); // LTM cards left as the game has them
    const raised = { ...game[0], rating: game[0].rating + 5 };
    expect(userCardsChangePool(byId, [raised], [], 99)).toBe(true);
    expect(userCardsChangePool(byId, [raised], [], game[0].rating - 1)).toBe(false); // neither version fits the cap
  });

  it('plantillas the user cards do not touch reuse the default entries as they are (no recomputing)', () => {
    const lowCap = { ...fatal.sim.plantillas[0], cap: Math.min(evolved.rating - 1, 60) };
    const reduced: FatalData = { sim: { ...fatal.sim, plantillas: [lowCap] }, myclub: { ...fatal.myclub, plantillas: [] } };
    const sentinel = { formation: null, ids: [], rating: 0, chemistry: 0, stats: null, formationsTried: 7, message: 'reused' };
    const defaults: FatalSquadsFile = { version: FATAL_SQUADS_VERSION, key: fatalSquadsKey(players, reduced), sim: [sentinel], myclub: [] };
    const file = computeFatalSquads(players, formations, reduced, undefined, { ltm, ratings: start }, { evoCards: [evolved], defaults });
    expect(file.sim[0]).toBe(sentinel);
    expect(file.key).toBe(withLtmKey(defaults.key, userCardsSignature({ ltm, ratings: start }, [evolved])));
  });

  it('defaults of another key are ignored, and an affected plantilla is computed with the evolved card', () => {
    const top = fatal.sim.plantillas.find((p) => p.cap >= 99)!;
    const reduced: FatalData = { sim: { ...fatal.sim, plantillas: [top] }, myclub: { ...fatal.myclub, plantillas: [] } };
    const sentinel = { formation: null, ids: [], rating: 0, chemistry: 0, stats: null, formationsTried: 7, message: 'reused' };
    const wrong: FatalSquadsFile = { version: FATAL_SQUADS_VERSION, key: 'other', sim: [sentinel], myclub: [] };
    const star: Player = { ...evolved, id: 'starevo', rating: 99, att: 99, ctl: 99, def: 99, PAC: 99, SHO: 99, PAS: 99, DRI: 99, DEF: 99, PHY: 99 };
    const file = computeFatalSquads(players, formations, reduced, undefined, null, { evoCards: [star], defaults: wrong });
    expect(file.sim[0]).not.toBe(sentinel);
    const fileKey = withLtmKey(fatalSquadsKey(players, reduced), userCardsSignature(null, [star]));
    expect(file.key).toBe(fileKey);
    // The evolved ids are not in the game data: the read finds them in the user's evolved cards (and fails without them).
    const squads = readFatalSquads(file, fileKey, reduced, byId, formations, null, [star]);
    expect(squads).not.toBeNull();
    if (file.sim[0].ids.includes('starevo')) {
      expect(readFatalSquads(file, fileKey, reduced, byId, formations)).toBeNull();
      expect(squads!.sim[0].option!.players.find((p) => p.id === 'starevo')).toBe(star);
    }
  }, EVOLVED_SQUADS_TIMEOUT_MS);
});

describe('cards the user does not own (missing)', () => {
  const entry = { formation: null, ids: ['a', 'b'], rating: 0, chemistry: 0, stats: null, formationsTried: 0, message: null };

  it('the signature is empty without them and changes with the set (order and repeats do not matter)', () => {
    expect(userCardsSignature(null, [], [])).toBe('');
    expect(missingSignature(['b', 'a', 'a'])).toBe('a,b');
    const sig = userCardsSignature(null, [], ['b', 'a']);
    expect(sig).not.toBe('');
    expect(userCardsSignature(null, [], ['a', 'b', 'b'])).toBe(sig);
    expect(userCardsSignature(null, [], ['a'])).not.toBe(sig);
    expect(withLtmKey('k', sig)).not.toBe('k');
  });

  it('a default squad is affected only when it uses a missing card', () => {
    expect(squadUsesMissing(entry, new Set(['b']))).toBe(true);
    expect(squadUsesMissing(entry, new Set(['z']))).toBe(false);
    expect(squadUsesMissing(entry, new Set())).toBe(false);
  });

  it('plantillas whose default squad uses a missing card are recomputed without it; the others are reused', () => {
    const top = fatal.sim.plantillas.find((p) => p.cap >= 99)!;
    const reduced: FatalData = { sim: { ...fatal.sim, plantillas: [top] }, myclub: { ...fatal.myclub, plantillas: [] } };
    const defaults = computeFatalSquads(players, formations, reduced);
    const used = defaults.sim[0].ids;
    const sentinel = { ...defaults.sim[0], message: 'reused' };
    const keep: FatalSquadsFile = { ...defaults, sim: [sentinel] };
    const untouched = computeFatalSquads(players, formations, reduced, undefined, null, { defaults: keep, missingIds: ['not-a-card'] });
    expect(untouched.sim[0]).toBe(sentinel);
    const redone = computeFatalSquads(players, formations, reduced, undefined, null, { defaults: keep, missingIds: [used[0]] });
    expect(redone.sim[0]).not.toBe(sentinel);
    expect(redone.sim[0].ids).not.toContain(used[0]);
    expect(redone.key).toBe(withLtmKey(defaults.key, userCardsSignature(null, [], [used[0]])));
  }, MISSING_SQUADS_TIMEOUT_MS);
});
