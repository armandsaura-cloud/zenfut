const nodeFs = require('node:fs');
const path = require('node:path');

/**
 * <userData>/updates/update.log: one line per event. It is rotated at 1 MB (the old file is kept once as update.log.1)
 * and remote text (names from the server) can never add lines or terminal escapes: control characters become spaces.
 */
const MAX_LOG_BYTES = 1024 * 1024;
const MAX_LINE = 4000;

/** One line of safe text: control characters (newlines, escapes) become spaces, and it is cut at MAX_LINE. */
function cleanLine(text) {
  const line = String(text).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ');
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}...` : line;
}

/** `fs`, `now` and `maxBytes` are injectable for tests. append() never throws. */
function createUpdateLog({ dir, fs = nodeFs.promises, now = () => new Date(), maxBytes = MAX_LOG_BYTES, onError = (err) => console.error('update log failed:', err) }) {
  const file = path.join(dir, 'update.log');
  return {
    file,
    async append(text) {
      try {
        await fs.mkdir(dir, { recursive: true });
        const size = await fs.stat(file).then((s) => s.size, () => 0);
        if (size >= maxBytes) {
          // Own try: a failed rotation (EBUSY, or ENOENT when two appends race at the threshold) must not drop this line.
          try {
            await fs.rename(file, `${file}.1`); // replaces the previous .1
          } catch (err) {
            if (err?.code !== 'ENOENT') onError(err);
          }
        }
        await fs.appendFile(file, `${now().toISOString()} ${cleanLine(text)}\n`);
      } catch (err) {
        onError(err);
      }
    },
  };
}

module.exports = { createUpdateLog, cleanLine, MAX_LOG_BYTES };
