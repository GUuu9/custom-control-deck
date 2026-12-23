import { t } from '../../shared/language.ts';
import { keys } from '../../shared/status.ts';
import { fontBytes } from './clockFont.ts';
import { rgb565, type Theme } from './theme.ts';
import { encodeIcon, iconPackets, iconSize } from './icon.ts';
import { levelMode, defaultDeviceName, activePages, buttonCount, legacySlots, defaultGrid, type ButtonGrid, type ButtonInfo } from '../../shared/deck.ts';

const uuid = (id: number) => '728d320' + id + '-c701-4ce8-a897-f23aa31ac513';
interface Characteristic extends EventTarget {
  value: DataView | null;
  readValue(): Promise<DataView>;
  startNotifications(): Promise<Characteristic>;
  writeValueWithResponse(bytes: Uint8Array): Promise<void>;
}
interface Device extends EventTarget {
  readonly id?: string;
  gatt: {
    connected: boolean;
    connect(): Promise<unknown>;
    disconnect(): void;
    getPrimaryService(id: string): Promise<{ getCharacteristic(id: string): Promise<Characteristic> }>;
  };
}
interface Bluetooth {
  getDevices?(): Promise<Device[]>;
  requestDevice(options: { filters: { services: string[] }[] }): Promise<Device>;
}

type LevelRequest = { kind: number; level: number | null; sequence: number };
type Press = (id: number, request?: LevelRequest) => void;

export function parseButton(view: DataView, previous: number): { id: number; sequence: number; request?: LevelRequest } | null {
  if (view.byteLength !== 3 && view.byteLength !== 5) return null;
  const id = view.getUint8(1), sequence = view.getUint8(2);
  if (id < 1 || id > buttonCount || sequence === previous) return null;
  if (view.byteLength === 3) return view.getUint8(0) === 1 ? { id, sequence } : null;
  const kind = view.getUint8(3), value = view.getUint8(4);
  if (view.getUint8(0) !== 16 || (kind !== 1 && kind !== 2) ||
      (value !== 255 && value > 100) || (kind === 2 && value < 5)) return null;
  return { id, sequence, request: { kind, level: value === 255 ? null : value, sequence } };
}

export function levelMap(buttons: ButtonInfo[], size = legacySlots) {
  const packet = new Uint8Array(size + 1);
  packet[0] = 16;
  for (const b of buttons) packet[b.id] = levelMode(b.control);
  return packet;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(Error('Icon load failed'));
    img.src = src;
  });
}

export interface IdleCanvas {
  key: string;
  pixels?: Uint8Array;
  interactive: boolean;
  gesture: (points: number[]) => void;
  status: (message: string) => void;
}

export interface DeckColors {
  canvas?: IdleCanvas;
  button: string; background: string; theme?: Theme; layout?: number; brightness?: number; sensitivity?: number; status?: Uint8Array;
  pageCount?: number;
  grid?: ButtonGrid;
  readings?: Uint8Array;
  font?: Uint8Array | null;
  fontStatus?: (message: string) => void;
}

export function colorPacket(colors: DeckColors) {
  const theme = colors.theme ?? 0;
  const bytes = new Uint8Array(Array.isArray(theme) ? 20 : theme ? 8 : 7);
  const view = new DataView(bytes.buffer);
  bytes[0] = 4;
  view.setUint16(1, rgb565(colors.button), true);
  view.setUint16(5, rgb565(colors.background), true);
  if (Array.isArray(theme)) {
    // Reuse the legacy label color for the clock to fit one BLE write.
    if (theme.length !== 7) throw Error('Invalid palette');
    view.setUint16(3, theme[6], true);
    bytes[7] = 3;
    for (let i = 0; i < 6; i++) view.setUint16(8 + i*2, theme[i], true);
  } else {
    view.setUint16(3, 0xffff, true);
    if (theme) bytes[7] = theme;
  }
  return bytes;
}

async function renderIcon(iconUrl: string, fill: string): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = iconSize;
  canvas.height = iconSize;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, iconSize, iconSize);
  const img = await loadImage(iconUrl).catch(() => {
    throw new SyncError(t("Could not read the button icon. Select the target again."));
  });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, iconSize, iconSize);
  const rgba = ctx.getImageData(0, 0, iconSize, iconSize).data;
  return encodeIcon(rgba);
}

