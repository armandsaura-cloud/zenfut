export type PageId = 'home' | 'players' | 'generator' | 'sbcs' | 'objectives' | 'ltm' | 'evos' | 'draft' | 'settings';

export interface PageDef {
  id: PageId;
  label: string;
  /** Label of the phone's bottom tab bar, where all the tabs share 390 px. */
  short?: string;
  icon: string;
  /** Desktop sidebar: shown at the bottom, above "Actualizar datos", instead of in the list of sections. */
  pinned?: boolean;
}

/** Icons are 24x24 stroke paths (no external icon font: fully offline). */
export const PAGES: PageDef[] = [
  { id: 'home', label: 'Inicio', icon: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5' },
  { id: 'players', label: 'Jugadores', icon: 'M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M20 19v-1a3 3 0 0 0-2.2-2.9M17 5.2a3 3 0 0 1 0 5.6' },
  { id: 'generator', label: 'Generador', icon: 'M4 4h16v16H4zM12 4v16M4 12h4M16 12h4M12 9a3 3 0 1 0 0 6' },
  { id: 'sbcs', label: 'SBCs', icon: 'M5 4h14v6H5zM8 14h8M7 18h10M12 10v4' },
  { id: 'objectives', label: 'Objetivos', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2' },
  { id: 'ltm', label: 'Cartas LTM', short: 'LTM', icon: 'M7 3h10l2 4v14H5V7zM12 9v6M9 12h6' },
  { id: 'evos', label: 'Evoluciones', short: 'Evos', icon: 'M4 18l5-6 4 3 7-9M15 6h5v5' },
  // Draft Leagues: a trophy (each league gives a card for winning it 1, 2 and 3 times).
  { id: 'draft', label: 'Draft', icon: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1a3 3 0 0 0 3 3M16 6h3v1a3 3 0 0 1-3 3M12 13v4M8 20h8M10 17h4' },
  // Configuración: updates, sync and "Acerca de" (more blocks slot into src/pages/settings/sections.ts).
  { id: 'settings', label: 'Configuración', short: 'Ajustes', pinned: true, icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4z' },
];

/** Pages listed in the sidebar's main list, and the ones pinned to its bottom (see PageDef.pinned). */
export const MAIN_PAGES: readonly PageDef[] = PAGES.filter((p) => !p.pinned);
export const PINNED_PAGES: readonly PageDef[] = PAGES.filter((p) => p.pinned);
