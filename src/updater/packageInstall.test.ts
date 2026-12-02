import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { checkPackage, installPackage, parseRunnerFields, runUpdateWithPackage, type DataPackage } from './packageInstall';
import { readState, type RunnerIO } from './runner';
import { fatalSquadsJobKey } from './fatalSquadsJob';
import { readBundledText } from './fixtures/loadFixture';
import type { Bundle } from './buildUpdate';

const dataDir = resolve(__dirname, '../../data');
const bundledFiles = new Map(['players', 'lookups', 'sbcs', 'evos', 'card_styles', 'fatal', 'objectives', 'rewards', 'meta', 'formations', 'first_seen'].map((f) => [
  `${f}.json`, JSON.parse(readBundledText(dataDir, `${f}.json`)) as unknown,
]));
const meta = bundledFiles.get('meta.json') as { generatedAt: string };
const players = bundledFiles.get('players.json') as Bundle['players'];
const NEW_ID = 'id999000001';
const NEW_FACE = 'zztestface';
const newRow = (() => {
  const row = [...players.rows[0]];
  row[players.cols.indexOf('id')] = NEW_ID;
  row[players.cols.indexOf('face')] = NEW_FACE;
  return row;
})();
const packagePlayers = { cols: players.cols, rows: [...players.rows, newRow] };
const RUNNER = { configId: '27_9', gameVersionSeen: '27.1', standardSeen: 's', fatalSeen: 'f|m', objectivesSeen: 'o', sourcesSeen: 'h', fatalSquadsVersion: 3 };

const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

