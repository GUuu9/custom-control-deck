**English** · [한국어](development_ko.md)

# Development guide

In [Manager](../custom-control-deck-manager/), Electron's main process handles files, permissions, and OS controls. React handles editing and USB/BLE synchronization. The [firmware](firmware.md) draws buttons and reports touches. Both projects use the same [hardware profiles](hardware.md).

## Manager UI and state

[main.tsx](../custom-control-deck-manager/src/frontend/main.tsx) reads the saved language and displays the React Deck once dependency injection (DI) is initialized. Missing or invalid languages default to English (`en`). Initialization failure prevents the editor from starting. Page hide and hot module replacement release the React tree and DI resources.

### State ownership

| Component | Initial state | Updates |
| --- | --- | --- |
| [Deck](../custom-control-deck-manager/src/frontend/scenes/deck.tsx) | tab = edit, id = 1, empty buttons array and changes map | Loads /deck and individual /icon responses into the preview. Edits and drag operations update changes. |
| Deck | pageCount and savedPages start at 1 | Limits deckPages by model and device capacity. Reads the layout for the selected orientation. |
| Deck | Restores deckModel or starts without a selection | Previews the resolution from the [model list](../custom-control-deck-manager/src/frontend/utils/models.ts). Without a selection, it uses the first model's dimensions and disables connection. |
| [Panel](../custom-control-deck-manager/src/frontend/scenes/panel.tsx) | state = off, radio = null, auto enabled unless saved as off | Starts discovery and connection from the sidebar. Tracks connection and synchronization separately. |
| Panel | PC status, 15 seconds, brightness 100, sensitivity 3 | Restores saved settings. Users preview changes before applying them. |
| Panel | CPU and RAM every 2 seconds | [StatusEditor](../custom-control-deck-manager/src/frontend/scenes/statusEditor.tsx) edits the selection. Incoming values also update Deck's readings for information tiles. |

### Editing and synchronization

- [Shared button rules](../custom-control-deck-manager/src/shared/deck.ts) calculate page limits. Run `node scripts/profiles.mjs` in the firmware directory to generate [model profiles](../custom-control-deck-manager/src/shared/modelProfiles.ts).
- Panel synchronizes saved buttons and layouts. Unsaved edits stay in the preview and pause actions. [PluginEditor](../custom-control-deck-manager/src/frontend/scenes/pluginEditor.tsx) saves plugin changes and [SDK settings](pluginSdk.md) separately.
- Radio and SerialLink share ButtonSync in [radio.ts](../custom-control-deck-manager/src/frontend/utils/radio.ts). They verify the model, send the layout and slots, then use `matches` to check the configuration. Panel cleans up timers and ignores late responses from previous connections.
- The [language layer](../custom-control-deck-manager/src/shared/language.ts) uses [English messages](../custom-control-deck-manager/src/shared/locales/en.ts) as keys. The [Korean catalog](../custom-control-deck-manager/src/shared/locales/ko.ts) checks keys against the Message type. Missing translations fall back to English. Keep filenames and user-defined names out of the Manager catalog.

## Manager backend

The [main entry point](../custom-control-deck-manager/src/backend/index.ts) and [DI setup](../custom-control-deck-manager/src/backend/core/di.ts) configure the window, IPC, button repository, plugins, and monitoring services. DI registers a bridge for each shared route. Paths below are relative to src/backend.

| Request | Implementation | Responsibility |
| --- | --- | --- |
| /deck, /icon, /pick, /save, /run | usecases/deck.usecase.ts | List assignments, pick targets, save batches, run actions |
| /plugins | services/plugin.service.ts, services/pluginRuntime.ts | Install [SDK packages](pluginSdk.md), manage permissions and settings, run workers |
| /metrics | services/monitor.service.ts, services/sensors.ts | Read requested metrics and combine them with pairing and discovery state in DI |
| /bluetooth, /cancel, /pin, /restore-device, /remember-ble | core/window.service.ts, core/bluetoothSearch.ts | Select, restore, and pair devices |
| /remember-port, /open-serial, /exchange-serial | core/window.service.ts, services/windowsSerial.ts | Store USB identifiers, open the Windows fallback port, exchange frames |
| /language | core/window.service.ts | Update menus and tray language |

### From selection to execution

