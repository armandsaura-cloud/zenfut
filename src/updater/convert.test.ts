import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import type { EvoData, ObjectivesData, SbcData } from '../data/types';
import { eliteEvoFromServer, faceUrl, fatalWeekFromServer, groupFromServer, objectiveGroupFromServer, playerRow, standardEvoFromServer } from './convert';
import { decodeDoc, docId, seasonNumber, type FsDocument } from './firestore';
import { asServerPlayer, serverPlayers } from './serverData';
import { BRAND } from '../brand';
import { loadFixture, readBundledJson } from './fixtures/loadFixture';

const dataDir = resolve(__dirname, '../../data');
const fixture = (name: string): FsDocument => loadFixture<FsDocument>(name);
const bundled = <T,>(name: string): T => readBundledJson<T>(dataDir, name);
const players = bundled<{ cols: string[]; rows: unknown[][] }>('players.json');
const rowById = new Map(players.rows.map((r) => [r[0] as string, r]));
const backgrounds = new Set(Object.keys(bundled<Record<string, unknown>>('card_styles.json')));

describe('Firestore documents', () => {
  it('decodes every value kind of the REST API', () => {
    const doc: FsDocument = {
      name: 'projects/p/databases/(default)/documents/updates/27_3',
      fields: {
        s: { stringValue: 'a' }, i: { integerValue: '7' }, d: { doubleValue: 1.5 }, b: { booleanValue: true },
        n: { nullValue: null }, m: { mapValue: { fields: { x: { integerValue: '1' } } } },
        a: { arrayValue: { values: [{ stringValue: 'y' }, { integerValue: '2' }] } }, e: { arrayValue: {} },
      },
    };
    expect(decodeDoc(doc)).toEqual({ s: 'a', i: 7, d: 1.5, b: true, n: null, m: { x: 1 }, a: ['y', 2], e: [] });
    expect(docId(doc)).toBe('27_3');
  });

  it('only season 27 documents count', () => {
    expect(seasonNumber('27_14')).toBe(14);
    expect(seasonNumber('14')).toBeNull();
    expect(seasonNumber('26_3')).toBeNull();
    expect(seasonNumber('27_x')).toBeNull();
  });
});

describe('server cards', () => {
  const cards = serverPlayers(decodeDoc(fixture('updates_27_11.json')));

  it('come out exactly as the cards we already have (same row, column by column)', () => {
    expect(cards.length).toBe(12);
    for (const p of cards) expect(playerRow(p, backgrounds)).toEqual(rowById.get(p.id));
  });

  it('a malformed record is rejected instead of breaking the data', () => {
    expect(asServerPlayer({ ...cards[0], rating: 'x' })).toBeNull();
    expect(asServerPlayer({ ...cards[0], id: undefined })).toBeNull();
    expect(asServerPlayer(null)).toBeNull();
  });

  it('face images: by card id for special faces, by real player otherwise (CDN of season 27)', () => {
    expect(faceUrl('p100896715')).toBe(`${BRAND.cdnBase}/faces/p100896715_small.png`);
    expect(faceUrl('n233419')).toBe(`${BRAND.cdnBase}/normalFacesSmall/233419.png`);
  });
});

describe('server SBC groups and elite evos', () => {
  it('an SBC group comes out exactly as the one we already have (Malen, group 8)', () => {
    const sbcs = bundled<SbcData>('sbcs.json');
    expect(groupFromServer(decodeDoc(fixture('sbcGroups_27_8.json')))).toEqual(sbcs.groups.find((g) => g.id === 8));
  });

  it('the elite evos come out exactly as the ones extracted from the game code', () => {
    const evos = bundled<EvoData>('evos.json');
    const server = (decodeDoc(fixture('evosElite_27_4.json')).evos as unknown[]).map(eliteEvoFromServer);
    for (const known of evos.elite) expect(server.find((e) => e?.id === known.id)).toEqual(known);
  });

  it('a new elite evo lists its base card first, then the stages by rating', () => {
    const server = (decodeDoc(fixture('evosElite_27_4.json')).evos as unknown[]).map(eliteEvoFromServer);
    const luiz = server.find((e) => e?.name === 'David Luiz')!;
    expect(luiz.stages).toEqual(['id179944', 'id012', 'id013', 'id014']);
    expect(luiz.points).toEqual([100, 150, 250]);
  });

  it('the "choose your card" evos come out exactly as the ones extracted from the game code', () => {
    const evos = bundled<EvoData>('evos.json');
    const server = (decodeDoc(fixture('evosStandard_1008.json')).evos as unknown[]).map(standardEvoFromServer);
    for (const known of evos.standard) expect(server.find((e) => e?.id === known.id)).toEqual(known);
  });
});

