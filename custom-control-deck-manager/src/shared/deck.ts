import { models } from './modelProfiles.ts';
import { t, pluginDescription } from './language.ts';
import type { Display } from './status.ts';
export const defaultDeviceName = 'Custom Control Deck';
export const maxPages = 3;
export type ButtonGrid = { cols: number; rows: number; side: number };
export const defaultGrid: ButtonGrid = models[0].landscape;
// Storage spans all supported models. The connected device may expose fewer slots.
export const buttonCount = maxPages * Math.max(...models.flatMap(m =>
  [m.landscape.cols * m.landscape.rows, m.portrait.cols * m.portrait.rows]));
export const legacySlots = 18;
export function pageLimit(slots: number, available = buttonCount) {
  return Math.min(maxPages, Math.floor(available / slots));
}

export function activePages(saved: number, buttons: readonly ButtonInfo[], slots = 6, available = buttonCount) {
  const count = Number.isInteger(saved) && saved >= 1 && saved <= maxPages ? saved : 1;
  const limit = pageLimit(slots, available);
  return Math.max(Math.min(count, limit), ...buttons.map(b => b.id <= limit*slots ? Math.ceil(b.id/slots) : 0));
}

export const controls = {
  volume: 'Volume slider', brightness: 'Brightness slider',
  brighter: 'Brightness up', dimmer: 'Brightness down',
  louder: 'Volume up', quieter: 'Volume down', mute: 'Toggle mute', playPause: 'Play / pause',
  previousTrack: 'Previous track', nextTrack: 'Next track', overview: 'Show open windows',
  wifi: 'Toggle Wi-Fi', bluetooth: 'Toggle Bluetooth',
};
export type Control = keyof typeof controls;
export function levelMode(control?: Control) {
  switch (control) {
    case 'volume': return 1;
    case 'brightness': return 2;
    case 'louder': case 'quieter': return 3;
    case 'brighter': case 'dimmer': return 4;
    default: return 0;
  }
}
export function checkControl(value: unknown): asserts value is Control {
  if (typeof value !== 'string' || !Object.hasOwn(controls, value)) throw Error('Invalid control');
}

export interface ButtonInfo { id: number; file: string; shortcut?: string; plugin?: string; control?: Control; display?: Display; customIcon?: string; icon?: string }
export function checkId(id: unknown): asserts id is number {
  if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > buttonCount) throw Error('Invalid slot');
}
export function checkLabel(label: unknown): asserts label is string {
  if (typeof label !== 'string' || !label.trim() || label.length > 16) throw Error('Invalid label');
}

export function executionMessage(result: unknown) {
  if (typeof result === 'number') return t("Current level · ") + result + '%';
  if (result && typeof result === 'object' && 'pluginMessage' in result) {
    return pluginDescription(result.pluginMessage as Record<string,string>);
  }
  switch (result) {
    case 'pluginDone': return t('Plugin action completed.');
    case 'pluginFailed': return t('Plugin failed. Check its settings and permissions.');
    case 'shortcutSent': return t("Shortcut sent. Check the target app.");
    case 'shortcutFailed': return t("Could not send the shortcut. Check that the app is running and keyboard control is allowed.");
    case 'pluginMissing': return t("Plugin missing. Import it again or choose another action.");
    case 'levelFailed': return t("Could not read or set this level. Check your default audio output or built-in display.");
    case 'wifiOn': return t("Wi-Fi turned on.");
    case 'wifiOff': return t("Wi-Fi turned off.");
    case 'bluetoothOn': return t("Bluetooth turned on.");
    case 'bluetoothOff': return t("Bluetooth turned off. Use USB or PC settings to turn it back on.");
    case 'wirelessBusy': return t("Changing wireless settings…");
    case 'wirelessUnavailable': return t("No supported wireless adapter found.");
    case 'wirelessDenied': return t("Allow wireless control in Windows.");
    case 'wirelessFailed': return t("Could not confirm the change. Check wireless settings and permissions on your PC.");
    case 'unsupportedAudio': return t("Your current Mac audio output does not support this control. Check System Settings → Sound → Output.");
    case 'unchangedAudio': return t("The Mac audio output did not apply the change.");
    case 'noInternalDisplay': return t("No active built-in display. Use the external monitor’s brightness controls.");
    case 'accessibility': return t("In System Settings → Privacy & Security → Accessibility, allow Custom Control Deck Manager (Electron in development).");
    case 'automation': return t("In Privacy & Security → Automation, allow Manager to control System Events.");
    case 'brightnessKey': return t("Brightness key sent to the built-in display. External displays are unaffected.");
    default: return t("Action requested.");
  }
}
