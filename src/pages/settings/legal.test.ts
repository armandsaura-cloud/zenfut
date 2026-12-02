import { describe, expect, it } from 'vitest';
import { gameCreditText } from './legal';

describe('credit to the game the cards come from', () => {
  it('names the game from the private brand file and keeps the app independent', () => {
    const text = gameCreditText('  Some Game ');
    expect(text).toContain('proceden de Some Game');
    expect(text).toContain('sin estar afiliado');
  });

  it('shows nothing when the build has no game name (example brand, public builds)', () => {
    expect(gameCreditText(undefined)).toBeNull();
    expect(gameCreditText('   ')).toBeNull();
  });
});
