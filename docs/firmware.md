**English** · [한국어](firmware_ko.md)

# Custom Control Deck firmware

The ESP32 handles touchscreen buttons, page changes, PC level adjustments, and the idle screen. It connects to Manager over USB serial or BLE. Application paths and launch commands stay on the computer.

## Package firmware for Manager

Set CCD_VERSION_MAJOR, MINOR and PATCH in src/main.cpp to integers from 0 to 255. Build all profiles in PlatformIO, then package them with Node.js 24 or later in the firmware directory.

```sh
pio run -e crowpanel28 -e st7789-ft6236 -e ili9488-xpt2046
node scripts/packageFirmware.mjs
```

Output goes to `.pio/packages/ccd-<model ID>-<version>.ccd`. Never flash the whole .ccd directly. Create a GitHub release with a matching tag such as `firmware-v0.1.0` and attach the generated .ccd files under their original names. Manager selects the newest compatible stable version with a SHA-256 digest among the last 50 releases. Digests detect corruption but do not authenticate the publisher.

On the default 4 MB ESP32 layout, normal updates write only the app at 0x10000 with a 0x140000-byte limit. Recovery additionally writes 0x1000, 0x8000 and 0xe000. NVS is skipped. There is no automatic rollback after power loss. Review package validation and offsets before adding a different flash layout. Verification byte 7 bit 0x10 advertises the [20, seq] query. The reply is [20, seq, model, major, minor, patch].

## Select and flash a board

