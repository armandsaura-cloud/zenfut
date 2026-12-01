/**
 * Registers the private brand values (env BRAND_JSON) as masked in the workflow log, so an error message that happens to
 * carry one of them (a URL, a host) shows *** instead. Prints only GitHub "add-mask" commands, which the runner swallows.
 * Fails when BRAND_JSON is missing, is not the real brand, or is not valid: the daily job must never run with the example brand.
 * Values that also appear in brand.example.json (public, neutral) are not masked.
 */
const fs = require('node:fs');
const path = require('node:path');

function main() {
  const text = process.env.BRAND_JSON;
  if (!text || !text.trim()) throw new Error('falta el secreto BRAND_JSON');
  let brand;
  try {
    brand = JSON.parse(text);
  } catch {
    throw new Error('BRAND_JSON no es JSON válido');
  }
  if (!brand || typeof brand !== 'object' || Array.isArray(brand)) throw new Error('BRAND_JSON no es un objeto');
  if (brand.isExample !== false) throw new Error('BRAND_JSON no es la marca real (isExample debe ser false)');
  const example = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'brand.example.json'), 'utf-8'));
  const publicValues = new Set(Object.values(example).filter((v) => typeof v === 'string'));

  const values = new Set();
  for (const value of Object.values(brand)) {
    if (typeof value !== 'string' || value.length < 3 || /[\r\n]/.test(value) || publicValues.has(value)) continue;
    values.add(value);
    try {
      const url = new URL(value);
      for (const part of [url.host, url.hostname, url.hostname.split('.')[0]]) if (part.length >= 3) values.add(part);
    } catch { /* not a URL */ }
  }
  for (const value of values) process.stdout.write(`::add-mask::${value}\n`);
  process.stdout.write(`Valores de la marca enmascarados: ${values.size}\n`);
}

try {
  main();
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
