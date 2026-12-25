// Native builds own the device on the Rust side. Static builds use the same
// Rust Session through Wasm and provide only a WebHID packet exchange function.
const local = location.hostname === "127.0.0.1";
const token =
  local &&
  (new URLSearchParams(location.hash.slice(1)).get("mkod") || sessionStorage.getItem("mkod-session"));
export const desktop = !!token;
if (desktop) {
  sessionStorage.setItem("mkod-session", token);
  history.replaceState(null, "", location.pathname);
}

let wasm, keyboard, usb, models, lost;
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

export async function init(onLost) {
  lost = onLost;
  if (desktop) {
    setInterval(
      () =>
        native({ op: "ping" }).catch(() => lost("Связь с MKOD потеряна. Запустите приложение заново.")),
      30000,
    );
    models = await native({ op: "catalog" });
  } else {
    wasm = await import("./mkod.js");
    await wasm.default();
    models = JSON.parse(wasm.catalog());
    navigator.hid?.addEventListener("disconnect", (event) => {
      if (event.device === usb) lost("Клавиатура отключена. Проверьте соединение USB.");
    });
  }
  return models;
}

export const attached = () => serial(() => native({ op: "attached" }));
export const list = () => serial(() => native({ op: "list" }));

function exchange(device, id, message) {
  return new Promise((resolve, reject) => {
    const end = () => {
      clearTimeout(timer);
      device.removeEventListener("inputreport", receive);
    };
    const receive = (event) => {
      if (event.reportId !== id) return;
      const { buffer, byteOffset, byteLength } = event.data;
      const bytes = new Uint8Array(buffer, byteOffset, byteLength);
      if (bytes[0] !== message[0] || bytes[1] !== message[1]) return;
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

function match(device) {
  return models
    .map((m) => m.board)
    .find(
      (b) =>
        b.vendorId === device.vendorId &&
        b.productId === device.productId &&
        device.collections.some((c) => c.usagePage === b.usagePage && c.usage === b.usage),
    );
}

async function closeDevice() {
  if (desktop) return native({ op: "disconnect" });
  keyboard?.free();
  keyboard = undefined;
  const previous = usb;
  usb = undefined;
  if (previous?.opened) await previous.close().catch(() => {});
}
export const disconnect = () => serial(closeDevice);

export async function connect(index) {
  if (desktop) return serial(() => native({ op: "connect", index }));
  if (!navigator.hid)
    throw new Error("Нужен Chrome или Edge с WebHID. Откройте MKOD через HTTPS или localhost.");
  const filters = models.map(({ board: { vendorId, productId, usagePage, usage } }) => ({
    vendorId,
    productId,
    usagePage,
    usage,
  }));
  const devices = await navigator.hid.requestDevice({ filters });
  if (!devices.length) return null;
  const device = devices.find(match);
  if (!device) throw new Error("Не найден интерфейс настройки этой клавиатуры.");
  return serial(async () => {
    const b = match(device);
    await closeDevice();
    try {
      await device.open();
      usb = device;
      keyboard = new wasm.Keyboard(b.vendorId, b.productId, b.usagePage, b.usage, (id, msg) =>
        exchange(device, id, msg),
      );
      return JSON.parse(await keyboard.run('{"op":"read"}'));
    } catch (error) {
      await closeDevice();
      throw error;
    }
  });
}

export const run = (command) =>
  serial(async () => {
    if (desktop) return native(command);
    if (!keyboard) throw new Error("Устройство отключено.");
    return JSON.parse(await keyboard.run(JSON.stringify(command)));
  });
