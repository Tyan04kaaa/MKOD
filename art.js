// Orthographic switch model. All parts are drawn locally from the selected
// body style, material colours and stem position. The hub uses lighter LODs.
let sequence = 0;
function mix(color, amount) {
  const value = parseInt(color.slice(1), 16);
  return (
    "rgb(" +
    [16, 8, 0]
      .map((shift) =>
        Math.round(((value >> shift) & 255) * (1 - Math.abs(amount)) + 255 * Math.max(0, amount)),
      )
      .join(",") +
    ")"
  );
}
export function switchArt(sw, mode = "tile", press = 0) {
  const id = "sw" + ++sequence;
  const hero = mode === "hero",
    full = mode !== "tile";
  const { stem, housing, shape } = sw;
  const base = hero && !sw.id ? "#334950" : housing;
  const lid = hero && !sw.id ? "#8fcfc5" : housing;
  const coords = (x, y, z) => [220 + x * 1.07 - y * 0.86, 310 + x * 0.4 + y * 0.5 - z];
  const pt = (x, y, z) =>
    coords(x, y, z)
      .map((v) => v.toFixed(1))
      .join(",");
  const url = (n) => `url(#${id}${n})`;
  function sheen(n, colors, dir = "x") {
    return `<linearGradient id="${id}${n}" x1="0%" y1="0%" x2="${dir == "y" ? 0 : 100}%" y2="${dir == "x" ? 0 : 100}%">${colors.map((c, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${c}"/>`).join("")}</linearGradient>`;
  }
  let gradients =
    sheen("metal", ["#3a4b4d", "#ebfff9", "#6b8489", "#c3cfd3", "#ffffff", "#647f80", "#38464e"]) +
    sheen("gold", ["#584333", "#fbcc91", "#ffefd3", "#c89966", "#fff0c2", "#a07549"]) +
    sheen("hole", ["#040a0e", "#253339", "#0d181e"], "xy");
  for (const [n, c] of Object.entries({ B: base, L: lid, S: stem, D: "#27373e" })) {
    gradients +=
      sheen(
        n + "t",
        [0.54, 0.09, 0.31, -0.1].map((v) => mix(c, v)),
        "xy",
      ) +
      sheen(
        n + "l",
        [-0.27, -0.09, -0.36, -0.48].map((v) => mix(c, v)),
        "y",
      ) +
      sheen(
        n + "r",
        [-0.58, -0.33, -0.67].map((v) => mix(c, v)),
        "xy",
      ) +
      sheen(
        n + "e",
        [0.12, 0.61, -0.09, 0.39].map((v) => mix(c, v)),
        "xy",
      );
  }
  const poly = (points, fill, line = "#ffffff29", w = 0.85) =>
    `<path d="M${points.join("L")}Z" fill="${fill}" stroke="${line}" stroke-width="${w}" stroke-linejoin="round"/>`;
  // Chamfered extrusion with optional tapered shoulders.
  function block(x, y, z, w, h, d, n = "B", c = 4, t = 0, opacity = 1, top = true) {
    const corners = (r, s, bevel) => [
      [-r + bevel, -s],
      [r - bevel, -s],
      [r, -s + bevel],
      [r, s - bevel],
      [r - bevel, s],
      [-r + bevel, s],
      [-r, s - bevel],
      [-r, -s + bevel],
    ];
    const face = (k, layer) =>
      corners(w / 2 - k, h / 2 - k, c).map(([i, j]) => pt(i + x, j + y, layer));
    const a = face(0, z),
      b = face(t, z + d);
    let out = "";
    for (const i of [6, 1, 2, 4, 3]) {
      const j = (i + 1) % 8;
      const side = i === 4 ? "l" : i === 2 ? "r" : "e";
      out += poly([a[i], a[j], b[j], b[i]], url(n + side), "#060e141a", 1);
    }
    if (top) out += poly(b, url(n + "t"), "#f9ffff75", 1.1);
    return `<g opacity="${opacity}">${out}</g>`;
  }
  const circle = (z, r, fill, line = "#12212e", w = 1, x = 0, y = 0) => {
    const [cx, cy] = coords(x, y, z);
    return `<ellipse cx="${cx}" cy="${cy}" rx="${1.35 * r}" ry="${0.646 * r}" fill="${fill}" stroke="${line}" stroke-width="${w}"/>`;
  };
  const rod = (z, r, d, material) =>
    `<path d="M${220 - r * 1.35},${310 - z - d}v${d}a${r * 1.35},${r * 0.646} 0 0 0 ${2.7 * r} 0v-${d}" fill="${url(material)}"/>` +
    circle(z + d, r, url(material), "#ffffff89");
  let parts = circle(-13, 101, "#05090cab", "none");
  if (full) {
    parts += rod(-8, 18, 32, "Br");
    for (const x of [-58, 55]) parts += block(x, 0, 0, 19, 24, 33, "D", 5);
  }
  parts += block(0, 0, 22, 152, 151, 43, "B", 11, -7) + block(0, 0, 64, 182, 181, 16, "B", 8);
  if (full) {
    for (const side of [-1, 1]) {
      parts +=
        block(side * 57, 80, 38, 17, 7, 28, "B", 1) + block(79, side * 58, 39, 9, 16, 27, "B", 2);
    }
    parts += block(0, 81, 33, 58, 7, 22, "D", 1) + block(0, 85, 46, 49, 6, 10, "B", 1);
    parts +=
      block(0, 0, 80, 165, 164, 1, "D", 8) +
      circle(81, 43, url("hole"), "#859ea5", 2) +
      circle(82, 25, "#07171e", "#52636c", 2);
    for (const x of [-1, 1]) {
      parts +=
        block(-70, 45 * x, 82, 9, 23, 22, "B", 2) + block(70, x * 38, 80, 14, 33, 15, "B", 2);
      parts +=
        block(x * 45, -72, 79, 25, 8, 17, "B", 2) +
        circle(82, 4, "#101b23", "#95a6ad", 1, x * 66, 66);
    }
    if (hero) {
      parts += rod(83, 13, 28, "metal");
      for (let n = 0; n < 10; n++) {
        let y = 219 - n * 11;
        const path = `M182 ${y}c0 19 76 19 76 -4c0 -18 -76 -18 -76 -7`;
        parts += `<path d="${path}" stroke="#06171a" stroke-width="6" fill="none"/><path d="${path}" stroke="${url("metal")}" stroke-width="4" fill="none"/>`;
      }
    }
  }
  const z = hero ? 198 : 81;
  // Optical window, transparent upper housing and snap latches.
  parts += block(0, 0, z, 182, 180, 12, "L", 7, 0, 0.86);
  parts += block(0, 0, z + 12, 166, 155, 52, "L", 9, 16, 0.78);
  if (full) {
    for (const x of [-1, 1]) {
      parts +=
        block(x * 51, 75, z + 6, 15, 9, 33, "L", 1, 1, 0.92) +
        block(75, x * 45, z + 7, 10, 20, 32, "L", 1, 1, 0.9);
      parts +=
        block(x * 51, 79, z + 1, 18, 9, 9, "B", 1) + block(80, x * 45, z + 3, 12, 21, 8, "L", 1);
    }
    parts +=
      block(0, 78, z + 8, 62, 10, 13, "D", 2, 0, 0.85) + block(0, 80, z + 19, 53, 7, 6, "L", 1);
    parts += block(74, 0, z + 4, 14, 42, 18, "D", 2) + block(79, 0, z + 22, 5, 42, 7, "L", 1);
    const line = (x, y, p, q) =>
      `<path d="M${pt(x, y, z + 14)} L${pt(p, q, z + 61)}" stroke="#f4ffff80" stroke-width="2.1" stroke-linecap="round"/>`;
    parts +=
      line(72, 77, 56, 62) + line(-72, 77, -56, 62) + line(83, 67, 68, 53) + line(83, -66, 68, -54);
  }
  parts += block(0, 0, z + 64, 134, 124, 5, "L", 10);
  parts += block(0, 0, z + 69, 88, 88, 1, "D", shape === 2 ? 16 : 6);
  if (full) {
    for (let x of [-1, 1]) {
      parts +=
        block(x * 55, 0, z + 69, 12, 53, 4, "L", 2) + block(x * 54, 0, z + 73, 5, 29, 1, "D", 1);
      parts += circle(z + 70, 3, "#223036", "#ffffff66", 0.75, x * 48, 47);
    }
    parts +=
      block(0, -52, z + 69, 55, 10, 3, "L", 2) + block(0, 52, z + 69, 46, 8, 2, "D", 2, 0, 0.6);
  }
  const start = z + 70 + (hero ? 35 : 0);
  let moving = hero ? rod(start - 23, 14, 25, "Sl") : "";
  moving += block(0, 0, start, 77, 74, 18, "S", 7);
  if (shape === 1 || shape === 2) {
    for (const sign of [-1, 1]) {
      moving += block(sign * 34, 0, start + 17, 7, 62, 31, "S", 1);
      if (shape === 2) moving += block(0, sign * 30, start + 17, 65, 6, 31, "S", 1);
    }
  } else if (shape === 3) moving += rod(start + 16, 24, 12, "Sl");
  // The cross is a single solid part, including its re-entrant faces.
  const arm = shape === 2 ? 22 : 27,
    b = 8;
  const cross = [
    [-b, -arm],
    [b, -arm],
    [b, -b],
    [arm, -b],
    [arm, b],
    [b, b],
    [b, arm],
    [-b, arm],
    [-b, b],
    [-arm, b],
    [-arm, -b],
    [-b, -b],
  ];
  const pts = (h) => cross.map(([x, y]) => pt(x, y, start + h));
  const bottom = pts(18),
    cap = pts(53);
  for (const i of [8, 1, 3, 4, 5, 6])
    moving += poly(
      [bottom[i], bottom[i + 1], cap[i + 1], cap[i]],
      url(i % 2 ? "Sr" : "Sl"),
      "#ffffff40",
    );
  moving += poly(cap, url("St"), "#ffffffae", 1.15);
  return `<svg class="switch-art ${mode}" aria-hidden="true" viewBox="${hero ? "0 -104 440 505" : "0 30 440 360"}" data-shape="${shape}" style="--tint:${stem}"><defs>${gradients}</defs>${parts}<g class="moving" style="transform:translateY(${press * 14}px)">${moving}</g></svg>`;
}
