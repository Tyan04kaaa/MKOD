// Reference travel in µm: the real manufacturer-declared total travel (nominal value
// from the official specification), not the controller's calibration range.
// Columns: name, reference travel, stem, housing, MKOD preset, optional SparkLink ID.
// Shell variants are stylized illustrations, not a pin/polarity compatibility claim.
const productLines = [
  [
    "Everglide",
    1,
    [
      ["Wukong HE", 3400, "ffad48", "6b717e", 1, 12464],
      ["White Wukong HE", 3400, "fdc966", "f0ead8", 2, 14544],
      ["Skyline", 3500, "5dc4ff", "9bc9ef", 2, 12608],
      ["Skyline V3", 3500, "82bcff", "dce6f3", 1, 13472],
      ["Siren", 3400, "956fe1", "a891da", 3, 13264],
      ["Yaoguang HE", 3200, "9dffcf", "317891", 0, 14608],
      ["Cullinan", 3600, "f0e6c5", "a2bcd5", 3, 19504],
    ],
  ],
  [
    "Gateron",
    0,
    [
      ["Magnetic Jade", 3500, "83ed9d", "e1ffee", 2, 4112],
      ["Magnetic Jade Pro", 3500, "65ec85", "b5f7cc", 1, 4128],
      ["Magnetic Jade Gaming", 3500, "75fe43", "254c3d", 0, 4144],
      ["Magnetic Jade Air", 3500, "e1f58c", "b0dfdc", 1, 4160],
      ["Magnetic Jade Max", 3500, "9affcf", "83d9dd", 0, 4224],
      ["Magnetic Jade POM", 3500, "63d999", "d2e4dd", 1, 4240],
      ["Magnetic Jade Sapphire", 3500, "6ea6ff", "698eec", 1],
      ["Magnetic Jade Ruby", 3500, "ff5373", "b35065", 1],
      ["Magnetic Jade Sakura", 3500, "ff9ebf", "ffe4ea", 2, 4368],
      ["Magnetic Jade Silent", 3200, "b5f2d2", "97aaa6", 3],
      ["Magnetic Jade Ultra", 3200, "69ffb7", "14996b", 0],
      ["Magnetic Jade Delta", 3500, "71ffbd", "22574c", 1],
      ["Magnetic Jade Attraction", 3200, "edffcb", "4d806d", 0],
      ["Magnetic Green Dragon", 3500, "59e299", "65b188", 1, 4192],
      ["Magnetic Purple Dragon", 3500, "be99ff", "755a9a", 1, 4272],
      ["Magnetic Spark", 3200, "ffb342", "e77854", 0, 4256],
      ["Magnetic Moonlight", 3500, "a7b4ff", "4f5393", 2],
      ["Magnetic Orchid", 3500, "c491f8", "ead9ff", 3],
      ["KS-37 Dual-Rail Fox", 4000, "f78149", "e2d9bf", 3],
      ["Black Lotus HE", 4000, "9479c0", "353442", 2],
      ["Milky Yellow HE", 3500, "ffdc65", "e5e3cf", 2],
    ],
  ],
  [
    "TTC",
    2,
    [
      ["King (KOM)", 3500, "fdba4b", "8a6853", 1, 8208],
      ["RGB King", 3400, "ffd467", "d2e0ef", 0, 8224],
      ["POM King", 3400, "eeae32", "e8dcc3", 2, 8240],
      ["Honey King", 3400, "ffa733", "e2b660", 1, 8288],
      ["RGB Purple Heart", 3400, "d593ff", "d6d1ef", 2, 8304],
      ["Helios", 3400, "ff7940", "9b6e59", 0, 8336],
      ["Uranus", 3500, "68b5fb", "becfec", 2, 8352],
      ["Uranus Esports", 3400, "68ffe1", "748fb9", 0, 8368],
      ["Commander King Pro", 3400, "f8ca66", "615d62", 1, 8416],
      ["HiFi Snow", 3400, "f3f8ff", "c6e2f6", 3, 8432],
      ["Dragon Lord", 3400, "f87360", "703f50", 1, 8448],
      ["Black Horse RGB HE", 3450, "d1daeb", "414657", 1],
      ["White Horse RGB HE", 3450, "ffffff", "c0cfda", 1],
      ["Zero35 HE", 3400, "b3ff88", "7f9c7c", 0],
      ["Flip King HE", 3500, "66eab4", "a4bad5", 2],
    ],
  ],
  [
    "Wooting",
    3,
    [
      ["Lekker L45 V2", 4000, "64c9ff", "c8deea", 1],
      ["Lekker L60 V2", 4000, "3d9feb", "84afc7", 3],
      ["Lekker Tikken Light", 4000, "ff8761", "eeceb2", 1],
      ["Lekker Tikken Medium", 4000, "f2623e", "6a4b51", 2],
    ],
  ],
  [
    "Akko",
    1,
    [
      ["AstroAim Magnetic", 3500, "fd7fbe", "dfccff", 1],
      ["Astrolink Magnetic", 3400, "68e6ff", "92baff", 0],
      ["Flash Magnetic", 3500, "ffe866", "f0915c", 1],
    ],
  ],
  [
    "Wuque Studio",
    0,
    [
      ["WS Dash HE", 3500, "ba9dff", "e9ecfa", 2],
      ["WS Flux", 3500, "e7f881", "abc2a3", 1],
      ["WS Flux Deep Clacky", 3500, "f1b88f", "654949", 2],
      ["WS Flux Diamond Star Kiss", 3500, "f7b3f3", "b191dd", 1],
      ["WS Flux Tears of the Sun", 3500, "ffbf46", "ffeacf", 1],
    ],
  ],
  [
    "Kailh",
    2,
    [
      ["Aurora Magnetic", 3500, "83e7f8", "9b98e9", 2],
      ["Lychee Magnetic", 3500, "f58d89", "ecdec7", 2],
      ["Star Magnetic", 3500, "ffddb2", "8a76bd", 1],
      ["Magnetic God", 3500, "f0a557", "edc78f", 1, 12656],
    ],
  ],
  [
    "Keychron",
    3,
    [
      ["Double-Rail Aurora", 4000, "da98ff", "c4aad3", 1],
      ["Double-Rail Dawn", 4000, "e6a66d", "ecceb0", 2],
      ["Double-Rail Nebula", 4000, "75a1fa", "7185a8", 3],
    ],
  ],
  [
    "Geon",
    1,
    [
      ["Raw HE", 3400, "ff6251", "f6eee1", 1],
      ["Raptor HE V2", 3400, "ff7250", "343842", 0],
    ],
  ],
  [
    "AULA",
    2,
    [
      ["Ice Emperor", 3400, "abddff", "a3c3cd", 0, 12368],
      ["Pink Emperor", 3400, "fe92c1", "d69abd", 1, 12512],
      ["Xingyi", 3400, "6afee7", "6a9cc6", 1, 12560],
    ],
  ],
  [
    "HMX",
    1,
    [
      ["Crystal HE", 3300, "91eeff", "bbcddc", 1],
      ["Blush Charm SP HE", 3400, "ef8895", "ffece4", 1],
    ],
  ],
  ["DrunkDeer", 3, [["RAESHA Magnetic", 3850, "fc864d", "dbcebe", 2]]],
  ["Outemu", 1, [["Chixiao", 3500, "f46948", "ffc5a4", 2, 12736]]],
  ["Haimu", 3, [["Snow Silent HE", 3850, "ececff", "b4cadf", 3]]],
  ["Pulsar", 2, [["Gravity S Pro", 3500, "ff7768", "624b58", 0]]],
  [
    "HUANO",
    0,
    [
      ["OMEGA Magnetic", 3500, "4f8cfa", "9eb3ec", 1],
      ["Starry Pupil", 3550, "c086ff", "5e4e86", 2, 18560],
    ],
  ],
  ["Epomaker", 0, [["Creamy Jade Magnetic", 3500, "6cffbd", "e6efe0", 2]]],
  [
    "Unionwell",
    1,
    [
      ["Polar Pro+", 3500, "a0e2f0", "58939c", 2, 13088],
      ["Polar Pro", 3500, "a89cf0", "9585cf", 2, 13104],
      ["Polar RGB", 3500, "b1fcda", "94b9bc", 1, 13120],
      ["Polar Ice Shine", 3200, "bcffff", "a8cfd9", 0, 13665],
    ],
  ],
];

