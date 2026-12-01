import { describe, expect, it } from 'vitest';
import { TASK_NAME, taskXml } from './schedule';
import { BRAND } from '../brand';

describe('daily task (Windows Task Scheduler)', () => {
  const xml = taskXml(`C:\\Program Files\\${BRAND.productName} & co\\${BRAND.productName}.exe`, '--update', new Date(2026, 9, 25, 9, 30));

  it('runs every day at 20:00 local time (Spanish time on this PC), starting today', () => {
    expect(xml).toContain('<StartBoundary>2026-10-25T20:00:00</StartBoundary>');
    expect(xml).toContain('<DaysInterval>1</DaysInterval>');
  });

  it('runs as soon as possible when the PC was off at 20:00, also on battery, never twice at once', () => {
    expect(xml).toContain('<StartWhenAvailable>true</StartWhenAvailable>');
    expect(xml).toContain('<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>');
    expect(xml).toContain('<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>');
  });

  it('starts the installed app in update mode (paths escaped for XML)', () => {
    expect(xml).toContain(`<Command>C:\\Program Files\\${BRAND.productName} &amp; co\\${BRAND.productName}.exe</Command>`);
    expect(xml).toContain('<Arguments>--update</Arguments>');
    expect(TASK_NAME).toBe(`${BRAND.productName} - actualizar datos`);
  });
});
