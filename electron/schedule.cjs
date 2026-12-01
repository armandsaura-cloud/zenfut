const { app } = require('electron');
const { execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs/promises');
const brand = require('../brand.cjs');
const { withTaskFile } = require('./taskFile.cjs');

const SCHEDULE_ERROR = 'No se pudo cambiar la actualización diaria.';
const preferenceFile = () => path.join(app.getPath('userData'), 'updates', 'schedule.json');

async function readPreference() {
  try { return JSON.parse(await fs.readFile(preferenceFile(), 'utf-8')).enabled; } catch { return null; }
}
async function writePreference(enabled) {
  await fs.mkdir(path.dirname(preferenceFile()), { recursive: true });
  await fs.writeFile(preferenceFile(), JSON.stringify({ enabled: Boolean(enabled) }));
}

const run = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { windowsHide: true }, (error, _stdout, stderr) => {
    if (error) reject(new Error(stderr?.trim() || error.message));
    else resolve();
  });
});

const schtasks = (args) => run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'schtasks.exe'), args);
const core = () => require(path.join(__dirname, '..', 'dist', 'updater.cjs'));

async function getSchedule() {
  const { TASK_NAME } = core();
  try {
    await schtasks(['/Query', '/TN', TASK_NAME]);
    return { supported: process.platform === 'win32', enabled: true, error: null };
  } catch {
    return { supported: process.platform === 'win32', enabled: false, error: null };
  }
}

async function setSchedule(enabled) {
  if (process.platform !== 'win32') return { supported: false, enabled: false, error: 'Solo disponible en Windows.' };
  const { TASK_NAME, taskXml } = core();
  try {
    if (!enabled) {
      try { await schtasks(['/Delete', '/TN', TASK_NAME, '/F']); } catch { /* It was already absent. */ }
      await writePreference(false);
      return { supported: true, enabled: false, error: null };
    }
    await withTaskFile(brand.storagePrefix, taskXml(app.getPath('exe'), '--update', new Date()), (file) =>
      schtasks(['/Create', '/TN', TASK_NAME, '/XML', file, '/F']));
    await writePreference(true);
    return { supported: true, enabled: true, error: null };
  } catch (error) {
    console.error('update schedule failed:', error);
    return { supported: true, enabled: false, error: SCHEDULE_ERROR };
  }
}

/** First launch opts in to the daily update. A later switch-off is remembered. */
async function ensureSchedule() {
  if (process.platform !== 'win32' || await readPreference() === false) return getSchedule();
  const current = await getSchedule();
  return current.enabled ? current : setSchedule(true);
}

module.exports = { ensureSchedule, getSchedule, setSchedule };
