import type { Field } from './pluginSdk.ts';

export type Plugin = {
  version?: 2;
  fields?: Field[];
  origins?: string[];
  processName?: string;
  probe?: boolean;
  locales?: Record<string, Record<string, string>>;
  id: string;
  name: string;
  description?: Record<string, string>;
  idle?: { layout: string; label: string; interval?: number; interactive?: boolean }[];
  actions: { id: string; label: string; key?: string; icon?: string; shortcut?: string }[];
};

const recordingRequests = new Set(['StartRecord', 'PauseRecord', 'ResumeRecord', 'ToggleRecordPause', 'StopRecord']);

export function checkPluginId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9-]{0,31}\.[a-zA-Z][a-zA-Z0-9-]{0,31}$/.test(value))
    throw Error('Invalid plugin action');
}

export function parsePlugin(raw: unknown): Plugin {
  if (!raw || typeof raw !== 'object') throw Error('Invalid plugin');
  const { id, name, actions, version, description } = raw as Record<string, unknown>;
  const title = (s: unknown) => typeof s === 'string' && s.length <= 32 && s.trim() && !/\p{C}/u.test(s);
  if (id === 'constructor' || version !== 1 || typeof id !== 'string' || !title(name) ||
      !Array.isArray(actions) || !actions.length || actions.length > 16) throw Error('Invalid plugin');
  const translations: Record<string, string> = {};
  if (description !== undefined) {
    if (!description || typeof description !== 'object' || Array.isArray(description) ||
        !Object.hasOwn(description, 'en')) throw Error('Missing English plugin description');
    for (const [lang, text] of Object.entries(description)) {
      if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang) || typeof text !== 'string' ||
          !text.trim() || text.length > 512 || /\p{C}/u.test(text.replace(/\r?\n/g, '')))
        throw Error('Invalid plugin description');
      translations[lang] = text;
    }
  }
  const seen = new Set<string>();
  const keys = new Set<string>();
  const parsed = actions.map(action => {
    if (typeof action?.id !== 'string' || seen.has(action.id) || !title(action.label)) throw Error('Invalid action');
    checkPluginId(id + '.' + action.id);
    seen.add(action.id);
    if (id === 'obs') {
      if (!recordingRequests.has(action.id) || action.key !== undefined) throw Error('Invalid recording action');
      return { id: action.id, label: action.label };
    }
    if (id === 'discord' && !['mute','deafen'].includes(action.id)) throw Error('Invalid Discord action');
    if (typeof action.key !== 'string' || !/^[A-Z0-9]$/.test(action.key) || keys.has(action.key)) throw Error('Invalid shortcut');
    keys.add(action.key);
    return { id: action.id, label: action.label, key: action.key };
  });
  return { id, name: String(name), actions: parsed, ...(description ? { description: translations } : {}) };
}

export function lookup(plugins: Plugin[], ref: string) {
  const [id, actionId, extra] = ref.split('.');
  if (extra !== undefined) return null;
  const plugin = plugins.find(p => p.id === id);
  const action = plugin?.actions.find(a => a.id === actionId);
  return plugin && action ? { plugin, action, file: plugin.name + ' · ' + action.label } : null;
}
