/**
 * Visible name and legal texts of the app (Configuración > Acerca de, the sidebar footer). The visible name is fixed:
 * BRAND.productName is the build's internal name (installer, userData folder), not the name shown to the user.
 */
export const APP_NAME = 'ZENFUT';
export const COPYRIGHT_SHORT = `© 2026 ${APP_NAME}`;
export const COPYRIGHT_LINE = `© 2026 ${APP_NAME} (ghostjaleo352). Todos los derechos reservados.`;
export const LICENCE_TEXT = 'Prohibida su copia, modificación, redistribución o uso comercial sin permiso expreso del autor.';
/** Credit to the game the cards, designs and images come from (its name lives in the private brand file); null without one. */
export function gameCreditText(gameName: string | undefined): string | null {
  const name = gameName?.trim();
  return name
    ? `Las cartas, sus diseños e imágenes proceden de ${name}, propiedad de sus creadores. ${APP_NAME} es un proyecto independiente de fans que reconoce y valora su trabajo, sin estar afiliado a ellos.`
    : null;
}
export const DISCLAIMER_TEXT =
  `${APP_NAME} es un proyecto independiente y no está afiliado, patrocinado ni respaldado por ningún juego, editor ni compañía. ` +
  'Las marcas, imágenes, nombres y datos de terceros pertenecen a sus respectivos propietarios.';
