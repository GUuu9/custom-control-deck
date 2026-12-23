**English** · [한국어](README_ko.md)

# Custom Control Deck

[No-sale license](LICENSE) · Anyone may reuse and modify the code in other projects and share source or binaries for free with the license and notices. Sales, paid access and inclusion in paid products, including devices with this firmware installed, are prohibited.

Turn an ESP32 touchscreen into a shortcut panel for macOS or Windows. Launch apps, open files, adjust volume and brightness, or dedicate a button to the time or a system reading. When idle, the screen can show a clock, a dashboard, or a photo.

Manager sends layouts and icons to the board. The board sends back the number of the button you tap. **Keep Manager running** so your computer can handle apps, shortcuts, and plugins. Closing the window leaves Manager running in the system tray.

## Set up your first button

1. **Flash the board.** Connect it with a USB data cable. Back up any firmware you want to keep. This example uses the CrowPanel 2.8. For another board, replace the [environment name](docs/hardware.md) in both commands.

   ```sh
   cd custom-control-deck-firmware
   pio run -e crowpanel28
   pio run -e crowpanel28 -t upload
   ```

   Uploading overwrites the current firmware. If several boards are connected, append `--upload-port PORT` to the upload command. Tap the calibration marks in order if prompted, then wait for `Waiting for connection`.

2. **Start Manager.** Install Node.js 24.22.1 or later and npm. Open a new terminal at the repository root. You can start here to try the editor without a board.

   ```sh
   cd custom-control-deck-manager
   npm ci
   npm run setup:electron
   npm run build
   npm start
   ```

   Manager opens in English by default. **Settings → Language** changes the interface language and saves your choice.

3. **Connect.** Select the board model and connection type at the lower left. For USB, close the serial monitor and select the port. For BLE, select the board, complete OS pairing, and enter the six-digit verification code on the board. Wait for synchronization.
4. **Assign a button.** In the editor, select the first slot, choose **App or file**, pick Calculator, and click **Save all**. Tap and release the icon on the board. If the idle screen is showing, tap once to wake it first.

Use **Choose custom icon** to replace the default artwork with your own image.

Manager also has experimental [Linux AppImage packages for x64 and ARM64](docs/manager.md#linux-appimage). Linux PC controls and keyboard shortcuts are not yet supported.

## Documentation

| Task | Guide |
| --- | --- |
| Connect over USB or BLE, edit buttons, and adjust the display | [Manager](docs/manager.md) |
| Build and upload firmware, calibrate touch, or inspect packets | [Firmware](docs/firmware.md) |
| Add a board, LCD, and touch controller combination | [Hardware profiles](docs/hardware.md) |
| Set up OBS or Discord | [App plugins](docs/manager.md#app-plugins) |
| Create actions, settings, and live icons | [Plugin SDK](docs/pluginSdk.md) |
| Translate Manager and plugins | [Add a language](docs/languages.md) |
| Understand the code, storage, IPC, and checks | [Development](docs/development.md) |
| Release packages and verification status | [Release notes](docs/update.md) |
