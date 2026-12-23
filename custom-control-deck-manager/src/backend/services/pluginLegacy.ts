import type { Values } from '../../shared/pluginSdk.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePlugin } from '../../shared/plugins.ts';
import { readPackage } from './pluginPackage.ts';

// Only the bundled adapters may inherit credentials from version 1.
export function legacyPackage(raw: unknown, examples: string, dir?: string) {
  const plugin = parsePlugin(raw);
  if (plugin.id !== 'obs' && plugin.id !== 'discord') return { plugin, values:{}, source:'', icons:{} };
  const pack = readPackage(join(examples, plugin.id));
  const values: Values = {};
  if (dir && plugin.id === 'obs') {
    try {
      const old = JSON.parse(readFileSync(join(dir,'obs.json'),'utf8'));
      values.port = old.port;
      values.password = old.secret;
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  }
  pack.plugin.actions = plugin.actions.map(a => {
    const action = pack.plugin.actions.find(item => item.id === a.id);
    if (!action) throw Error('Unknown legacy action');
    return { ...action, label:a.label, ...(a.key ? { shortcut:'Ctrl+Alt+Shift+'+a.key } : {}) };
  });
  if (plugin.description) pack.plugin.description = plugin.description;
  return { ...pack, values };
}
