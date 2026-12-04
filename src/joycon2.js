// Nintendo Switch 2 Joy-Con 2 BLE transport for Web Bluetooth.
// Protocol details are based on community reverse-engineering and require real-device validation.
const UUID = {
  service: "ab7de9be-89fe-49ad-828f-118f09df7fd0",
  inputLeft: "cc1bbbb5-7354-4d32-a716-a81cb241a32a",
  inputRight: "d5a9e01e-2ffc-4cca-b20c-8b67142bf442",
  command: "649d4ac9-8eb7-4e6c-af44-1ea54fe5f005",
  commandReply: "c765a961-d9d8-4d36-a20a-5315b111836a"
};

const sessions = { left: null, right: null };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function unpackStick(data) {
  const x = data[5] | ((data[6] & 0x0f) << 8);
  const y = (data[6] >> 4) | (data[7] << 4);
  return {
    x: Math.max(-1, Math.min(1, (x - 2048) / 2048)),
    y: Math.max(-1, Math.min(1, (2048 - y) / 2048)),
    rawX: x,
    rawY: y
  };
}

function decodeNativeReport(side, value) {
  const data = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (data.length < 8) return null;
  const primary = data[2] ?? 0;
  const secondary = data[3] ?? 0;
  const left = side === "left";
  const buttons = left ? {
    down: Boolean(primary & 0x01),
    right: Boolean(primary & 0x02),
    left: Boolean(primary & 0x04),
    up: Boolean(primary & 0x08),
    l: Boolean(primary & 0x10),
    zl: Boolean(primary & 0x20),
    minus: Boolean(primary & 0x40),
    stick: Boolean(primary & 0x80),
    capture: Boolean(secondary & 0x01),
    sl: Boolean(secondary & 0x80),
    sr: Boolean(secondary & 0x40)
  } : {
    b: Boolean(primary & 0x01),
    a: Boolean(primary & 0x02),
    y: Boolean(primary & 0x04),
    x: Boolean(primary & 0x08),
    r: Boolean(primary & 0x10),
    zr: Boolean(primary & 0x20),
    plus: Boolean(primary & 0x40),
    stick: Boolean(primary & 0x80),
    home: Boolean(secondary & 0x01),
    c: Boolean(secondary & 0x10),
    sl: Boolean(secondary & 0x80),
    sr: Boolean(secondary & 0x40)
  };
  return {
    axes: unpackStick(data),
    buttons,
    batteryLevel: (data[1] >> 2) & 0x0f,
    reportCounter: data[0],
    receivedAt: performance.now()
  };
}

function buildCommand(command, subcommand, payload = []) {
  const bytes = new Uint8Array(8 + payload.length);
  bytes.set([command, 0x91, 0x01, subcommand, 0x00, payload.length, 0x00, 0x00]);
  bytes.set(payload, 8);
  return bytes;
}

async function writeCommand(characteristic, command, subcommand, payload = []) {
  if (!characteristic) return;
  const bytes = buildCommand(command, subcommand, payload);
  if (characteristic.writeValueWithoutResponse) await characteristic.writeValueWithoutResponse(bytes);
  else await characteristic.writeValue(bytes);
  await delay(12);
}

