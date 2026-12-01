const { pathToFileURL } = require('node:url');

/**
 * Who may talk to the main process: only the app's own page (dist/index.html) and, in development, the Vite dev
 * server's origin. Any other page or frame that ever got loaded in a window is refused by every IPC handler.
 * `platform` is injectable for tests (file paths are case-insensitive on Windows).
 */
function createUrlGuard({ indexFile, devUrl, platform = process.platform }) {
  const fold = (text) => (platform === 'win32' ? text.toLowerCase() : text);
  const key = (url) => {
    try {
      return fold(decodeURIComponent(new URL(url).pathname));
    } catch {
      return null;
    }
  };
  const indexKey = key(pathToFileURL(indexFile).href);
  let devOrigin = null;
  try {
    devOrigin = devUrl ? new URL(devUrl).origin : null;
  } catch {
    devOrigin = null;
  }

  /** The app's own page: the dev server's origin in development, else exactly dist/index.html (query and hash ignored). */
  function isAppUrl(target) {
    if (typeof target !== 'string' || target === '') return false;
    try {
      const url = new URL(target);
      if (devOrigin) return url.origin === devOrigin;
      return url.protocol === 'file:' && url.host === '' && key(target) === indexKey;
    } catch {
      return false;
    }
  }

  /** An IPC event whose sending frame is the app's own page (a missing frame, e.g. already destroyed, is not trusted). */
  function isTrustedSender(event) {
    const frame = event?.senderFrame;
    if (!frame || typeof frame.url !== 'string') return false;
    if (frame.parent) return false; // only the top frame of a window
    return isAppUrl(frame.url);
  }

  /**
   * Browser permissions: everything is denied except writing text to the clipboard (the "copy" buttons of the sync
   * panel), and only for the app's own page. Notifications are shown by the main process, not by the page.
   */
  const isPermissionAllowed = (permission, url) => permission === 'clipboard-sanitized-write' && isAppUrl(url);

  return { isAppUrl, isTrustedSender, isPermissionAllowed };
}

/** `ipcMain` whose handle/on refuse untrusted senders (handle rejects, on ignores) without running the handler. */
function guardIpc(ipcMain, isTrustedSender, onRefused = () => undefined) {
  return {
    handle(channel, handler) {
      ipcMain.handle(channel, (event, ...args) => {
        if (!isTrustedSender(event)) {
          onRefused(channel, event);
          throw new Error('remitente no autorizado');
        }
        return handler(event, ...args);
      });
    },
    on(channel, listener) {
      ipcMain.on(channel, (event, ...args) => {
        if (!isTrustedSender(event)) {
          onRefused(channel, event);
          return;
        }
        listener(event, ...args);
      });
    },
  };
}

module.exports = { createUrlGuard, guardIpc };
