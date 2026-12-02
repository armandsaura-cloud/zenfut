import { beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import type { FatalData, ObjectivesData } from '../data/types';
import type { FsDocument } from './firestore';
import type { FatalSquadsFile } from '../engine/fatalSquads';
import { fatalSquadsJobKey, type FatalSquadsJob } from './fatalSquadsJob';
import { installedPlayers, installedStyles } from './fixtures/installed27_0_5';
import { completeFatalSquads, FIRESTORE, isActive, readState, rollback, runUpdate, type RunnerIO } from './runner';
import { BRAND } from '../brand';
import { loadFixture, readBundledText } from './fixtures/loadFixture';

const dataDir = resolve(__dirname, '../../data');
const fixture = (name: string): FsDocument => loadFixture<FsDocument>(name);
const bundledFiles = new Map(['players', 'lookups', 'sbcs', 'evos', 'card_styles', 'fatal', 'objectives', 'rewards', 'meta', 'formations', 'fatal_squads'].map((f) => [
  `${f}.json`, JSON.parse(readBundledText(dataDir, `${f}.json`)),
]));
// The fixtures were captured with the 27.0.5 data installed: rebuild that state (their cards and designs are new).
bundledFiles.set('players.json', installedPlayers(bundledFiles.get('players.json')));
bundledFiles.set('card_styles.json', installedStyles(bundledFiles.get('card_styles.json')));
const installedMeta = bundledFiles.get('meta.json') as { generatedAt: string };
const listed = (collection: string, ids: string[], times?: Map<string, string>) => ({
  documents: ids.map((id) => ({ name: `projects/${BRAND.firestoreProject}/databases/(default)/documents/${collection}/${id}`, updateTime: times?.get(`${collection}/${id}`) ?? `t-${id}` })),
});

interface FakeServer { docs: Map<string, unknown>; lists: Map<string, string[]>; offline: boolean; missing: Set<string>; times?: Map<string, string> }

/** In-memory server + disk: everything the updater reads and writes. */
function fakeIO(server: FakeServer) {
  const store = new Map<string, unknown>();
  const calls: string[] = [];
  let meta: { generatedAt: string } = installedMeta;
  let clock = Date.UTC(2026, 9, 25, 19, 0, 3);
  const io: RunnerIO = {
    getJson: async (url) => {
      calls.push(url);
      if (server.offline) throw new Error('fetch failed');
      const [path] = url.slice(FIRESTORE.length + 1).split('?');
      if (url.includes('?')) return listed(path, server.lists.get(path) ?? [], server.times);
      const doc = server.docs.get(path);
      if (!doc) throw new Error(`404 ${path}`);
      return doc;
    },
    getBytes: async (url) => {
      calls.push(url);
      return server.missing.has(url) ? null : new Uint8Array([1, 2, 3]);
    },
    decodePng: () => ({ w: 20, h: 20, rgba: new Uint8Array(20 * 20 * 4).fill(255) }),
    bundled: {
      readJson: async (file) => (file === 'meta.json' ? meta : bundledFiles.get(file)),
      hasAsset: (rel) => rel.startsWith('img/club/') || rel === 'faces/n233419.webp',
    },
    store: {
      readJson: async (rel) => (store.has(rel) ? structuredClone(store.get(rel)) : null),
      writeJson: async (rel, data) => { store.set(rel, structuredClone(data)); },
      writeBytes: async (rel, bytes) => { store.set(rel, bytes); },
      has: (rel) => store.has(rel),
      listDirs: async (rel) => [...new Set([...store.keys()].filter((k) => k.startsWith(`${rel}/`)).map((k) => k.slice(rel.length + 1).split('/')[0]))],
      removeDir: async (rel) => { for (const k of [...store.keys()]) if (k.startsWith(`${rel}/`)) store.delete(k); },
    },
    now: () => new Date((clock += 60_000)),
  };
  return { io, store, calls, setMeta: (m: { generatedAt: string }) => { meta = m; }, advance: (ms: number) => { clock += ms; } };
}

const serverWithNews = (): FakeServer => ({
  docs: new Map<string, unknown>([
    ['configs/27_46', fixture('configs_27_46.json')],
    ['updates/27_11', fixture('updates_27_11.json')], ['updates/27_13', fixture('updates_27_13.json')],
    ['sbcGroups/27_8', fixture('sbcGroups_27_8.json')], ['sbcGroups/27_14', fixture('sbcGroups_27_14.json')],
    ['evosElite/27_4', fixture('evosElite_27_4.json')], ['images/27_3', fixture('images_27_3.json')],
    ['evosStandard/27_1008', fixture('evosStandard_1008.json')], ['fatalSim/27_6', fixture('fatalSim_27_6.json')],
  ]),
  lists: new Map([
    ['configs', ['1', '26_9', '27_45', '27_46']], ['updates', ['5', '27_11', '27_13']],
    ['sbcGroups', ['200', '27_8', '27_14']], ['images', ['27_3']], ['evosElite', ['3', '27_4']],
    ['evosStandard', ['27_1008', '26_77']], ['fatalSim', ['26_9', '27_6']], ['fatalMyClub', []],
  ]),
  offline: false,
  missing: new Set([`${BRAND.cdnBase}/faces/p012_small.png`]),
});
const serverCalls = (calls: string[]) => calls.filter((u) => u.startsWith(FIRESTORE) && !u.includes('?'));

describe('daily update', () => {
  let server: FakeServer;
  beforeEach(() => { server = serverWithNews(); });

  it('downloads what is new, keeps it apart from the installed data and says what arrived', async () => {
    const { io, store, calls } = fakeIO(server);
    const result = await runUpdate(io);
    expect(result.status).toBe('updated');
    expect(result.summary).toBe('10 cartas nuevas · 1 grupo de SBC nuevo · 1 evo de jugador nueva · 1 evo a tu elección nueva · bonuses del Fatal nuevos · 3 diseños de carta nuevos');
    const state = await readState(io);
    expect(state.current).not.toBeNull();
    expect(state.configId).toBe('27_46');
    expect(isActive(state, installedMeta)).toBe(true);
    const players = store.get(`versions/${state.current}/players.json`) as { rows: unknown[][] };
    expect(players.rows.length).toBe((bundledFiles.get('players.json') as { rows: unknown[] }).rows.length + 10);
    // The current week's Fatal bonuses are written to the update folder (season 26 fatalSim docs are ignored).
    const fatal = store.get(`versions/${state.current}/fatal.json`) as FatalData;
    expect(fatal.sim.week).toBe('27_6');
    expect(fatal.sim.plantillas).toHaveLength(7);
    // Faces of the new cards, the badge of the new group and the new card designs.
    expect(store.has('assets/faces/p100896715.png')).toBe(true);
    expect(store.has('assets/img/sbc/dobrinGroup.png')).toBe(true);
    expect(store.has('assets/img/card/heritage.png')).toBe(true);
    // A face the CDN does not have yet is a warning (it is tried again next time), not a failure.
    expect(result.warnings.join(' ')).toMatch(/1 cara/);
    // Season 26 documents are never downloaded.
    expect(calls.some((u) => u.endsWith('/updates/5') || u.endsWith('/sbcGroups/200') || u.endsWith('/evosElite/3'))).toBe(false);
  });

  it('with no new publication it only looks at the list of configurations', async () => {
    const { io, calls } = fakeIO(server);
    await runUpdate(io);
    calls.length = 0;
    const again = await runUpdate(io);
    expect(again.status).toBe('unchanged');
    expect(again.summary).toBe('Sin novedades');
    // The fast path lists the configs, the evosStandard rotation, the two Fatal collections and the objectives (none tied to the config) and stops.
    expect(calls).toHaveLength(9);
  });

  it('a new Fatal generator (FATAL_SQUADS_VERSION) skips the fast path even with no new publication', async () => {
    const { io, calls } = fakeIO(server);
    await runUpdate(io);
    const state = (await io.store.readJson('state.json')) as Record<string, unknown>;
    await io.store.writeJson('state.json', { ...state, fatalSquadsVersion: 1 }); // squads made by an older generator
    calls.length = 0;
    await runUpdate(io);
    // The full run (not the 9-call fast path): the update is rebuilt, so its squads are made by the current generator.
    expect(calls.length).toBeGreaterThan(9);
    expect(((await io.store.readJson('state.json')) as { fatalSquadsVersion: number }).fatalSquadsVersion).toBeGreaterThan(1);
  });

  it('after a new publication only the news since the last update are reported, and only changed documents are downloaded', async () => {
    const { io, calls } = fakeIO(server);
    await runUpdate(io);
    const group = fixture('sbcGroups_27_14.json');
    const fields = { ...group.fields, id: { integerValue: '15' } };
    server.docs.set('sbcGroups/27_15', { ...group, name: group.name.replace(/27_14$/, '27_15'), fields });
    server.docs.set('configs/27_47', fixture('configs_27_46.json'));
    server.lists.set('sbcGroups', ['27_8', '27_14', '27_15']);
    server.lists.set('configs', ['27_45', '27_46', '27_47']);
    calls.length = 0;
    const next = await runUpdate(io);
    expect(next.status).toBe('updated');
    expect(next.summary).toBe('1 grupo de SBC nuevo');
    expect(serverCalls(calls)).toEqual([`${FIRESTORE}/configs/27_47`, `${FIRESTORE}/sbcGroups/27_15`]);
  });

  it('without connection nothing changes and the failure is recorded', async () => {
    const { io } = fakeIO(server);
    await runUpdate(io);
    const before = await readState(io);
    server.offline = true;
    const failed = await runUpdate(io, { force: true });
    expect(failed.status).toBe('failed');
    expect(failed.errors.join(' ')).toMatch(/conectar/);
    const after = await readState(io);
    expect(after.current).toBe(before.current);
    expect(after.lastResult?.status).toBe('failed');
    expect(after.lastUpdate).toEqual(before.lastUpdate);
  });

  it('can go back to the installed data, and a newer installed app rebuilds the update on top of its own data', async () => {
    const { io, setMeta } = fakeIO(server);
    await runUpdate(io);
    expect((await rollback(io)).current).toBeNull();
    const newerApp = { ...installedMeta, generatedAt: '2027-01-01T00:00:00' };
    expect(isActive({ ...(await readState(io)), current: 'v1' }, newerApp)).toBe(false);
    setMeta(newerApp);
    // Same publication on the server, but the update was built on the old installed data: rebuilt.
    expect((await runUpdate(io)).status).toBe('updated');
    expect((await runUpdate(io)).status).toBe('unchanged');
  });
});

describe('card designs', () => {
  it('a design whose download fails keeps the style of the update in use (its image is already downloaded)', async () => {
    const server = serverWithNews();
    const { io, store } = fakeIO(server);
    await runUpdate(io);
    const first = await readState(io);
    expect((store.get(`versions/${first.current}/card_styles.json`) as Record<string, unknown>).heritage).toBeDefined();
    // The CDN fails this time: the cards must not go back to the generic design.
    for (const id of ['heritage', 'halloween', 'halloween_hero']) server.missing.add(`${BRAND.cdnBase}/cards/${id}_big.png`);
    const again = await runUpdate(io, { force: true });
    const state = await readState(io);
    expect(state.current).not.toBe(first.current);
    const styles = store.get(`versions/${state.current}/card_styles.json`) as Record<string, unknown>;
    expect(styles.heritage).toEqual((store.get(`versions/${first.current}/card_styles.json`) as Record<string, unknown>).heritage);
    expect(again.warnings.join(' ')).not.toMatch(/diseño de carta/);
  });
});

describe('objectives', () => {
  const objectivesServer = (): FakeServer => {
    const server = serverWithNews();
    const doc = fixture('objectives_27_6.json');
    server.docs.set('objectives/27_7', { ...doc, name: doc.name.replace(/27_6$/, '27_7') });
    server.lists.set('objectives', ['5', '27_7']);
    return server;
  };

  it('a new group is written to objectives.json and reported; season 26 documents are never downloaded', async () => {
    const { io, store, calls } = fakeIO(objectivesServer());
    const result = await runUpdate(io);
    expect(result.status).toBe('updated');
    expect(result.summary).toContain('1 grupo de objetivos nuevo');
    const state = await readState(io);
    const file = store.get(`versions/${state.current}/objectives.json`) as ObjectivesData;
    expect(file.groups.map((g) => g.id)).toEqual(['27_7', '27_6', '27_5', '27_4', '27_3', '27_2', '27_1']);
    expect(calls.some((u) => u.endsWith('/objectives/5'))).toBe(false);
    expect(state.objectivesSeen).toBe('27_7@t-27_7');
  });

  it('with the same objectives on the server a second run stops at the fast path', async () => {
    const { io, calls } = fakeIO(objectivesServer());
    await runUpdate(io);
    calls.length = 0;
    const again = await runUpdate(io);
    expect(again.status).toBe('unchanged');
    expect(serverCalls(calls).filter((u) => u.includes('/objectives/'))).toEqual([]);
  });

  it('an update folder written before objectives existed still works as the base of the next one', async () => {
    const { io, store } = fakeIO(objectivesServer());
    await runUpdate(io);
    const state = await readState(io);
    store.delete(`versions/${state.current}/objectives.json`);
    const forced = await runUpdate(io, { force: true });
    expect(forced.status).not.toBe('failed');
  });
});

describe('automatic Fatal squads of a new data version', () => {
  let server: FakeServer;
  beforeEach(() => { server = serverWithNews(); });
  /** Stand-in for the worker thread: records each job and answers with an empty file carrying the right key. */
  const fakeCompute = (jobs: FatalSquadsJob[]) => async (job: FatalSquadsJob): Promise<FatalSquadsFile> => {
    jobs.push(job);
    return { version: 1, key: fatalSquadsJobKey(job), sim: [], myclub: [] };
  };

  it('do not hold the update back: the new data is in use at once and the squads are left pending', async () => {
    const { io, store } = fakeIO(server);
    const jobs: FatalSquadsJob[] = [];
    io.computeFatalSquads = fakeCompute(jobs);
    const result = await runUpdate(io);
    const state = await readState(io);
    expect(result.status).toBe('updated');
    expect(result.fatalPending).toBe(true);
    expect(state.current).not.toBeNull();
    expect(jobs).toHaveLength(0);
    expect(store.has(`versions/${state.current}/fatal_squads.json`)).toBe(false);
  });

  it('are computed afterwards, off the main thread, and stored with the version in use', async () => {
    const { io, store } = fakeIO(server);
    const jobs: FatalSquadsJob[] = [];
    io.computeFatalSquads = fakeCompute(jobs);
    await runUpdate(io);
    const done = await completeFatalSquads(io);
    const state = await readState(io);
    expect(done.status).toBe('done');
    expect(jobs).toHaveLength(1);
    expect(jobs[0].fatal.sim.week).toBe('27_6');
    expect(jobs[0].formations.length).toBeGreaterThan(10);
    const file = store.get(`versions/${state.current}/fatal_squads.json`) as FatalSquadsFile;
    expect(file.key).toBe(fatalSquadsJobKey(jobs[0]));
    // Nothing left to do on a second call.
    expect((await completeFatalSquads(io)).status).toBe('skipped');
    expect(jobs).toHaveLength(1);
  });

  it('are reused, not recomputed, when the next version has the same cards and bonuses', async () => {
    const { io, store } = fakeIO(server);
    const jobs: FatalSquadsJob[] = [];
    io.computeFatalSquads = fakeCompute(jobs);
    await runUpdate(io);
    await completeFatalSquads(io);
    // A new SBC group with the same cards: new data version, same Fatal squads.
    const group = fixture('sbcGroups_27_14.json');
    server.docs.set('sbcGroups/27_15', { ...group, name: group.name.replace(/27_14$/, '27_15'), fields: { ...group.fields, id: { integerValue: '15' } } });
    server.docs.set('configs/27_47', fixture('configs_27_46.json'));
    server.lists.set('sbcGroups', ['27_8', '27_14', '27_15']);
    server.lists.set('configs', ['27_45', '27_46', '27_47']);
    const second = await runUpdate(io);
    expect(second.status).toBe('updated');
    expect(second.fatalPending).toBe(false);
    const state = await readState(io);
    expect(jobs).toHaveLength(1);
    expect((store.get(`versions/${state.current}/fatal_squads.json`) as FatalSquadsFile).key).toBe(fatalSquadsJobKey(jobs[0]));
  });

  it('a failed computation is only a warning: the update is kept and the app computes them itself', async () => {
    const { io, store } = fakeIO(server);
    io.computeFatalSquads = async () => { throw new Error('tiempo agotado'); };
    await runUpdate(io);
    const done = await completeFatalSquads(io);
    const state = await readState(io);
    expect(done.status).toBe('failed');
    expect(done.message).toMatch(/plantillas del Fatal no se han podido precalcular \(tiempo agotado\)/);
    expect(state.current).not.toBeNull();
    expect(store.has(`versions/${state.current}/fatal_squads.json`)).toBe(false);
  });

  it('are not written when that version stopped being the one in use while they were computed (rollback)', async () => {
    const { io, store } = fakeIO(server);
    let release: (f: FatalSquadsFile) => void = () => undefined;
    io.computeFatalSquads = (job) => new Promise((ok) => { release = () => ok({ version: 1, key: fatalSquadsJobKey(job), sim: [], myclub: [] }); });
    await runUpdate(io);
    const dir = (await readState(io)).current;
    const pending = completeFatalSquads(io);
    await new Promise((r) => setTimeout(r, 0));
    await rollback(io);
    release({ version: 1, key: '', sim: [], myclub: [] });
    expect((await pending).status).toBe('skipped');
    expect(store.has(`versions/${dir}/fatal_squads.json`)).toBe(false);
  });

  it('nothing to compute without an update in use or without a worker', async () => {
    const { io } = fakeIO(server);
    expect((await completeFatalSquads(io)).status).toBe('skipped');
    await runUpdate(io);
    expect((await completeFatalSquads(io)).status).toBe('skipped');
  });
});

describe('first-seen dates of the cards (home screen "Cartas nuevas")', () => {
  const NEW_ID = 'id100896715';
  const OLD_ID = 'id-pruned';
  const DAY = 86_400_000;
  const installedIds = () => (bundledFiles.get('players.json') as { rows: unknown[][] }).rows.map((r) => r[0] as string);

  it('stamps cards new to the app with now, keeps the date of known ones and prunes entries older than 30 days', async () => {
    const known = installedIds()[0];
    const fresh = new Date(Date.UTC(2026, 9, 20)).toISOString();
    bundledFiles.set('first_seen.json', { [known]: fresh, [OLD_ID]: new Date(Date.UTC(2026, 7, 1)).toISOString() });
    try {
      const { io, store } = fakeIO(serverWithNews());
      await runUpdate(io);
      const state = await readState(io);
      const map = store.get(`versions/${state.current}/first_seen.json`) as Record<string, string>;
      const stamp = Date.parse(map[NEW_ID]);
      expect(Math.abs(stamp - Date.UTC(2026, 9, 25, 19, 0, 3))).toBeLessThan(DAY);
      expect(Object.keys(map).filter((id) => map[id] === map[NEW_ID]).length).toBe(10);
      expect(map[known]).toBe(fresh);
      expect(OLD_ID in map).toBe(false);
      // Next update on top of this one: the new cards keep the first date, they do not get "now" again.
      const first = map[NEW_ID];
      await runUpdate(io, { force: true });
      const again = await readState(io);
      const second = store.get(`versions/${again.current}/first_seen.json`) as Record<string, string>;
      expect(again.current).not.toBe(state.current);
      expect(second[NEW_ID]).toBe(first);
    } finally {
      bundledFiles.delete('first_seen.json');
    }
  });

  it('a card stamped earlier is never stamped as new again, even when its entry is older than 30 days', async () => {
    const { io, store, advance } = fakeIO(serverWithNews());
    await runUpdate(io);
    const first = store.get(`versions/${(await readState(io)).current}/first_seen.json`) as Record<string, string>;
    const stamp = first[NEW_ID];
    advance(45 * DAY); // no new app version meanwhile: the cards are still not in the installed data
    await runUpdate(io, { force: true });
    const second = store.get(`versions/${(await readState(io)).current}/first_seen.json`) as Record<string, string>;
    expect(second[NEW_ID]).toBe(stamp);
    expect(Object.keys(second).sort()).toEqual(Object.keys(first).sort()); // bounded: the update's own cards only
    advance(45 * DAY);
    await runUpdate(io, { force: true });
    const third = store.get(`versions/${(await readState(io)).current}/first_seen.json`) as Record<string, string>;
    expect(third[NEW_ID]).toBe(stamp);
  });

  it('an old first_seen.json still loads, and its entries for installed cards are pruned after 30 days', async () => {
    const known = installedIds()[0];
    bundledFiles.set('first_seen.json', { [known]: new Date(Date.UTC(2026, 7, 1)).toISOString() });
    try {
      const { io, store } = fakeIO(serverWithNews());
      await runUpdate(io);
      const map = store.get(`versions/${(await readState(io)).current}/first_seen.json`) as Record<string, string>;
      expect(known in map).toBe(false);
      expect(NEW_ID in map).toBe(true);
    } finally {
      bundledFiles.delete('first_seen.json');
    }
  });

  it('works when the installed data has no first_seen.json', async () => {
    const { io, store } = fakeIO(serverWithNews());
    await runUpdate(io);
    const state = await readState(io);
    const map = store.get(`versions/${state.current}/first_seen.json`) as Record<string, string>;
    expect(Object.keys(map)).toHaveLength(10);
  });
});

describe('remote data is not trusted (URLs and names)', () => {
  const field = (doc: unknown, path: string[]): Record<string, unknown> =>
    path.reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], doc) as Record<string, unknown>;
  const designFields = (server: FakeServer) =>
    field(server.docs.get('images/27_3'), ['fields', 'images', 'arrayValue', 'values', '0', 'mapValue', 'fields']);

  it('skips a card design whose image is on another host, with a warning, and finishes the rest', async () => {
    const server = serverWithNews();
    designFields(server).url_big = { stringValue: 'https://evil.test/cards/heritage_big.png' };
    const { io, store, calls } = fakeIO(server);
    const result = await runUpdate(io);
    expect(result.status).toBe('updated');
    expect(calls.some((u) => u.includes('evil.test'))).toBe(false);
    expect(store.has('assets/img/card/heritage.png')).toBe(false);
    expect(result.warnings.join(' ')).toMatch(/Heritage.*dirección de imagen no permitida/);
  });

  it('refuses plain http and URLs with credentials for a design', async () => {
    for (const url of [`http://${new URL(BRAND.cdnBase).host}/a.png`, `https://user:pw@${new URL(BRAND.cdnBase).host}/a.png`]) {
      const server = serverWithNews();
      designFields(server).url_big = { stringValue: url };
      const { io, calls } = fakeIO(server);
      const result = await runUpdate(io);
      expect(calls).not.toContain(url);
      expect(result.warnings.join(' ')).toMatch(/no permitida/);
    }
  });

  it('skips a design with an id that is not a plain name (path traversal)', async () => {
    const server = serverWithNews();
    designFields(server).id = { stringValue: '../../evil' };
    const { io, store } = fakeIO(server);
    const result = await runUpdate(io);
    expect(result.status).toBe('updated');
    expect([...store.keys()].filter((k) => k.includes('evil'))).toEqual([]);
    expect(result.warnings.join(' ')).toMatch(/identificador no válido/);
  });

  it('skips an SBC badge on another host or with a strange name, but still downloads the good ones', async () => {
    const server = serverWithNews();
    field(server.docs.get('sbcGroups/27_14'), ['fields']).url = { stringValue: 'https://evil.test/sbc/x.png' };
    const { io, store, calls } = fakeIO(server);
    const result = await runUpdate(io);
    expect(result.status).toBe('updated');
    expect(calls.some((u) => u.includes('evil.test'))).toBe(false);
    expect(store.has('assets/img/sbc/dobrinGroup.png')).toBe(false);
    expect(result.warnings.join(' ')).toMatch(/insignia/);
  });

  it('skips a document whose id is too long or has odd characters, without failing the run', async () => {
    const server = serverWithNews();
    const long = `27_${'9'.repeat(70)}`;
    server.lists.set('sbcGroups', ['200', '27_8', '27_14', long]);
    const { io, calls } = fakeIO(server);
    const result = await runUpdate(io);
    expect(result.status).toBe('updated');
    expect(calls.some((u) => u.includes(long))).toBe(false);
    expect(result.warnings.join(' ')).toMatch(/identificador no válido/);
  });

  it('evosStandard only follows season 27 documents (an older season never wins)', async () => {
    const server = serverWithNews();
    server.lists.set('evosStandard', ['27_1008', '26_77']);
    const { io, calls } = fakeIO(server);
    await runUpdate(io);
    expect(calls.some((u) => u.includes('evosStandard/26_77'))).toBe(false);
    expect(calls.some((u) => u.endsWith('evosStandard/27_1008'))).toBe(true);
  });

  it('a season 26 document is never used, even when it is the most recently updated one of its collection', async () => {
    const server = serverWithNews();
    server.lists.set('evosStandard', ['27_1008', '26_77']);
    server.lists.set('fatalSim', ['26_9', '27_6']);
    server.lists.set('fatalMyClub', ['26_5']);
    server.lists.set('objectives', ['26_2']);
    server.lists.set('configs', ['26_99', '27_46']);
    // The season 26 documents carry the newest updateTime: "latest" must still mean "latest of season 27".
    server.times = new Map([
      ['evosStandard/27_1008', '2026-11-01T00:00:00Z'], ['evosStandard/26_77', '2026-12-01T00:00:00Z'],
      ['fatalSim/27_6', '2026-11-01T00:00:00Z'], ['fatalSim/26_9', '2026-12-01T00:00:00Z'],
      ['fatalMyClub/26_5', '2026-12-01T00:00:00Z'], ['objectives/26_2', '2026-12-01T00:00:00Z'],
      ['configs/27_46', '2026-11-01T00:00:00Z'], ['configs/26_99', '2026-12-01T00:00:00Z'],
    ]);
    const { io, calls } = fakeIO(server);
    const result = await runUpdate(io);
    expect(result.status).toBe('updated');
    expect(serverCalls(calls).some((u) => /\/26_\d+$/.test(u))).toBe(false);
    expect(calls.some((u) => u.endsWith('evosStandard/27_1008'))).toBe(true);
    expect(calls.some((u) => u.endsWith('fatalSim/27_6'))).toBe(true);
    expect(calls.some((u) => u.endsWith('configs/27_46'))).toBe(true);
    const state = await readState(io);
    expect(state.configId).toBe('27_46');
  });
});

