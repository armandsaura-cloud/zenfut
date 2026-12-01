/**
 * npm run build:updater: bundles src/updater/index.ts into dist/updater.cjs (the brand is baked in as __BRAND__), and
 * src/daily/index.ts into dist/daily.cjs (the extra engine code of the headless daily job, see tools/daily).
 */
const path = require('node:path');
const { buildSync } = require('esbuild');
const brand = require('../brand.cjs');

const root = path.join(__dirname, '..');
for (const [entry, outfile] of [['updater', 'updater.cjs'], ['daily', 'daily.cjs']]) {
  buildSync({
    entryPoints: [path.join(root, 'src', entry, 'index.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    outfile: path.join(root, 'dist', outfile),
    define: { __BRAND__: JSON.stringify(brand) },
  });
}
