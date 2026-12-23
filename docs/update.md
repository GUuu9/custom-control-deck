**English** · [한국어](update_ko.md)

# Release notes

## 2026-12-23 · Manager and firmware 0.1.0

Manager now manages plugins in the sidebar and renders idle screens in a sandbox. The calendar example supports month navigation and a clock with a date. Firmware accepts verified screen updates and reports touch gestures. USB firmware installation, recovery, GitHub release packaging and local version archives are included.

Source syntax and diff checks passed. Hardware flashing and recovery remain unverified on all three models.

## 2026-12-23 · Project license

Anyone may reuse, modify and share the code for free under the [license](../LICENSE). Sales are prohibited. Future Manager packages are configured to include the license. JSON syntax and diff checks passed. Packaging was not tested.

## 2026-12-23 · Manager 0.0.0

Firmware, Manager, and bilingual guides now share one repository. This revision includes board-specific button layouts, USB and BLE synchronization, custom button images, keyboard shortcuts, live information tiles, and the plugin SDK with optional OBS and Discord examples.

The project owner completed desktop builds for Windows (NSIS EXE), macOS (Intel DMG), and Linux (x86_64 and ARM64 AppImages). All four local packages passed SHA-256 file verification. This check covers the files on disk. Installation, signing, device connectivity, and plugin behavior still need separate verification. Linux PC controls and keyboard shortcuts remain unsupported.
