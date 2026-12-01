import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { generateKeyPairSync } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Built { manifestBytes: Buffer; signature: string; packageGz: Buffer }
const require = createRequire(import.meta.url);
const { unpackPackage } = require('../../../tools/daily/unpack.cjs') as {
  unpackPackage(o: { dir: string; publicKeyPem: string; stateDir: string }): { versionName: string; files: number; manifest: { sequence: number } };
};
const { buildPackage } = require('../../../tools/daily/lib/packageBuild.cjs') as {
  buildPackage(o: { files: Map<string, Buffer>; sequence: number; versionName: string; baseBundle: string; minAppVersion: string; privateKeyPem: string }): Built;
};
const { extractRunnerState, parseRunnerState } = require('../../../tools/daily/lib/runnerState.cjs') as {
  extractRunnerState(s: unknown): Record<string, unknown>;
  parseRunnerState(text: string): Record<string, unknown>;
};

const pair = generateKeyPairSync('ed25519');
const other = generateKeyPairSync('ed25519');
const privateKeyPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' }) as string;
const otherPublicPem = other.publicKey.export({ type: 'spki', format: 'pem' }) as string;

const DATA_FILES = ['players', 'lookups', 'sbcs', 'evos', 'card_styles', 'fatal', 'objectives', 'meta', 'first_seen'];
const SAVED_STATE = {
  current: 'v2026-12-01T00-00-00-000Z', previous: 'v-old', baseBundle: '2026-11-27T22:10:24', configId: '27_103', gameVersionSeen: null,
  standardSeen: '2026-11-30T15:12:49Z', fatalSeen: 'a|b', objectivesSeen: '27_5@t', sourcesSeen: 'abc123', fatalSquadsVersion: 7,
  lastCheck: '2026-12-01T00:00:00Z', lastResult: { status: 'unchanged' },
};
const PACKAGE_SCRIPT = join(__dirname, '..', '..', '..', 'tools', 'daily', 'package.cjs');