export interface DeckLink {
  readonly firmwareVersion?: string;
  readonly capacity: number | undefined;
  identify(frame: Uint8Array): Promise<number>;
  connect(showCode: (code: string) => Promise<boolean>, press: Press, lost: () => void): Promise<void>;
  sync(buttons: ButtonInfo[], frame: Uint8Array, colors?: DeckColors): Promise<void>;
  replyLevel(packet: Uint8Array): Promise<void>;
  broadcastName(name?: string): Promise<string>;
  matches(buttons: ButtonInfo[], pageCount?: number, grid?: ButtonGrid): boolean;
  retry(): DeckLink | null;
  readonly deviceId?: string;
  close(): void;
}

export function encodeSerialFrame(payload: Uint8Array): Uint8Array {
  if (payload.length < 1 || payload.length > 20) throw Error('Invalid frame length');
  let checksum = payload.length;
  for (let i = 0; i < payload.length; i++) checksum ^= payload[i];
  const frame = new Uint8Array(payload.length + 4);
  frame[0] = 0xaa;
  frame[1] = 0x55;
  frame[2] = payload.length;
  frame.set(payload, 3);
  frame[frame.length - 1] = checksum;
  return frame;
}

export function createSerialParser(onPacket: (bytes: Uint8Array) => void): (chunk: Uint8Array) => void {
  let stage = 0, len = 0, pos = 0, sum = 0;
  const buf = new Uint8Array(20);
  return (chunk: Uint8Array) => {
    for (let i = 0; i < chunk.length; i++) {
      const b = chunk[i];
      if (stage === 0) {
        if (b === 0xaa) stage = 1;
      } else if (stage === 1) {
        if (b === 0x55) stage = 2;
        else if (b !== 0xaa) stage = 0;
      } else if (stage === 2) {
        if (b >= 1 && b <= 20) {
          len = b; pos = 0; sum = b; stage = 3;
        } else {
          stage = b === 0xaa ? 1 : 0;
        }
      } else if (stage === 3) {
        buf[pos++] = b;
        sum ^= b;
        if (pos === len) stage = 4;
      } else {
        if (b === sum) onPacket(buf.slice(0, len));
        stage = 0;
      }
    }
  };
}

export class SyncError extends Error {}

type SentButton = { icon: string; fill: string };
const fallbackIcon = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><path d="M12 4h25l15 15v41H12z" fill="#eef6ff" stroke="#4d90bd" stroke-width="3"/><path d="M37 4v15h15M21 31h22M21 41h17" stroke="#4d90bd" stroke-width="4" fill="none"/></svg>');

export function iconFor(button?: ButtonInfo) {
  return button?.customIcon || (button && !button.display ? button.icon || fallbackIcon : '');
}

type Write = (bytes: Uint8Array) => Promise<void>;

export function fingerprint(bytes: Uint8Array) {
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return hash >>> 0;
}

export function validBroadcastName(name: string) {
  if (name === defaultDeviceName) return true;
  return !!name && name === name.trim() && !/[\p{Cc}\p{Cs}]/u.test(name) && new TextEncoder().encode(name).length <= 18;
}

export function displayMap(buttons: ButtonInfo[], size = legacySlots) {
  const packet = new Uint8Array(size+1);
  packet[0] = 13;
  for (const { id, display } of buttons) {
    if (display) packet[id] = display === 'clock' ? 9 : keys.indexOf(display)+1;
  }
  return packet;
}

class ButtonSync {
  firmwareVersion?: string;
  capacity?: number;
  private orientation?: number;
  private grid = defaultGrid;
  private staged = false;
  private pages?: number;
  private settings = new Map<number, Uint8Array>();
  private refreshAt = 0;
  private lastSync = 0;
  private displays = displayMap([]);
  private levels = levelMap([]);
  private sent: SentButton[] = [];
  private canvasSupported = false;
  private canvas?: { key: string; pixels: Uint8Array; flags: number; seq: number };
  private gesture?: IdleCanvas['gesture'];
  private fontSupported = false;
  private activeFont: Uint8Array | null | undefined;
  private failedFont?: Uint8Array | null;
  private sequence = Math.floor(Math.random() * 65536);
  private pending?: (reply?: DataView) => void;

