import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

type Handler = (event: unknown, ...args: unknown[]) => unknown;
interface Guard {
  isAppUrl(u: unknown): boolean;
  isTrustedSender(e: unknown): boolean;
  isPermissionAllowed(permission: string, url: string): boolean;
}
interface Mod {
  createUrlGuard(o: { indexFile: string; devUrl?: string; platform?: string }): Guard;
  guardIpc(ipcMain: unknown, trusted: (e: unknown) => boolean, onRefused?: (c: string) => void): { handle(c: string, h: Handler): void; on(c: string, h: Handler): void };
}
const { createUrlGuard, guardIpc } = createRequire(import.meta.url)('../../../electron/ipcGuard.cjs') as Mod;

const indexFile = join(process.cwd(), 'dist', 'index.html');
const indexUrl = pathToFileURL(indexFile).href;
const frame = (url: string, parent: unknown = null) => ({ senderFrame: { url, parent } });

describe('trusted senders (production)', () => {
  const g = createUrlGuard({ indexFile });

  it('accepts only the app index, ignoring query and hash', () => {
    expect(g.isTrustedSender(frame(indexUrl))).toBe(true);
    expect(g.isTrustedSender(frame(`${indexUrl}#/jugadores`))).toBe(true);
    expect(g.isTrustedSender(frame(`${indexUrl}?x=1`))).toBe(true);
  });

  it('refuses other files, other schemes, the dev server and malformed or missing frames', () => {
    const other = pathToFileURL(join(process.cwd(), 'dist', 'evil.html')).href;
    for (const url of [other, 'file:///C:/Windows/win.ini', 'http://localhost:5173/', 'https://example.com/', 'zenfut://data/x', 'about:blank', '', 'nonsense']) {
      expect(g.isTrustedSender(frame(url)), url).toBe(false);
    }
    expect(g.isTrustedSender({})).toBe(false);
    expect(g.isTrustedSender(null)).toBe(false);
    expect(g.isTrustedSender({ senderFrame: null })).toBe(false);
    expect(g.isTrustedSender(frame(indexUrl, { url: indexUrl }))).toBe(false); // a sub-frame
  });

  it('compares the Windows path without case', () => {
    const win = createUrlGuard({ indexFile: 'C:/Apps/Zen/dist/index.html', platform: 'win32' });
    expect(win.isAppUrl('file:///c:/apps/zen/dist/index.html')).toBe(true);
    expect(win.isAppUrl('file:///c:/apps/zen/dist/other.html')).toBe(false);
  });
});

describe('trusted senders (development)', () => {
  const g = createUrlGuard({ indexFile, devUrl: 'http://localhost:5173' });

  it('accepts the dev server origin and not look-alikes (startsWith was fooled by these)', () => {
    expect(g.isTrustedSender(frame('http://localhost:5173/'))).toBe(true);
    expect(g.isTrustedSender(frame('http://localhost:5173/src/main.tsx?t=1'))).toBe(true);
    for (const url of ['http://localhost:51730/', 'http://localhost:5173.evil.test/', 'http://localhost:5173@evil.test/', 'https://localhost:5173/', 'http://localhost:5174/', indexUrl]) {
      expect(g.isAppUrl(url), url).toBe(false);
    }
  });
});

describe('browser permissions', () => {
  it('only the clipboard write for the app page', () => {
    const g = createUrlGuard({ indexFile });
    expect(g.isPermissionAllowed('clipboard-sanitized-write', indexUrl)).toBe(true);
    expect(g.isPermissionAllowed('clipboard-sanitized-write', 'https://example.com/')).toBe(false);
    for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'openExternal', 'fullscreen', 'midi']) expect(g.isPermissionAllowed(p, indexUrl)).toBe(false);
  });
});

describe('guardIpc', () => {
  const fake = () => {
    const handlers = new Map<string, Handler>();
    return { handlers, handle: (c: string, h: Handler) => handlers.set(c, h), on: (c: string, h: Handler) => handlers.set(`on:${c}`, h) };
  };

  it('runs the handler for a trusted sender and passes the arguments', async () => {
    const ipcMain = fake();
    const guarded = guardIpc(ipcMain, () => true);
    guarded.handle('a', (_e, x) => `got ${x}`);
    expect(await ipcMain.handlers.get('a')?.({}, 5)).toBe('got 5');
  });

  it('rejects handle() and ignores on() for an untrusted sender, never running the handler', () => {
    const ipcMain = fake();
    const refused: string[] = [];
    const guarded = guardIpc(ipcMain, () => false, (c) => refused.push(c));
    let ran = 0;
    guarded.handle('h', () => { ran += 1; });
    guarded.on('o', () => { ran += 1; });
    expect(() => ipcMain.handlers.get('h')?.({})).toThrow(/no autorizado/);
    expect(ipcMain.handlers.get('on:o')?.({})).toBeUndefined();
    expect(ran).toBe(0);
    expect(refused).toEqual(['h', 'o']);
  });
});
