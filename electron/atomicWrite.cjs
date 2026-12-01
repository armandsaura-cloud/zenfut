const nodeFs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const RENAME_TRIES = 5;
const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Windows refuses to rename over a file that an antivirus or indexer holds for a moment: try a few times. */
async function renameWithRetry(fs, from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (err) {
      if (attempt >= RENAME_TRIES || !RENAME_RETRY_CODES.has(err?.code)) throw err;
      await sleep(25 * attempt);
    }
  }
}

async function write(file, content, fs) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    const handle = await fs.open(tmp, 'w');
    try {
      await handle.writeFile(content);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(fs, tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

/** Writes of the same file run one after another (two renames over the same target fail on Windows). */
const queues = new Map();

/**
 * Writes `file` so that it is either the old content or the new one, never a half-written or empty file: a temporary
 * file of its own name (pid + random, so two writes never share it), the data flushed to disk (fsync) and then renamed
 * over the target. The temporary file is removed when anything fails. Writes of the same file are serialised. (The
 * directory itself cannot be fsynced on Windows, so that step is skipped.) `fs` is injectable for tests.
 */
function writeAtomic(file, content, { fs = nodeFs } = {}) {
  const key = path.resolve(file);
  const run = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(() => write(file, content, fs));
  const tail = run.catch(() => undefined);
  queues.set(key, tail);
  tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return run;
}

module.exports = { writeAtomic };
