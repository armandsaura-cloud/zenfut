import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createRequire } from 'node:module';
import { themeBoot } from './tools/themeBootPlugin';

const brand = createRequire(import.meta.url)('./brand.cjs');
/** Scheme of the desktop app's resource protocol (see electron/main.cjs). */
const SCHEME = 'zenfut';

/** Strict CSP only for the packaged build (dev needs inline preamble for React refresh). */
function cspForBuild(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' ${SCHEME}: data:`,
    `connect-src 'self' ${SCHEME}:`,
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ');
  return {
    name: 'csp-for-build',
    apply: 'build',
    transformIndexHtml: (html) => {
      if (!/<head[^>]*>/.test(html)) throw new Error('csp-for-build: <head> not found, refusing to build without CSP');
      return html.replace(/<head[^>]*>/, (m) => `${m}\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
    },
  };
}

export default defineConfig({
  base: './',
  define: { __BRAND__: JSON.stringify(brand) },
  plugins: [react(), cspForBuild(), themeBoot(brand.storagePrefix)],
  publicDir: false,
  server: { port: 5173, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
