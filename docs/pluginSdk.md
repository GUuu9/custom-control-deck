**English** · [한국어](pluginSdk_ko.md)

# Custom Control Deck plugin SDK v2

Manager reads actions and settings from each installed package. It runs the JavaScript module in a sandboxed worker with a separate Electron session. Manager sends button artwork and idle screen data to the firmware. A fresh installation starts with an empty plugin list.

## Idle screens

Copy the [calendar folder](../custom-control-deck-manager/examples/plugins/calendar) and change its ID and name. The manifest fragment below declares one of up to eight idle views. Each `layout` is a unique plugin-defined ID of up to 32 lowercase letters, digits or hyphens starting with a letter. Leave `actions` empty for a screen-only plugin. After installation select the view under **Display settings → Show**.

```json
{
  "actions": [],
  "idle": [{ "layout": "reading", "label": "Reading", "interval": 60 }],
  "origins": ["https://example.org"]
}
```

Replace both the placeholder origin and the URL in index.js with a CORS-enabled API returning a JSON value field. Manager and the device show loading immediately on first use and after 400 ms on subsequent slow refreshes. Errors trigger a retry after ten seconds.

```js
export async function onRender({ canvas, width, height, theme }) {
  const response = await fetch('https://example.org/reading', { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw Error('Request failed');
  const { value } = await response.json();
  if (!Number.isFinite(value)) throw Error('Invalid reading');
  canvas.fillStyle = theme.accent;
  canvas.font = 'bold 24px sans-serif';
  canvas.fillText(String(value), width/2, height/2, width-8);
}
```

- `canvas` is a sandboxed OffscreenCanvas 2D context, 160×120 landscape or 120×160 portrait. Text is centered by default. Draw text, shapes or images. Output is quantized to four theme colors, `theme.background`, `theme.surface`, `theme.accent` and `theme.text`.
- Other inputs include `layout`, `now` (local Date), `language`, `font` (selected name only), `settings` and `setButton`. Supply a fallback for fonts unavailable in the worker.
- `interval` is the whole number of seconds after rendering before the next call (1–3600, default 5). Preview also runs the plugin. Limit network calls accordingly.
- Set `interactive: true` to receive taps and swipes in canvas coordinates as `gesture: [x0,y0,x1,y1]`. Regular renders receive null. Hold for 750 ms and release to return to the buttons. Noninteractive views wake on the first touch.

## Build your first plugin

Copy the [Discord example](../custom-control-deck-manager/examples/plugins/discord) or create these six files in the same structure. This example sends F5 once to the active app. Check what F5 does in that app before trying it.

**manifest.json**

```json
{
  "version": 2,
  "id": "refresh",
  "name": "Refresh",
  "languages": ["en", "ko"],
  "origins": [],
  "actions": [
    { "id": "reload", "label": "Reload", "shortcut": "F5", "icon": "arrow" }
  ]
}
```

**settings.json**

```json
[
  { "id": "enabled", "type": "checkbox", "label": "Enabled", "default": true }
]
```

**icons.json**

```json
{ "arrow": "M2 10H14V5L22 12L14 19V14H2Z" }
```

**locales/en.json**

```json
{ "description": "Send F5 to the active app.", "disabled": "Enable this action in plugin settings." }
```

**locales/ko.json**

```json
{ "description": "활성 앱에 F5를 보냅니다.", "disabled": "플러그인 설정에서 기능을 켜세요.", "Reload": "새로 고침", "Enabled": "활성화" }
```

**index.js**

```js
export function onPress({ settings }) {
  return settings.enabled ? 'shortcut' : 'disabled';
}
```

In the sidebar, open **Plugins → ＋ Add** and select **manifest.json**. Review the permissions, choose the action under **Edit buttons → Plugins**, and click **Save all**. Save plugin settings separately under **Plugin settings**. Turn off **Enabled** in this example and press the button again. Manager should display a message instead of sending F5.

## Execution and live updates

| Export | When Manager calls it |
| --- | --- |
| onStart(context) | Once when Manager first reads a saved button's status, runs an action, or tests the connection. Return nothing or `ok` after initialization. |
| onPress(context) | When the user presses a saved button or tests the action in Manager. The action ID is in `context.action`. |
| onTest(context) | When the user selects **Test saved connection** and the manifest sets `probe` to true. |