1. [DeckUsecase](../custom-control-deck-manager/src/backend/usecases/deck.usecase.ts) validates the slot number and opens a picker through TargetService. Main keeps the path in `pending` and returns the filename, a temporary token, and an icon when available.
2. Saving validates the assignment type, slot, and token or move source. [DeckRepository](../custom-control-deck-manager/src/backend/repository/deck.repository.ts) stores button settings. The [frontend](#manager-ui-and-state) handles layout and display settings separately.
3. Execution uses the saved action and target. See services/target.service.ts, macControl.ts, pcLevel.ts, and wirelessControl.ts for OS behavior. A device button number cannot supply an arbitrary path or command.

## Electron IPC

The [route manifest](../custom-control-deck-manager/src/shared/ipcRoutes.manifest.ts) maps path, method, and channel to a UI route, preload method, and Electron channel. [Main DI](../custom-control-deck-manager/src/backend/core/di.ts) registers the handlers listed in the [backend table](#manager-backend).

### Request handling

1. [IPC](../custom-control-deck-manager/src/backend/communications/ipc/createIpc.ts) verifies the sending window, main frame, and local page. It rejects unknown routes and invalid arguments.
2. The [shared contract](../custom-control-deck-manager/src/shared/ipc.contract.ts) accepts finite numbers, strings, booleans, null, arrays, and plain objects. It rejects cycles and values over 64 KiB.
3. The bridge forwards each request to its handler for validation, including slot IDs and plugin formats. Replies use `{ ok: true, value }` or `{ ok: false, error: 'IPC_REQUEST_FAILED' }`.

Shutdown blocks new calls and waits for pending requests. Canceling a wait in the renderer leaves a save or PC action already running in Main unaffected.

The [UI API](../custom-control-deck-manager/src/frontend/apis/ipc.api.ts) calls registered methods through [preload](../custom-control-deck-manager/src/preload/index.ts). When changing routes, check the manifest, Main registration, preload, and callers together. The second argument of `api.get(path, signal, payload)` is an optional AbortSignal.

### Image storage and transfer

`/deck` indicates whether a custom image exists. Send a slot number to `/icon` for the app icon or `{ id }` for the saved custom image. Stage each 64×64 PNG with `{ id, image }` and include the returned token in the `/save` batch. A successful batch replaces settings and images together. Before transfer, Manager composites transparency against the theme background and converts the result to the [firmware icon format](firmware.md#button-icons).

## Source management

- Edit business logic and DI under src. Validate external input and keep passwords and internal paths out of IPC errors.
- Preserve generator baselines, `.composer/state.json`, diagnostics, and verification scripts when adding features. Keep managed commands intact and use npm to update the lockfile after dependency changes.
- Keep private environment values out of Git. Use `.env.example` for public templates. Generated directories include dist, release, node_modules, and .pio.

## Development and verification

Use a temporary copy and a separate test account without user settings. Follow [Manager setup](manager.md#install-and-run) to prepare dependencies and Electron.

```sh
npm run check
npm test
npm run build
npm start
```

Type checks, tests, and builds should finish without errors. For frontend work alone, use `npm run check:frontend`, `npm run test:frontend`, and `npm run build:frontend`.

1. A fresh profile should show the UI and tray in English. Select Korean under Settings → Language, quit completely, and check the selection after restarting.
2. Assign the last slot on the final available page for each model and restart. Check that rotation preserves IDs and reducing and restoring the page count preserves assignments.
3. On USB and BLE, mix flat and photographic icons, information tiles, and sliders. Check repeated synchronization without changes, partial replacements, wake, model mismatch, initial sync, reconnect, and manual disconnect. In all rotations, swipes should never launch apps and indicators should stay clear of buttons.
4. Verify that the plugin list starts empty. Import examples and use test scenes or voice channels. Unassign and save before removing a plugin.

### Build distribution packages

Run these commands in the Manager directory. Artifacts go to `release/`.

| Command | Target |
| --- | --- |
| `npm run build:dmg` | macOS DMG |
| `npm run build:exe` | Windows NSIS installer |
| `npm run build:linux` | Linux AppImages for x64 and ARM64 |
| `npm run build:desktop` | macOS, Windows, and Linux |

Use `build:linux` for Linux alone. Run the combined build on a host capable of packaging macOS apps. Prepare the build environment, signing, and launch checks for each target. Include the [Apache 2.0 notice](../custom-control-deck-manager/MATERIAL-LICENSE.txt) when redistributing Material Icons Round.

### Feature checks

- In Manager, run `node --test test/backend/ipc.test.ts test/frontend/ipc.test.ts` to check allowed calls, sender validation, cancellation, and error handling.
- Assign transparent PNGs and landscape photos to several buttons. Move them to another page, save, and restart. Check persistence, default icon restoration, and discarding changes.
- Closing the window should preserve the connection in the tray. Quitting should release the port.
- Follow the [hardware checks](hardware.md#verification) and [SDK checks](pluginSdk.md#verification) for firmware and plugins.

## Archive release files by version

Run from the repository root with Node.js 24.22.1 or later. This command collects existing files without building or publishing.

```sh
node scripts/archive.mjs
```

- `node scripts/archive.mjs manager` copies installers to `releases/manager/v<version>/` using the version in each filename. Unpacked directories, debug logs and blockmaps stay in the build directory.
- `node scripts/archive.mjs firmware` checks the embedded model and version for each available build. It stores the .ccd package, individual .bin files and licenses in `releases/firmware/v<version>/<environment>/`. Choose the .ccd in Manager for recovery or first install. Never flash the entire .ccd directly.
- Every archive has a `SHA256SUMS.txt`. Identical files are skipped and additional platforms can be added later. A different file with the same name stops the operation. Bump the version and rebuild for a new release. Source files and GitHub releases stay unchanged. Git ignores the root releases directory.
