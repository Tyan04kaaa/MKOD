// 16-bit SparkLink keycode catalogue used by Custom Key and Advanced Key editors.
const entries = [];
const add = (group, name, list) => {
  const g = { id: group, name, codes: [] };
  for (const [code, label, title] of list) {
    const entry = { code, label, title: title || label, group };
    g.codes.push(entry);
    entries.push(entry);
  }
  groups.push(g);
};
const groups = [];
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((c, i) => [4 + i, c]);
const digits = "1234567890".split("").map((c, i) => [30 + i, c]);
const fkeys = [
  ...Array.from({ length: 12 }, (_, i) => [58 + i, "F" + (i + 1)]),
  ...Array.from({ length: 12 }, (_, i) => [104 + i, "F" + (i + 13)]),
];
const nav = [
  [70, "PrtSc", "Print Screen"],
  [71, "ScrLk", "Scroll Lock"],
  [72, "Pause"],
  [73, "Ins", "Insert"],
  [74, "Home"],
  [75, "PgUp", "Page Up"],
  [76, "Del", "Delete"],
  [77, "End"],
  [78, "PgDn", "Page Down"],
  [79, "→", "Right"],
  [80, "←", "Left"],
  [81, "↓", "Down"],
  [82, "↑", "Up"],
  [101, "Menu", "Application"],
];
const numpad = [
  [83, "NumLk", "Num Lock"],
  [84, "N/"],
  [85, "N*"],
  [86, "N-"],
  [87, "N+"],
  [88, "NEnter"],
  ...Array.from({ length: 9 }, (_, i) => [89 + i, "N" + (i + 1)]),
  [98, "N0"],
  [99, "N."],
];
const media = [
  [0x20cd, "Play/Pause"],
  [0x20b5, "Next Track"],
  [0x20b6, "Prev Track"],
  [0x20b7, "Stop"],
  [0x20e2, "Mute"],
  [0x20e9, "Vol +"],
  [0x20ea, "Vol -"],
  [0x206f, "Bright +"],
  [0x2070, "Bright -"],
  [0x2183, "Music"],
  [0x218a, "Mail"],
  [0x2192, "Calc"],
  [0x2194, "PC"],
  [0x2223, "Browser"],
  [0x1152, "Ctrl Center"],
  [0x1329, "Task Manager"],
  [0x1807, "Desktop"],
  [0x1808, "Explorer"],
  [0x1815, "Run"],
];
const mouse = [
  [0x4100, "Mouse L"],
  [0x4200, "Mouse R"],
  [0x4300, "Mouse Mid"],
  [0x4400, "Mouse Fwd"],
  [0x4500, "Mouse Back"],
  [0x4600, "Mouse ←"],
  [0x4700, "Mouse →"],
  [0x4800, "Mouse ↑"],
  [0x4900, "Mouse ↓"],
  [0x4a01, "Wheel +"],
  [0x4b01, "Wheel -"],
  [0x4000, "Mouse Release"],
];
const layerCodes = [
  [0xf100, "Main", "Main layer"],
  [0xf101, "Fn1", "Fn1 layer"],
  [0xf102, "Fn2", "Fn2 layer"],
  [0xf103, "Fn3", "Fn3 layer"],
  [0xf205, "P1", "Profile 1"],
  [0xf206, "P2", "Profile 2"],
  [0xf207, "P3", "Profile 3"],
  [0xf208, "P4", "Profile 4"],
];
const macro = Array.from({ length: 16 }, (_, i) => [0xf500 + i, "M" + i]);
const lighting = [0, 1].flatMap((area) =>
  ["Mode", "Color", "Br +", "Br -", "Spd +", "Spd -", "Prev", "On/Off", "Dir"].map((name, i) => [
    0xf300 + area * 0x10 + i,
    (area ? "D1 " : "RGB ") + name,
  ]),
);
const special = [
  [0x0000, "Empty", "Ничего"],
  [0x0001, "Transp", "Прозрачная — наследует нижний слой"],
  [0xf209, "Win Lock", "Заблокировать Win"],
  [0xf201, "Win Mode", "Переключить раскладку на Windows"],
  [0xf202, "Mac Mode", "Переключить раскладку на macOS"],
  [0xf203, "Calibrate", "Калибровка магнитных датчиков"],
];
add("basic", "Буквы", letters);
add("digits", "Цифры", digits);
add(
  "control",
  "Символы и управление",
  [
    [40, "Enter"],
    [41, "Esc"],
    [42, "Backspace"],
    [43, "Tab"],
    [44, "Space"],
    [45, "-"],
    [46, "="],
    [47, "["],
    [48, "]"],
    [49, "\\"],
    [51, ";"],
    [52, "'"],
    [53, "`"],
    [54, ","],
    [55, "."],
    [56, "/"],
    [57, "Caps"],
  ],
);
add("mods", "Модификаторы", [
  [224, "LCtrl"],
  [225, "LShift"],
  [226, "LAlt"],
  [227, "LWin"],
  [228, "RCtrl"],
  [229, "RShift"],
  [230, "RAlt"],
  [231, "RWin"],
]);
add("fkeys", "F-клавиши", fkeys);
add("nav", "Навигация", nav);
add("numpad", "Цифровой блок", numpad);
add("media", "Медиа и система", media);
add("mouse", "Мышь", mouse);
add("layer", "Слои и профили", layerCodes);
add("macro", "Макросы", macro);
add("light", "Подсветка", lighting);
add("special", "Специальные", special);
export { groups as KEYCODE_GROUPS };
const byCode = new Map(entries.map((e) => [e.code, e]));
export const keyLabel = (code) => byCode.get(code)?.label || (code ? "0x" + code.toString(16).toUpperCase() : "—");
export const keyTitle = (code) => byCode.get(code)?.title || keyLabel(code);
export const keyCodeOptions = (value) =>
  groups
    .map(
      (g) =>
        `<optgroup label="${g.name}">${g.codes
          .map(
            (c) =>
              `<option value="${c.code}" ${c.code === value ? "selected" : ""}>${c.label}</option>`,
          )
          .join("")}</optgroup>`,
    )
    .join("");