Handlers may return promises. Initialization and each call have separate 12-second timeouts. For a persistent connection, open it in onStart, register event handlers, and let initialization finish. Manager stops the worker when settings change, the last button and screen are released, the plugin is deleted, or Manager quits.

- `context.settings` contains saved values, including passwords for this plugin. Keep passwords out of logs and status messages.
- `context.running` reports whether the process named by `processName` was running immediately before the call. Use a process name without an extension. The Discord example checks for Discord.
- `context.setButton('reload', {icon:'arrow', color:'#ff5252'})` changes the icon and accent color of buttons assigned to that action. Pass an empty object to restore the default icon and theme. Manager reads updates about once per second. Device latency depends on the connection.
- Return `shortcut` from onPress to send the action's declared combination once. Join modifiers and one base key with +, as in Ctrl+Shift+S. Available modifiers are Ctrl, Alt, Shift, and Meta. Meta maps to Command on macOS and Win on Windows.
- Return `ok` or nothing on success. To display a message, return a key from the English catalog. Missing translations fall back to English. Unknown results and exceptions indicate failure.

## Connections and settings

The [OBS example](../custom-control-deck-manager/examples/plugins/obs) shows WebSocket authentication, connection testing, recording events, and icon updates. The start icon turns red while recording. The toggle button changes shape when recording pauses or resumes. If OBS starts later, test the connection or press a button to reconnect.

- **Network permissions.** List up to eight origins without paths in `origins`. HTTPS and WSS are supported. HTTP and WS are limited to 127.0.0.1. For `ws://127.0.0.1:{port}`, declare an integer field named `port` with limits within 1–65535. Use the browser's fetch and WebSocket APIs. Server restrictions such as CORS still apply.
- **Settings.** settings.json contains up to 12 fields, each with an id, label, and type. Supply a string default for text, a boolean for checkbox, and an integer between min and max for number. Omit default for password. Use an empty array for a plugin without settings.
- **Passwords.** Manager encrypts stored passwords with Electron safeStorage. Saving an empty field retains the previous password. Use the removal button to clear it. A plugin can send its password to an approved server, so enter credentials only if you trust both the developer and the server.
- **Icons.** Put SVG path data in icons.json using a 24×24 coordinate system. Supply up to 32 paths of at most 1,024 characters each, or an empty object for no icons. Full SVG documents and HTML are rejected.
- **Identifiers.** Declare 1–16 actions or an idle layout. Manager accepts up to 12 plugins. Plugin IDs start with a lowercase letter and contain lowercase letters, digits, and hyphens. Action IDs also allow uppercase letters. Both have a 32-character limit. Keep IDs stable to preserve button assignments.
- **Size and translations.** Files are limited to 64 KiB each. The complete catalog and public settings must fit within 60,000 bytes. Include an English dictionary, list language files under `languages`, and use English labels as translation keys for actions and settings.
- **Code.** Distribute index.js as a single ES module. The worker has no Node.js, filesystem, shell, or Manager IPC API. Review the source of any package before installation.

See [Translate a plugin](languages.md#translate-a-plugin) for a language file example.

## Storage and compatibility

Manager saves a copy of each installed package in `userData/shortcuts.json`. To replace code, unassign the plugin's buttons, choose **Save all**, remove the old plugin, and add the new one. Removal also deletes its settings. Version 1 shortcut JSON files remain supported. Existing OBS and Discord assignments use bundled compatibility packages. Manager reads the old obs.json only for existing settings and leaves it intact.

## Verification

Install Node.js and npm, then run `npm ci` in the Manager directory. Run `npm run check` for type checks and `npm run test:backend` for package validation and migration cases. Run `npm run build` and `npm start` using a separate test profile.

1. Cancel installation and check that the list stays unchanged. Switch languages and check instructions and field labels.
2. Start an OBS test server. Try correct and incorrect passwords. Connection tests should leave recording stopped.
3. Use a test recording to check start, pause, resume, stop, and icon changes. Verify that the Discord plugin sends no keys while Discord is closed.
4. Restart Manager and confirm that assignments and credentials persist. Removing the last assignment should close the connection.