/** Changes the rating of the first card of a server document (an in-place edit of an existing document). */
const editFirstCard = (doc: unknown, rating: number): unknown => {
  const copy = structuredClone(doc) as { fields: { players: { arrayValue: { values: { mapValue: { fields: { rating: Record<string, unknown> } } }[] } } } };
  copy.fields.players.arrayValue.values[0].mapValue.fields.rating = { integerValue: String(rating) };
  return copy;
};
/** The same document with its first card missing a required field (the server sent it incomplete). */
const breakFirstCard = (doc: unknown): unknown => {
  const copy = structuredClone(doc) as { fields: { players: { arrayValue: { values: { mapValue: { fields: Record<string, unknown> } }[] } } } };
  delete copy.fields.players.arrayValue.values[0].mapValue.fields.rating;
  return copy;
};
const versionDirs = async (io: RunnerIO) => (await io.store.listDirs('versions')).sort();

describe('edits of existing documents', () => {
  it('an in-place edit (new updateTime) of a card batch is picked up instead of "Sin novedades" forever', async () => {
    const server = serverWithNews();
    const { io, calls } = fakeIO(server);
    await runUpdate(io);
    const before = await readState(io);
    server.docs.set('updates/27_13', editFirstCard(server.docs.get('updates/27_13'), 99));
    server.times = new Map([['updates/27_13', 'edited-later']]);
    calls.length = 0;
    const again = await runUpdate(io);
    expect(again.status).toBe('updated');
    expect(again.summary).toBe('1 carta actualizada');
    expect(calls.filter((u) => u.endsWith('/updates/27_13'))).toHaveLength(1);
    const after = await readState(io);
    expect(after.current).not.toBe(before.current);
    expect((await runUpdate(io)).status).toBe('unchanged'); // and the new fingerprint is stored
  });

  for (const [collection, id] of [['sbcGroups', '27_14'], ['images', '27_3'], ['evosElite', '27_4']] as const) {
    it(`a new updateTime of ${collection} breaks the fast path`, async () => {
      const server = serverWithNews();
      const { io, calls } = fakeIO(server);
      await runUpdate(io);
      server.times = new Map([[`${collection}/${id}`, 'edited-later']]);
      calls.length = 0;
      await runUpdate(io);
      expect(calls.some((u) => u.endsWith(`/${collection}/${id}`))).toBe(true);
    });
  }

  it('a state file written before this fingerprint existed triggers one full run (no crash, no new version) and then the fast path', async () => {
    const { io, calls } = fakeIO(serverWithNews());
    await runUpdate(io);
    const state = (await io.store.readJson('state.json')) as Record<string, unknown>;
    const dirs = await versionDirs(io);
    delete state.sourcesSeen;
    await io.store.writeJson('state.json', state);
    calls.length = 0;
    const full = await runUpdate(io);
    expect(calls.length).toBeGreaterThan(9);
    expect(full.status).toBe('unchanged');
    expect(await versionDirs(io)).toEqual(dirs);
    calls.length = 0;
    expect((await runUpdate(io)).status).toBe('unchanged');
    expect(calls).toHaveLength(9);
  });
});

