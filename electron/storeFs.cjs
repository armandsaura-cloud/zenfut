const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { writeAtomic } = require('./atomicWrite.cjs');

/** Absolute path of `rel` inside `base`, or null when it would leave it. */
function inside(base, rel) {
  const file = path.normalize(path.join(base, rel));
  return file.startsWith(base + path.sep) ? file : null;
}

/**
 * The update folder (RunnerIO.store) on disk, shared by the Electron app (<userData>/updates) and the headless daily job.
 * Every path is relative to `root` and may not leave it; writes are atomic (atomicWrite.cjs).
 */
function createFsStore(root) {
  const storeFile = (rel) => {
    const file = inside(root, rel);
    if (!file) throw new Error(`ruta no válida: ${rel}`);
    return file;
  };
  return {
    async readJson(rel) {
      // Missing (or damaged: the next run rewrites it) means "not there yet".
      try {
        return JSON.parse(await fsp.readFile(storeFile(rel), 'utf-8'));
      } catch {
        return null;
      }
    },
    writeJson: (rel, data) => writeAtomic(storeFile(rel), JSON.stringify(data)),
    writeBytes: (rel, bytes) => writeAtomic(storeFile(rel), bytes),
    has: (rel) => fs.existsSync(storeFile(rel)),
    async listDirs(rel) {
      try {
        return (await fsp.readdir(storeFile(rel), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
      } catch {
        return [];
      }
    },
    removeDir: (rel) => fsp.rm(storeFile(rel), { recursive: true, force: true }),
  };
}

module.exports = { createFsStore, inside };
