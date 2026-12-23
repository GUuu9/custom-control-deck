import { t } from '../../shared/language.ts';
import { macBrightness, macVolume, windowsLevel } from './pcLevel.ts';
import { toggleWireless } from './wirelessControl.ts';
import type { Control } from '../../shared/deck.ts';
import { audioScript, mediaScript } from './macControl.ts';
import { app, dialog, screen, shell, systemPreferences } from 'electron';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join } from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const runFile = promisify(execFile);

const application = process.platform === 'darwin' ? 'app' : 'exe';
const extensions = [application, 'pdf', 'txt', 'png', 'jpg', 'jpeg', 'docx', 'xlsx', 'pptx'];

export class TargetService {
  check(path: string) {
    const ext = extname(path).slice(1).toLowerCase();
    if (!isAbsolute(path) || !extensions.includes(ext)) throw Error('Unsupported target');
    const stat = statSync(path);
    if (ext === 'app' ? !stat.isDirectory() : !stat.isFile()) throw Error('Invalid target');
    return ext;
  }
  async pick() {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: t("Apps and documents"), extensions }] });
    if (result.canceled) return null;
    const path = result.filePaths[0];
    this.check(path);
    return path;
  }
  async icon(path: string): Promise<string | null> {
    try {
      const ext = this.check(path);
      if (process.platform === 'darwin') {
        let source: string | undefined;
        if (ext === 'app') {
          const plist = join(path, 'Contents', 'Info.plist');
          const readKey = async (key: string) => {
            try {
              const { stdout } = await runFile('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist]);
              return stdout.trim();
            } catch { return ''; }
          };
          const raw = (await readKey('CFBundleIconFile')) || (await readKey('CFBundleIconName'));
          const candidates = raw
            ? [raw.endsWith('.icns') || raw.endsWith('.png') ? raw : `${raw}.icns`, raw]
            : ['AppIcon.icns'];
          for (const name of candidates) {
            const candidate = join(path, 'Contents', 'Resources', name);
            try { if (statSync(candidate).isFile()) { source = candidate; break; } } catch {}
          }
        } else if (ext === 'png' || ext === 'jpg' || ext === 'jpeg') {
          source = path;
        }
        if (source) {
          const dir = mkdtempSync(join(tmpdir(), 'custom-control-deck-icon-'));
          const out = join(dir, 'icon.png');
          try {
            await runFile('/usr/bin/sips', ['-s', 'format', 'png', '-z', '64', '64', source, '--out', out]);
            return `data:image/png;base64,${readFileSync(out).toString('base64')}`;
          } finally {
            rmSync(dir, { recursive: true, force: true });
          }
        }
      }
      const image = await app.getFileIcon(path, { size: 'large' });
      if (image.isEmpty()) return null;
      return image.resize({ width: 64, height: 64 }).toDataURL();
    } catch {
      return null;
    }
  }
  private wirelessBusy = false;

  async control(name: Control, level: number | null = null): Promise<string | number | void> {
    if (name === 'volume' || name === 'brightness') {
      const opts = { timeout: 6500, windowsHide: true };
      try {
        let text: string;
        if (process.platform === 'darwin') {
          if (name === 'volume') {
            text = (await runFile('/usr/bin/osascript', ['-e', macVolume(level)], opts)).stdout.trim();
            if (text === 'unsupported') return 'unsupportedAudio';
          } else {
            const display = screen.getAllDisplays().find(d => d.internal && d.id > 0);
            if (!display) return 'noInternalDisplay';
            text = (await runFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', macBrightness(display.id, level)], opts)).stdout.trim();
          }
        } else if (process.platform === 'win32') {
          text = (await runFile(powershell, ['-NoProfile', '-NonInteractive', '-Command',
            "$ErrorActionPreference='Stop';" + windowsLevel(name, level)], opts)).stdout.trim();
        } else return 'levelFailed';
        return /^\d{1,3}$/.test(text) && Number(text) <= 100 ? Number(text) : 'levelFailed';
      } catch { return 'levelFailed'; }
    }
    if (name === 'wifi' || name === 'bluetooth') {
      if (this.wirelessBusy) return 'wirelessBusy';
      this.wirelessBusy = true;
      try { return await toggleWireless(name); }
      finally { this.wirelessBusy = false; }
    }
    const options = { timeout: 10000, windowsHide: true };
    if (process.platform === 'darwin') {
      if (name === 'brighter' || name === 'dimmer' || name === 'overview') {
        if (name !== 'overview' && !screen.getAllDisplays().some(display => display.internal)) return 'noInternalDisplay';
        if (!systemPreferences.isTrustedAccessibilityClient(false)) return 'accessibility';
        try {
          const key = name === 'overview' ? '126 using control down' : name === 'brighter' ? '144' : '145';
          await runFile('/usr/bin/osascript', ['-e', `tell application "System Events" to key code ${key}`], options);
        } catch (error) {
          if (error instanceof Error && /-1743|-1719|1002/.test(error.message)) return 'automation';
          throw error;
        }
        return name === 'overview' ? undefined : 'brightnessKey';
      }
      if (name === 'playPause' || name === 'nextTrack' || name === 'previousTrack') {
        if (!systemPreferences.isTrustedAccessibilityClient(false)) return 'accessibility';
        await runFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', mediaScript(name)], options);
        return;
      }
      const { stdout } = await runFile('/usr/bin/osascript', ['-e', audioScript(name)], options);
      if (stdout.trim() === 'unsupported') return 'unsupportedAudio';
      if (stdout.trim() !== 'ok') return 'unchangedAudio';
      return;
    }
    if (process.platform !== 'win32') throw Error('Unsupported platform');
    let script: string;
    if (name === 'brighter' || name === 'dimmer') {
      script = `
        $display = Get-WmiObject -Namespace root/wmi -Class WmiMonitorBrightness -Filter 'Active=True' | Select-Object -First 1
        if (!$display) { throw 'Brightness unavailable' }
        $method = Get-WmiObject -Namespace root/wmi -Class WmiMonitorBrightnessMethods | Where-Object InstanceName -eq $display.InstanceName
        $level = [Math]::Max(0, [Math]::Min(100, ([int]$display.CurrentBrightness + (${name === 'brighter' ? 5 : -5}))))
        if ($method.WmiSetBrightness(0, $level).ReturnValue -ne 0) { throw 'Brightness failed' }`;
    } else {
      const key = { louder: 175, quieter: 174, mute: 173, playPause: 179,
        previousTrack: 177, nextTrack: 176, overview: 9 }[name];
      script = `
        Add-Type -Namespace CustomControlDeck -Name Keyboard -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);'
        ${name === 'overview' ? '[CustomControlDeck.Keyboard]::keybd_event(91,0,1,[UIntPtr]::Zero)' : ''}
        try {
          [CustomControlDeck.Keyboard]::keybd_event(${key},0,0,[UIntPtr]::Zero)
          [CustomControlDeck.Keyboard]::keybd_event(${key},0,2,[UIntPtr]::Zero)
        } finally {
          ${name === 'overview' ? '[CustomControlDeck.Keyboard]::keybd_event(91,0,3,[UIntPtr]::Zero)' : ''}
        }`;
    }
    await runFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop';" + script], options);
  }
  async run(path: string) {
    if (this.check(path) !== application) {
      if (await shell.openPath(path)) throw Error('Open failed');
      return;
    }
    const mac = process.platform === 'darwin';
    await new Promise<void>((resolve, reject) => {
      const child = spawn(mac ? '/usr/bin/open' : path, mac ? [path] : [], { stdio: 'ignore', shell: false });
      child.once('error', reject);
      if (mac) child.once('exit', code => code === 0 ? resolve() : reject(Error('Open failed')));
      else child.once('spawn', () => { child.unref(); resolve(); });
    });
  }
}
