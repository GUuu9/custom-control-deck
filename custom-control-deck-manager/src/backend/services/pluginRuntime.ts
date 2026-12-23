import { randomUUID } from 'node:crypto';
import type { WebContentsView } from 'electron';
import type { Package, Values, Visual } from '../../shared/pluginSdk.ts';

// The page owns the bridge. Only the dedicated module worker imports package code.
const bridge = `
const worker = new Worker('/worker.js', { type: 'module' });
const pending = new Map();
const visuals = Object.create(null);
let sequence = 0;
let broken = false;
worker.onerror = () => {
  broken = true;
  for (const resolve of pending.values()) resolve('failed');
  pending.clear();
};
worker.onmessage = ({data}) => {
  if (!data || typeof data !== 'object') return;
  if (data.type === 'update') {
    if (typeof data.action === 'string' && data.action.length <= 32 &&
        (Object.hasOwn(visuals,data.action) || Object.keys(visuals).length < 16)) {
      visuals[data.action] = {
        icon: typeof data.icon === 'string' ? data.icon.slice(0,32) : '',
        color: typeof data.color === 'string' ? data.color.slice(0,7) : ''
      };
    }
    return;
  }
  const resolve = pending.get(data.id);
  if (resolve) {
    pending.delete(data.id);
    resolve(typeof data.result === 'string' && data.result.length <= 64 ? data.result : 'failed');
  }
};
window.invoke = (input) => new Promise(resolve => {
  if (broken) return resolve('failed');
  pending.set(++sequence, resolve);
  worker.postMessage({id: sequence, input});
});
window.readVisuals = () => visuals;
`;
const worker = `
import * as plugin from './index.js';
let settings;
const setButton = (action, {icon, color}) => postMessage({type:'update', action, icon, color});
self.onmessage = async ({data:{id,input}}) => {
  try {
    if (input.event === 'onStart') settings = Object.freeze(input.settings);
    const context = { settings, setButton, action: input.action, running: input.running };
    const handler = plugin[input.event];
    const result = handler ? await handler(context) : input.event === 'onStart' ? 'ok' : 'failed';
    postMessage({id, result: result ?? 'ok'});
  } catch { postMessage({id, result:'failed'}); }
};
`;

export class PluginRuntime {
  private view?: WebContentsView;
  private ready?: Promise<void>;
  private closed = false;
  private readonly pack: Package;
  private readonly settings: Values;
  constructor(pack: Package, settings: Values) {
    this.pack = pack;
    this.settings = settings;
  }

  private async open() {
    const { WebContentsView, session } = await import('electron');
    if (this.closed) throw Error('Closed plugin');
    const origins = this.pack.plugin.origins!.map(o => o.replace('{port}', String(this.settings.port)));
    const isolated = session.fromPartition('deck-' + randomUUID(), { cache: false });
    isolated.setPermissionRequestHandler((_wc,_permission,done) => done(false));
    isolated.setPermissionCheckHandler(() => false);
    isolated.setDevicePermissionHandler(() => false);
    isolated.on('will-download', event => event.preventDefault());
    const base = 'http://localhost';
    const resources = new Map<string,string>([
      ['/', '<!doctype html><script src="/bridge.js"></script>'],
      ['/bridge.js', bridge], ['/worker.js', worker], ['/index.js', this.pack.source],
    ]);
    isolated.webRequest.onBeforeRequest((details, done) => {
      const url = new URL(details.url);
      done({ cancel: url.origin !== base && !origins.includes(url.origin) });
    });
    isolated.protocol.handle('http', request => {
      const url = new URL(request.url);
      if (origins.includes(url.origin)) {
        return isolated.fetch(request, { bypassCustomProtocolHandlers: true, redirect: 'error' });
      }
      const content = resources.get(url.pathname);
      if (url.origin !== base || !content || request.headers.has('service-worker')) return new Response(null,{status:403});
      const connections = origins.join(' ') || "'none'";
      const policy = "default-src 'none'; script-src 'self'; object-src 'none'; base-uri 'none'; " +
        (url.pathname === '/' ? "worker-src 'self'" : "worker-src 'none'; connect-src " + connections);
      return new Response(content, { headers: {
        'Content-Type': url.pathname === '/' ? 'text/html' : 'text/javascript',
        'Content-Security-Policy': policy, 'Cache-Control': 'no-store',
      } });
    });
    this.view = new WebContentsView({ webPreferences: {
      session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false,
      nodeIntegrationInWorker: false, webSecurity: true, devTools: false, backgroundThrottling: false,
    } });
    const wc = this.view.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', e => e.preventDefault());
    wc.once('destroyed', () => {
      isolated.protocol.unhandle('http');
      isolated.webRequest.onBeforeRequest(null);
      resources.clear();
    });
    await wc.loadURL(base + '/');
    if (await this.dispatch({ event: 'onStart', settings: this.settings }) !== 'ok') throw Error('Plugin startup failed');
  }

  private dispatch(input: object): Promise<string> {
    return this.view!.webContents.executeJavaScript('window.invoke(' + JSON.stringify(input) + ')');
  }

  private async limited<T>(task: Promise<T>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([task, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Plugin timeout')), 12000);
      })]);
    } finally { clearTimeout(timer); }
  }

  async invoke(event: 'onPress'|'onTest', action: string, running?: boolean) {
    await this.limited(this.ready ??= this.open());
    return this.limited(this.dispatch({ event, action, running }));
  }

  async visuals(): Promise<Record<string, Visual>> {
    await this.limited(this.ready ??= this.open());
    const state = await this.limited<Record<string,{ icon: string; color: string }>>(
      this.view!.webContents.executeJavaScript('window.readVisuals()'));
    const result: Record<string,Visual> = {};
    for (const a of this.pack.plugin.actions) {
      const update = state[a.id];
      const icon = update?.icon && Object.hasOwn(this.pack.icons, update.icon) ? update.icon : a.icon;
      result[a.id] = {
        ...(icon ? { path: this.pack.icons[icon] } : {}),
        ...(/^#[0-9a-f]{6}$/i.test(update?.color) ? { color: update.color } : {}),
      };
    }
    return result;
  }

  dispose() {
    this.closed = true;
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close();
  }
}
