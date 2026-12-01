const nodeFs = require('node:fs');
const path = require('node:path');

/**
 * Durable cache of the Fatal squads the app computed itself (with the user's cards): userData/fatal-squads-cache.json.
 * The squads take ~15 min, so what is done must survive closing the app; Chromium's localStorage is written lazily and
 * lost on a force-kill. Same approach as userDataStore.cjs: write .tmp + fsync + rename, keep a .bak, tolerate corrupt
 * files. Each value is a (complete or partial) squads file of a few KB; the renderer validates the contents.
 * Used by the renderer (IPC) and by the daily headless update (precompute), both in the main process.
 */

const FILE_NAME = 'fatal-squads-cache.json';
const FORMAT_VERSION = 1;
const MAX_ENTRIES = 4;
/**
 * Largest JSON of one saved squads file. The real file measured 18 KB for 4 entries of ~4.5 KB each (2026-11); this cap
 * is ~4 times that whole file, so a real entry is never refused but a page cannot fill the disk through this channel.
 */
const MAX_VALUE_BYTES = 72 * 1024;

/** Size of the JSON of a value (Infinity when it cannot be serialized). */
function jsonBytes(value) {
  try {
    return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
  } catch {
    return Infinity;
  }
}

const isPlainObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

/** File text -> { key: file } (oldest first, at most MAX_ENTRIES), or null when it is not a valid cache file. */
function parseFile(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed) || parsed.version !== FORMAT_VERSION || !isPlainObject(parsed.entries)) return null;
  const entries = Object.entries(parsed.entries).filter(([, file]) => isPlainObject(file));
  return Object.fromEntries(entries.slice(-MAX_ENTRIES));
}

/** `fs` and `onError` are injectable for tests. save() writes synchronously (the files are tiny). */
function createFatalCacheStore({ dir, fs = nodeFs, onError = (err) => console.error('fatal cache:', err) }) {
  const file = path.join(dir, FILE_NAME);
  const tmp = `${file}.tmp`;
  const bak = `${file}.bak`;
  let entries = null;

  function readValid(target) {
    try {
      return parseFile(fs.readFileSync(target, 'utf8'));
    } catch {
      return null;
    }
  }

  function writeAtomic(text) {
    fs.mkdirSync(dir, { recursive: true });
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeFileSync(fd, text, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    // Keep the previous version, but only when it is itself valid (never replace a good .bak with a corrupt file).
    if (readValid(file)) fs.copyFileSync(file, bak);
    fs.renameSync(tmp, file);
  }

  /** The saved files by key, oldest first. Reads the disk the first time only. */
  function load() {
    entries ??= readValid(file) ?? readValid(bak) ?? {};
    return { ...entries };
  }

  /** Remembers `value` as the newest entry (at most MAX_ENTRIES keys). Returns whether it is on disk. */
  function save(key, value) {
    if (typeof key !== 'string' || key.length === 0 || key.length > 200 || !isPlainObject(value)) return false;
    if (jsonBytes(value) > MAX_VALUE_BYTES) {
      onError(new Error(`entrada demasiado grande (más de ${MAX_VALUE_BYTES} bytes), no se guarda`));
      return false;
    }
    const rest = Object.entries(load()).filter(([k]) => k !== key).slice(-(MAX_ENTRIES - 1));
    entries = Object.fromEntries([...rest, [key, value]]);
    try {
      writeAtomic(JSON.stringify({ version: FORMAT_VERSION, entries }));
      return true;
    } catch (err) {
      onError(err);
      return false;
    }
  }

  return { load, save, file };
}

module.exports = { createFatalCacheStore, parseFile, FILE_NAME, FORMAT_VERSION, MAX_ENTRIES, MAX_VALUE_BYTES };
