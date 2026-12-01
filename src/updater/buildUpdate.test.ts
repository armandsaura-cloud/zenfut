import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import type { CardStyle, EvoData, FatalData, Lookups, ObjectivesData, SbcData } from '../data/types';
import { buildUpdate, changeSummary, diffBundles, isNewerVersion, NO_CHANGES, validateBundle, type Bundle, type ServerSnapshot } from './buildUpdate';
import type { FsDocument } from './firestore';
import { installedPlayers, installedStyles } from './fixtures/installed27_0_5';
import { loadFixture, readBundledJson } from './fixtures/loadFixture';
import { CHANCE_PACK_RX } from '../lib/sbc/rewardText';
import { BRAND } from '../brand';

const dataDir = resolve(__dirname, '../../data');
const fixture = (name: string): FsDocument => loadFixture<FsDocument>(name);
const bundled = <T,>(name: string): T => readBundledJson<T>(dataDir, name);
const knownRewards = new Set(Object.keys(bundled<Record<string, unknown>>('rewards.json')));
const options = { knownRewards, gameVersion: '27.0.5' };
const config = { updateAndroid: '27.0.5' };
const style = (top: string): CardStyle => ({
  w: 645, h: 791, text: '#f7f3ea', accent: '#ff7a00', light: false, official: true, top, middle: top, bottom: top, bottom2: top,
});
const nothingNew: ServerSnapshot = {
  config, updates: [fixture('updates_27_11.json')], sbcGroups: [fixture('sbcGroups_27_8.json')],
  evosElite: null, evosStandard: null, fatalSim: null, fatalMyClub: null, images: [], objectives: [], newStyles: {},
};
const withNews: ServerSnapshot = {
  config,
  updates: [fixture('updates_27_11.json'), fixture('updates_27_13.json')],
  sbcGroups: [fixture('sbcGroups_27_8.json'), fixture('sbcGroups_27_14.json')],
  evosElite: fixture('evosElite_27_4.json'),
  evosStandard: fixture('evosStandard_1008.json'),
  fatalSim: null, fatalMyClub: null,
  images: [fixture('images_27_3.json')],
  objectives: [],
  newStyles: { halloween: style('#ff7a00'), halloween_hero: style('#ff7a01'), heritage: style('#ecbe9b') },
};
const ids = (b: Bundle) => b.players.rows.map((r) => r[0] as string);
// The data as installed when the fixtures were captured (27.0.5 cards, without the fixture designs); one pass with
// nothing new recounts its lookups so the bundle is self-consistent.
const base: Bundle = buildUpdate({
  players: installedPlayers(bundled('players.json')),
  lookups: bundled<Lookups>('lookups.json'),
  sbcs: bundled<SbcData>('sbcs.json'),
  evos: bundled<EvoData>('evos.json'),
  cardStyles: installedStyles(bundled<Record<string, CardStyle>>('card_styles.json')),
  fatal: bundled<FatalData>('fatal.json'),
  objectives: bundled<ObjectivesData>('objectives.json'),
}, nothingNew, options).bundle;

