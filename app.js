import * as bridge from "./bridge.js?v=46ad116d7cd7";
import { icon } from "./icons.js?v=46ad116d7cd7";
import { switchArt } from "./art.js?v=46ad116d7cd7";
import { switches, fallback, styles, profileFor, presetTravel } from "./switches.js?v=46ad116d7cd7";

const $ = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const escapeHtml = (str) =>
  String(str).replace(
    /[<>&"']/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c],
  );
// serde_json::Value and editor-created objects can order the same fields differently.
function equal(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
  );
}
const mm = (v) => (v / 1000).toFixed(v % 10 ? 3 : 2).replace(".", ",");
const hex = (n) => n.toString(16).toUpperCase().padStart(4, "0");
const rgbHex = (rgb) => "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
const colorArr = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const codes = {
  40: "Enter",
  41: "Esc",
  42: "Backspace",
  43: "Tab",
  44: "Пробел",
  45: "-",
  46: "=",
  47: "[",
  48: "]",
  49: "\\",
  51: ";",
  52: "'",
  53: "`",
  54: ",",
  55: ".",
  56: "/",
  57: "Caps",
  70: "PrtSc",
  71: "ScrLk",
  72: "Pause",
  73: "Ins",
  74: "Home",
  75: "PgUp",
  76: "Del",
  77: "End",
  78: "PgDn",
  79: "→",
  80: "←",
  81: "↓",
  82: "↑",
  224: "Ctrl",
  225: "Shift",
  226: "Alt",
  227: "Win",
  228: "Ctrl",
  229: "Shift",
  230: "Alt",
  231: "Win",
  61697: "Fn",
};
[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890"].forEach((c, i) => (codes[4 + i] = c));
for (let i = 1; i <= 12; i++) codes[i + 57] = "F" + i;
const WASD = [26, 4, 22, 7],
  arrows = [80, 81, 82, 79];
const label = (code) => codes[code] ?? (code ? "0x" + hex(code) : "—");
function cap(code, width) {
  if (code === 44) return '<i class="space"></i>';
  if (code === 227 || code === 231) return icon("win");
  if (code === 42) return icon("back", 20);
  if (code === 229 && width < 6) return icon("shift");
  if (arrows.includes(code)) return icon("arrow", 18, { 82: 0, 80: -90, 79: 90, 81: 180 }[code]);
  if (code === 40 && width >= 8) return "Enter " + icon("enter", 16);
  return escapeHtml(label(code));
}

let catalog,
  saved,
  draft,
  online = false,
  busy = false,
  locked = false,
  showValues = false;
let devices = [],
  scanning = false,
  rescan = false,
  changingRate = false,
  scanError = "";

let tab = "travel",
  selection = new Set(),
  messageTimer,
  capture = 0,
  peak = 0,
  drag = null;
const selected = () => [...selection].map((i) => draft.keys[i]);
const dirtyKeys = () => draft.keys.filter((k, i) => !equal(k, saved.keys[i]));
const changed = () => !!draft && !equal(draft, saved);
const isHardware = () => online && !locked;
// IDs identify an attachment. The model fingerprint namespaces saved demos
// independently of USB names and product IDs reused by other manufacturers.
const deviceSet = () => devices.map((d) => d.id).join(",");
const modelId = (b) => [b.vendorId, b.productId, b.usagePage, b.usage, b.boardId].join(".");
const demoStorage = () => (bridge.desktop ? sessionStorage : localStorage);
const demoKey = (board, p) => "mkod.v2." + modelId(board) + "." + p;
const setText = (sel, text) => {
  $(sel).textContent = text;
};
function notify(message, error = false) {
  const t = $("#toast");
  clearTimeout(messageTimer);
  t.hidden = false;
  t.classList.toggle("error", error);
  t.textContent = message;
  messageTimer = setTimeout(() => (t.hidden = true), error ? 7500 : 3200);
}
const errorText = (e) => e?.message || String(e);
function dialog(title, body) {
  setText("#modal-title", title);
  $("#content").innerHTML = body;
  if (!$("#modal").open) $("#modal").showModal();
}
function close() {
  $("#modal").close();
}
$("#close").onclick = close;
$("#modal").addEventListener("click", (ev) => {
  const rect = $("#modal").getBoundingClientRect();
  if (
    ev.target === $("#modal") &&
    (ev.clientX < rect.left ||
      ev.clientX > rect.right ||
      ev.clientY < rect.top ||
      ev.clientY > rect.bottom)
  )
    close();
});
function confirmAction(title, copy, action, fn) {
  dialog(
    title,
    `<p>${escapeHtml(copy)}</p><div class="dialog-buttons"><button id="no">Назад</button><button class="primary" id="yes">${action}</button></div>`,
  );
  $("#no").onclick = close;
  $("#yes").onclick = () => {
    close();
    fn();
  };
}
function guard(fn) {
  if (!changed()) return fn();
  confirmAction(
    "Отменить изменения?",
    "Несохранённые правки текущего профиля будут потеряны.",
    "Продолжить",
    fn,
  );
}
function lost(message) {
  if (!online || locked || changingRate) return;
  locked = true;
  capture++;
  if ($("#modal").open && !$("#usb")) close();
  bar();
  notify(message, true);
}

async function working(fn, mayWrite = false) {
  if (busy) return;
  capture++;
  busy = true;
  document.body.classList.add("busy");
  $("#entry").inert = $("#editor").inert = true;
  bar();
  try {
    await fn();
  } catch (e) {
    if (online && e?.name !== "NotFoundError") locked = true;
    const text = errorText(e);
    if (!draft) feedback("Проверьте подключение и повторите попытку.");
    dialog(
      mayWrite ? "Запись не подтверждена" : "Не удалось подключиться",
      `<p>${escapeHtml(text)}</p>${mayWrite ? "<p>Часть настроек могла измениться. Перечитайте профиль перед продолжением.</p>" : ""}<div class="dialog-buttons"><button id="dismiss">Закрыть</button></div>`,
    );
    $("#dismiss").onclick = close;
  } finally {
    busy = false;
    document.body.classList.remove("busy");
    $("#entry").inert = $("#editor").inert = false;
    bar();
    if (tab === "test" && isHardware()) monitor();
    if (rescan && !scanning) scanDevices();
  }
}
function load(state, real, keepSelection = false, source = null) {
  for (const k of state.keys) k.hwRange ??= k.range;
  if (real) restorePresets(state, source);
  $("#entry").hidden = true;
  $("#editor").hidden = false;
  feedback();
  online = real;
  locked = false;
  saved = structuredClone(state);
  draft = structuredClone(state);
  if (!keepSelection) {
    $("#toast").hidden = true;
    tab = "travel";
    drag = null;
    selection = new Set(draft.keys.flatMap((k, i) => (WASD.includes(k.original) ? [i] : [])));
    if (!selection.size) selection.add(0);
  }
  render();
}
function useDemo(board, profile = 0) {
  const state = structuredClone(catalog.find((x) => modelId(x.board) === modelId(board)));
  state.profile = profile;
  try {
    const storage = demoStorage();
    const data = JSON.parse(
      storage.getItem(demoKey(board, profile)) ??
        storage.getItem("mkod.v1." + board.productId + "." + profile),
    );
    // Coordinates and model identity always come from the Rust catalog.
    const byte = (v) => Number.isInteger(v) && v >= 0 && v <= 255;
    const values = (source, sample) => Object.keys(sample).every((n) => byte(source[n]));
    if (
      data &&
      data.keys.length === state.keys.length &&
      modelId(data.board) === modelId(board) &&
      values(data.light, state.light) &&
      data.light.slot < 8 &&
      data.palette.length === 8 &&
      data.palette.every((c) => c.length === 3 && c.every(byte)) &&
      data.keys.every(
        (k) =>
          Number.isInteger(k.code) &&
          Object.keys(state.keys[0].travel).every((n) => Number.isInteger(k.travel[n])),
      )
    ) {
      state.keys.forEach((k, i) => {
        k.code = data.keys[i].code;
        k.travel = data.keys[i].travel;
        if (byId.has(data.keys[i].preset)) {
          k.preset = data.keys[i].preset;
          k.range = byId.get(k.preset).travel;
        }
      });
      state.palette = data.palette;
      state.light = data.light;
      if (state.rates.includes(data.hz)) state.hz = data.hz;
    }
  } catch {}
  load(state, false);
}
function feedback(message = "") {
  setText("#loading", message);
  $("#loading").hidden = !message;
}
function returnHome() {
  close();
  guard(() =>
    working(async () => {
      if (online) await bridge.disconnect();
      online = locked = false;
      draft = saved = undefined;
      devices = [];
      selection.clear();
      tab = "travel";
      delete document.body.dataset.tab;
      $("#editor").hidden = true;
      $("#entry").hidden = false;
      $("#toast").hidden = true;
      $("#matrix").replaceChildren();
      $("#panel").replaceChildren();
      $("#cards").replaceChildren();
      feedback();
      document.title = "MKOD — Подключение";
      window.scrollTo(0, 0);
    }),
  );
}
function demo(board) {
  close();
  guard(() =>
    working(async () => {
      if (online) await bridge.disconnect();
      useDemo(board);
    }),
  );
}
function connectDevice(choice) {
  close();
  return guard(() =>
    working(async () => {
      if (!draft)
        feedback(bridge.desktop ? "Поиск клавиатуры…" : "Выберите клавиатуру в окне браузера…");
      if (bridge.desktop && !choice) {
        devices = await bridge.list();
        scanError = "";
        if (devices.length !== 1) {
          feedback(
            devices.length
              ? "Выберите клавиатуру."
              : "Устройство не найдено. Проверьте USB и повторите попытку.",
          );
          if (devices.length || draft) chooseDevice();
          return;
        }
        choice = devices[0];
      }
      const data = await bridge.connect(choice);
      if (!data) {
        if (!draft) feedback("Выбор отменён. Нажмите «Подключить», чтобы повторить.");
        return;
      }
      load(data, true);
      $("#toast").hidden = true;
      rescan = true;
    }),
  );
}
function chooseRate() {
  if (locked || busy || !draft.rates.length) return;
  if (changed()) return notify("Сначала сохраните или отмените правки профиля.", true);
  dialog(
    "Частота опроса",
    `<p>${online ? "При смене частоты клавиатура может на несколько секунд отключиться от USB. MKOD проверит новое значение после подключения." : "Пробный режим. Частота изменится только в демопрофиле."}</p>` +
      draft.rates
        .map(
          (hz) =>
            `<button class="option" data-hz="${hz}" aria-current="${draft.hz === hz}">${icon("pulse")}${hz} Гц <small>${draft.hz === hz ? icon("check") : (1000 / hz).toLocaleString("ru") + " мс"}</small></button>`,
        )
        .join(""),
  );
  all("[data-hz]").forEach(
    (button) =>
      (button.onclick = () => {
        const hz = +button.dataset.hz;
        close();
        if (hz === draft.hz) return;
        if (!online) {
          draft.hz = hz;
          bar();
          return;
        }
        confirmAction(
          "Установить " + hz + " Гц?",
          draft.board.name + ". Дождитесь повторного подключения по USB.",
          "Изменить",
          () => setRate(hz),
        );
      }),
  );
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function setRate(hz) {
  return working(async () => {
    const same = (d) => modelId(d.board) === modelId(draft.board);
    const current = (await bridge.list()).filter(same);
    if (current.length !== 1 || current[0].id !== bridge.activeId) {
      notify("Для смены частоты оставьте подключённой одну клавиатуру этой модели.", true);
      return;
    }
    changingRate = true;
    try {
      await bridge.run({ op: "rate", hz });
      await bridge.disconnect();
      await delay(950);
      for (let i = 0; i < 10; i++) {
        const found = (await bridge.list()).filter(same);
        if (found.length > 1) break;
        if (found.length === 1) {
          let state;
          try {
            state = await bridge.connect(found[0]);
          } catch {
            break;
          }
          load(state, true, true);
          rescan = true;
          if (state.hz === hz) notify("Частота подтверждена · " + hz + " Гц");
          else notify("Изменение не подтверждено. Клавиатура сообщает " + state.hz + " Гц.", true);
          return;
        }
        await delay(650);
      }
      throw Error("Не удалось проверить частоту. Заново выберите клавиатуру в меню устройств.");
    } finally {
      changingRate = false;
    }
  }, true);
}

function deviceLabel(device) {
  const copies = devices.filter((d) => modelId(d.board) === modelId(device.board));
  return device.board.name + (copies.length > 1 ? " · №" + (copies.indexOf(device) + 1) : "");
}

function usbOptions() {
  const panel = $("#usb");
  if (!panel) return;
  const rows = devices.map((device) => {
    const current = device.id === bridge.activeId && isHardware();
    return `<button class="option" data-device="${device.id}" ${current ? 'aria-current="true"' : ""}>
      ${icon("plug")}${escapeHtml(deviceLabel(device))}<small>${current ? icon("check") : "Подключить"}</small>
    </button>`;
  });
  const hint = bridge.desktop
    ? "Подключите клавиатуру по USB и обновите список."
    : navigator.hid
      ? "Разрешите доступ к клавиатуре в окне браузера."
      : "Для доступа к USB откройте MKOD в Chrome или Edge через HTTPS или localhost.";
  panel.innerHTML =
    "<h3>Устройства USB</h3>" +
    (scanError ? `<p>${escapeHtml(scanError)}</p>` : rows.join("") || `<p>${hint}</p>`) +
    (bridge.desktop
      ? `<button id="rescan" class="plain">${icon("refresh", 16)}Обновить список</button>`
      : navigator.hid
        ? `<button class="option" id="webhid">${icon("plug")}${devices.length ? "Добавить клавиатуру" : "Разрешить доступ"}<small>WebHID</small></button>`
        : "");
  for (const button of panel.querySelectorAll("[data-device]")) {
    const choice = devices.find((d) => d.id === +button.dataset.device);
    button.onclick = () => (button.hasAttribute("aria-current") ? close() : connectDevice(choice));
  }
  if ($("#webhid")) $("#webhid").onclick = () => connectDevice();
  if ($("#rescan")) $("#rescan").onclick = () => scanDevices();
}
function chooseDevice(demoOnly = false) {
  const options = catalog
    .map(
      ({ board }, i) =>
        `<button class="option" data-demo="${i}">${icon("keyboard", 21)}${escapeHtml(board.name)}<small>${draft && !online && modelId(draft.board) === modelId(board) ? icon("check") : "Демо"}</small></button>`,
    )
    .join("");
  dialog(
    demoOnly ? "Деморежим" : "Клавиатура",
    `${demoOnly ? "" : '<div id="usb"></div><h3>Деморежим</h3>'}${options}<p>${bridge.desktop ? "Демопрофили доступны до закрытия окна." : "В деморежиме изменения сохраняются только в этом браузере."}</p>`,
  );
  all("[data-demo]").forEach((btn) => (btn.onclick = () => demo(catalog[+btn.dataset.demo].board)));
  if (!demoOnly) {
    usbOptions();
    if (!scanning) scanDevices();
  }
}

// One scan at a time. USB events arriving during a read/write are coalesced;
// they must not replace an active session, a confirmation or unsaved edits.
async function scanDevices() {
  if (!draft && !($("#modal").open && $("#usb"))) return;
  if (!catalog || document.hidden || scanning || busy) {
    rescan = true;
    return;
  }
  scanning = true;
  rescan = false;
  try {
    const before = deviceSet();
    const found = await bridge.list();
    if (busy) {
      rescan = true;
      return;
    }
    devices = found;
    const updated = before !== deviceSet() || !!scanError;
    scanError = "";
    if (bridge.activeId !== null && !devices.some((d) => d.id === bridge.activeId)) {
      lost("Клавиатура отключена. Нажмите «Подключить» для повторного подключения.");
      await bridge.disconnect();
    }
    if (updated) {
      usbOptions();
      bar();
    }
  } catch (e) {
    const message = errorText(e);
    if (scanError !== message) {
      scanError = message;
      if (isHardware()) lost(message);
      else notify(message, true);
      usbOptions();
    }
  } finally {
    scanning = false;
    if (rescan && !busy && !document.hidden) scanDevices();
  }
}
function chooseProfile() {
  dialog(
    "Профили",
    `<p>${online ? "Выбор профиля переключит клавиатуру." : "Профили деморежима хранятся отдельно от устройства."}</p>` +
      draft.profiles
        .map(
          (name, i) =>
            `<button class="option" data-profile="${i}">${icon("layers")}${escapeHtml(name)}<small>${i === draft.profile ? icon("check") : ""}</small></button>`,
        )
        .join(""),
  );
  all("[data-profile]").forEach(
    (b) =>
      (b.onclick = () => {
        close();
        const profile = +b.dataset.profile;
        if (profile === draft.profile) return;
        guard(() =>
          working(async () => {
            if (!online) useDemo(draft.board, profile);
            else load(await bridge.run({ op: "switch", profile }), true);
          }, online),
        );
      }),
  );
}
function refresh() {
  guard(() => working(async () => load(await bridge.run({ op: "read" }), true, true)));
}
function save() {
  if (!changed() || busy || locked) return;
  const error = invalid();
  if (error) return notify(error, true);
  if (!online) {
    try {
      demoStorage().setItem(demoKey(draft.board, draft.profile), JSON.stringify(draft));
      saved = structuredClone(draft);
      render();
      notify(
        bridge.desktop
          ? "Демопрофиль сохранён до закрытия окна"
          : "Демопрофиль сохранён в браузере",
      );
    } catch {
      notify("Браузер запретил локальное сохранение.", true);
    }
    return;
  }
  const keys = dirtyKeys()
    .filter((k) => {
      const old = saved.keys.find((s) => s.row === k.row && s.col === k.col);
      return k.code !== old.code || !equal(k.travel, old.travel);
    })
    .map(({ row, col, code, travel }) => ({ row, col, code, travel }));
  const light = !equal(draft.light, saved.light) ? draft.light : null;
  const palette = !equal(draft.palette, saved.palette) ? draft.palette : null;
  if (!keys.length && !light && !palette) {
    rememberPresets(draft, draft);
    saved = structuredClone(draft);
    render();
    return notify("Пороги уже совпадают. Модель сохранена в редакторе.");
  }
  const parts = [
    keys.length ? "Клавиш с изменениями: " + keys.length : "",
    light || palette ? "Подсветка" : "",
  ].filter(Boolean);
  confirmAction(
    "Записать в клавиатуру?",
    `${draft.board.name} · ${draft.profiles[draft.profile]}. ${parts.join(" · ")}. Дождитесь проверки записи, не отключая USB.`,
    "Записать",
    () =>
      working(async () => {
        const result = await bridge.run({
          op: "apply",
          profile: draft.profile,
          keys,
          light,
          palette,
        });
        load(result, true, true, draft);
        notify("Изменения записаны и проверены");
      }, true),
  );
}
function invalid() {
  const bad = draft.keys.find((k, i) => {
    if (equal(k.travel, saved.keys[i].travel)) return false;
    const t = k.travel;
    const value = t.mode ? t.first : t.press;
    // The selected switch sets the visible travel; the device calibration
    // still limits what can actually be written to the keyboard.
    const limit = Math.min(k.range, k.hwRange ?? k.range);
    return (
      !value ||
      t.top + t.bottom >= limit ||
      value < t.top ||
      value > limit - t.bottom ||
      (t.mode && (!t.down || !t.up))
    );
  });
  if (bad) return label(bad.original) + " · Проверьте точку срабатывания и границы хода";
}
function bar() {
  if (!draft) return;
  const isDirty = changed();
  const active = devices.find((d) => d.id === bridge.activeId);
  const name = active && isHardware() ? deviceLabel(active) : draft.board.name;
  setText("#model", name);
  $("#device").title = name + " · Выбрать клавиатуру";
  $("#profile").hidden = draft.profiles.length < 2;
  for (const section of ["#matrix", "#toolbar", "#panel"]) $(section).inert = locked;
  setText("#profile span:nth-child(2)", draft.profiles[draft.profile]);
  setText(
    "#status span",
    busy ? "Обмен по USB…" : locked ? "Нет связи" : online ? "Подключено" : "Деморежим",
  );
  $("#status").className = busy ? "" : locked ? "offline" : online ? "online" : "";
  $("#refresh").innerHTML = isHardware() ? icon("refresh", 18) : icon("plug", 18);
  $("#refresh").title = isHardware() ? "Обновить" : "Подключить";
  $("#refresh").setAttribute("aria-label", $("#refresh").title);
  $("#rate").hidden = !draft.hz;
  $("#rate").disabled = busy || locked || !draft.rates.length;
  setText("#rate span:nth-child(2)", draft.hz + " Гц");
  $("#profile").disabled = busy || locked;
  $("#undo").disabled = !isDirty || busy;
  $("#save").disabled = !isDirty || busy || locked;
  $("#save").innerHTML = icon("save", 17) + (online ? "Применить" : "Сохранить");
  const error = invalid();
  $("#save").disabled ||= !!error;
  $("#changes").classList.toggle("warning", !!error);
  setText("#changes", error || (isDirty ? "Есть изменения" : ""));
  $("#details").innerHTML =
    icon("chip", 17) +
    (online
      ? `<span>USB · </span>${draft.hz ? draft.hz + " Гц · " : ""}v${draft.firmware}`
      : `<span>${countText(draft.keys.length)} · </span>Демо`);
  document.title = (isDirty ? "• " : "") + "MKOD — " + draft.board.name;
}

function board() {
  const root = $("#matrix");
  const pad = draft.board.protocol === "SayoV2";
  $("#keyboard").classList.toggle("pad", pad);
  $("#o3c").hidden = !pad;
  const width = Math.max(...draft.keys.map((k) => k.x + k.width));
  const height = Math.max(...draft.keys.map((k) => k.y + 4));
  $("#keyboard").classList.toggle("wide", height / width > 0.35);
  $(".stage").setAttribute("aria-label", draft.board.name + " · " + countText(draft.keys.length));
  root.style.aspectRatio = width + " / " + height;
  root.style.setProperty("--unit", 400 / width + "cqw");
  root.innerHTML = draft.keys
    .map(
      (k, i) =>
        `<button type="button" class="key" data-index="${i}" style="left:${(k.x * 100) / width}%;top:${(k.y * 100) / height}%;width:${(k.width * 100) / width}%;height:${400 / height}%"><span></span><small></small></button>`,
    )
    .join("");
  paint();
}
function paint() {
  const l = draft.light;
  all(".key").forEach((btn, i) => {
    const k = draft.keys[i];
    const value = k.travel.mode ? k.travel.first : k.travel.press;
    const name = label(k.original);
    const isSel = selection.has(i) && (tab === "travel" || tab === "map");
    const hue = l.slot ? draft.palette[l.slot].join(",") : "";
    btn.setAttribute("aria-label", name + (k.original === 44 ? " " + k.col : ""));
    btn.setAttribute("aria-pressed", isSel);
    btn.classList.toggle("edited", !equal(k, saved.keys[i]));
    btn.classList.toggle("values", showValues && tab === "travel");
    btn.classList.toggle("remap", tab === "map" && k.code !== k.original);
    const code = tab === "map" ? k.code : k.original;
    btn.firstChild.innerHTML = cap(code, k.width);
    btn.classList.toggle("small", label(code).length > 4 && k.width <= 5);
    btn.lastChild.textContent = tab === "map" ? name : mm(value);
    btn.title =
      name +
      (draft.capabilities.actuation ? " · " + mm(value) + " мм" : "") +
      (k.original !== k.code ? " → " + label(k.code) : "");
    if (tab === "light") {
      const c = hue ? "rgb(" + hue + ")" : "hsl(" + ((k.x * 6 + k.y * 3) % 360) + " 90% 60%)";
      btn.style.setProperty("--led", c);
      btn.style.setProperty("--lit", l.power ? l.brightness + "%" : "0%");
      btn.style.setProperty("--speed", 5 - l.speed * 0.043 + "s");
      btn.style.animationDelay = -(l.direction ? 60 - k.x : k.x) * 0.052 + "s";
    }
  });
  $("#matrix").dataset.effect = l.effect;
}
function choose(ids) {
  const next = new Set(draft.keys.flatMap((k, i) => (!ids || ids.includes(k.original) ? [i] : [])));
  selection = next;
  paint();
  controls();
}
function toggleKey(i, add = !selection.has(i)) {
  if (tab === "map") selection = new Set([i]);
  else if (tab === "travel") {
    if (add) selection.add(i);
    else selection.delete(i);
  } else return;
  paint();
  controls();
}
const matrix = $("#matrix");
matrix.addEventListener("pointerdown", (event) => {
  const btn = event.target.closest(".key");
  if (!btn || event.button !== 0 || !["travel", "map"].includes(tab)) return;
  const idx = +btn.dataset.index;
  drag = { index: idx, add: !selection.has(idx) };
  matrix.setPointerCapture(event.pointerId);
  toggleKey(idx, drag.add);
});
matrix.addEventListener("pointermove", (event) => {
  if (!drag || !event.buttons || tab !== "travel") return;
  const btn = document.elementFromPoint(event.clientX, event.clientY)?.closest(".key");
  if (btn && +btn.dataset.index !== drag.index) {
    drag.index = +btn.dataset.index;
    toggleKey(drag.index, drag.add);
  }
});
matrix.addEventListener("lostpointercapture", () => (drag = null));
matrix.addEventListener("click", (e) => {
  const btn = e.target.closest(".key");
  if (e.detail === 0 && btn) toggleKey(+btn.dataset.index);
});

function switchButton(id, active, name) {
  return `<button id="${id}" class="toggle" role="switch" aria-label="${name}" aria-checked="${active}"><i></i></button>`;
}
function countText(n) {
  const suffix =
    n % 10 === 1 && n % 100 !== 11
      ? "а"
      : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)
        ? "и"
        : "";
  return n + " клавиш" + suffix;
}
function tools() {
  const row = $("#toolbar");
  if (tab === "travel") {
    const same = (group) =>
      selection.size === group.length && selected().every((k) => group.includes(k.original));
    row.innerHTML = `<div class="count">${icon("select")}<span>Выбрано <b>${selection.size}</b></span></div>
      <i class="divider"></i>
      <div class="shortcuts">
        <button id="wasd" aria-pressed="${same(WASD)}">WASD</button>
        <button id="arrows" aria-pressed="${same(arrows)}">Стрелки</button>
        <button id="all" aria-pressed="${selection.size === draft.keys.length}">Все</button>
        <button id="clear" class="plain" ${selection.size ? "" : "disabled"}>Снять выбор</button>
      </div>
      <div class="spacer"></div>
      <label for="values">Показать значения</label>${switchButton("values", showValues, "Показать значения")}`;
    for (const [id, group] of [
      ["#wasd", WASD],
      ["#arrows", arrows],
    ]) {
      $(id).hidden = !group.every((code) => draft.keys.some((k) => k.original === code));
      $(id).onclick = () => choose(group);
    }
    $("#all").onclick = () => choose();
    $("#clear").onclick = () => choose([]);
    $("#values").onclick = () => {
      showValues = !showValues;
      paint();
      tools();
    };
  } else if (tab === "map") {
    row.innerHTML = icon("select") + "Выберите клавишу, затем назначьте ей новое действие.";
  } else if (tab === "light") {
    row.innerHTML =
      icon("eye") +
      "Предпросмотр подсветки клавиш<div class='spacer'></div><label for='power'>Подсветка</label>" +
      switchButton("power", draft.light.power > 0, "Подсветка");
    $("#power").onclick = () => {
      draft.light.power = draft.light.power ? 0 : saved.light.power || 3;
      render();
    };
  } else {
    row.innerHTML = `${icon("pulse")}${isHardware() ? "Нажимайте клавиши для проверки датчиков." : "Нажмите клавишу на макете, чтобы проверить индикацию."}<div class="spacer"></div><button id="resetTest">${icon("refresh", 15)}Сбросить</button>`;
    $("#resetTest").onclick = () => {
      peak = 0;
      showDepth(draft.keys.map(() => 0));
      setText("#last", "—");
    };
  }
}

function cardHead(name, title, right = "") {
  return `<div class="card-heading">${icon(name, 21)}<h2>${title}</h2><div class="spacer"></div>${right}</div>`;
}
const hints = {
  act: [
    "Точка срабатывания",
    "Глубина нажатия, при которой клавиатура отправит сигнал. При включённом Rapid Trigger это глубина первого нажатия. Чем меньше значение, тем раньше сработает клавиша.",
  ],
  zone: [
    "Мёртвые зоны",
    "Верхняя зона исключает случайные касания в начале хода. Нижняя помогает избежать повторных срабатываний при полном нажатии. Точка срабатывания должна оставаться между ними.",
  ],
  rt: [
    "Rapid Trigger",
    "После первого нажатия клавиша сбрасывается при движении вверх и срабатывает повторно при движении вниз. Для каждого направления можно задать свой порог. В непрерывном режиме сброс работает и выше точки срабатывания.",
  ],
};
const infoBtn = (id) =>
  `<button class="plain tip" data-info="${id}" aria-label="О параметре ${hints[id][0]}">${icon("info", 17)}</button>`;
const travelField = (k, id) => (id === "act" ? (k.travel.mode ? "first" : "press") : id);
const getValue = (k, id) => k.travel[travelField(k, id)];
function field(id, title, { light = false, big = false, disabled = false } = {}) {
  const keys = selected();
  const max = light ? 100 : Math.min(...keys.map((k) => k.range));
  const min = light || id === "top" || id === "bottom" ? 0 : draft.step;
  const step = light ? 1 : draft.step;
  const v = light ? draft.light[id] : getValue(keys[0], id);
  const mixed = !light && keys.some((k) => getValue(k, id) !== v);
  const val = mixed ? "" : light ? v : mm(v);
  const on = disabled ? "disabled" : "";
  const pos = ((v - min) / (max - min)) * 100;
  return `<div class="field ${big ? "big" : ""} ${disabled ? "disabled" : ""}" data-field="${id}">
    <div class="field-line">${big ? "" : `<label for="n-${id}">${title}</label>`}
    <div class="number">
      <input type="text" id="n-${id}" inputmode="decimal" aria-label="${title}" value="${val}" placeholder="—" ${on} maxlength="6">
      <span>${light ? "%" : "мм"}</span>
    </div></div>
    <input type="range" aria-label="${title}, ползунок" min="${min}" max="${max}" step="${step}" value="${v}" style="--fill:${mixed ? 0 : pos}%" ${on}>
    ${big ? `<div class="scale"><span>${mm(min)} мм</span><span>${mixed ? "Разные значения" : ""}</span><span>${mm(max)} мм</span></div>` : ""}
  </div>`;
}
function bindFields() {
  all(".field").forEach((row) => {
    const id = row.dataset.field,
      range = row.querySelector('[type="range"]'),
      input = row.querySelector('[type="text"]');
    const light = tab === "light";
    const set = (v) => {
      range.value = v;
      v = +range.value;
      input.value = light ? v : mm(v);
      range.style.setProperty("--fill", (100 * (v - range.min)) / (range.max - range.min) + "%");
      if (light) draft.light[id] = v;
      else {
        selected().forEach((k) => {
          k.travel[travelField(k, id)] = v;
          if (id === "act" && !k.travel.mode) k.travel.release = v;
        });
        if (id === "act") {
          setText(".scale span:nth-child(2)", "");
          $(".act .moving").style.transform = "translateY(" + (v / range.max) * 14 + "px)";
        }
      }
      paint();
      bar();
    };
    range.oninput = () => set(range.value);
    input.onfocus = () => {
      input.defaultValue = input.value;
      input.select();
    };
    input.onchange = () => {
      const n = Number(input.value.trim().replace(",", "."));
      const scaled = Math.round(n * (light ? 1 : 1000));
      if (
        !input.value.trim() ||
        !Number.isFinite(n) ||
        scaled < +range.min ||
        scaled > +range.max
      ) {
        input.value = input.defaultValue;
        const print = (v) => (light ? v + " %" : mm(+v) + " мм");
        notify("Допустимый диапазон от " + print(range.min) + " до " + print(range.max), true);
        return;
      }
      set(scaled);
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter") input.blur();
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        set(
          +range.value +
            (e.key === "ArrowUp" ? 1 : -1) * (light ? 1 : e.shiftKey ? +range.step : 10),
        );
      }
    };
  });
  all("[data-info]").forEach(
    (b) =>
      (b.onclick = () => {
        const [title, text] = hints[b.dataset.info];
        dialog(title, `<p>${text}</p>`);
      }),
  );
}
const byId = new Map(switches.map((sw) => [sw.id, sw]));
function drawHero(sw) {
  try {
    if (sw) localStorage.setItem("mkod.illustration", sw.id);
    else sw = byId.get(localStorage.getItem("mkod.illustration"));
  } catch {}
  $("#hero").innerHTML = switchArt(sw || fallback, "hero");
}
function activeSwitch(key) {
  return (
    byId.get(key?.preset) || switches.find((sw) => sw.axis && sw.axis === key?.axis) || fallback
  );
}
// The model name is local metadata only. Invalidate it after any external
// change to this key's reported switch, calibration range or thresholds.
const presetKey = (state) => "mkod.presets." + modelId(state.board) + "." + state.profile;
function rememberPresets(state, source) {
  const labels = state.keys.map((k, i) => {
    const id = source.keys[i].preset;
    return byId.has(id) && equal(source.keys[i].travel, k.travel)
      ? [k.axis, k.hwRange ?? k.range, k.travel, id]
      : null;
  });
  try {
    localStorage.setItem(presetKey(state), JSON.stringify(labels));
  } catch {}
  return labels;
}
function restorePresets(state, source) {
  try {
    const labels = source
      ? rememberPresets(state, source)
      : JSON.parse(localStorage.getItem(presetKey(state)));
    state.keys.forEach((k, i) => {
      const entry = labels?.[i];
      if (
        entry &&
        byId.has(entry[3]) &&
        equal(entry.slice(0, 3), [k.axis, k.hwRange ?? k.range, k.travel])
      ) {
        k.preset = entry[3];
        k.range = byId.get(entry[3]).travel;
      }
    });
  } catch {}
}
function openHub() {
  tab = "hub";
  render();
  window.scrollTo(0, 0);
}
function backToBoard() {
  tab = draft.capabilities.actuation ? "travel" : "map";
  render();
  window.scrollTo(0, 0);
}
function drawHub() {
  const query = $("#query").value.trim().toLowerCase();
  const maker = $("#maker").value,
    length = $("#length").value;
  const match = switches.filter(
    (sw) =>
      (!maker || sw.brand === maker) &&
      query.split(/\s+/).every((part) => sw.id.toLowerCase().includes(part)) &&
      (!length || length === (sw.travel < 3400 ? "short" : sw.travel < 3600 ? "mid" : "long")),
  );
  const active = new Set(selected().map((k) => activeSwitch(k).id));
  setText(
    "#hubDesc",
    draft.capabilities.actuation
      ? "Выберите модель, чтобы настроить порог срабатывания и Rapid Trigger."
      : "Для O3C доступен просмотр каталога. Запись хода и частоты не поддерживается.",
  );
  setText("#matches", `Найдено ${match.length} из ${switches.length}`);
  $("#clearFilters").hidden = !(query || maker || length);
  $("#cards").innerHTML =
    match
      .map(
        (
          sw,
          i,
        ) => `<button class="tile-card" data-sw="${i}" aria-pressed="${active.has(sw.id)}" style="--tint:${sw.stem}">
    <div class="sample">${switchArt(sw)}${active.has(sw.id) ? icon("check") : ""}</div>
    <small>${escapeHtml(sw.brand)}</small><b>${escapeHtml(sw.name)}</b>
    <div class="spec"><span>${mm(sw.travel)} мм</span><span>${styles[sw.style].name}</span></div>
    </button>`,
      )
      .join("") ||
    '<div class="empty"><h2>Свитчи не найдены</h2><span>Попробуйте другой запрос или сбросьте фильтры.</span></div>';
  all("[data-sw]").forEach((btn) => (btn.onclick = () => switchDialog(match[+btn.dataset.sw])));
}
function initHub() {
  setText("#hubCount", switches.length);
  $("#maker").innerHTML =
    '<option value="">Все производители</option>' +
    [...new Set(switches.map((s) => s.brand))]
      .sort()
      .map((b) => `<option>${escapeHtml(b)}</option>`)
      .join("");
  $("#maker").onchange = $("#length").onchange = $("#query").oninput = drawHub;
  $("#clearFilters").onclick = () => {
    $("#maker").value = $("#length").value = $("#query").value = "";
    drawHub();
  };
  $("#backToBoard").onclick = backToBoard;
}
function switchDialog(sw) {
  const canApply = draft.capabilities.actuation && !locked;
  const intro = `<div class="preview" style="--tint:${sw.stem}">${switchArt(sw, "detail")}<div><small>Справочный ход</small><strong>${mm(sw.travel)} мм</strong><small>Профиль MKOD · ${styles[sw.style].name}</small></div></div>`;
  const note =
    "<p>Профиль задаёт пороги в пределах калибровки клавиатуры. Физическую совместимость свитча проверьте отдельно.</p>";
  dialog(
    sw.brand + " " + sw.name,
    intro +
      (!canApply
        ? "<p>Для этого устройства доступен только просмотр. Настройки срабатывания недоступны.</p>"
        : `<div class="preset-fields"><label>Клавиши<select id="scope"><option value="all">Все клавиши (${draft.keys.length})</option><option value="selected" ${!selection.size ? "disabled" : ""}>Выбранные (${selection.size})</option></select></label>
    <label>Профиль<select id="presetMode">${styles.map((p, i) => `<option value="${i}" ${i === sw.style ? "selected" : ""}>${p.name}</option>`).join("")}</select></label>
    <label>Срабатывание, мм<input type="number" inputmode="decimal" id="presetPress" step="${draft.step / 1000}" min="${draft.step / 1000}"></label>
    <p id="limits"></p></div><div id="summary"></div>${note}
    <div class="dialog-buttons"><button id="cancelPreset">Назад</button><button id="setPreset" class="primary">В редактор ${icon("right", 16)}</button></div>`),
  );
  if (!canApply) return;
  const mode = $("#presetMode"),
    press = $("#presetPress"),
    scope = $("#scope"),
    submit = $("#setPreset");
  const targets = () => (scope.value === "all" ? draft.keys : selected());
  const profile = () => profileFor(sw, +mode.value);
  const targetRange = (k) => online ? Math.min(sw.travel, k.hwRange ?? k.range) : sw.travel;
  function preview() {
    const keys = targets();
    const limit = Math.min(...keys.map(targetRange));
    const value = press.valueAsNumber * 1000;
    press.max = limit / 1000;
    submit.disabled = true;
    setText(
      "#limits",
      online && limit < sw.travel
        ? `Ход свитча ${mm(sw.travel)} мм · клавиатура до ${mm(limit)} мм`
        : "Ход клавиш до " + mm(limit) + " мм",
    );
    try {
      if (!Number.isFinite(value) || !press.validity.valid)
        throw Error("Укажите порог с шагом " + mm(draft.step) + " мм.");
      const t = presetTravel({ ...profile(), press: value }, limit, draft.step);
      setText(
        "#summary",
        `Rapid Trigger · ${t.mode ? mm(t.down) + " / " + mm(t.up) + " мм" : "выкл."}   ·   Мёртвые зоны · ${mm(t.top)} / ${mm(t.bottom)} мм`,
      );
      submit.disabled = false;
      return t;
    } catch (e) {
      setText("#summary", errorText(e));
    }
  }
  mode.onchange = () => {
    setText(".preview small:last-child", "Профиль MKOD · " + profile().name);
    press.value = (Math.round(profile().press / draft.step) * draft.step) / 1000;
    preview();
  };
  scope.onchange = press.oninput = preview;
  $("#cancelPreset").onclick = close;
  submit.onclick = () => {
    const travel = preview();
    if (!travel || locked) return;
    drawHero(sw);
    const keys = targets();
    for (const k of keys) {
      k.preset = sw.id;
      k.travel = { ...travel };
      k.range = sw.travel;
    }
    if (scope.value === "all") selection = new Set(draft.keys.map((_, i) => i));
    close();
    backToBoard();
    notify(
      online
        ? "Проверьте настройки и нажмите «Применить» для записи."
        : "Профиль добавлен в деморежиме.",
    );
  };
  mode.onchange();
}