describe('no needless version folders', () => {
  it('a full run that finds nothing new keeps the version in use and creates no folder', async () => {
    const server = serverWithNews();
    const { io } = fakeIO(server);
    await runUpdate(io);
    const before = await readState(io);
    const dirs = await versionDirs(io);
    // A newer config id (nothing else changed): the fast path is skipped, the diff is empty.
    server.docs.set('configs/27_47', fixture('configs_27_46.json'));
    server.lists.set('configs', ['27_45', '27_46', '27_47']);
    const again = await runUpdate(io);
    expect(again.status).toBe('unchanged');
    const after = await readState(io);
    expect(after.configId).toBe('27_47');
    expect(after.current).toBe(before.current);
    expect(after.previous).toBe(before.previous);
    expect(await versionDirs(io)).toEqual(dirs);
  });

  it('with real news the previous version is kept for rollback and rollback goes back to it', async () => {
    const server = serverWithNews();
    const { io } = fakeIO(server);
    await runUpdate(io);
    const first = (await readState(io)).current;
    server.docs.set('updates/27_13', editFirstCard(server.docs.get('updates/27_13'), 99));
    server.times = new Map([['updates/27_13', 'edited-later']]);
    await runUpdate(io);
    const second = await readState(io);
    expect(second.previous).toBe(first);
    expect(await versionDirs(io)).toEqual([first, second.current].sort());
    expect((await rollback(io)).current).toBe(first);
  });

  it('keeps state.previous when the run adds no version (a full run with nothing new)', async () => {
    const server = serverWithNews();
    const { io, store } = fakeIO(server);
    await runUpdate(io);
    store.set('versions/v-prev/players.json', {});
    const state = (await io.store.readJson('state.json')) as Record<string, unknown>;
    await io.store.writeJson('state.json', { ...state, previous: 'v-prev', sourcesSeen: null });
    await runUpdate(io);
    expect(await versionDirs(io)).toContain('v-prev');
    expect((await readState(io)).previous).toBe('v-prev');
  });

  it('rollback with a missing target folder fails with a clear error and changes nothing', async () => {
    const { io } = fakeIO(serverWithNews());
    await runUpdate(io);
    const state = (await io.store.readJson('state.json')) as Record<string, unknown>;
    await io.store.writeJson('state.json', { ...state, previous: 'v-gone' });
    await expect(rollback(io)).rejects.toThrow(/no existe/);
    expect(((await io.store.readJson('state.json')) as { current: string }).current).toBe(state.current);
  });
});

