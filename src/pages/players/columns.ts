import type { TableSortKey } from '../../lib/cards/playerTable';

export type ColumnGroup = 'info' | 'fc' | 'mf' | 'origin';

export interface ColumnDef {
  key: TableSortKey;
  label: string;
  /** Tooltip / accessible description of the column. */
  title: string;
  group: ColumnGroup;
  /** Horizontal alignment of header and cells. */
  align: 'left' | 'center';
}

/** Table columns in display order; the grid template lives in players.css (--pl-cols). */
export const COLUMNS: readonly ColumnDef[] = [
  { key: 'rarity', label: 'Carta', title: 'Carta (ordenar por rareza)', group: 'info', align: 'left' },
  { key: 'name', label: 'Nombre', title: 'Nombre del jugador', group: 'info', align: 'left' },
  { key: 'rating', label: 'Media', title: 'Media (GRL)', group: 'info', align: 'center' },
  { key: 'pos', label: 'Pos', title: 'Posición principal', group: 'info', align: 'center' },
  { key: 'nation', label: 'Nación', title: 'Nación', group: 'info', align: 'left' },
  { key: 'league', label: 'Liga', title: 'Liga', group: 'info', align: 'left' },
  { key: 'club', label: 'Club', title: 'Club', group: 'info', align: 'left' },
  { key: 'PAC', label: 'PAC', title: 'Ritmo (PAC)', group: 'fc', align: 'center' },
  { key: 'SHO', label: 'SHO', title: 'Tiro (SHO)', group: 'fc', align: 'center' },
  { key: 'PAS', label: 'PAS', title: 'Pase (PAS)', group: 'fc', align: 'center' },
  { key: 'DRI', label: 'DRI', title: 'Regate (DRI)', group: 'fc', align: 'center' },
  { key: 'DEF', label: 'DEF', title: 'Defensa (DEF)', group: 'fc', align: 'center' },
  { key: 'PHY', label: 'PHY', title: 'Físico (PHY)', group: 'fc', align: 'center' },
  { key: 'att', label: 'ATA', title: 'Ataque (estadística ZENFUT)', group: 'mf', align: 'center' },
  { key: 'ctl', label: 'CON', title: 'Control (estadística ZENFUT)', group: 'mf', align: 'center' },
  { key: 'def', label: 'DEF', title: 'Defensa (estadística ZENFUT)', group: 'mf', align: 'center' },
  { key: 'origin', label: 'Origen', title: 'De dónde sale la carta: Packs, LTM o SBC & EVO & CUPS & OBJ', group: 'origin', align: 'center' },
];

/** Columns whose first cell starts a visually separated group. */
export const GROUP_STARTS: ReadonlySet<string> = new Set(['att', 'origin']);
