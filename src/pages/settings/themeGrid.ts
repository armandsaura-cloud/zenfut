/**
 * Keyboard model of the Apariencia theme picker (a radio group, WAI-ARIA pattern): the arrow keys move to the previous /
 * next theme with wrap-around, Home / End jump to the first / last one. Moving only previews a theme; applying it is
 * the explicit "Aplicar tema" button.
 */
export function nextThemeIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (current + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** Status line after "Aplicar tema" (the theme is shown at once; saving can fail when the storage is blocked). */
export function appliedMessage(themeName: string, saved: boolean): string {
  return saved
    ? `Tema «${themeName}» aplicado.`
    : `Tema «${themeName}» aplicado solo hasta cerrar la app: no se pudo guardar la preferencia.`;
}
