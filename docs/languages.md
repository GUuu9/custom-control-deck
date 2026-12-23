**English** · [한국어](languages_ko.md)

# Add a language

Manager uses English by default. English text doubles as the translation key. The selected language applies to the interface, menus, tray, and plugins. This guide uses Japanese (`ja`) as an example.

## Translate Manager

Work in [custom-control-deck-manager](../custom-control-deck-manager/).

1. Use the [English message list](../custom-control-deck-manager/src/shared/locales/en.ts) as the reference. Copy the [Korean catalog](../custom-control-deck-manager/src/shared/locales/ko.ts) to `ja.ts` in the same directory.
2. Rename the export to `ja`. Keep the English keys and punctuation on the left and translate the values on the right. The following excerpt shows three entries. The complete file must include every English key to pass type checking.

```ts
import type { Message } from './en.ts';

export const ja = {
  "Settings": "設定",
  "Language": "言語",
  "Page {0}": "{0} ページ",
  // Translate the remaining English keys in the same way.
} satisfies Record<Message, string>;
```

3. Import the new catalog in [language.ts](../custom-control-deck-manager/src/shared/language.ts) and extend the existing `languages` and `catalogs` declarations. Keep `defaultLanguage` set to `en`.

```ts
import { ja } from './locales/ja.ts';

export const languages = { en: 'English', ko: '한국어', ja: '日本語' };
export type Language = keyof typeof languages;
const catalogs: Record<Exclude<Language, typeof defaultLanguage>, Readonly<Record<string, string>>> = { ko, ja };
```

4. Import the catalog in the [language tests](../custom-control-deck-manager/test/shared/language.test.ts). Apply the same key and placeholder comparisons as for Korean. After switching languages, verify that `t('Page {0}', 2)` displays `2 ページ`.

### Add or change a message

- Add the English text once to the `en` array in en.ts. Add the same key to each catalog. Use calls such as `t('Settings')` in views and menus.
- Reorder placeholders such as `{0}` and `{1}` as needed, preserving their numbers and counts. Leave keyboard shortcuts, action IDs, and stored setting keys unchanged.
- When changing English text, update callers and catalog keys together. Invalid language codes and missing translations fall back to English.
- Firmware connection messages and native OS dialogs have separate language settings.

## Translate a plugin

SDK v2 stores translations inside each plugin folder. Use the language code registered in Manager so users can select it in Settings. The SDK accepts lowercase codes of two or three letters.

1. In the [OBS example](../custom-control-deck-manager/examples/plugins/obs/), add the language to manifest.json using `"languages": ["en", "ko", "ja"]`.
2. Copy locales/en.json to locales/ja.json. The `description` field contains setup instructions. Keys such as `done` and `offline` correspond to results from index.js. For actions and settings, use the **English label** from manifest.json or settings.json as the key.

```json
{
  "description": "OBS Studio の WebSocket サーバーを有効にしてください。",
  "Start recording": "録画開始",
  "Port": "ポート",
  "done": "録画操作が完了しました。",
  "offline": "OBS とサーバー設定を確認してください。"
}
```

3. Distribute the whole folder as described in the [SDK guide](pluginSdk.md). Manager copies files at installation. Editing the original files leaves installed copies unchanged. Import manifest.json in a separate test profile to check translations. Removing an installed plugin also deletes its connection settings.

For a v1 shortcut JSON file, add a `"ja"` entry under `description` and keep the English instructions. See [studio.json](../custom-control-deck-manager/examples/plugins/studio.json).

## Verify the language

Follow the [Manager setup steps](manager.md#install-and-run) to prepare dependencies, then run these commands in the Manager directory.

```sh
npm run check
node --test test/shared/language.test.ts
npm run build
npm start
```

Select **Settings → Language → 日本語**. Check Settings, the tray, button editing, and plugin instructions. Restart Manager to confirm it remembers the selection. If longer text gets clipped, adjust wrapping and spacing in [deck.css](../custom-control-deck-manager/src/frontend/deck.css).