describe('daily unpack (verify + extract the published package)', () => {
  let root = '';
  const at = (...parts: string[]) => join(root, ...parts);
  const makePackageDir = (name: string, built: Built) => {
    const dir = at(name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'manifest.json'), built.manifestBytes);
    writeFileSync(join(dir, 'manifest.sig'), built.signature);
    writeFileSync(join(dir, 'package.json.gz'), built.packageGz);
    return dir;
  };
  const unpack = (dir: string, stateDir = at('out-state'), key = publicKeyPem) => unpackPackage({ dir, publicKeyPem: key, stateDir });

  /** A tiny fake runner state, packaged by the real package.cjs. */
  const packageWithScript = (): string => {
    const state = at('src-state');
    const versionDir = join(state, 'versions', SAVED_STATE.current);
    mkdirSync(versionDir, { recursive: true });
    for (const name of DATA_FILES) {
      const body = name === 'sbcs' ? { groups: [], standalone: [] } : { name };
      writeFileSync(join(versionDir, `${name}.json`), JSON.stringify(body));
    }
    writeFileSync(join(versionDir, 'sbc_solutions.json'), '{"entries":{}}');
    writeFileSync(join(state, 'state.json'), JSON.stringify(SAVED_STATE));
    execFileSync(process.execPath, [PACKAGE_SCRIPT, '--state', state, '--out', at('pkg'), '--sequence', '7'], {
      env: { ...process.env, PACKAGE_SIGNING_KEY: privateKeyPem }, stdio: 'pipe',
    });
    return at('pkg');
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'daily-unpack-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('round trip: package.cjs output unpacks into the same version folder and a state that keeps the runner memory', () => {
    const pkg = packageWithScript();
    const result = unpack(pkg);
    expect(result.versionName).toBe(SAVED_STATE.current);
    expect(result.manifest.sequence).toBe(7);
    const out = at('out-state');
    for (const name of DATA_FILES) {
      expect(readFileSync(join(out, 'versions', SAVED_STATE.current, `${name}.json`), 'utf-8'))
        .toBe(readFileSync(join(at('src-state'), 'versions', SAVED_STATE.current, `${name}.json`), 'utf-8'));
    }
    expect(existsSync(join(out, 'versions', SAVED_STATE.current, 'sbc_solutions.json'))).toBe(true);
    expect(existsSync(join(out, 'versions', SAVED_STATE.current, 'runner_state.json'))).toBe(false);
    const state = JSON.parse(readFileSync(join(out, 'state.json'), 'utf-8'));
    expect(state).toMatchObject({
      current: SAVED_STATE.current, previous: null, baseBundle: SAVED_STATE.baseBundle, configId: '27_103', standardSeen: SAVED_STATE.standardSeen,
      fatalSeen: 'a|b', objectivesSeen: '27_5@t', sourcesSeen: 'abc123', fatalSquadsVersion: 7, lastCheck: null,
    });
    expect(readdirSync(root).filter((n) => n.includes('.unpack-'))).toEqual([]);
  });

  it('refuses a tampered package, a tampered manifest, a wrong key and a missing file, leaving nothing behind', () => {
    const pkg = packageWithScript();
    const gz = readFileSync(join(pkg, 'package.json.gz'));
    const bad = Buffer.from(gz);
    bad[Math.floor(bad.length / 2)] ^= 0xff;
    writeFileSync(join(pkg, 'package.json.gz'), bad);
    expect(() => unpack(pkg)).toThrow();
    writeFileSync(join(pkg, 'package.json.gz'), gz);

    const manifest = readFileSync(join(pkg, 'manifest.json'), 'utf-8');
    writeFileSync(join(pkg, 'manifest.json'), manifest.replace('"sequence": 7', '"sequence": 99'));
    expect(() => unpack(pkg)).toThrow(/firma/);
    writeFileSync(join(pkg, 'manifest.json'), manifest);

    expect(() => unpack(pkg, at('out-state'), otherPublicPem)).toThrow(/firma/);
    rmSync(join(pkg, 'manifest.sig'));
    expect(() => unpack(pkg)).toThrow();
    expect(existsSync(at('out-state'))).toBe(false);
    expect(readdirSync(root).filter((n) => n.includes('.unpack-'))).toEqual([]);
  });

  it('refuses a destination that is not empty and does not touch it', () => {
    const pkg = packageWithScript();
    mkdirSync(at('busy'));
    writeFileSync(join(at('busy'), 'keep.txt'), 'x');
    expect(() => unpack(pkg, at('busy'))).toThrow(/no está vacía/);
    expect(readFileSync(join(at('busy'), 'keep.txt'), 'utf-8')).toBe('x');
  });

  const signed = (files: Map<string, Buffer>) => makePackageDir('custom', buildPackage({
    files, sequence: 1, versionName: 'v1', baseBundle: 'b', minAppVersion: '1.0.0', privateKeyPem,
  }));
  const runnerFile = Buffer.from(JSON.stringify(extractRunnerState({})));

  it('refuses a correctly signed package without runner state, with nested data paths or with an unsafe version name', () => {
    expect(() => unpack(signed(new Map([['data/meta.json', Buffer.from('{}')]])))).toThrow(/runner_state/);
    expect(() => unpack(signed(new Map([['data/meta.json', Buffer.from('{}')], ['data/sub/x.json', Buffer.from('{}')], ['data/runner_state.json', runnerFile]]))))
      .toThrow(/no permitido/);
    const badName = makePackageDir('badname', buildPackage({
      files: new Map([['data/meta.json', Buffer.from('{}')], ['data/runner_state.json', runnerFile]]), sequence: 1, versionName: 'v1/../x', baseBundle: 'b', minAppVersion: '1.0.0', privateKeyPem,
    }));
    expect(() => unpack(badName)).toThrow(/nombre de versión/);
    expect(existsSync(at('out-state'))).toBe(false);
  });

  it('refuses a runner state with unknown fields or wrong types', () => {
    const withExtra = Buffer.from(JSON.stringify({ ...extractRunnerState({}), extra: 1 }));
    expect(() => unpack(signed(new Map([['data/meta.json', Buffer.from('{}')], ['data/runner_state.json', withExtra]])))).toThrow(/desconocidos/);
    expect(() => parseRunnerState('{"configId":5}')).toThrow();
    expect(() => parseRunnerState('nope')).toThrow(/JSON/);
    expect(parseRunnerState('{"configId":"27_1","fatalSquadsVersion":3}')).toMatchObject({ configId: '27_1', fatalSquadsVersion: 3, sourcesSeen: null });
  });
});

describe('release-tags (which datos-* release is the newest, which ones are old)', () => {
  const run = (input: string) => spawnSync(process.execPath, [join(__dirname, '..', '..', '..', 'tools', 'daily', 'ci', 'release-tags.cjs')], { input, encoding: 'utf-8' });

  it('lists only datos-YYYYMMDD-HHMM tags, newest first', () => {
    const list = [{ tagName: 'v1.0.0' }, { tagName: 'datos-20261201-0700' }, { tagName: 'datos-20261130-1930' }, { tagName: 'datos-x' }, { tagName: 'datos-20261201-1930' }];
    expect(run(JSON.stringify(list)).stdout).toBe('datos-20261201-1930\ndatos-20261201-0700\ndatos-20261130-1930\n');
  });

  it('prints nothing for an empty list and fails on something that is not a list', () => {
    expect(run('[]').stdout).toBe('');
    expect(run('{"a":1}').status).toBe(1);
    expect(run('nope').status).toBe(1);
  });
});
