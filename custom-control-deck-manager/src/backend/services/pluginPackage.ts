import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePackage } from '../../shared/pluginSdk.ts';

export function readPackage(dir: string) {
  function read(file: string) {
    const path = join(dir, file);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 65536) throw Error('Invalid package file');
    return readFileSync(path, 'utf8');
  }
  const manifest = JSON.parse(read('manifest.json'));
  const locales: Record<string, unknown> = {};
  if (!Array.isArray(manifest.languages) || manifest.languages.length > 12 ||
      !lstatSync(join(dir,'locales')).isDirectory()) throw Error('Invalid languages');
  for (const lang of manifest.languages) {
    if (typeof lang !== 'string' || !/^[a-z]{2,3}$/.test(lang)) throw Error('Invalid language');
    locales[lang] = JSON.parse(read('locales/'+lang+'.json'));
  }
  const fields = JSON.parse(read('settings.json'));
  const icons = JSON.parse(read('icons.json'));
  const source = read('index.js');
  return parsePackage({ plugin: { ...manifest, fields, locales }, icons, source });
}
