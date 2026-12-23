import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';

const run = promisify(execFile);
const options = { timeout: 12000, windowsHide: true };
type Wireless = 'wifi' | 'bluetooth';

export function wifiDevice(ports: string) {
  return /Hardware Port: (?:Wi-Fi|AirPort)\r?\nDevice: (en\d+)\b/.exec(ports)?.[1];
}

async function macWifi() {
  const network = async (...args: string[]) =>
    (await run('/usr/sbin/networksetup', args, options)).stdout.trim();
  const device = wifiDevice(await network('-listallhardwareports'));
  if (!device) return 'unavailable';
  const state = async () => /: (on|off)$/i.exec(await network('-getairportpower', device))?.[1].toLowerCase();
  const current = await state();
  if (!current) return 'unavailable';
  const next = current === 'on' ? 'off' : 'on';
  await network('-setairportpower', device, next);
  for (let i = 0; i < 12; i++) {
    if (await state() === next) return next;
    await wait(200);
  }
  return 'failed';
}

// macOS has no public Bluetooth power setter. Check the private API and verify the change.
const macBluetooth = `
  ObjC.import('IOBluetooth');
  ObjC.bindFunction('IOBluetoothPreferenceGetControllerPowerState', ['int', []]);
  ObjC.bindFunction('IOBluetoothPreferenceSetControllerPowerState', ['void', ['int']]);
  function toggle() {
    const current = $.IOBluetoothPreferenceGetControllerPowerState();
    if (current !== 0 && current !== 1) return 'unavailable';
    const next = 1 - current;
    $.IOBluetoothPreferenceSetControllerPowerState(next);
    for (let i = 0; i < 20; i++) {
      delay(0.2);
      if ($.IOBluetoothPreferenceGetControllerPowerState() === next) return next ? 'on' : 'off';
    }
    return 'failed';
  }
  toggle();`;

export function windowsWireless(name: Wireless) {
  return `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime]
    $null = [Windows.Devices.Radios.RadioAccessStatus,Windows.System.Devices,ContentType=WindowsRuntime]
    $null = [Windows.Devices.Radios.RadioState,Windows.System.Devices,ContentType=WindowsRuntime]
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
      $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1'
    } | Select-Object -First 1
    function Resolve-RadioTask($operation, [type]$resultType) {
      $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
      $task.GetAwaiter().GetResult()
    }
    $access = Resolve-RadioTask ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])
    if ($access -ne 'Allowed') { return 'denied' }
    $radios = Resolve-RadioTask ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
    $radio = $radios | Where-Object { $_.Kind -eq '${name === 'wifi' ? 'WiFi' : 'Bluetooth'}' -and $_.State -in 'On','Off' } | Select-Object -First 1
    if (!$radio) { return 'unavailable' }
    $next = if ($radio.State -eq 'On') { 'Off' } else { 'On' }
    $result = Resolve-RadioTask ($radio.SetStateAsync([Windows.Devices.Radios.RadioState]$next)) ([Windows.Devices.Radios.RadioAccessStatus])
    if ($result -ne 'Allowed') { return 'denied' }
    for ($i = 0; $i -lt 20; $i++) {
      if ($radio.State -eq $next) { return $next.ToLowerInvariant() }
      Start-Sleep -Milliseconds 200
    }
    return 'failed'`;
}

export async function toggleWireless(name: Wireless) {
  try {
    let result: string;
    if (process.platform === 'darwin') {
      result = name === 'wifi' ? await macWifi() :
        (await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', macBluetooth], options)).stdout.trim();
    } else if (process.platform === 'win32') {
      const exe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      result = (await run(exe, ['-NoProfile', '-NonInteractive', '-Command', windowsWireless(name)], options)).stdout.trim();
    } else return 'wirelessUnavailable';
    if (result === 'on' || result === 'off') return name + (result === 'on' ? 'On' : 'Off');
    if (result === 'unavailable') return 'wirelessUnavailable';
    if (result === 'denied') return 'wirelessDenied';
  } catch { /* Avoid returning native command output to the renderer. */ }
  return 'wirelessFailed';
}
