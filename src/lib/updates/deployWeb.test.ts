import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BRAND } from '../../brand';

interface Loc { resources: string; updates: string; fallbackData: string; fallbackAssets: string }
interface Deploy {
  parseArgs(argv: string[]): { dryRun: boolean; project: string; branch: string; skipBuild: boolean };
  currentVersionDir(updates: string): string | null;
  buildSite(a: { distDir: string; siteDir: string; loc: Loc }): { files: number; data: number; images: number };
  checkSite(dir: string): { files: number };
  findDeployUrl(out: string): string | null;
  REQUIRED_DATA: string[];
}
const deploy = createRequire(import.meta.url)('../../../tools/deploy_web.cjs') as Deploy;

let root: string;
const put = (rel: string, text: string) => {
  const file = join(root, rel);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
};
const loc = (): Loc => ({ resources: join(root, 'res'), updates: join(root, 'upd'), fallbackData: join(root, 'repo-data'), fallbackAssets: join(root, 'repo-assets') });
const build = () => deploy.buildSite({ distDir: join(root, 'dist'), siteDir: join(root, 'site'), loc: loc() });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'deploy-web-'));
  put('dist/index.html', '<html></html>');
  put('dist/sw.js', '//');
  put('dist/manifest.webmanifest', '{}');
  for (const f of deploy.REQUIRED_DATA) put(`res/data/${f}`, 'installed');
  put('res/assets/img/club/1.png', 'installed-club');
  put('res/assets/faces/n1.webp', 'face');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('parseArgs', () => {
  it('reads flags and defaults the project', () => {
    expect(deploy.parseArgs(['--dry-run'])).toMatchObject({ dryRun: true, project: BRAND.pagesProject, branch: 'main' });
    expect(deploy.parseArgs(['--project', 'otra', '--skip-build'])).toMatchObject({ project: 'otra', skipBuild: true });
  });
  it('rejects unknown options and bad project names', () => {
    expect(() => deploy.parseArgs(['--nope'])).toThrow();
    expect(() => deploy.parseArgs(['--project', 'Bad Name'])).toThrow();
    expect(() => deploy.parseArgs(['--project'])).toThrow();
  });
});

describe('currentVersionDir', () => {
  it('follows state.json to the version folder, null when none is active', () => {
    expect(deploy.currentVersionDir(join(root, 'upd'))).toBeNull();
    put('upd/state.json', JSON.stringify({ current: 'v1' }));
    expect(deploy.currentVersionDir(join(root, 'upd'))).toBeNull();
    put('upd/versions/v1/players.json', 'v1');
    expect(deploy.currentVersionDir(join(root, 'upd'))).toBe(join(root, 'upd', 'versions', 'v1'));
    put('upd/state.json', JSON.stringify({ current: '../x' }));
    expect(deploy.currentVersionDir(join(root, 'upd'))).toBeNull();
  });
});

describe('buildSite', () => {
  it('overlays the update on the installed data and images, without faces', () => {
    put('upd/state.json', JSON.stringify({ current: 'v1' }));
    put('upd/versions/v1/players.json', 'updated');
    put('upd/versions/v1/fatal_squads.json', 'squads');
    put('upd/assets/img/card/new.png', 'new-card');
    put('upd/assets/img/club/1.png', 'updated-club');
    const out = build();
    const site = join(root, 'site');
    expect(readFileSync(join(site, 'data/players.json'), 'utf-8')).toBe('updated');
    expect(readFileSync(join(site, 'data/lookups.json'), 'utf-8')).toBe('installed');
    expect(existsSync(join(site, 'data/fatal_squads.json'))).toBe(true);
    expect(readFileSync(join(site, 'assets/img/club/1.png'), 'utf-8')).toBe('updated-club');
    expect(existsSync(join(site, 'assets/img/card/new.png'))).toBe(true);
    expect(existsSync(join(site, 'assets/faces'))).toBe(false);
    expect(existsSync(join(site, '_headers'))).toBe(true);
    expect(out.images).toBe(2);
  });

  it('uses the installed data without an update, and the repo data when nothing is installed', () => {
    build();
    expect(readFileSync(join(root, 'site/data/players.json'), 'utf-8')).toBe('installed');
    rmSync(join(root, 'res'), { recursive: true });
    for (const f of deploy.REQUIRED_DATA) put(`repo-data/${f}`, 'repo');
    build();
    expect(readFileSync(join(root, 'site/data/players.json'), 'utf-8')).toBe('repo');
  });

  it('fails clearly when a required data file is missing', () => {
    rmSync(join(root, 'res/data/ltm.json'));
    expect(() => build()).toThrow(/data\/ltm\.json/);
  });

  it('fails when the web bundle was not built', () => {
    expect(() => deploy.buildSite({ distDir: join(root, 'nope'), siteDir: join(root, 'site'), loc: loc() })).toThrow(/build:web/);
  });
});

describe('checkSite', () => {
  it('rejects files over the 25 MiB Cloudflare Pages limit', () => {
    build();
    writeFileSync(join(root, 'site/data/big.bin'), Buffer.alloc(25 * 1024 * 1024 + 1));
    expect(() => deploy.checkSite(join(root, 'site'))).toThrow(/25 MiB/);
  });
});

describe('findDeployUrl', () => {
  it('takes the last pages.dev URL of the wrangler output', () => {
    const out = 'Uploading...\nDeployment complete! Take a peek over at https://abc123.example.pages.dev\n';
    expect(deploy.findDeployUrl(out)).toBe('https://abc123.example.pages.dev');
    expect(deploy.findDeployUrl('nothing')).toBeNull();
  });
});
