import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rowsToPlayers } from '../../data/store';
import type { Lookups, ObjectiveGroup, ObjectivesData, RewardInfo } from '../../data/types';
import {
  asObjectives, doneCount, groupRewardCard, groupsForTab, isNewGroup, OBJECTIVES_DONE_KEY, parseStoredDone, readStoredDone,
  toggleDone, writeStoredDone, type StorageLike,
} from './objectives';
import { objectiveConditionText, taskSentence, taskTitle } from './objectiveText';
import { rewardView } from '../sbc/rewardText';

const dataDir = resolve(__dirname, '../../../data');
const read = <T,>(name: string): T => JSON.parse(readFileSync(resolve(dataDir, name), 'utf-8'));
const { groups } = read<ObjectivesData>('objectives.json');
const lookups = read<Lookups>('lookups.json');
const players = read<{ cols: string[]; rows: unknown[][] }>('players.json');
const byId = new Map(rowsToPlayers(players.cols, players.rows).map((p) => [p.id, p]));
const rewards = read<Record<string, RewardInfo>>('rewards.json');
const nico = groups.find((g) => g.id === '27_6') as ObjectiveGroup;
const task = (id: number) => nico.tasks.find((t) => t.id === id)!;

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { items: Record<string, string> } {
  const items = { ...initial };
  return { items, getItem: (k) => items[k] ?? null, setItem: (k, v) => { items[k] = v; } };
}

describe('objectives data', () => {
  it('is missing or malformed -> no groups', () => {
    expect(asObjectives(null)).toEqual({ groups: [] });
    expect(asObjectives({ groups: 3 })).toEqual({ groups: [] });
    expect(asObjectives({ groups: [] }).groups).toEqual([]);
  });

  it('only season 27 groups, newest first, with their reward card in the players', () => {
    // 27_1..27_4 are built into the game (no update time); 27_5 and later come from the server.
    expect(groups.map((g) => g.id)).toEqual(['27_6', '27_5', '27_4', '27_3', '27_2', '27_1']);
    expect(groups.filter((g) => g.updatedAt === null).map((g) => g.name)).toEqual(['Djed Spence', 'Hulk', 'Vitinha', 'Karl-Heinz Rummenigge']);
    expect(groupRewardCard(nico, byId)?.name).toBe('Nico Paz');
    for (const id of ['id027', 'id026', 'id025', 'id024']) expect(byId.has(id)).toBe(true);
  });

  it('every reward of every group and task has a name (no raw reward type is shown)', () => {
    const all = groups.flatMap((g) => [...g.rewards, ...g.tasks.flatMap((t) => t.rewards)]);
    for (const r of all) {
      const v = rewardView(r, rewards, lookups, byId);
      expect(v.title, r.type).not.toBe(r.type);
      expect(v.title).not.toBe('');
    }
    expect(rewardView({ type: 'ltm_points', amount: 2000 }, rewards, lookups, byId).title).toBe('2000 puntos LTM');
    expect(rewardView({ type: 'inc_world_potm_nominee_5', amount: 7 }, rewards, lookups, byId).title).toBe('5% World POTM Nominee Pack');
  });
});

