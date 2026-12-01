import { BRAND } from '../brand';
/** The daily update task of the Windows Task Scheduler (created by the installed app, removed on uninstall). */
export const TASK_NAME = `${BRAND.productName} - actualizar datos`;
const DAILY_AT = '20:00:00';
/**
 * The headless run (update + Fatal squads + Best squads + personal squads) takes ~55 min, so the task may run for
 * 4 hours before the Task Scheduler stops it (the first versions allowed only 30 minutes and killed it half-way).
 */
export const EXECUTION_TIME_LIMIT = 'PT4H';

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Task definition: every day at 20:00 local time (Spanish time on this PC, summer time included), run as soon as
 * possible when the PC was off, only while the user is signed in (for the notification), never twice at once.
 */
export function taskXml(command: string, args: string, today: Date): string {
  const start = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}T${DAILY_AT}`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Actualiza los datos de ${xmlEscape(BRAND.productName)} cada día a las 20:00.</Description></RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>${start}</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <ExecutionTimeLimit>${EXECUTION_TIME_LIMIT}</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec><Command>${xmlEscape(command)}</Command><Arguments>${xmlEscape(args)}</Arguments></Exec>
  </Actions>
</Task>
`;
}

/** ISO 8601 duration (P[nD][T[nH][nM][nS]]) in seconds, or null when it cannot be read. */
function durationSeconds(text: string): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text.trim());
  if (!m || text.trim() === 'P' || text.trim().endsWith('T')) return null;
  const [d, h, min, sec] = [1, 2, 3, 4].map((i) => Number(m[i] ?? 0));
  return d * 86_400 + h * 3600 + min * 60 + sec;
}

/**
 * True when an existing task (its XML, from `schtasks /Query /XML`) limits the run to less time than the current
 * definition allows, so it has to be created again. No limit (PT0S), a longer one, or an XML that cannot be read: left alone.
 */
export function isTaskOutdated(xml: string): boolean {
  const found = /<ExecutionTimeLimit>([^<]*)<\/ExecutionTimeLimit>/.exec(xml);
  const seconds = found ? durationSeconds(found[1]) : null;
  const wanted = durationSeconds(EXECUTION_TIME_LIMIT) as number;
  return seconds !== null && seconds > 0 && seconds < wanted;
}

/** True when the task itself (its Settings, not its trigger) was disabled in the Task Scheduler. */
export const isTaskDisabled = (xml: string): boolean => /<Settings>[\s\S]*?<Enabled>\s*false\s*<\/Enabled>[\s\S]*?<\/Settings>/i.test(xml);
