/** A card as the game's server sends it (same fields as its local card database). */
export interface ServerPlayer {
  id: string;
  name: string;
  rating: number;
  position: string;
  altPositions: string;
  color: string;
  nationId: number;
  leagueId: number;
  clubId: number;
  PAC: number; SHO: number; PAS: number; DRI: number; DEF: number; PHY: number;
  attack: number;
  control: number;
  defense: number;
  baseId: number;
  itemId: number;
  totwNumber: number;
  packable: number;
  tradable: boolean;
  inTokens: boolean;
  inPicks: boolean;
  specialChem: string;
  date: number;
  /** true = special face image (by card id), false = normal face (by real player). */
  url: boolean;
}

const TEXT_FIELDS = ['id', 'name', 'position', 'color'] as const;
const NUMBER_FIELDS = [
  'rating', 'nationId', 'leagueId', 'clubId', 'PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY', 'attack', 'control', 'defense',
  'baseId', 'itemId', 'totwNumber', 'packable', 'date',
] as const;

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The card, or null when a field the app needs is missing or of the wrong type (external data is never trusted). */
export function asServerPlayer(x: unknown): ServerPlayer | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (TEXT_FIELDS.some((k) => typeof o[k] !== 'string' || o[k] === '')) return null;
  if (NUMBER_FIELDS.some((k) => !isNumber(o[k]))) return null;
  const num = (k: (typeof NUMBER_FIELDS)[number]) => o[k] as number;
  return {
    id: o.id as string, name: o.name as string, position: o.position as string, color: o.color as string,
    altPositions: typeof o.altPositions === 'string' ? o.altPositions : '',
    rating: num('rating'), nationId: num('nationId'), leagueId: num('leagueId'), clubId: num('clubId'),
    PAC: num('PAC'), SHO: num('SHO'), PAS: num('PAS'), DRI: num('DRI'), DEF: num('DEF'), PHY: num('PHY'),
    attack: num('attack'), control: num('control'), defense: num('defense'), baseId: num('baseId'),
    itemId: num('itemId'), totwNumber: num('totwNumber'), packable: num('packable'), date: num('date'),
    tradable: Boolean(o.tradable), inTokens: Boolean(o.inTokens), inPicks: Boolean(o.inPicks),
    specialChem: typeof o.specialChem === 'string' ? o.specialChem : '', url: Boolean(o.url),
  };
}

/** The valid cards of a list, and how many were rejected. */
export function readPlayers(list: unknown): { players: ServerPlayer[]; rejected: number } {
  const raw = Array.isArray(list) ? list : [];
  const players = raw.map(asServerPlayer).filter((p): p is ServerPlayer => p !== null);
  return { players, rejected: raw.length - players.length };
}

/** The cards listed in a decoded server document (card batch, SBC group or elite evo). */
export const serverPlayers = (doc: Record<string, unknown>): ServerPlayer[] => readPlayers(doc.players).players;
