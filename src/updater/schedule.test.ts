import { describe, expect, it } from 'vitest';
import { CHECK_TIMES_UTC, EXECUTION_TIME_LIMIT, isTaskDisabled, isTaskOutdated, TASK_NAME, taskXml } from './schedule';
import { BRAND } from '../brand';

describe('daily task (Windows Task Scheduler)', () => {
  const xml = taskXml(`C:\\Program Files\\${BRAND.productName} & co\\${BRAND.productName}.exe`, '--update', new Date(2026, 9, 25, 9, 30));

  it('runs every day 2 h after each GitHub job run (21:30 and 09:00 UTC), starting today', () => {
    expect(CHECK_TIMES_UTC).toEqual(['21:30', '09:00']);
    expect(xml).toContain('<StartBoundary>2026-10-25T21:30:00Z</StartBoundary>');
    expect(xml).toContain('<StartBoundary>2026-10-25T09:00:00Z</StartBoundary>');
    expect(xml.split('<DaysInterval>1</DaysInterval>')).toHaveLength(3);
  });

  it('runs as soon as possible when the PC was off, also on battery, never twice at once', () => {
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

  it('a task of the versions before the GitHub packages (one run at 20:00 local time) is outdated', () => {
    const old = taskXml('app.exe', '--update', new Date(2026, 9, 25)).replace(/<Triggers>[\s\S]*<\/Triggers>/,
      '<Triggers><CalendarTrigger><StartBoundary>2026-10-25T20:00:00</StartBoundary></CalendarTrigger></Triggers>');
    expect(isTaskOutdated(old)).toBe(true);
    const oneOfTwo = taskXml('app.exe', '--update', new Date(2026, 9, 25)).replace('T09:00:00Z', 'T10:00:00Z');
    expect(isTaskOutdated(oneOfTwo)).toBe(true);
  });

  it('the current task is recognised however Windows writes its UTC start back (Z or an offset)', () => {
    const withOffsets = taskXml('app.exe', '--update', new Date(2026, 9, 25))
      .replace('T21:30:00Z', 'T22:30:00+01:00').replace('T09:00:00Z', 'T11:00:00+02:00');
    expect(isTaskOutdated(withOffsets)).toBe(false);
  });

  it('reads whether the task itself was disabled in the Task Scheduler (its trigger flag does not count)', () => {
    const xml = taskXml('app.exe', '--update', new Date());
    expect(isTaskDisabled(xml)).toBe(false);
    expect(isTaskDisabled(xml.replace(/<Enabled>true<\/Enabled>(\s*<\/Settings>)/, '<Enabled>false</Enabled>$1'))).toBe(true);
  });
});
