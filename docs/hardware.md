**English** · [한국어](hardware_ko.md)

# Custom Control Deck hardware profiles

Choose a PlatformIO environment in the [firmware directory](../custom-control-deck-firmware/). Running `pio run` without arguments builds only the CrowPanel 2.8 profile. The other two environments are wiring examples. Check your board's schematic before using either one.

| Model ID | Environment | SPI LCD and landscape resolution | Touch | SD |
| --- | --- | --- | --- | --- |
| 1 | `crowpanel28` | ILI9341 · 320×240 | XPT2046 · SPI | VSPI |
| 2 | `st7789-ft6236` | ST7789 · 320×240 | FT6236 · I²C | None |
| 3 | `ili9488-xpt2046` | ILI9488 · 480×320 | XPT2046 · SPI | None |

```sh
pio run -e crowpanel28 -e st7789-ft6236 -e ili9488-xpt2046
```

This builds `.pio/build/<environment>/firmware.bin` for each target without flashing a board. All three use ESP32 Arduino and TFT_eSPI. Before adding hardware, check BLE, serial, SPI hosts, pin assignments, memory, and compatibility with the Arduino LEDC API.

Assign a unique `CCD_MODEL_ID` from 1 to 255. Reserve 0 for legacy firmware and never recycle an ID. Keep both project folder names intact so the profile generator can find Manager.

## Add a hardware combination

1. Copy the closest matching INI file in [profiles](../custom-control-deck-firmware/profiles/) and rename the environment on the first line. PlatformIO reads `profiles/*.ini` automatically.
2. Keep `${deck.flags}` in `build_flags`. Choose one pin group, one touch controller, one LCD driver, and an SPI frequency. Add `${sd_vspi.flags}` for SD. Give custom wiring its own section in the new file to avoid changing existing boards. Override the default `esp32dev` board only if necessary.
3. For an ILI9341 with an FT6236, save this example as `profiles/desk.ini` and build with `pio run -e desk`.

```ini
[env:desk]
custom_name = Desk
custom_hardware = ILI9341 + FT6236
lib_deps =
    ${env.lib_deps}
    Wire
build_flags =
    ${deck.flags}
    -D CCD_MODEL_ID=4
    -D CCD_PANEL=320,240
    -D CCD_LANDSCAPE=3,2,96
    -D CCD_PORTRAIT=2,3,92
    ${spi_hspi.flags}
    ${ft6236.flags}
    -D ILI9341_DRIVER
    -D SPI_FREQUENCY=40000000
```

4. For a new touch controller, add `src/hardware/<name>.h` and select it with `CCD_TOUCH_DRIVER=<name>`. Implement `begin`, `orient`, `read`, and `contact` in the `Touch` namespace. Return rotated screen coordinates from `read`. Return `TouchState::unstable` to cancel taps on unstable input or multiple touches. Add libraries to the environment's `lib_deps`.
5. Set `CCD_PANEL` to landscape width and height, reversing TFT_eSPI's native portrait dimensions. Set `CCD_LANDSCAPE` and `CCD_PORTRAIT` to columns, rows, and button side length in pixels. The build checks margins for both swipe directions. Memory available at startup determines how many pages the device can use.

### Update Manager and connect

Replace `desk` and model ID 4 with your environment and unused ID. Manager shows `custom_name` as the model name and `custom_hardware` as the LCD and touch description. For C columns, R rows, and button side S, check both conditions in each orientation.

- C × (S + 6) + 2 ≤ screen width − 12
- R × (S + 6) + 2 ≤ screen height − 20

These bounds allow 6 px gaps, at least 4 px at the edges, and room for either page indicator. Swap width and height for portrait. A 480×320 screen fits `5,3,87` in landscape and `3,5,85` in portrait.

With Node.js and PlatformIO installed, run the following from the repository root.

```sh
cd custom-control-deck-firmware
node scripts/profiles.mjs
node scripts/profiles.mjs --check
pio run -e desk
cd ../custom-control-deck-manager
npm ci
npm run build
```

If generation fails, correct duplicate IDs or invalid dimensions in the INI file. Keep the profile, new drivers, and generated Manager file `src/shared/modelProfiles.ts` together in version control. Do not edit the generated file by hand.

Check the wiring and port, then run `pio run -e desk -t upload --upload-port PORT` in the firmware directory with the actual port. Check `Icon slots` in the boot log and close the serial monitor. Select the model in Manager and try USB and BLE separately. Check the corners and last button of the final page in all four rotations. Touching the page indicator should never trigger an action.

## Wiring and calibration

- **SPI pins.** The `spi_hspi` group uses GPIO 14/13/12 for SCLK/MOSI/MISO, 15/2 for LCD CS/DC, no dedicated reset pin, active-high backlight PWM on 27, and the calibration button on 0. Check your schematic and [Espressif's boot strap guidance](https://docs.espressif.com/projects/esptool/en/latest/esp32/advanced-topics/boot-mode-selection.html) for GPIO 12.
- **XPT2046.** The controller shares SPI and uses GPIO 33 for CS. Follow the [TFT_eSPI ILI9488 wiring note](https://github.com/Bodmer/TFT_eSPI/blob/master/User_Setup.h). Leave LCD SDO disconnected from the shared MISO line on this combination. Connect touch DOUT to MISO. After changing panels, recalibrate with BOOT or set a unique `CCD_CAL_KEY` of at most 15 characters.
- **FT6236.** This driver uses [FT62xx registers](https://github.com/adafruit/Adafruit_FT6206_Library/blob/master/Adafruit_FT6206.cpp), I²C address 0x38, and GPIO 21/22 for SDA/SCL. Set `CCD_TOUCH_ROTATION` from 0 to 3 to match the touch origin. Raw coordinates must map one-to-one to panel pixels. TFT_eSPI may warn about missing TOUCH_CS because touch uses a separate I²C driver.
- **SD.** Profiles without SD show a notice in photo mode. Existing photo cards still work on SD-enabled profiles.

## Verification

Run these host checks from the firmware directory to verify slot bounds and rotation at both resolutions. Substitute `dashboard` or `gestures` for `hardware` in the test filenames to check drawing and touch handling.

```sh
c++ -std=c++11 -Isrc -DTFT_WIDTH=240 -DTFT_HEIGHT=320 test/hardware.cpp -o /tmp/ccd-small && /tmp/ccd-small
c++ -std=c++11 -Isrc -DTFT_WIDTH=320 -DTFT_HEIGHT=480 -DCCD_PANEL=480,320 -DCCD_LANDSCAPE=5,3,87 -DCCD_PORTRAIT=3,5,85 test/hardware.cpp -o /tmp/ccd-large && /tmp/ccd-large
c++ -std=c++11 -Isrc test/iconStorage.cpp -o /tmp/ccd-storage && /tmp/ccd-storage
```

On the board, check startup, backlight, all four corners, button centers, all four rotations, both swipe directions, and reconnection over USB and BLE.
