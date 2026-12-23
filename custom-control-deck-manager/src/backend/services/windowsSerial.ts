import { t } from '../../shared/language.ts';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

// One line per exchange, including empty polls. No user data is evaluated as script.
const script = `
  $ErrorActionPreference='Stop'
  $name = $env:CUSTOM_CONTROL_DECK_COM
  $port = [IO.Ports.SerialPort]::new($name,115200)
  $port.WriteTimeout = 2000
  $port.ReadTimeout = 1000
  try {
    try { $port.Open() } catch {
      $cause = $_.Exception.GetBaseException()
      if ($cause -is [UnauthorizedAccessException]) { $result = 'denied' }
      elseif ([IO.Ports.SerialPort]::GetPortNames() -notcontains $name) { $result = 'missing' }
      else { $result = 'io-' + $cause.HResult.ToString('X8') }
      try {
        $device = Get-CimInstance Win32_PnPEntity -Filter "Name LIKE '%($name)'" | Select-Object -First 1
        if ($device.Name -match 'CH340') {
          $driver = Get-CimInstance Win32_PnPSignedDriver -Filter "DeviceClass='PORTS'" |
            Where-Object DeviceID -eq $device.DeviceID | Select-Object -First 1
          $result += ' CH340 ' + $driver.DriverVersion
        }
      } catch {}
      [Console]::WriteLine($result)
      return
    }
    [Console]::WriteLine('opened')
    $buffer = [byte[]]::new(4096)
    while ($null -ne ($line = [Console]::ReadLine())) {
      if ($line.Length) {
        $bytes = [Convert]::FromBase64String($line)
        $port.Write($bytes,0,$bytes.Length)
      }
      $count = [Math]::Min($port.BytesToRead,$buffer.Length)
      if ($count) { $count = $port.Read($buffer,0,$count) }
      [Console]::WriteLine([Convert]::ToBase64String($buffer,0,$count))
    }
  } finally { $port.Dispose() }`;

export function portDiagnostic(name: string, response: string) {
  const [result, chip, version] = response.split(' ');
  if (chip === 'CH340' && /^\d+(?:\.\d+){1,3}$/.test(version)) name += ' · CH340 ' + version;
  if (result === 'denied') return name + t(" · Windows denied access. Check port usage and permissions.");
  if (result === 'missing') return name + t(" · Port not found. Check the COM number.");
  if (/^io-[0-9A-F]{8}$/.test(result)) return name + t(" · Windows serial configuration failed (") + result.slice(3) + t("). Check driver compatibility.");
  return name + t(" · Windows serial failed to start.");
}

export function serialBatch(input: unknown) {
  if (!Array.isArray(input) || input.length > 1024 ||
      !input.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) throw Error('Invalid bytes');
  const data = Buffer.from(input);
  for (let pos = 0; pos < data.length;) {
    const size = data[pos + 2];
    if (data[pos] !== 0xaa || data[pos+1] !== 0x55 || !size || size > 20 ||
        pos + size + 4 > data.length || ![1,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20].includes(data[pos+3])) throw Error('Invalid frame');
    let sum = size;
    for (let i = 0; i < size; i++) sum ^= data[pos+3+i];
    if (sum !== data[pos+3+size]) throw Error('Invalid checksum');
    pos += size + 4;
  }
  return data.toString('base64');
}

export class WindowsSerial {
  private child?: ChildProcessWithoutNullStreams;
  private reply?: (value?: string) => void;

  async open(name?: string) {
    if (process.platform !== 'win32' || !name || !/^COM[1-9][0-9]{0,4}$/i.test(name)) return null;
    if (this.child) throw Error('Port busy');
    const path = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = this.child = spawn(path, ['-NoProfile','-NonInteractive','-Command',script], {
      env: { ...process.env, CUSTOM_CONTROL_DECK_COM: name }, windowsHide: true,
    });
    const lost = () => { if (this.child === child) this.close(); };
    child.once('error', lost);
    child.once('close', lost);
    child.stdin.on('error', lost);
    child.stderr.resume();
    createInterface({ input: child.stdout }).on('line', line => {
      if (this.child === child) this.reply?.(line);
    });
    const result = await this.request();
    if (result === 'opened') return true;
    if (this.child === child) this.close();
    return portDiagnostic(name, result);
  }

  async exchange(input: unknown) {
    const data = await this.request(serialBatch(input));
    return Array.from(Buffer.from(data, 'base64'));
  }

  private request(line?: string) {
    const child = this.child;
    if (!child || this.reply) throw Error('Port unavailable');
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => this.close(), line === undefined ? 8000 : 3000);
      this.reply = value => {
        clearTimeout(timer);
        this.reply = undefined;
        if (value === undefined) reject(Error('Port closed'));
        else resolve(value);
      };
      if (line !== undefined) child.stdin.write(line + '\n');
    });
  }

  close() {
    const child = this.child;
    this.child = undefined;
    this.reply?.();
    if (child) {
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 500);
      child.once('close', () => clearTimeout(timer));
    }
  }
}
