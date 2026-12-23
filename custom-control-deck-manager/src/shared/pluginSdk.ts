import { checkPluginId, type Plugin } from './plugins.ts';
import { checkShortcut } from './shortcut.ts';

export type Field = { id: string; label: string; type: 'number'|'password'|'text'|'checkbox'; default?: string|number|boolean; min?: number; max?: number };
export type Values = Record<string, string|number|boolean>;
export type Visual = { path?: string; color?: string };
export type Settings = { values: Values; protected: string[] };
export type Catalog = { plugins: Plugin[]; settings: Record<string, Settings> };
export type Package = { plugin: Plugin; source: string; icons: Record<string,string> };

function valid(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid SDK package');
}
function title(s: unknown, limit = 64): asserts s is string {
  valid(typeof s === 'string' && s.trim() && s.length <= limit && !/\p{C}/u.test(s));
}
export function validValue(field: Field, value: unknown) {
  if (field.type === 'checkbox') return typeof value === 'boolean';
  if (field.type === 'number') return typeof value === 'number' && Number.isInteger(value) &&
    value >= field.min! && value <= field.max!;
  return typeof value === 'string' && value.length <= 512;
}

export function parsePackage(raw: unknown): Package {
  valid(raw && typeof raw === 'object');
  const { plugin: p, source, icons } = raw as Package;
  valid(p?.version === 2 && typeof source === 'string' && source.trim() && source.length <= 65536);
  valid(typeof p.id === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(p.id) && p.id !== 'constructor');
  title(p.name, 32);
  if (p.idle !== undefined) {
    valid(Array.isArray(p.idle) && p.idle.length <= 8);
    const layouts = new Set<string>();
    for (const view of p.idle) {
      valid(typeof view?.layout === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(view.layout) && !layouts.has(view.layout));
      valid(view.interval === undefined || (Number.isInteger(view.interval) && view.interval >= 1 && view.interval <= 3600));
      valid(view.interactive === undefined || typeof view.interactive === 'boolean');
      title(view.label, 32);
      layouts.add(view.layout);
    }
  }
  valid(Array.isArray(p.actions) && (p.actions.length || p.idle?.length) && p.actions.length <= 16);
  valid(icons && typeof icons === 'object' && !Array.isArray(icons) && Object.keys(icons).length <= 32);
  for (const [name,path] of Object.entries(icons)) {
    valid(/^[a-zA-Z][\w-]{0,31}$/.test(name) && typeof path === 'string' && path.length <= 1024 &&
      /^[Mm][0-9MmZzLlHhVvCcSsQqTtAaEe., +\-]+$/.test(path));
  }
  const seen = new Set<string>();
  for (const a of p.actions) {
    title(a.label, 32);
    title(a.id, 32);
    checkPluginId(p.id + '.' + a.id);
    valid(!seen.has(a.id) && a.key === undefined);
    seen.add(a.id);
    if (a.icon !== undefined) valid(typeof a.icon === 'string' && Object.hasOwn(icons, a.icon));
    if (a.shortcut !== undefined) checkShortcut(a.shortcut);
  }
  valid(Array.isArray(p.fields) && p.fields.length <= 12);
  seen.clear();
  for (const f of p.fields) {
    title(f.label);
    title(f.id, 32);
    valid(/^[a-zA-Z]\w*$/.test(f.id) && !(f.id in Object.prototype) && !seen.has(f.id));
    seen.add(f.id);
    valid(['number','text','password','checkbox'].includes(f.type));
    if (f.type === 'number') valid(Number.isSafeInteger(f.min) && Number.isSafeInteger(f.max) && f.min! <= f.max!);
    if (f.type === 'password') valid(f.default === undefined);
    else valid(validValue(f, f.default));
  }
  valid(Array.isArray(p.origins) && p.origins.length <= 8);
  for (const origin of p.origins) {
    title(origin, 200);
    if (/^(?:wss?|http):\/\/127\.0\.0\.1:\{port\}$/.test(origin)) {
      valid(p.fields.some(f => f.id === 'port' && f.type === 'number' && f.min! >= 1 && f.max! <= 65535));
    } else {
      const url = new URL(origin);
      valid(url.origin === origin && (['https:', 'wss:'].includes(url.protocol) ||
        (['ws:', 'http:'].includes(url.protocol) && url.hostname === '127.0.0.1')));
    }
  }
  valid(p.probe === undefined || typeof p.probe === 'boolean');
  if (p.processName !== undefined) {
    title(p.processName);
    valid(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(p.processName));
  }
  valid(p.locales && !Array.isArray(p.locales) && Object.hasOwn(p.locales, 'en'));
  for (const [lang,dict] of Object.entries(p.locales)) {
    valid(/^[a-z]{2,3}$/.test(lang) && dict && typeof dict === 'object' && !Array.isArray(dict));
    for (const [key,value] of Object.entries(dict)) {
      title(key);
      valid(typeof value === 'string' && value.length <= 512);
      title(value.replace(/\r?\n/g,' '),512);
    }
  }
  const description = Object.fromEntries(Object.entries(p.locales).filter(([,d]) => d.description).map(([k,d]) => [k,d.description]));
  return { plugin: { ...p, description }, source, icons };
}