  receive(reply: DataView) {
    if (reply.byteLength === 6 && reply.getUint8(0) === 19 && reply.getUint8(1) === this.canvas?.seq) {
      this.gesture?.([2,3,4,5].map(i => reply.getUint8(i)));
      return;
    }
    if (reply.byteLength >= 2) this.pending?.(reply);
  }

  cancel() { this.pending?.(); }

  matches(buttons: ButtonInfo[], pageCount?: number, grid = defaultGrid) {
    if (grid.cols !== this.grid.cols || grid.rows !== this.grid.rows || grid.side !== this.grid.side) return false;
    const slots = grid.cols * grid.rows;
    const size = this.capacity ?? legacySlots;
    const limit = pageCount === undefined ? size : activePages(pageCount, buttons, slots, size)*slots;
    if (this.sent.length !== limit) return false;
    for (let slot = 0; slot < limit; slot++) {
      const button = buttons.find(b => b.id === slot + 1);
      const sent = this.sent[slot];
      if (!sent || sent.icon !== iconFor(button)) return false;
    }
    return levelMap(buttons, size).every((mode, i) => mode === this.levels[i]) && displayMap(buttons, size).every((id, i) => id === this.displays[i]);
  }

  private async request(packet: Uint8Array, write: Write, matches: (data: DataView) => boolean) {
    const result = new Promise<DataView | undefined>(resolve => {
      const timer = setTimeout(() => this.cancel(), 1500);
      this.pending = reply => {
        if (reply && !matches(reply)) return;
        clearTimeout(timer);
        this.pending = undefined;
        resolve(reply);
      };
    });
    try {
      await write(packet);
      return await result;
    } finally { this.cancel(); }
  }

  private verify(slot: number, clear: boolean, write: Write, hash?: number) {
    const seq = ++this.sequence & 65535;
    const packet = new Uint8Array(hash === undefined ? 5 : 9);
    packet.set([5, slot, seq & 255, seq >> 8, Number(clear)]);
    if (hash !== undefined) new DataView(packet.buffer).setUint32(5, hash, true);
    return this.request(packet, write,
      data => data.byteLength === 13 && data.getUint8(0) === 5 && data.getUint8(1) === slot && data.getUint16(2, true) === seq);
  }

