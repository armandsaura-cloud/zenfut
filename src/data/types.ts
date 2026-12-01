import type { Bonus } from '../engine/fatal';
import type { ReleaseDates } from '../lib/cards/cardRelease';

export interface Player {
  id: string;
  name: string;
  rating: number;
  pos: string;
  alt: string[];
  color: string;
  nationId: number;
  leagueId: number;
  clubId: number;
  PAC: number; SHO: number; PAS: number; DRI: number; DEF: number; PHY: number;
  att: number; ctl: number; def: number;
  baseId: number;
  itemId: number;
  totw: number;
  packable: number;
  tradable: boolean;
  inTokens: boolean;
  inPicks: boolean;
  specialChem: string;
  date: number;
  face: string;
  cardBg: string;
  flags: number;
}

export interface LookupEntry { name: string; nameSource: 'game' | 'ea' | null; img: boolean; cards: number }
export interface Lookups { nations: Record<string, LookupEntry>; leagues: Record<string, LookupEntry>; clubs: Record<string, LookupEntry>; rarities: Record<string, RarityEntry> }
export interface CardStyle {
  w: number; h: number; text: string; accent: string; light: boolean; official: boolean;
  top: string; middle: string; bottom: string; bottom2: string;
  altOutline?: string; altBg?: string; altText?: string;
}
export interface RarityEntry { name: string; cards: number }
export interface Formation { name: string; slots: string[]; links: Record<string, number[]> | null }

/** SBC data (app/data/sbcs.json, DATA_SPEC.md §5). */
export interface SbcCondition { type: string; op?: string; attr?: string; value?: number }
/** Pack / pick / token / coins reward, or a card (fixed `ids`, else any card of `color` within min–max). */
export interface SbcReward {
  type: string;
  amount: number;
  color?: string | null;
  min?: number;
  max?: number;
  ids?: string[];
}
export interface Sbc {
  id: number;
  name: string;
  desc: string;
  badge: string;
  formation: string;
  category: string | null;
  difficulty: string | null;
  numAvailable: number;
  conditions: SbcCondition[];
  rewards: SbcReward[];
}
export interface SbcGroup {
  id: number;
  name: string;
  desc: string;
  badge: string;
  category: string | null;
  /** Player names the group is about. */
  players?: string[];
  /** Game colour name of the group cell ("purple"…). */
  cellColor?: string | null;
  sbcs: Sbc[];
  rewards: SbcReward[];
}
export interface SbcData { groups: SbcGroup[]; standalone: Sbc[] }
/** Evolutions (app/data/evos.json, DATA_SPEC.md §6). Requirement values are game strings: "70-82", "21", "defenders". */
export interface EvoRequirement { type: string; value: string }
/** How evo points are earned: `category` (pack, draft, draftGoal…, fatalDuel, sbc) + a card condition; attr "?" = the evolving card's own. */
export interface EvoCondition { category: string; points: number; type: string; op?: string | null; attr?: string | null; value?: number | null }
export interface StandardEvo {
  id: number;
  name: string;
  /** Points needed for level 1, 2 and 3. */
  points: number[];
  requirements: EvoRequirement[];
  /** Per level: [+OVR and +6 FC stats, +Attack, +Control, +Defense]. */
  upgrades: number[][];
  fullChem: boolean;
  conditions: EvoCondition[];
  rewards: SbcReward[];
}
export interface EliteEvo { id: number; name: string; points: number[]; stages: string[]; conditions: EvoCondition[]; rewards: SbcReward[] }
export interface EvoData { standard: StandardEvo[]; elite: EliteEvo[] }

/** Official reward definition from the game (app/data/rewards.json). */
export interface RewardInfo { name: string; desc: string; kind: 'pack' | 'pick' | 'token' | 'coins'; img: string | null }

/** The 9 stats an LTM card has at one rating: 6 FC stats + Ataque / Control / Defensa (app/data/ltm.json). */
export type LtmStatKey = 'PAC' | 'SHO' | 'PAS' | 'DRI' | 'DEF' | 'PHY' | 'att' | 'ctl' | 'def';
export type LtmStats = Record<LtmStatKey, number>;
export interface LtmCard {
  /** Player id of the base card in players.json. */
  id: string;
  name: string;
  baseId: number;
  position: string;
  startRating: number;
  maxRating: number;
  colors: string[];
  /** Full stats at each rating (keys are ratings as strings). */
  statsByRating: Record<string, LtmStats>;
}
export interface LtmData {
  cards: LtmCard[];
  /** costToNext[r] = points to go from OVR r to r+1. */
  costToNext: Record<string, number>;
  note?: string;
}

