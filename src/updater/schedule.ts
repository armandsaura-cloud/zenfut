import { BRAND } from '../brand';
/** The daily update task of the Windows Task Scheduler (created by the installed app, removed on uninstall). */
export const TASK_NAME = `${BRAND.productName} - actualizar datos`;
const DAILY_AT = '20:00:00';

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
    <ExecutionTimeLimit>PT30M</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec><Command>${xmlEscape(command)}</Command><Arguments>${xmlEscape(args)}</Arguments></Exec>
  </Actions>
</Task>
`;
}