function travelPanel() {
  const keys = selected();
  if (!keys.length) {
    $("#panel").innerHTML =
      `<div class="empty">${icon("select", 32)}<h2>Выберите клавиши для настройки</h2><span>Нажмите на клавишу или проведите по нескольким с зажатой кнопкой мыши.</span></div>`;
    return;
  }
  const first = activeSwitch(keys[0]);
  const sw = keys.some((k) => activeSwitch(k).id !== first.id)
    ? { ...fallback, name: "Разные модели" }
    : first;
  const rt = keys.every((k) => k.travel.mode > 0);
  const mixed = !rt && keys.some((k) => k.travel.mode);
  $("#panel").innerHTML = `
    <article class="act">${cardHead("stroke", "Точка срабатывания", infoBtn("act"))}
      <button id="currentSwitch" class="plain" style="--tint:${sw.stem}" title="Открыть свитч-хаб">
      ${switchArt(sw, "detail", getValue(keys[0], "act") / keys[0].range)}
      <span><small>${sw.brand || "Свитч-хаб"}</small>${escapeHtml(sw.name)}</span>${icon("right", 15)}</button>
      ${field("act", "Точка срабатывания", { big: true })}
    </article>
    <article>${cardHead("trigger", "Rapid Trigger", infoBtn("rt") + switchButton("rapid", rt ? "true" : mixed ? "mixed" : "false", "Rapid Trigger"))}
      ${field("down", "Нажатие", { disabled: !rt })}
      ${field("up", "Отпускание", { disabled: !rt })}
    </article>
    <article>${cardHead("zone", "Мёртвые зоны", infoBtn("zone"))}
      ${field("top", "Верхняя")}
      ${field("bottom", "Нижняя")}
    </article>`;
  $("#currentSwitch").onclick = openHub;
  const { rapidTrigger, intervalTrigger, deadZones } = draft.capabilities;
  $("#rapid").closest("article").hidden = !rapidTrigger;
  $("#n-top").closest("article").hidden = !deadZones;
  $("#rapid").onclick = () => {
    for (const k of keys) {
      const t = k.travel;
      const current = t.mode ? t.first : t.press;
      if (rt) {
        t.mode = 0;
        t.press = t.release = current;
      } else if (!t.mode) {
        t.mode = 1;
        t.first = current;
        t.up ||= 200;
        t.down ||= 200;
      }
    }
    paint();
    controls();
    bar();
  };
  bindFields();
  if (rapidTrigger && intervalTrigger && rt)
    $("#panel [data-info=rt]").onclick = () => {
      dialog(
        "Rapid Trigger",
        `<p>${hints.rt[1]}</p><label class="option" for="continuous">Непрерывный режим ${switchButton(
          "continuous",
          keys.every((k) => k.travel.mode === 1),
          "Непрерывный режим",
        )}</label>`,
      );
      $("#continuous").onclick = () => {
        const mode = keys.every((k) => k.travel.mode === 1) ? 2 : 1;
        keys.forEach((k) => (k.travel.mode = mode));
        $("#continuous").setAttribute("aria-checked", mode === 1);
        paint();
        bar();
      };
    };
}

