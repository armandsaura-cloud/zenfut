import type { Plugin } from 'vite';
import { themeBootScript, themeStorageKey } from '../src/lib/theme/bootScript';
import { THEME_IDS } from '../src/lib/theme/palettes';

const FILE_NAME = 'theme-boot.js';

/**
 * Adds theme-boot.js (see src/lib/theme/bootScript.ts) to the app: a blocking classic <script> at the end of <head>, so
 * html[data-theme] is set before the body is painted. Emitted next to index.html in the build, served by the dev server.
 * Used by both the desktop (vite.config.ts) and the web (vite.web.config.ts) builds.
 */
export function themeBoot(storagePrefix: string): Plugin {
  const source = themeBootScript(themeStorageKey(storagePrefix), THEME_IDS);
  return {
    name: 'theme-boot',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== `/${FILE_NAME}`) return next();
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.end(source);
      });
    },
    // 'post': Vite must not try to bundle this classic script.
    transformIndexHtml: {
      order: 'post',
      handler: (html) => {
        if (!html.includes('</head>')) throw new Error('theme-boot: </head> not found in index.html');
        return html.replace('</head>', `  <script src="./${FILE_NAME}"></script>\n  </head>`);
      },
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: FILE_NAME, source });
    },
  };
}
