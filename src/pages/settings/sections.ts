/**
 * The blocks of the Configuración page, in display order. A new block (Idioma…) is one entry here plus its
 * component in SettingsPage's SECTION_VIEWS; `shows` decides where it exists (desktop app, web build, sync available).
 */
export type SettingsSectionId = 'appearance' | 'updates' | 'sync' | 'about';

export interface SettingsEnv {
  /** Running inside the desktop app (the Electron bridge exists): data updates, version. */
  readonly desktop: boolean;
  /** The cloud sync started on this device (desktop with its bridge, or the web build). */
  readonly sync: boolean;
}

export interface SettingsSectionDef {
  readonly id: SettingsSectionId;
  /** Heading of the block (also its accessible name). */
  readonly title: string;
  /** Small uppercase line above the heading. */
  readonly kicker: string;
  readonly shows: (env: SettingsEnv) => boolean;
}

export const SETTINGS_SECTIONS: readonly SettingsSectionDef[] = [
  { id: 'appearance', title: 'Apariencia', kicker: 'TEMA', shows: () => true },
  { id: 'updates', title: 'Actualizaciones', kicker: 'DATOS', shows: (env) => env.desktop },
  { id: 'sync', title: 'Sincronización', kicker: 'NUBE', shows: (env) => env.sync },
  { id: 'about', title: 'Acerca de', kicker: 'INFORMACIÓN', shows: () => true },
];

/** The blocks to show on this device, in order. */
export const visibleSettingsSections = (env: SettingsEnv): SettingsSectionDef[] => SETTINGS_SECTIONS.filter((s) => s.shows(env));
