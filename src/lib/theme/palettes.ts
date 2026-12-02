/**
 * The predefined app themes the user can pick in Configuración > Apariencia. Each one is four base colours (background,
 * text, key highlight, secondary accent); tokens.ts derives every CSS token of the app chrome from them. Only the app's
 * own chrome follows a theme: fonts, card renders, player stat colours and artwork never change.
 */

export interface ThemePalette {
  /** Page background ("Fondo"). */
  readonly bg: string;
  /** Main text ("Texto"). */
  readonly text: string;
  /** Key highlight: active states, borders, glows ("Key"). */
  readonly key: string;
  /** Secondary accent: gradient ends, deep highlights ("Acento"). */
  readonly accent: string;
}

export interface ThemeDef {
  /** Stable id: stored as the user's choice and used as the html data-theme value. */
  readonly id: string;
  readonly name: string;
  /** Short mood line under the name. */
  readonly mood: string;
  readonly palette: ThemePalette;
}

export const DEFAULT_THEME_ID = 'original';

export const THEMES: readonly ThemeDef[] = [
  { id: 'original', name: 'Oro ZENFUT', mood: 'Original / negro y oro', palette: { bg: '#050403', text: '#f6efe2', key: '#e3b04b', accent: '#a8761f' } },
  { id: 'peacock', name: 'Peacock', mood: 'Exploración / mar', palette: { bg: '#0B3D2E', text: '#FFFFFF', key: '#1C9BB8', accent: '#3E5FD9' } },
  { id: 'cherry-cola', name: 'Cherry Cola', mood: 'Guerra / sangre', palette: { bg: '#2A0A0D', text: '#FFE4E1', key: '#F28B82', accent: '#C0262E' } },
  { id: 'midnight-bloom', name: 'Midnight Bloom', mood: 'Misterio / arte', palette: { bg: '#0A0A1F', text: '#FFFFFF', key: '#E05297', accent: '#7B2CBF' } },
  { id: 'steel-sky', name: 'Steel Sky', mood: 'Neutral / moderno', palette: { bg: '#0F172A', text: '#FFFFFF', key: '#94A3B8', accent: '#CBD5E1' } },
  { id: 'tropical-punch', name: 'Tropical Punch', mood: 'Curiosidad / viral', palette: { bg: '#5A189A', text: '#FFE14D', key: '#FF4F79', accent: '#FF9F1C' } },
  { id: 'volcanic', name: 'Volcanic', mood: 'Destrucción / fuego', palette: { bg: '#0D0D0D', text: '#FFFFFF', key: '#FF401C', accent: '#FFB347' } },
  { id: 'matcha-latte', name: 'Matcha Latte', mood: 'Naturaleza', palette: { bg: '#24452C', text: '#F7F3E3', key: '#A9C97A', accent: '#DCE6B8' } },
  { id: 'deep-ocean', name: 'Deep Ocean', mood: 'Narrada / documental', palette: { bg: '#0A1A4A', text: '#FFFFFF', key: '#2A8FD8', accent: '#7FD4F5' } },
  { id: 'neon-citrus', name: 'Neon Citrus', mood: 'Acción / comercio', palette: { bg: '#0A5C7A', text: '#F4FF61', key: '#B8F94A', accent: '#4FE08A' } },
  { id: 'coral-reef', name: 'Coral Reef', mood: 'Romance / drama', palette: { bg: '#6B1E4F', text: '#FFE5D9', key: '#FF6F61', accent: '#E63E6D' } },
  { id: 'lilac-haze', name: 'Lilac Haze', mood: 'Mito / magia', palette: { bg: '#3B2E9E', text: '#FFFFFF', key: '#B49CFF', accent: '#DCC8FF' } },
  { id: 'aurora-night', name: 'Aurora Night', mood: 'Misterio / noche', palette: { bg: '#0B1033', text: '#D6FFE9', key: '#4FF0B4', accent: '#2E8BC0' } },
  { id: 'mango-tango', name: 'Mango Tango', mood: 'Ascenso / oro', palette: { bg: '#8E1F4A', text: '#FFF1B8', key: '#FF8A3D', accent: '#FFC24B' } },
  { id: 'gold', name: 'Gold', mood: 'Riqueza / economía', palette: { bg: '#4A3210', text: '#F6E7B8', key: '#DDB866', accent: '#A87B2C' } },
];

export const THEME_IDS: readonly string[] = THEMES.map((t) => t.id);

export const isThemeId = (value: unknown): value is string => typeof value === 'string' && THEME_IDS.includes(value);

/** The theme with this id, or the default one. */
export function themeById(id: string): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