describe('Fatal weekly bonuses', () => {
  it('maps element conditions to per-card bonuses and team conditions to squad bonuses', () => {
    const week = fatalWeekFromServer(fixture('fatalSim_27_6.json'))!;
    expect(week.week).toBe('27_6');
    expect(week.plantillas).toHaveLength(7);
    // An element condition (e.g. "has a card of league 16") → a per-card bonus keyed by that id.
    expect(week.plantillas[0].cap).toBe(70);
    expect(week.plantillas[0].bonuses[0]).toMatchObject({ kind: 'league', id: 16 });
    // A team condition (e.g. "5+ different card types") → a team bonus with op/value, no id.
    const team = week.plantillas.flatMap((p) => p.bonuses).find((b) => 'op' in b);
    expect(team).toMatchObject({ op: 'min' });
    expect(team && 'id' in team).toBe(false);
    // A card-type (colour) condition keeps the colour string as the id.
    const color = week.plantillas[6].bonuses.find((b) => (b as { id?: unknown }).id === 'halloween_hero');
    expect(color).toMatchObject({ kind: 'color', id: 'halloween_hero' });
  });

  it('returns null when the document has the wrong number of plantillas (the installed data is kept)', () => {
    const doc = fixture('fatalSim_27_6.json');
    const broken = { ...doc, fields: { ...doc.fields, series: { arrayValue: { values: [] } } } };
    expect(fatalWeekFromServer(broken)).toBeNull();
    expect(fatalWeekFromServer(null)).toBeNull();
  });

  it('reads a "max N of the same nation" condition (week 27_7 of My Club used to be rejected whole)', () => {
    const week = fatalWeekFromServer(fixture('fatalMyClub_27_7.json'))!;
    expect(week).not.toBeNull();
    const cap82 = week.plantillas.find((p) => p.cap === 82)!;
    expect(cap82.bonuses).toContainEqual({ kind: 'same_nation', op: 'max', value: 2, att: 0, ctl: 2, def: 0 });
  });

  it('reads a "min N special cards" condition (real week that used to be rejected whole)', () => {
    const week = fatalWeekFromServer(fixture('fatalSim_27_6_special.json'))!;
    expect(week).not.toBeNull();
    expect(week.plantillas).toHaveLength(7);
    const cap90 = week.plantillas.find((p) => p.cap === 90)!;
    expect(cap90.bonuses).toContainEqual({ kind: 'special_cards', op: 'min', value: 8, att: 1, ctl: 1, def: 1 });
  });
});

describe('server objective groups', () => {
  const doc = fixture('objectives_27_6.json');
  const group = () => objectiveGroupFromServer(docId(doc), decodeDoc(doc), doc.updateTime ?? null);

  it('come out exactly as the group in objectives.json (same conversion as tools/build_data.py)', () => {
    const known = bundled<ObjectivesData>('objectives.json').groups.find((g) => g.id === '27_6');
    expect(group()).toEqual(known);
  });

  it('reads the reward card, the empty filters and the pack conditions', () => {
    const g = group()!;
    expect(g.rewards[0]).toEqual({ type: 'card', color: 'world_potm', min: 47, max: 99, ids: ['id027'], amount: 1 });
    expect(g.tasks).toHaveLength(18);
    expect(g.tasks[0].condition).toBeNull();
    expect(g.tasks[0].draftConditions[1]).toEqual({ type: 'player_rating', op: 'min', attr: '91', value: 2 });
    expect(g.tasks.find((t) => t.id === 127)!.condition).toEqual({ type: 'league', op: 'min', attr: '31', value: 1 });
    expect(g.tasks.find((t) => t.id === 135)!.packConditions).toEqual([
      { type1: 'club', attr1: '1745', type2: 'position', attr2: 'CAM', color: 'world_potm_nominee', amount: 1 },
    ]);
    // A card reward without fixed ids is a colour + rating range.
    expect(g.tasks.find((t) => t.id === 133)!.rewards[0]).toMatchObject({ type: 'card', color: 'special', min: 86, max: 89, ids: [] });
  });

  it('the cards of the group come out as the cards in players.json', () => {
    const cards = serverPlayers(decodeDoc(doc));
    expect(cards.map((c) => c.id)).toEqual(['id027', 'id026', 'id025', 'id024']);
    for (const p of cards) expect(playerRow(p, backgrounds)).toEqual(rowById.get(p.id));
  });

  it('a group without name or tasks is rejected', () => {
    expect(objectiveGroupFromServer('27_9', { objectives: [] }, null)).toBeNull();
    expect(objectiveGroupFromServer('27_9', { name: 'x', objectives: [{ id: 1 }] }, null)).toBeNull();
  });
});
