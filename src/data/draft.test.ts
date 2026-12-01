import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { asDraft, rowsToPlayers } from './store';
import type { CardStyle, DraftData, Lookups, Player } from './types';

const dataDir = resolve(__dirname, '../../data');
const imgDir = resolve(__dirname, '../../assets/img');
const load = <T,>(f: string): T => JSON.parse(readFileSync(resolve(dataDir, f), 'utf-8')) as T;
const raw = load<{ cols: string[]; rows: unknown[][] }>('players.json');
const byId = new Map<string, Player>(rowsToPlayers(raw.cols, raw.rows).map((p) => [p.id, p]));
const draft = load<DraftData>('draft.json');
const styles = load<Record<string, CardStyle>>('card_styles.json');
const lookups = load<Lookups>('lookups.json');

describe('Draft Leagues data (extracted from the 27.1 APK code)', () => {
  it('has the 3 leagues of the game, each with 3 reward cards won with 1, 2 and 3 titles', () => {
    expect(draft.leagues.map((l) => l.name).sort()).toEqual(['Belgian Pro League', 'EFL Championship', 'Serie A']);
    for (const l of draft.leagues) {
      expect(l.rewards.map((r) => r.wins)).toEqual([1, 2, 3]);
      expect(new Set(l.rewards.map((r) => r.era))).toEqual(new Set(['future', 'present', 'past']));
    }
  });

  it('every reward card is in players.json as a draft_league card of that league, rating going up with the titles', () => {
    for (const l of draft.leagues) {
      const cards = l.rewards.map((r) => byId.get(r.playerId));
      cards.forEach((c, i) => {
        expect(c, `${l.name} #${i + 1}`).toBeDefined();
        expect(c).toMatchObject({ color: 'draft_league', leagueId: l.leagueId, cardBg: `draft_league_${l.rewards[i].era}` });
        expect(styles[c!.cardBg]).toBeDefined();
        expect(existsSync(resolve(imgDir, 'card', `${c!.cardBg}.png`))).toBe(true);
      });
      const ratings = cards.map((c) => c!.rating);
      expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
      expect(lookups.leagues[String(l.leagueId)]).toBeDefined();
    }
  });

  it('matches the cards, eras and extras of the game', () => {
    const league = (id: string) => draft.leagues.find((l) => l.id === id)!;
    const names = (id: string) => league(id).rewards.map((r) => `${byId.get(r.playerId)!.name}:${byId.get(r.playerId)!.rating}:${r.era}`);
    expect(names('seriea')).toEqual(['Rodrigo Mora:93:future', 'McTominay:94:present', 'Scirea:95:past']);
    expect(names('belgian_pro_league')).toEqual(['Vanaken:91:present', 'Seys:93:future', 'Paul Van Himst:94:past']);
    expect(names('championship')).toEqual(['Pierce Charles:91:future', 'Huddlestone:92:past', 'Bowen:94:present']);
    expect(league('seriea').extras).toMatchObject([{ kind: 'pick', rating: 92, count: 1 }, { kind: 'pack', label: '90+', count: 3 }, { kind: 'coins', amount: 90000 }]);
    expect(league('belgian_pro_league').extras).toMatchObject([{ kind: 'pack', label: '89+', count: 3 }, { kind: 'item', count: 3 }, { kind: 'coins', amount: 60000 }]);
    expect(league('championship').extras).toMatchObject([{ kind: 'pack', label: '90+', count: 2 }, { kind: 'pick', rating: 91, count: 1 }, { kind: 'coins', amount: 70000 }]);
  });

  it('its badges and pack images exist under assets/img/draft and the colours are #rrggbb', () => {
    for (const l of draft.leagues) {
      expect(l.badge).toMatch(/\.webp$/);
      expect(existsSync(resolve(imgDir, 'draft', l.badge!))).toBe(true);
      for (const e of l.extras) if ('image' in e && e.image) expect(existsSync(resolve(imgDir, 'draft', e.image))).toBe(true);
    }
    const colors = Object.entries(draft.colors ?? {});
    expect(colors.length).toBeGreaterThan(10);
    for (const [k, v] of colors) {
      expect(k.startsWith('27_draft_league_')).toBe(true);
      expect(v).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it('asDraft accepts the file and treats a missing or empty one as no data', () => {
    expect(asDraft(draft)).toBe(draft);
    expect(asDraft(null)).toBeNull();
    expect(asDraft({ leagues: [] })).toBeNull();
    expect(asDraft('x')).toBeNull();
  });
});
