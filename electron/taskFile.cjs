const os = require('node:os');
const path = require('node:path');
const nodeFs = require('node:fs/promises');

/** Byte order mark: schtasks wants the UTF-16 XML file to start with it. */
const BOM = String.fromCharCode(0xfeff);

/**
 * Runs `use(file)` with the task XML written to a file of its own: a fresh private folder (mkdtemp, so the name cannot be
 * guessed or pre-created by another program) and a write that fails if the file already exists ('wx'). The folder is
 * removed afterwards, whatever happens. `fs` and `tmpdir` are injectable for tests.
 */
async function withTaskFile(prefix, xml, use, { fs = nodeFs, tmpdir = os.tmpdir() } = {}) {
  const dir = await fs.mkdtemp(path.join(tmpdir, `${prefix}-task-`));
  try {
    const file = path.join(dir, 'task.xml');
    await fs.writeFile(file, `${BOM}${xml}`, { encoding: 'utf16le', flag: 'wx' });
    return await use(file);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

module.exports = { withTaskFile };