  async broadcastName(write: Write, name?: string) {
    const seq = ++this.sequence & 255;
    // A reserved zero byte represents the 19-byte default inside the 20-byte BLE packet.
    const bytes = name === defaultDeviceName ? Uint8Array.of(0) : new TextEncoder().encode(name ?? '');
    if (name !== undefined && !validBroadcastName(name)) throw Error('Invalid name');
    const reply = await this.request(Uint8Array.of(6, seq, ...bytes), write,
      data => data.getUint8(0) === 6 && data.getUint8(1) === seq);
    if (!reply || reply.byteLength <= 2 || reply.byteLength > 20) throw Error('Name unavailable');
    const stored = reply.byteLength === 3 && reply.getUint8(2) === 0 ? defaultDeviceName
      : new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(reply.buffer, reply.byteOffset + 2, reply.byteLength - 2));
    if (!validBroadcastName(stored) || (name !== undefined && stored !== name)) throw Error('Name mismatch');
    return stored;
  }

  async waitForBoard(frame: Uint8Array, isClosed: () => boolean, write: Write, ble = false) {
    // Opening a USB port can reset the ESP32. Only send small probes until its loop is running.
    for (let attempt = 0; attempt < (ble ? 2 : 6) && !isClosed(); attempt++) {
      await write(frame);
      if (isClosed()) break;
      const reply = await this.verify(0, false, write);
      if (reply) {
        this.canvas = undefined;
        this.canvasSupported = !!(reply.getUint8(7) & 0x20);
        this.staged = !!(reply.getUint8(7) & 0x80);
        if (reply.getUint8(7) & 0x40) {
          const seq = ++this.sequence & 255;
          const info = await this.request(Uint8Array.of(18, seq), write, r =>
            r.byteLength === 3 && r.getUint8(0) === 18 && r.getUint8(1) === seq);
          if (!info || !info.getUint8(2)) continue;
          this.capacity = info.getUint8(2);
        }
        this.firmwareVersion = undefined;
        if (reply.getUint8(7) & 0x10) {
          const seq = ++this.sequence & 255;
          const version = await this.request(Uint8Array.of(20,seq),write,r =>
            r.byteLength === 6 && r.getUint8(0) === 20 && r.getUint8(1) === seq && r.getUint8(2) === reply.getUint8(8));
          if (version) this.firmwareVersion = [3,4,5].map(i => version.getUint8(i)).join('.');
        }
        return reply.getUint8(8);
      }
    }
    if (ble) throw new SyncError(t('No model response over BLE. Reconnect the device.'));
    throw new SyncError(t("No USB response. Check that the device has started and verify the selected port."));
  }

  private async sendFont(data: Uint8Array | null, status: (message: string) => void,
    closed: () => boolean, write: Write) {
    if (this.activeFont === data) {
      if (this.failedFont !== undefined) status('');
      this.failedFont = undefined;
      return;
    }
    if (this.failedFont === data) return;
    if (!this.fontSupported) {
      if (data) status(t("Update the firmware to use system fonts."));
      this.failedFont = data;
      return;
    }
    if (data && data.length !== fontBytes) throw Error('Invalid font');
    const hash = data ? fingerprint(data) : 0;
    const command = async (op: number) => {
      const seq = ++this.sequence & 255;
      const packet = Uint8Array.of(9, seq, op, hash, hash >>> 8, hash >>> 16, hash >>> 24);
      const reply = await this.request(packet, write, r =>
        r.byteLength === 3 && r.getUint8(0) === 9 && r.getUint8(1) === seq);
      return reply?.getUint8(2);
    };
    for (let attempt = 0; attempt < 2 && !closed(); attempt++) {
      let result = await command(data ? 1 : 0);
      if (data && result === 1) {
        for (let pos = 0; pos < data.length; pos += 16) {
          if (closed()) return;
          const part = pos / 16;
          if (part % 40 === 0) status(t("Sending font · ") + Math.floor(pos*100/data.length) + '%');
          const chunk = new Uint8Array(19);
          chunk.set([10, part & 255, part >> 8]);
          chunk.set(data.subarray(pos, pos+16), 3);
          await write(chunk);
        }
        if (closed()) return;
        result = await command(2);
      }
      if (result === 2) {
        this.activeFont = data;
        this.failedFont = undefined;
        status(data ? t("Font applied to the device.") : t("Default font restored."));
        return;
      }
      if (result === 3) break;
    }
    if (!closed()) {
      this.activeFont = undefined;
      this.failedFont = data;
      status(t("Could not confirm the font change. Reconnect the device."));
    }
  }

  private async sendCanvas(view: IdleCanvas, portrait: number, write: Write, closed: () => boolean) {
    const { pixels, key } = view;
    if (!pixels || pixels.length !== 4800) return false;
    const flags = portrait | (view.interactive ? 2 : 0);
    const previous = this.canvas;
    if (previous?.key === key && previous.flags === flags && pixels.every((v,i) => v === previous.pixels[i])) return true;
    const hash = fingerprint(pixels);
    for (let attempt=0; attempt<2 && !closed(); attempt++) {
      const seq = ++this.sequence & 255;
      const base = !attempt && previous?.key === key && previous.flags === flags ? previous.pixels : undefined;
      const confirm = async (op: number, ...args: number[]) => {
        const reply = await this.request(Uint8Array.of(19,seq,op,...args), write, r =>
          r.byteLength === 4 && r.getUint8(0) === 19 && r.getUint8(1) === seq && r.getUint8(2) === op);
        return reply?.getUint8(3) === 1;
      };
      if (!await confirm(0,base ? 1 : 0)) continue;
      for (let i=0;i<pixels.length;i+=16) {
        if (closed()) return false;
        const block = pixels.subarray(i,i+16);
        if (block.every((v,j) => v === (base?.[i+j] ?? 0))) continue;
        await write(Uint8Array.of(19,seq,i>>4,i>>12,...block));
      }
      if (await confirm(1,flags,hash,hash>>>8,hash>>>16,hash>>>24)) {
        this.canvas = { key, flags, pixels, seq };
        return true;
      }
    }
    this.canvas = undefined;
    return false;
  }

  async send(buttons: ButtonInfo[], frame: Uint8Array, colors: DeckColors | undefined,
    isClosed: () => boolean, write: Write) {
    const now = Date.now();
    // A suspended host can outlive the board's 6.5 s session.
    if (this.lastSync && now - this.lastSync >= 6000) {
      this.sent = [];
      this.activeFont = undefined;
      this.failedFont = undefined;
      this.refreshAt = 0;
      this.canvas = undefined;
    }
    const view = colors?.canvas;
    this.gesture = view?.interactive && view.key === this.canvas?.key && view.pixels ? view.gesture : undefined;
    if (!view) this.canvas = undefined;
    else {
      frame = frame.slice();
      if (!this.canvasSupported) {
        frame[5] = 1;
        view.status(t('Update the firmware to use plugin screens.'));
      } else if (frame[5] === 3 && this.canvas?.key !== view.key) frame[5] = 4;
    }
    await write(frame);
    const refresh = now >= this.refreshAt;
    const confirm = async (bytes: Uint8Array) => {
      const packet = Uint8Array.of(...bytes, ++this.sequence & 255);
      for (let attempt = 0; attempt < 2; attempt++) {
        if (isClosed()) return;
        if (attempt) await write(frame);
        if (await this.request(packet, write, r => r.byteLength === packet.length &&
            packet.every((byte, i) => r.getUint8(i) === byte))) return;
      }
      throw new SyncError(t('Layout not confirmed. Check the connection and firmware version.'));
    };
    const setting = async (packet: Uint8Array) => {
      const old = this.settings.get(packet[0]);
      if (!refresh && old?.length === packet.length && packet.every((v,i) => v === old[i])) return;
      if (packet[0] === 13 || packet[0] === 16) {
        if (this.capacity !== undefined) {
          // Kind, map, offset and sequence leave 16 bytes for slots.
          for (let offset=0; offset<packet.length-1; offset+=16) {
            const values = packet.subarray(offset+1, offset+17);
            if (!refresh && old && values.every((v,i) => old[offset+1+i] === v)) continue;
            await confirm(Uint8Array.of(18, packet[0], offset, ...values));
          }
        } else if (this.staged) await confirm(packet);
        else await write(packet);
      } else await write(packet);
      this.settings.set(packet[0], packet.slice());
    };
    const grid = colors?.grid ?? defaultGrid;
    const { cols, rows, side } = grid;
    const slots = cols * rows;
    const size = this.capacity ?? legacySlots;
    const flags = colors?.layout ?? 0;
    const pages = colors?.pageCount === undefined ? undefined : activePages(colors.pageCount, buttons, slots, size);
    const limit = pages === undefined ? size : pages*slots;
    if (!limit || limit > size || buttons.some(b => b.id > limit)) {
      throw new SyncError(t('Layout not confirmed. Check the connection and firmware version.'));
    }
    if (pages !== undefined && (refresh || this.pages !== pages || this.orientation !== flags ||
        this.grid.cols !== cols || this.grid.rows !== rows || this.grid.side !== side)) {
      if (this.capacity !== undefined) await confirm(Uint8Array.of(15, pages, flags, cols, rows, side));
      else if (this.staged) await confirm(Uint8Array.of(15, pages, 3, 2, 100));
      else await write(Uint8Array.of(15, pages));
      if (isClosed()) return;
      this.grid = grid;
      this.orientation = flags;
      this.pages = pages;
    }
    if (this.sent.length > limit) this.sent.length = limit;
    const levels = levelMap(buttons, size);
    if (colors?.readings || levels.subarray(1).some(Boolean) || this.levels.subarray(1).some(Boolean)) await setting(levels);
    this.levels = levels;
    if (colors?.status) await setting(colors.status);
    if (this.capacity === undefined && colors?.layout !== undefined) await setting(Uint8Array.of(8, colors.layout));
    if (colors?.brightness !== undefined) await setting(Uint8Array.of(12, colors.brightness, colors.sensitivity ?? 3));
    if (colors) await setting(colorPacket(colors));
    const fill = colors?.button ?? '#000080';
    for (let slot = 0; slot < limit; slot++) {
      const button = buttons.find(b => b.id === slot + 1);
      const previous = this.sent[slot];
      const icon = iconFor(button);
      if (previous?.icon === icon && (!icon || previous.fill === fill)) continue;
      delete this.sent[slot];
      const data = icon ? await renderIcon(icon, fill) : null;
      const hash = data ? fingerprint(data) : 0;
      if (isClosed()) return;
      // A USB reconnect may leave the previous image in device RAM.
      const cached = this.staged && data && !previous ? await this.verify(slot, false, write) : undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (isClosed()) return;
        if (attempt) {
          await write(frame);
          if (colors) await write(colorPacket(colors));
        }
        let reply = attempt === 0 ? cached : undefined;
        if (!reply || reply.getUint8(4) !== 1 || reply.getUint32(9, true) !== hash) {
          if (data) {
            for (const packet of iconPackets(slot, data, this.staged)) {
              if (isClosed()) return;
              await write(packet);
            }
          }
          if (isClosed()) return;
          reply = await this.verify(slot, !data, write, this.staged && data ? hash : undefined);
        }
        if (isClosed()) return;
        if (reply && slot === 0) {
          this.fontSupported = reply.getUint8(6) === 1;
          if (!(reply.getUint8(7) & 1)) this.activeFont = null;
        }
        if (reply && reply.getUint8(5) !== iconSize) throw new SyncError(t("Update the firmware to support 64×64 icons."));
        if (reply && reply.getUint8(4) === Number(!!data) && reply.getUint32(9, true) === hash) {
          this.sent[slot] = { icon, fill };
          break;
        }
        if (attempt === 2) {
          const reason = reply ? t("Icon mismatch") : t("No device response");
          throw new SyncError(t('Button {0} verification failed · ', slot+1) + reason);
        }
      }
    }
    if (!isClosed() && colors?.readings) {
      if (buttons.some(b => b.display)) await setting(colors.readings);
      const mapping = displayMap(buttons, size);
      await setting(mapping);
      this.displays = mapping;
    }
    if (colors?.font !== undefined && !isClosed()) {
      await this.sendFont(colors.font, colors.fontStatus ?? (() => {}), isClosed, write);
    }
    if (view && this.canvasSupported && !isClosed()) {
      if (view.pixels) {
        const ok = await this.sendCanvas(view,flags & 1,write,isClosed);
        if (!isClosed()) {
          this.gesture = ok && view.interactive ? view.gesture : undefined;
          view.status(ok ? '' : t('Screen transfer failed. Retrying…'));
          if (!ok || frame[5] !== 3) {
            frame[5] = ok ? 3 : 5;
            await write(frame);
          }
        }
      } else view.status('');
    }
    this.lastSync = Date.now();
    if (refresh) this.refreshAt = this.lastSync + 5000;
  }
}

