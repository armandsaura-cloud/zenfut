import type { Lookups, Player, RewardInfo, SbcReward } from '../../data/types';

/** A reward ready to render: official name, Spanish description, image key and the cards it gives. */
export interface RewardView {
  title: string;
  detail: string;
  amount: string | null;
  img: string | null;
  cards: Player[];
  /** Card background to show when the reward is "any new card of this type" (no fixed card). */
  cardBg: string | null;
}

const number = new Intl.NumberFormat('es-ES');

/** Spanish versions of the game's pack / pick descriptions (W5/e.a, W5/g.<init>). */
const FIXED: Readonly<Record<string, string>> = {
  free: 'Sobre gratuito e ilimitado.',
  bronze: '9 cartas de bronce al azar.',
  silver: '9 cartas de plata al azar, con opción de especial de plata.',
  gold: '9 cartas de oro, con más opciones de media alta y especiales que el sobre gratuito.',
  rare: '9 cartas de oro, con más opciones de media alta y especiales que el sobre gratuito.',
  '80+': 'Todas las cartas de oro son de 80 o más; mejor suerte que el sobre de oro normal.',
  gold_super: 'Muy buena suerte de sobre: alta probabilidad de especiales y de oros de media alta.',
  totw: 'Una carta del Equipo de la Semana actual garantizada (al azar) y buena suerte de sobre.',
  special: 'Una carta especial garantizada (de cualquier tipo y media) y oros de más media.',
  op_special: 'Versión mejorada del Special Pack: más opciones de varias especiales y media más alta.',
  double_special: '2 cartas especiales garantizadas y mejor suerte de sobre.',
  triple_special: '3 cartas especiales garantizadas, con las mismas probabilidades que el Special Pack.',
  rainbow: '3 especiales (de cualquier tipo), 2 oros raros, 2 platas raras y 2 bronces raros.',
  random: 'Todas las cartas totalmente al azar: la mejor opción de oros de 91 y especiales muy raras.',
  pp_bad_1: 'Sobre todo oros y alguna especial; buenas opciones de cartas nuevas. Oros 83–87, especiales 77–85.',
  pp_good_1: 'Mezcla de oros y especiales, con más opciones de cartas nuevas. Oros 85–89, especiales 77–87.',
  pp_best_1: 'Muchas opciones de cartas nuevas y de especiales de media alta. Oros 86–90, especiales 80–88.',
  pp_icon: '5 cartas Icon (media 86–89), con muchas opciones de al menos 1 Icon nuevo.',
  pp_totw: '5 cartas TOTW de oro de cualquier semana (media 79–93), con muchas opciones de cartas nuevas.',
  pp_new_special: '3 especiales NUEVAS garantizadas (salvo que ya las tengas todas). Media 75–91.',
  pp_special: '5 especiales garantizadas (media 78–86), con opciones de cartas nuevas.',
  pp_mega: 'Especiales de media muy alta y muchísimas opciones de nuevas. Oros 88–90, especiales 86–94.',
};

/** Reward types the app names itself because the game's catalog does not list them (points granted by objectives). */
export const APP_NAMED_REWARDS: ReadonlySet<string> = new Set(['ltm_points']);

const leadingNumber = (text: string) => /^(\d+)/.exec(text)?.[1] ?? '';

/**
 * Packs the game builds from a card type, named by the game as "<n>% <type> Pack" (D8/b.m: inc_<type>_10 =
 * "10% <Type> Pack", guar_best_xi_nominee_100 = "100% Best XI Nominee Pack"). New ones arrive from the server
 * (e.g. inc_world_potm_nominee_5) without being in the APK catalog, so the name is built the same way.
 */
export const CHANCE_PACK_RX = /^(inc|guar)_([a-z0-9_]+)_(\d+)$/;

