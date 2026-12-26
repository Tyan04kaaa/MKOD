import { macroEditor, packProfile, unpackProfile } from "./library.js?v=f94f9fd6bfd2";
import * as bridge from "./bridge.js?v=f94f9fd6bfd2";
import { icon } from "./icons.js?v=f94f9fd6bfd2";
import { encodeGLB, modelFileName } from "./glb.js?v=f94f9fd6bfd2";
import { switchArt } from "./art.js?v=f94f9fd6bfd2";
import { switches, fallback, hubProfile, presetTravel } from "./switches.js?v=f94f9fd6bfd2";
import { KEYCODE_GROUPS, keyLabel, keyTitle, keyCodeOptions } from "./keycodes.js?v=f94f9fd6bfd2";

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
const mm3 = (v) => (v / 1000).toFixed(3).replace(".", ",");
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
const label = (code) => codes[code] ?? keyLabel(code);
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
  locked = false;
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
  drag = null,
  customLayer = 0,
  systemTab = "win",
  linuxLayers = null,
  advancedRecords = null,
  advancedLoading = false,
  advancedMode = "SOCD",
  paintColor = "#ff5d8f",
  lightingDrag = false,
  liveValues = [],
  calFrame = null,
  calRunning = false,
  calAuto = true,
  calPeaks = null,
  calLoading = false,
  sessionId = 0;
