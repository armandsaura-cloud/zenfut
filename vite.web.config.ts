import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createRequire } from 'node:module';
import { themeBoot } from './tools/themeBootPlugin';

const brand = createRequire(import.meta.url)('./brand.cjs');

/** Files copied as they are into dist-web/ (manifest + icons); the service worker is generated from its template. */
const STATIC_FILES = ['manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const SHELL_EXT = /\.(?:html|js|css|webmanifest|png)$/;

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: ${new URL(brand.cdnBase).origin}`,
  "connect-src 'self'",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

const HEAD_TAGS = [
  `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
  '<meta name="theme-color" content="#0a0806" />',
  '<meta name="mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
  '<meta name="apple-mobile-web-app-title" content="ZENFUT" />',
  '<meta name="format-detection" content="telephone=no" />',
  '<link rel="manifest" href="manifest.webmanifest" />',
  '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png" />',
  '<link rel="icon" type="image/png" href="icons/icon-192.png" />',
];

/** PWA pieces: head tags (viewport-fit=cover, manifest, iOS meta), the static files and the generated sw.js. */
export function pwa(): Plugin {
  return {
    name: 'zenfut-pwa',
    apply: 'build',
    transformIndexHtml: (html) => {
      if (!/<head[^>]*>/.test(html) || !html.includes('width=device-width, initial-scale=1.0')) {
        throw new Error('zenfut-pwa: index.html changed shape (head / viewport meta not found)');
      }
      return html
        .replace('width=device-width, initial-scale=1.0', 'width=device-width, initial-scale=1, viewport-fit=cover')
        .replace(/<head[^>]*>/, (m) => `${m}\n    ${HEAD_TAGS.join('\n    ')}`);
    },
    generateBundle(_options, bundle) {
      for (const file of STATIC_FILES) {
        this.emitFile({ type: 'asset', fileName: file, source: readFileSync(resolve(__dirname, 'web', file)) });
      }
      // index.html is never listed: Cloudflare redirects it to ./ (which is cached instead); static files are in the bundle.
      const shell = [...new Set([...Object.keys(bundle), ...STATIC_FILES])].filter((f) => SHELL_EXT.test(f)).sort();
      const version = createHash('sha256').update(shell.join('|')).update(
        Object.values(bundle).map((o) => (o.type === 'chunk' ? o.code : String(o.source))).join(''),
      ).digest('hex').slice(0, 12);
      const template = readFileSync(resolve(__dirname, 'web', 'sw.template.js'), 'utf-8');
      const source = template.replace('__VERSION__', version).replace("['__SHELL__']", JSON.stringify(['./', ...shell]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: './',
  define: { __BRAND__: JSON.stringify(brand) },
  // themeBoot first: its theme-boot.js must already be in the bundle when pwa() lists the offline shell.
  plugins: [react(), themeBoot(brand.storagePrefix), pwa()],
  publicDir: false,
  build: { outDir: 'dist-web', assetsDir: 'app', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
