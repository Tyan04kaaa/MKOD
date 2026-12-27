// Portable editor settings. Never import device identities, calibration frames,
// arbitrary command packets or unrecognised keycodes from a profile file.
const format = "mkod.profile/1";
const travelFields = ["mode", "press", "release", "first", "down", "up", "top", "bottom"];
const lightFields = ["power", "effect", "brightness", "speed", "direction", "slot"];

export function packProfile(state) {
  const zone = (z) =>
    z && z.effects && z.leds.length ? { light: z.light, palette: z.palette, leds: z.leds } : null;
  return {
    format,
    board: state.board.boardId,
    protocol: state.board.protocol,
    keys: state.keys.map((k) => ({
      row: k.row,
      col: k.col,
      code: k.code,
      preset: k.preset ?? null,
      ...(state.pad ? { range: k.range } : {}),
      travel: k.travel,
    })),
    layers: state.layers,
    hz: state.hz,
    system: state.system_mode,
    lower: state.lower,
    options: state.pad?.options || null,
    fnLeds: state.pad?.fnLeds,
    analog: state.pad?.analog,
    tuning: state.tuning || null,
    main: zone(state),
    strip: zone(state.strip),
  };
}

export function unpackProfile(raw, state, byId, groups) {
  const fail = (msg) => {
    throw Error(msg || "Повреждённый профиль или неподдерживаемые настройки.");
  };
  const next = structuredClone(state);
  const allowed = new Set([0, ...groups.flatMap((g) => g.codes.map((c) => c.code))]);
  if (
    raw.format !== format ||
    raw.board !== state.board.boardId ||
    raw.protocol !== state.board.protocol ||
    !Array.isArray(raw.keys) ||
    raw.keys.length !== state.keys.length
  )
    fail("Для этой клавиатуры нужен профиль той же модели MKOD.");
  const n = (v, max = 255) => (Number.isInteger(v) && v >= 0 && v <= max ? v : fail());
  const vector = (src, size, fn) =>
    Array.isArray(src) && src.length === size ? src.map(fn) : fail();
  const sayo = state.board.protocol === "SayoV2";
  if (raw.hz && raw.hz !== state.hz) {
    if (!state.rates.includes(raw.hz)) fail("Эта частота недоступна на устройстве.");
    next.hz = raw.hz;
  }
  if (!sayo && raw.system !== undefined) next.system_mode = n(raw.system, 1);
  if (!sayo && raw.tuning) {
    if (typeof raw.tuning.shake !== "boolean") fail();
    next.tuning = { shake: raw.tuning.shake, sleep: n(raw.tuning.sleep, 120) };
  }
  if (sayo && raw.options) {
    if (!state.pad?.options) fail();
    for (const [key, value] of Object.entries(state.pad.options)) {
      const max = state.pad.limits[key],
        incoming = raw.options[key];
      if (incoming === value) continue;
      if (!max || typeof incoming !== typeof value) fail();
      next.pad.options[key] = typeof value === "boolean" ? incoming : n(incoming, max);
    }
  }
  const basic = (v) =>
    Number.isInteger(v) && (v === 0 || (v >= 4 && v <= 164) || (v >= 224 && v <= 231));
  const code = (v, old) =>
    v === old || (allowed.has(v) && v !== 0xf200)
      ? v
      : fail("В профиле есть неизвестное назначение клавиши.");
  raw.keys.forEach((k, i) => {
    const key = next.keys[i];
    if (key.row !== k.row || key.col !== k.col) fail();
    if (sayo) {
      if (k.code !== key.code && (!key.mappable || !basic(k.code))) fail();
      key.code = next.layers[0][i] = k.code;
      if (!raw.analog) return;
      if (raw.analog !== state.pad.analog) fail("Другая версия датчиков O3C.");
      if (raw.analog === 28 && k.range !== undefined && k.range !== key.range) {
        if (n(k.range, 4000) < 1000 || k.range % 50 !== 0) fail();
        key.range = k.range;
      }
      if (k.preset && byId.get(k.preset)?.o3c) key.preset = k.preset;
      else delete key.preset;
      const t = Object.fromEntries(
        travelFields.map((f) => [f, n(k.travel[f], f === "mode" ? 127 : key.range)]),
      );
      const trigger = t.mode ? t.first : t.press;
      if (
        trigger < 50 ||
        t.release > trigger - 50 ||
        (t.mode && (!t.up || !t.down)) ||
        (raw.analog === 20 && (t.mode !== 1 || travelFields.slice(1).some((f) => t[f] % 50)))
      )
        fail();
      key.travel = t;
      return;
    }
    if (k.preset !== null) {
      const sw = byId.get(k.preset);
      if (!sw || sw.travel > 4000 || !state.switch_writable)
        fail("Контроллер не поддерживает этот профиль свитча.");
      key.preset = sw.id;
      key.range = sw.travel;
    }
    const t = Object.fromEntries(
      travelFields.map((f) => [f, n(k.travel[f], f === "mode" ? 2 : 4000)]),
    );
    const act = t.mode ? t.first : t.press;
    if (
      !act ||
      act < t.top ||
      act + t.bottom > key.range ||
      t.top + t.bottom >= key.range ||
      (t.mode && (!t.up || !t.down)) ||
      (t.mode === 2 && !state.capabilities.intervalTrigger && key.travel.mode !== 2)
    )
      fail("Пороги из файла не соответствуют ходу или режимам клавиатуры.");
    key.travel = t;
  });
  if (!sayo)
    next.layers = vector(raw.layers, state.layers.length, (l, i) =>
      vector(l, state.keys.length, (c, j) => code(c, state.layers[i][j])),
    );
  if (sayo && raw.layers?.length === 5) {
    for (let i = 1; i < 5; i++)
      next.layers[i] = vector(raw.layers[i], state.keys.length, (v, j) =>
        v === state.layers[i][j] || (state.pad.editable[i][j] && basic(v)) ? v : fail(),
      );
  }
  const pixels = (src, old) =>
    vector(src, old?.length, (l) => {
      if (typeof l.custom !== "boolean") fail();
      return { r: n(l.r), g: n(l.g), b: n(l.b), custom: l.custom };
    });
  function zone(src, dst) {
    if (!src) return;
    if (!dst?.effects) fail("Для этого профиля нужна дополнительная зона подсветки.");
    const caps = [3, dst.effects - 1, 100, 100, 1, 7];
    dst.light = Object.fromEntries(lightFields.map((f, i) => [f, n(src.light[f], caps[i])]));
    const slotZero = dst.palette[0];
    dst.palette = vector(src.palette, 8, (rgb) => vector(rgb, 3, (v) => n(v)));
    dst.palette[0] = slotZero;
    dst.leds = pixels(src.leds, dst.leds);
  }
  if (!sayo) {
    zone(raw.main, next);
    zone(raw.strip, next.strip);
    if (raw.lower) next.lower = pixels(raw.lower, state.lower);
  } else if (raw.main) {
    const padPixels = (src, old) => {
      const out = pixels(src, old);
      if (
        out.some(
          (v, i) => !v.custom && (old[i].custom || ["r", "g", "b"].some((c) => v[c] !== old[i][c])),
        )
      )
        fail();
      return out;
    };
    next.leds = padPixels(raw.main.leds, state.leds);
    if (raw.fnLeds)
      next.pad.fnLeds = vector(raw.fnLeds, state.pad.fnLeds.length, (src, i) =>
        padPixels(src, state.pad.fnLeds[i]),
      );
  }
  return next;
}

