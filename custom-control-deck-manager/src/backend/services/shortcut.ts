import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { checkShortcut, codes } from '../../shared/shortcut.ts';

const execute = promisify(execFile);
const macModifiers: Record<string,string> = { Ctrl:'control', Alt:'option', Shift:'shift', Meta:'command' };

export async function sendShortcut(value: string) {
  checkShortcut(value);
  const parts = value.split('+');
  const options = { timeout: 10000, windowsHide: true };
  try {
    if (process.platform === 'darwin') {
      const { systemPreferences } = await import('electron');
      if (!systemPreferences.isTrustedAccessibilityClient(false)) return 'accessibility';
      const [key] = codes.get(parts.pop()!)!;
      const using = parts.map(p => macModifiers[p] + ' down').join(', ');
      const script = 'tell application "System Events" to key code ' + key + (using ? ' using {' + using + '}' : '');
      await execute('/usr/bin/osascript', ['-e', script], options);
    } else if (process.platform === 'win32') {
      const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const vk = parts.map(p => codes.get(p)![1]).join(',');
      // Only numeric constants from the key table enter the script.
      const script = `$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class DeckKeys {
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, System.UIntPtr extra);
  static void Send(byte key, uint flags) {
    bool extended = key == 91 || (key >= 33 && key <= 40) || key == 46;
    keybd_event(key, 0, flags | (extended ? 1u : 0u), System.UIntPtr.Zero);
  }
  public static void Press(byte[] keys) {
    int i = 0;
    try { for (; i < keys.Length; i++) Send(keys[i], 0); }
    finally { while (i > 0) Send(keys[--i], 2); }
  }
}
'@
[DeckKeys]::Press([byte[]]@(${vk}))`;
      await execute(ps, ['-NoProfile', '-NonInteractive', '-Command', script], options);
    } else return 'shortcutFailed';
    return 'shortcutSent';
  } catch { return 'shortcutFailed'; }
}
