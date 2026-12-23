import { defaultDeviceName } from '../../shared/deck.ts';
import type { BluetoothDevice } from "electron";

export class BluetoothSearch {
  private names = new Map<string, string>();
  private done?: (id: string) => void;
  private timeout?: ReturnType<typeof setTimeout>;
  selected = '';

  get devices() { return Array.from(this.names, ([id, name]) => ({ id, name })); }

  update(devices: readonly BluetoothDevice[], done: (id: string) => void) {
    if (!this.done) {
      this.selected = '';
      this.done = done;
      this.timeout = setTimeout(() => this.cancel(), 30000);
    }
    for (const device of devices) {
      // requestDevice already filters by the Custom Control Deck service UUID.
      const { deviceId, deviceName } = device;
      if (deviceId) this.names.set(deviceId, deviceName || this.names.get(deviceId) || defaultDeviceName);
    }
  }

  chooseSaved(id: string) {
    if (!id || !this.names.has(id)) return false;
    return this.choose(id);
  }

  choose(id: unknown) {
    if (typeof id !== 'string' || !this.names.has(id)) throw Error('Unknown Bluetooth device');
    this.finish(id);
    return true;
  }

  cancel() { this.finish(''); }

  private finish(id: string) {
    const done = this.done;
    if (!done) return;
    clearTimeout(this.timeout);
    this.names.clear();
    this.done = undefined;
    this.selected = id;
    done(id);
  }
}
