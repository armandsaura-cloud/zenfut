/**
 * Brand configuration (names, ids, hosts). Loaded in order from: env BRAND_JSON (whole JSON, for CI secrets) ->
 * brand.local.json (gitignored, real values) -> brand.example.json (neutral public defaults).
 * Exports a frozen object plus assertRealBrand(what), which refuses to continue with the example values.
 */
const fs = require('node:fs');
const path = require('node:path');

const STRING_FIELDS = ['productName', 'appId', 'firestoreProject', 'siteUrl', 'pagesProject', 'storagePrefix', 'gameId', 'cdnBase'];

function readSource() {
  const env = process.env.BRAND_JSON;
  if (env && env.trim()) return { origin: 'env BRAND_JSON', text: env };
  for (const name of ['brand.local.json', 'brand.example.json']) {
    const file = path.join(__dirname, name);
    if (fs.existsSync(file)) return { origin: name, text: fs.readFileSync(file, 'utf-8') };
  }
  throw new Error('brand: no BRAND_JSON, brand.local.json or brand.example.json found');
}

function load() {
  const { origin, text } = readSource();
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`brand: ${origin} is not valid JSON (${err.message})`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`brand: ${origin} must be a JSON object`);
  for (const field of STRING_FIELDS) {
    if (typeof raw[field] !== 'string' || raw[field].trim() === '') throw new Error(`brand: ${origin} is missing the string field "${field}"`);
  }
  if (typeof raw.isExample !== 'boolean') throw new Error(`brand: ${origin} is missing the boolean field "isExample"`);
  // Optional: name of the game whose cards and designs the app shows, credited in Configuración > Acerca de.
  if (raw.gameName !== undefined && typeof raw.gameName !== 'string') throw new Error(`brand: ${origin} has a non-string "gameName"`);
  return raw;
}

const data = load();

/** Throws when the example brand is active, so example values never reach a deploy or an installer. */
function assertRealBrand(what) {
  if (data.isExample) {
    throw new Error(`brand: refusing to ${what} with the example brand. Create brand.local.json or set BRAND_JSON.`);
  }
}

// Functions are skipped by JSON.stringify, so the build-time define only carries the plain values.
module.exports = Object.freeze({ ...data, assertRealBrand });
