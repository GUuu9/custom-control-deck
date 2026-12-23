**English** · [한국어](manager_ko.md)

# Custom Control Deck Manager

Manager is an Electron editor for macOS and Windows. Assign apps, files, PC controls, system readings, shortcuts, and plugin actions to touchscreen buttons. Connect one board at a time over USB serial or BLE. **Closing the window keeps Manager running in the tray.** Use the menu bar or tray menu to quit.

## Update firmware over USB

1. Match the model to your board and connect with **USB cable**. Close serial monitors and use stable power. Flashing over BLE is unavailable.
2. Open **Firmware** to check GitHub Releases for compatible stable packages. Older firmware may report an unknown version. Choose **Update firmware** or use **Choose local firmware** with a trusted .ccd or app .bin containing the model and version marker.
3. Check the model, port, version and digest before confirming. First use downloads and caches a verified Espressif esptool archive (about 62–80 MB). No Python installation is required. Tool targets are Windows x64, macOS Intel and Apple Silicon, and Linux x64 and ARM64. System tar is required.
4. Keep the cable connected and the computer awake. Manager attempts to reconnect to the same USB port and check the installed version. If verification fails, connect manually and check the version.

**First install and recovery** require a disconnected session. Turn off auto-connect, select the model and USB, and enable **First install or recovery** under Firmware. Use a .ccd package and manually match the port and physical board. This also replaces the bootloader, partition table and boot selection. Other partition layouts are unsupported. If automatic entry into download mode fails, follow the board instructions for BOOT and RESET.

## Install and run

Install Node.js 24.22.1 or later and npm. Run these commands in the repository's `custom-control-deck-manager/` directory.

```sh
npm ci
npm run setup:electron
npm run build
npm start
```

Use `npm run dev` to watch source changes. A normal browser lacks the Electron preload bridge required for device connections and PC control. To try Manager without hardware, select Calculator under **Edit buttons → App or file**, then choose **Save all → Test action**.

### Linux AppImage