// Separate from portable profiles. Only readbacks from the device enter
// these slots. Imported files, demo data and editor drafts never do.
export function slotFields(state) {
  const fields = { system: state.system_mode, hz: state.hz };
  if (state.tuning) fields.tuning = state.tuning;
  if (state.lower) fields.lower = state.lower;
  for (const [prefix, zone] of [["", state], ["strip.", state.strip]]) {
    if (!zone?.effects) continue;
    fields[prefix + "light"] = zone.light;
    fields[prefix + "palette"] = zone.palette.slice(1);
    fields[prefix + "leds"] = zone.leds;
  }
  state.keys.forEach(({ travel, range, axis, curve, coefficient }, i) => {
    fields["sensor." + i] = { travel, range, axis, curve, coefficient };
    state.layers.forEach((row, layer) => {
      fields["key." + layer + "." + i] = row[i];
    });
  });
  return fields;
}

// Track ownership per setting. A later "save keymap" must not claim
// the RGB settings, or remember a temporary colour from another slot.
export function recordSlot(bank, before, after, equal) {
  const old = slotFields(before);
  const target = bank.slots[after.profile];
  for (const [field, value] of Object.entries(slotFields(after))) {
    if (equal(old[field], value)) continue;
    target[field] = value;
    bank.owners[field] = after.profile;
  }
  bank.last = after.profile;
}

