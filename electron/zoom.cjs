/**
 * Page zoom of the desktop window: Ctrl + mouse wheel, Ctrl + '+' / '-' (numpad too) and Ctrl + 0 to reset.
 * Steps of 10 % between 50 % and 200 %. It is never saved: every launch starts at 100 %.
 */
const ZOOM_MIN = 50;
const ZOOM_MAX = 200;
const ZOOM_STEP = 10;
const ZOOM_DEFAULT = 100;
const ZOOM_CHANNEL = 'zoom:changed';

const clamp = (percent) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, percent));

/** Next zoom percent from the current one: snaps to the 10 % grid (e.g. 105 -> 110 in, 100 out) and stays in range. */
function nextZoomPercent(current, direction) {
  const base = Number.isFinite(current) ? Math.round(current) : ZOOM_DEFAULT;
  const stepped = direction === 'in' ? Math.floor(base / ZOOM_STEP) * ZOOM_STEP + ZOOM_STEP : Math.ceil(base / ZOOM_STEP) * ZOOM_STEP - ZOOM_STEP;
  return clamp(stepped);
}

/** What a key press asks for: 'in', 'out', 'reset', or null when it is not a zoom shortcut (Ctrl/Cmd must be held). */
function zoomKeyAction(input) {
  if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return null;
  if (input.key === '+' || input.key === '=' || input.code === 'NumpadAdd') return 'in';
  if (input.key === '-' || input.key === '_' || input.code === 'NumpadSubtract') return 'out';
  if (input.key === '0' || input.code === 'Numpad0' || input.code === 'Digit0') return 'reset';
  return null;
}

/** Hooks the zoom shortcuts to a window's page and tells the page the new percent (for its small indicator). */
function attachZoom(webContents) {
  const apply = (action) => {
    const current = webContents.getZoomFactor() * 100;
    const percent = action === 'reset' ? ZOOM_DEFAULT : nextZoomPercent(current, action);
    webContents.setZoomFactor(percent / 100);
    webContents.send(ZOOM_CHANNEL, percent);
  };
  // Chromium may restore a zoom level it remembered for this page: always begin at 100 % (once, so reloads keep the zoom).
  webContents.once('did-finish-load', () => webContents.setZoomFactor(ZOOM_DEFAULT / 100));
  webContents.on('zoom-changed', (_event, direction) => apply(direction === 'in' ? 'in' : 'out'));
  webContents.on('before-input-event', (event, input) => {
    const action = zoomKeyAction(input);
    if (!action) return;
    event.preventDefault();
    apply(action);
  });
}

module.exports = { ZOOM_MIN, ZOOM_MAX, ZOOM_STEP, ZOOM_DEFAULT, ZOOM_CHANNEL, nextZoomPercent, zoomKeyAction, attachZoom };
