import { describe, expect, it } from 'vitest';
import { EXECUTION_TIME_LIMIT, isTaskDisabled, isTaskOutdated, TASK_NAME, taskXml } from './schedule';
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

describe('execution time limit', () => {
  const withLimit = (limit: string) => taskXml('app.exe', '--update', new Date(2026, 9, 25)).replace(/<ExecutionTimeLimit>.*<\/ExecutionTimeLimit>/, limit ? `<ExecutionTimeLimit>${limit}</ExecutionTimeLimit>` : '');

  it('lets the whole headless run (update + Fatal + Best + personal squads, ~55 min) finish: 4 hours', () => {
    expect(EXECUTION_TIME_LIMIT).toBe('PT4H');
    expect(taskXml('app.exe', '--update', new Date())).toContain('<ExecutionTimeLimit>PT4H</ExecutionTimeLimit>');
  });

  it('a task created with the old 30 minute limit (or any shorter one) is outdated', () => {
    expect(isTaskOutdated(withLimit('PT30M'))).toBe(true);
    expect(isTaskOutdated(withLimit('PT3H59M59S'))).toBe(true);
    expect(isTaskOutdated(withLimit('P0DT1H'))).toBe(true);
  });

  it('a task with the current, a longer or no limit (PT0S) is left alone, and so is unreadable XML', () => {
    expect(isTaskOutdated(taskXml('app.exe', '--update', new Date()))).toBe(false);
    expect(isTaskOutdated(withLimit('PT12H'))).toBe(false);
    expect(isTaskOutdated(withLimit('P1D'))).toBe(false);
    expect(isTaskOutdated(withLimit('PT0S'))).toBe(false);
    expect(isTaskOutdated(withLimit(''))).toBe(false);
    expect(isTaskOutdated('not xml')).toBe(false);
    expect(isTaskOutdated(withLimit('soon'))).toBe(false);
  });

  it('reads whether the task itself was disabled in the Task Scheduler (its trigger flag does not count)', () => {
    const xml = taskXml('app.exe', '--update', new Date());
    expect(isTaskDisabled(xml)).toBe(false);
    expect(isTaskDisabled(xml.replace(/<Enabled>true<\/Enabled>(\s*<\/Settings>)/, '<Enabled>false</Enabled>$1'))).toBe(true);
  });
});
