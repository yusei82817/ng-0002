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

Press Escape while the pointer is locked to open the pause menu. It contains a resume action, a WebHID connection action for original Joy-Con devices, separate left/right Joy-Con 2 BLE connection actions, and live controller diagnostics.


## Nintendo Switch 2 Joy-Con 2 (BLE)

Joy-Con 2 uses Nintendo's BLE GATT controller service rather than relying on the original Joy-Con WebHID driver.

- Manufacturer Company ID: `0x0553`
- Advertising prefix: `01 00 03 7e 05`
- Left product ID: `0x2067`; right product ID: `0x2066`
- Primary service: `ab7de9be-89fe-49ad-828f-118f09df7fd0`
- Native left input notify: `cc1bbbb5-7354-4d32-a716-a81cb241a32a`
- Native right input notify: `d5a9e01e-2ffc-4cca-b20c-8b67142bf442`
- Command write: `649d4ac9-8eb7-4e6c-af44-1ea54fe5f005`

The BLE module performs device discovery, GATT connection, input notification subscription, a documented best-effort startup command sequence, and native 63-byte side-report decoding. It deliberately requires the side-specific native report characteristic; it does not misinterpret the different common-report format. It maps the left stick to movement, the right stick to camera look, right A/B/X to jump/break/place, and left D-pad up/down to hotbar selection. The 12-bit stick values currently use an approximate neutral of 2048 with a software deadzone; factory calibration reading is not yet implemented.

The connection UI exposes separate L/R selection buttons so the two Joy-Cons can be connected independently. A disconnect clears the side's input state. Gamepad API and original Joy-Con WebHID support remain available as fallbacks.

**Compatibility status:** this is an experimental browser implementation. ChromeOS/Web Bluetooth support, service discovery behavior, initialization timing, and physical controller input must be tested on the actual Chromebook and Joy-Con 2 hardware. The protocol notes are community reverse-engineering, not an official Nintendo specification. HD Rumble, optical mouse, IMU motion controls, calibration flash reads, and reconnect automation are not yet implemented.


## GitHub Pages deployment

The repository includes a GitHub Actions workflow at `.github/workflows/pages.yml`. Set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** once. The workflow publishes the repository root as a static site; no Node.js build step is required.

The site uses relative paths so it can run under the project subpath on GitHub Pages. Web Bluetooth still requires a secure context, a compatible Chromium browser, and a user gesture for the device chooser. GitHub Pages provides HTTPS, but it cannot make an unsupported browser or controller protocol compatible.
