/**
 * npm run build:dates — builds data/release_dates.json from the game's public Firestore (the same one the daily updater reads).
 *
 *   { "launch": ISO, "numbers": { "<release number>": "<ISO UTC of the earliest season-27 `updates` doc containing it>" } }
 *
 * Collection `updates`, docs `27_1 … 27_N`: a doc's createTime is when that batch of cards was published, and each card
 * carries `date` = the game's release number (the `date` column of players.json). `configs/27_1` createTime = game launch.
 * Numbers that no doc contains (they came with APK updates) are simply absent. On any network failure the existing file is
 * kept and the script exits 0 with a warning, so it can sit at the start of `npm run dist` without breaking offline builds.
 *
 *   node tools/release_dates.mjs [--out <file>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const brand = createRequire(import.meta.url)('../brand.cjs');
const FIRESTORE = `https://firestore.googleapis.com/v1/projects/${brand.firestoreProject}/databases/(default)/documents`;
const PAGE_SIZE = 300;
const MAX_PAGES = 20;
const SEASON_DOC = /^27_\d+$/;
const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

/** Season-27 docs (id + createTime), all pages. */
async function listSeasonDocs() {
  const out = [];
  let token = '';
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = `${FIRESTORE}/updates?pageSize=${PAGE_SIZE}&mask.fieldPaths=id${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
    const res = await getJson(url);
    for (const d of res.documents ?? []) {
      const id = String(d.name).split('/').pop();
      if (SEASON_DOC.test(id)) out.push({ id, createTime: d.createTime });
    }
    token = res.nextPageToken ?? '';
    if (!token) break;
  }
  return out;
}

const toIso = (t) => new Date(t).toISOString();

/** Release numbers (`date` integerValue) of the cards in a doc. */
async function numbersOf(id) {
  const doc = await getJson(`${FIRESTORE}/updates/${id}`);
  const values = doc.fields?.players?.arrayValue?.values ?? [];
  const nums = new Set();
  for (const v of values) {
    const n = Number(v.mapValue?.fields?.date?.integerValue);
    // 0 = "no release" (base cards also sit in some batches); it is launch content, never a dated batch.
    if (Number.isInteger(n) && n > 0) nums.add(n);
  }
  return [...nums];
}

async function build(previous) {
  const docs = await listSeasonDocs();
  if (docs.length === 0) throw new Error('no season 27 docs in updates');
  const created = new Map();
  const results = await Promise.all(docs.map(async (d) => ({ d, nums: await numbersOf(d.id) })));
  for (const { d, nums } of results) {
    for (const n of nums) {
      const at = toIso(d.createTime);
      if (!created.has(n) || at < created.get(n)) created.set(n, at);
    }
  }
  let launch;
  try {
    launch = toIso((await getJson(`${FIRESTORE}/configs/27_1`)).createTime);
  } catch {
    launch = previous?.launch ?? toIso(docs.map((d) => d.createTime).sort()[0]);
  }
  const numbers = Object.fromEntries([...created].sort((a, b) => a[0] - b[0]).map(([n, at]) => [String(n), at]));
  return { launch, numbers };
}

async function main() {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--out');
  const file = i >= 0 && argv[i + 1] ? path.resolve(argv[i + 1]) : path.join(APP_DIR, 'data', 'release_dates.json');
  let previous = null;
  try { previous = JSON.parse(fs.readFileSync(file, 'utf-8')); } catch { /* first run */ }
  try {
    const next = await build(previous);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(next, null, 1)}\n`);
    process.stdout.write(`release_dates: ${Object.keys(next.numbers).length} numbers, launch ${next.launch} -> ${file}\n`);
  } catch (err) {
    process.stderr.write(`WARN release_dates: ${err instanceof Error ? err.message : String(err)} (se conserva ${previous ? 'el archivo existente' : 'nada: no hay archivo previo'})\n`);
  }
}

await main();