export function slotPlan(bank, state, equal) {
  const live = slotFields(state);
  const desired = bank.slots[state.profile];
  const edits = { op: "apply", transient: true, profile: state.profile, keys: [], codes: [] };
  const expected = {};
  let tuning, hz, manual = false;
  for (const [field, current] of Object.entries(live)) {
    const target = desired[field];
    const owner = bank.owners[field];
    if (!Number.isInteger(owner) || target === undefined || equal(target, current)) continue;
    // Independent hardware slots already contain the right value. Only
    // reverse a known shared value. Leave unrelated external edits alone.
    if (![bank.last, owner].some((i) => equal(bank.slots[i]?.[field], current))) continue;
    const [group, a, b] = field.split(".");
    if (group === "hz") {
      if (state.rates.includes(target)) hz = target; // requires USB reconnect
      continue;
    }
    if (group === "tuning") {
      tuning = target;
    } else if (group === "sensor") {
      const { row, col, code } = state.keys[a];
      const preset = target.range !== current.range || target.coefficient !== current.coefficient;
      if (target.axis !== current.axis || (preset && (!target.curve || !state.switch_writable))) {
        manual = true;
        continue;
      }
      edits.keys.push({
        row, col, code, travel: target.travel,
        ...(preset ? { preset: { range: target.range, curve: target.curve } } : {}),
      });
    } else if (group === "key") {
      const { row, col } = state.keys[b];
      edits.codes.push({ layer: +a, row, col, code: target });
    } else {
      const strip = group === "strip";
      const key = strip ? a : group;
      const dest = strip ? (edits.strip ??= structuredClone(state.strip)) : edits;
      const source = strip ? state.strip : state;
      dest[key] = key === "palette" ? [source.palette[0], ...target] : target;
    }
    expected[field] = target;
  }
  return { edits, expected, tuning, hz, manual };
}