describe('updater: rebuilding the data from the server', () => {
  it('with nothing new on the server, every file stays exactly the same', () => {
    const { bundle, changes, problems } = buildUpdate(base, nothingNew, options);
    expect(bundle).toEqual(base);
    expect(changes).toEqual(NO_CHANGES);
    expect(problems.errors).toEqual([]);
  });

  it('adds new cards, the cards of a new SBC group and of a new elite evo, and the new card designs', () => {
    const { bundle, changes, problems } = buildUpdate(base, withNews, options);
    expect(problems.errors).toEqual([]);
    // 6 Halloween / Heritage cards, Dobrin (reward of the new group) and the 3 David Luiz stages.
    expect(bundle.players.rows.length).toBe(base.players.rows.length + 10);
    expect(ids(bundle)).toEqual(expect.arrayContaining(['id011', 'id012', 'id013', 'id014', 'id100896715']));
    expect(changes.newCards.map((c) => c.id)).toContain('id100896715');
    expect(changes.newCards).toHaveLength(10);
    // A new rarity gets its own card background and the name the game gives it.
    const col = (name: string) => base.players.cols.indexOf(name);
    const raphinha = bundle.players.rows.find((r) => r[0] === 'id100896715')!;
    expect(raphinha[col('cardBg')]).toBe('halloween');
    expect(raphinha[col('face')]).toBe('p100896715');
    expect(bundle.lookups.rarities.halloween).toEqual({ name: 'Ultimate Scream', cards: expect.any(Number) });
    expect(bundle.cardStyles.heritage.top).toBe('#ecbe9b');
    expect(changes.newRarities).toEqual(['Heritage', 'Ultimate Scream', 'Ultimate Scream Hero']);
    // The new group joins the ones already there (code and server); the old server groups stay.
    expect(bundle.sbcs.groups.map((g) => g.id)).toEqual([...base.sbcs.groups.map((g) => g.id), 14]);
    expect(changes.newGroups).toEqual([{ id: 14, name: expect.any(String) }]);
    // "Choose your card" evos are the current server rotation (replaces the installed set); the new one is reported.
    expect(bundle.evos.standard.map((e) => e.name)).toEqual(['German Defender', 'Silver Maestro', 'Pacy Bronze', 'Austrian Bundesliga Bronze']);
    expect(changes.newEvosStandard).toEqual(['Austrian Bundesliga Bronze']);
    expect(changes.standardChanged).toBe(true);
    expect(bundle.evos.elite.map((e) => e.name)).toEqual(['Yan Diomande', 'Emre Can', 'Morgan Rogers', 'David Luiz']);
    expect(changes.newEvos).toEqual(['David Luiz']);
  });

  it('counts per nation / league / club / rarity follow the new cards', () => {
    const { bundle } = buildUpdate(base, withNews, options);
    const spain = (l: Lookups) => l.nations['45'].cards;
    const known = new Set(ids(base));
    const added = bundle.players.rows.filter((r) => !known.has(r[0] as string) && r[6] === 45).length;
    expect(spain(bundle.lookups)).toBe(spain(base.lookups) + added);
  });

  it('a new game version is reported (its code-only content needs the APK)', () => {
    const { changes, problems } = buildUpdate(base, { ...nothingNew, config: { updateAndroid: '27.0.6' } }, options);
    expect(changes.gameVersion).toBe('27.0.6');
    expect(problems.warnings.join(' ')).toMatch(/27\.0\.6/);
  });

  it('only a newer game version is news (an older server config than the installed data is not)', () => {
    expect(isNewerVersion('27.0.6', '27.0.5')).toBe(true);
    expect(isNewerVersion('27.0.10', '27.0.9')).toBe(true);
    expect(isNewerVersion('27.0.5', '27.0.6')).toBe(false);
    expect(isNewerVersion('27.0.6', '27.0.6')).toBe(false);
    const { changes } = buildUpdate(base, nothingNew, { ...options, gameVersion: '27.0.6' });
    expect(changes.gameVersion).toBeNull();
  });

  it('documents of other seasons are ignored', () => {
    const other = { ...fixture('sbcGroups_27_14.json'), name: 'projects/x/databases/(default)/documents/sbcGroups/14' };
    const { bundle } = buildUpdate(base, { ...nothingNew, sbcGroups: [other] }, options);
    expect(bundle.sbcs).toEqual(base.sbcs);
  });

  it('reward types the app does not know are a warning, not an error', () => {
    const { problems } = buildUpdate(base, withNews, { ...options, knownRewards: new Set(['coins']) });
    expect(problems.errors).toEqual([]);
    expect(problems.warnings.join(' ')).toMatch(/89_special/);
  });

  it('"n% <card type> Pack" rewards (inc_/guar_) are named from the card type, so they are not reported as unknown', () => {
    const { problems } = buildUpdate(base, withNews, { ...options, knownRewards: new Set(['coins']) });
    expect(problems.warnings.join(' ')).not.toMatch(/inc_|guar_/);
    expect(CHANCE_PACK_RX.test('inc_world_potm_nominee_10')).toBe(true);
    expect(CHANCE_PACK_RX.test('89_special')).toBe(false);
  });
});

describe('updater: safety checks', () => {
  it('losing cards, repeated ids or an elite evo stage that is not a card are errors', () => {
    const fewer = { ...base, players: { ...base.players, rows: base.players.rows.slice(1) } };
    expect(validateBundle(base, fewer).errors.join(' ')).toMatch(/cartas/);
    const twice = { ...base, players: { ...base.players, rows: [...base.players.rows, base.players.rows[0]] } };
    expect(validateBundle(base, twice).errors.join(' ')).toMatch(/repetid/);
    const lost = { ...base, evos: { ...base.evos, elite: [{ ...base.evos.elite[0], stages: ['id_missing'] }] } };
    expect(validateBundle(base, lost).errors.join(' ')).toMatch(/id_missing/);
    const dupStd = { ...base, evos: { ...base.evos, standard: [...base.evos.standard, base.evos.standard[0]] } };
    expect(validateBundle(base, dupStd).errors.join(' ')).toMatch(/evos a tu elección/);
    expect(validateBundle(base, base).errors).toEqual([]);
  });
});