const rangeFor = (k) => k.range;
const selected = () => [...selection].map((i) => draft.keys[i]);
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
  $("#modal").scrollTop = 0;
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
  calRunning = false;
  calBusy = false;
  sessionId++;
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
    const text = errorText(e);
    let recovered = false;
    if (online && !locked && e?.name !== "NotFoundError") {
      try {
        const state = await bridge.run({ op: "read" });
        if (modelId(state.board) !== modelId(saved.board) || locked) throw Error();
        const before = saved,
          pending = draft;
        load(state, true, true);
        recovered = true;
        // Keep failed strokes only for LEDs still in their original state.
        // Never automatically resend a command or overwrite a concurrent edit.
        if (mayWrite && state.profile === before.profile) {
          for (const area of [null, "strip"]) {
            const zone = (s) => (area ? s[area] : s);
            zone(draft)?.leds?.forEach((led, i) => {
              const wanted = zone(pending)?.leds?.[i];
              if (wanted && equal(led, zone(before)?.leds?.[i]) && !equal(led, wanted))
                zone(draft).leds[i] = structuredClone(wanted);
            });
          }
          if (changed()) render();
        }
      } catch {
        locked = true;
      }
    }
    if (!draft) feedback("Проверьте подключение и повторите попытку.");
    const detail = recovered
      ? "Связь есть. Профиль перечитан с клавиатуры." +
        (changed() ? " Неприменённые цвета остались в редакторе." : "")
      : mayWrite
        ? "Часть настроек могла измениться. Перечитайте профиль перед продолжением."
        : "";
    dialog(
      mayWrite
        ? "Запись не подтверждена"
        : recovered
          ? "Ошибка команды"
          : "Не удалось подключиться",
      `<p>${escapeHtml(text)}</p><p>${detail}</p><div class="dialog-buttons"><button id="dismiss">Закрыть</button></div>`,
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
  resetBrush();
  if (!keepSelection || !state.strip) lightArea = 0;
  if (real) restorePresets(state, source);
  $("#entry").hidden = true;
  $("#editor").hidden = false;
  feedback();
  online = real;
  locked = false;
  saved = structuredClone(state);
  draft = structuredClone(state);
  systemTab = state.system_mode === 1 ? "mac" : "win";
  linuxLayers = null;
  advancedRecords = null;
  advancedLoading = false;
  calFrame = null;
  calRunning = false;
  calPeaks = null;
  sessionId++;
  calLoading = false;
  liveValues = [];
  if (!keepSelection) {
    customLayer = 0;
    lightingDrag = false;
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
    const u16 = (v) => Number.isInteger(v) && v >= 0 && v <= 65535;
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
      if (
        Array.isArray(data.layers) &&
        data.layers.length === 4 &&
        data.layers.every((l) => l.length === state.keys.length && l.every(u16))
      )
        state.layers = structuredClone(data.layers);
      if (
        Array.isArray(data.leds) &&
        data.leds.length === state.leds.length &&
        data.leds.every(
          (l) => l && byte(l.r) && byte(l.g) && byte(l.b) && typeof l.custom === "boolean",
        )
      )
        state.leds = structuredClone(data.leds);
      if (data.system_mode === 0 || data.system_mode === 1) state.system_mode = data.system_mode;
      if (
        Array.isArray(data.profiles) &&
        data.profiles.length === state.profiles.length &&
        data.profiles.every((n) => typeof n === "string")
      )
        state.profiles = [...data.profiles];
      if (
        state.strip &&
        data.strip &&
        data.strip.effects === state.strip.effects &&
        values(data.strip.light, state.strip.light) &&
        data.strip.light.slot < 8 &&
        data.strip.palette.length === 8 &&
        data.strip.palette.every((c) => c.length === 3 && c.every(byte)) &&
        data.strip.leds.length === state.strip.leds.length &&
        data.strip.leds.every(
          (l) => l && byte(l.r) && byte(l.g) && byte(l.b) && typeof l.custom === "boolean",
        )
      )
        state.strip = data.strip;
      state.palette = data.palette;
      state.light = data.light;
      if (state.rates.includes(data.hz)) state.hz = data.hz;
    }
  } catch {}
  try {
    const names = JSON.parse(demoStorage().getItem("mkod.names." + modelId(board)));
    if (names && typeof names === "object")
      state.profiles = state.profiles.map((name, i) =>
        typeof names[i] === "string" ? names[i] : name,
      );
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
      if (online && calRunning) {
        calRunning = false;
        try {
          await bridge.run({ op: "calibrateStop", save: false });
        } catch (e) {
          locked = true;
          throw Error(
            "Отмена калибровки не подтверждена. Переподключите клавиатуру. " + errorText(e),
          );
        }
      }
      if (online) await bridge.disconnect();
      online = locked = false;
      sessionId++;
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
function exportProfile() {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(packProfile(draft), null, 2)], { type: "application/json" }),
  );
  a.download = `MKOD-${draft.board.model.replace(/[^a-z0-9_-]+/gi, "-")}-${draft.profile + 1}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function importProfile(file) {
  if (!file) return;
  const token = sessionId;
  try {
    if (file.size > 512 * 1024) throw Error("Файл слишком большой.");
    const raw = JSON.parse(await file.text());
    if (token !== sessionId || locked || !$("#modal").open) return;
    const next = unpackProfile(raw, saved, byId, KEYCODE_GROUPS);
    const num = next.keys.filter((k, i) => !equal(k, saved.keys[i])).length;
    const changes = next.layers.reduce(
      (n, l, j) => n + l.filter((v, i) => v !== saved.layers[j][i]).length,
      0,
    );
    const colors = ["leds", "palette", "light", "strip"].some((k) => !equal(next[k], saved[k]));
    confirmAction(
      "Загрузить профиль в редактор?",
      `${draft.board.name} · Изменено клавиш ${num}, назначений ${changes}${colors ? ", включая изменения подсветки" : ""}. ${changed() ? "Несохранённые правки будут заменены. " : ""}Проверьте назначения и модели свитчей перед сохранением.`,
      "Загрузить",
      () => {
        if (token !== sessionId || locked) return;
        draft = next;
        resetBrush();
        tab = isSayo() ? "custom" : "travel";
        selection = new Set(draft.keys.map((_, i) => i));
        render();
        notify(changed() ? "Профиль открыт для проверки" : "Профиль совпадает с текущим");
      },
    );
  } catch (e) {
    if (token === sessionId && $("#fileError"))
      setText(
        "#fileError",
        e instanceof TypeError || e instanceof SyntaxError
          ? "Некорректный файл профиля MKOD."
          : errorText(e),
      );
  }
}

function openOptions() {
  const store = "mkod.options." + modelId(draft.board);
  working(async () => {
    const before = online
      ? await bridge.run({ op: "optionsRead" })
      : JSON.parse(demoStorage().getItem(store)) || { sleep: 5, shake: true };
    let shake = before.shake;
    dialog(
      "Настройки устройства",
      `<div class="preset-fields"><label>Сон подсветки, мин<input type="number" min="0" max="120" value="${before.sleep}" id="sleepTime"></label></div>
      <p class="tool-note">Ноль отключает таймер. Настройка действует на все профили.</p>
      <label class="option">Фильтр дрожания ${switchButton("shake", shake, "Фильтр дрожания")}</label>
      <p>Снижает вероятность повторных срабатываний при небольших колебаниях клавиши.</p>
      <div class="dialog-buttons"><button class="primary" disabled id="optionsSave">${online ? "Записать" : "Сохранить"}</button></div>`,
    );
    const sleep = $("#sleepTime"),
      apply = $("#optionsSave");
    const changed = () => {
      apply.disabled =
        !sleep.value ||
        !sleep.validity.valid ||
        (before.sleep === +sleep.value && before.shake === shake);
    };
    sleep.oninput = changed;
    $("#shake").onclick = () => {
      shake = !shake;
      $("#shake").setAttribute("aria-checked", shake);
      changed();
    };
    apply.onclick = () => {
      const next = { sleep: +sleep.value, shake };
      close();
      working(async () => {
        if (online) await bridge.run({ op: "optionsSet", before, next, profile: draft.profile });
        else demoStorage().setItem(store, JSON.stringify(next));
        notify(online ? "Настройки записаны и проверены" : "Демонастройки сохранены");
      }, true);
    };
  });
}

function openMacro(slot = 0) {
  const store = "mkod.macro." + modelId(draft.board) + "." + draft.profile + "." + slot;
  working(async () => {
    const result = online
      ? await bridge.run({ op: "macroRead", slot })
      : {
          slot,
          count: 16,
          limit: 944,
          data: JSON.parse(demoStorage().getItem(store)) || {
            valid: false,
            mode: 0,
            repeat: 1,
            actions: [],
          },
        };
    const show = (pending = null) =>
      macroEditor({
        result,
        pending,
        groups: KEYCODE_GROUPS,
        escapeHtml,
        keyLabel,
        dialog,
        select: openMacro,
        demo: !online,
        save: (data) => {
          const write = () => {
            close();
            working(async () => {
              if (online) await bridge.run({ op: "macroSet", slot, data, profile: draft.profile });
              else demoStorage().setItem(store, JSON.stringify(data));
              notify(`M${slot} ${online ? "записан и проверен" : "сохранён в деморежиме"}`);
            }, true);
          };
          if (!online) return write();
          dialog(
            `${data.actions.length ? "Записать" : "Очистить"} M${slot}?`,
            `<p>В слоте останется действий · ${data.actions.length}. Предыдущая последовательность будет заменена. Клавиши с назначением M${slot} будут использовать этот макрос.</p>
         <div class="dialog-buttons"><button id="no">Назад</button><button class="primary" id="yes">Записать</button></div>`,
          );
          $("#no").onclick = () => {
            show(data);
          };
          $("#yes").onclick = write;
        },
      });
    show();
  });
}

$("#macroOpen").onclick = () => openMacro();
$("#optionsOpen").onclick = openOptions;

function chooseProfile() {
  dialog(
    "Профили",
    `<p>${online ? "Выбор профиля переключит клавиатуру." : "Профили деморежима хранятся отдельно от устройства."}</p>` +
      draft.profiles
        .map(
          (name, i) =>
            `<button class="option" data-profile="${i}">${icon("layers")}${escapeHtml(name)}<small>${i === draft.profile ? icon("check") : ""}</small></button>`,
        )
        .join("") +
      (isSayo()
        ? ""
        : `<h3>Название активного профиля</h3><div class="preset-fields"><label>Имя<input id="profileName" maxlength="32" value="${escapeHtml(draft.profiles[draft.profile])}"></label></div><div class="dialog-buttons"><button id="renameProfile" class="primary">${icon("save", 16)}Переименовать</button></div>`) +
      `<h3>Файл настроек</h3><p class="tool-note">${isSayo() ? "Назначения FN0." : "Свитчи, пороги, слои и подсветка. Макросы, Advanced Key и калибровка не переносятся."}</p>
      <div class="dialog-buttons"><button id="exportProfile">${icon("file", 16)}Экспорт</button><button id="importProfile">Импорт</button><input hidden type="file" id="profileFile" accept=".json,application/json"></div><p id="fileError" role="alert"></p>`,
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
  $("#exportProfile").onclick = exportProfile;
  $("#importProfile").onclick = () => $("#profileFile").click();
  $("#profileFile").onchange = (e) => importProfile(e.target.files[0]);
  if (!$("#renameProfile")) return;
  $("#renameProfile").onclick = () => {
    const name = $("#profileName").value.trim();
    if (!name || new TextEncoder().encode(name).length > 32)
      return notify("Имя профиля: от 1 до 32 байт.", true);
    if (name === draft.profiles[draft.profile]) return close();
    if (changed()) return notify("Сначала сохраните или отмените правки профиля.", true);
    close();
    if (!online) {
      draft.profiles[draft.profile] = name;
      saved.profiles[draft.profile] = name;
      try {
        demoStorage().setItem(demoKey(draft.board, draft.profile), JSON.stringify(draft));
        demoStorage().setItem("mkod.names." + modelId(draft.board), JSON.stringify(draft.profiles));
      } catch {
        notify("Браузер запретил локальное сохранение.", true);
        render();
        return;
      }
      render();
      return notify("Профиль переименован");
    }
    working(async () => {
      const state = await bridge.run({ op: "renameProfile", profile: draft.profile, name });
      load(state, true, true);
      notify("Профиль переименован");
    }, true);
  };
}
function refresh() {
  guard(() => working(async () => load(await bridge.run({ op: "read" }), true, true)));
}
function save() {
  if (!changed() || busy || locked || calRunning) return;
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
  const sayo = draft.board.protocol === "SayoV2";
  const keys = draft.keys.flatMap((k, i) => {
    const old = saved.keys[i];
    const sw = k.preset && (k.preset !== old.preset || k.range !== old.range) && byId.get(k.preset);
    if (!sw && k.code === old.code && equal(k.travel, old.travel)) return [];
    const { row, col, code, travel } = k;
    return [
      {
        row,
        col,
        code,
        travel,
        ...(sw ? { preset: { range: sw.travel, curve: sw.axis || 0 } } : {}),
      },
    ];
  });
  const codes = [];
  if (!sayo && Array.isArray(draft.layers) && Array.isArray(saved.layers)) {
    for (let layer = 0; layer < 4; layer++)
      for (let i = 0; i < draft.keys.length; i++) {
        const code = draft.layers[layer]?.[i];
        if (code !== undefined && code !== saved.layers[layer]?.[i])
          codes.push({ layer, row: draft.keys[i].row, col: draft.keys[i].col, code });
      }
  }
  const system = !sayo && draft.system_mode !== saved.system_mode ? draft.system_mode : null;
  const light = !equal(draft.light, saved.light) ? draft.light : null;
  const palette = !equal(draft.palette, saved.palette) ? draft.palette : null;
  const leds = !sayo && !equal(draft.leds, saved.leds) ? draft.leds : null;
  const strip = !equal(draft.strip, saved.strip) ? draft.strip : null;
  if (!keys.length && !codes.length && system === null && !light && !palette && !leds && !strip) {
    rememberPresets(draft, draft);
    saved = structuredClone(draft);
    render();
    return notify("Настройки уже совпадают. Модель сохранена в редакторе.");
  }
  const parts = [
    keys.length ? "Клавиш: " + keys.length : "",
    codes.length ? "Назначений: " + codes.length : "",
    leds ? "Индивидуальная подсветка" : light || palette ? "Подсветка" : "",
    strip ? "Боковая подсветка" : "",
    ...[
      ...new Set(
        keys
          .filter((k) => k.preset)
          .map(
            (k) =>
              `Ход датчика ${mm(k.preset.range)} мм${k.preset.curve ? " и коэффициент магнита" : ""}`,
          ),
      ),
    ],
    system !== null ? "Раскладка системы" : "",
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
          codes,
          system,
          light,
          palette,
          leds,
          strip,
        });
        load(result, true, true, draft);
        notify("Изменения записаны и проверены");
      }, true),
  );
}
function invalid() {
  const bad = draft.keys.find((k, i) => {
    if (k.range === saved.keys[i].range && equal(k.travel, saved.keys[i].travel)) return false;
    const t = k.travel;
    const value = t.mode ? t.first : t.press;
    const limit = rangeFor(k);
    return (
      !value ||
      t.top + t.bottom >= limit ||
      t.down > limit ||
      t.up > limit ||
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
  $("#profile").hidden = false;
  $("#macroOpen").disabled = $("#optionsOpen").disabled = locked || busy || calBusy || calRunning;
  const extras =
    !isSayo() &&
    (!online ||
      +draft.protocol.split(".")[1] >= 3 ||
      (draft.protocol.startsWith("1.2.") && +draft.protocol.split(".")[2] >= 1));
  $("#macroOpen").hidden = $("#optionsOpen").hidden = !extras;
  for (const section of ["#matrix", "#toolbar", "#panel", "#brush"])
    $(section).inert = locked || (section === "#matrix" && tab === "light" && lightArea === 1);
  setText("#profile span:nth-child(2)", draft.profiles[draft.profile]);
  setText(
    "#status span",
    busy ? "Обмен по USB…" : locked ? "Нет связи" : online ? "Подключено" : "Деморежим",
  );
  $("#status").className = busy ? "" : locked ? "offline" : online ? "online" : "";
  $("#refresh").innerHTML = isHardware() ? icon("refresh", 18) : icon("plug", 18);
  $("#refresh").title = isHardware() ? "Обновить" : "Подключить";
  $("#refresh").setAttribute("aria-label", $("#refresh").title);
  const calLock = calRunning || calBusy;
  $("#rate").hidden = !draft.hz;
  $("#rate").disabled = busy || locked || calLock || !draft.rates.length;
  setText("#rate span:nth-child(2)", draft.hz + " Гц");
  $("#profile").disabled = busy || locked || calLock;
  $("#undo").disabled = !isDirty || busy || calLock;
  $("#save").disabled = !isDirty || busy || locked || calLock;
  $("#device").disabled = calLock;
  for (const el of all("#home,#exit,#mobileExit")) el.disabled = calBusy;
  $("#refresh").disabled = calLock;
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
const isSayo = () => draft?.board?.protocol === "SayoV2";
const linuxKey = () => "mkod.linux." + modelId(draft.board) + "." + draft.profile;
function ensureLinux() {
  if (linuxLayers) return linuxLayers;
  try {
    const data = JSON.parse(localStorage.getItem(linuxKey()));
    if (
      Array.isArray(data) &&
      data.length === 4 &&
      data.every(
        (layer) =>
          Array.isArray(layer) &&
          layer.length === draft.keys.length &&
          layer.every((v) => Number.isInteger(v) && v >= 0 && v <= 65535),
      )
    )
      linuxLayers = data;
  } catch {}
  if (!linuxLayers) linuxLayers = structuredClone(draft.layers);
  return linuxLayers;
}
const shownLayers = () => (systemTab === "linux" ? ensureLinux() : draft.layers);
function activeLayerCode(i) {
  if (isSayo()) return draft.keys[i].code;
  const layers = shownLayers();
  return layers?.[customLayer]?.[i] ?? draft.keys[i].original;
}
function setActiveLayerCode(i, code) {
  if (isSayo()) {
    draft.keys[i].code = code;
    return;
  }
  if (systemTab === "linux") {
    const layers = ensureLinux();
    layers[customLayer][i] = code;
    try {
      localStorage.setItem(linuxKey(), JSON.stringify(layers));
    } catch {}
  } else {
    draft.layers[customLayer][i] = code;
  }
}
const ledIndex = (k) => k.row * 21 + k.col;
function codeChanged(i) {
  const k = draft.keys[i];
  if (isSayo()) return k.code !== k.original;
  if (!draft.layers) return false;
  if (draft.layers[0]?.[i] !== undefined && draft.layers[0][i] !== k.original) return true;
  if (saved?.layers) return draft.layers.some((layer, l) => layer[i] !== saved.layers[l]?.[i]);
  return false;
}
function activeAdvanced(i) {
  const rec = advancedRecords?.[i];
  return rec && rec.type !== "NONE" ? rec : null;
}
function paint() {
  const l = draft.light;
  all(".key").forEach((btn, i) => {
    const k = draft.keys[i];
    const value = k.travel.mode ? k.travel.first : k.travel.press;
    const name = label(k.original);
    const isSel = selection.has(i) && ["travel", "custom", "advanced"].includes(tab);
    const hue = l.slot ? draft.palette[l.slot].join(",") : "";
    const changedCode = codeChanged(i);
    const adv = activeAdvanced(i);
    btn.setAttribute("aria-label", name + (k.original === 44 ? " " + k.col : ""));
    btn.setAttribute("aria-pressed", isSel);
    btn.classList.toggle("edited", !equal(k, saved.keys[i]));
    btn.classList.toggle("values", tab === "travel" || tab === "test");
    btn.classList.toggle("remap", tab === "custom" && changedCode);
    btn.classList.toggle("codechanged", changedCode && tab !== "custom");
    btn.classList.toggle("hasadv", !!adv && tab !== "advanced");
    btn.classList.toggle("advset", tab === "advanced" && !!adv);
    btn.classList.remove("cal0", "cal1", "cal2");
    let code = k.original;
    if (tab === "custom") code = activeLayerCode(i);
    btn.firstChild.innerHTML = cap(code, k.width);
    btn.classList.toggle("small", label(code).length > 4 && k.width <= 5);
    btn.classList.toggle("mapped", tab === "custom" && code !== k.original);
    if (tab === "travel") btn.lastChild.textContent = mm(value);
    else if (tab === "test") btn.lastChild.textContent = mm3(peakValue(i));
    else if (tab === "custom")
      btn.lastChild.textContent = code !== k.original ? label(k.original) : "";
    else if (tab === "advanced") btn.lastChild.textContent = adv ? adv.type : "";
    else if (tab === "light") btn.lastChild.textContent = "";
    else if (tab === "calibrate") {
      const st = calFrame?.status?.[i] ?? 0;
      btn.classList.toggle("cal0", st === 0);
      btn.classList.toggle("cal1", st === 1);
      btn.classList.toggle("cal2", st >= 2);
      btn.lastChild.textContent = st >= 2 ? "NEW" : st === 1 ? "OK" : "—";
    }
    btn.title =
      name +
      (draft.capabilities.actuation ? " · " + mm(value) + " мм" : "") +
      (tab === "custom" && code !== k.original ? " → " + label(code) : "") +
      (k.original !== k.code ? " → " + label(k.code) : "") +
      (adv ? " · " + adv.type : "");
    if (tab === "light") {
      const led = draft.leds?.[ledIndex(k)];
      const c = led?.custom
        ? `rgb(${led.r},${led.g},${led.b})`
        : hue
          ? "rgb(" + hue + ")"
          : "hsl(" + ((k.x * 6 + k.y * 3) % 360) + " 90% 60%)";
      btn.classList.toggle("custom-led", !!led?.custom);
      btn.style.setProperty("--led", c);
      btn.style.setProperty("--lit", l.power ? l.brightness + "%" : "0%");
      btn.style.setProperty("--speed", 5 - l.speed * 0.043 + "s");
      btn.style.animationDelay = -(l.direction ? 60 - k.x : k.x) * 0.052 + "s";
    } else {
      btn.classList.remove("custom-led");
    }
  });
  $("#matrix").dataset.effect = l.effect;
}
function peakValue(i) {
  return liveValues[i] || 0;
}
function choose(ids) {
  const next = new Set(draft.keys.flatMap((k, i) => (!ids || ids.includes(k.original) ? [i] : [])));
  selection = next;
  paint();
  controls();
}
function toggleKey(i, add = !selection.has(i)) {
  if (tab === "calibrate" || (tab === "custom" && isSayo())) {
    selection = new Set([i]);
    paint();
    controls();
    return;
  }
  if (["travel", "custom", "advanced"].includes(tab)) {
    if (add) selection.add(i);
    else selection.delete(i);
  } else return;
  paint();
  controls();
}
const matrix = $("#matrix");
let lightArea = 0,
  brushMode = "paint",
  gradientEnd = "#69d6ff";
const lightZone = () => (lightArea ? draft.strip : draft);
const brushHistory = [[], []],
  brushRedo = [[], []];
function resetBrush() {
  for (const stack of [...brushHistory, ...brushRedo]) stack.length = 0;
  lightingDrag = false;
  brushMode = "paint";
}
function brushTargets() {
  return lightArea
    ? draft.strip.leds.map((_, i) => ({ idx: i, x: i }))
    : draft.keys.map((key, i) => ({
        idx: ledIndex(key),
        x: key.x + key.width / 2,
        code: key.original,
        i,
      }));
}
function brushStatus() {
  if (!$("#paintCount")) return;
  const zone = lightZone(),
    items = brushTargets();
  const custom = items.filter(({ idx }) => zone.leds[idx]?.custom).length;
  setText("#paintCount", `${custom} из ${items.length}${lightArea ? " диодов" : " клавиш"}`);
  $("#clearLeds").disabled = !custom;
  $("#paintUndo").disabled = !brushHistory[lightArea].length;
  $("#paintRedo").disabled = !brushRedo[lightArea].length;
  for (const b of all("[data-brush]"))
    b.setAttribute("aria-pressed", b.dataset.brush === brushMode);
  for (const b of all("[data-ink]")) b.setAttribute("aria-pressed", b.dataset.ink === paintColor);
  $("#paintColor").value = paintColor;
  $("#paintHex").value = paintColor.toUpperCase();
  for (const b of all("[data-pixel]")) {
    const i = +b.dataset.pixel,
      l = zone.leds[i];
    const color = l.custom
      ? rgbHex([l.r, l.g, l.b])
      : zone.light.slot
        ? rgbHex(zone.palette[zone.light.slot])
        : `hsl(${(i * 360) / zone.leds.length} 80% 60%)`;
    b.style.setProperty("--pixel", color);
    b.setAttribute("aria-pressed", l.custom);
    b.title = `Диод ${i + 1} · ${l.custom ? color : "Эффект"}`;
  }
}
function brushStep(redo) {
  const from = (redo ? brushRedo : brushHistory)[lightArea],
    to = (redo ? brushHistory : brushRedo)[lightArea];
  if (!from.length) return;
  to.push(lightZone().leds);
  lightZone().leds = from.pop();
  brushStatus();
  paint();
  bar();
}
function ink(hex) {
  paintColor = hex.toLowerCase();
  brushMode = "paint";
  brushStatus();
}
function applyBrush(targets, mode, continuation = false) {
  const zone = lightZone(),
    leds = zone.leds;
  if (!targets.length || !leds?.length) return;
  if (mode === "sample") {
    const target = leds[targets[0].idx];
    if (target?.custom) ink(rgbHex([target.r, target.g, target.b]));
    else if (zone.light.slot) ink(rgbHex(zone.palette[zone.light.slot]));
    else notify("У этой клавиши динамический цвет. Выберите окрашенную клавишу.");
    return;
  }
  const start = colorArr(paintColor),
    end = colorArr(gradientEnd);
  const min = Math.min(...targets.map((t) => t.x)),
    max = Math.max(...targets.map((t) => t.x));
  let changed = false;
  for (const { idx, x } of targets) {
    if (!leds[idx]) continue;
    const t = mode === "gradient" ? (x - min) / Math.max(1, max - min) : 0;
    const [r, g, b] = start.map((v, i) => Math.round(v + (end[i] - v) * t));
    const next = mode === "erase" ? { r: 0, g: 0, b: 0, custom: false } : { r, g, b, custom: true };
    if (equal(leds[idx], next)) continue;
    if (!changed && !continuation) {
      const history = brushHistory[lightArea];
      history.push(leds.slice());
      if (history.length > 60) history.shift();
      brushRedo[lightArea].length = 0;
    }
    leds[idx] = next;
    changed = true;
  }
  if (changed) {
    brushStatus();
    paint();
    bar();
  }
  return changed;
}
function connectBrush(surface, selector, index, isStrip) {
  const active = () => tab === "light" && Boolean(lightArea) === isStrip && !busy && !locked;
  function stroke(btn) {
    if (!btn || !lightingDrag) return;
    const idx = index(btn);
    if (idx === lightingDrag.last) return;
    lightingDrag.last = idx;
    if (applyBrush([{ idx, x: 0 }], lightingDrag.mode, lightingDrag.edited))
      lightingDrag.edited = true;
  }
  surface.addEventListener("pointerdown", (e) => {
    if (!active() || ![0, 2].includes(e.button)) return;
    const b = e.target.closest(selector);
    if (!b) return;
    const mode = e.button === 2 ? "erase" : e.altKey ? "sample" : brushMode;
    lightingDrag = { mode, last: -1, edited: false };
    surface.setPointerCapture(e.pointerId);
    stroke(b);
    if (mode === "sample") lightingDrag = false;
  });
  surface.addEventListener("pointermove", (e) => {
    if (active() && lightingDrag && e.buttons)
      stroke(document.elementFromPoint(e.clientX, e.clientY)?.closest(selector));
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
    surface.addEventListener(event, () => (lightingDrag = false));
  surface.addEventListener("contextmenu", (e) => {
    if (active()) e.preventDefault();
  });
  surface.addEventListener("click", (e) => {
    const b = e.target.closest(selector);
    if (active() && e.detail === 0 && b) applyBrush([{ idx: index(b), x: 0 }], brushMode);
  });
}
connectBrush(matrix, ".key", (b) => ledIndex(draft.keys[+b.dataset.index]), false);
const lightHint = (zone) =>
  !zone.light.power || !zone.light.brightness
    ? "Свет выключен. Включите подсветку и проверьте яркость."
    : "Проведите по " +
      (lightArea ? "диодам" : "клавишам") +
      " для окраски. Правая кнопка возвращает эффект.";
function readColors() {
  working(async () => {
    const frame = await bridge.run({ op: "lightFrame", area: lightArea });
    const targets = brushTargets();
    const width = Math.max(...draft.keys.map((k) => k.x + k.width)),
      height = Math.max(...draft.keys.map((k) => k.y + 4));
    const cells = targets
      .map(({ i, idx }) => {
        const [r, g, b] = frame[idx],
          color = rgbHex([r, g, b]);
        const dark = r * 299 + g * 587 + b * 114 < 140000;
        const key = draft.keys[i];
        const name = key ? label(key.original) : String(idx + 1);
        const pos = key
          ? `left:${(key.x * 100) / width}%;top:${(key.y * 100) / height}%;width:${(key.width * 100) / width}%;height:${400 / height}%`
          : "";
        return `<button data-sample="${color}" style="--ink:${color};color:${dark ? "white" : "#141b20"};${pos}" title="${escapeHtml(name)} · ${color.toUpperCase()}">${escapeHtml(name)}</button>`;
      })
      .join("");
    dialog(
      "Снимок RGB с клавиатуры",
      `<p>Цвета по данным контроллера. Нажмите на ${lightArea ? "диод" : "клавишу"}, чтобы взять цвет для кисти.</p>
       <div id="ledShot" class="${lightArea ? "strip" : "matrix"}" style="--size:${width}/${height}">${cells}</div><div class="dialog-buttons"><button id="updateShot">${icon("refresh", 16)}Считать ещё раз</button></div>`,
    );
    for (const b of all("[data-sample]"))
      b.onclick = () => {
        ink(b.dataset.sample);
        close();
      };
    $("#updateShot").onclick = () => {
      close();
      readColors();
    };
  });
}
function lightTools(row) {
  const zone = lightZone(),
    targets = brushTargets();
  row.innerHTML = `${draft.strip ? '<button data-area="0">Клавиши</button><button data-area="1">Боковая лента</button><i class="divider"></i>' : ""}
  <span class="tool-note" id="paintCount"></span><div class="spacer"></div>
  ${online ? `<button id="readColors" title="Прочитать текущие цвета с клавиатуры">${icon("eye", 16)} Снимок RGB</button>` : ""}
  <button id="paintUndo" title="Отменить мазок · Ctrl+Z" aria-label="Отменить мазок">${icon("undo", 16)}</button>
  <button id="paintRedo" title="Повторить мазок" aria-label="Повторить мазок">${icon("undo", 16)}</button>
  <label for="power">Подсветка</label>${switchButton("power", zone.light.power > 0, "Подсветка")}`;
  if ($("#readColors")) $("#readColors").onclick = readColors;
  for (const b of all("[data-area]")) {
    b.setAttribute("aria-pressed", +b.dataset.area === lightArea);
    b.onclick = () => {
      lightArea = +b.dataset.area;
      render();
    };
  }
  $("#power").onclick = () => {
    const old = lightArea ? saved.strip : saved;
    zone.light.power = zone.light.power ? 0 : old.light.power || 3;
    render();
  };
  $("#paintUndo").onclick = () => brushStep(false);
  $("#paintRedo").onclick = () => brushStep(true);
  const editor = $("#brush");
  const chips = [
    "#ff5d8f",
    "#ff5347",
    "#ffa442",
    "#ffe678",
    "#69efbb",
    "#69d6ff",
    "#667aff",
    "#be76ff",
    "#ffffff",
    "#000000",
  ];
  editor.innerHTML = `${lightArea ? `<div id="stripLeds">${targets.map(({ idx }) => `<button data-pixel="${idx}" aria-label="Диод ${idx + 1}"></button>`).join("")}</div>` : ""}
    <div class="ink-row">
    <label class="ink"><input type="color" id="paintColor" aria-label="Цвет кисти"><input aria-label="HEX кисти" id="paintHex" maxlength="7" spellcheck="false"></label>
    <div class="ink-row chips">${chips.map((color) => `<button style="--ink:${color}" data-ink="${color}" aria-label="Цвет ${color}"></button>`).join("")}</div>
    <div class="spacer"></div>
    <button data-brush="paint">Кисть</button><button data-brush="erase">Ластик</button><button data-brush="sample">Пипетка</button></div>
    <div class="ink-row">
    <button id="fillAll">Залить всё</button>
    ${lightArea ? "" : `<button id="fillWasd">WASD</button><button id="fillArrows">Стрелки</button><button id="fillSelected" ${selection.size ? "" : "disabled"}>Выбранные · ${selection.size}</button>`}
    <label class="ink gradient"><button id="gradient" title="От кисти к выбранному цвету слева направо">Градиент</button><input type="color" id="gradientEnd" aria-label="Конечный цвет" value="${gradientEnd}"></label>
    <div class="spacer"></div><button class="plain" id="clearLeds">Сбросить цвета</button></div>
    <p class="tool-note" id="lightHint">${lightHint(zone)}</p>`;
  if (lightArea) connectBrush($("#stripLeds"), "[data-pixel]", (b) => +b.dataset.pixel, true);
  for (const b of all("[data-brush]"))
    b.onclick = () => {
      brushMode = b.dataset.brush;
      brushStatus();
    };
  for (const b of all("[data-ink]")) b.onclick = () => ink(b.dataset.ink);
  $("#paintColor").oninput = (e) => ink(e.target.value);
  $("#paintHex").onchange = (e) => {
    const hex = e.target.value.trim().replace(/^#/, "");
    if (/^[a-f0-9]{6}$/i.test(hex)) ink("#" + hex);
    else {
      brushStatus();
      notify("Введите 6 цифр HEX, например #63EFBD.", true);
    }
  };
  $("#gradientEnd").oninput = (e) => (gradientEnd = e.target.value);
  $("#gradient").onclick = () => applyBrush(targets, "gradient");
  $("#fillAll").onclick = () => applyBrush(targets, "paint");
  $("#clearLeds").onclick = () => applyBrush(targets, "erase");
  if (!lightArea) {
    $("#fillWasd").onclick = () =>
      applyBrush(
        targets.filter((t) => WASD.includes(t.code)),
        "paint",
      );
    $("#fillArrows").onclick = () =>
      applyBrush(
        targets.filter((t) => arrows.includes(t.code)),
        "paint",
      );
    $("#fillSelected").onclick = () =>
      applyBrush(
        targets.filter((t) => selection.has(t.i)),
        "paint",
      );
  }
  brushStatus();
}
matrix.addEventListener("pointerdown", (event) => {
  const btn = event.target.closest(".key");
  if (!btn || event.button !== 0) return;
  const idx = +btn.dataset.index;
  if (!["travel", "custom", "advanced", "calibrate"].includes(tab)) return;
  if (tab === "travel" && event.shiftKey) {
    drag = { index: idx, origin: draft.keys[idx] };
    selection = new Set([idx]);
    matrix.setPointerCapture(event.pointerId);
    paint();
    controls();
    return;
  }
  drag = { index: idx, add: !selection.has(idx) };
  matrix.setPointerCapture(event.pointerId);
  toggleKey(idx, drag.add);
});
matrix.addEventListener("pointermove", (event) => {
  if (!drag || !event.buttons || !["travel", "custom", "advanced"].includes(tab)) return;
  const btn = document.elementFromPoint(event.clientX, event.clientY)?.closest(".key");
  if (btn && +btn.dataset.index !== drag.index) {
    drag.index = +btn.dataset.index;
    if (drag.origin) {
      const a = drag.origin,
        b = draft.keys[drag.index];
      const x1 = Math.min(a.x + a.width / 2, b.x + b.width / 2),
        x2 = Math.max(a.x + a.width / 2, b.x + b.width / 2);
      selection = new Set(
        draft.keys.flatMap((k, i) =>
          k.x < x2 && k.x + k.width > x1 && k.y >= Math.min(a.y, b.y) && k.y <= Math.max(a.y, b.y)
            ? [i]
            : [],
        ),
      );
      paint();
      controls();
    } else toggleKey(drag.index, drag.add);
  }
});
matrix.addEventListener("lostpointercapture", () => {
  drag = null;
});
matrix.addEventListener("click", (e) => {
  const btn = e.target.closest(".key");
  if (e.detail === 0 && btn) toggleKey(+btn.dataset.index);
});

matrix.addEventListener("dblclick", (e) => {
  if (tab !== "travel" || locked || busy) return;
  const btn = document.elementFromPoint(e.clientX, e.clientY)?.closest(".key");
  if (!btn) return;
  const ref = draft.keys[+btn.dataset.index];
  selection = new Set(
    draft.keys.flatMap((k, i) => (k.range === ref.range && equal(k.travel, ref.travel) ? [i] : [])),
  );
  paint();
  controls();
});
function travelTemplates() {
  const templates = [
    ["Печать", 2000, 500, 200, false],
    ["Игры", 1000, 300, 150, true],
    ["Быстрая реакция", 300, 100, 100, true],
    ["Универсальный", 1500, 250, 150, true],
  ];
  dialog(
    "Шаблоны срабатывания",
    `<p>Выбрано клавиш · ${selection.size}. Модель свитча и диапазон датчика сохранятся.</p>` +
      templates
        .map(
          ([name, act, rt, , enabled], i) =>
            `<button class="option" data-template="${i}">${name}<small>${mm(act)} мм · ${enabled ? "RT " + mm(rt) : "без RT"}</small></button>`,
        )
        .join(""),
  );
  for (const b of all("[data-template]"))
    b.onclick = () => {
      const [, press, sensitivity, zone, rt] = templates[+b.dataset.template];
      const keys = selected();
      const values = keys.map((k) =>
        presetTravel(
          { press, down: sensitivity, up: sensitivity, top: zone, bottom: zone, rt },
          k.range,
          draft.step,
        ),
      );
      keys.forEach((k, i) => (k.travel = values[i]));
      close();
      paint();
      controls();
      bar();
    };
}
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
      <div class="spacer"></div><button id="templates" ${selection.size ? "" : "disabled"}>${icon("layers", 15)} Шаблоны</button>`;
    $("#templates").onclick = travelTemplates;
    for (const [id, group] of [
      ["#wasd", WASD],
      ["#arrows", arrows],
    ]) {
      $(id).hidden = !group.every((code) => draft.keys.some((k) => k.original === code));
      $(id).onclick = () => choose(group);
    }
    $("#all").onclick = () => choose();
    $("#clear").onclick = () => choose([]);
  } else if (tab === "custom") {
    if (isSayo()) {
      row.innerHTML = icon("keys") + "FN0 · Выберите одну из трёх клавиш для переназначения.";
      return;
    }
    const layerNames = ["Main", "Fn1", "Fn2", "Fn3"];
    const linux = systemTab === "linux";
    row.innerHTML = `<div class="layer-tabs">${layerNames
      .map(
        (name, i) =>
          `<button class="layer-btn" data-layer="${i}" aria-pressed="${i === customLayer}" ${isSayo() && i ? "disabled" : ""}>${name}</button>`,
      )
      .join("")}</div><i class="divider"></i><div class="sys-tabs">${[
      ["win", "WIN"],
      ["mac", "MAC"],
      ["linux", "LINUX"],
    ]
      .map(
        ([id, name]) =>
          `<button class="sys-btn" data-sys="${id}" aria-pressed="${systemTab === id}" ${isSayo() ? "disabled" : ""}>${name}</button>`,
      )
      .join("")}</div><div class="spacer"></div><span class="tool-note">${
      linux
        ? "Локальный слой Linux — хранится в MKOD, запись в клавиатуру отдельной кнопкой"
        : "Слой " + layerNames[customLayer] + " · выбрано: " + selection.size
    }</span><button id="clearSel" class="plain" ${selection.size ? "" : "disabled"}>Снять выбор</button>`;
    all(".layer-btn").forEach(
      (b) =>
        (b.onclick = () => {
          customLayer = +b.dataset.layer;
          render();
        }),
    );
    all(".sys-btn").forEach(
      (b) =>
        (b.onclick = () => {
          const target = b.dataset.sys;
          if (target === "linux") {
            if (systemTab !== "linux") ensureLinux();
            systemTab = "linux";
            render();
          } else chooseSystem(target === "mac" ? 1 : 0);
        }),
    );
    if ($("#clearSel"))
      $("#clearSel").onclick = () => {
        selection.clear();
        paint();
        controls();
      };
  } else if (tab === "advanced") {
    row.innerHTML = `<div class="count">${icon("select")}<span>Выбрано <b>${selection.size}</b></span></div><i class="divider"></i><span class="tool-note">Выберите режим в списке, затем клавиши на макете (для парных режимов — две клавиши)</span><button id="clearSel" class="plain" ${selection.size ? "" : "disabled"}>Снять выбор</button>`;
    $("#clearSel").onclick = () => {
      selection.clear();
      paint();
      controls();
    };
  } else if (tab === "light") {
    lightTools(row);
  } else if (tab === "calibrate") {
    row.innerHTML = `${icon("pulse")}Калибровка магнитных датчиков и автоматическая подстройка свитчей`;
  } else {
    row.innerHTML = `${icon("pulse")}${isHardware() ? "Нажимайте клавиши для проверки датчиков." : "Нажмите клавишу на макете, чтобы проверить индикацию."}<div class="spacer"></div><button id="peakMode" aria-pressed="false">Пики по клавишам</button><button id="resetTest">${icon("refresh", 15)}Сбросить</button>`;
    $("#peakMode").onclick = () => {
      testPeakMode = !testPeakMode;
      $("#peakMode").setAttribute("aria-pressed", testPeakMode);
      showDepth(liveValues);
    };
    $("#resetTest").onclick = () => {
      resetReadings();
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
  const max = light ? 100 : Math.min(...keys.map(rangeFor));
  const min = light || id === "top" || id === "bottom" ? 0 : draft.step;
  const step = light ? 1 : draft.step;
  const v = light ? lightZone().light[id] : getValue(keys[0], id);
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
      if (light) {
        const z = lightZone();
        z.light[id] = v;
        setText("#lightHint", lightHint(z));
      } else {
        selected().forEach((k) => {
          k.travel[travelField(k, id)] = v;
          if (id === "act" && !k.travel.mode) k.travel.release = v;
        });
        if (id === "act") {
          setText(".scale span:nth-child(2)", "");
          $(".act .switch-art")?.update({ press: v / range.max });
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
    byId.get(key?.preset) ||
    switches.find((sw) => sw.axis && sw.axis === (key?.curve ?? key?.axis)) ||
    fallback
  );
}
// Local labels must never replace a hardware measurement. Ignore pre-0.6
// labels that could be stored without changing the sensor configuration.
const presetKey = (state) => "mkod.presets.v3." + modelId(state.board) + "." + state.profile;
const fingerprint = (k) => [k.axis, k.range, k.coefficient, k.travel];
function rememberPresets(state, source) {
  const labels = state.keys.map((k, i) => {
    const p = source.keys[i];
    return byId.get(p.preset)?.travel === k.range && equal(p.travel, k.travel)
      ? [fingerprint(k), p.preset]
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
      if (entry && byId.get(entry[1])?.travel === k.range && equal(entry[0], fingerprint(k)))
        k.preset = entry[1];
    });
  } catch {}
}
function openHub() {
  tab = "hub";
  render();
  window.scrollTo(0, 0);
}
function backToBoard() {
  tab = draft.capabilities.actuation ? "travel" : draft.capabilities.remap ? "custom" : "test";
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
    !isSayo() && !draft.switch_writable
      ? "Прошивка не поддерживает свободный выбор диапазона. Каталог доступен для просмотра."
      : draft.capabilities.actuation
        ? "Выберите свитч — его ход и профиль срабатывания применятся к клавишам."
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
    <div class="spec"><span>${mm(sw.travel)} мм</span><span>3D</span></div>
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
  const canApply = draft.capabilities.actuation && draft.switch_writable && !locked;
  const intro = `<div class="preview studio-view" style="--tint:${sw.stem}">
       <div class="studio-frame">${switchArt(sw, "studio")}<span aria-hidden="true">↔ Вращайте модель</span></div>
       <div class="studio-info">
         <small>Полный ход</small><strong>${mm(sw.travel)} мм</strong>
         <button id="explode" aria-pressed="false">В разборе</button>
         <button id="topView">Вид сверху</button>
         <button id="resetView" class="plain">Сбросить вид</button>
         <button id="downloadModel">↓ Скачать GLB</button>
       </div>
       <div class="studio-caption">
         <a href="${escapeHtml(sw.reference)}" target="_blank" rel="noopener noreferrer">${sw.evidence === "model" ? "Изображение модели" : "Образец серии"} ↗</a>
         <span>Размеры приблизительные</span>
       </div>
     </div>`;
  const note = online
    ? `<p>${sw.axis === 14608 ? "Для Yaoguang HE используется общая таблица SparkLink. На SU66 Max этот коэффициент ещё не проверен." : sw.axis ? "Будут записаны ход и коэффициент магнита." : "Точного коэффициента для этой модели нет. Изменится диапазон, текущий коэффициент сохранится."} Выбирайте установленный свитч. После физической замены выполните калибровку.</p>`
    : "<p>В деморежиме изменения сохраняются локально.</p>";
  dialog(
    sw.brand + " " + sw.name,
    intro +
      (!canApply
        ? "<p>Для этого устройства доступен только просмотр. Контроллер не подтвердил свободную настройку диапазона.</p>"
        : `<div class="preset-fields"><label>Клавиши<select id="scope"><option value="all">Все клавиши (${draft.keys.length})</option><option value="selected" ${!selection.size ? "disabled" : ""}>Выбранные (${selection.size})</option></select></label>
    <label>Срабатывание, мм<input type="number" inputmode="decimal" id="presetPress" step="${draft.step / 1000}" min="${draft.step / 1000}"></label>
    <p id="limits"></p></div><div id="summary"></div>${note}
    <div class="dialog-buttons"><button id="cancelPreset">Назад</button><button id="setPreset" class="primary">В редактор ${icon("right", 16)}</button></div>`),
  );
  const model = $(".studio-view .studio");
  const toggle = $("#explode");
  const showParts = (split) => {
    toggle.setAttribute("aria-pressed", String(!!split));
    toggle.textContent = split ? "Собрать" : "В разборе";
    model.update({ split });
  };
  toggle.onclick = () => showParts(1 - model.view.split);
  $("#topView").onclick = () => {
    showParts(0);
    model.update({ yaw: 0, pitch: Math.PI / 2, zoom: 1.2, press: 0 });
  };
  $("#resetView").onclick = () => {
    model.reset();
    showParts(0);
  };
  $("#downloadModel").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([encodeGLB(sw)], { type: "model/gltf-binary" }));
    a.download = modelFileName(sw);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  if (!canApply) return;
  const press = $("#presetPress"),
    scope = $("#scope"),
    submit = $("#setPreset");
  const targets = () => (scope.value === "all" ? draft.keys : selected());
  const base = hubProfile(sw.travel, draft.step);
  function preview() {
    const keys = targets();
    const limit = sw.travel;
    const value = press.valueAsNumber * 1000;
    press.max = limit / 1000;
    submit.disabled = true;
    setText(
      "#limits",
      online
        ? `Ход в клавиатуре · ${[...new Set(keys.map((k) => mm(saved.keys[draft.keys.indexOf(k)].range)))].join(" / ")} → ${mm(limit)} мм`
        : "Ход клавиш до " + mm(limit) + " мм",
    );
    try {
      if (!Number.isFinite(value) || !press.validity.valid)
        throw Error("Укажите порог с шагом " + mm(draft.step) + " мм.");
      const t = presetTravel({ ...base, press: value }, limit, draft.step);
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
  press.value = (Math.round(base.press / draft.step) * draft.step) / 1000;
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
  preview();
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

async function chooseSystem(mode) {
  const target = mode === 1 ? "mac" : "win";
  if (systemTab === target && draft.system_mode === mode) return;
  if (draft.system_mode === mode) {
    systemTab = target;
    render();
    return;
  }
  if (!online) {
    draft.system_mode = mode;
    systemTab = target;
    render();
    notify("Системная раскладка изменена. Сохраните профиль.");
    return;
  }
  guard(() =>
    working(async () => {
      const state = await bridge.run({
        op: "apply",
        profile: draft.profile,
        keys: [],
        codes: [],
        system: mode,
        light: null,
        palette: null,
        leds: null,
      });
      load(state, true, true);
      systemTab = target;
      render();
      notify("Системная раскладка переключена");
    }, true),
  );
}
function customPanel() {
  const idxs = [...selection];
  if (isSayo()) {
    if (!idxs.length) {
      $("#panel").innerHTML =
        `<div class="empty">${icon("select", 32)}<h2>Выберите клавишу</h2><span>Для O3C доступны обычные назначения FN0.</span></div>`;
      return;
    }
    const key = draft.keys[idxs[0]];
    const options = KEYCODE_GROUPS.flatMap((g) => g.codes)
      .filter((c) => (c.code >= 4 && c.code <= 82) || (c.code >= 224 && c.code <= 231))
      .filter((c) => !key.original || c.code !== 0xf101);
    $("#panel").innerHTML = `<article class="mapping">${cardHead("keys", "Назначение O3C")}
      <div class="mapping-pair"><kbd>${escapeHtml(label(key.original))}</kbd>${icon("arrow", 18, 90)}<kbd>${escapeHtml(label(key.code))}</kbd></div>
      <button id="factory" ${key.code === key.original || !key.mappable ? "disabled" : ""}>${icon("undo", 16)}По умолчанию</button></article>
      <article class="map-options"><div class="keypick-grid">${options
        .map(
          (c) =>
            `<button data-pick-code="${c.code}" aria-pressed="${c.code === key.code}">${escapeHtml(c.label)}</button>`,
        )
        .join("")}</div></article>`;
    all("[data-pick-code]").forEach(
      (b) =>
        (b.onclick = () => {
          if (!key.mappable) return notify("Эта клавиша защищена от переназначения.", true);
          key.code = +b.dataset.pickCode;
          render();
        }),
    );
    $("#factory").onclick = () => {
      key.code = key.original;
      render();
    };
    return;
  }
  const linux = systemTab === "linux";
  if (linux) ensureLinux();
  if (!idxs.length) {
    $("#panel").innerHTML =
      `<div class="empty">${icon("select", 32)}<h2>Выберите клавиши для Custom Key</h2><span>${
        linux
          ? "Это локальный слой Linux: правки хранятся в MKOD и записываются в клавиатуру отдельной кнопкой."
          : "Нажмите на клавишу или несколько клавиш, затем выберите код из каталога."
      }</span></div>`;
    return;
  }
  const first = idxs[0];
  const firstCode = activeLayerCode(first);
  const mixed = idxs.some((i) => activeLayerCode(i) !== firstCode);
  const layers = shownLayers();
  const currentCode = activeLayerCode(first);
  const options = KEYCODE_GROUPS.map(
    (g) =>
      `<h3>${escapeHtml(g.name)}</h3><div class="keypick-grid">${g.codes
        .map(
          (c) =>
            `<button data-pick-code="${c.code}" title="${escapeHtml(c.title)}" aria-pressed="${!mixed && c.code === currentCode}">${escapeHtml(c.label)}</button>`,
        )
        .join("")}</div>`,
  ).join("");
  const layerNames = ["Main", "Fn1", "Fn2", "Fn3"];
  $("#panel").innerHTML = `
    <article class="mapping">${cardHead("keys", "Custom Key · " + layerNames[customLayer])}
      <div class="mapping-pair"><kbd>${escapeHtml(label(draft.keys[first].original))}</kbd>${icon("arrow", 18, 90)}<kbd>${mixed ? "Разные" : escapeHtml(label(currentCode))}</kbd></div>
      <p>Клавиш выбрано: ${idxs.length}${linux ? " · слой Linux (локально)" : ""}</p>
      <div class="mapping-actions"><button id="layerDefault">${icon("undo", 16)}Сбросить на слой</button>
      ${
        linux
          ? `<button id="linuxToBoard" class="primary">${icon("save", 16)}Перенести слой Linux в редактор</button><button id="linuxReset" class="plain">Взять из текущей раскладки</button>`
          : ""
      }</div>
    </article>
    <article class="map-options keypick">${options}</article>`;
  all("[data-pick-code]").forEach(
    (b) =>
      (b.onclick = () => {
        const code = +b.dataset.pickCode;
        for (const i of idxs) {
          setActiveLayerCode(i, code);
          // Fn switch: higher layers at this physical key must stay transparent so the layer can release.
          if (code === 0xf101 || code === 0xf102 || code === 0xf103) {
            for (let l = customLayer + 1; l < 4; l++) {
              if (l < layers.length) layers[l][i] = 1;
            }
          }
        }
        if (linux) {
          try {
            localStorage.setItem(linuxKey(), JSON.stringify(ensureLinux()));
          } catch {}
        }
        render();
      }),
  );
  $("#layerDefault").onclick = () => {
    for (const i of idxs) {
      const def = customLayer === 0 && !linux ? draft.keys[i].original : 1;
      setActiveLayerCode(i, customLayer === 0 && linux ? draft.keys[i].original : def);
    }
    if (linux) {
      try {
        localStorage.setItem(linuxKey(), JSON.stringify(ensureLinux()));
      } catch {}
    }
    render();
  };
  if (linux) {
    $("#linuxToBoard").onclick = () =>
      guard(() => {
        const copy = structuredClone(ensureLinux());
        draft = structuredClone(saved);
        draft.layers = copy;
        systemTab = draft.system_mode === 1 ? "mac" : "win";
        render();
        notify("Слой Linux перенесён в редактор. Нажмите «Применить» для записи.");
      });
    $("#linuxReset").onclick = () => {
      linuxLayers = structuredClone(draft.layers);
      try {
        localStorage.setItem(linuxKey(), JSON.stringify(linuxLayers));
      } catch {}
      render();
    };
  }
}
function lightPanel() {
  const zone = lightZone(),
    light = zone.light;
  const names = { 0: "Статичный", 1: "Волна", 7: "Дыхание", 16: "На нажатие" };
  const effects = Array.from(
    { length: zone.effects },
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
      <div id="swatches">${zone.palette.map((color, i) => `<button data-color="${i}" style="--color:${rgbHex(color)}" aria-label="${i ? "Цвет " + i : "Радуга"}" aria-pressed="${i === light.slot}"></button>`).join("")}</div>
      ${light.slot === 0 ? "<p>Радуга</p>" : `<label class="picker">Изменить цвет <span id="hex">${rgbHex(zone.palette[light.slot])}</span><input type="color" id="color" value="${rgbHex(zone.palette[light.slot])}"></label>`}
    </article>
  `;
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
      zone.palette[light.slot] = colorArr(e.target.value);
      setText("#hex", e.target.value);
      $("#swatches [aria-pressed=true]").style.setProperty("--color", e.target.value);
      brushStatus();
      bar();
      paint();
    };
  bindFields();
}
const ADV_TYPES = ["SOCD", "DKS", "MPT", "MT", "TGL", "END", "RS"];
const advStorageKey = () => "mkod.adv." + modelId(draft.board) + "." + draft.profile;
function emptyAdvanced() {
  return draft.keys.map((k) => ({ row: k.row, col: k.col, mode: 0, type: "NONE" }));
}
function persistAdvanced() {
  try {
    localStorage.setItem(advStorageKey(), JSON.stringify(advancedRecords));
  } catch {}
}
async function loadAdvanced() {
  if (advancedRecords || advancedLoading) return;
  advancedLoading = true;
  const session = sessionId;
  try {
    if (online && !isSayo()) {
      const result = await bridge.run({ op: "advancedRead" });
      if (session !== sessionId) return;
      advancedRecords = result;
    } else if (online) {
      advancedRecords = emptyAdvanced();
    } else {
      let stored = null;
      try {
        stored = JSON.parse(localStorage.getItem(advStorageKey()));
      } catch {}
      advancedRecords =
        Array.isArray(stored) && stored.length === draft.keys.length ? stored : emptyAdvanced();
    }
  } catch (e) {
    if (session !== sessionId) return;
    advancedRecords = emptyAdvanced();
    notify(errorText(e), true);
  } finally {
    if (session === sessionId) advancedLoading = false;
  }
  if (tab === "advanced") {
    paint();
    controls();
  }
}
const advNum = (id, fallback = 0) => {
  const el = $("#" + id);
  if (!el) return fallback;
  const n = Number(String(el.value).trim().replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
};
function advKeySelect(id, value) {
  return `<label class="adv-field"><span>Клавиша</span><select id="${id}">${keyCodeOptions(value)}</select></label>`;
}
function advNumber(id, label, value, min, max, step) {
  return `<label class="adv-field"><span>${label}</span><input id="${id}" type="number" inputmode="decimal" value="${value}" min="${min}" max="${max}" step="${step}"></label>`;
}
function advancedPanel() {
  if (!advancedRecords) {
    $("#panel").innerHTML =
      `<div class="empty">${icon("pulse", 32)}<h2>Чтение Advanced Key…</h2><span>Запрашиваю назначения клавиатуры.</span></div>`;
    if (!advancedLoading) void loadAdvanced();
    return;
  }
  const idxs = [...selection];
  const pair = ["SOCD", "RS"].includes(advancedMode);
  const needed = pair ? 2 : 1;
  const ready = idxs.length === needed;
  const keys = idxs.map((i) => draft.keys[i]);
  const first = keys[0];
  const rec = ready ? activeAdvanced(idxs[0]) : null;
  const sameType =
    rec &&
    rec.type === advancedMode &&
    (!pair || (rec.pairedRow === keys[1].row && rec.pairedCol === keys[1].col));
  const original = first?.original || 4;
  const assigned = advancedRecords.filter((r) => r && r.type && r.type !== "NONE");
  const modes = ADV_TYPES.map(
    (t) =>
      `<button class="adv-mode" data-adv-mode="${t}" aria-pressed="${advancedMode === t}">${t}</button>`,
  ).join("");
  let form = "";
  if (!ready) {
    form = `<div class="adv-hint">Выберите ${needed === 2 ? "две клавиши" : "одну клавишу"} на макете для режима ${advancedMode}. Сейчас выбрано: ${idxs.length}.</div>`;
  } else if (advancedMode === "SOCD" || advancedMode === "RS") {
    const [k1, k2] = keys;
    const kc = sameType ? rec.keycodes : [k1.original, k2.original];
    const delay = sameType && rec.delay !== undefined ? rec.delay : 0;
    form =
      `<div class="adv-grid">${advKeySelect("adv-k0", kc[0])}${advKeySelect("adv-k1", kc[1])}${advNumber("adv-delay", "Задержка, мс", delay, 0, 50, 1)}` +
      (advancedMode === "SOCD"
        ? `<label class="adv-field"><span>Режим SOCD</span><select id="adv-socd-mode">
            <option value="0" ${sameType && rec.socdMode === 0 ? "selected" : ""}>Нейтральный — оба отпущены</option>
            <option value="1" ${sameType && rec.socdMode === 1 ? "selected" : ""}>Приоритет первой клавиши</option>
            <option value="2" ${sameType && rec.socdMode === 2 ? "selected" : ""}>Приоритет второй клавиши</option>
            <option value="3" ${sameType && rec.socdMode === 3 ? "selected" : ""}>Побеждает последняя нажатая</option>
          </select></label>`
        : "") +
      `</div>`;
  } else if (advancedMode === "DKS") {
    const kc = sameType ? rec.keycodes : [original, original, original, original];
    const masks = sameType ? rec.travels : [1, 2, 4, 24];
    const dbs = sameType ? rec.deadzones : [1500, 3000];
    form = `<div class="adv-grid">${[0, 1, 2, 3].map((i) => advKeySelect("adv-k" + i, kc[i])).join("")}${[
      0, 1, 2, 3,
    ]
      .map((i) => advNumber("adv-mask" + i, `Зона ${i + 1} (маска)`, masks[i], 0, 255, 1))
      .join(
        "",
      )}${advNumber("adv-db0", "Мёртвая зона мин., мм", dbs[0] / 1000, 0.1, 3.3, 0.1)}${advNumber("adv-db1", "Мёртвая зона макс., мм", dbs[1] / 1000, 0.1, 3.3, 0.1)}</div>`;
  } else if (advancedMode === "MPT") {
    const kc = sameType ? rec.keycodes : [original, original, original];
    const d = sameType ? rec.depths : [500, 1000, 1500];
    form = `<div class="adv-grid">${[0, 1, 2].map((i) => advKeySelect("adv-k" + i, kc[i])).join("")}${[
      0, 1, 2,
    ]
      .map((i) => advNumber("adv-d" + i, `Глубина ${i + 1}, мм`, d[i] / 1000, 0.1, 3.3, 0.1))
      .join("")}</div>`;
  } else if (advancedMode === "MT") {
    const kc = sameType ? rec.keycodes : [original, original];
    const time = sameType ? rec.time : 200;
    form = `<div class="adv-grid">${advKeySelect("adv-k0", kc[0])}${advKeySelect("adv-k1", kc[1])}${advNumber("adv-time", "Удержание, мс", time, 1, 65535, 1)}</div>`;
  } else if (advancedMode === "TGL") {
    const kc = sameType ? rec.keycode : original;
    const time = sameType ? rec.time : 200;
    form = `<div class="adv-grid">${advKeySelect("adv-k0", kc)}${advNumber("adv-time", "Удержание, мс", time, 1, 65535, 1)}</div>`;
  } else if (advancedMode === "END") {
    const kc = sameType ? rec.keycodes : [original, original];
    const delay = sameType ? rec.delay : 100;
    form = `<div class="adv-grid">${advKeySelect("adv-k0", kc[0])}${advKeySelect("adv-k1", kc[1])}${advNumber("adv-delay", "Задержка, мс", delay, 1, 65535, 1)}</div>`;
  }
  $("#panel").innerHTML = `
    <div class="adv-layout">
      <div class="adv-modes">${modes}</div>
      <div class="adv-editor">
        <div class="adv-head"><h2>${advancedMode}</h2><span class="tool-note">${ready ? keys.map((k) => label(k.original)).join(" + ") : "выберите клавиши на макете"}</span></div>
        ${form}
        <div class="dialog-buttons adv-actions">
          <button id="advApply" class="primary" ${ready ? "" : "disabled"}>${icon("save", 16)}Применить</button>
          <button id="advClear" ${ready && activeAdvanced(idxs[0]) ? "" : "disabled"}>${icon("undo", 16)}Очистить назначение</button>
        </div>
        ${
          assigned.length
            ? `<div class="adv-list"><h3>Назначено на клавиатуре: ${assigned.length}</h3>${assigned
                .map(
                  (r) =>
                    `<button class="plain adv-existing" data-adv-row="${r.row}" data-adv-col="${r.col}">${escapeHtml(label(draft.keys.find((k) => k.row === r.row && k.col === r.col)?.original || 0))} — ${r.type}</button>`,
                )
                .join("")}</div>`
            : ""
        }
      </div>
    </div>`;
  all("[data-adv-mode]").forEach(
    (b) =>
      (b.onclick = () => {
        advancedMode = b.dataset.advMode;
        render();
      }),
  );
  all("[data-adv-row]").forEach(
    (b) =>
      (b.onclick = () => {
        const i = draft.keys.findIndex(
          (k) => k.row === +b.dataset.advRow && k.col === +b.dataset.advCol,
        );
        if (i >= 0) {
          selection = new Set([i]);
          const r = activeAdvanced(i);
          if (r && ADV_TYPES.includes(r.type)) advancedMode = r.type;
          if (r && ["SOCD", "RS"].includes(r.type)) {
            const other = draft.keys.findIndex(
              (k) => k.row === r.pairedRow && k.col === r.pairedCol,
            );
            if (other >= 0) selection.add(other);
          }
        }
        render();
      }),
  );
  if (!ready) return;
  $("#advClear").onclick = () => {
    const i = idxs[0];
    const key = draft.keys[i];
    runAdvanced({ op: "advancedClear", row: key.row, col: key.col }, () => {
      advancedRecords[i] = { row: key.row, col: key.col, mode: 0, type: "NONE" };
    });
  };
  $("#advApply").onclick = () => {
    const key = draft.keys[idxs[0]];
    const key2 = pair ? draft.keys[idxs[1]] : null;
    let command, local;
    for (const field of all(".adv-grid input")) {
      if (!field.value.trim() || !field.checkValidity()) {
        field.focus();
        return notify("Проверьте значение и допустимый шаг параметра.", true);
      }
    }
    try {
      if (advancedMode === "SOCD" || advancedMode === "RS") {
        const keycodes = [+$("#adv-k0").value, +$("#adv-k1").value];
        const delay = Math.round(advNum("adv-delay", 0));
        if (!keycodes[0] || !keycodes[1]) throw Error("Назначьте обе выходные клавиши.");
        if (delay < 0 || delay > 50) throw Error("Задержка 0–50 мс.");
        const mode = advancedMode === "SOCD" ? +$("#adv-socd-mode").value : undefined;
        command =
          advancedMode === "SOCD"
            ? {
                op: "advancedSet",
                row: key.row,
                col: key.col,
                record: {
                  type: "SOCD",
                  pairedRow: key2.row,
                  pairedCol: key2.col,
                  keycodes,
                  delay,
                  mode,
                },
              }
            : {
                op: "advancedSet",
                row: key.row,
                col: key.col,
                record: {
                  type: "RS",
                  pairedRow: key2.row,
                  pairedCol: key2.col,
                  keycodes,
                  delay,
                },
              };
        local = () => {
          const modes = [
            [0, 0],
            [1, 2],
            [2, 1],
            [3, 3],
          ][mode || 0];
          const i1 = draft.keys.findIndex((k) => k.row === key2.row && k.col === key2.col);
          advancedRecords[idxs[0]] = {
            row: key.row,
            col: key.col,
            mode: 6,
            type: "SOCD",
            pairedRow: key2.row,
            pairedCol: key2.col,
            keycodes,
            delay,
            socdMode: modes[0],
          };
          advancedRecords[i1] = {
            row: key2.row,
            col: key2.col,
            mode: 6,
            type: "SOCD",
            pairedRow: key.row,
            pairedCol: key.col,
            keycodes: [keycodes[1], keycodes[0]],
            delay,
            socdMode: modes[1],
          };
          if (advancedMode === "RS") {
            advancedRecords[idxs[0]] = {
              row: key.row,
              col: key.col,
              mode: 7,
              type: "RS",
              pairedRow: key2.row,
              pairedCol: key2.col,
              keycodes,
              delay,
            };
            advancedRecords[i1] = {
              row: key2.row,
              col: key2.col,
              mode: 7,
              type: "RS",
              pairedRow: key.row,
              pairedCol: key.col,
              keycodes: [keycodes[1], keycodes[0]],
              delay,
            };
          }
        };
      } else if (advancedMode === "DKS") {
        const keycodes = [0, 1, 2, 3].map((i) => +$("#adv-k" + i).value);
        const travels = [0, 1, 2, 3].map((i) =>
          Math.max(0, Math.min(255, Math.round(advNum("adv-mask" + i, 0)))),
        );
        const deadzones = [
          Math.round(advNum("adv-db0", 1.5) * 1000),
          Math.round(advNum("adv-db1", 3) * 1000),
        ];
        if (!(
          deadzones[0] >= 100 &&
          deadzones[0] < deadzones[1] &&
          deadzones[1] <= Math.min(3300, rangeFor(key))
        ))
          throw Error("Мёртвые зоны DKS: 0,1–3,3 мм, минимум < максимум.");
        command = {
          op: "advancedSet",
          row: key.row,
          col: key.col,
          record: { type: "DKS", keycodes, travels, deadzones },
        };
        local = () => {
          advancedRecords[idxs[0]] = {
            row: key.row,
            col: key.col,
            mode: 1,
            type: "DKS",
            keycodes,
            travels,
            deadzones,
          };
        };
      } else if (advancedMode === "MPT") {
        const keycodes = [0, 1, 2].map((i) => +$("#adv-k" + i).value);
        const depths = [0, 1, 2].map((i) => Math.round(advNum("adv-d" + i, 0.5 + i * 0.5) * 1000));
        if (!(
          depths[0] > 0 &&
          depths[0] < depths[1] &&
          depths[1] < depths[2] &&
          depths[2] <= rangeFor(key)
        ))
          throw Error("Глубины MPT должны возрастать и не превышать ход клавиши.");
        command = {
          op: "advancedSet",
          row: key.row,
          col: key.col,
          record: { type: "MPT", keycodes, depths },
        };
        local = () => {
          advancedRecords[idxs[0]] = {
            row: key.row,
            col: key.col,
            mode: 2,
            type: "MPT",
            keycodes,
            depths,
          };
        };
      } else if (advancedMode === "MT") {
        const keycodes = [+$("#adv-k0").value, +$("#adv-k1").value];
        const time = Math.round(advNum("adv-time", 200));
        if (!keycodes[0] || !keycodes[1]) throw Error("Назначьте обе выходные клавиши.");
        command = {
          op: "advancedSet",
          row: key.row,
          col: key.col,
          record: { type: "MT", keycodes, time },
        };
        local = () => {
          advancedRecords[idxs[0]] = {
            row: key.row,
            col: key.col,
            mode: 3,
            type: "MT",
            keycodes,
            time,
          };
        };
      } else if (advancedMode === "TGL") {
        const keycode = +$("#adv-k0").value;
        const time = Math.round(advNum("adv-time", 200));
        if (!keycode) throw Error("Назначьте выходную клавишу.");
        command = {
          op: "advancedSet",
          row: key.row,
          col: key.col,
          record: { type: "TGL", keycode, time },
        };
        local = () => {
          advancedRecords[idxs[0]] = {
            row: key.row,
            col: key.col,
            mode: 4,
            type: "TGL",
            keycode,
            time,
          };
        };
      } else if (advancedMode === "END") {
        const keycodes = [+$("#adv-k0").value, +$("#adv-k1").value];
        const delay = Math.round(advNum("adv-delay", 100));
        if (!keycodes[0] || !keycodes[1]) throw Error("Назначьте обе выходные клавиши.");
        command = {
          op: "advancedSet",
          row: key.row,
          col: key.col,
          record: { type: "END", keycodes, delay },
        };
        local = () => {
          advancedRecords[idxs[0]] = {
            row: key.row,
            col: key.col,
            mode: 5,
            type: "END",
            keycodes,
            delay,
          };
        };
      }
    } catch (e) {
      return notify(errorText(e), true);
    }
    runAdvanced(command, local);
  };
}
function runAdvanced(command, local) {
  if (!online) {
    const slots = [[command.row, command.col]];
    const record = command.record;
    if (record?.pairedRow != null) slots.push([record.pairedRow, record.pairedCol]);
    for (const [r, c] of slots) {
      const rec = advancedRecords.find((k) => k.row === r && k.col === c);
      if (!["RS", "SOCD"].includes(rec?.type)) continue;
      const j = advancedRecords.findIndex(
        (k) =>
          k.row === rec.pairedRow &&
          k.col === rec.pairedCol &&
          k.type === rec.type &&
          k.pairedRow === r &&
          k.pairedCol === c,
      );
      if (j >= 0)
        advancedRecords[j] = { row: rec.pairedRow, col: rec.pairedCol, type: "NONE", mode: 0 };
    }
    local();
    persistAdvanced();
    render();
    notify("Advanced Key сохранён в деморежиме");
    return;
  }
  working(async () => {
    await bridge.run(command);
    advancedRecords = await bridge.run({ op: "advancedRead" });
    render();
    notify("Advanced Key записан и проверен");
  }, true);
}

async function calibrationRead() {
  if (!online || locked || isSayo() || calLoading || calRunning) return;
  calLoading = true;
  const session = sessionId;
  try {
    const f = await bridge.run({ op: "calibrateRead" });
    if (session !== sessionId || calRunning || calBusy) return;
    calFrame = f;
  } catch (e) {
    if (session !== sessionId || calRunning || calBusy) return;
    calFrame = { adc: [], route: [], status: draft.keys.map(() => 0) };
    notify(errorText(e), true);
  } finally {
    if (session === sessionId) calLoading = false;
  }
  if (tab === "calibrate") {
    paint();
    controls();
  }
}
function calibrationCounts() {
  const status = calFrame?.status || [];
  return {
    fresh: status.filter((s) => s >= 2).length,
    calibrated: status.filter((s) => s > 0).length,
    total: draft.keys.length,
  };
}
function updateCalibrationUI() {
  if (tab !== "calibrate") return;
  const c = calibrationCounts();
  if ($("#calCounts"))
    setText(
      "#calCounts",
      `Новых: ${c.fresh} / ${c.total} · откалибровано: ${c.calibrated} / ${c.total}`,
    );
  if ($("#calProgress")) $("#calProgress").style.width = (c.fresh * 100) / c.total + "%";
}
function calibrationPanel() {
  if (!online || isSayo()) {
    $("#panel").innerHTML =
      `<article>${cardHead("pulse", "Калибровка")}<p>Калибровка магнитных датчиков доступна для подключённой SparkLink-клавиатуры (Everglide и совместимые). В деморежиме она недоступна.</p></article>`;
    return;
  }
  if (!calFrame && !calLoading && !calRunning) void calibrationRead();
  const c = calibrationCounts();
  const frame = calFrame || { adc: [], route: [], status: [] };
  $("#panel").innerHTML = `
    <article class="cal-card">${cardHead("pulse", "Автокалибровка магнитных свитчей")}
      <p>Нажмите «Начать», затем несколько раз нажмите каждую клавишу до упора. Клавиатура сама измеряет силу магнита и кривую хода каждого датчика. Когда все клавиши станут «NEW», калибровка сохранится автоматически.</p>
      <ol class="cal-steps"><li>Не нажимайте клавиши до старта — нулевое положение считается автоматически.</li><li>Нажимайте каждую клавишу до упора 2–3 раза.</li><li>Дождитесь статуса NEW на всех клавишах и сохранения.</li></ol>
      <div class="cal-progress"><i id="calProgress" style="width:${(c.fresh * 100) / c.total}%"></i></div>
      <p id="calCounts">${calRunning ? `Новых: ${c.fresh} / ${c.total} · откалибровано: ${c.calibrated} / ${c.total}` : `Откалибровано сейчас: ${c.calibrated} / ${c.total}`}</p>
      <label class="cal-auto"><input type="checkbox" id="calAuto" ${calAuto ? "checked" : ""} ${calRunning ? "disabled" : ""}> Автоматически сохранить, когда все клавиши откалибруются</label>
      <div class="dialog-buttons cal-actions">${
        calRunning
          ? `<button id="calFinish" class="primary">${icon("save", 16)}Сохранить калибровку</button><button id="calCancel">Отмена</button>`
          : `<button id="calStart" class="primary">${icon("pulse", 16)}Начать автокалибровку</button>`
      }</div>
      <p class="tool-note">${
        selection.size
          ? (() => {
              const i = [...selection][0];
              return `Выбранная клавиша ${label(draft.keys[i].original)}: ADC <b>${frame.adc?.[i] ?? "—"}</b> · ход <b>${frame.route?.[i] != null ? mm3(frame.route[i]) + " мм" : "—"}</b>`;
            })()
          : "Выберите клавишу на макете, чтобы видеть её ADC и ход."
      }</p>
    </article>`;
  if ($("#calAuto"))
    $("#calAuto").onchange = (e) => {
      calAuto = e.target.checked;
    };
  if ($("#calStart"))
    $("#calStart").onclick = async () => {
      if (changed()) return notify("Сначала сохраните или отмените правки профиля.", true);
      if (busy || calRunning || calBusy) return;
      calBusy = true;
      bar();
      $("#calStart").disabled = true;
      const session = sessionId;
      capture++;
      try {
        await bridge.run({ op: "calibrateStart" });
        if (session !== sessionId) return;
        calBusy = false;
        calRunning = true;
        calPeaks = new Array(draft.keys.length).fill(0);
        calFrame = {
          adc: new Array(draft.keys.length).fill(0),
          route: new Array(draft.keys.length).fill(0),
          status: new Array(draft.keys.length).fill(0),
        };
        render();
        notify("Калибровка запущена. Нажимайте каждую клавишу до упора.");
        const token = ++capture;
        const poll = async () => {
          while (token === capture && calRunning) {
            try {
              const f = await bridge.run({ op: "calibrateRead" });
              if (token !== capture) return;
              const prevStatus = calFrame?.status || [];
              f.status = (f.status || []).map((st, i) => (prevStatus[i] === 2 ? 2 : st));
              calFrame = f;
              if (calPeaks) calPeaks = calPeaks.map((v, i) => Math.max(v, f.route?.[i] || 0));
              paint();
              updateCalibrationUI();
              if (calAuto && f.status?.length && f.status.every((s) => s >= 2)) {
                await finishCalibration(true);
                return;
              }
            } catch (e) {
              if (token === capture) {
                notify(errorText(e), true);
                await finishCalibration(false);
              }
              return;
            }
            await new Promise((r) => setTimeout(r, 70));
          }
        };
        void poll();
      } catch (e) {
        if (session !== sessionId) return;
        calBusy = false;
        bar();
        controls();
        dialog("Калибровка не запущена", `<p>${escapeHtml(errorText(e))}</p>`);
      }
    };
  if ($("#calFinish")) $("#calFinish").onclick = () => finishCalibration(true);
  if ($("#calCancel")) $("#calCancel").onclick = () => finishCalibration(false);
}
let calBusy = false;
async function finishCalibration(save) {
  if (calBusy || !calRunning) return;
  const session = sessionId;
  calBusy = true;
  bar();
  calRunning = false;
  capture++;
  try {
    const result = await bridge.run({ op: "calibrateStop", save });
    if (session !== sessionId) return;
    calFrame = null;
    calPeaks = null;
    load(result, true, true);
    notify(save ? "Калибровка сохранена" : "Калибровка отменена");
  } catch (e) {
    if (session !== sessionId) return;
    locked = true;
    dialog(
      "Калибровка не завершена",
      `<p>${escapeHtml(errorText(e))}</p><p>Переподключите клавиатуру и повторите калибровку.</p>`,
    );
  } finally {
    if (calBusy && draft) {
      calBusy = false;
      render();
    }
  }
}

let testPeaks = [],
  testCount = 0,
  testPeakMode = false;
function resetReadings() {
  peak = testCount = 0;
  testPeaks = draft.keys.map(() => 0);
  setText("#last", "—");
  showDepth(testPeaks.slice());
}
function showDepth(values) {
  liveValues = values.slice();
  const display = draft.board.protocol === "SayoV2" ? String : mm3;
  const measured = online ? saved.keys : draft.keys;
  const depth = Math.max(...values);
  const index = values.indexOf(depth);
  peak = Math.max(peak, depth);
  for (const [i, v] of values.entries()) {
    if (!testPeaks[i] && v > 0) testCount++;
    testPeaks[i] = Math.max(testPeaks[i], v);
  }
  setText(
    "#testCount",
    `Сигнал · ${testCount} из ${values.length}${draft.board.protocol === "SayoV2" ? " датчиков" : " клавиш"}`,
  );
  all(".key").forEach((b, i) => {
    const t = measured[i].travel;
    b.classList.add("values");
    b.classList.toggle("pressed", values[i] > 0);
    b.classList.toggle(
      "full",
      draft.capabilities.actuation ? values[i] >= (t.mode ? t.first : t.press) : values[i] > 0,
    );
    b.style.setProperty("--depth", Math.min(100, (values[i] * 100) / measured[i].range) + "%");
    const value = testPeakMode ? testPeaks[i] : values[i];
    const text = display(value);
    if (b.lastChild.textContent !== text) b.lastChild.textContent = text;
    b.classList.toggle("recorded", testPeakMode && value > 0);
    b.classList.toggle("over-range", draft.capabilities.actuation && value > measured[i].range);
  });
  if (depth) setText("#last", label(draft.keys[index].original));
  if ($("#rangeReadout") && (depth || $("#last").textContent === "—")) {
    const range = measured[index].range;
    const pending = draft.keys[index].range !== range;
    const different = !depth && measured.some((k) => k.range !== range);
    setText(
      "#rangeReadout",
      (different
        ? "У клавиш разный ход"
        : (online ? "В клавиатуре " : "В демо ") + mm(range) + " мм") +
        (pending ? " · изменения не записаны" : depth > range ? " · проверьте калибровку" : ""),
    );
  }
  if ($("#current")) setText("#current", display(depth));
  if ($("#peak")) setText("#peak", display(peak));
  if ($("#gauge"))
    $("#gauge").style.width = Math.min(100, (depth * 100) / measured[index].range) + "%";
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
      await new Promise((resolve) => setTimeout(resolve, 8));
    } catch (e) {
      if (token === capture) lost(errorText(e));
      return;
    }
  }
}
function testPanel() {
  testPeakMode = false;
  const raw = draft.board.protocol === "SayoV2";
  const unit = raw ? "отсч." : "мм";
  $("#panel").innerHTML = `
    <article>${cardHead("keyboard", "Последняя клавиша")}<strong class="reading" id="last">—</strong></article>
    <article>${cardHead("pulse", raw ? "Сигнал датчика" : "Текущий ход")}<strong class="reading"><span id="current">${raw ? "0" : "0,000"}</span> <small>${unit}</small></strong><div class="meter"><i id="gauge"></i></div>${raw ? "" : '<p id="rangeReadout"></p>'}</article>
    <article>${cardHead("stroke", "Максимум за тест")}<strong class="reading"><span id="peak">${raw ? "0" : "0,000"}</span> <small>${unit}</small></strong><p id="testCount"></p></article>`;
  resetReadings();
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
  ({
    travel: travelPanel,
    custom: customPanel,
    advanced: advancedPanel,
    light: lightPanel,
    test: testPanel,
    calibrate: calibrationPanel,
  })[tab]();
}
function render() {
  capture++;
  const c = draft.capabilities;
  const spark = draft.board.protocol !== "SayoV2";
  const tabs = {
    travel: c.actuation,
    custom: c.remap,
    advanced: c.actuation && c.remap && spark,
    light: c.lighting,
    test: c.liveDepth,
    calibrate: c.actuation && spark,
    hub: true,
  };
  if (!tabs[tab]) tab = Object.keys(tabs).find((key) => tabs[key]);
  document.body.dataset.tab = tab;
  $("#brush").hidden = tab !== "light";
  document.body.classList.toggle("strip-mode", tab === "light" && lightArea === 1);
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
      if (calRunning || calBusy) return notify("Сначала завершите или отмените калибровку.", true);
      tab = b.dataset.tab;
      if (tab === "advanced") selection.clear();
      window.scrollTo(0, 0);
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
  resetBrush();
  if (systemTab !== "linux") systemTab = draft.system_mode === 1 ? "mac" : "win";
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
  <p>Щелчок добавляет клавишу к выбору или снимает её. Для группы проведите по клавишам с зажатой кнопкой. В разделе «Срабатывание» удерживайте Shift для прямоугольного выделения. Двойной щелчок выбирает все клавиши с тем же диапазоном и настройками. Щёлкните число, чтобы ввести точное значение в миллиметрах.</p>
  <p>Кнопка «Применить» записывает изменения в активный профиль. В деморежиме кнопка «Сохранить» меняет только локальную копию.</p>
  <h3>Магнитные свитчи</h3><p>Перетаскивайте свитч для вращения. Кнопка «Вид сверху» показывает форму штока, а «В разборе» разделяет детали. При поддержке контроллером свободной настройки «Применить» записывает диапазон датчика и, если есть в таблице, коэффициент магнита. Тест показывает реальные показания. Механический ход задаёт сам свитч. После замены откалибруйте клавиши.</p>
  <p><b>Custom Key</b> — слои Main/Fn1–Fn3 и системные раскладки WIN/MAC, а также локальный слой LINUX. <b>Advanced Key</b> — SOCD, DKS, MPT, MT, TGL, END и Rapid Snap.</p>
  <p><b>Калибровка</b> запускает измерение силы магнитов: нажимайте каждую клавишу до упора, после статуса NEW калибровка сохранится автоматически. <b>Подсветка</b> красится индивидуально: ЛКМ по клавише, ПКМ — сброс.</p>
  <p>Для SayoDevice O3C доступны простые назначения FN0 и тест трёх датчиков. Настройки хода, подсветки и частоты пока недоступны.</p>
  <h3>Макросы и профили</h3><p>Составьте макрос из нажатий, отпусканий и пауз, сохраните слот и назначьте его в Custom Key. В меню активного профиля можно сохранить настройки в JSON и проверить их перед переносом на такую же модель.</p>
  <h3>Быстрые действия</h3><p>Ctrl + A — все клавиши. Ctrl + S — сохранить. Esc — закрыть окно.</p>`,
  );
$("#details").onclick = () => {
  if (calBusy) return;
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
    <p>MKOD 0.6.0 · ${bridge.desktop ? "HID" : "WebHID"}</p>
    ${online ? '<button id="disconnect">Отключить устройство</button>' : ""}`,
  );
  if (online) $("#disconnect").onclick = returnHome;
};
$("#modal").addEventListener("close", () => {
  if (tab === "test" && isHardware() && !busy) monitor();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (!calRunning) capture++;
  } else {
    scanDevices();
    if (tab === "test" && isHardware() && !busy) monitor();
  }
});
document.addEventListener("keydown", (e) => {
  if (busy || locked || !draft || $("#modal").open || e.target.matches("input,select")) return;
  if (e.ctrlKey || e.metaKey) {
    if (tab === "light" && ["KeyZ", "KeyY"].includes(e.code)) {
      e.preventDefault();
      brushStep(e.shiftKey || e.code === "KeyY");
    }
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
  if (changed() || calBusy || calRunning) {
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
