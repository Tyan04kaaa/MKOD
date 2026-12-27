// Native builds own the device on the Rust side. Static builds use the same
// Rust Session through Wasm and provide only a WebHID packet exchange function.
const local = location.hostname === "127.0.0.1";
const token =
  local &&
  (new URLSearchParams(location.hash.slice(1)).get("mkod") ||
    sessionStorage.getItem("mkod-session"));
export const desktop = !!token;
if (desktop) {
  sessionStorage.setItem("mkod-session", token);
  history.replaceState(null, "", location.pathname);
}

let wasm, keyboard, usb, models;
export let activeId = null;
let cache = Object.create(null);
let saving = Promise.resolve();
export const storage = {
  getItem(key) {
    return desktop ? (cache[key] ?? null) : localStorage.getItem(key);
  },
  setItem(key, data) {
    if (!desktop) return localStorage.setItem(key, data);
    cache[key] = data;
    saving = saving
      .then(() => native({ op: "settingsPut", key, data }))
      .catch((e) => {
        window.dispatchEvent(new CustomEvent("storageError", { detail: e.message }));
      });
  },
};
const webIds = new WeakMap();
let nextId = 0;
let tail = Promise.resolve();
function serial(task) {
  const run = tail.then(task, task);
  tail = run.catch(() => {});
  return run;
}

