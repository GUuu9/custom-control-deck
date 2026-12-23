import { t, setLanguage } from '../../shared/language.ts';
import { profileFile } from './profile.ts';
import { FirmwareService } from '../services/firmware.service.ts';
import { WindowsSerial } from '../services/windowsSerial.ts';
import { permitsPort, portKey, savedPortId } from './serialPort.ts';
import { BluetoothSearch } from './bluetoothSearch.ts';
import { BrowserWindow, dialog, Menu, Tray, nativeImage, app } from 'electron';
import { realpath, lstat, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import type { Disposable } from './lifecycle/lifecycle.contract.ts';

export class WindowService implements Disposable {
  window: BrowserWindow | undefined;
  pageUrl = '';
  private tray?: Tray;
  private readonly icon = nativeImage.createFromPath(fileURLToPath(
    new URL('../../../src/frontend/resource/appIcon.png', import.meta.url)));
  private quitting = false;
  private selectedPort?: Electron.SerialPort;
  private savedPort = '';
  private updatePort = '';

  private savedBle = '';
  private restoring: 'ble' | 'serial' | null = null;

  async rememberBle() {
    const id = this.bluetooth.selected;
    if (!id) return false;
    if (id !== this.savedBle) {
      await writeFile(profileFile(app.getPath('userData'), '-ble'), JSON.stringify(id), { mode: 0o600 });
      this.savedBle = id;
    }
    return true;
  }

  async restoreDevice(kind: unknown) {
    const contents = this.window?.webContents;
    if (this.firmware.flashing || !contents || contents.getURL() !== this.pageUrl || this.restoring ||
        (kind !== 'ble' && kind !== 'serial')) return false;
    if (!(kind === 'ble' ? this.savedBle : this.updatePort || this.savedPort)) return false;
    this.restoring = kind;
    try {
      // A fixed event starts the chooser in the local page. Never inject device data.
      const started = await contents.executeJavaScript(kind === 'ble'
        ? "!window.dispatchEvent(new Event('custom-control-deck-restore-ble',{cancelable:true}))"
        : "!window.dispatchEvent(new Event('custom-control-deck-restore-serial',{cancelable:true}))", true);
      if (!started) this.restoring = null;
      return !!started;
    } catch (error) {
      this.restoring = null;
      throw error;
    }
  }

  readonly windowsSerial = new WindowsSerial();
  readonly firmware = new FirmwareService();
  async firmwareRequest(input: unknown) {
    const port = this.selectedPort;
    const result = await this.firmware.handle(input,port,() => this.windowsSerial.close());
    if (port && result && typeof result === 'object' && 'ok' in result && result.ok) this.updatePort = portKey(port);
    return result;
  }

  openSerial() {
    if (this.firmware.flashing) return null;
    return this.windowsSerial.open(this.selectedPort?.portName);
  }

  async rememberPort() {
    if (!this.selectedPort) return false;
    const key = portKey(this.selectedPort);
    if (!key) return false;
    if (key === this.savedPort) return true;
    await writeFile(profileFile(app.getPath('userData'), '-port'), key, { mode: 0o600 });
    this.savedPort = key;
    return true;
  }
  readonly bluetooth = new BluetoothSearch();
  private answer?: (response: { confirmed: boolean; pin?: string }) => void;

  get pairing() { return !!this.answer; }

  cancelBluetooth() {
    this.restoring = null;
    this.windowsSerial.close();
    this.selectedPort = undefined;
    this.updatePort = '';
    this.bluetooth.cancel();
    this.answer?.({ confirmed: false });
    this.answer = undefined;
    return true;
  }

  enterPin(input: unknown) {
    if (!this.answer || typeof input !== 'string' || !/^\d{6}$/.test(input)) throw Error('Invalid pairing request');
    this.answer({ confirmed: true, pin: input });
    this.answer = undefined;
    return true;
  }
  private disposed = false;

  async open(page: string, preload: string): Promise<void> {
    if (this.disposed || this.window) throw new Error('Window is unavailable');
    if (!(await lstat(path.dirname(page))).isDirectory() || !(await lstat(page)).isFile() || !(await lstat(preload)).isFile()) throw new Error('Invalid application files');
    const root = await realpath(path.dirname(page));
    this.savedPort = await readFile(profileFile(app.getPath('userData'), '-port'), 'utf8').catch(() => '');
    const saved = await readFile(profileFile(app.getPath('userData'), '-ble'), 'utf8')
      .then(raw => JSON.parse(raw) as unknown).catch(() => null);
    if (typeof saved === 'string' && saved.length <= 256) this.savedBle = saved;
    const expected = await realpath(page);
    if (path.dirname(expected) !== root) throw new Error('Invalid application page');
    this.pageUrl = pathToFileURL(expected).href;
    if (!app.isPackaged) app.dock?.setIcon(this.icon);
    const window = new BrowserWindow({ icon: this.icon, width: 1120, height: 740, show: false, webPreferences: {
      enableBlinkFeatures: 'WebBluetoothGetDevices',
      backgroundThrottling: false, preload, nodeIntegration: false, contextIsolation: true, sandbox: true,
      webSecurity: true, webviewTag: false, allowRunningInsecureContent: false,
    } });
    this.window = window;
    window.webContents.on('render-process-gone', () => this.windowsSerial.close());
    window.webContents.on('did-start-loading', () => this.windowsSerial.close());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('will-redirect', event => event.preventDefault());
    window.webContents.on('will-attach-webview', event => event.preventDefault());
    window.webContents.on('select-bluetooth-device', (event, devices, done) => {
      event.preventDefault();
      this.bluetooth.update(devices, done);
      if (this.restoring === 'ble' && this.bluetooth.chooseSaved(this.savedBle)) this.restoring = null;
    });
    const session = window.webContents.session;
    if (process.platform === 'win32') {
      session.setBluetoothPairingHandler((details, callback) => {
        if (details.frame !== window.webContents.mainFrame || details.deviceId !== this.bluetooth.selected ||
            details.pairingKind !== 'providePin' || this.answer) {
          callback({ confirmed: false });
          return;
        }
        this.answer = callback;
      });
    }
    session.on('select-serial-port', (event, portList, webContents, callback) => {
      event.preventDefault();
      if (this.firmware.flashing || webContents !== window.webContents || webContents.getURL() !== this.pageUrl || !portList.length) {
        callback('');
        return;
      }
      if (this.restoring === 'serial') {
        this.restoring = null;
        const id = savedPortId(portList, this.updatePort || this.savedPort);
        this.updatePort = '';
        this.selectedPort = portList.find(port => port.portId === id);
        callback(id);
        return;
      }
      this.updatePort = '';
      const choices = portList.slice(0, 8);
      void dialog.showMessageBox(window, {
        message: t("Choose a USB serial port"),
        buttons: [...choices.map(p => (p.displayName ? p.displayName + ' · ' : '') + p.portName), t("Cancel")],
        cancelId: choices.length, defaultId: choices.length,
      }).then(({ response }) => {
        const port = choices[response];
        this.selectedPort = port;
        callback(port?.portId ?? '');
      }, () => callback(''));
    });
    session.setPermissionRequestHandler((contents, permission, callback) =>
      callback(permission === 'local-fonts' && contents === window.webContents && contents.getURL() === this.pageUrl));
    session.setPermissionCheckHandler((webContents, permission) =>
      webContents === window.webContents && webContents.getURL() === this.pageUrl && (permission === 'serial' || permission === 'local-fonts'));
    session.setDevicePermissionHandler(({ deviceType, device }) =>
      deviceType === 'serial' && 'portName' in device && permitsPort(device, this.selectedPort, this.savedPort));
    // file pages must not gain access to source, secrets, or another local directory.
    session.webRequest.onBeforeRequest((details, callback) => {
      void (async () => {
        if (details.url.startsWith('blob:')) return details.webContentsId === window.webContents.id &&
          window.webContents.getURL() === this.pageUrl && details.method === 'GET';
        if (!details.url.startsWith('file:')) return false;
        const file = await realpath(fileURLToPath(new URL(details.url)));
        const relative = path.relative(root, file);
        return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative)
          && !relative.split(path.sep).some(part => part.startsWith('.'));
      })().then(allowed => callback({ cancel: !allowed }), () => callback({ cancel: true }));
    });
  }

  setUiLanguage(input: unknown) {
    setLanguage(input);
    this.updateTrayMenu();
    return true;
  }

  private updateTrayMenu() {
    this.tray?.setContextMenu(Menu.buildFromTemplate([
      { label: t("Open Custom Control Deck"), click: () => { this.window?.show(); this.window?.focus(); } },
      { label: t("Quit"), click: () => app.quit() },
    ]));
  }

  async show(): Promise<void> {
    const window = this.window;
    if (this.disposed || !window || window.isDestroyed()) throw new Error('Window is unavailable');
    await window.loadURL(this.pageUrl);
    if (this.disposed || window.isDestroyed()) return;
    window.show();
    const size = process.platform === 'darwin' ? 18 : 16;
    this.tray = new Tray(this.icon.resize({ width: size, height: size, quality: 'best' }));
    this.tray.setToolTip('Custom Control Deck');
    const show = () => { window.show(); window.focus(); };
    this.updateTrayMenu();
    this.tray.on('click', show);
    app.on('activate', show);
    app.on('before-quit', () => { this.quitting = !this.firmware.flashing; });
    window.on('close', event => {
      if (!this.quitting && !this.disposed) { event.preventDefault(); window.hide(); }
    });
  }

  dispose(): void {
    this.disposed = true;
    this.cancelBluetooth();
    this.tray?.destroy();
    if (this.window && !this.window.isDestroyed()) {
      if (process.platform === 'win32') this.window.webContents.session.setBluetoothPairingHandler(null);
      this.window.webContents.session.webRequest.onBeforeRequest(null);
      this.window.destroy();
    }
    this.window = undefined;
  }
}
export function createWindowService(deps: Record<string, never> = {}): WindowService { return new WindowService(); }
