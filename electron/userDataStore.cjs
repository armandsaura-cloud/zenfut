const nodeFs = require('node:fs');
const path = require('node:path');

/**
 * Durable store of the user's own choices (evolved cards, LTM ratings, objectives done): one small JSON file in the
 * app's userData folder, written atomically with a .bak of the previous version. Chromium's localStorage is written
 * lazily, so a force-killed app (installer, Task Manager) used to lose the latest choices.
 *
 * The main process only checks the SHAPE of each value (and drops unknown keys); the renderer re-validates the contents
 * with the parsers of each feature.
 */

/**
 * The cloud sync code is a secret: on disk it is stored encrypted with Electron's safeStorage (DPAPI on Windows) as
 * `syncCodeEnc` (base64). Files written by earlier versions have it in plain text as `syncCode`; they are read as before
 * and re-saved encrypted at once. When encryption is not available the code stays in plain text (it is never lost).
 */
const FILE_NAME = 'user-data.json';
/** What a single update() from the page may carry (JSON size); anything bigger is refused, nothing is written. */
const MAX_UPDATE_BYTES = 1024 * 1024;
const MAX_ENCRYPTED_CHARS = 2000;
const FORMAT_VERSION = 1;
const DEFAULT_DEBOUNCE_MS = 300;

/** Size of the JSON of a value (Infinity when it cannot be serialized). */
function jsonBytes(value) {
  try {
    return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
  } catch {
    return Infinity;
  }
}

const isPlainObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

/** key -> does the value have the right outer shape? */
const SHAPES = {
  ltmRatings: isPlainObject,
  evoChoices: Array.isArray,
  objectivesDone: isPlainObject,
  missingCards: Array.isArray,
};
const KEYS = Object.keys(SHAPES);
const SYNC_CODE_RE = /^[A-Z2-7]{26}$/;

/** Cloud sync extras (optional, so files written by earlier versions stay valid): `updatedAt` = when the user last changed each value. */
function sanitizeStamps(value) {
  if (!isPlainObject(value)) return {};
  const out = {};
  for (const key of KEYS) {
    if (Object.hasOwn(value, key) && typeof value[key] === 'number' && Number.isFinite(value[key]) && value[key] >= 0) out[key] = value[key];
  }
  return out;
}

/**
 * Cloud sync baseline: the value each key had after the last successful sync (the page merges with it to know what was
 * removed since). `null` = forget it (only accepted in an update, never stored).
 */
function sanitizeBase(value) {
  if (!isPlainObject(value)) return {};
  const out = {};
  for (const key of KEYS) {
    if (Object.hasOwn(value, key) && (value[key] === null || SHAPES[key](value[key]))) out[key] = value[key];
  }
  return out;
}

/** The known keys of `value` with a well-shaped value (a fresh object); anything else is dropped. */
function sanitize(value) {
  if (!isPlainObject(value)) return {};
  const out = {};
  for (const key of KEYS) {
    if (Object.hasOwn(value, key) && SHAPES[key](value[key])) out[key] = value[key];
  }
  const stamps = sanitizeStamps(value.updatedAt);
  if (Object.keys(stamps).length > 0) out.updatedAt = stamps;
  const base = sanitizeBase(value.syncBase);
  if (Object.keys(base).length > 0) out.syncBase = base;
  if (typeof value.syncCode === 'string' && SYNC_CODE_RE.test(value.syncCode)) out.syncCode = value.syncCode;
  return out;
}

/** No encryption: used when no safeStorage is given (tests, plain node). */
const NO_CRYPTO = { available: () => false, encrypt: () => { throw new Error('no encryption'); }, decrypt: () => null };

/** Wraps Electron's safeStorage: every call is guarded, a failure means "not available" / "cannot decrypt". */
function makeCrypto(safeStorage) {
  if (!safeStorage) return NO_CRYPTO;
  return {
    available() {
      try {
        return Boolean(safeStorage.isEncryptionAvailable());
      } catch {
        return false;
      }
    },
    encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
    decrypt(base64) {
      try {
        return safeStorage.decryptString(Buffer.from(base64, 'base64'));
      } catch {
        return null;
      }
    },
  };
}

/**
 * File text -> sanitized data, or null when it is not a valid user-data file (unreadable, not JSON, wrong version).
 * The sync code comes from `syncCodeEnc` (decrypted) or, in files of earlier versions, from the plain `syncCode`.
 * An encrypted code that cannot be decrypted right now is kept as `syncCodeEnc` so that saving never drops it.
 */
function parseFile(text, crypto = NO_CRYPTO) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed) || parsed.version !== FORMAT_VERSION) return null;
  const data = sanitize(parsed);
  const enc = typeof parsed.syncCodeEnc === 'string' && parsed.syncCodeEnc.length <= MAX_ENCRYPTED_CHARS ? parsed.syncCodeEnc : null;
  if (enc) {
    const code = crypto.available() ? crypto.decrypt(enc) : null;
    if (typeof code === 'string' && SYNC_CODE_RE.test(code)) data.syncCode = code;
    else if (!data.syncCode) data.syncCodeEnc = enc;
  }
  return data;
}

/** True when the file text still holds the sync code in plain text (written by an earlier version). */
function hasPlainCode(text) {
  try {
    const parsed = JSON.parse(text);
    return isPlainObject(parsed) && typeof parsed.syncCode === 'string' && SYNC_CODE_RE.test(parsed.syncCode);
  } catch {
    return false;
  }
}