async function native(data) {
  const res = await fetch("./api", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-MKOD": token },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("Сеанс завершён. Откройте MKOD заново.");
  const msg = await res.json();
  if (msg.error) throw new Error(msg.error);
  return msg.data;
}

export async function init(onLost, onChange = () => {}) {
  if (desktop) {
    setInterval(
      () =>
        native({ op: "ping" }).catch(() =>
          onLost("Связь с MKOD потеряна. Запустите приложение заново."),
        ),
      30000,
    );
    models = await native({ op: "catalog" });
    cache = await native({ op: "settingsList" });
  } else {
    wasm = await import("./mkod.js?v=53f4a74d9844");
    await wasm.default();
    models = JSON.parse(wasm.catalog());
    navigator.hid?.addEventListener("connect", ({ device }) => {
      if (match(device)) onChange();
    });
    navigator.hid?.addEventListener("disconnect", ({ device }) => {
      if (!webIds.delete(device)) return;
      if (device === usb) {
        activeId = null;
        disconnect();
        onLost("Клавиатура отключена. Проверьте соединение USB.");
      }
      onChange();
    });
  }
  return models;
}

function candidate(device) {
  const board = match(device);
  if (!board) return null;
  if (!webIds.has(device)) webIds.set(device, ++nextId);
  return { id: webIds.get(device), board, device };
}

// Enumeration must never open the browser's permission picker. Device objects
// are local handles, retained only for the current USB connection.
export const list = () =>
  serial(async () => {
    if (desktop) return native({ op: "list" });
    if (!navigator.hid?.getDevices) return [];
    const devices = await navigator.hid.getDevices();
    return [...new Set(devices)]
      .map(candidate)
      .filter(Boolean)
      .sort((a, b) => a.id - b.id);
  });

// A delayed read from another row/page may share the command prefix.
// Wait for the addressed response while keeping the original timeout.
function sparkReply(message, bytes) {
  const op = message[0] * 256 + message[1];
  if ([0x020a, 0x0212].includes(op) && bytes[0] === 2 && bytes[1] === 255) return true;
  const length = [
    0x1301, 0x1303, 0x0301, 0x0303, 0x0401, 0x0403, 0x0501, 0x0503, 0x0601, 0x0703,
  ].includes(op)
    ? 4
    : op === 0x0701
      ? 3
      : 2;
  for (let i = 0; i < length; i++) if (bytes[i] !== message[i]) return false;
  return true;
}
function exchange(device, id, message) {
  return new Promise((resolve, reject) => {
    let pendingDepth;
    const end = () => {
      clearTimeout(timer);
      clearTimeout(pendingDepth);
      device.removeEventListener("inputreport", receive);
    };
    const receive = (event) => {
      if (event.reportId !== id) return;
      const { buffer, byteOffset, byteLength } = event.data;
      const bytes = new Uint8Array(buffer, byteOffset, byteLength);
      if (
        id === 0
          ? !sparkReply(message, bytes)
          : bytes[0] !== message[0] || bytes[5] !== message[5] || bytes[6] !== message[6]
      )
        return;
      // Only the O3C live poll can have a short status followed by data.
      // Keep the listener for the matching report. Rust checks either frame.
      if (
        (id === 0x21 || id === 0x22) &&
        bytes[5] === 0x15 && bytes[6] === 1 && bytes[3] === 4 && bytes[4] === 0x40
      ) {
        if (pendingDepth === undefined) {
          const status = bytes.slice();
          pendingDepth = setTimeout(() => {
            end();
            resolve(status);
          }, 28);
        }
        return;
      }
      end();
      resolve(bytes.slice());
    };
    const timer = setTimeout(() => {
      end();
      reject("Клавиатура не ответила. Закройте другие драйверы и подключите её заново.");
    }, 1500);
    device.addEventListener("inputreport", receive);
    device.sendReport(id, message).catch(() => {
      end();
      reject("Ошибка отправки WebHID. Проверьте подключение USB.");
    });
  });
}

function interfaces() {
  return models.flatMap(({ board: b }) =>
    b.alternate ? [b, { ...b, usagePage: b.alternate[0], usage: b.alternate[1] }] : [b],
  );
}
function matches(device) {
  return interfaces().filter(
    (b) =>
      b.vendorId === device.vendorId &&
      b.productId === device.productId &&
      device.collections?.some((c) => c.usagePage === b.usagePage && c.usage === b.usage),
  );
}

const match = (device) => matches(device)[0];
async function closeDevice() {
  activeId = null;
  if (desktop) return native({ op: "disconnect" });
  keyboard?.free();
  keyboard = undefined;
  const previous = usb;
  usb = undefined;
  if (previous?.opened) await previous.close().catch(() => {});
}
export const disconnect = () => serial(closeDevice);

async function requestAccess() {
  if (!navigator.hid)
    throw new Error("Нужен Chrome или Edge с WebHID. Откройте MKOD через HTTPS или localhost.");
  const filters = interfaces().map(({ vendorId, productId, usagePage, usage }) => ({
    vendorId,
    productId,
    usagePage,
    usage,
  }));
  const devices = await navigator.hid.requestDevice({ filters }).catch((error) => {
    if (error.name === "NotFoundError") return [];
    throw error;
  });
  if (!devices.length) return null;
  const device = devices.find((d) => match(d)?.usagePage === 0xff12) || devices.find(match);
  if (!device) throw new Error("Не найден интерфейс настройки этой клавиатуры.");
  return candidate(device);
}

export async function connect(choice) {
  if (desktop)
    return serial(async () => {
      const state = await native({ op: "connect", id: choice.id });
      activeId = choice.id;
      return state;
    });
  // Only an explicit click without a known device requests new permission.
  const selected = choice ?? (await requestAccess());
  if (!selected) return null;
  return serial(async () => {
    const { device, id } = selected;
    const b = match(device);
    if (!b || webIds.get(device) !== id) throw new Error("Клавиатура отключена.");
    await closeDevice();
    try {
      usb = device;
      await device.open();
      // O3C v1 may expose both report sizes on the same HID handle.
      // Only retry an initial read on this exact device, never a write.
      const errors = [];
      let fallback;
      try {
        for (const iface of matches(device)) {
          if (webIds.get(device) !== id) throw new Error("Клавиатура отключена.");
          keyboard = new wasm.Keyboard(
            iface.vendorId,
            iface.productId,
            iface.usagePage,
            iface.usage,
            (reportId, msg) => exchange(device, reportId, msg),
          );
          try {
            const state = JSON.parse(await keyboard.run('{"op":"read"}'));
            if (webIds.get(device) !== id) throw new Error("Клавиатура отключена.");
            // Keep the first usable view while checking a second collection.
            // Never switch USB objects or re-run a pending edit.
            if (state.pad?.readOnly) {
              if (!fallback) {
                fallback = { keyboard, state };
                keyboard = undefined;
              } else {
                keyboard.free();
                keyboard = undefined;
              }
              continue;
            }
            activeId = id;
            return state;
          } catch (err) {
            errors.push(err?.message || String(err));
            keyboard.free();
            keyboard = undefined;
          }
        }
        if (webIds.get(device) !== id) throw new Error("Клавиатура отключена.");
        if (!fallback) throw new Error(errors.join("\n"));
        const { state } = fallback;
        keyboard = fallback.keyboard;
        fallback = undefined;
        activeId = id;
        return state;
      } finally {
        fallback?.keyboard.free();
      }
    } catch (error) {
      await closeDevice();
      throw error;
    }
  });
}

export function run(command) {
  const id = activeId;
  return serial(async () => {
    if (id === null || id !== activeId) throw new Error("Устройство отключено.");
    if (desktop) return native({ op: "run", id, command });
    const data = await keyboard.run(JSON.stringify(command));
    if (id !== activeId && command.op !== "rate") throw new Error("Устройство отключено.");
    return JSON.parse(data);
  });
}