export class Radio implements DeckLink {
  private device?: Device;
  private verified = false;

  constructor(device?: Device) { this.device = device; }

  get deviceId() { return this.device?.id; }

  static async remembered(id: string) {
    const bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth;
    const devices = await bluetooth?.getDevices?.();
    const device = devices?.find(item => item.id === id);
    return device ? new Radio(device) : null;
  }

  retry() {
    return this.device && this.verified ? new Radio(this.device) : null;
  }
  private output?: Characteristic;
  private previous = -1;
  private syncState = new ButtonSync();
  get capacity() { return this.syncState.capacity; }
  get firmwareVersion() { return this.syncState.firmwareVersion; }
  private writing = false;
  private closed = false;
  private stopListener?: () => void;

  async connect(showCode: (code: string) => Promise<boolean>, press: Press, lost: () => void) {
    const bluetooth = (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth;
    if (!this.device && !bluetooth) throw Error('Bluetooth unavailable');
    const device = this.device ?? await bluetooth!.requestDevice({ filters: [{ services: [uuid(0)] }] });
    if (this.closed) return;
    this.device = device;
    device.addEventListener('gattserverdisconnected', lost, { once: true });
    this.stopListener = () => device.removeEventListener('gattserverdisconnected', lost);
    await device.gatt.connect();
    if (this.closed) { device.gatt.disconnect(); return; }
    const service = await device.gatt.getPrimaryService(uuid(0));
    const proof = await (await service.getCharacteristic(uuid(3))).readValue();
    const code = new TextDecoder().decode(proof);
    if (this.closed || !/^\d{6}$/.test(code) || !await showCode(code) || this.closed) throw Error('Unverified');
    const input = await service.getCharacteristic(uuid(1));
    const output = await service.getCharacteristic(uuid(2));
    const notify = () => {
      if (!this.output || !input.value || this.closed || !device.gatt.connected) return;
      this.syncState.receive(input.value);
      const event = parseButton(input.value, this.previous);
      if (!event) return;
      this.previous = event.sequence;
      press(event.id, event.request);
    };
    input.addEventListener('characteristicvaluechanged', notify);
    const removeDisconnect = this.stopListener;
    this.stopListener = () => {
      removeDisconnect?.();
      input.removeEventListener('characteristicvaluechanged', notify);
    };
    if (this.closed) { this.stopListener(); return; }
    await input.startNotifications();
    if (!this.closed) { this.output = output; this.verified = true; }
  }

  async identify(frame: Uint8Array) {
    const output = this.output;
    if (!output || this.writing || this.closed) throw Error('Not ready');
    this.writing = true;
    try {
      return await this.syncState.waitForBoard(frame, () => this.closed, bytes => output.writeValueWithResponse(bytes), true);
    } finally { this.writing = false; }
  }

  matches(buttons: ButtonInfo[], pageCount?: number, grid = defaultGrid) {
    return !this.writing && this.syncState.matches(buttons, pageCount, grid);
  }

  async replyLevel(packet: Uint8Array) {
    while (this.writing && !this.closed) await new Promise(resolve => setTimeout(resolve, 20));
    if (!this.output || this.closed) return;
    this.writing = true;
    try { await this.output.writeValueWithResponse(packet); }
    finally { this.writing = false; }
  }

  async broadcastName(name?: string) {
    const output = this.output;
    if (!output || this.writing || this.closed) throw Error('Not ready');
    this.writing = true;
    try {
      return await this.syncState.broadcastName(bytes => output.writeValueWithResponse(bytes), name);
    } finally { this.writing = false; }
  }

  async sync(buttons: ButtonInfo[], frame: Uint8Array, colors?: DeckColors) {
    const output = this.output;
    if (!output || this.writing) return;
    this.writing = true;
    try {
      await this.syncState.send(buttons, frame, colors, () => this.closed, bytes => output.writeValueWithResponse(bytes));
    } finally { this.writing = false; }
  }

  close() {
    this.closed = true;
    this.syncState.cancel();
    this.output = undefined;
    this.stopListener?.();
    this.device?.gatt.disconnect();
  }
}

export async function chooseRecoveryPort() {
  const serial = (navigator as Navigator & { serial?: SerialApi }).serial;
  if (!serial) throw Error('Serial unavailable');
  await serial.requestPort();
}

export interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  setSignals?(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  addEventListener?(type: string, listener: () => void, options?: { once?: boolean }): void;
  removeEventListener?(type: string, listener: () => void): void;
}

interface SerialApi {
  requestPort(): Promise<SerialPortLike>;
}

export class SerialConnectionError extends Error {}

function serialError(stage: 'selection' | 'open' | 'I/O', error: unknown) {
  const name = error instanceof Error ? error.name : 'Error';
  const prefix = t('USB port {0} failed ({1}) · ', t(stage), name);
  if (name === 'SecurityError' || name === 'NotAllowedError') {
    return new SerialConnectionError(prefix + t("Check serial port access permissions."));
  }
  if (stage === 'selection') return new SerialConnectionError(prefix + t("Selection canceled or no ports available."));
  if (name === 'InvalidStateError') return new SerialConnectionError(prefix + t("Close the previous connection and try again."));
  return new SerialConnectionError(prefix + t("Close apps using the port, including serial monitors, and check the USB driver."));
}

export class SerialLink implements DeckLink {
  private port?: SerialPortLike;
  private reader?: ReadableStreamDefaultReader<Uint8Array>;
  private previous = -1;
  private syncState = new ButtonSync();
  get capacity() { return this.syncState.capacity; }
  get firmwareVersion() { return this.syncState.firmwareVersion; }
  private writing = false;
  private closed = false;
  private ready = false;
  private boardReady = false;
  private stopListener?: () => void;

