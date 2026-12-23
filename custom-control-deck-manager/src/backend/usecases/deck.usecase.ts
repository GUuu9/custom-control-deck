import { checkShortcut, shortcutLabel } from '../../shared/shortcut.ts';
import { sendShortcut } from '../services/shortcut.ts';
import { checkPluginId } from '../../shared/plugins.ts';
import type { PluginService } from '../services/plugin.service.ts';
import { checkDisplay, displays } from '../../shared/status.ts';
import { basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { buttonCount, controls, levelMode, checkControl, checkId } from '../../shared/deck.ts';
import type { TargetService } from '../services/target.service.ts';
import { checkIcon, type DeckRepository } from '../repository/deck.repository.ts';

type Plugins = Pick<PluginService, 'find' | 'run' | 'configure'> & Partial<Pick<PluginService, 'stopUnused'>>;

export class DeckUsecase {
  private plugins?: Plugins;
  private repo: DeckRepository;
  private target: Pick<TargetService, 'pick' | 'check' | 'run' | 'control'> & Partial<Pick<TargetService, 'icon'>>;
  private pendingIcons = new Map<number, { token: string; image: string }>();
  private pending = new Map<number, { token: string; path: string }>();
  constructor(repo: DeckRepository, target: Pick<TargetService, 'pick' | 'check' | 'run' | 'control'> & Partial<Pick<TargetService, 'icon'>>, plugins?: Plugins) {
    this.plugins = plugins;
    this.repo = repo;
    this.target = target;
  }

  async handle(method: string, input: unknown) {
    if (method === 'pickTarget') {
      checkId(input);
      const path = await this.target.pick();
      if (!path) return null;
      const token = randomUUID();
      this.pending.set(input, { path, token });
      const icon = await this.target.icon?.(path) ?? undefined;
      return { file: basename(path), token, ...(icon ? { icon } : {}) };
    }
    if (method === 'buttonIcon' && input && typeof input === 'object' && 'id' in input) {
      const { id } = input;
      checkId(id);
      if ('image' in input) {
        checkIcon(input.image);
        const token = randomUUID();
        this.pendingIcons.set(id, { token, image:input.image });
        return token;
      }
      return this.repo.read().find(b => b.id === id)?.customIcon ?? null;
    }
    const buttons = this.repo.read();
    if (method === 'plugins' && this.plugins) {
      return this.plugins.configure(input, buttons.flatMap(b => b.plugin ? [b.plugin] : []));
    }
    if (method === 'listButtons') {
      return buttons.map(button => {
        const base = { id: button.id, ...(button.customIcon ? { hasCustomIcon: true } : {}) };
        if (button.shortcut !== undefined) return { ...base, shortcut: button.shortcut, file: shortcutLabel(button.shortcut) };
        if (button.plugin !== undefined) return { ...base, plugin: button.plugin, file: this.plugins?.find(button.plugin)?.file ?? button.plugin };
        if (button.display !== undefined) return { ...base, display: button.display, file: displays[button.display] };
        if (button.control !== undefined) return { ...base, control: button.control, file: controls[button.control] };
        return { ...base, file: basename(button.path) };
      });
    }
    if (method === 'buttonIcon') {
      checkId(input);
      const path = buttons.find(b => b.id === input)?.path;
      return path ? (await this.target.icon?.(path)) ?? null : null;
    }
    if (method === 'runButton') {
      if (!input || typeof input !== 'object' || !('id' in input)) throw Error('Invalid input');
      const { id } = input;
      checkId(id);
      const current = buttons.find(b => b.id === id);
      if (!current || current.display !== undefined) throw Error('Not executable');
      if ('level' in input || 'kind' in input) {
        const mode = levelMode(current.control);
        if (!mode || !('kind' in input) || input.kind !== (mode % 2 ? 1 : 2) || !('level' in input)) throw Error('Invalid level control');
        const value = input.level;
        if (value !== null && (typeof value !== 'number' || !Number.isInteger(value) ||
            value < (input.kind === 1 ? 0 : 5) || value > 100)) throw Error('Invalid level');
        return this.target.control(input.kind === 1 ? 'volume' : 'brightness', value);
      }
      if (current.shortcut !== undefined) return sendShortcut(current.shortcut);
      if (current.plugin !== undefined) return this.plugins?.run(current.plugin) ?? 'pluginMissing';
      if (current.control !== undefined) return (await this.target.control(current.control)) ?? true;
      await this.target.run(current.path);
      return true;
    }
    if (method !== 'saveButtons' || !Array.isArray(input) || !input.length || input.length > buttonCount) {
      throw Error('Invalid changes');
    }
    const next = new Map(buttons.map(button => [button.id, button]));
    const seen = new Set<number>();
    for (const change of input) {
      if (!change || typeof change !== 'object' || Array.isArray(change)) throw Error('Invalid change');
      const { iconToken, ...target } = change as Record<string, unknown>;
      const { id, token, control, display, plugin, shortcut, clear, sourceId = id } = target;
      checkId(id);
      if (seen.has(id)) throw Error('Duplicate slot');
      seen.add(id);
      if (clear === true) {
        if (Object.keys(change).length !== 2) throw Error('Ambiguous removal');
        next.delete(id);
        continue;
      }
      // Version 1 settings require a nonempty label even for icon-only buttons.
      const pendingIcon = this.pendingIcons.get(id);
      if (iconToken !== undefined && (!pendingIcon || pendingIcon.token !== iconToken)) throw Error('Invalid icon token');
      const base = { id, label:String(id), ...(iconToken && pendingIcon ? { customIcon:pendingIcon.image } : {}) };
      if (shortcut !== undefined) {
        checkShortcut(shortcut);
        if (Object.keys(target).length !== 2) throw Error('Ambiguous shortcut');
        next.set(id, { ...base, shortcut });
      } else if (plugin !== undefined) {
        checkPluginId(plugin);
        if (Object.keys(target).length !== 2 || !this.plugins?.find(plugin)) throw Error('Unknown plugin action');
        next.set(id, { ...base, plugin });
      } else if (display !== undefined) {
        checkDisplay(display);
        if (Object.keys(target).length !== 2) throw Error('Ambiguous display');
        next.set(id, { ...base, display });
      } else if (control !== undefined) {
        checkControl(control);
        if (token !== undefined) throw Error('Ambiguous target');
        next.set(id, { ...base, control });
      } else {
        checkId(sourceId);
        const pending = this.pending.get(sourceId);
        const path = token === null ? buttons.find(b => b.id === sourceId)?.path : pending && pending.token === token ? pending.path : undefined;
        if (!path) throw Error('Select a target');
        this.target.check(path);
        next.set(id, { ...base, path });
      }
    }
    const saved = [...next.values()];
    this.repo.save(saved);
    this.plugins?.stopUnused?.(saved.flatMap(b => b.plugin ? [b.plugin] : []));
    this.pendingIcons.clear();
    this.pending.clear();
    return true;
  }
}
