import { execFile } from 'node:child_process';
import { lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { legacyPackage } from './pluginLegacy.ts';
import { lookup, type Plugin } from '../../shared/plugins.ts';
import { parsePackage, validValue, type Catalog, type Package, type Values, type Visual } from '../../shared/pluginSdk.ts';
import { t } from '../../shared/language.ts';
import { readPackage } from './pluginPackage.ts';
import { PluginRuntime } from './pluginRuntime.ts';
import { sendShortcut } from './shortcut.ts';

type Installed = Package & { values: Values };
const execute = promisify(execFile);

async function running(name: string) {
  if (process.platform === 'darwin') {
    try { await execute('/usr/bin/pgrep', ['-x', name], { timeout: 2000 }); return true; }
    catch { return false; }
  }
  if (process.platform !== 'win32') return false;
  const { stdout } = await execute(join(process.env.SystemRoot ?? 'C:\\Windows','System32','tasklist.exe'),
    ['/FI','IMAGENAME eq '+name+'.exe','/NH'], { windowsHide:true, timeout:3000 });
  return stdout.toLowerCase().includes(name.toLowerCase()+'.exe');
}

export class PluginService {
  private dir: string;
  private items: Installed[] = [];
  private catalogDamaged = false;
  private runtimes = new Map<string, Promise<PluginRuntime>>();
  private screens = new Map<'device'|'preview',string>();
  private failed = new Set<string>();
  private examples: string;
  constructor(dir: string, examples = fileURLToPath(new URL('../../../examples/plugins/', import.meta.url))) {
    this.dir = dir;
    this.examples = examples;
    let stored: string;
    try { stored = readFileSync(join(dir, 'shortcuts.json'), 'utf8'); }
    catch (error) {
      this.catalogDamaged = (error as NodeJS.ErrnoException).code !== 'ENOENT';
      return;
    }
    try {
      const data: unknown = JSON.parse(stored);
      if (!Array.isArray(data)) throw Error('Invalid catalog');
      for (const raw of data) {
        if (raw?.plugin?.version === 2) {
          const pack = parsePackage(raw);
          this.add({ ...pack, values: this.validate(pack.plugin, raw.values, true) });
        } else {
          const pack = legacyPackage(raw, this.examples, this.dir);
          this.add({ ...pack, values: this.validate(pack.plugin,pack.values,true) });
        }
      }
    } catch {
      // A missing adapter is different from a fresh install. Never overwrite a partial catalog.
      this.catalogDamaged = true;
    }
  }

  private validate(plugin: Plugin, raw: unknown, saved = false) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid settings');
    const result: Values = {};
    for (const f of plugin.fields ?? []) {
      const value = Object.hasOwn(raw, f.id) ? (raw as Values)[f.id] : f.default ?? '';
      if (!(saved && f.type === 'password' && typeof value === 'string' && value.length <= 8192) &&
          !validValue(f,value)) throw Error('Invalid setting');
      result[f.id] = value;
    }
    return result;
  }

  private add(pack: Installed) {
    const shortcuts = (p: Plugin) => p.actions.map(a => a.shortcut ?? (a.key && 'Ctrl+Alt+Shift+'+a.key)).filter(Boolean);
    const keys = shortcuts(pack.plugin);
    if (this.items.length >= 12 || this.items.some(({plugin}) => plugin.id === pack.plugin.id ||
        shortcuts(plugin).some(key => keys.includes(key)))) throw Error('Duplicate plugin or shortcut');
    this.items.push(pack);
  }

  private catalog(): Catalog {
    const settings: Catalog['settings'] = {};
    const plugins = this.items.map(({plugin,values}) => {
      const visible = { ...values };
      const hidden: string[] = [];
      for (const field of plugin.fields ?? []) if (field.type === 'password') {
        if (visible[field.id]) hidden.push(field.id);
        delete visible[field.id];
      }
      settings[plugin.id] = { values:visible, protected:hidden };
      return plugin;
    });
    const result = { plugins, settings };
    if (Buffer.byteLength(JSON.stringify(result)) > 60000) throw Error('Catalog too large');
    return result;
  }

  private save() {
    const catalog = this.catalog();
    const path = join(this.dir,'shortcuts.json');
    const data = this.items.map(item => item.plugin.version === 2 ? item : { version:1, ...item.plugin });
    writeFileSync(path+'.tmp',JSON.stringify(data),{mode:0o600});
    renameSync(path+'.tmp',path);
    return catalog;
  }

  private async choose() {
    const { dialog } = await import('electron');
    const choice = await dialog.showOpenDialog({ properties:['openFile'], filters:[{name:'Plugin',extensions:['json']}] });
    if (choice.canceled) return;
    const path = choice.filePaths[0];
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 65536) throw Error('Invalid plugin file');
    const raw = JSON.parse(readFileSync(path,'utf8'));
    if (raw.version !== 1 && basename(path) !== 'manifest.json') throw Error('Choose manifest.json');
    if (raw.version === 1 && stat.size > 16384) throw Error('Shortcut file too large');
    const pack = raw.version === 1 ? legacyPackage(raw,this.examples) : readPackage(dirname(path));
    const p = pack.plugin;
    const detail = [
      p.version === 2 ? t('Runs JavaScript in a sandbox. Install only trusted plugins.') : '',
      ...(p.origins ?? []), ...(p.processName ? [t('Check running app · {0}',p.processName)] : []),
      ...(p.fields ?? []).filter(f => f.type === 'password').map(f => t('Access saved secret · {0}', f.label)),
      ...(p.idle ?? []).map(view => view.label),
      ...p.actions.map(a => a.label + ' · ' + (a.shortcut ?? (a.key ? 'Ctrl+Alt+Shift+'+a.key : a.id))),
    ].filter(Boolean).join('\n');
    const result = await dialog.showMessageBox({ type:'question', message:t('Add the {0} plugin?', p.name),
      detail, buttons:[t('Cancel'),t('＋ Add')], cancelId:0, defaultId:0 });
    if (result.response !== 1) return;
    return { ...pack, values:this.validate(p,{}) };
  }

  find(ref: string) { return lookup(this.items.map(item => item.plugin), ref); }

  async configure(input: unknown, used: string[]) {
    if (!input || typeof input !== 'object') throw Error('Invalid plugin request');
    const { op, id, values, refs } = input as Record<string,unknown>;
    if (op === 'list') {
      if (this.catalogDamaged) throw Error('Invalid catalog');
      return this.catalog();
    }
    if (op === 'visuals') {
      if (!Array.isArray(refs) || refs.length > 48 || refs.some(r => typeof r !== 'string' || !used.includes(r)))
        throw Error('Invalid references');
      return this.visuals(refs);
    }
    const item = this.items.find(x => x.plugin.id === id);
    if ((op === 'render' || op === 'releaseScreen') && item && !this.catalogDamaged) {
      const { slot } = input as Record<string,unknown>;
      if (slot !== 'preview' && slot !== 'device') throw Error('Invalid screen slot');
      if (op === 'releaseScreen') {
        if (this.screens.get(slot) === item.plugin.id) {
          this.screens.delete(slot);
          if (![...this.screens.values()].includes(item.plugin.id) && !used.some(r => r.startsWith(item.plugin.id+'.')))
            this.stop(item.plugin.id);
        }
        return true;
      }
      const { layout, portrait, palette, language, font, gesture } = input as Record<string,unknown>;
      const view = item.plugin.idle?.find(v => v.layout === layout);
      if (!view || typeof portrait !== 'boolean' || !Array.isArray(palette) || palette.length !== 4 ||
          !palette.every(c => typeof c === 'string' && /^#[a-f0-9]{6}$/i.test(c)) ||
          typeof language !== 'string' || !/^[a-z]{2,3}$/.test(language) ||
          typeof font !== 'string' || font.length > 256 ||
          (gesture !== null && (!view.interactive || !Array.isArray(gesture) || gesture.length !== 4 ||
            !gesture.every((v,i) => Number.isInteger(v) && v >= 0 && v < ((i%2 === 0) === portrait ? 120 : 160)))))
        throw Error('Invalid render request');
      this.screens.set(slot,item.plugin.id);
      const instance = this.runtime(item);
      try {
        return await (await instance).render({ layout, portrait, palette, language, font, gesture });
      } catch (error) {
        if (this.runtimes.get(item.plugin.id) === instance) this.stop(item.plugin.id);
        throw error;
      }
    }
    if (op === 'probe' && item?.plugin.probe) {
      try { return await this.invoke(item,'onTest',''); }
      finally { if (![...this.screens.values()].includes(item.plugin.id) && !used.some(ref => ref.startsWith(item.plugin.id+'.'))) this.stop(item.plugin.id); }
    }
    if (this.catalogDamaged) throw Error('Invalid catalog');
    let install: Installed | undefined;
    let next: Values | undefined;
    if (op === 'install') {
      if (Object.keys(input).length !== 1) throw Error('Installation requires the file picker');
      install = await this.choose();
      if (!install) return this.catalog();
    } else if (op === 'settings' && item) {
      next = this.validate(item.plugin, values);
      for (const f of item.plugin.fields ?? []) if (f.type === 'password') {
        if (!Object.hasOwn(values as object,f.id)) next[f.id] = item.values[f.id];
        else if (next[f.id]) {
          const { safeStorage } = await import('electron');
          if (!await safeStorage.isAsyncEncryptionAvailable()) throw Error('No secure storage');
          next[f.id] = (await safeStorage.encryptStringAsync(String(next[f.id]))).toString('base64');
        }
      }
    } else if (op !== 'remove' || !item || used.some(ref => ref.split('.')[0] === id)) throw Error('Invalid plugin request');
    const previous = this.items;
    this.items = previous.slice();
    try {
      if (install) this.add(install);
      else if (item && previous.includes(item)) {
        if (next) this.items[previous.indexOf(item)] = { ...item, values:next };
        else this.items.splice(previous.indexOf(item),1);
      } else throw Error('Plugin changed');
      const result = this.save();
      if (item) {
        if (!next) for (const [slot,plugin] of this.screens) if (plugin === item.plugin.id) this.screens.delete(slot);
        this.stop(item.plugin.id);
      }
      return result;
    } catch (error) { this.items = previous; throw error; }
  }

  private runtime(item: Installed) {
    const id = item.plugin.id;
    if (!this.runtimes.has(id)) this.runtimes.set(id, (async () => {
      const settings = { ...item.values };
      for (const f of item.plugin.fields ?? []) if (f.type === 'password' && settings[f.id]) {
        const { safeStorage } = await import('electron');
        settings[f.id] = (await safeStorage.decryptStringAsync(Buffer.from(String(settings[f.id]), 'base64'))).result;
      }
      return new PluginRuntime(item,settings);
    })());
    return this.runtimes.get(id)!;
  }

  private stop(id: string) {
    void this.runtimes.get(id)?.then(r => r.dispose(), () => {});
    this.runtimes.delete(id);
    this.failed.delete(id);
  }
  stopUnused(refs: string[]) {
    for (const id of this.runtimes.keys()) {
      if (![...this.screens.values()].includes(id) && !refs.some(ref => ref.startsWith(id+'.'))) this.stop(id);
    }
  }

  dispose() { this.screens.clear(); this.stopUnused([]); }

  private async visuals(refs: string[]) {
    const result: Record<string,Visual> = {};
    await Promise.all(this.items.map(async item => {
      const {id,version} = item.plugin;
      const active = refs.filter(ref => ref.startsWith(id+'.'));
      if (!active.length || !version) return;
      const fallback = () => {
        for (const a of item.plugin.actions) {
          const ref = id+'.'+a.id;
          if (active.includes(ref) && a.icon) result[ref] = {path:item.icons[a.icon]};
        }
      };
      if (this.failed.has(id)) return fallback();
      try {
        const state = await (await this.runtime(item)).visuals();
        for (const ref of active) result[ref] = state[ref.split('.')[1]] ?? {};
      } catch { this.stop(id); this.failed.add(id); fallback(); }
    }));
    return Object.fromEntries(refs.filter(ref => result[ref]).map(ref => [ref,result[ref]]));
  }

  private async invoke(item: Installed, event: 'onTest'|'onPress', action: string) {
    const p = item.plugin;
    try {
      this.failed.delete(p.id);
      const runtime = await this.runtime(item);
      const result = await runtime.invoke(event,action,p.processName ? await running(p.processName) : undefined);
      if (!this.items.includes(item)) return 'pluginMissing';
      const shortcut = p.actions.find(a => a.id === action)?.shortcut;
      if (result === 'shortcut' && event === 'onPress' && shortcut) return await sendShortcut(shortcut);
      const messages = Object.fromEntries(Object.entries(p.locales ?? {}).flatMap(([lang,dict]) =>
        Object.hasOwn(dict,result) ? [[lang,dict[result]]] : []));
      if (messages.en) return { pluginMessage: messages };
      return result === 'ok' ? 'pluginDone' : 'pluginFailed';
    } catch { this.stop(p.id); this.failed.add(p.id); return 'pluginFailed'; }
  }

  async run(ref: string) {
    const entry = this.find(ref);
    if (!entry) return 'pluginMissing';
    if (entry.action.key) return sendShortcut('Ctrl+Alt+Shift+'+entry.action.key);
    return this.invoke(this.items.find(i => i.plugin === entry.plugin)!, 'onPress', entry.action.id);
  }
}
