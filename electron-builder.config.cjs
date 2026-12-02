/** electron-builder configuration. Names come from brand.cjs; the installer is never built with the example brand. */
const fs = require('node:fs');
const path = require('node:path');
const brand = require('./brand.cjs');

brand.assertRealBrand('build the installer');

// BRAND_JSON alone is not enough: the packaged app reads brand.local.json from disk, so the real file must exist to be packaged.
const brandFile = path.join(__dirname, 'brand.local.json');
if (!fs.existsSync(brandFile)) {
  throw new Error('electron-builder: brand.local.json not found next to this config. The installer must package the real file (BRAND_JSON is not read by the packaged app).');
}

module.exports = {
  appId: brand.appId,
  productName: brand.productName,
  // The packaged package.json keeps productName: Electron derives the userData folder from it.
  extraMetadata: { productName: brand.productName },
  // Shown in the Windows file properties of the installer and the app's .exe.
  copyright: '© 2026 ZENFUT',
  directories: {
    output: 'release',
    buildResources: 'build',
  },
  files: [
    'dist/**/*',
    'electron/**/*',
    'build/icon.png',
    'package.json',
    'brand.cjs',
    'brand.local.json',
    'brand.example.json',
  ],
  extraResources: [
    { from: 'data', to: 'data', filter: ['**/*.json'] },
    { from: 'assets', to: 'assets' },
  ],
  asar: true,
  asarUnpack: ['dist/updater.cjs', 'electron/fatalSquadsWorker.cjs'],
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    onlyLoadAppFromAsar: true,
    enableEmbeddedAsarIntegrityValidation: true,
  },
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'build/icon.ico',
    artifactName: 'ZENFUT-Setup-${version}.${ext}',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: 'always',
    createStartMenuShortcut: true,
    shortcutName: 'ZENFUT',
    installerIcon: 'build/icon.ico',
    uninstallerIcon: 'build/icon.ico',
    installerLanguages: ['es_ES'],
    runAfterFinish: true,
    include: 'build/installer.nsh',
    // The user's own data (their cards, missing lists, sync code, computed squads) survive an uninstall: a reinstall
    // finds them again. They live in %APPDATA%\<productName> and can be deleted by hand.
    deleteAppDataOnUninstall: false,
  },
};
