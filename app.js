import * as bridge from "./bridge.js?v=c72283fcafba";
import { icon, switchGraphic } from "./icons.js";

const $ = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const escapeHtml = (str) =>
  String(str).replace(
    /[<>&"']/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c],
  );
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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
  handled = "",
  scanError = "";
const paused = new Set();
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
  if (!online || locked) return;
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
  $("main").inert = $("header").inert = true;
  bar();
  try {
    await fn();
  } catch (e) {
    if (online && e?.name !== "NotFoundError") locked = true;
    const text = errorText(e);
    dialog(
      mayWrite ? "Запись не подтверждена" : "Не удалось подключиться",
      `<p>${escapeHtml(text)}</p>${mayWrite ? "<p>Часть настроек могла измениться. Перечитайте профиль перед продолжением.</p>" : ""}<div class="dialog-buttons"><button id="dismiss">Закрыть</button></div>`,
    );
    $("#dismiss").onclick = close;
  } finally {
    busy = false;
    document.body.classList.remove("busy");
    $("main").inert = $("header").inert = false;
    bar();
    if (tab === "test" && isHardware()) monitor();
    if (rescan && !scanning) scanDevices();
  }
}
function load(state, real, keepSelection = false) {
  online = real;
  locked = false;
  saved = structuredClone(state);
  draft = structuredClone(state);
  if (!keepSelection) {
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
      });
      state.palette = data.palette;
      state.light = data.light;
    }
  } catch {}
  load(state, false);
}
function demo(board) {
  close();
  guard(() =>
    working(async () => {
      // Removing one of several keyboards must not reconnect another one
      // that the user explicitly left in demo mode.
      paused.clear();
      for (const { id } of devices) paused.add(id);
      if (bridge.activeId !== null) paused.add(bridge.activeId);
      handled = deviceSet();
      if (online) await bridge.disconnect();
      useDemo(board);
    }),
  );
}
function connectDevice(choice) {
  close();
  return guard(() =>
    working(async () => {
      handled = deviceSet();
      const data = await bridge.connect(choice);
      if (!data) return;
      paused.clear();
      handled = "";
      load(data, true);
      $("#toast").hidden = true;
      if (!choice) rescan = true;
    }),
  );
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
    ? "Подключите поддерживаемую клавиатуру по USB. MKOD найдёт её автоматически."
    : navigator.hid
      ? "При первом подключении разрешите доступ к клавиатуре. Затем MKOD сможет находить её автоматически."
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
function chooseDevice() {
  const options = catalog
    .map(
      ({ board }, i) =>
        `<button class="option" data-demo="${i}">${icon("keyboard", 21)}${escapeHtml(board.name)}<small>${!online && modelId(draft.board) === modelId(board) ? icon("check") : "Демо"}</small></button>`,
    )
    .join("");
  dialog(
    "Клавиатура",
    `<div id="usb"></div><h3>Деморежим</h3>${options}<p>${bridge.desktop ? "Демопрофили доступны до закрытия окна." : "В деморежиме изменения сохраняются только в этом браузере."}</p>`,
  );
  all("[data-demo]").forEach((btn) => (btn.onclick = () => demo(catalog[+btn.dataset.demo].board)));
  usbOptions();
  if (!scanning) scanDevices();
}

// One scan at a time. USB events arriving during a read/write are coalesced;
// they must not replace an active session, a confirmation or unsaved edits.
async function scanDevices() {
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
      lost("Клавиатура отключена. Ожидание подключения по USB.");
      await bridge.disconnect();
    }
    if (updated) {
      usbOptions();
      bar();
    }
    if (!devices.length) {
      handled = "";
      return;
    }
    if (bridge.activeId !== null || handled === deviceSet() || busy || document.hidden) return;
    if (devices.every(({ id }) => paused.has(id))) return;
    if (changed()) {
      if (updated) notify("Клавиатура обнаружена. Несохранённые правки оставлены в редакторе.");
      return;
    }
    if ($("#modal").open) return;
    handled = deviceSet();
    if (devices.length === 1) await connectDevice(devices[0]);
    else {
      if (!draft) useDemo(catalog[0].board);
      chooseDevice();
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
      if (devices.length && handled !== deviceSet()) scanDevices();
    } catch {
      notify("Браузер запретил локальное сохранение.", true);
    }
    return;
  }
  const keys = dirtyKeys().map(({ row, col, code, travel }) => ({ row, col, code, travel }));
  const light = !equal(draft.light, saved.light) ? draft.light : null;
  const palette = !equal(draft.palette, saved.palette) ? draft.palette : null;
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
        load(result, true, true);
        notify("Изменения записаны и проверены");
      }, true),
  );
}
function invalid() {
  const bad = draft.keys.find((k, i) => {
    if (equal(k.travel, saved.keys[i].travel)) return false;
    const t = k.travel;
    const value = t.mode ? t.first : t.press;
    return (
      !value ||
      t.top + t.bottom >= k.range ||
      value < t.top ||
      value > k.range - t.bottom ||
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
  $("#connect").className = isHardware() ? "secondary" : "primary";
  $("#connect").innerHTML = isHardware()
    ? icon("refresh", 16) + "Обновить"
    : icon("plug", 18) + "Подключить";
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
      name + " · " + mm(value) + " мм" + (k.original !== k.code ? " → " + label(k.code) : "");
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
          $("#stemPart").style.transform = "translateY(" + (v / range.max) * 7 + "px)";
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
function travelPanel() {
  const keys = selected();
  if (!keys.length) {
    $("#panel").innerHTML =
      `<div class="empty">${icon("select", 32)}<h2>Выберите клавиши для настройки</h2><span>Нажмите на клавишу или проведите по нескольким с зажатой кнопкой мыши.</span></div>`;
    return;
  }
  const rt = keys.every((k) => k.travel.mode > 0);
  const mixed = !rt && keys.some((k) => k.travel.mode);
  $("#panel").innerHTML = `
    <article class="act">${cardHead("stroke", "Точка срабатывания", infoBtn("act"))}
      ${switchGraphic()}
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
  const lockedFn = key.original === 61697 || key.code === 61697;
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
        ? "Клавиша Fn защищена от переназначения."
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
  const depth = Math.max(...values);
  const index = values.indexOf(depth);
  peak = Math.max(peak, depth);
  all(".key").forEach((b, i) => {
    const t = draft.keys[i].travel;
    b.classList.toggle("pressed", values[i] > 0);
    b.classList.toggle("full", values[i] >= (t.mode ? t.first : t.press));
    b.style.setProperty("--depth", Math.min(100, (values[i] * 100) / draft.keys[i].range) + "%");
    b.lastChild.textContent = mm(values[i]);
  });
  if (depth) setText("#last", label(draft.keys[index].original));
  setText("#current", mm(depth));
  setText("#peak", mm(peak));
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
  $("#panel").innerHTML = `
    <article>${cardHead("keyboard", "Последняя клавиша")}<strong class="reading" id="last">—</strong></article>
    <article>${cardHead("pulse", "Текущий ход")}<strong class="reading"><span id="current">0,00</span> <small>мм</small></strong><div class="meter"><i id="gauge"></i></div></article>
    <article>${cardHead("stroke", "Максимум за тест")}<strong class="reading"><span id="peak">0,00</span> <small>мм</small></strong></article>`;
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
  const tabs = { travel: c.actuation, map: c.remap, light: c.lighting, test: c.liveDepth };
  if (!tabs[tab]) tab = Object.keys(tabs).find((key) => tabs[key]);
  if (tab === "map" && selection.size !== 1)
    selection = new Set([selection.values().next().value ?? 0]);
  document.body.dataset.tab = tab;
  all("[data-tab]").forEach((b) => {
    b.hidden = !tabs[b.dataset.tab];
    if (b.dataset.tab === tab) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  board();
  controls();
  bar();
}
all("[data-tab]").forEach(
  (b) =>
    (b.onclick = () => {
      if (b.hidden || tab === b.dataset.tab) return;
      tab = b.dataset.tab;
      if (tab === "map") selection = new Set([selection.values().next().value ?? 0]);
      render();
    }),
);
$("#device").onclick = chooseDevice;
$("#connect").onclick = () => {
  if (isHardware()) return refresh();
  if (devices.length === 1 && !scanError) return connectDevice(devices[0]);
  if (bridge.desktop || devices.length > 1 || !navigator.hid) return chooseDevice();
  connectDevice();
};
$("#profile").onclick = chooseProfile;
$("#undo").onclick = () => {
  draft = structuredClone(saved);
  render();
  if (devices.length && handled !== deviceSet() && bridge.activeId === null) scanDevices();
};
$("#save").onclick = save;
$("#help").onclick = () =>
  dialog(
    "Справка MKOD",
    `
  <h3>Подключение</h3>
  <p>Подключите клавиатуру кабелем и закройте другие конфигураторы. ${bridge.desktop ? "" : "При первом подключении нажмите «Подключить» и разрешите доступ по USB. "}MKOD определит производителя, модель и доступные настройки. Если подключено несколько клавиатур, выберите нужную в верхнем меню.</p>
  <h3>Настройка</h3>
  <p>Щелчок добавляет клавишу к выбору или снимает её. Для группы проведите по клавишам с зажатой кнопкой. Щёлкните число, чтобы ввести точное значение в миллиметрах.</p>
  <p>Кнопка «Применить» записывает изменения в активный профиль. В деморежиме кнопка «Сохранить» меняет только локальную копию.</p>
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
      <dt>Шаг настройки</dt><dd>${mm(draft.step)} мм</dd>`
          : ""
      }
    </dl>
    <p>MKOD 0.2.0 · ${bridge.desktop ? "HID" : "WebHID"}</p>
    ${online ? '<button id="disconnect">Отключить устройство</button>' : ""}`,
  );
  if (online) $("#disconnect").onclick = () => demo(b);
};
$("#modal").addEventListener("close", () => {
  if (
    !busy &&
    !$("#modal").open &&
    devices.length &&
    handled !== deviceSet() &&
    bridge.activeId === null
  )
    scanDevices();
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
  $("header").inert = true;
  catalog = await bridge.init(lost, scanDevices);
  setText("#loading", "Поиск клавиатуры…");
  await scanDevices();
  if (!draft) useDemo(catalog[0].board);
  $("header").inert = false;
  $("#loading").hidden = true;
  $("main").hidden = false;
  if (bridge.desktop)
    setInterval(() => {
      if (!document.hidden && !busy && !scanning) scanDevices();
    }, 2500);
}
start().catch((e) => {
  $("#loading").hidden = false;
  setText("#loading", "Не удалось запустить MKOD. " + errorText(e));
});