async function runStartupSequence(commandCharacteristic, side) {
  if (!commandCharacteristic) return { initialized: false, reason: "command characteristic unavailable" };
  const send = (cmd, sub, payload) => writeCommand(commandCharacteristic, cmd, sub, payload);
  // Observed BLE startup profile. Opaque setup commands are kept in one isolated routine.
  await send(0x03, 0x0d, [0x01, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  await send(0x07, 0x01);
  await send(0x16, 0x01);
  await send(0x15, 0x03, [0x00]);
  await send(0x0c, 0x02, [0x94, 0x00, 0x00, 0x00]);
  await send(0x11, 0x03);
  await send(0x0a, 0x08, [
    0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0x35, 0x00, 0x46, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
  ]);
  await send(0x0c, 0x04, [0x94, 0x00, 0x00, 0x00]);
  await send(0x03, 0x0a, [0x09, 0x00, 0x00, 0x00]);
  // Give the controller time to switch into its native side-report stream.
  await delay(80);
  await send(0x0c, 0x02, [0x37, 0x00, 0x00, 0x00]);
  await send(0x0c, 0x04, [0x37, 0x00, 0x00, 0x00]);
  return { initialized: true, side };
}

export function getJoyCon2State(side) {
  return sessions[side]?.state ?? null;
}

export async function connectJoyCon2(side, callbacks = {}) {
  if (side !== "left" && side !== "right") throw new TypeError("side must be 'left' or 'right'");
  if (!("bluetooth" in navigator) || !navigator.bluetooth?.requestDevice) throw new Error("このブラウザはWeb Bluetooth APIに対応していません");
  if (!window.isSecureContext) throw new Error("Web BluetoothにはHTTPSなどのセキュアコンテキストが必要です");

  if (sessions[side]?.device?.gatt?.connected) {
    return sessions[side];
  }
  callbacks.onStatus?.(`Joy-Con 2 (${side === "left" ? "L" : "R"}) のBluetooth広告を検索中…`);

  const pid = side === "left" ? [0x67, 0x20] : [0x66, 0x20];
  const prefix = new Uint8Array([0x01, 0x00, 0x03, 0x7e, 0x05, ...pid]);
  const device = await navigator.bluetooth.requestDevice({
    filters: [{
      manufacturerData: [{
        companyIdentifier: 0x0553,
        dataPrefix: prefix
      }]
    }],
    optionalServices: [UUID.service]
  });

  callbacks.onStatus?.(`Joy-Con 2 (${side === "left" ? "L" : "R"}) にGATT接続中…`);
  if (!device.gatt) throw new Error("このデバイスはGATT接続を提供していません");
  let server;
  try {
    server = await device.gatt.connect();
  } catch (error) {
    throw new Error(`GATT接続に失敗しました: ${error.message ?? error}`);
  }
  let service;
  try {
    service = await server.getPrimaryService(UUID.service);
  } catch (error) {
    device.gatt.disconnect();
    throw new Error(`Joy-Con 2サービスを取得できません: ${error.message ?? error}`);
  }
  const inputUuid = side === "left" ? UUID.inputLeft : UUID.inputRight;
  // Use the side-specific native report. The common 0x05 report has a
  // different packet layout and must not be decoded with this native parser.
  let inputCharacteristic;
  try {
    inputCharacteristic = await service.getCharacteristic(inputUuid);
  } catch (error) {
    device.gatt.disconnect();
    throw new Error(`入力Characteristicを取得できません: ${error.message ?? error}`);
  }

  let commandCharacteristic = null;
  try {
    commandCharacteristic = await service.getCharacteristic(UUID.command);
  } catch (error) {
    console.warn("Joy-Con 2 command characteristic unavailable:", error);
  }

  const state = {
    connected: true,
    side,
    axes: { x: 0, y: 0, rawX: 2048, rawY: 2048 },
    buttons: {},
    batteryLevel: null,
    reportCounter: null,
    receivedAt: 0,
    reports: 0,
    initialized: false
  };
  const session = { side, device, server, service, inputCharacteristic, commandCharacteristic, state };
  sessions[side] = session;

  const onNotification = event => {
    const decoded = decodeNativeReport(side, event.target.value);
    if (!decoded) return;
    Object.assign(state, decoded);
    state.connected = true;
    state.reports += 1;
    callbacks.onInput?.(side, state);
    callbacks.onStatus?.(`Joy-Con 2 (${side === "left" ? "L" : "R"}) 入力受信中 · ${state.reports} reports · battery field ${state.batteryLevel}`);
  };
  inputCharacteristic.addEventListener("characteristicvaluechanged", onNotification);
  try {
    await inputCharacteristic.startNotifications();
  } catch (error) {
    device.gatt.disconnect();
    sessions[side] = null;
    throw new Error(`入力通知を開始できません: ${error.message ?? error}`);
  }

  device.addEventListener("gattserverdisconnected", () => {
    state.connected = false;
    state.axes.x = state.axes.y = 0;
    state.buttons = {};
    sessions[side] = null;
    callbacks.onStatus?.(`Joy-Con 2 (${side === "left" ? "L" : "R"}) が切断されました`);
  });

  if (commandCharacteristic) {
    try {
      const result = await runStartupSequence(commandCharacteristic, side);
      state.initialized = result.initialized;
    } catch (error) {
      console.warn("Joy-Con 2 startup sequence did not fully complete:", error);
      callbacks.onStatus?.("接続はできましたが、初期化コマンドの一部に失敗しました。入力を確認してください。");
    }
  }

  callbacks.onStatus?.(`Joy-Con 2 (${side === "left" ? "L" : "R"}) 接続済み · 入力通知を待機中`);
  return session;
}

export async function disconnectJoyCon2(side) {
  const session = sessions[side];
  if (!session) return;
  session.state.connected = false;
  session.state.axes.x = session.state.axes.y = 0;
  session.state.buttons = {};
  if (session.device?.gatt?.connected) session.device.gatt.disconnect();
  sessions[side] = null;
}