Check the model ID, pins, touch controller, and SD configuration against the [hardware profiles](hardware.md). The default `crowpanel28` environment targets the [standard Elecrow DIS04028H](https://www.elecrow.com/wiki/esp32-display-282727-intelligent-touch-screen-wi-fi26ble-240320-hmi-display.html?h=dis04028h). The `st7789-ft6236` and `ili9488-xpt2046` environments are ESP32 wiring examples. Select the target manually.

Install PlatformIO Core or the PlatformIO IDE for VS Code. Run the following in the directory containing `platformio.ini`. Building all three environments leaves the board unchanged.

```sh
pio run -e crowpanel28 -e st7789-ft6236 -e ili9488-xpt2046
pio device list
```

Back up the flash if you need the existing program. Quit Manager and the serial monitor, then connect a USB data cable. Replace **both the environment and port** in the example. Uploading overwrites the existing firmware.

```sh
pio run -e crowpanel28 -t upload --upload-port COM6
```

On macOS, replace COM6 with the listed `/dev/cu.…` path. If the upload stops, check port ownership, cable, power, and download mode. Upload and serial monitor speeds are both 115200 bps.

## First boot and connection

1. **XPT2046.** Tap the four corners in sequence on first boot. To recalibrate, hold BOOT when `BOOT: recalibrate` appears and release it when the marks appear. **FT6236** uses I²C coordinates. Check the profile's `CCD_TOUCH_ROTATION` if the orientation is wrong.
2. When `Waiting for connection` appears, choose the matching model in Manager and connect over USB or BLE. The OS pairing PIN and Manager's six-digit device verification code are separate.
3. After synchronization, press a button. Its color should change, and the action should run once on release. The first tap on the idle screen only wakes it. If no PC status arrives for more than 6.5 seconds, the board returns to the connection screen.

The board stores orientation, brightness, sensitivity, BLE name, and XPT2046 calibration. Manager resends pages, icons, custom fonts, and status data. SD photos stay on the card.

## Button layout and touch

| Screen | Landscape columns × rows and side | Portrait columns × rows and side | Per page | Three pages |
| --- | --- | --- | --- | --- |
| 320×240 | 3×2 · 96 px | 2×3 · 92 px | 6 | 18 |
| 480×320 | 5×3 · 87 px | 3×5 · 85 px | 15 | 45 |

The default is one page. Divide allocated slots by buttons per page and round down, up to three pages. For example, 34 slots on a 480×320 board allow two full pages of 15 buttons.

Rendering and touch detection share coordinates from `Layout::grid` in `src/layout.h`. With multiple pages, horizontal swipes reserve 20 px at the bottom and vertical swipes reserve 12 px on the right. Buttons have 6 px gaps and at least 4 px of outer margin. The 480×320 grid spans 459×273 px in landscape and 267×449 px in portrait, retaining full 64×64 icons.

The first page uses static memory. After BLE initialization, the allocator prefers PSRAM and reserves space on the internal heap for two font buffers plus 32 KiB. Each icon takes 3,200 bytes. Check `Icon slots` in the boot log for the actual allocation.

## Communication protocol

USB frames use `AA 55 | length | payload | checksum`. The payload is 1–20 bytes. XOR the length with every payload byte to obtain the checksum. BLE uses the same payload. The first byte identifies the packet type. The table numbers identify BLE characteristics.

The service UUID is `728d3200-c701-4ce8-a897-f23aa31ac513`. Replace the last digit of the first eight hexadecimal digits with the characteristic number. Button IDs start at 1 and icon slots at 0.

| No. | Operation | Byte order |
| --- | --- | --- |
| 1 | Board → PC notification | 1, button ID, sequence (wraps from 255 to 0) |
| 2 | PC → board write | 1, CPU %, RAM %, hour, minute, mode (0 status, 1 clock, 2 photo), seconds (5–120) |
| 2 | Legacy icon write | 7, slot, chunk number (0–199), 16 data bytes |
| 2 | Read or save BLE name | 6, sequence, optional UTF-8 name up to 18 bytes. Omit the name to read. A single zero byte represents the default Custom Control Deck name in requests and replies. |
| 3 | PC read | Six ASCII digits for per-connection device verification |

The board requires encryption and MITM authentication. The PC subscribes to notifications after device verification. BLE carries no file paths or launch commands. The PC stores the mode and timeout and sends them on every connection.

### Model and layout verification

- Type 5 requests use `[5, slot, sequence low, sequence high, clear]`. In the 13-byte reply, offset 4 indicates icon presence, 5 gives the original side length, 6 the font protocol version, 7 the feature bits, 8 the model ID, and 9–12 the icon's FNV-1a value. ID 0 denotes legacy firmware without model information.
- With feature bit 0x40, `[18, sequence]` returns `[18, sequence, allocated slots]`.
- The board validates `[15, pages, orientation flags, columns, rows, side in pixels, sequence]` against the profile and available memory. It echoes the packet after applying it.
- Send display assignments (13) and slider modes (16) in chunks using `[18, type, start slot, 1–16 values, sequence]`. The board echoes each applied chunk. Legacy maps contain 18 slots.

### PC volume and brightness

Manager sends per-slot modes using type 16. Mode 0 is a normal button. Modes 1 and 2 open volume and brightness sliders. Modes 3 and 4 are step buttons that open a slider after a 480 ms hold.

The board sends `[16, button ID, sequence, kind, value]`. Kind 1 means volume and 2 means brightness. Value 255 requests the current level. Drag the right-hand bar vertically and release to apply. Manager replies with `[17, button ID, sequence, result]`. Values above 100 indicate errors.

### Button icons

In byte 7 of a type 5 reply, bit 7 indicates support for compressed transfers and slot map acknowledgments. Bit 0 indicates whether a PC font is active.

| Format | Payload | Receiver behavior |
| --- | --- | --- |
| Legacy, 19 bytes | `7, slot, chunk number, 16 raw bytes` | Display after receiving 200 chunks in order |
| Repeated block, 20 bytes | `7, slot, start number, block count, 16 raw bytes` | Repeat the block for the specified count |
| Repeated color, 7 bytes | `7, slot, start number, block count, 3-byte pattern` | Repeat the pattern continuously to recover block count × 16 bytes |
| Apply, 9 bytes | `5, slot, sequence low, sequence high, 0, 4-byte FNV-1a` | Replace only when the complete 3,200-byte image matches |

Start each transfer at block 0. The count must be positive and the start plus count cannot exceed 200. Invalid slots and out-of-order chunks are discarded. The apply checksum is little-endian. The reply describes the displayed icon. The checksum detects missing or corrupted data.

In the firmware directory, run `c++ -std=c++11 -Isrc test/iconTransfer.cpp -o /tmp/ccd-icon && /tmp/ccd-icon` to check repeated patterns, omissions, bounds, incorrect checksums, and legacy packets.

Use a matching Manager version. Buttons display centered icons without labels. Each slot begins with 128 bytes containing 64 little-endian RGB565 colors. The rest stores pixels in row order. Each three-byte group contains four six-bit palette indices, most significant bits first. In the zero-based type 5 reply, byte 5 is 64 and bytes 9–12 hold the checksum.

## Idle screen and artwork

The idle timeout defaults to 15 seconds. SD-enabled profiles read landscape `custom-control-deck.rgb` (320×240) or portrait `custom-control-deck-p.rgb` (240×320) from the card root. Each file is 153,600 bytes of row-major little-endian RGB565. Profiles without SD show a message in photo mode.

![Three themes for PC status and clock modes](../custom-control-deck-firmware/dashboard-preview.png)

The preview shows 12:48, CPU at 37%, and RAM at 72%. The 24 marks below the clock indicate the hour of the day. The original seven-byte type 4 packet uses the default theme. An eighth byte selects theme 0–2. Photos ignore themes.

To regenerate artwork on macOS with Swift and AppKit, run `node custom-control-deck-firmware/scripts/dashboard.mjs` from the repository root. In the firmware directory, build with `pio run -e crowpanel28`. Compare partial redraws with a full render.

### Custom theme packet

Type 4 retains the seven- and eight-byte formats. Custom themes use 20 bytes with offset 7 set to 3. Offsets 1, 3, and 5 contain button, clock digit, and button background colors. Starting at 8, the colors are top, bottom, card, shadow, accent, and RAM. Use little-endian RGB565. Manager saves colors and resends them on connection. After building with `pio run -e crowpanel28`, check custom colors and preset restoration over USB and BLE. Hardware verification of custom colors is pending.

### Page animation

On release, a swipe along the configured axis slides to the adjacent page with a decelerating animation lasting about 230 ms. Touches during the transition cannot trigger actions. Swiping past either end keeps the current page.

Fill available pages with distinct icons. Check both directions, indicator placement, touches during transitions, first and last pages, wake behavior, and connection stability.

### Orientation

Profile-capable firmware receives orientation flags in type 15. Older firmware uses `[8, flags]`. From the least significant bit, the flags select portrait, 180° rotation, and vertical swiping. Values range from 0 to 7. The default is landscape with horizontal swipes. Swipe left or up to advance. Only changed values are written to NVS.

Calibration uses the default landscape coordinates at startup. Rotation and inversion derive from the stored calibration. With two or more pages, horizontal swipes use bottom bars measuring 28×4 px for the current page and 14×2 px for others. Vertical swipes use right-hand bars of 4×28 and 2×14 px.

Check corner touches in all four orientations, page movement, PIN display, photos, orientation after restart, and USB/BLE transfers.

### Prevent accidental taps

A tap executes on release only after at least two valid samples on the same button and movement within 10 px of the starting point. Leaving the button or sensing pressure without coordinates cancels the tap. The swipe threshold remains 48 px.

From the firmware directory, run `c++ -std=c++11 test/gestures.cpp -o /tmp/custom-control-deck-gestures && /tmp/custom-control-deck-gestures` and `pio run -e crowpanel28`. On the board, try quick taps, holds, short drags, both swipe axes, outward swipes at page boundaries, and touching again during a transition. Very short taps may be ignored.

### Idle screen fonts

Byte 6 of the button acknowledgment reports font protocol version 1. Bit 0 of byte 7 indicates an active PC font. Command 9 carries a sequence, operation (0 restore default, 1 start, 2 finish), and 32-bit FNV-1a checksum. Its reply contains 9, sequence, and result (0 mismatch, 1 transfer needed, 2 applied, 3 insufficient memory). Command 10 carries a little-endian 16-bit chunk number and 16 data bytes.

The 10,562-byte bitmap uses two bits per pixel. It contains ten 52×72 digits, ten 14×20 digits and a percent sign, then a 24×72 colon. The previous font stays active until receipt and verification finish. Manager resends the font after a power cycle.

Check that missing data or failed verification preserves the previous font. Test reuse, pixel reconstruction, and restoring the default.

### PC status configuration

Manager follows the time, CPU, and RAM frame with a 14-byte packet containing type 11, display options, month, day, weekday (Sunday = 0), then three pairs of metric ID and little-endian 16-bit value. The low two bits select 24-hour time, 12-hour time, date, or hidden. Bits 2, 3, and 4 enable gauges, numbers, and charging status respectively.

Capability bit 0x20 in verification byte 7 enables plugin screens. Modes 3, 4 and 5 mean canvas, loading and error. Type 19 carries a four-byte start, 20-byte fragments (sequence, little-endian block index, 16 data bytes) and an eight-byte commit. Start from zero or the last frame. Pack four two-bit pixels per byte, low bits first. Swap buffers only after verifying FNV-1a over all 4800 bytes. Both buffers together use up to 9600 bytes. Start and commit acknowledgments have four bytes and touch events have six.

ID 0 is empty. IDs 1–8 represent CPU, RAM, disk, battery, download, upload, GPU, and CPU temperature. Value 65535 means unavailable. Network values below 1000 are KB/s. For other network values, subtract 1000 to get MB/s. Without this packet, the board uses the legacy screen.

From the firmware directory, run `c++ -std=c++11 test/dashboard.cpp -o /tmp/custom-control-deck-dashboard && /tmp/custom-control-deck-dashboard` to check packets and output rows in each orientation.

### Device brightness and touch sensitivity

USB or BLE packet `[12, brightness percent, sensitivity 1–5]` sets the GPIO 27 backlight using 5 kHz, eight-bit PWM. Brightness accepts 10–100 and saves only changes. Missing or invalid stored values default to 100%.

At sensitivity levels 1–5, FT6236 writes 60, 50, 40, 30, or 20 to register 0x80. XPT2046 uses starting pressure thresholds of 1000, 800, 600, 450, or 350. Level 3 matches the original TFT_eSPI setting. The same thresholds apply during sliding and unstable contacts. Coordinate calibration is independent.

### Information tiles

Manager sends each slot's display ID using type 13. ID 0 is a normal button, 1–8 select PC metrics, and 9 shows a 24-hour clock from the time frame. Type 14 contains a charging byte, eight 16-bit readings in ID order, and a two-byte RGB565 accent color, totaling 20 bytes including the type. Multibyte values are little-endian.

Information tiles send no tap events. A custom 64×64 icon is sampled at pixel centers into the upper 38×38 area. Otherwise the tile uses the built-in status icon. The dashboard.cpp checks include tile bounds in both orientations.

### Icon attribution

The information and idle screens use Google Material Icons Round SVGs converted to 38×38 images with four-bit alpha. Sources are in scripts/material. Normal builds use the generated dashboardArt.h. The [Material Icons license](https://developers.google.com/fonts/docs/material_icons) and Apache 2.0 attribution are in MATERIAL-LICENSE.txt. PlatformIO embeds the notice in the firmware. Include the notice file with standalone distributions too.

### Connection screen

After initialization, the board displays the two-line English message “Waiting for connection” and USB / BLE. Three dots cycle every 450 ms. Pairing and verification codes take priority. The first Manager status frame opens the buttons. A BLE disconnect or more than 6.5 seconds without a status frame returns to the connection screen.

Run `c++ -std=c++11 test/waiting.cpp -o /tmp/custom-control-deck-waiting && /tmp/custom-control-deck-waiting` to check drawing bounds and dot updates. Test USB and BLE through initial waiting, pairing, connection, Manager shutdown, and reconnection.

### Backlight at startup

Immediately after attaching the PWM pin, apply the stored brightness or 100% by default. If timer initialization fails, keep GPIO HIGH. If output is zero, reapply even an unchanged brightness value from Manager without rewriting flash.

Run `c++ -std=c++11 test/backlight.cpp -o /tmp/custom-control-deck-backlight && /tmp/custom-control-deck-backlight` to check initialization order and 100%, 55%, and 10% output. Power-cycle with Manager closed and verify that startup and connection screens are visible. Save 55% in Manager and power-cycle again. The backlight should turn on without touching the slider.

### Press feedback

Pressing an actionable button lightens dark colors or darkens light ones. Release or swipe cancellation restores the original color. Empty slots, information tiles, and wake taps are excluded. Try holds, releases, swipes, and wake taps in both light and dark themes. Actions still execute on release.

## Implementation files

| File | Responsibility |
| --- | --- |
| [src/main.cpp](../custom-control-deck-firmware/src/main.cpp) | Packet validation, slot indices, partial redraws, and coordination with Manager's radio.ts |
| [src/layout.h](../custom-control-deck-firmware/src/layout.h) | Rotation, button size, touch bounds, and the deck.tsx preview |
| [src/radio.h](../custom-control-deck-firmware/src/radio.h) | BLE characteristics, security, and serial frames |
| [src/level.h](../custom-control-deck-firmware/src/level.h) | PC slider requests and responses |
| [profiles](hardware.md) | Model IDs, pins, and Manager model list generation |