function mapPanel() {
  const key = selected()[0];
  const lockedFn = !key.mappable || key.original === 61697 || key.code === 61697;
  const groups = [
    ["Буквы и цифры", [...Array(36)].map((_, i) => i + 4)],
    [
      "Символы и управление",
      [
        40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 51, 52, 53, 54, 55, 56, 57, 224, 225, 226, 227, 228,
        229, 230, 231,
      ],
    ],
    ["Функции и навигация", [...Array(25)].map((_, i) => i + 58)],
  ];
  $("#panel").innerHTML = `<article class="mapping">${cardHead("keys", "Назначение")}
    <div class="mapping-pair"><kbd>${escapeHtml(label(key.original))}</kbd>${icon("arrow", 18, 90)}<kbd>${escapeHtml(label(key.code))}</kbd></div>
    <button id="factory" ${lockedFn || key.code === key.original ? "disabled" : ""}>${icon("undo", 16)}По умолчанию</button></article>
    <article class="map-options">${
      lockedFn
        ? key.mappable
          ? "Клавиша Fn защищена от переназначения."
          : "Сложное назначение защищено от перезаписи."
        : groups
            .map(
              ([title, keys]) =>
                `<h3>${title}</h3><div>${keys.map((n) => `<button data-code="${n}" title="${n >= 224 ? (n < 228 ? "Левый " : "Правый ") : ""}${escapeHtml(label(n))}" aria-pressed="${n === key.code}">${escapeHtml(label(n))}${n >= 224 ? (n < 228 ? " L" : " R") : ""}</button>`).join("")}</div>`,
            )
            .join("")
    }</article>`;
  all("[data-code]").forEach(
    (b) =>
      (b.onclick = () => {
        key.code = +b.dataset.code;
        render();
      }),
  );
  $("#factory").onclick = () => {
    key.code = key.original;
    render();
  };
}
function lightPanel() {
  const light = draft.light;
  const names = { 0: "Статичный", 1: "Волна", 7: "Дыхание", 16: "На нажатие" };
  const effects = Array.from(
    { length: draft.effects },
    (_, i) =>
      `<option value="${i}" ${light.effect === i ? "selected" : ""}>${names[i] || "Эффект " + (i + 1)}</option>`,
  ).join("");
  $("#panel").innerHTML = `
    <article>${cardHead("sun", "Эффект")}
      <label class="stack">Режим<select id="effect">${effects}</select></label>
      <label class="stack">Направление<select id="direction"><option value="0">Прямое</option><option value="1">Обратное</option></select></label>
    </article>
    <article>${cardHead("sliders", "Параметры")}${field("brightness", "Яркость", { light: true })}${field("speed", "Скорость", { light: true, disabled: !light.effect })}</article>
    <article>${cardHead("layers", "Палитра")}
      <div id="swatches">${draft.palette.map((color, i) => `<button data-color="${i}" style="--color:${rgbHex(color)}" aria-label="${i ? "Цвет " + i : "Радуга"}" aria-pressed="${i === light.slot}"></button>`).join("")}</div>
      ${light.slot === 0 ? "<p>Радуга</p>" : `<label class="picker">Изменить цвет <span id="hex">${rgbHex(draft.palette[light.slot])}</span><input type="color" id="color" value="${rgbHex(draft.palette[light.slot])}"></label>`}
    </article>`;
  $("#direction").value = light.direction;
  $("#effect").onchange = (e) => {
    light.effect = +e.target.value;
    render();
  };
  $("#direction").onchange = (e) => {
    light.direction = +e.target.value;
    render();
  };
  all("[data-color]").forEach(
    (b) =>
      (b.onclick = () => {
        light.slot = +b.dataset.color;
        render();
      }),
  );
  if ($("#color"))
    $("#color").oninput = (e) => {
      draft.palette[light.slot] = colorArr(e.target.value);
      setText("#hex", e.target.value);
      $("#swatches [aria-pressed=true]").style.setProperty("--color", e.target.value);
      bar();
      paint();
    };
  bindFields();
}
function showDepth(values) {
  const display = draft.board.protocol === "SayoV2" ? String : mm;
  const depth = Math.max(...values);
  const index = values.indexOf(depth);
  peak = Math.max(peak, depth);
  all(".key").forEach((b, i) => {
    const t = draft.keys[i].travel;
    b.classList.toggle("pressed", values[i] > 0);
    b.classList.toggle(
      "full",
      draft.capabilities.actuation ? values[i] >= (t.mode ? t.first : t.press) : values[i] > 0,
    );
    b.style.setProperty("--depth", Math.min(100, (values[i] * 100) / draft.keys[i].range) + "%");
    b.lastChild.textContent = display(values[i]);
  });
  if (depth) setText("#last", label(draft.keys[index].original));
  setText("#current", display(depth));
  setText("#peak", display(peak));
  $("#gauge").style.width = Math.min(100, (depth * 100) / draft.keys[index].range) + "%";
}
async function monitor() {
  const token = ++capture;
  while (
    token === capture &&
    tab === "test" &&
    isHardware() &&
    !busy &&
    !document.hidden &&
    !$("#modal").open
  ) {
    try {
      const values = await bridge.run({ op: "depth" });
      if (token !== capture) return;
      showDepth(values);
      await new Promise((resolve) => setTimeout(resolve, 24));
    } catch (e) {
      if (token === capture) lost(errorText(e));
      return;
    }
  }
}
function testPanel() {
  peak = 0;
  const raw = draft.board.protocol === "SayoV2";
  const unit = raw ? "отсч." : "мм";
  $("#panel").innerHTML = `
    <article>${cardHead("keyboard", "Последняя клавиша")}<strong class="reading" id="last">—</strong></article>
    <article>${cardHead("pulse", raw ? "Сигнал датчика" : "Текущий ход")}<strong class="reading"><span id="current">0</span> <small>${unit}</small></strong><div class="meter"><i id="gauge"></i></div></article>
    <article>${cardHead("stroke", "Максимум за тест")}<strong class="reading"><span id="peak">0</span> <small>${unit}</small></strong></article>`;
  showDepth(draft.keys.map(() => 0));
  if (isHardware() && !busy) monitor();
}
matrix.addEventListener("pointerdown", (event) => {
  if (tab !== "test" || online) return;
  const key = event.target.closest(".key");
  if (!key) return;
  const values = draft.keys.map(() => 0);
  const i = +key.dataset.index;
  const change = (y) => {
    const rect = key.getBoundingClientRect();
    values[i] = Math.round(
      Math.max(0, Math.min(1, (y - rect.top) / rect.height)) * draft.keys[i].range,
    );
    showDepth(values);
  };
  key.setPointerCapture(event.pointerId);
  change(event.clientY);
  key.onpointermove = (e) => change(e.clientY);
  key.onlostpointercapture = () => {
    key.onpointermove = null;
    if (tab === "test") showDepth(values.fill(0));
  };
});
function controls() {
  tools();
  ({ travel: travelPanel, map: mapPanel, light: lightPanel, test: testPanel })[tab]();
}
function render() {
  capture++;
  const c = draft.capabilities;
  const tabs = {
    travel: c.actuation,
    map: c.remap,
    light: c.lighting,
    test: c.liveDepth,
    hub: true,
  };
  if (!tabs[tab]) tab = Object.keys(tabs).find((key) => tabs[key]);
  if (tab === "map" && selection.size !== 1)
    selection = new Set([selection.values().next().value ?? 0]);
  document.body.dataset.tab = tab;
  all("nav [data-tab]").forEach((b) => {
    b.hidden = !tabs[b.dataset.tab];
    if (b.dataset.tab === tab) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  $("#hub").hidden = tab !== "hub";
  $("#work").hidden = tab === "hub";
  if (tab === "hub") {
    drawHub();
    bar();
    return;
  }
  board();
  controls();
  bar();
}
all("nav [data-tab]").forEach(
  (b) =>
    (b.onclick = () => {
      if (b.hidden || tab === b.dataset.tab) return;
      tab = b.dataset.tab;
      window.scrollTo(0, 0);
      if (tab === "map") selection = new Set([selection.values().next().value ?? 0]);
      render();
    }),
);
$("#device").onclick = () => chooseDevice();
$("#connect").onclick = () => connectDevice();
$("#tryDemo").onclick = () => chooseDevice(true);
$("#home").onclick = $("#mobileExit").onclick = $("#exit").onclick = returnHome;
$("#rate").onclick = chooseRate;
$("#refresh").onclick = () => (isHardware() ? refresh() : connectDevice());
$("#profile").onclick = chooseProfile;
$("#undo").onclick = () => {
  draft = structuredClone(saved);
  render();
};
$("#save").onclick = save;
$("#introHelp").onclick = $("#help").onclick = () =>
  dialog(
    "Справка MKOD",
    `
  <h3>Подключение</h3>
  <p>Подключите клавиатуру кабелем и закройте другие конфигураторы. ${bridge.desktop ? "" : "Нажмите «Подключить» и разрешите доступ в окне Chrome или Edge. "}MKOD определит производителя, модель и доступные настройки. Если подключено несколько клавиатур, выберите нужную в верхнем меню.</p>
  <h3>Настройка</h3>
  <p>Щелчок добавляет клавишу к выбору или снимает её. Для группы проведите по клавишам с зажатой кнопкой. Щёлкните число, чтобы ввести точное значение в миллиметрах.</p>
  <p>Кнопка «Применить» записывает изменения в активный профиль. В деморежиме кнопка «Сохранить» меняет только локальную копию.</p>
  <h3>Магнитные свитчи</h3><p>В свитч-хабе выберите модель и профиль. Проверьте пороги в редакторе и примените их. Настройки не меняют калибровку. Выбранное название хранится локально.</p>
  <p>Для SayoDevice O3C доступны простые назначения FN0 и тест трёх датчиков. Настройки хода, подсветки и частоты пока недоступны.</p>
  <h3>Быстрые действия</h3><p>Ctrl + A — все клавиши. Ctrl + S — сохранить. Esc — закрыть окно.</p>`,
  );
$("#details").onclick = () => {
  const b = draft.board;
  dialog(
    "О клавиатуре",
    `<div class="identity">${icon("keyboard", 26)}<div><strong>${escapeHtml(b.name)}</strong><small>${locked ? "Нет связи" : online ? "Определена по USB" : "Деморежим"} · ${countText(draft.keys.length)}</small></div></div>
    <dl class="hardware">
      <dt>Производитель</dt><dd>${escapeHtml(b.manufacturer)}</dd>
      <dt>Модель</dt><dd>${escapeHtml(b.model)}</dd>
      <dt>USB VID / PID</dt><dd>${hex(b.vendorId)} : ${hex(b.productId)}</dd>
      <dt>Протокол</dt><dd>${b.protocol} ${draft.protocol}</dd>
      ${
        online
          ? `<dt>Прошивка</dt><dd>${draft.firmware}</dd>
      ${draft.capabilities.actuation ? `<dt>Шаг настройки</dt><dd>${mm(draft.step)} мм</dd>` : ""}`
          : ""
      }
    </dl>
    <p>MKOD 0.3.0 · ${bridge.desktop ? "HID" : "WebHID"}</p>
    ${online ? '<button id="disconnect">Отключить устройство</button>' : ""}`,
  );
  if (online) $("#disconnect").onclick = returnHome;
};
$("#modal").addEventListener("close", () => {
  if (tab === "test" && isHardware() && !busy) monitor();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) capture++;
  else {
    scanDevices();
    if (tab === "test" && isHardware() && !busy) monitor();
  }
});
document.addEventListener("keydown", (e) => {
  if (busy || locked || !draft || $("#modal").open || e.target.matches("input,select")) return;
  if (e.ctrlKey || e.metaKey) {
    if (e.code === "KeyS") {
      e.preventDefault();
      save();
    }
    if (e.code === "KeyA" && tab === "travel") {
      e.preventDefault();
      choose();
    }
  }
});
window.addEventListener("beforeunload", (e) => {
  if (changed()) {
    e.preventDefault();
    e.returnValue = true;
  }
});
async function start() {
  all("[data-icon]").forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
  drawHero();
  initHub();
  catalog = await bridge.init(lost, scanDevices);
  $("#supported").innerHTML = catalog
    .map((s) => `<span>${escapeHtml(s.board.name)}</span>`)
    .join("");
  if (bridge.desktop)
    setText(
      "#introText",
      "Подключите устройство по USB и нажмите «Подключить». MKOD определит модель и прочитает настройки.",
    );
  feedback();
  $("#connect").disabled = $("#tryDemo").disabled = false;
  if (bridge.desktop)
    setInterval(() => {
      if (!document.hidden && !busy && !scanning) scanDevices();
    }, 2500);
}
start().catch((e) => {
  $("#loading").hidden = false;
  setText("#loading", "Не удалось запустить MKOD. " + errorText(e));
});