/** The text to save. The code is encrypted when possible; if encrypting fails it falls back to plain text (never lost). */
function serialize(data, crypto = NO_CRYPTO) {
  const { syncCode, ...rest } = sanitize(data);
  const out = { version: FORMAT_VERSION, ...rest };
  const keptEnc = typeof data?.syncCodeEnc === 'string' && data.syncCodeEnc.length <= MAX_ENCRYPTED_CHARS ? data.syncCodeEnc : null;
  if (syncCode) {
    let encrypted = null;
    if (crypto.available()) {
      try {
        encrypted = crypto.encrypt(syncCode);
      } catch {
        encrypted = null;
      }
    }
    if (encrypted) out.syncCodeEnc = encrypted;
    else out.syncCode = syncCode;
  } else if (keptEnc) {
    out.syncCodeEnc = keptEnc;
  }
  return JSON.stringify(out);
}

/** `syncBase` after an update: per key, a value replaces the old one and null removes it (an empty result is left out). */
function mergedBase(previous, update) {
  const next = { ...previous };
  for (const [key, value] of Object.entries(update)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return Object.keys(next).length > 0 ? { syncBase: next } : {};
}

/**
 * `fs`, `setTimeout` and `clearTimeout` are injectable for tests.
 * load() reads user-data.json, else user-data.json.bak, else nothing; update() merges keys and saves after a short
 * debounce; flush() saves right now (synchronously) and is called on quit.
 */
function createUserDataStore({
  dir, fs = nodeFs, safeStorage = null, debounceMs = DEFAULT_DEBOUNCE_MS, setTimer = setTimeout, clearTimer = clearTimeout,
  onError = (err) => console.error('user data:', err),
}) {
  const crypto = makeCrypto(safeStorage);
  const file = path.join(dir, FILE_NAME);
  const tmp = `${file}.tmp`;
  const bak = `${file}.bak`;
  let data = {};
  let dirty = false;
  let loaded = false;
  let timer = null;

  function readValid(target) {
    try {
      return parseFile(fs.readFileSync(target, 'utf8'), crypto);
    } catch {
      return null;
    }
  }

  /** The file as text when it holds the code in plain text and encryption is available (it has to be re-saved). */
  function needsEncryption(target) {
    try {
      return crypto.available() && hasPlainCode(fs.readFileSync(target, 'utf8'));
    } catch {
      return false;
    }
  }

  /** Reads the disk the first time only; later calls return what is in memory (it may not be saved yet). */
  function load() {
    if (!loaded) {
      const fromFile = readValid(file);
      data = fromFile ?? readValid(bak) ?? {};
      loaded = true;
      // Transparent migration: a plain-text code (this file or the .bak it was read from) is saved encrypted right away.
      if (data.syncCode && (needsEncryption(fromFile ? file : bak) || (fromFile && needsEncryption(bak)))) {
        dirty = true;
        flush();
      }
    }
    const visible = { ...data };
    delete visible.syncCode;
    delete visible.syncCodeEnc;
    return visible;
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
    // Keep the previous version (re-saved with the code encrypted, never a plain copy), but only when it is itself
    // valid: a good .bak is never replaced with a corrupt file.
    const previous = readValid(file);
    if (previous) fs.writeFileSync(bak, serialize(previous, crypto), 'utf8');
    else if (needsEncryption(bak)) fs.writeFileSync(bak, serialize(readValid(bak), crypto), 'utf8');
    fs.renameSync(tmp, file);
  }

  /** Save now. On failure the data stays dirty so the next flush retries. Returns whether it is on disk. */
  function flush() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    if (!dirty) return true;
    try {
      writeAtomic(serialize(data, crypto));
      dirty = false;
      return true;
    } catch (err) {
      onError(err);
      return false;
    }
  }

  /** Merge the well-shaped known keys of `partial` into the data and schedule a save. Returns the keys accepted. */
  function update(partial) {
    if (jsonBytes(partial) > MAX_UPDATE_BYTES) {
      onError(new Error(`valor demasiado grande (más de ${MAX_UPDATE_BYTES} bytes), no se guarda`));
      return [];
    }
    const accepted = sanitize(partial);
    const clearCode = isPlainObject(partial) && partial.syncCode === null;
    const keys = Object.keys(accepted);
    if (keys.length === 0 && !clearCode) return [];
    if (!loaded) load(); // never save over a file that was not read yet
    const { syncCode: previousCode, syncCodeEnc: previousEnc, ...rest } = data;
    const nextCode = clearCode ? undefined : (accepted.syncCode ?? previousCode);
    data = {
      ...rest, ...accepted,
      ...(previousEnc && !nextCode && !clearCode ? { syncCodeEnc: previousEnc } : {}),
      ...(accepted.updatedAt ? { updatedAt: { ...rest.updatedAt, ...accepted.updatedAt } } : {}),
      ...(nextCode ? { syncCode: nextCode } : {}),
    };
    if (accepted.syncBase) {
      const next = mergedBase(rest.syncBase, accepted.syncBase);
      if (next.syncBase) data.syncBase = next.syncBase;
      else delete data.syncBase;
    }
    dirty = true;
    if (timer === null) {
      timer = setTimer(() => {
        timer = null;
        flush();
      }, debounceMs);
    }
    return keys;
  }

  /** The cloud sync code (or null). It never goes to the renderer through load(); only the main process reads it. */
  const getSyncCode = () => {
    if (!loaded) load();
    return data.syncCode ?? null;
  };

  return { load, update, flush, get: () => ({ ...data }), getSyncCode, file };
}

module.exports = { createUserDataStore, parseFile, sanitize, serialize, makeCrypto, FILE_NAME, FORMAT_VERSION, KEYS, MAX_UPDATE_BYTES };
