import { checkShortcut } from '../../shared/shortcut.ts';
import { checkPluginId } from '../../shared/plugins.ts';
import { checkDisplay, type Display } from '../../shared/status.ts';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { buttonCount, checkControl, type Control, checkId, checkLabel } from '../../shared/deck.ts';

export function checkIcon(image: unknown): asserts image is string {
  if (typeof image !== 'string' || image.length > 32768 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(image))
    throw Error('Invalid button icon');
  const bytes = Buffer.from(image.slice('data:image/png;base64,'.length),'base64');
  // Check the PNG signature, IHDR dimensions and IEND before storing a renderer upload.
  if (bytes.length < 45 || bytes.toString('hex',0,16) !== '89504e470d0a1a0a0000000d49484452' ||
      bytes.readUInt32BE(16) !== 64 || bytes.readUInt32BE(20) !== 64 ||
      bytes.toString('hex',bytes.length-12) !== '0000000049454e44ae426082') throw Error('Expected a 64px PNG');
}

export type Slot = { id: number; label: string; customIcon?: string } & (
  { shortcut: string; plugin?: never; path?: never; control?: never; display?: never } |
  { shortcut?: never; plugin: string; path?: never; control?: never; display?: never } |
  { shortcut?: never; path: string; plugin?: never; control?: never; display?: never } |
  { shortcut?: never; control: Control; plugin?: never; path?: never; display?: never } |
  { shortcut?: never; display: Display; plugin?: never; path?: never; control?: never });
export class DeckRepository {
  private file: string;
  constructor(file: string) { this.file = file; }

  read(): Slot[] {
    let raw: string;
    try { raw = readFileSync(this.file, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const data = JSON.parse(raw);
    if (data.version !== 1 || !Array.isArray(data.buttons) || data.buttons.length > buttonCount) throw Error('Invalid settings');
    const ids = new Set<number>();
    return data.buttons.map(({ id, label, path, control, display, plugin, shortcut, customIcon }: Slot) => {
      checkId(id);
      checkLabel(label);
      if (customIcon !== undefined) checkIcon(customIcon);
      const base = { id, label, ...(customIcon ? { customIcon } : {}) };
      if (ids.has(id)) throw Error('Invalid button');
      ids.add(id);
      if (shortcut !== undefined) {
        checkShortcut(shortcut);
        if ([plugin, path, control, display].some(v => v !== undefined)) throw Error('Ambiguous shortcut');
        return { ...base, shortcut };
      }
      if (plugin !== undefined) {
        checkPluginId(plugin);
        if (control !== undefined || path !== undefined || display !== undefined) throw Error('Ambiguous plugin');
        return { ...base, plugin };
      }
      if (display !== undefined) {
        checkDisplay(display);
        if (control !== undefined || path !== undefined) throw Error('Ambiguous target');
        return { ...base, display };
      }
      if (control !== undefined) {
        checkControl(control);
        if (path !== undefined) throw Error('Ambiguous target');
        return { ...base, control };
      }
      if (typeof path !== 'string' || !isAbsolute(path)) throw Error('Invalid path');
      return { ...base, path };
    });
  }

  save(buttons: Slot[]) {
    const temp = this.file + '.tmp';
    writeFileSync(temp, JSON.stringify({ version: 1, buttons }), { mode: 0o600 });
    renameSync(temp, this.file);
  }
}
