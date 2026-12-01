const fs = require('node:fs');
const path = require('node:path');
const { repoRoot } = require('./context.cjs');

/** Data files every package must carry (the ones runUpdate writes) and the extra ones that are optional. */
const REQUIRED_DATA = ['players.json', 'lookups.json', 'sbcs.json', 'evos.json', 'card_styles.json', 'fatal.json', 'objectives.json', 'meta.json', 'first_seen.json'];
const OPTIONAL_DATA = ['fatal_squads.json', 'fatal_best.json', 'sbc_solutions.json'];
const SAFE_NAME = /^[A-Za-z0-9_-]{1,64}$/;

const readJsonFile = (file) => JSON.parse(fs.readFileSync(file, 'utf-8'));

/** Image names a version refers to: card designs (card_styles.json keys) and SBC badges (the file name of every badge URL). */
function referencedImages(versionDir) {
  const out = [];
  for (const id of Object.keys(readJsonFile(path.join(versionDir, 'card_styles.json')))) if (SAFE_NAME.test(id)) out.push(`card/${id}.png`);
  const sbcs = readJsonFile(path.join(versionDir, 'sbcs.json'));
  const badges = [...sbcs.groups.flatMap((g) => [g.badge, ...g.sbcs.map((s) => s.badge)]), ...sbcs.standalone.map((s) => s.badge)];
  for (const badge of new Set(badges)) {
    const name = String(badge ?? '').split('/').pop().replace(/\.png$/, '');
    if (SAFE_NAME.test(name)) out.push(`sbc/${name}.png`);
  }
  return out;
}

/**
 * The files of the package as Map(path -> Buffer), from the version folder in use: its data files and the images it refers
 * to that the update folder holds and the installed app does not (those come with the installer). Missing optional files
 * are reported in `warnings`; a missing required file throws.
 */
function collectPackageFiles(stateDir, versionName) {
  const versionDir = path.join(stateDir, 'versions', versionName);
  const files = new Map();
  const warnings = [];
  for (const name of [...REQUIRED_DATA, ...OPTIONAL_DATA]) {
    const file = path.join(versionDir, name);
    if (fs.existsSync(file)) files.set(`data/${name}`, fs.readFileSync(file));
    else if (REQUIRED_DATA.includes(name)) throw new Error(`falta ${name} en la versión ${versionName}`);
    else warnings.push(`sin ${name}`);
  }
  for (const rel of referencedImages(versionDir)) {
    const stored = path.join(stateDir, 'assets', 'img', rel);
    if (fs.existsSync(stored) && !fs.existsSync(path.join(repoRoot, 'assets', 'img', rel))) files.set(`assets/img/${rel}`, fs.readFileSync(stored));
  }
  return { files: new Map([...files.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))), warnings };
}

module.exports = { collectPackageFiles, REQUIRED_DATA, OPTIONAL_DATA };