export const styles = [
  { name: "Скорость", press: 600, down: 120, up: 120, top: 120, bottom: 150, rt: true },
  { name: "Игра", press: 1000, down: 180, up: 180, top: 120, bottom: 180, rt: true },
  { name: "Баланс", press: 1500, down: 250, up: 250, top: 150, bottom: 200, rt: true },
  { name: "Печать", press: 2000, down: 300, up: 300, top: 200, bottom: 200, rt: false },
];
export const switches = productLines.flatMap(([brand, shape, models]) =>
  models.map(([name, travel, stem, housing, style, axis]) => ({
    brand,
    name,
    travel,
    stem: "#" + stem,
    housing: "#" + housing,
    style,
    axis,
    shape,
    id: brand + " / " + name,
  })),
);
export const fallback = {
  name: "Магнитный свитч",
  brand: "",
  stem: "#56f5c3",
  housing: "#94b7b9",
  shape: 0,
};
export function profileFor(model, style = model.style) {
  const ref = styles[style];
  return { ...ref, press: Math.round((ref.press * model.travel) / 3500 / 10) * 10 };
}
export function presetTravel(profile, range, step) {
  const round = (n) => Math.max(step, Math.round(n / step) * step);
  const top = round(profile.top),
    bottom = round(profile.bottom);
  const press = round(profile.press);
  if (press < top || press > range - bottom)
    throw Error("Порог выходит за пределы хода с учётом мёртвых зон.");
  return {
    mode: profile.rt ? 1 : 0,
    press,
    release: press,
    first: press,
    down: round(profile.down),
    up: round(profile.up),
    top,
    bottom,
  };
}
