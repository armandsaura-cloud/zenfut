import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { generateKeyPairSync, sign } from 'node:crypto';
import { gzipSync } from 'node:zlib';

interface Manifest { schemaVersion: number; sequence: number; files: { path: string; size: number; sha256: string }[]; packageSha256: string; packageSize: number; [k: string]: unknown }
interface Built { manifest: Manifest; manifestBytes: Buffer; signature: string; packageGz: Buffer }
interface Limits { manifestBytes: number; packageBytes: number; unpackedBytes: number; fileBytes: number; files: number }
const require = createRequire(import.meta.url);
const verifier = require('../../../electron/packageVerify.cjs') as {
  verifyPackage(p: { manifestBytes: Uint8Array; signature: string; packageGz: Uint8Array; publicKeyPem: string }, o?: { lastSequence?: number; appVersion?: string; limits?: Partial<Limits> }): { manifest: Manifest; files: Map<string, Buffer> };
  isSafePackagePath(p: unknown): boolean;
  appVersionAtLeast(app: string, min: string): boolean;
  sha256(b: Uint8Array): string;
};
const { buildPackage } = require('../../../tools/daily/lib/packageBuild.cjs') as {
  buildPackage(o: { files: Map<string, Buffer>; sequence: number; versionName: string; baseBundle: string; minAppVersion: string; privateKeyPem: string; generatedAt?: string }): Built;
};
const { findForbidden } = require('../../../tools/daily/lib/neutral.cjs') as { findForbidden(f: Map<string, Buffer>): string[] };

const pair = generateKeyPairSync('ed25519');
const other = generateKeyPairSync('ed25519');
const privateKeyPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
const publicKeyPem = pair.publicKey.export({ type: 'spki', format: 'pem' }) as string;