const $ = (s) => document.querySelector(s);
export function macroEditor({
  result,
  pending,
  groups,
  escapeHtml,
  keyLabel,
  dialog,
  select,
  save,
  demo,
}) {
  const { slot, count, limit, data } = result;
  const items = structuredClone(data.actions);
  const options = (n, format) =>
    Array.from({ length: n }, (_, i) => `<option value="${i}">${format(i)}</option>`).join("");
  const supported = (c) => (c >= 4 && c <= 164) || (c >= 224 && c <= 231);
  const codes = groups.flatMap((g) => g.codes).filter((k) => supported(k.code));
  const unsupported = data.valid && (data.mode > 5 || items.some((a) => !supported(a.code)));
  dialog(
    "Макросы",
    `<div id="macroForm">
    <div class="macro-grid">
    <label>Слот<select id="macroSlot">${options(count, (i) => "M" + i)}</select></label>
    <label>Воспроизведение<select id="macroMode">${options(6, (i) => (i < 4 ? "По нажатию · " + (i + 1) : "При удержании · " + (i - 3)))}</select></label>
    <label>Повторов<input id="macroRepeat" type="number" min="1" max="9999" value="${data.valid && data.repeat < 10000 ? Math.max(1, data.repeat) : 1}"></label></div>
    <div class="macro-summary"><strong id="macroCounter"></strong><button id="macroClear" class="plain">Очистить</button></div>
    <div id="macroList"></div>
    <div class="macro-grid insert">
    <label>Клавиша<select id="macroKey">${codes.map((k) => `<option value="${k.code}">${escapeHtml(k.label)}</option>`).join("")}</select></label>
    <label>Действие<select id="macroKind"><option>Нажать и отпустить</option><option>Нажать</option><option>Отпустить</option></select></label>
    <label>Пауза, мс<input id="macroDelay" type="number" min="1" max="32767" value="50"></label>
    <button id="macroAdd">Добавить</button></div>
    <p class="tool-note" id="macroNote"></p>
    <div class="dialog-buttons"><button id="macroReset">Вернуть исходный</button><button id="macroSave" class="primary">${demo ? "Сохранить" : "Записать"} M${slot}</button></div>
    </div>`,
  );
  const slots = $("#macroSlot"),
    mode = $("#macroMode"),
    repeat = $("#macroRepeat"),
    list = $("#macroList");
  slots.value = slot;
  function reset() {
    items.splice(0, items.length, ...structuredClone(data.actions));
    mode.value = data.valid ? data.mode : 0;
    repeat.value = data.valid && data.repeat < 10000 ? Math.max(1, data.repeat) : 1;
    draw();
  }
  function value() {
    return {
      valid: true,
      mode: +mode.value,
      repeat: +mode.value >= 4 ? 65535 : +repeat.value,
      actions: items,
    };
  }
  function dirty() {
    return data.valid ? JSON.stringify(value()) !== initial : !!items.length;
  }
  const initial = JSON.stringify({
    valid: true,
    mode: data.mode,
    repeat: data.mode >= 4 ? 65535 : Math.max(1, data.repeat),
    actions: data.actions,
  });
  function check() {
    repeat.disabled = +mode.value >= 4;
    const held = new Set();
    let invalid = "";
    for (const a of items) {
      if (!Number.isInteger(a.delay) || a.delay < 1 || a.delay > 32767) {
        invalid = "Укажите паузы от 1 до 32 767 мс.";
        break;
      }
      if (held.has(a.code) === a.down) {
        invalid = "Нарушен порядок действий для " + keyLabel(a.code);
        break;
      }
      if (a.down) held.add(a.code);
      else held.delete(a.code);
    }
    if (!invalid && held.size)
      invalid = "Добавьте отпускание для " + [...held].map(keyLabel).join(", ");
    if (unsupported) invalid = "Слот содержит неподдерживаемые действия. Доступен только просмотр.";
    $("#macroCounter").textContent =
      `${items.length} из ${limit} действий · ${items.reduce((v, a) => v + a.delay, 0)} мс`;
    $("#macroNote").textContent =
      invalid || "Пауза следует за действием. Назначьте M" + slot + " через Custom Key → Макросы.";
    $("#macroSave").disabled =
      !dirty() || !!invalid || (!repeat.disabled && (!repeat.value || !repeat.validity.valid));
    $("#macroReset").disabled = !dirty();
    $("#macroClear").disabled = unsupported || !items.length;
    $("#macroAdd").disabled = unsupported || items.length >= limit;
    slots.disabled = dirty() && !unsupported;
  }
  function draw() {
    list.innerHTML =
      items
        .map(
          (
            a,
            i,
          ) => `<div class="macro-step"><small>${i + 1}</small><kbd>${escapeHtml(keyLabel(a.code))}</kbd><span>${a.down ? "↓ Нажать" : "↑ Отпустить"}</span>
      <label><input type="number" data-pause="${i}" min="1" max="32767" aria-label="Пауза ${i + 1}" value="${a.delay}"> мс</label>
      <button data-move="${i}" title="Поднять" ${!i ? "disabled" : ""}>↑</button>
      <button data-delete="${i}" aria-label="Удалить действие ${i + 1}">×</button></div>`,
        )
        .join("") || "<p>Добавьте клавишу и задайте время между действиями.</p>";
    if (unsupported) for (const b of list.querySelectorAll("input,button")) b.disabled = true;
    check();
  }
  slots.onchange = () => select(+slots.value);
  mode.onchange = repeat.oninput = check;
  $("#macroReset").onclick = reset;
  $("#macroClear").onclick = () => {
    items.length = 0;
    draw();
  };
  list.onclick = (e) => {
    const { move, delete: index } = e.target.dataset;
    if (move !== undefined && +move > 0)
      [items[move - 1], items[move]] = [items[move], items[move - 1]];
    else if (index !== undefined) items.splice(index, 1);
    else return;
    draw();
  };
  list.oninput = (e) => {
    if (e.target.dataset.pause === undefined) return;
    items[e.target.dataset.pause].delay = +e.target.value;
    check();
  };
  $("#macroAdd").onclick = () => {
    const code = +$("#macroKey").value,
      kind = $("#macroKind").selectedIndex,
      field = $("#macroDelay");
    if (!field.value || !field.reportValidity()) return;
    const actions = kind === 0 ? [true, false] : [kind === 1];
    if (items.length + actions.length > limit) return;
    for (const down of actions) items.push({ code, down, delay: +field.value });
    draw();
    list.scrollTop = list.scrollHeight;
  };
  $("#macroSave").onclick = () => save(value());
  reset();
  if (pending) {
    items.splice(0, items.length, ...pending.actions);
    mode.value = pending.mode;
    if (pending.mode < 4) repeat.value = pending.repeat;
    draw();
  }
}
