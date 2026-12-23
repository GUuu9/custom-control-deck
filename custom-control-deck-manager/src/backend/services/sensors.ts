import { execFile } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import type { Metric, Readings } from '../../shared/status.ts';

const run = promisify(execFile);
async function output(file: string, ...args: string[]) {
  const result = await run(file, args, { timeout: 4000, windowsHide: true, maxBuffer: 2**21 });
  return result.stdout;
}

export function networkTotals(text: string) {
  let down = 0, up = 0;
  const interfaces: string[] = [];
  for (const line of text.split('\n')) {
    const fields = line.trim().split(/\s+/);
    if (!/^en\d+$/.test(fields[0]) || !fields[2]?.startsWith('<Link#')) continue;
    interfaces.push(fields[0]);
    down += Number(fields.at(-5));
    up += Number(fields.at(-2));
  }
  if (!interfaces.length || !Number.isFinite(down+up)) return;
  return { down, up, interfaces: interfaces.join(','), time: performance.now() };
}

async function windows(items: Metric[], result: Readings) {
  const script = ["$ErrorActionPreference='SilentlyContinue'; $r=@{}"];
  if (items.includes('battery')) script.push(
    '$b=Get-CimInstance Win32_Battery | Select-Object -First 1',
    'if($null -ne $b.EstimatedChargeRemaining){$r.battery=$b.EstimatedChargeRemaining; $r.charging=$b.BatteryStatus -in 6,7,8,9}');
  if (items.includes('down') || items.includes('up')) script.push(
    '$n=Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface',
    'if($n){$r.down=($n|Measure-Object BytesReceivedPersec -Sum).Sum; $r.up=($n|Measure-Object BytesSentPersec -Sum).Sum}');
  if (items.includes('gpu')) script.push(
    '$g=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object Name -like "*engtype_3D"',
    'if($g){$r.gpu=($g|Measure-Object UtilizationPercentage -Sum).Sum}');
  if (items.includes('temperature')) script.push(
    '$t=Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor | Where-Object {$_.SensorType -eq "Temperature" -and $_.Name -eq "CPU Package"} | Select-Object -First 1',
    'if($t){$r.temperature=$t.Value}');
  if (script.length === 1) return;
  script.push('$r | ConvertTo-Json -Compress');
  const values = JSON.parse(await output('powershell.exe','-NoProfile','-NonInteractive','-Command',script.join('; ')));
  for (const key of items) if (Number.isFinite(values[key])) result[key] = values[key];
  result.charging = values.charging === true;
}

export async function sensors(items: Metric[], previous?: ReturnType<typeof networkTotals>) {
  const data: Readings = {};
  let totals: ReturnType<typeof networkTotals>;
  const jobs: Promise<void>[] = [];
  if (items.includes('disk')) jobs.push(statfs(homedir()).then(s => {
    if (s.blocks) data.disk = 100*(1-s.bfree/s.blocks);
  }));
  if (process.platform === 'win32') jobs.push(windows(items, data));
  if (process.platform === 'darwin') {
    if (items.includes('battery')) jobs.push(output('/usr/bin/pmset','-g','batt').then(text => {
      const match = text.match(/(\d+)%;\s*([^;]+)/);
      if (match) { data.battery = Number(match[1]); data.charging = match[2] === 'charging'; }
    }));
    if (items.includes('down') || items.includes('up')) jobs.push(output('/usr/sbin/netstat','-ibn').then(text => {
      totals = networkTotals(text);
      if (!totals || !previous || totals.interfaces !== previous.interfaces) return;
      const elapsed = (totals.time-previous.time)/1000;
      if (elapsed > 0) {
        data.down = (totals.down-previous.down)/elapsed;
        data.up = (totals.up-previous.up)/elapsed;
      }
    }));
    if (items.includes('gpu')) jobs.push(output('/usr/sbin/ioreg','-r','-c','IOAccelerator','-d','1').then(text => {
      const match = text.match(/"Device Utilization %"\s*=\s*(\d+)/);
      if (match) data.gpu = Number(match[1]);
    }));
    if (items.includes('temperature')) jobs.push(output(process.arch === 'arm64'
      ? '/opt/homebrew/bin/osx-cpu-temp' : '/usr/local/bin/osx-cpu-temp').then(text => {
      const value = parseFloat(text);
      if (value > 0) data.temperature = value;
    }));
  }
  // A missing sensor must not discard successful samples from the other providers.
  await Promise.allSettled(jobs);
  return { data, totals };
}