describe('objective texts', () => {
  it('titles by category', () => {
    expect(taskTitle('draftEasy')).toBe('DRAFT EASY · BUILDER');
    expect(taskTitle('packAny')).toBe('SOBRES');
    expect(taskTitle('mystery')).toBe('MYSTERY');
  });

  it('draft conditions read like the game: label, min/max and crest', () => {
    const texts = task(120).draftConditions.map((c) => objectiveConditionText(c, lookups));
    expect(texts.map((t) => `${t.label}: ${t.target}`)).toEqual(['Serie A: mín. 8', 'Cartas 91+: mín. 2', 'Química: mín. 30']);
    expect(texts[0].icon).toContain('/league/31.png');
    const mixed = task(121).draftConditions.map((c) => objectiveConditionText(c, lookups).label);
    expect(mixed).toEqual(['Real Madrid', 'Como', 'Mismo club', 'Naciones', 'Química']);
    expect(objectiveConditionText({ type: 'nation', op: 'max', attr: '45', value: 4 }, lookups)).toMatchObject({ label: 'Spain', target: 'máx. 4' });
  });

  it('sentences of every category', () => {
    expect(taskSentence(task(120), lookups)).toBe('Completa 5 drafts que cumplan todas estas condiciones');
    expect(taskSentence(task(121), lookups)).toBe('Completa 1 draft que cumpla todas estas condiciones');
    expect(taskSentence(task(127), lookups)).toBe('Marca 10 goles en drafts con jugadores de la liga Serie A');
    expect(taskSentence(task(128), lookups)).toBe('Da 3 asistencias en drafts con jugadores de Real Madrid');
    expect(taskSentence(task(129), lookups)).toBe('Mantén la portería a cero 2 veces en drafts con al menos 2 jugadores de Argentina');
    expect(taskSentence(task(130), lookups)).toBe('Gana 5 duelos en Fatal Draft con jugadores en posición CAM');
    expect(taskSentence(task(131), lookups)).toBe('Gana 3 duelos en Fatal Draft con cartas de tipo World POTM Nominee');
    expect(taskSentence(task(134), lookups)).toBe('Gana 4 partidos de Fatal My Club con al menos 9 jugadores de la liga Serie A');
    expect(taskSentence(task(135), lookups)).toBe('Consigue en cualquier sobre una carta World POTM Nominee CAM de Como');
    expect(taskSentence(task(126), lookups)).toBe('Consigue en un sobre una carta de Como de media 78+ (2 veces)');
  });
});

describe('objectives marked as done', () => {
  it('keeps only whole task ids; malformed text counts as nothing saved', () => {
    expect(parseStoredDone('{"27_6":[120,120,"x",1.5,121],"27_5":[],"a":3}')).toEqual({ '27_6': [120, 121] });
    expect(parseStoredDone('nope')).toEqual({});
    expect(parseStoredDone('[1]')).toEqual({});
    expect(parseStoredDone(null)).toEqual({});
  });

  it('toggles without mutating and drops empty groups', () => {
    const a = toggleDone({}, '27_6', 120);
    const b = toggleDone(a, '27_6', 121);
    expect(b).toEqual({ '27_6': [120, 121] });
    expect(a).toEqual({ '27_6': [120] });
    expect(toggleDone(a, '27_6', 120)).toEqual({});
  });

  it('saves and restores; blocked storage never throws', () => {
    const storage = memoryStorage();
    expect(writeStoredDone(storage, { '27_6': [120] })).toBe(true);
    expect(storage.items[OBJECTIVES_DONE_KEY]).toBe('{"27_6":[120]}');
    expect(readStoredDone(storage)).toEqual({ '27_6': [120] });
    const broken: StorageLike = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); } };
    expect(readStoredDone(broken)).toEqual({});
    expect(writeStoredDone(broken, {})).toBe(false);
    expect(writeStoredDone(null, {})).toBe(false);
  });

  it('counts only tasks that exist and sorts groups into the tabs', () => {
    const now = new Date('2026-11-14T12:00:00Z');
    const alexia = groups.find((g) => g.id === '27_5') as ObjectiveGroup;
    expect(doneCount(nico, { '27_6': [120, 121, 99999] })).toBe(2);
    expect(isNewGroup(nico, now)).toBe(true);
    expect(isNewGroup(alexia, now)).toBe(false);
    expect(isNewGroup({ ...nico, updatedAt: null }, now)).toBe(false);
    // Like the game: nothing marked = every group is "Nuevos".
    expect(groupsForTab(groups, 'new', {}, now)).toHaveLength(groups.length);
    expect(groupsForTab(groups, 'pending', {}, now)).toEqual([]);
    expect(groupsForTab(groups, 'done', {}, now)).toEqual([]);
    const started = { [nico.id]: [nico.tasks[0].id] };
    expect(groupsForTab(groups, 'pending', started, now).map((g) => g.id)).toEqual(['27_6']);
    expect(groupsForTab(groups, 'new', started, now)).toHaveLength(groups.length - 1);
    const allAlexia = { '27_5': alexia.tasks.map((t) => t.id) };
    expect(groupsForTab(groups, 'done', allAlexia, now).map((g) => g.id)).toEqual(['27_5']);
    expect(groupsForTab(groups, 'new', allAlexia, now).map((g) => g.id)).toEqual(['27_6', '27_4', '27_3', '27_2', '27_1']);
  });
});
