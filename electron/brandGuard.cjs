const MISSING_BRAND_MESSAGE = 'Falta la configuración de la app (brand.local.json). Reinstala la aplicación.';

/**
 * A packaged app running with the example brand means brand.local.json was not packaged: it must not start (it would
 * use the wrong userData folder and silently show the example names). Returns true when it blocked the start.
 * showErrorBox is safe before the app is ready (Windows shows the dialog; Linux writes to stderr).
 */
function blockExampleBrandWhenPackaged({ app, dialog, brand }) {
  if (!app.isPackaged || !brand.isExample) return false;
  dialog.showErrorBox('ZENFUT', MISSING_BRAND_MESSAGE);
  app.exit(1);
  return true;
}

module.exports = { blockExampleBrandWhenPackaged, MISSING_BRAND_MESSAGE };
