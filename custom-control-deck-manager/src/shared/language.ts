import type { Plugin } from './plugins.ts';
import { defaultLanguage } from './locales/en.ts';
import { ko } from './locales/ko.ts';

export const languages = { en: 'English', ko: '한국어' };
export type Language = keyof typeof languages;
export { defaultLanguage };
const catalogs: Record<Exclude<Language, typeof defaultLanguage>, Readonly<Record<string, string>>> = { ko };
let current: Language = defaultLanguage;

export function resolveLanguage(saved: string | null): Language {
  return saved && Object.hasOwn(languages, saved) ? saved as Language : defaultLanguage;
}

export function setLanguage(value: unknown) {
  if (typeof value !== 'string' || !Object.hasOwn(languages, value)) throw Error('Invalid language');
  current = value as Language;
  return current;
}

export function t(source: string, ...values: (number | string)[]) {
  const catalog = current === defaultLanguage ? undefined : catalogs[current];
  const text = catalog && Object.hasOwn(catalog, source) ? catalog[source] : source;
  return values.length ? text.replace(/\{(\d+)\}/g, (token, index) => String(values[Number(index)] ?? token)) : text;
}

export function pluginDescription(description: Record<string, string>) {
  return description[current] ?? description[defaultLanguage];
}

export function pluginText(plugin: Plugin, label: string) {
  const dict = plugin.locales?.[current];
  return dict && Object.hasOwn(dict,label) ? dict[label] : label;
}