Linux packages are experimental. Run `uname -m` and use x64 for `x86_64` or arm64 for `aarch64`. After [building the packages](development.md#build-distribution-packages), run these commands from the Manager directory if it contains a single x64 build in release.

```sh
chmod +x release/Custom-Control-Deck-Manager-*-linux-x86_64.AppImage
./release/Custom-Control-Deck-Manager-*-linux-x86_64.AppImage
```

Linux app launching, PC controls, and keyboard input are not yet supported. USB, BLE, and tray behavior still need verification on Linux.

## Connect a device

Select the model at the lower left before connecting. Disconnect before changing it. The selection controls preview resolution and model verification. Install firmware separately.

| Model | ID | Landscape | Firmware environment |
| --- | --- | --- | --- |
| CrowPanel 2.8 | 1 | 320×240 | `crowpanel28` |
| ST7789 + FT6236 | 2 | 320×240 | `st7789-ft6236` |
| ILI9488 + XPT2046 | 3 | 480×320 | `ili9488-xpt2046` |

- **USB.** Close serial monitors and other Manager instances. Connect a data cable and select the port. The board may restart. Wait for its ready response.
- **BLE.** Grant Bluetooth access and select the board. Device IDs distinguish boards with the same name. Complete OS pairing if prompted, then verify the board's separate six-digit code in Manager. Previously paired boards may skip the OS prompt.
- **Auto-connect.** This is on by default. Connect manually and finish syncing once for each transport. At startup or after an unexpected disconnect, Manager looks for the last device used with the selected model and transport. Canceling or disconnecting manually stops retries. BLE device verification still applies.
- **BLE name.** After syncing over USB or BLE, open **BLE name**, enter a name, and select **Save name**. Names must occupy 1–18 UTF-8 bytes. Avoid personal information because nearby devices can see the name. Save the default option to restore Custom Control Deck. Disconnect and scan again to check it.

A model mismatch stops synchronization. For older firmware reporting ID 0, Manager warns that it cannot verify the model and uses your selection. Profile layouts and synchronization beyond 18 buttons require newer firmware.

## Edit buttons

1. Select a slot in the preview and open an action tab on the right. The board displays artwork or readings without a button name.
2. Drag to move or swap buttons. To move across pages, hover over a page tab while dragging, then drop onto the destination slot.
3. **Save all** applies changes across pages. **Undo changes to this button** restores a single slot. **Discard all** also restores the layout and page count. Clearing a button preserves the original file.

Actions pause during synchronization or while edits are pending. On connection, Manager verifies all slots on active pages, including empty slots. Later updates send changed icons. If a transfer fails, reconnect to synchronize the configuration saved on your PC.

### Button icons

1. Select an assigned button and click **Choose custom icon**. Use a PNG, JPEG, or WebP file up to 10 MiB.
2. Review the preview and select **Save all**. Moving the button moves the action and image together. Use **Undo changes to this button** to revert before saving.
3. Use **Change icon** for another image or **Use default icon** to restore artwork supplied by the app, theme, or plugin. Save again.

Manager preserves the aspect ratio and centers the image on a 64×64 canvas. Transparent areas show the button color. Manager stores the converted image on your PC, so moving the original file is safe. The board displays up to 64 colors. Distinct shapes work better than small lettering.

Custom images take precedence over live plugin icons. On information tiles, only the upper 38×38 icon changes. Readings stay live. Custom icons on information tiles require [updated firmware](firmware.md).

### USB and BLE transfers

- Newer firmware accepts repeated blocks as a group, preserving resolution and color depth. Manager skips matching icons still in memory on reconnection. Power loss or a BLE disconnect can clear them.
- The new format replaces an icon only after its complete checksum matches. Manager compares the sequence and payload of layout, information, and slider assignments, retrying once if no reply arrives. Older firmware receives the legacy icon format.
- Manager continues sending keepalives. It prioritizes changed settings and readings and resends them roughly every five seconds. After a synchronization gap of six seconds or more, it rechecks icons and fonts.

### Keyboard input

1. Select an empty or assigned slot and open **Keys**.
2. Choose a base key. Options include A–Z, 0–9, F1–F12, arrows, Enter, Space, Tab, Escape, editing and navigation keys, and selected punctuation. Clear all modifiers for a single key.
3. Add Ctrl, Alt (Option), Shift, or Command (Win on Windows). For example, select S with Ctrl and Shift for Save As in many Windows apps. The active app determines the behavior.
4. Save, focus the target app, and press the device button. Each press sends and releases one combination. When using **Test action**, remember that Manager has focus.

On macOS, grant Manager Accessibility and System Events automation permissions. On Windows, elevated apps and secure screens may block input. Names follow the US keyboard layout. Output can vary with the active input language.

### Pages and button size

The model and orientation determine the layout. Older manual row, column, and size settings are ignored.

| Screen | Landscape columns × rows and side | Portrait columns × rows and side | Per page | Three pages |
| --- | --- | --- | --- | --- |
| 320×240 | 3×2 · 96 px | 2×3 · 92 px | 6 | 18 |
| 480×320 | 5×3 · 87 px | 3×5 · 85 px | 15 | 45 |

Start with one page. After connection, divide allocated slots by buttons per page, round down, and cap the result at three pages. A 480×320 board with 34 slots can display 30 buttons on two pages. Manager preserves button IDs and assignments outside the current range on the PC and omits them from synchronization.

With multiple pages, horizontal swiping reserves 20 px along the bottom. Vertical swiping reserves 12 px on the right. The long bar marks the current page. Swipe left or up to advance.

### Available actions

| Tab | Action |
| --- | --- |
| App or file | Open trusted macOS .app bundles, Windows .exe files, PDF, TXT, PNG, JPG, JPEG, DOCX, XLSX, or PPTX files. |
| PC controls | Change volume or brightness, mute, control playback, skip tracks, view open windows, or toggle Wi-Fi and Bluetooth. |
| Info | Show time, CPU, RAM, disk, battery, download, upload, GPU, or CPU temperature. Taps do not trigger actions. |
| Keys | Send a single key or combination to the active app. |
| Plugins | Run an installed SDK action or shortcut JSON action. |

**Volume and brightness sliders** open when you tap a dedicated button or hold an increment or decrement button for at least 0.48 seconds. Drag the right-hand bar vertically and release to apply. Volume ranges from 0–100% and PC brightness from 5–100%. Tap X or wait ten seconds to close.

Manager controls the default audio output and supported displays. On macOS, fixed-volume outputs such as some DisplayPort devices remain unchanged and Manager displays a notice. Check Accessibility and System Events automation permissions for brightness and shortcuts. Windows brightness requires WMI support. Turning off Bluetooth disconnects BLE. Use USB or the PC's system settings to turn it back on.

## Display settings

Check the preview and select **Apply settings**. This is independent of saving button assignments.

- **Display and touch.** Select landscape or portrait, rotate either by 180°, and choose horizontal or vertical swiping. Device brightness ranges from 10–100% in 5% steps, defaulting to 100%. Touch sensitivity has five levels and defaults to normal. PC brightness and touch coordinate calibration are separate.
- **Theme and colors.** Choose a shared theme or custom colors. Enable separate button colors to override the button, background, and action icon colors across all pages. Apps and files keep their own artwork.
- **Idle screen.** Select 5, 15, 30, 60, or 120 seconds. The default is 15. Show PC status, a clock, or a photo. The first tap wakes the screen.
- **Fonts.** For PC status or clock mode, load a system font or open a TTF or OTF file. Manager sends rasterized digits, a colon, and a percent sign. You can restore the default font.
- **Photos.** On an SD-enabled CrowPanel, choose a PNG or JPEG and save the microSD image. Copy landscape `custom-control-deck.rgb` or portrait `custom-control-deck-p.rgb` to the card root. Each file is 153,600 bytes. Turn off the board before inserting the card. Photos are not transferred over USB or BLE.

### Edit PC status

Show a 12- or 24-hour clock, the date, or no header. Arrange up to three metrics by dragging or using the arrows. Enable gauges, numbers, or both. Choose a 1-, 2-, or 5-second refresh interval.

Disk usage refers to the volume containing your home folder. Network rates sum Mac en interfaces or Windows network interfaces. K and M mean KB/s and MB/s, with a display limit of 999 MB/s. Gauges top out at 100%, 100 MB/s, or 100°C. A lightning bolt indicates charging.

GPU readings use macOS IOAccelerator utilization or the sum of Windows 3D engines capped at 100%. CPU temperature requires osx-cpu-temp on Mac or the LibreHardwareMonitor CPU Package sensor on Windows. Pending or unavailable readings appear as `--`.

## App plugins

A new installation has no plugins. In the sidebar, under **Plugins → ＋ Add**, choose a package's **manifest.json** or a legacy shortcut JSON file. Review network access, process checks, shortcuts, and password access. Install only trusted plugins. To remove one, select it and click **Remove**.

**Calendar** · Update Manager and the board firmware together. Keep the [calendar folder](../custom-control-deck-manager/examples/plugins/calendar) intact and add its manifest.json as described above. Under **Display settings → Show**, select **Monthly calendar** or **Clock with date**, then **Apply settings**. No button assignment is required. The calendar uses the computer’s local date, starts on Sunday and highlights today. Removing the active plugin falls back to PC status. Swipe to change months or tap for today. Hold for at least 0.75 seconds and release to return to buttons. Older firmware falls back to the clock. If you installed the previous calendar example, remove it and add the updated folder. Removal clears its settings.

- [OBS Studio](../custom-control-deck-manager/examples/plugins/obs/manifest.json) provides five recording actions.
- [Discord](../custom-control-deck-manager/examples/plugins/discord/manifest.json) toggles microphone mute and deafen.
- [studio.json](../custom-control-deck-manager/examples/plugins/studio.json) demonstrates scene switching through global shortcuts.

Under **Edit buttons → Plugins**, select a button plugin and action, then choose **Save all**. Actions run on the PC after synchronization while Manager is running. Installation, removal, and plugin settings are saved independently of button edits.

See the [SDK guide](pluginSdk.md) to build a plugin. Distribute the entire folder. Manager copies code and settings definitions during installation, so editing the original files leaves the installed copy unchanged.

### OBS Studio

1. In OBS Studio on the same PC, open **Tools → WebSocket Server Settings** and enable the server and authentication. [obs-websocket 5.x](https://github.com/obsproject/obs-websocket) defaults to port 4455.
2. Under **Plugins → OBS Studio → Plugin settings**, save the port and server password. **Test saved connection** checks the server version and recording status without starting a recording. The address is fixed at 127.0.0.1. Manager encrypts the password with Electron safeStorage, stores it in userData/shortcuts.json, and keeps it off the board.
3. Choose start, pause, resume, toggle pause/resume, or stop. OBS uses the current scene and recording settings. Some output modes cannot pause. Testing a recording action affects the actual recording.

### Discord

Register the combinations once in [Discord desktop keybinds](https://support.discord.com/hc/en-us/articles/217083547-How-do-I-add-different-Keybinds). On Mac, use Option for Alt and grant Manager Accessibility and System Events permissions.

| Function | Discord action | Combination |
| --- | --- | --- |
| Toggle microphone mute | Toggle Mute | Ctrl + Alt + Shift + M |
| Toggle headset deafen | Toggle Deafen | Ctrl + Alt + Shift + D |

Deafening also mutes the microphone. Avoid conflicts with other global shortcuts. Check the actual mute state in Discord because the board does not display it.

### Create a shortcut plugin

Copy the [scene switching example](../custom-control-deck-manager/examples/plugins/studio.json) and edit the app name and actions. In the target app, register Ctrl + Alt + Shift plus each specified key as a global shortcut. Choose the JSON file with **＋ Add** and review the combinations. Version 1 files cannot run embedded scripts or executables.

To show setup instructions below the action selector, add a top-level field such as `"description": {"en": "Open Settings → Hotkeys.", "ko": "설정 → 단축키를 여세요."}`. Include English as the fallback. Use up to 512 plain-text characters per language and encode newlines as `\n`.

Existing packages without descriptions still work. Shortcut packages show generic instructions and OBS retains its connection settings. To update an installed example, unassign its buttons, save, remove the old plugin, import the new file, and reassign the buttons.

- Use JSON version 1. Plugin IDs start with a lowercase letter and allow lowercase letters, digits, and hyphens. Action IDs also allow uppercase letters. Both are limited to 32 characters. The reserved obs ID accepts only recording actions without a key. The discord ID accepts only mute and deafen.
- Names and labels contain 1–32 characters. Use one uppercase A–Z or digit 0–9 as the key. Keys must be unique across plugins. Each file can contain 1–16 actions and occupy up to 16 KiB. Manager accepts up to 12 plugins.
- Manager stores plugins in userData/shortcuts.json. Removing a plugin deletes that copy and its settings. The original legacy obs.json is preserved. Clear or reassign its buttons and save before removal.

## Language and settings files

Switch between English and Korean under **Settings → Language**. The first launch and invalid language codes default to English. Existing Korean selections persist. Manager saves your language locally and independently of button settings. Firmware text and native OS dialogs are unaffected.

Electron's userData directory contains `custom-control-deck.json` for assignments and `custom-control-deck-port.json` and `custom-control-deck-ble.json` for connections. Older installations may use a previous profile. Model, page count, layout, display, and language settings use local storage. Quit Manager completely and back up the entire profile to preserve all settings.

See [Add a language](languages.md) for catalogs and translation keys.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Electron fails to start | Check the Node version, completion of `npm run setup:electron`, and the first error from `npm run build`. |
| USB port fails to open | Check the COM number, data cable, and competing applications. After repeated Web Serial failures on Windows, Manager tries PowerShell SerialPort at 115200 bps. |
| USB opens without a reply | Check the selected model, flashed environment, and completion of touch calibration. |
| Previous device missing | Disable auto-connect and select the device manually. If the port or BLE ID changed, finish syncing before enabling auto-connect again. |
| Layout or button acknowledgment fails | Check firmware and connection. Manager retries layout once and makes up to three attempts for a mismatched icon checksum or response. |
| Assigned app fails to open | Check pending edits, paused actions, synchronization, and the original file path. |
