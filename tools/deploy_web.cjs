/**
 * npm run deploy:web — builds the static site of the PWA from the data in use on this PC and deploys it to Cloudflare Pages.
 *
 *   node tools/deploy_web.cjs [--dry-run] [--project <pages project>] [--branch main] [--out <folder>]
 *                             [--skip-build] [--create-project]
 *
 *  1. dist-web/ (npm run build:web) is rebuilt when it is missing or older than the sources;
 *  2. the site folder (%TEMP%/zenfut-web-site) gets the bundle + the CURRENT data (installed data overlaid by the
 *     update version in use, like electron/main.cjs does) + assets/img (installed, overlaid by the update's). No faces:
 *     the web app loads them from the game's CDN;
 *  3. unless --dry-run, `wrangler pages deploy` uploads it. One-time: `npx wrangler login`.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const brand = require('../brand.cjs');

const APP_DIR = path.resolve(__dirname, '..');
const APP_NAME = brand.productName;
const DEFAULT_PROJECT = brand.pagesProject;
/** Cloudflare Pages limits per deployment. */
const MAX_FILES = 20000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** The data files the app cannot start without (src/data/store.ts getJson); the rest has a fallback. */
const REQUIRED_DATA = ['players.json', 'lookups.json', 'card_styles.json', 'formations.json', 'sbcs.json', 'rewards.json', 'evos.json', 'ltm.json', 'fatal.json'];

const SITE_HEADERS = [
  '/sw.js', '  Cache-Control: no-cache', '',
  '/index.html', '  Cache-Control: no-cache', '',
  '/data/*', '  Cache-Control: no-cache', '',
  '/assets/img/*', '  Cache-Control: public, max-age=86400', '',
  '/app/*', '  Cache-Control: public, max-age=31536000, immutable', '',
].join('\n');

function parseArgs(argv) {
  const opts = { dryRun: false, project: DEFAULT_PROJECT, branch: 'main', out: null, skipBuild: false, createProject: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--skip-build') opts.skipBuild = true;
    else if (a === '--create-project') opts.createProject = true;
    else if (a === '--project' || a === '--branch' || a === '--out') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error(`Falta el valor de ${a}`);
      opts[a === '--out' ? 'out' : a.slice(2)] = value;
      i += 1;
    } else throw new Error(`Opción desconocida: ${a}`);
  }
  if (!/^[a-z0-9][a-z0-9-]{0,56}$/.test(opts.project)) throw new Error(`Nombre de proyecto no válido: ${opts.project}`);
  return opts;
}

/** Where the installed app and its update folder live (overridable for tests and unusual installs). */
function defaultLocations(env = process.env, root = APP_DIR) {
  const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roaming = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const resources = env.APP_RESOURCES || path.join(local, 'Programs', APP_NAME, 'resources');
  return {
    resources,
    updates: env.APP_UPDATES || path.join(roaming, APP_NAME, 'updates'),
    fallbackData: path.join(root, 'data'),
    fallbackAssets: path.join(root, 'assets'),
  };
}

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** The update version folder in use (updates/state.json "current"), or null when none is active or it is missing. */
function currentVersionDir(updatesDir) {
  try {
    const state = JSON.parse(fs.readFileSync(path.join(updatesDir, 'state.json'), 'utf-8'));
    if (typeof state.current !== 'string' || !/^[\w.-]+$/.test(state.current)) return null;
    const dir = path.join(updatesDir, 'versions', state.current);
    return isDir(dir) ? dir : null;
  } catch {
    return null;
  }
}

/**
 * Which folders feed the site, lowest priority first. Data: installed (or the repo's data/ when the app is not installed),
 * then the update in use. Images: the same, plus the update's own assets/img.
 */
function resolveSources(loc) {
  const installedData = path.join(loc.resources, 'data');
  const installedImg = path.join(loc.resources, 'assets', 'img');
  const versionDir = currentVersionDir(loc.updates);
  const dataDirs = [isDir(installedData) ? installedData : loc.fallbackData];
  if (versionDir) dataDirs.push(versionDir);
  const imgDirs = [isDir(installedImg) ? installedImg : path.join(loc.fallbackAssets, 'img')];
  const updateImg = path.join(loc.updates, 'assets', 'img');
  if (isDir(updateImg)) imgDirs.push(updateImg);
  return { dataDirs, imgDirs, versionDir };
}

/** Every file under `dir` as relative paths with forward slashes. */
function listFiles(dir) {
  const out = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(next);
      else if (entry.isFile()) out.push(next);
    }
  };
  if (isDir(dir)) walk('');
  return out;
}