describe('cards the server sends incomplete are retried', () => {
  const brokenServer = () => {
    const server = serverWithNews();
    server.docs.set('updates/27_13', breakFirstCard(server.docs.get('updates/27_13')));
    return server;
  };

  it('installs the valid cards, warns with the count and does not mark the source as seen', async () => {
    const { io } = fakeIO(brokenServer());
    const result = await runUpdate(io);
    expect(result.status).toBe('updated');
    expect(result.warnings.join(' ')).toMatch(/1 cartas del servidor venían incompletas/);
    const state = await readState(io);
    expect(state.current).not.toBeNull();
    expect(state.sourcesSeen).toBeNull(); // not advanced: the next run looks again
  });

  it('the next run retries without creating a new version while nothing valid changed, and marks the source seen once it is fixed', async () => {
    const server = brokenServer();
    const { io, calls } = fakeIO(server);
    await runUpdate(io);
    const first = await readState(io);
    const dirs = await versionDirs(io);
    calls.length = 0;
    const retry = await runUpdate(io);
    expect(calls.length).toBeGreaterThan(9); // not the fast path
    expect(retry.status).toBe('unchanged');
    expect(await versionDirs(io)).toEqual(dirs);
    expect((await readState(io)).current).toBe(first.current);
    // The server fixes the batch: the card arrives (a new version) and the source is marked as seen.
    server.docs.set('updates/27_13', fixture('updates_27_13.json'));
    server.times = new Map([['updates/27_13', 'fixed']]);
    const fixed = await runUpdate(io);
    expect(fixed.status).toBe('updated');
    expect(fixed.summary).toBe('1 carta nueva');
    expect((await readState(io)).sourcesSeen).not.toBeNull();
    calls.length = 0;
    expect((await runUpdate(io)).status).toBe('unchanged');
    expect(calls).toHaveLength(9);
  });
});

