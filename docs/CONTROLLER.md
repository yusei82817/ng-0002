# Controller Support

Block Blank Bland uses a hybrid controller input layer.

## APIs

- **Gamepad API** handles movement, camera look, jump, block breaking/placing, and hotbar selection.
- **WebHID API** requests access to Nintendo Joy-Con devices and uses the `joy-con-webhid` driver to initialize the controllers and receive their HID input reports.
- Keyboard and mouse controls remain available.

The Joy-Con WebHID driver is loaded on demand from `joy-con-webhid@0.11.0` through esm.sh. The driver is published under the Apache-2.0 license.

## Initial setup

1. Pair the Joy-Con with ChromeOS using the system Bluetooth settings.
2. Open the game from a secure HTTPS origin, such as GitHub Pages.
3. Click **Joy-Conを接続（WebHID）** and select a Joy-Con in the browser permission dialog.
4. Repeat the connection action for the other Joy-Con if using a pair.
5. Enter the world. The upper-right diagnostic panel shows Gamepad API device names, axes, and currently pressed button indices.

Chrome on ChromeOS supports WebHID. The browser still requires the user to explicitly grant access to each selected HID device.

## Current input mapping

| Input | Action |
|---|---|
| Left stick / axes 0-1 | Move |
| Right stick / axes 0-1 on the right Joy-Con | Look |
| Standard gamepad axes 2-3 | Look |
| Gamepad button 0 | Jump |
| Gamepad button 1 | Break block |
| Gamepad button 2 | Place block |
| D-pad up/down (buttons 12/13) | Change selected block |
| WASD / Space / mouse | Existing keyboard and mouse controls |

The Gamepad API mapping can vary by browser, operating system, and controller mode. The diagnostic panel is included to make the actual reported axes and button indices visible during testing.

## Compatibility notes

- The WebHID driver is designed for the original Nintendo Switch Joy-Con family.
- Nintendo Switch 2 Joy-Con 2 support is **not verified** by this implementation. They may still be usable if ChromeOS exposes them through the Gamepad API, but the WebHID driver path should not be assumed to work.
- WebHID requires a supported browser and a secure context. Device access is permission-gated.
- The game has not yet been tested with physical Joy-Con hardware. Button mapping and split-controller axis behavior remain subject to device testing.


## Pause menu

Press Escape while the pointer is locked to open the pause menu. It contains a resume action, a WebHID Joy-Con connection action, a generic Web Bluetooth GATT device picker, and live Gamepad API diagnostics. Bluetooth GATT selection is an optional device utility and does not provide Joy-Con gamepad input by itself. The Web Bluetooth action requests any selectable device and optionally requests the standard Battery Service; actual GATT service access depends on the selected device.