/** One Fatal plantilla (app/data/fatal.json): its team-rating cap and the week's bonuses. cap 99 = sin tope. */
export interface FatalPlantilla {
  cap: number;
  points: number | null;
  bonuses: Bonus[];
  conditions: SbcCondition[];
  rewards: SbcReward[];
}
/** The 7 plantillas of one Fatal mode for the current week. */
export interface FatalWeek { week: string; updatedAt: string; plantillas: FatalPlantilla[] }
/** Fatal weekly bonuses + rating caps, per mode (app/data/fatal.json). */
export interface FatalData { sim: FatalWeek; myclub: FatalWeek }

/**
 * What a "pack" objective asks for in one pack (app/data/objectives.json): a card matching two filters, e.g.
 * type1 "club" attr1 "1745" + type2 "position" attr2 "CAM" (+ a card colour when `color` is set). Server shape.
 */
export interface ObjectivePackCondition { type1: string; attr1: string; type2: string; attr2: string; color: string; amount: number }
/** One objective (task) of a group. `condition` is the filter of goal / duel / win counters; null when empty. */
export interface ObjectiveTask {
  id: number;
  /** draft, draftEasy, draftGoals, draftAssists, draftCleanSheets, pack, packAny, fatalMyClubWins, fatalMyClubDuels, fatalDraftDuels. */
  category: string;
  needed: number;
  secondary: number;
  required: boolean;
  condition: SbcCondition | null;
  draftConditions: SbcCondition[];
  packConditions: ObjectivePackCondition[];
  rewards: SbcReward[];
}
/** A group of objectives (Firestore objectives/27_N) with the reward card and group rewards. */
export interface ObjectiveGroup {
  /** Document id, '27_6'. */
  id: string;
  name: string;
  /** Colour key of the reward card. */
  color: string;
  categoryName: string;
  /** Objectives to complete to get the group rewards. */
  needed: number;
  /** ISO time of the last change on the server; null when unknown. */
  updatedAt: string | null;
  rewards: SbcReward[];
  tasks: ObjectiveTask[];
}
/** Objective groups, newest first (app/data/objectives.json). */
export interface ObjectivesData { groups: ObjectiveGroup[] }

/** Draft Leagues mode (app/data/draft.json, from the APK code): which era tag a reward card carries. */
export type DraftEra = 'future' | 'present' | 'past';
/** The card won for winning the league `wins` times (1, 2 or 3). */
export interface DraftReward { wins: 1 | 2 | 3; era: DraftEra; playerId: string } // playerId = Player.id in players.json
export type DraftExtra =
  | { kind: 'pick'; rating: number; count: number }
  | { kind: 'pack'; label: string; count: number; image?: string } // image: file under assets/img/draft/
  | { kind: 'coins'; amount: number }
  | { kind: 'item'; label: string; count: number; image?: string };
export interface DraftLeague {
  id: string;
  name: string;
  /** League id of lookups.json when it matches. */
  leagueId: number | null;
  /** File under assets/img/draft/ (webp). */
  badge: string | null;
  /** The 3 cards, sorted by wins. */
  rewards: DraftReward[];
  extras: DraftExtra[];
}
/** colors = the game's 27_draft_league_* colour resources (#rrggbb). */
export interface DraftData { leagues: DraftLeague[]; colors?: Record<string, string> }

export interface DataBundle {
  players: Player[];
  byId: Map<string, Player>;
  lookups: Lookups;
  cardStyles: Record<string, CardStyle>;
  formations: Formation[];
  sbcs: SbcData;
  rewards: Record<string, RewardInfo>;
  evos: EvoData;
  ltm: LtmData;
  fatal: FatalData;
  objectives: ObjectivesData;
  /** Draft Leagues (data/draft.json); null when the file is missing. */
  draft: DraftData | null;
  /** Precomputed automatic Fatal squads (data/fatal_squads.json, unvalidated); null when the file is missing. */
  fatalSquads: unknown;
  /** Precomputed "Best" squads (data/fatal_best.json, unvalidated); absent or null when the file is missing. */
  fatalBest?: unknown;
  /** Precomputed SBC solutions (data/sbc_solutions.json from the GitHub data package, unvalidated); absent or null when missing. */
  sbcSolutions?: unknown;
  /** Card id -> ISO date the data first contained it (data/first_seen.json); {} when missing. */
  firstSeen: Record<string, string>;
  /** Launch + publication date per release number (data/release_dates.json); absent or null when the file is missing. */
  releaseDates?: ReleaseDates | null;
}

export const FLAG_ICON = 1;
export const FLAG_HERO = 2;
export const FLAG_SPECIAL = 4;
