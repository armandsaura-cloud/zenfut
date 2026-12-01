import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Built { manifestBytes: Buffer; signature: string; packageGz: Buffer }
interface Want { lastSequence: number | null; baseBundle: string }
interface Source {
  fetchPackage(want: Want): Promise<{ manifest: Record<string, unknown>; files: Map<string, Buffer> } | null>;
  latestTag(): Promise<string | null>;
}
type FetchImpl = (url: string, init: { redirect?: string; headers?: Record<string, string> }) => Promise<Response>;
const require = createRequire(import.meta.url);
const { createPackageSource, PUBLIC_KEY_PEM, PACKAGE_REPO } = require('../../../electron/packageSource.cjs') as {
  createPackageSource(o: { fetchImpl: FetchImpl; userAgent: string; appVersion: string; repo?: string; publicKeyPem?: string; retry?: object }): Source;
  PUBLIC_KEY_PEM: string; PACKAGE_REPO: string;
};
const { buildPackage } = require('../../../tools/daily/lib/packageBuild.cjs') as {
  buildPackage(o: { files: Map<string, Buffer>; sequence: number; versionName: string; baseBundle: string; minAppVersion: string; privateKeyPem: string; generatedAt?: string }): Built;
};

const pair = generateKeyPairSync('ed25519');
const other = generateKeyPairSync('ed25519');
const pem = (k: { export(o: object): string | Buffer }, type: string) => k.export({ type, format: 'pem' }) as string;
const publicKeyPem = pem(pair.publicKey, 'spki');
const BASE = '2026-11-27T22:10:24';
const TAG = 'datos-20261201-1920';
const REPO = 'owner/repo';

const files = new Map<string, Buffer>([['data/meta.json', Buffer.from('{"season":27}')], ['data/runner_state.json', Buffer.from('{}')]]);
const build = (o: { sequence?: number; key?: string; minAppVersion?: string; baseBundle?: string } = {}) => buildPackage({
  files, sequence: o.sequence ?? 3, versionName: 'v2026-12-01T19-00-05-737Z', baseBundle: o.baseBundle ?? BASE, minAppVersion: o.minAppVersion ?? '1.30.0',
  privateKeyPem: o.key ?? pem(pair.privateKey, 'pkcs8'), generatedAt: '2026-12-01T19:20:00.000Z',
});

/** A fake GitHub: the releases API and the three release assets; `finalUrl` overrides where a download ends up. */
function github(pkg: Built | null, opts: { finalUrl?: (url: string) => string; status?: number } = {}) {
  const requested: string[] = [];
  const fetchImpl: FetchImpl = async (url) => {
    requested.push(url);
    let body: Buffer | string | null = null;
    if (url === `https://api.github.com/repos/${REPO}/releases/latest`) body = pkg ? JSON.stringify({ tag_name: TAG }) : null;
    else if (pkg && url === `https://github.com/${REPO}/releases/download/${TAG}/manifest.json`) body = pkg.manifestBytes;
    else if (pkg && url === `https://github.com/${REPO}/releases/download/${TAG}/manifest.sig`) body = pkg.signature;
    else if (pkg && url === `https://github.com/${REPO}/releases/download/${TAG}/package.json.gz`) body = pkg.packageGz;
    const res = body === null ? new Response('not found', { status: 404 }) : new Response(body, { status: opts.status ?? 200 });
    Object.defineProperty(res, 'url', { value: opts.finalUrl ? opts.finalUrl(url) : url });
    return res;
  };
  const source = createPackageSource({ fetchImpl, userAgent: 'test', appVersion: '1.30.0', repo: REPO, publicKeyPem, retry: { attempts: 1, sleep: async () => undefined } });
  return { source, requested };
}

describe('GitHub data package download', () => {
  it('downloads the newest release and returns it only after the signature checks out', async () => {
    const { source } = github(build());
    const pkg = await source.fetchPackage({ lastSequence: 2, baseBundle: BASE });
    expect(pkg?.manifest).toEqual({ sequence: 3, generatedAt: '2026-12-01T19:20:00.000Z', baseBundle: BASE, versionName: 'v2026-12-01T19-00-05-737Z' });
    expect([...(pkg?.files.keys() ?? [])].sort()).toEqual(['data/meta.json', 'data/runner_state.json']);
  });

  it('does not download the package itself when it is not newer, or is for other installed data', async () => {
    for (const want of [{ lastSequence: 3, baseBundle: BASE }, { lastSequence: null, baseBundle: '2020-01-01T00:00:00' }]) {
      const { source, requested } = github(build());
      expect(await source.fetchPackage(want)).toBeNull();
      expect(requested.some((u) => u.endsWith('package.json.gz'))).toBe(false);
    }
  });

  it('refuses a package signed with another key, or one that needs a newer app', async () => {
    await expect(github(build({ key: pem(other.privateKey, 'pkcs8') })).source.fetchPackage({ lastSequence: null, baseBundle: BASE })).rejects.toMatchObject({ code: 'signature' });
    await expect(github(build({ minAppVersion: '9.0.0' })).source.fetchPackage({ lastSequence: null, baseBundle: BASE })).rejects.toMatchObject({ code: 'app-version' });
  });

  it('refuses a download that ends up outside GitHub', async () => {
    const { source } = github(build(), { finalUrl: (url) => (url.endsWith('.gz') ? 'https://evil.example/p.gz' : url) });
    await expect(source.fetchPackage({ lastSequence: null, baseBundle: BASE })).rejects.toThrow(/no permitido/);
  });

  it('no release yet is not an error; a server error is', async () => {
    expect(await github(null).source.fetchPackage({ lastSequence: null, baseBundle: BASE })).toBeNull();
    await expect(github(build(), { status: 500 }).source.fetchPackage({ lastSequence: null, baseBundle: BASE })).rejects.toThrow();
  });

  it('embeds the public key of the repository and only talks to its own repository', () => {
    expect(PUBLIC_KEY_PEM.trim()).toBe(readFileSync(resolve(__dirname, '../../../keys/package-ed25519.pub.pem'), 'utf-8').replace(/\r\n/g, '\n').trim());
    expect(PACKAGE_REPO).toMatch(/^[\w.-]+\/[\w.-]+$/);
    expect(() => createPackageSource({ fetchImpl: async () => new Response(''), userAgent: 't', appVersion: '1', repo: '../x' })).toThrow();
  });
});
