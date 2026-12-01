const { app } = require('electron');
const { execFile } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs/promises');
const brand = require('../brand.cjs');
const { withTaskFile } = require('./taskFile.cjs');
const { writeAtomic } = require('./atomicWrite.cjs');

const SCHEDULE_ERROR = 'No se pudo cambiar la actualización diaria.';
const preferenceFile = () => path.join(app.getPath('userData'), 'updates', 'schedule.json');

async function readPreference() {
  try { return JSON.parse(await fs.readFile(preferenceFile(), 'utf-8')).enabled; } catch { return null; }
}
async function writePreference(enabled) {
  await writeAtomic(preferenceFile(), JSON.stringify({ enabled: Boolean(enabled) }));
}

const run = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) reject(new Error(stderr?.trim() || error.message));
    else resolve(String(stdout));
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

/** The day the existing task started on (its StartBoundary), so re-creating it keeps its trigger; today when unreadable. */
function startDateOf(xml) {
  const m = /<StartBoundary>(\d{4})-(\d{2})-(\d{2})T/.exec(xml);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
}

async function setSchedule(enabled, startDate = new Date()) {
  if (process.platform !== 'win32') return { supported: false, enabled: false, error: 'Solo disponible en Windows.' };
  const { TASK_NAME, taskXml } = core();
  try {
    if (!enabled) {
      try { await schtasks(['/Delete', '/TN', TASK_NAME, '/F']); } catch { /* It was already absent. */ }
      await writePreference(false);
      return { supported: true, enabled: false, error: null };
    }
    await withTaskFile(brand.storagePrefix, taskXml(app.getPath('exe'), '--update', startDate), (file) =>
      schtasks(['/Create', '/TN', TASK_NAME, '/XML', file, '/F']));
    await writePreference(true);
    return { supported: true, enabled: true, error: null };
  } catch (error) {
    console.error('update schedule failed:', error);
    return { supported: true, enabled: false, error: SCHEDULE_ERROR };
  }
}

/**
 * A task made by an older version (e.g. the 30 minute run limit, too short for the whole headless run) is created again
 * under the same name, on the same start day and hour (the schedule is always daily at 20:00); a task the user disabled in
 * the Task Scheduler, or one that cannot be read, is left as it is.
 */
async function refreshOutdatedTask() {
  const { TASK_NAME, isTaskOutdated, isTaskDisabled } = core();
  try {
    const xml = await schtasks(['/Query', '/TN', TASK_NAME, '/XML']);
    if (!isTaskOutdated(xml) || isTaskDisabled(xml)) return;
    const result = await setSchedule(true, startDateOf(xml));
    if (result.error) console.error('update schedule refresh failed:', result.error);
  } catch (error) {
    console.error('update schedule refresh failed:', error);
  }
}

/** First launch opts in to the daily update. A later switch-off is remembered. */
async function ensureSchedule() {
  if (process.platform !== 'win32' || await readPreference() === false) return getSchedule();
  const current = await getSchedule();
  if (!current.enabled) return setSchedule(true);
  await refreshOutdatedTask();
  return current;
}

module.exports = { ensureSchedule, getSchedule, setSchedule };