/** A verified package (as the main process hands it over) built on the bundled data plus one new card. */
function makePackage(over: Partial<DataPackage['manifest']> = {}, edit: (files: Map<string, Uint8Array>) => void = () => undefined): DataPackage {
  const files = new Map<string, Uint8Array>();
  for (const name of ['lookups', 'sbcs', 'evos', 'card_styles', 'fatal', 'objectives', 'meta']) files.set(`data/${name}.json`, enc(bundledFiles.get(`${name}.json`)));
  files.set('data/players.json', enc(packagePlayers));
  files.set('data/first_seen.json', enc({ [NEW_ID]: '2026-12-01T19:00:00.000Z' }));
  files.set('data/fatal_squads.json', enc({ key: fatalSquadsJobKey({ players: packagePlayers, fatal: bundledFiles.get('fatal.json') as Bundle['fatal'] }) }));
  files.set('data/sbc_solutions.json', enc({ fileVersion: 1, entries: {} }));
  files.set('data/runner_state.json', enc(RUNNER));
  files.set('assets/img/card/newdesign.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  edit(files);
  return {
    manifest: { sequence: 5, generatedAt: '2026-12-01T19:20:00.000Z', baseBundle: meta.generatedAt, versionName: 'v2026-12-01T19-00-05-737Z', ...over },
    files,
  };
}

function fakeIO(options: { fetchPackage?: RunnerIO['fetchPackage']; withWorker?: boolean } = {}) {
  const store = new Map<string, unknown>();
  const downloads: string[] = [];
  const io: RunnerIO = {
    getJson: async () => { throw new Error('fetch failed'); },
    getBytes: async (url) => { downloads.push(url); return new Uint8Array([1]); },
    decodePng: () => null,
    bundled: {
      readJson: async (file) => {
        if (!bundledFiles.has(file)) throw new Error(`ENOENT ${file}`);
        return structuredClone(bundledFiles.get(file));
      },
      hasAsset: () => false,
    },
    store: {
      readJson: async (rel) => (store.has(rel) ? structuredClone(store.get(rel)) : null),
      writeJson: async (rel, data) => { store.set(rel, structuredClone(data)); },
      writeBytes: async (rel, bytes) => { store.set(rel, bytes); },
      has: (rel) => store.has(rel),
      listDirs: async (rel) => [...new Set([...store.keys()].filter((k) => k.startsWith(`${rel}/`)).map((k) => k.slice(rel.length + 1).split('/')[0]))],
      removeDir: async (rel) => { for (const k of [...store.keys()]) if (k.startsWith(`${rel}/`)) store.delete(k); },
    },
    now: () => new Date(Date.UTC(2026, 11, 1, 21, 30)),
    ...(options.withWorker ? { computeFatalSquads: async () => { throw new Error('not used'); } } : {}),
    ...(options.fetchPackage ? { fetchPackage: options.fetchPackage } : {}),
  };
  return { io, store, downloads };
}

describe('installing a GitHub data package', () => {
  it('makes the package the version in use, with the server state the GitHub job already saw', async () => {
    const { io, store, downloads } = fakeIO();
    const pkg = makePackage();
    const outcome = await installPackage(io, pkg);

    expect(outcome.status).toBe('installed');
    const state = await readState(io);
    expect(state).toMatchObject({ current: pkg.manifest.versionName, previous: null, baseBundle: meta.generatedAt, packageSequence: 5, ...RUNNER });
    const dir = `versions/${pkg.manifest.versionName}`;
    expect(store.get(`${dir}/players.json`)).toEqual(packagePlayers);
    expect(store.has(`${dir}/sbc_solutions.json`)).toBe(true);
    expect(store.has('assets/img/card/newdesign.png')).toBe(true);
    expect(store.has(`${dir}/runner_state.json`)).toBe(false);
    // The face of the new card is not in the package: it comes from the image server.
    expect(downloads.some((url) => url.includes(NEW_FACE))).toBe(true);
    expect(store.has(`assets/faces/${NEW_FACE}.png`)).toBe(true);
    if (outcome.status !== 'installed') throw new Error('unreachable');
    expect(outcome.result.status).toBe('updated');
    expect(outcome.result.changes?.newCards.map((c) => c.id)).toContain(NEW_ID);
    expect(state.lastResult?.status).toBe('updated');
  });

  it('a package without SBC solutions keeps the ones in use (they are frozen per SBC; only new ones get solved here)', async () => {
    const { io, store } = fakeIO();
    await installPackage(io, makePackage());
    const solutions = { fileVersion: 1, entries: { 10020: { defKey: 'def-x' } } };
    store.set(`versions/${makePackage().manifest.versionName}/sbc_solutions.json`, solutions);
    await installPackage(io, makePackage({ sequence: 6, versionName: 'v2026-12-02T07-00-00-000Z' }, (f) => f.delete('data/sbc_solutions.json')));
    expect(store.get('versions/v2026-12-02T07-00-00-000Z/sbc_solutions.json')).toEqual(solutions);
  });

  it('keeps the earlier "first seen" date of a card already shown as new here', async () => {
    const { io, store } = fakeIO();
    await installPackage(io, makePackage());
    store.set(`versions/${makePackage().manifest.versionName}/first_seen.json`, { [NEW_ID]: '2026-11-30T08:00:00.000Z' });
    await installPackage(io, makePackage({ sequence: 6, versionName: 'v2026-12-02T07-00-00-000Z' }));
    expect(store.get('versions/v2026-12-02T07-00-00-000Z/first_seen.json')).toEqual({ [NEW_ID]: '2026-11-30T08:00:00.000Z' });
    expect((await readState(io)).previous).toBe('v2026-12-01T19-00-05-737Z');
  });

  it('flags the default Fatal squads for computing only when the package has none for its data', async () => {
    const ready = await installPackage(fakeIO({ withWorker: true }).io, makePackage());
    const missing = await installPackage(fakeIO({ withWorker: true }).io, makePackage({}, (f) => f.delete('data/fatal_squads.json')));
    expect(ready.status === 'installed' && ready.result.fatalPending).toBe(false);
    expect(missing.status === 'installed' && missing.result.fatalPending).toBe(true);
  });

  it('skips a package built on other installed data, or not newer than the last one', async () => {
    const { io, store } = fakeIO();
    expect(await installPackage(io, makePackage({ baseBundle: '2020-01-01T00:00:00' }))).toMatchObject({ status: 'skipped' });
    await installPackage(io, makePackage());
    const before = new Map(store);
    expect(await installPackage(io, makePackage({ sequence: 5, versionName: 'v2026-12-09T00-00-00-000Z' }))).toMatchObject({ status: 'skipped', message: 'ya instalado' });
    expect(store).toEqual(before);
  });

  it('skips (and remembers) a package older than the data this PC built itself', async () => {
    const { io, store } = fakeIO();
    store.set('state.json', { current: 'vLocal', baseBundle: meta.generatedAt, packageSequence: null });
    store.set('versions/vLocal/meta.json', { update: { builtAt: '2026-12-01T21:00:00.000Z' } });
    expect(await installPackage(io, makePackage())).toMatchObject({ status: 'skipped' });
    const state = await readState(io);
    expect(state.current).toBe('vLocal');
    expect(state.packageSequence).toBe(5);
  });

  it('leaves out (never writes) files it does not know', async () => {
    const { io, store } = fakeIO();
    const outcome = await installPackage(io, makePackage({}, (f) => {
      f.set('data/future.json', enc({}));
      f.set('assets/img/card/../../x.png', new Uint8Array([1]));
      f.set('assets/img/other/y.png', new Uint8Array([1]));
    }));
    expect(outcome.status).toBe('installed');
    expect([...store.keys()].filter((k) => /future|x\.png|other/.test(k))).toEqual([]);
  });

  it('refuses a package with a missing or damaged data file, leaving the data in use untouched', async () => {
    for (const edit of [
      (f: Map<string, Uint8Array>) => f.delete('data/players.json'),
      (f: Map<string, Uint8Array>) => f.delete('data/runner_state.json'),
      (f: Map<string, Uint8Array>) => f.set('data/runner_state.json', enc({ ...RUNNER, extra: 1 })),
      (f: Map<string, Uint8Array>) => f.set('data/players.json', new Uint8Array([0xff, 0xfe])),
    ]) {
      const { io, store } = fakeIO();
      const outcome = await installPackage(io, makePackage({}, edit));
      expect(outcome.status).toBe('failed');
      expect(store.has('state.json')).toBe(false);
    }
    const { io } = fakeIO();
    expect((await installPackage(io, makePackage({ versionName: '../x' }))).status).toBe('failed');
  });
});

describe('runner_state.json from a package', () => {
  it('accepts exactly the known fields', () => {
    expect(parseRunnerFields(RUNNER)).toEqual(RUNNER);
    expect(parseRunnerFields({})).toMatchObject({ configId: null, fatalSquadsVersion: null });
    expect(() => parseRunnerFields({ ...RUNNER, current: 'v' })).toThrow();
    expect(() => parseRunnerFields({ configId: 7 })).toThrow();
    expect(() => parseRunnerFields({ fatalSquadsVersion: 1.5 })).toThrow();
    expect(() => parseRunnerFields([])).toThrow();
  });
});

describe('the update run with packages', () => {
  it('asks the source only for a package newer than the last one, for the installed data', async () => {
    const asked: unknown[] = [];
    const { io, store } = fakeIO({ fetchPackage: async (want) => { asked.push(want); return null; } });
    store.set('state.json', { packageSequence: 4 });
    expect(await checkPackage(io)).toMatchObject({ status: 'skipped' });
    expect(asked).toEqual([{ lastSequence: 4, baseBundle: meta.generatedAt }]);
  });

  it('reports a download or signature failure without throwing', async () => {
    const { io } = fakeIO({ fetchPackage: async () => { throw new Error('la firma no es válida'); } });
    expect(await checkPackage(io)).toEqual({ status: 'failed', message: 'la firma no es válida' });
    expect(await checkPackage(fakeIO().io)).toMatchObject({ status: 'skipped' });
  });

  it("reports the package's news when the game's server adds nothing (here: it cannot be reached)", async () => {
    const { io } = fakeIO({ fetchPackage: async () => makePackage() });
    const { result, pkg } = await runUpdateWithPackage(io);
    expect(pkg.status).toBe('installed');
    expect(result.status).toBe('updated');
    expect(result.warnings.join(' ')).toMatch(/No se pudo conectar/);
    const state = await readState(io);
    expect(state.current).toBe('v2026-12-01T19-00-05-737Z');
    expect(state.lastResult?.status).toBe('updated');
  });

  it("without a package it is the plain server check", async () => {
    const { io } = fakeIO({ fetchPackage: async () => null });
    const { result, pkg } = await runUpdateWithPackage(io);
    expect(pkg.status).toBe('skipped');
    expect(result.status).toBe('failed');
    expect((await readState(io)).current).toBeNull();
  });
});
