import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

interface Deps { app: { isPackaged: boolean; exit: (code: number) => void }; dialog: { showErrorBox: (t: string, c: string) => void }; brand: { isExample: boolean } }
const { blockExampleBrandWhenPackaged, MISSING_BRAND_MESSAGE } = createRequire(import.meta.url)('../../../electron/brandGuard.cjs') as {
  blockExampleBrandWhenPackaged(d: Deps): boolean;
  MISSING_BRAND_MESSAGE: string;
};

const deps = (isPackaged: boolean, isExample: boolean) => ({
  app: { isPackaged, exit: vi.fn() },
  dialog: { showErrorBox: vi.fn() },
  brand: { isExample },
});

describe('example brand guard of the packaged app', () => {
  it('shows the error and exits with code 1 when packaged with the example brand', () => {
    const d = deps(true, true);
    expect(blockExampleBrandWhenPackaged(d)).toBe(true);
    expect(d.dialog.showErrorBox).toHaveBeenCalledWith('ZENFUT', MISSING_BRAND_MESSAGE);
    expect(d.app.exit).toHaveBeenCalledWith(1);
  });

  it('lets a dev run keep the example brand', () => {
    const d = deps(false, true);
    expect(blockExampleBrandWhenPackaged(d)).toBe(false);
    expect(d.dialog.showErrorBox).not.toHaveBeenCalled();
    expect(d.app.exit).not.toHaveBeenCalled();
  });

  it('lets a packaged app with the real brand start', () => {
    const d = deps(true, false);
    expect(blockExampleBrandWhenPackaged(d)).toBe(false);
    expect(d.app.exit).not.toHaveBeenCalled();
  });
});