  private fallback?: () => Promise<SerialPortLike | null>;

  constructor(port?: SerialPortLike, fallback?: () => Promise<SerialPortLike | null>) {
    this.port = port;
    this.fallback = fallback;
  }

  retry() { return null; }

  async connect(_showCode: (code: string) => Promise<boolean>, press: Press, lost: () => void) {
    const serial = (navigator as Navigator & { serial?: SerialApi }).serial;
    if (!this.port && !serial) throw new SerialConnectionError(t("USB serial is unavailable in this environment."));
    let port: SerialPortLike;
    try {
      port = this.port ?? await serial!.requestPort();
    } catch (error) {
      throw serialError('selection', error);
    }
    if (this.closed) return;
    // A Windows driver may still be releasing the handle from the last connection.
    for (let attempt = 0; ; attempt++) {
      try {
        await port.open({ baudRate: 115200 });
        break;
      } catch (error) {
        if (this.closed) return;
        if (!(error instanceof Error) || error.name !== 'NetworkError') throw serialError('open', error);
        if (attempt >= 2) {
          const native = await this.fallback?.();
          if (!native) throw serialError('open', error);
          port = native;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)));
        if (this.closed) return;
      }
    }
    if (this.closed) { await port.close().catch(() => {}); return; }
    this.port = port;
    await port.setSignals?.({ dataTerminalReady: false, requestToSend: false }).catch(() => {});
    if (this.closed) return;
    if (port.addEventListener) {
      port.addEventListener('disconnect', lost, { once: true });
      this.stopListener = () => port.removeEventListener?.('disconnect', lost);
    }
    let reader: ReadableStreamDefaultReader<Uint8Array>;
    try {
      if (!port.readable || !port.writable) throw Error('Serial unavailable');
      reader = port.readable.getReader();
    } catch (error) {
      throw serialError('I/O', error);
    }
    this.reader = reader;
    const parse = createSerialParser(bytes => {
      if (this.closed || !this.ready) return;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      this.syncState.receive(view);
      const event = parseButton(view, this.previous);
      if (!event) return;
      this.previous = event.sequence;
      press(event.id, event.request);
    });
    this.ready = true;
    void (async () => {
      try {
        while (!this.closed) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) parse(value);
        }
      } catch {
        // read error triggers lost() below when not closed
      } finally {
        reader.releaseLock();
        this.reader = undefined;
        if (!this.closed) lost();
        else this.closePort();
      }
    })();
  }

  async identify(frame: Uint8Array) {
    const id = await this.withWriter(write => this.syncState.waitForBoard(frame, () => this.closed, write));
    this.boardReady = true;
    return id;
  }

  matches(buttons: ButtonInfo[], pageCount?: number, grid = defaultGrid) {
    return !this.writing && this.syncState.matches(buttons, pageCount, grid);
  }

  async replyLevel(packet: Uint8Array) {
    while (this.writing && !this.closed) await new Promise(resolve => setTimeout(resolve, 20));
    if (!this.closed) await this.withWriter(write => write(packet));
  }

  async broadcastName(name?: string) {
    if (!this.boardReady) throw Error('Not ready');
    return this.withWriter(write => this.syncState.broadcastName(write, name));
  }

  async sync(buttons: ButtonInfo[], frame: Uint8Array, colors?: DeckColors) {
    if (!this.ready || this.writing || this.closed) return;
    await this.withWriter(async write => {
      if (!this.boardReady) {
        await this.syncState.waitForBoard(frame, () => this.closed, write);
        if (this.closed) return;
        this.boardReady = true;
      }
      await this.syncState.send(buttons, frame, colors, () => this.closed, write);
    });
  }

  private async withWriter<T>(action: (write: Write) => Promise<T>) {
    const writable = this.port?.writable;
    if (!writable || this.writing || this.closed) throw Error('Not ready');
    const writer = writable.getWriter();
    this.writing = true;
    try {
      return await action(bytes => writer.write(encodeSerialFrame(bytes)));
    } finally {
      writer.releaseLock();
      this.writing = false;
      if (this.closed) this.closePort();
    }
  }

  close() {
    this.closed = true;
    this.syncState.cancel();
    this.ready = false;
    this.stopListener?.();
    void this.reader?.cancel().catch(() => {});
    this.closePort();
  }

  private closePort() {
    if (this.reader || this.writing) return;
    const port = this.port;
    this.port = undefined;
    void port?.close().catch(() => {});
  }
}