const files = new Map<string, Buffer>([
  ['data/players.json', Buffer.from('{"cols":["id"],"rows":[["a"]]}')],
  ['data/meta.json', Buffer.from('{"season":27}')],
  ['assets/img/card/x.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3])],
]);
const build = (overrides: Partial<{ files: Map<string, Buffer>; sequence: number }> = {}): Built => buildPackage({
  files, sequence: 5, versionName: 'v1', baseBundle: '2026-01-01T00:00:00', minAppVersion: '1.30.0', privateKeyPem, generatedAt: '2026-12-01T00:00:00.000Z', ...overrides,
});
const input = (b: Built) => ({ manifestBytes: b.manifestBytes, signature: b.signature, packageGz: b.packageGz, publicKeyPem });
const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (err) {
    return (err as { code?: string }).code ?? 'no-code';
  }
  return 'no-error';
};
/** A manifest + container made by hand and signed with the real key: for cases buildPackage itself refuses. */
function forge(manifestPatch: Record<string, unknown>, container: unknown, entries?: { path: string; bytes: Buffer }[]): ReturnType<typeof input> {
  const list = entries ?? [{ path: 'data/meta.json', bytes: Buffer.from('{}') }];
  const packageGz = gzipSync(Buffer.from(JSON.stringify(container)));
  const manifest = {
    schemaVersion: 1, sequence: 1, generatedAt: '2026-12-01T00:00:00.000Z', minAppVersion: '1.0.0', baseBundle: 'b', versionName: 'v',
    files: list.map((e) => ({ path: e.path, size: e.bytes.length, sha256: verifier.sha256(e.bytes) })),
    packageSha256: verifier.sha256(packageGz), packageSize: packageGz.length, ...manifestPatch,
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  return { manifestBytes, signature: sign(null, manifestBytes, pair.privateKey).toString('base64'), packageGz, publicKeyPem };
}
const containerOf = (entries: { path: string; bytes: Buffer }[]) => ({ schemaVersion: 1, files: Object.fromEntries(entries.map((e) => [e.path, e.bytes.toString('base64')])) });

describe('package build + verify round trip', () => {
  it('verifies and returns every file byte for byte', () => {
    const built = build();
    const { manifest, files: out } = verifier.verifyPackage(input(built));
    expect(manifest.sequence).toBe(5);
    expect([...out.keys()].sort()).toEqual([...files.keys()].sort());
    for (const [path, bytes] of files) expect(out.get(path)?.equals(bytes)).toBe(true);
    expect(manifest.files.map((f) => f.path)).toEqual([...files.keys()]);
  });

  it('is deterministic apart from the signature timestamp (same inputs, same bytes)', () => {
    expect(build().packageGz.equals(build().packageGz)).toBe(true);
    expect(build().signature).toBe(build().signature); // Ed25519 is deterministic
  });

  it('the neutrality scan refuses a forbidden word and builds nothing', () => {
    const word = ['mad', 'fut'].join('');
    const dirty = new Map(files).set('data/lookups.json', Buffer.from(`{"cdn":"https://x.example/${word.toUpperCase()}/a"}`));
    expect(findForbidden(dirty)).toHaveLength(1);
    expect(() => build({ files: dirty })).toThrow(/no neutrales.*lookups\.json/);
    expect(findForbidden(files)).toEqual([]);
  });

  it('refuses to build a path outside the allow-list', () => {
    expect(() => build({ files: new Map(files).set('data/../x.json', Buffer.from('{}')) })).toThrow(/rutas no permitidas/);
    expect(() => build({ files: new Map(files).set('scripts/run.js', Buffer.from('1')) })).toThrow(/rutas no permitidas/);
  });
});

describe('package verification failures', () => {
  it('tampered manifest -> signature', () => {
    const built = build();
    const text = built.manifestBytes.toString().replace('"sequence": 5', '"sequence": 6');
    expect(codeOf(() => verifier.verifyPackage({ ...input(built), manifestBytes: Buffer.from(text) }))).toBe('signature');
  });

  it('bad signature: another key, a damaged signature and an empty one', () => {
    const built = build();
    const otherPem = other.publicKey.export({ type: 'spki', format: 'pem' }) as string;
    expect(codeOf(() => verifier.verifyPackage({ ...input(built), publicKeyPem: otherPem }))).toBe('signature');
    expect(codeOf(() => verifier.verifyPackage({ ...input(built), signature: `A${built.signature.slice(1)}` }))).toBe('signature');
    expect(codeOf(() => verifier.verifyPackage({ ...input(built), signature: '' }))).toBe('signature');
    expect(codeOf(() => verifier.verifyPackage({ ...input(built), signature: '%%%' }))).toBe('signature');
  });

  it('a public key that is not Ed25519 is refused', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' }) as string;
    expect(codeOf(() => verifier.verifyPackage({ ...input(build()), publicKeyPem: rsa }))).toBe('bad-key');
    expect(codeOf(() => verifier.verifyPackage({ ...input(build()), publicKeyPem: 'nope' }))).toBe('bad-key');
  });

  it('tampered package file: hash of the package differs', () => {
    const built = build();
    const damaged = Buffer.from(built.packageGz);
    damaged[damaged.length - 12] ^= 0xff;
    expect(codeOf(() => verifier.verifyPackage({ ...input(built), packageGz: damaged }))).toBe('package-hash');
    expect(codeOf(() => verifier.verifyPackage({ ...input(built), packageGz: damaged.subarray(0, 40) }))).toBe('package-size');
  });

  it('a file changed inside a correctly hashed package: file hash and size', () => {
    const real = { path: 'data/meta.json', bytes: Buffer.from('{"a":1}') };
    const swapped = { path: 'data/meta.json', bytes: Buffer.from('{"a":2}') };
    expect(codeOf(() => verifier.verifyPackage(forge({}, containerOf([swapped]), [real])))).toBe('file-hash');
    const longer = { path: 'data/meta.json', bytes: Buffer.from('{"a":22}') };
    expect(codeOf(() => verifier.verifyPackage(forge({}, containerOf([longer]), [real])))).toBe('file-size');
  });

  it('path traversal and other unsafe paths are refused in the manifest and in the container', () => {
    for (const path of ['data/../../evil.json', '../data/a.json', '/data/a.json', 'data\\a.json', 'data/a/../b.json', 'data//a.json', 'data/a.exe', 'other/a.json', 'data/.json/x']) {
      const entries = [{ path, bytes: Buffer.from('{}') }];
      expect(codeOf(() => verifier.verifyPackage(forge({}, containerOf(entries), entries)))).toBe('path');
    }
    // a container with a file the manifest does not list
    const listed = [{ path: 'data/meta.json', bytes: Buffer.from('{}') }];
    const sneaky = containerOf([...listed, { path: 'data/extra.json', bytes: Buffer.from('{}') }]);
    expect(codeOf(() => verifier.verifyPackage(forge({}, sneaky, listed)))).toBe('path');
    // a listed file that the container lacks
    expect(codeOf(() => verifier.verifyPackage(forge({}, { schemaVersion: 1, files: {} }, listed)))).toBe('missing-file');
    // the same path twice in the manifest
    expect(codeOf(() => verifier.verifyPackage(forge({ files: [...listed, ...listed].map((e) => ({ path: e.path, size: 2, sha256: verifier.sha256(e.bytes) })) }, containerOf(listed), listed)))).toBe('path');
  });

  it('oversize: manifest, package, unpacked size, file size and file count', () => {
    const listed = [{ path: 'data/meta.json', bytes: Buffer.from('{}') }];
    const ok = forge({}, containerOf(listed), listed);
    expect(codeOf(() => verifier.verifyPackage(ok, { limits: { manifestBytes: 10 } }))).toBe('manifest-too-large');
    expect(codeOf(() => verifier.verifyPackage(ok, { limits: { packageBytes: 10 } }))).toBe('package-size');
    expect(codeOf(() => verifier.verifyPackage(ok, { limits: { unpackedBytes: 10 } }))).toBe('gunzip');
    expect(codeOf(() => verifier.verifyPackage(ok, { limits: { fileBytes: 1 } }))).toBe('manifest-shape');
    expect(codeOf(() => verifier.verifyPackage(ok, { limits: { files: 0 } }))).toBe('manifest-shape');
    // the declared size of the package must be the real one
    expect(codeOf(() => verifier.verifyPackage(forge({ packageSize: 1 }, containerOf(listed), listed)))).toBe('package-size');
    // a gzip bomb stays under the unpacked cap (the default is far above this test's data, so lower it)
    const bomb = forge({}, { schemaVersion: 1, files: { 'data/meta.json': 'A'.repeat(5_000_000) } }, listed);
    expect(codeOf(() => verifier.verifyPackage(bomb, { limits: { unpackedBytes: 1_000_000 } }))).toBe('gunzip');
  });

  it('wrong schema: manifest and container', () => {
    const listed = [{ path: 'data/meta.json', bytes: Buffer.from('{}') }];
    expect(codeOf(() => verifier.verifyPackage(forge({ schemaVersion: 2 }, containerOf(listed), listed)))).toBe('schema');
    expect(codeOf(() => verifier.verifyPackage(forge({}, { schemaVersion: 2, files: {} }, listed)))).toBe('schema');
    expect(codeOf(() => verifier.verifyPackage(forge({}, { schemaVersion: 1, files: [] }, listed)))).toBe('container-shape');
    expect(codeOf(() => verifier.verifyPackage(forge({ sequence: -1 }, containerOf(listed), listed)))).toBe('manifest-shape');
    expect(codeOf(() => verifier.verifyPackage(forge({ generatedAt: 'yesterday' }, containerOf(listed), listed)))).toBe('manifest-shape');
    expect(codeOf(() => verifier.verifyPackage(forge({ packageSha256: 'zz' }, containerOf(listed), listed)))).toBe('manifest-shape');
  });

  it('rollback and app version options', () => {
    const built = build();
    expect(codeOf(() => verifier.verifyPackage(input(built), { lastSequence: 5 }))).toBe('sequence');
    expect(codeOf(() => verifier.verifyPackage(input(built), { lastSequence: 4 }))).toBe('no-error');
    expect(codeOf(() => verifier.verifyPackage(input(built), { appVersion: '1.29.9' }))).toBe('app-version');
    expect(codeOf(() => verifier.verifyPackage(input(built), { appVersion: '1.30.0' }))).toBe('no-error');
  });
});

describe('helpers', () => {
  it('isSafePackagePath', () => {
    expect(verifier.isSafePackagePath('data/players.json')).toBe(true);
    expect(verifier.isSafePackagePath('assets/img/sbc/a-b_1.png')).toBe(true);
    expect(verifier.isSafePackagePath('assets/img/card/x.webp')).toBe(true);
    for (const bad of ['', 'data/', '/data/a.json', 'data/../a.json', 'data\\a.json', 'assets/faces/a.png', `data/${'a'.repeat(300)}.json`, 42, null]) {
      expect(verifier.isSafePackagePath(bad)).toBe(false);
    }
  });

  it('appVersionAtLeast compares numerically', () => {
    expect(verifier.appVersionAtLeast('1.30.0', '1.9.0')).toBe(true);
    expect(verifier.appVersionAtLeast('1.9.0', '1.30.0')).toBe(false);
    expect(verifier.appVersionAtLeast('1.30', '1.30.0')).toBe(true);
    expect(verifier.appVersionAtLeast('1.30.0-beta', '1.30.0')).toBe(false);
  });
});
