import { useRef, useState, type KeyboardEvent } from 'react';
import { browserStorage } from '../../lib/storage/browserStorage';
import { THEMES, themeById } from '../../lib/theme/palettes';
import { applyTheme, readThemePreference, saveThemePreference } from '../../lib/theme/themePreference';
import { ThemeMock } from './ThemeMock';
import { appliedMessage, nextThemeIndex } from './themeGrid';
import './appearance.css';

/**
 * Configuración > Apariencia: the predefined themes as a radio group of tiles with a mini preview each. Picking a tile
 * only previews it (large mock above the grid); "Aplicar tema" switches the whole app and saves the choice.
 */
export function AppearanceSection() {
  const [active, setActive] = useState(() => readThemePreference(browserStorage()));
  const [selected, setSelected] = useState(active);
  const [message, setMessage] = useState<string | null>(null);
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  const theme = themeById(selected);
  const isActive = selected === active;

  const select = (id: string) => {
    setSelected(id);
    setMessage(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const index = THEMES.findIndex((t) => t.id === selected);
    const next = nextThemeIndex(e.key, index, THEMES.length);
    if (next === null) return;
    e.preventDefault();
    select(THEMES[next].id);
    tiles.current[next]?.focus();
  };
  const apply = () => {
    applyTheme(theme.id);
    const saved = saveThemePreference(browserStorage(), theme.id);
    setActive(theme.id);
    setMessage(appliedMessage(theme.name, saved));
    // The button becomes disabled (already applied): keep the keyboard focus on the chosen tile instead of losing it.
    tiles.current[THEMES.findIndex((t) => t.id === theme.id)]?.focus();
  };

  return (
    <>
      <p className="updates-copy">
        Elige un tema para la app: cambia los fondos, paneles, bordes y botones. Las cartas, las estadísticas de los
        jugadores y las letras no cambian. Pruébalo en la vista previa y aplícalo cuando te guste.
      </p>
      <div className="theme-stage">
        <ThemeMock themeId={theme.id} detailed />
        <div className="theme-stage-info">
          <p className="theme-stage-kicker">{isActive ? 'Tema activo' : 'Vista previa'}</p>
          <h3 className="theme-stage-name">{theme.name}</h3>
          <p className="theme-stage-mood">{theme.mood}</p>
          <div className="updates-actions">
            <button type="button" className="updates-primary" onClick={apply} disabled={isActive}>
              {isActive ? 'Tema aplicado' : 'Aplicar tema'}
            </button>
            {!isActive && <button type="button" className="updates-secondary" onClick={() => select(active)}>Volver al activo</button>}
          </div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">{message ?? ''}</p>
      {message && <p className="updates-message" aria-hidden="true">{message}</p>}
      <div className="theme-grid" role="radiogroup" aria-label="Temas">
        {THEMES.map((t, i) => {
          const checked = t.id === selected;
          return (
            <button
              key={t.id}
              ref={(el) => { tiles.current[i] = el; }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              className={`theme-tile${checked ? ' on' : ''}${t.id === active ? ' active' : ''}`}
              onClick={() => select(t.id)}
              onKeyDown={onKeyDown}
            >
              <ThemeMock themeId={t.id} />
              <span className="theme-tile-text">
                <span className="theme-tile-name">{t.name}</span>
                <span className="theme-tile-mood">{t.mood}</span>
              </span>
              {t.id === active && <span className="theme-tile-badge">Activo</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}