function chancePack(type: string, lookups: Lookups): Pick<RewardView, 'title' | 'detail' | 'cardBg'> | null {
  const m = CHANCE_PACK_RX.exec(type);
  if (!m) return null;
  const [, kind, color, pct] = m;
  const name = lookups.rarities[color]?.name ?? color.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const sure = kind === 'guar' || pct === '100';
  return {
    title: `${pct}% ${name} Pack`,
    detail: sure ? `Una carta ${name} garantizada.` : `Sobre con un ${pct} % de probabilidad de que salga una carta ${name}.`,
    cardBg: color,
  };
}

function patternDetail(type: string, official: string): string | null {
  let m = /^(\d+)_special$/.exec(type);
  if (m) return `Una carta especial de media ${m[1]} o más garantizada.`;
  m = /^random_special_(\d+)$/.exec(type);
  if (m) return m[1] === '1' ? '1 carta especial elegida totalmente al azar.' : `${m[1]} cartas especiales elegidas totalmente al azar.`;
  m = /^(future_icon|toty)_(\d+)$/.exec(type);
  if (m) return `${m[2]} % de opciones de ${m[1] === 'toty' ? 'carta TOTY' : 'Future Icon'} en cada sobre y una especial garantizada.`;
  m = /^pp_new_(\d+)_(\d+)$/.exec(type);
  if (m) return `${leadingNumber(official)} cartas nuevas garantizadas (salvo que ya las tengas todas). Media ${m[1]}–${m[2]}.`;
  m = /^pp_special_(\d+)_(\d+)$/.exec(type);
  if (m) return `${leadingNumber(official)} especiales garantizadas (media ${m[1]}–${m[2]}), con opciones de cartas nuevas.`;
  m = /^token_(\d+)$/.exec(type);
  if (m) return m[1] === '110' ? 'Elige CUALQUIER carta del juego.' : `Elige cualquier carta de hasta ${m[1]} de media.`;
  return null;
}

function cardReward(r: SbcReward, lookups: Lookups, byId: ReadonlyMap<string, Player>): RewardView {
  const cards = (r.ids ?? []).map((id) => byId.get(id)).filter((p): p is Player => p !== undefined);
  const rarity = r.color ? lookups.rarities[r.color]?.name ?? r.color : null;
  const range = r.max ? ` · media ${r.min}–${r.max}` : '';
  if (cards.length) {
    const first = cards[0];
    const kind = lookups.rarities[first.color]?.name ?? first.color;
    return { title: `${first.name} ${first.rating}`, detail: `Carta ${kind} del jugador del grupo.`, amount: null, img: null, cards, cardBg: null };
  }
  return {
    title: rarity ? `Carta ${rarity} nueva` : 'Carta nueva', detail: `Carta nueva garantizada${range}.`,
    amount: null, img: null, cards: [], cardBg: r.color ?? null,
  };
}

export function rewardView(
  r: SbcReward, catalog: Readonly<Record<string, RewardInfo>>, lookups: Lookups, byId: ReadonlyMap<string, Player>,
): RewardView {
  if (r.type === 'card') return cardReward(r, lookups, byId);
  const info = catalog[r.type];
  if (APP_NAMED_REWARDS.has(r.type)) {
    return { title: `${number.format(r.amount)} puntos LTM`, detail: 'Puntos para subir de media las cartas LTM.', amount: null, img: null, cards: [], cardBg: null };
  }
  if (r.type === 'coins') return { title: `${number.format(r.amount)} monedas`, detail: '', amount: null, img: info?.img ?? null, cards: [], cardBg: null };
  const official = info?.desc ?? '';
  const chance = info ? null : chancePack(r.type, lookups);
  if (chance) return { ...chance, amount: r.amount > 1 ? `×${r.amount}` : null, img: null, cards: [] };
  return {
    title: info?.name ?? r.type,
    detail: FIXED[r.type] ?? patternDetail(r.type, official) ?? official,
    amount: r.amount > 1 ? `×${r.amount}` : null,
    img: info?.img ?? null,
    cards: [],
    cardBg: null,
  };
}
