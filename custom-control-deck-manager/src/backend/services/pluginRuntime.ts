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
    resolve(data.result);
  }
};
window.invoke = (input) => new Promise(resolve => {
  if (broken) return resolve('failed');
  const id = ++sequence;
  const timer = setTimeout(() => { pending.delete(id); resolve('failed'); }, 12000);
  const limit = input.event === 'onRender' ? 6400 : 64;
  pending.set(id, result => {
    clearTimeout(timer);
    resolve(typeof result === 'string' && result.length <= limit ? result : 'failed');
  });
  worker.postMessage({id, input});
});
window.readVisuals = () => visuals;
`;
const worker = `
import * as plugin from './index.js';
let settings;
async function render(context, input) {
  const width = input.portrait ? 120 : 160, height = input.portrait ? 160 : 120;
  const surface = new OffscreenCanvas(width, height);
  const canvas = surface.getContext('2d', {willReadFrequently:true});
  const [background, surfaceColor, accent, text] = input.palette;
  canvas.fillStyle = background;
  canvas.fillRect(0,0,width,height);
  canvas.fillStyle = text;
  canvas.textAlign = 'center';
  canvas.textBaseline = 'middle';
  await plugin.onRender({...context, canvas, width, height, layout:input.layout,
    theme:{background, surface:surfaceColor, accent, text}, language:input.language,
    font:input.font, gesture:input.gesture, now:new Date()});
  const colors = input.palette.map(c => [1,3,5].map(i => parseInt(c.slice(i,i+2),16)));
  const pixels = canvas.getImageData(0,0,width,height).data;
  const packed = new Uint8Array(width*height/4);
  for (let i=0; i<width*height; i++) {
    let best = Infinity, index = 0;
    for (let k=0; k<4; k++) {
      const c = colors[k];
      const distance = (pixels[i*4]-c[0])**2 + (pixels[i*4+1]-c[1])**2 + (pixels[i*4+2]-c[2])**2;
      if (distance < best) { best = distance; index = k; }
    }
    if (pixels[i*4+3]) packed[i>>2] |= index << ((i&3)*2);
  }
  return btoa(String.fromCharCode(...packed));
}
const setButton = (action, {icon, color}) => postMessage({type:'update', action, icon, color});
self.onmessage = async ({data:{id,input}}) => {
  try {
    if (input.event === 'onStart') settings = Object.freeze(input.settings);
    const context = { settings, setButton, action: input.action, running: input.running };
    const handler = plugin[input.event];
    const result = input.event === 'onRender' ? await render(context, input) : handler ? await handler(context) : input.event === 'onStart' ? 'ok' : 'failed';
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

  async render(input: object) {
    await this.limited(this.ready ??= this.open());
    const result = await this.limited(this.dispatch({ ...input, event:'onRender' }));
    if (!/^[A-Za-z0-9+/]{6400}$/.test(result)) throw Error('Invalid canvas');
    return result;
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
