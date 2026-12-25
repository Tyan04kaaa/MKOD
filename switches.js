// Reference travel in µm: real manufacturer-declared total travel (nominal).
// Stem/housing colours follow real switch colourways; shell shapes are stylised.
// Columns: name, travel, stem, housing, SparkLink axis ID (0 = none), shape override.
const productLines = [
  [
    "Everglide",
    1,
    [
      ["Wukong HE", 3400, "#ffc75a", "#ebebeb", 12464, 1],
      ["White Wukong HE", 3400, "#f2f2f2", "#ffffff", 14544, 1],
      ["Skyline", 3500, "#d8ecff", "#d3e4ff", 12608, 1],
      ["Skyline V3", 3500, "#bfefff", "#4dd1f9", 13472, 1],
      ["Siren", 3400, "#ffd3e0", "#e89ab1", 13264, 1],
      ["Yaoguang HE", 3200, "#d9f4dd", "#ede8cb", 14608, 1],
      ["Cullinan", 3600, "#f4f4f4", "#eaeaea", 19504, 1],
    ],
  ],
  [
    "Gateron",
    0,
    [
      ["Magnetic Jade", 3500, "#f2f0df", "#dbfdcd", 4112, 0],
      ["Magnetic Jade Pro", 3500, "#f2f0df", "#adfb8c", 4128, 0],
      ["Magnetic Jade Gaming", 3500, "#75fe43", "#69ff51", 4144, 0],
      ["Magnetic Jade Air", 3500, "#f2f0df", "#f0f6bb", 4160, 0],
      ["Magnetic Jade Max", 3500, "#f2f0df", "#f9e892", 4224, 0],
      ["Magnetic Jade POM", 3500, "#f2f0df", "#defccb", 4240, 0],
      ["Magnetic Jade Sapphire", 3500, "#e9eef5", "#698eec", null, 0],
      ["Magnetic Jade Ruby", 3500, "#f3d7dc", "#b35065", null, 0],
      ["Magnetic Jade Sakura", 3500, "#ffd7e4", "#f4abff", 4368, 0],
      ["Magnetic Jade Silent", 3200, "#d8eee4", "#97aaa6", null, 0],
      ["Magnetic Jade Ultra", 3200, "#c9ffe3", "#14996b", null, 0],
      ["Magnetic Jade Delta", 3500, "#e2fff2", "#22574c", null, 0],
      ["Magnetic Jade Attraction", 3200, "#f5f2cf", "#4d806d", null, 0],
      ["Magnetic Green Dragon", 3500, "#b8ffd0", "#a8ff47", 4192, 0],
      ["Magnetic Purple Dragon", 3500, "#c8b8ff", "#8174f8", 4272, 0],
      ["Magnetic Spark", 3200, "#ffd166", "#ffa70e", 4256, 0],
      ["Magnetic Moonlight", 3500, "#dfe4ff", "#4f5393", null, 0],
      ["Magnetic Orchid", 3500, "#e8d1ff", "#ead9ff", null, 0],
      ["KS-37 Dual-Rail Fox", 4000, "#f4f1e6", "#e2d9bf", null, 0],
      ["Black Lotus HE", 4000, "#7b6aa8", "#353442", null, 0],
      ["Milky Yellow HE", 3500, "#fff1bd", "#e5e3cf", null, 0],
    ],
  ],
  [
    "TTC",
    2,
    [
      ["King (KOM)", 3500, "#f5e9d6", "#fb4848", 8208, 2],
      ["RGB King", 3400, "#fff0d8", "#ff2121", 8224, 2],
      ["POM King", 3400, "#f3ead2", "#e3dcff", 8240, 2],
      ["Honey King", 3400, "#ffe9a8", "#f8d4e0", 8288, 2],
      ["RGB Purple Heart", 3400, "#e0d4ff", "#6f43fd", 8304, 2],
      ["Helios", 3400, "#ffd9a8", "#ff8000", 8336, 2],
      ["Uranus", 3500, "#cfeaff", "#60daff", 8352, 2],
      ["Uranus Esports", 3400, "#d9fff4", "#f9a748", 8368, 2],
      ["Commander King Pro", 3400, "#f8e6a8", "#ffdf5d", 8416, 2],
      ["HiFi Snow", 3400, "#e8fbff", "#28f0ff", 8432, 2],
      ["Dragon Lord", 3400, "#f0e0ff", "#9131fd", 8448, 2],
      ["Black Horse RGB HE", 3450, "#d7dbe6", "#414657", null, 2],
      ["White Horse RGB HE", 3450, "#f5f5f5", "#c0cfda", null, 2],
      ["Zero35 HE", 3400, "#e5ffd0", "#7f9c7c", null, 2],
      ["Flip King HE", 3500, "#d6ffe9", "#a4bad5", null, 2],
    ],
  ],
  [
    "Wooting",
    3,
    [
      ["Lekker L45 V2", 4000, "#64c9ff", "#c8deea", null, 3],
      ["Lekker L60 V2", 4000, "#3d9feb", "#84afc7", null, 3],
      ["Lekker Tikken Light", 4000, "#ff8761", "#eeceb2", null, 3],
      ["Lekker Tikken Medium", 4000, "#f2623e", "#6a4b51", null, 3],
    ],
  ],
  [
    "Akko",
    1,
    [
      ["AstroAim Magnetic", 3500, "#fd7fbe", "#dfccff", null, 1],
      ["Astrolink Magnetic", 3400, "#68e6ff", "#92baff", null, 1],
      ["Flash Magnetic", 3500, "#ffe866", "#f0915c", null, 1],
    ],
  ],
  [
    "Wuque Studio",
    4,
    [
      ["WS Dash HE", 3500, "#c9b6ff", "#f0f0f7", null, 0],
      ["Babao \u03b1", 3500, "#f1f1f1", "#f7f7f7", 12336, 4],
      ["Babao L", 3500, "#e8e4e4", "#f1eded", 12352, 4],
      ["WS Flux Clacky", 3500, "#f3f0e6", "#dfe9ee", null, 4],
      ["WS Flux Deep Clacky", 3500, "#d7d5cc", "#8b8e99", null, 4],
      ["WS Flux Pink Lotus", 3500, "#f8d8e4", "#f2a7c0", 14240, 4],
      ["WS Flux Ocean Whisper", 3500, "#b8d0ef", "#5b78a8", 14256, 4],
      ["WS Flux Poseidon", 3500, "#e7fbf8", "#65c9c5", null, 4],
      ["WS Flux Diamond Cullinan", 3500, "#f7fbfc", "#e9f2f4", 14672, 4],
      ["WS Flux Diamond Heart of the Ocean", 3500, "#d5e8ff", "#8ec5ff", 14656, 4],
      ["WS Flux Diamond Star Kiss", 3500, "#ffe0e7", "#ffb6c8", null, 4],
      ["WS Flux Diamond Tears of the Sun", 3500, "#fff0b8", "#ffe38a", null, 4],
      ["WS Flux Diamond Teal Dream", 3500, "#7ff1df", "#00b3a4", null, 4],
      ["WS Flux Diamond Royal Purple Heart", 3500, "#c7b0ff", "#7a3cff", null, 4],
    ],
  ],
  [
    "Kailh",
    2,
    [
      ["Aurora Magnetic", 3500, "#d7f4ff", "#9b98e9", null, 2],
      ["Lychee Magnetic", 3500, "#ffd9d0", "#ecdec7", null, 2],
      ["Star Magnetic", 3500, "#fff0dc", "#8a76bd", null, 2],
      ["Magnetic God", 3500, "#ffc857", "#049217", 12656, 2],
    ],
  ],
  [
    "Keychron",
    3,
    [
      ["Double-Rail Aurora", 4000, "#da98ff", "#c4aad3", null, 3],
      ["Double-Rail Dawn", 4000, "#e6a66d", "#ecceb0", null, 3],
      ["Double-Rail Nebula", 4000, "#75a1fa", "#7185a8", null, 3],
    ],
  ],
  [
    "Geon",
    1,
    [
      ["Raw HE", 3400, "#ff6251", "#f6eee1", null, 1],
      ["Raptor HE V2", 3400, "#ff7250", "#343842", null, 1],
    ],
  ],
  [
    "AULA",
    2,
    [
      ["Ice Emperor", 3400, "#bfe8ff", "#eeeeee", 12368, 2],
      ["Pink Emperor", 3400, "#ffc2dd", "#ffe043", 12512, 2],
      ["Xingyi", 3400, "#b9fff2", "#dddddd", 12560, 2],
    ],
  ],
  [
    "HMX",
    1,
    [
      ["Crystal HE", 3300, "#91eeff", "#bbcddc", null, 1],
      ["Blush Charm SP HE", 3400, "#ef8895", "#ffece4", null, 1],
    ],
  ],
  [
    "DrunkDeer",
    3,
    [
      ["RAESHA Magnetic", 3850, "#fc864d", "#dbcebe", null, 3],
    ],
  ],
  [
    "Outemu",
    1,
    [
      ["Chixiao", 3500, "#ff8a70", "#fff897", 12736, 1],
    ],
  ],
  [
    "Haimu",
    3,
    [
      ["Snow Silent HE", 3850, "#ececff", "#b4cadf", null, 3],
    ],
  ],
  [
    "Pulsar",
    2,
    [
      ["Gravity S Pro", 3500, "#ff7768", "#624b58", null, 2],
    ],
  ],
  [
    "HUANO",
    0,
    [
      ["OMEGA Magnetic", 3500, "#4f8cfa", "#9eb3ec", null, 0],
      ["Starry Pupil", 3550, "#d9c8ff", "#ffffff", 18560, 0],
    ],
  ],
  [
    "Epomaker",
    0,
    [
      ["Creamy Jade Magnetic", 3500, "#6cffbd", "#e6efe0", null, 0],
    ],
  ],
  [
    "Unionwell",
    1,
    [
      ["Polar Pro+", 3500, "#bff3ff", "#fcc4b5", 13088, 1],
      ["Polar Pro", 3500, "#d8d0ff", "#fedada", 13104, 1],
      ["Polar RGB", 3500, "#d6fff1", "#fff6f6", 13120, 1],
      ["Polar Ice Shine", 3200, "#e6fbff", "#54a9e1", 13665, 1],
    ],
  ],
];
export const switches = productLines.flatMap(([brand, shape, models]) =>
  models.map(([name, travel, stem, housing, axis, shapeOverride]) => ({
    brand,
    name,
    travel,
    stem,
    housing,
    axis: axis || undefined,
    shape: shapeOverride ?? shape,
    id: brand + " / " + name,
  })),
);
export const fallback = {
  name: "Магнитный свитч",
  brand: "",
  stem: "#f2f0df",
  housing: "#d8e4e4",
  shape: 0,
};
// One neutral switch profile: the hub no longer divides switches into Speed/Game/etc.
export const defaultProfile = {
  press: 1500,
  down: 250,
  up: 250,
  top: 150,
  bottom: 200,
  rt: true,
};
export function hubProfile(travel, step = 10) {
  const round = (n) => Math.max(step, Math.round(n / step) * step);
  return { ...defaultProfile, press: round((defaultProfile.press * travel) / 3500) };
}
export function presetTravel(profile, range, step) {
  const round = (n) => Math.max(step, Math.round(n / step) * step);
  const top = round(profile.top),
    bottom = round(profile.bottom),
    press = round(profile.press);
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