describe('updater: summary of the news', () => {
  it('says what is new in one line', () => {
    const { changes } = buildUpdate(base, withNews, options);
    expect(changeSummary(changes)).toBe('10 cartas nuevas · 1 grupo de SBC nuevo · 1 evo de jugador nueva · 1 evo a tu elección nueva · 3 diseños de carta nuevos');
    expect(changeSummary(NO_CHANGES)).toBe('Sin novedades');
  });
});

describe('updater: weekly Fatal bonuses', () => {
  it('the current week replaces the installed Fatal bonuses and is reported', () => {
    const snap: ServerSnapshot = { ...nothingNew, fatalSim: fixture('fatalSim_27_6.json') };
    const { bundle, changes, problems } = buildUpdate(base, snap, options);
    expect(problems.errors).toEqual([]);
    expect(bundle.fatal.sim.week).toBe('27_6');
    expect(bundle.fatal.sim.plantillas).toHaveLength(7);
    expect(bundle.fatal.sim.plantillas[0].cap).toBe(70); // the fixture changed this cap from 71
    expect(bundle.fatal.sim.plantillas[0].bonuses.length).toBeGreaterThan(0);
    // My Club had no document in this snapshot, so it keeps the installed data.
    expect(bundle.fatal.myclub).toEqual(base.fatal.myclub);
    expect(changes.fatalChanged).toBe(true);
    expect(changeSummary(changes)).toContain('bonuses del Fatal nuevos');
  });

  it('a malformed Fatal document keeps the installed bonuses (never invents them)', () => {
    const broken = { ...fixture('fatalSim_27_6.json') };
    broken.fields = { ...broken.fields, series: { arrayValue: { values: [] } } };
    const { bundle, changes, problems } = buildUpdate(base, { ...nothingNew, fatalSim: broken }, options);
    expect(bundle.fatal.sim).toEqual(base.fatal.sim);
    expect(changes.fatalChanged).toBe(false);
    expect(problems.warnings.join(' ')).toMatch(/Fatal Sim/);
  });
});

describe('updater: objectives', () => {
  const NOMINEES = ['id027', 'id026', 'id025', 'id024'];
  // The data as it was before the group existed: its reward cards and the group itself are missing.
  const before: Bundle = {
    ...base,
    players: { ...base.players, rows: base.players.rows.filter((r) => !NOMINEES.includes(r[0] as string)) },
    objectives: { groups: [] },
  };
  const withObjective: ServerSnapshot = { ...nothingNew, objectives: [fixture('objectives_27_6.json')] };

  it('the reward cards that only exist inside the group are added to the players', () => {
    const { bundle, changes, problems } = buildUpdate(before, withObjective, options);
    expect(problems.errors).toEqual([]);
    expect(ids(bundle)).toEqual(expect.arrayContaining(NOMINEES));
    expect(changes.newCards.map((c) => c.id).sort()).toEqual([...NOMINEES].sort());
    expect(problems.warnings.join(' ')).not.toMatch(/inc_|ltm_points/);
  });

  it('the group comes out as objectives.json, newest first, and is reported', () => {
    const older = { ...base.objectives.groups[0], id: '27_5', name: 'Old' };
    const { bundle, changes } = buildUpdate({ ...before, objectives: { groups: [older] } }, withObjective, options);
    expect(bundle.objectives.groups.map((g) => g.id)).toEqual(['27_6', '27_5']);
    expect(bundle.objectives.groups[0]).toEqual(base.objectives.groups.find((g) => g.id === '27_6'));
    expect(changes.newObjectives).toEqual(['Nico Paz']);
    expect(changeSummary(changes)).toContain('1 grupo de objetivos nuevo');
  });

  it('the groups built into the game stay when the server does not list them, and the server wins on the same id', () => {
    const builtIn = base.objectives.groups.filter((g) => g.updatedAt === null);
    expect(builtIn.length).toBeGreaterThan(0);
    const { bundle } = buildUpdate(base, withObjective, options);
    const kept = bundle.objectives.groups.map((g) => g.id);
    for (const g of builtIn) expect(kept).toContain(g.id);
    expect(kept[0]).toBe('27_6');
    expect(bundle.objectives.groups.filter((g) => g.id === '27_6')).toHaveLength(1);
    // A group of the installed data with the id of a server group is replaced by the server one.
    const stale = { ...builtIn[0], id: '27_6' };
    const { bundle: merged } = buildUpdate({ ...base, objectives: { groups: [stale, ...builtIn.slice(1)] } }, withObjective, options);
    expect(merged.objectives.groups.filter((g) => g.id === '27_6').map((g) => g.name)).toEqual(['Nico Paz']);
  });

  it('documents of other seasons or without fields are ignored', () => {
    const other = { ...fixture('objectives_27_6.json'), name: 'projects/x/databases/(default)/documents/objectives/6' };
    const empty = { name: 'projects/x/databases/(default)/documents/objectives/27_9' };
    const { bundle, problems } = buildUpdate(before, { ...nothingNew, objectives: [other, empty] }, options);
    expect(bundle.objectives.groups).toEqual([]);
    expect(problems.warnings).toEqual([]);
  });
});