/** Copies `dirs` (in order, later ones win) into `dest`, only the files accepted by `accept`. Returns the relative paths copied. */
function overlayCopy(dirs, dest, accept = () => true) {
  const chosen = new Map();
  for (const dir of dirs) for (const rel of listFiles(dir)) if (accept(rel)) chosen.set(rel, path.join(dir, rel));
  for (const [rel, src] of chosen) {
    const target = path.join(dest, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(src, target);
  }
  return [...chosen.keys()];
}

/** Throws a clear error when the site breaks a Cloudflare Pages limit or lacks a file the app needs. */
function checkSite(siteDir) {
  const files = listFiles(siteDir);
  if (files.length > MAX_FILES) throw new Error(`El sitio tiene ${files.length} archivos y Cloudflare Pages admite como máximo ${MAX_FILES}.`);
  const big = files.map((f) => ({ f, size: fs.statSync(path.join(siteDir, f)).size })).filter((x) => x.size > MAX_FILE_BYTES);
  if (big.length > 0) {
    throw new Error(`Archivos de más de 25 MiB (límite de Cloudflare Pages): ${big.map((x) => `${x.f} (${(x.size / 1048576).toFixed(1)} MiB)`).join(', ')}`);
  }
  const missing = [...REQUIRED_DATA.map((f) => `data/${f}`), 'index.html', 'sw.js', 'manifest.webmanifest'].filter((f) => !files.includes(f));
  if (missing.length > 0) throw new Error(`Faltan archivos en el sitio: ${missing.join(', ')}`);
  if (files.some((f) => f.startsWith('assets/faces/'))) throw new Error('El sitio no debe llevar caras (assets/faces): salen de la CDN.');
  const bytes = files.reduce((sum, f) => sum + fs.statSync(path.join(siteDir, f)).size, 0);
  return { files: files.length, bytes };
}

/** Builds the site folder from the web bundle and the current data. Returns what went into it. */
function buildSite({ distDir, siteDir, loc }) {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) throw new Error(`No existe ${distDir}: ejecuta npm run build:web`);
  const sources = resolveSources(loc);
  fs.rmSync(siteDir, { recursive: true, force: true });
  fs.mkdirSync(siteDir, { recursive: true });
  fs.cpSync(distDir, siteDir, { recursive: true });
  const data = overlayCopy(sources.dataDirs, path.join(siteDir, 'data'), (rel) => rel.endsWith('.json') && !rel.includes('/'));
  const images = overlayCopy(sources.imgDirs, path.join(siteDir, 'assets', 'img'));
  fs.writeFileSync(path.join(siteDir, '_headers'), SITE_HEADERS);
  return { ...checkSite(siteDir), data: data.length, images: images.length, sources };
}

/** Newest modification time (ms) of the files that make the web bundle. */
function newestSourceTime(root = APP_DIR) {
  let newest = 0;
  const visit = (p) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) fs.readdirSync(p).forEach((n) => visit(path.join(p, n)));
    else newest = Math.max(newest, st.mtimeMs);
  };
  for (const p of ['src', 'web', 'index.html', 'vite.web.config.ts', 'package.json']) {
    if (fs.existsSync(path.join(root, p))) visit(path.join(root, p));
  }
  return newest;
}

const needsBuild = (distDir, root = APP_DIR) => {
  const index = path.join(distDir, 'index.html');
  return !fs.existsSync(index) || fs.statSync(index).mtimeMs < newestSourceTime(root);
};

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { cwd: APP_DIR, stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf-8', shell: process.platform === 'win32', ...options });
  if (res.stdout) process.stdout.write(res.stdout);
  return res;
}

const PAGES_URL = /https:\/\/[\w.-]+\.pages\.dev\S*/g;
/** The last *.pages.dev URL wrangler printed (the deployment's own URL), or null. */
const findDeployUrl = (output) => (output.match(PAGES_URL) ?? []).pop() ?? null;

function main(argv = process.argv.slice(2)) {
  brand.assertRealBrand('deploy');
  const opts = parseArgs(argv);
  const distDir = path.join(APP_DIR, 'dist-web');
  const siteDir = opts.out ? path.resolve(opts.out) : path.join(os.tmpdir(), 'zenfut-web-site');

  if (!opts.skipBuild && needsBuild(distDir)) {
    process.stdout.write('Compilando la versión web (npm run build:web)…\n');
    const build = run('npm', ['run', 'build:web']);
    if (build.status !== 0) throw new Error('Falló npm run build:web');
  }
  const site = buildSite({ distDir, siteDir, loc: defaultLocations() });
  const used = [...site.sources.dataDirs, site.sources.versionDir ? '' : '(sin actualización activa)'].filter(Boolean);
  process.stdout.write(`Sitio: ${siteDir}\n  ${site.files} archivos, ${(site.bytes / 1048576).toFixed(1)} MiB (${site.data} de datos, ${site.images} imágenes)\n  datos de: ${used.join(' + ')}\n`);
  if (opts.dryRun) {
    process.stdout.write('--dry-run: no se despliega.\n');
    return;
  }
  if (opts.createProject) {
    const created = run('npx', ['wrangler', 'pages', 'project', 'create', opts.project, '--production-branch', opts.branch]);
    if (created.status !== 0) throw new Error('No se pudo crear el proyecto de Cloudflare Pages (¿has hecho npx wrangler login?).');
  }
  const deploy = run('npx', ['wrangler', 'pages', 'deploy', siteDir, '--project-name', opts.project, '--branch', opts.branch, '--commit-dirty=true']);
  if (deploy.status !== 0) {
    throw new Error(`wrangler falló (código ${deploy.status}). Primera vez: npx wrangler login, y npm run deploy:web -- --create-project.`);
  }
  const url = findDeployUrl(deploy.stdout ?? '');
  process.stdout.write(`Desplegado${url ? `: ${url}` : ''}\nWeb fija: https://${opts.project}.pages.dev\n`);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`ERROR: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}

module.exports = {
  parseArgs, defaultLocations, currentVersionDir, resolveSources, listFiles, overlayCopy, checkSite, buildSite, findDeployUrl, needsBuild,
  MAX_FILES, MAX_FILE_BYTES, REQUIRED_DATA,
};
