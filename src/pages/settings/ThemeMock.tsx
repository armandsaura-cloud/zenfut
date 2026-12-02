/**
 * A small mock of the app (title bar, sidebar, a panel with a heading, a button and a switch) painted with one theme:
 * data-theme on its root scopes that theme's tokens to the mock only (see styles/themes.css), the app is untouched.
 * `detailed` shows real words (large preview); the tile thumbnails use bars instead of unreadable tiny text.
 */
export function ThemeMock({ themeId, detailed = false }: { themeId: string; detailed?: boolean }) {
  return (
    <span className={`tm${detailed ? ' tm--large' : ''}`} data-theme={themeId} aria-hidden="true">
      <span className="tm-bar"><span className="tm-wordmark">{detailed ? 'ZENFUT' : ''}</span></span>
      <span className="tm-side">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`tm-nav${i === 1 ? ' on' : ''}`}>
            <span className="tm-tile" />
            {detailed ? <span className="tm-nav-label">{['Inicio', 'Generador', 'SBCs', 'Draft'][i]}</span> : <span className="tm-line" />}
          </span>
        ))}
      </span>
      <span className="tm-main">
        <span className="tm-panel">
          <span className="tm-kicker">{detailed ? 'VISTA PREVIA' : ''}</span>
          <span className="tm-heading">{detailed ? 'Plantilla del día' : ''}</span>
          {detailed ? <span className="tm-copy">Así se verán los paneles, los textos y los controles.</span> : <span className="tm-line tm-line--copy" />}
          <span className="tm-row">
            <span className="tm-btn tm-btn--solid">{detailed ? 'Generar' : ''}</span>
            <span className="tm-btn">{detailed ? 'Opciones' : ''}</span>
            <span className="tm-switch"><i /></span>
          </span>
        </span>
      </span>
    </span>
  );
}
