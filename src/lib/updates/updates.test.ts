import { describe, expect, it } from 'vitest';
import type { RunResult } from '../../updater/runner';
import { fatalSquadsArrived, footerText, formatWhen, needsReload, resultText, sbcSolutionsArrived, type UpdateStatus } from './updates';

const status = (over: Partial<UpdateStatus>): UpdateStatus => ({
  current: null, previous: null, baseBundle: 'b', configId: null, gameVersionSeen: null, standardSeen: null, fatalSeen: null, objectivesSeen: null, sourcesSeen: null, fatalSquadsVersion: null, packageSequence: null,
  lastCheck: null, lastResult: null, lastUpdate: null, active: false, ...over,
});
const result = (over: Partial<RunResult>): RunResult => ({ status: 'unchanged', summary: 'Sin novedades', warnings: [], errors: [], changes: null, ...over });

describe('update status texts', () => {
  it('day and time in short Spanish form', () => {
    expect(formatWhen('2026-10-25T19:03:00Z')).toMatch(/^\d\d\/\d\d \d\d:\d\d$/);
  });

  it('the sidebar says when the data was last updated, or that it is the installed data', () => {
    expect(footerText(null)).toBe('Datos ZENFUT');
    expect(footerText(status({}))).toBe('Datos ZENFUT · los de la instalación');
    const updated = footerText(status({ active: true, current: 'v1', lastUpdate: { at: '2026-10-25T19:03:00Z', summary: 'x' } }));
    expect(updated).toMatch(/^Datos ZENFUT · actualizados el \d\d\/\d\d \d\d:\d\d$/);
  });

  it('the result of "Buscar novedades"', () => {
    expect(resultText(result({ status: 'updated', summary: '3 cartas nuevas' }))).toBe('Novedades: 3 cartas nuevas.');
    expect(resultText(result({}))).toBe('Sin novedades: tienes los datos al día.');
    expect(resultText(result({ status: 'failed', errors: ['No se pudo conectar.'] }))).toBe('No se pudo conectar.');
  });

  it('offers to reload when the data in use changed after the app loaded it', () => {
    const installed = status({});
    const v1 = status({ active: true, current: 'v1' });
    expect(needsReload(installed, v1)).toBe(true);
    expect(needsReload(v1, status({ active: true, current: 'v2' }))).toBe(true);
    expect(needsReload(v1, installed)).toBe(true);
    expect(needsReload(v1, v1)).toBe(false);
    expect(needsReload(null, v1)).toBe(false);
  });

  it('tells when the Fatal squads of the data already loaded have just been computed (no reload: they are fetched)', () => {
    const pending = status({ active: true, current: 'v1', fatalPending: true });
    const ready = status({ active: true, current: 'v1', fatalPending: false });
    expect(fatalSquadsArrived(pending, ready)).toBe(true);
    expect(fatalSquadsArrived(ready, ready)).toBe(false);
    expect(fatalSquadsArrived(pending, pending)).toBe(false);
    // Another version arrived meanwhile: that is a reload, not just the squads.
    expect(fatalSquadsArrived(pending, status({ active: true, current: 'v2', fatalPending: false }))).toBe(false);
    expect(fatalSquadsArrived(null, ready)).toBe(false);
  });

  it('tells when the SBC solutions of the data already loaded were completed in the background (fetched, no reload)', () => {
    const v1 = status({ active: true, current: 'v1' });
    expect(sbcSolutionsArrived(v1, { result: null, status: v1, sbcSolutions: true })).toBe(true);
    expect(sbcSolutionsArrived(null, { result: null, status: v1, sbcSolutions: true })).toBe(true);
    expect(sbcSolutionsArrived(v1, { result: null, status: v1 })).toBe(false);
    // They belong to another version than the loaded one: the page offers a reload instead.
    expect(sbcSolutionsArrived(v1, { result: null, status: status({ active: true, current: 'v2' }), sbcSolutions: true })).toBe(false);
  });
});
