/** npm run build:updater: bundles src/updater/index.ts into dist/updater.cjs (the brand is baked in as __BRAND__). */
const path = require('node:path');
const { buildSync } = require('esbuild');
const brand = require('../brand.cjs');

buildSync({
  entryPoints: [path.join(__dirname, '..', 'src', 'updater', 'index.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: path.join(__dirname, '..', 'dist', 'updater.cjs'),
  define: { __BRAND__: JSON.stringify(brand) },
});