describe('updater: SBC groups saved with the old spelling of badges and category', () => {
  /** The same data as `base`, but written the way updates saved before the neutral data were: absolute URLs, brand category. */
  const oldSpelling = (b: Bundle): Bundle => ({
    ...b,
    sbcs: {
      ...b.sbcs,
      groups: b.sbcs.groups.map((g) => ({
        ...g,
        badge: g.badge.replace('__CDN_BASE__', BRAND.cdnBase),
        category: g.category === 'legends' ? BRAND.gameId : g.category,
        sbcs: g.sbcs.map((s) => ({ ...s, badge: s.badge.replace('__CDN_BASE__', BRAND.cdnBase) })),
      })),
    },
  });

  it('the committed data is neutral (relative badges, legends category) and the old spelling differs only in text', () => {
    const groups = base.sbcs.groups;
    expect(groups.some((g) => g.category === 'legends')).toBe(true);
    expect(JSON.stringify(base.sbcs)).toContain('__CDN_BASE__/sbc/');
    expect(JSON.stringify(oldSpelling(base).sbcs)).not.toContain('__CDN_BASE__');
  });

  it('is not reported as a changed group when only the spelling differs', () => {
    const changes = diffBundles(oldSpelling(base), base, null, (id) => id);
    expect(changes.changedGroups).toEqual([]);
    expect(changes.newGroups).toEqual([]);
  });

  it('still reports a real change', () => {
    const edited = { ...base, sbcs: { ...base.sbcs, groups: base.sbcs.groups.map((g, i) => (i === 0 ? { ...g, name: `${g.name}!` } : g)) } };
    expect(diffBundles(oldSpelling(base), edited, null, (id) => id).changedGroups).toHaveLength(1);
  });
});

describe('updater: cards the server sends incomplete', () => {
  /** A copy of a document with its first card missing a required field (`rating`). */
  const withBrokenCard = (doc: FsDocument): FsDocument => {
    const copy = structuredClone(doc) as unknown as { fields: { players: { arrayValue: { values: { mapValue: { fields: Record<string, unknown> } }[] } } } };
    delete copy.fields.players.arrayValue.values[0].mapValue.fields.rating;
    return copy as unknown as FsDocument;
  };

  it('reports which source collections had rejected cards, still builds the valid ones and warns with the count only', () => {
    const server: ServerSnapshot = { ...withNews, updates: [fixture('updates_27_11.json'), withBrokenCard(fixture('updates_27_13.json'))] };
    const result = buildUpdate(base, server, options);
    expect(result.rejectedFrom).toEqual(['updates']);
    expect(result.problems.warnings.join(' ')).toMatch(/1 cartas? del servidor venían incompletas/);
    expect(result.bundle.players.rows.length).toBe(base.players.rows.length + 9);
  });

  it('reports nothing when every card is valid', () => {
    expect(buildUpdate(base, withNews, options).rejectedFrom).toEqual([]);
  });

  it('tells apart the collections (SBC groups) that had the rejected cards', () => {
    const server: ServerSnapshot = { ...withNews, sbcGroups: [fixture('sbcGroups_27_8.json'), withBrokenCard(fixture('sbcGroups_27_14.json'))] };
    expect(buildUpdate(base, server, options).rejectedFrom).toEqual(['sbcGroups']);
  });
});