describe('bounded downloads', () => {
  it('never has more than 8 document downloads in flight at once', async () => {
    const server = serverWithNews();
    const ids = Array.from({ length: 20 }, (_, i) => `27_${200 + i}`);
    const batch = server.docs.get('updates/27_11');
    for (const id of ids) server.docs.set(`updates/${id}`, batch);
    server.lists.set('updates', ['5', '27_11', '27_13', ...ids]);
    const { io } = fakeIO(server);
    const inner = io.getJson;
    let active = 0;
    let peak = 0;
    io.getJson = async (url) => {
      if (!url.includes('?') && url.includes('/updates/')) {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 5));
        active -= 1;
      }
      return inner(url);
    };
    await runUpdate(io);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(8);
  });
});

describe('SBC solutions of a new data version (local update, no package)', () => {
  const SOLUTIONS = { fileVersion: 1, solverVersion: 1, seed: 1, iterations: 1, entries: { 10020: { key: 'k', defKey: 'def-x', result: { slots: [], solutions: [], message: null, unmet: [] } } } };
  /** A new SBC group on the server: a new data version on top of the one in use. */
  const addGroup = (server: FakeServer) => {
    const group = fixture('sbcGroups_27_14.json');
    server.docs.set('sbcGroups/27_15', { ...group, name: group.name.replace(/27_14$/, '27_15'), fields: { ...group.fields, id: { integerValue: '15' } } });
    server.docs.set('configs/27_47', fixture('configs_27_46.json'));
    server.lists.set('sbcGroups', ['27_8', '27_14', '27_15']);
    server.lists.set('configs', ['27_45', '27_46', '27_47']);
  };
  const withBundled = (io: RunnerIO, file: unknown) => {
    const readBundled = io.bundled.readJson;
    io.bundled.readJson = async (name) => {
      if (name !== 'sbc_solutions.json') return readBundled(name);
      if (file === null) throw new Error('ENOENT');
      return file;
    };
  };

  it('carries the solutions of the version in use into the new version (they are frozen per SBC)', async () => {
    const server = serverWithNews();
    const { io, store } = fakeIO(server);
    withBundled(io, { fileVersion: 1, entries: {} });
    await runUpdate(io);
    const first = (await readState(io)).current;
    store.set(`versions/${first}/sbc_solutions.json`, SOLUTIONS);
    addGroup(server);
    expect((await runUpdate(io)).status).toBe('updated');
    const second = (await readState(io)).current;
    expect(second).not.toBe(first);
    expect(store.get(`versions/${second}/sbc_solutions.json`)).toEqual(SOLUTIONS);
  });

  it('starts from the installed solutions when no update was in use', async () => {
    const { io, store } = fakeIO(serverWithNews());
    withBundled(io, SOLUTIONS);
    await runUpdate(io);
    expect(store.get(`versions/${(await readState(io)).current}/sbc_solutions.json`)).toEqual(SOLUTIONS);
  });

  it('writes no file when there is none to carry (an installer without it): the app solves them itself', async () => {
    const { io, store } = fakeIO(serverWithNews());
    withBundled(io, null);
    expect((await runUpdate(io)).status).toBe('updated');
    expect(store.has(`versions/${(await readState(io)).current}/sbc_solutions.json`)).toBe(false);
  });
});
