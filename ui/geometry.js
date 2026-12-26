// Dimensions are visual estimates in millimetres. Y is up, Z faces the viewer.
// Top width, roof height, corner radius, clips per side, window, pedestal width.
const shells = {
  eg: [10.4, 9.8, 0.65, 2, "slot", 13.8],
  sky: [10, 9.55, 0.9, 2, "bar", 13.8],
  siren: [9.7, 9.65, 0.65, 2, "prism", 13.6],
  diamond: [10.4, 9.6, 1.45, 3, "prism", 13.85],
  jade: [10.6, 9.65, 0.78, 2, "slot", 13.8],
  jadePro: [10.95, 9.6, 0.9, 2, "bar", 13.9],
  air: [10.45, 9.5, 1.15, 2, "bar", 13.75],
  silent: [10.5, 9.6, 0.95, 2, "bar", 13.85],
  delta: [10.8, 9.45, 0.75, 2, "prism", 13.8],
  orchid: [10.7, 9.65, 1.1, 2, "bar", 13.8],
  fox: [10, 9.2, 0.55, 2, "slot", 13.8],
  kom: [10.55, 9.55, 0.45, 3, "dome", 13.8],
  uranus: [10.25, 9.4, 0.8, 3, "dome", 13.8],
  commander: [10.4, 9.4, 0.55, 3, "dome", 13.8],
  snow: [10.3, 9.35, 0.5, 3, "dome", 13.8],
  helios: [9.95, 9.55, 0.52, 3, "dome", 13.85],
  horse: [10.3, 9.55, 1.12, 3, "dome", 13.8],
  lekker: [10.6, 9.35, 0.65, 2, "slot", 13.8],
  tikken: [11, 9.1, 0.65, 2, "bar", 13.9],
  astro: [10.1, 9.55, 0.62, 2, "prism", 13.75],
  flux: [10.65, 9.6, 0.6, 3, "prism", 13.75],
  aurora: [10.25, 9.45, 1.1, 2, "twin", 13.85],
  kailh: [10, 9.55, 0.55, 2, "prism", 13.75],
  raw: [10.35, 9.6, 0.5, 2, "bar", 13.85],
  aula: [10.4, 9.5, 0.78, 2, "slot", 13.8],
  hmx: [9.8, 9.55, 0.56, 3, "bar", 13.8],
  pulsar: [10.4, 9.55, 0.65, 3, "slot", 13.8],
  square: [10.55, 9.7, 0.36, 3, "prism", 13.85],
  polar: [10.4, 9.45, 0.5, 3, "dome", 13.8],
};
const tau = 2 * Math.PI;
const sin = Math.sin,
  cos = Math.cos;
const normal = ([x, y, z]) => {
  const n = Math.hypot(x, y, z) || 1;
  return [x / n, y / n, z / n];
};
function faceNormal(a, b, c) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2],
    u = c[0] - a[0],
    v = c[1] - a[1],
    w = c[2] - a[2];
  return normal([y * w - z * v, z * u - x * w, x * v - y * u]);
}

// Closed radial lofts allow clear wall thickness, tapered wells, and an open
// socket for the keycap. A real helical sweep forms the compression spring.
function primitives(compact) {
  const fine = compact ? 1 : 3,
    steps = compact ? 12 : 32;
  const parts = [];
  let surface;
  function material(group, name, color, opacity = 100, metal = 0) {
    surface = { group, name, color, opacity: opacity / 100, metal, vertices: [], indices: [] };
    parts.push(surface);
  }
  function poly(a, b, c, d) {
    const n = faceNormal(a, b, c);
    const k = surface.vertices.length / 6;
    if (n[0] === 0 && n[1] === 0 && n[2] === 0) return;
    for (const p of d ? [a, b, c, d] : [a, b, c]) surface.vertices.push(...p, ...n);
    surface.indices.push(k, k + 1, k + 2);
    if (d) surface.indices.push(k, k + 2, k + 3);
  }
  function join(a, b) {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length;
      poly(a[i], b[i], b[j], a[j]);
    }
  }
  function loft(rings, hollow = false) {
    for (let i = 1; i < rings.length; i++) join(rings[i - 1], rings[i]);
    const a = rings[0],
      b = rings.at(-1);
    if (hollow) join(b, a);
    else
      for (let i = 1; i < a.length - 1; i++) {
        poly(a[0], a[i], a[i + 1]);
        poly(b[0], b[i + 1], b[i]);
      }
  }
  function rounded(x, y, z, w, d, r, n = fine) {
    r = Math.min(r, w * 0.48, d * 0.48);
    const path = [];
    for (let q = 0; q < 4; q++)
      for (let j = 0; j <= n; j++) {
        const t = ((q + j / n) * tau) / 4;
        path.push([
          x + (q === 0 || q === 3 ? 1 : -1) * (w / 2 - r) + r * cos(t),
          y,
          z + (q < 2 ? 1 : -1) * (d / 2 - r) + r * sin(t),
        ]);
      }
    return path;
  }
  function box(x, y, z, w, h, d, r = 0.12, chamfer = 0.065) {
    const slice = (a, s = 0) =>
      rounded(x, a, z, w - 2 * s, d - 2 * s, Math.max(0.01, r - s), r > 0.35 ? fine : 1);
    const f = Math.min(chamfer, h * 0.24, r * 0.72, w * 0.1, d * 0.1);
    loft(
      compact || !f
        ? [slice(y), slice(y + h)]
        : [slice(y, f), slice(y + f), slice(y + h - f), slice(y + h, f)],
    );
  }
  const circle = (x, y, z, r, n = steps, start = 0) =>
    Array.from({ length: n }, (_, i) => {
      const a = start + (tau * i) / n;
      return [x + cos(a) * r, y, z + sin(a) * r];
    });
  function pin(x, y, z, r, h, taper = 1) {
    const c = (a, r) => circle(x, a, z, r);
    loft([c(y, r * 0.8), c(y + 0.06, r), c(y + h - 0.055, r * taper), c(y + h, r * taper * 0.94)]);
  }
  const collar = (y, h, outside, inside, n = steps) =>
    loft(
      [
        circle(0, y, 0, outside),
        circle(0, y + h - 0.08, 0, outside),
        circle(0, y + h, 0, outside - 0.06),
        circle(0, y + h, 0, inside + 0.06),
        circle(0, y + h - 0.08, 0, inside),
        circle(0, y, 0, inside),
      ],
      true,
    );
  return { parts, material, poly, join, loft, rounded, circle, box, pin, collar, steps, fine };
}

export function switchMesh(sw, compact = false) {
  const [roof, H, corner, clips, window, body] = shells[sw.shell];
  const { parts, material, poly, join, loft, rounded, circle, box, pin, collar, steps, fine } =
    primitives(compact);
  const sides = [-1, 1];
  const crystalline = sw.shell === "diamond",
    deep = sw.travel / 1000;
  const squareGuard = ["box", "wings", "arc", "notch"].includes(sw.guide);
  const roundGuard = ["oct", "ring", "triangle"].includes(sw.guide);
  const opening = sw.guide === "triangle" ? 7.58 : roundGuard ? 7.01 : squareGuard ? 6.83 : 6.38;
  const stemHeight = H + 3.65;
  const wall = sw.shell === "delta" ? 1.1 : 0.84;
  material("Base", "Lower housing", sw.base, sw.baseOpacity);
  const floor = (y, w, r) => rounded(0, y, 0, w, w, r);
  loft(
    [
      floor(0, body - 1.45, corner),
      floor(0.45, body - 0.62, corner),
      floor(1.04, body - 0.46, corner),
      floor(1.04, 4.85, 0.94),
      floor(0, 4.85, 0.94),
    ],
    true,
  );
  const roofShape = (y, w, d, r) => rounded(0, y, 0, w, d, r);
  loft(
    [
      floor(0.52, body - 0.62, corner),
      floor(3.95, body, corner),
      floor(4.07, body - 0.18, corner),
      floor(4.07, body - 2 * wall, corner),
      floor(0.52, body - 2 * wall, corner),
    ],
    true,
  );
  // Bottom magnet aperture, spring seat and plastic alignment posts.
  collar(0, 1.48, 3.61, 2.32);
  collar(0.94, 0.9, 4.0, 3.56);
  for (const sign of sides) {
    pin(sign * 5.05, -2.65, 0, 0.68, 2.94, 1.25);
    box(0, 1.16, sign * (body / 2 - 0.02), 6.24, 2.05, 0.64, 0.16);
    box(0, 2.71, sign * (body / 2 + 0.16), 5.95, 0.6, 0.92, 0.13);
    for (const axis of sides) {
      box(axis * 5.68, 1.03, sign * 4.66, 0.67, 3, 1.52);
      if (!compact) box(sign * 3.84, 0.04, axis * 6.21, 1.15, 2.98, 0.6);
    }
    box(sign * 4.66, 1.07, 0, 0.75, 4.65, 3.5, 0.17);
    for (let j = 0; j < clips; j++) {
      const z = clips === 2 ? (j - 0.5) * 7.7 : (j - 1) * 4.32;
      box(sign * (body / 2 + 0.05), 1.12, z, 0.58, 2, 1.81, 0.14);
    }
  }
  material("Base", "Plate flange", sw.shell === "aurora" ? sw.accent : sw.base, sw.baseOpacity);
  loft(
    [
      floor(3.75, body, 0.6),
      floor(4.04, 15.55, 0.57),
      floor(4.68, 15.55, 0.57),
      floor(4.77, 15.36, 0.56),
      floor(4.77, 11.9, 0.36),
      floor(3.75, 11.9, 0.36),
    ],
    true,
  );
  material("Base", "Light guide", "#e4f5ff", 65);
  box(0, 0.08, -5.5, 5.25, 0.94, 1.7, 0.36);
  if (sw.shell === "silent") {
    material("Base", "Silicone dampers", sw.accent, 85);
    for (const sign of sides) box(sign * 3.92, 1.18, 0, 1.1, 0.54, 4.15, 0.18);
  }
  material("Coil", "Spring", sw.name.includes("Max") ? "#ebba56" : "#c5cdd1", 100, 0.94);
  const turns = sw.name.includes("Tikken") ? 7 : sw.shell === "flux" ? 10 : 9;
  const segments = turns * (compact ? 13 : 34);
  const wire = 0.164,
    rad = 3.16;
  let last;
  for (let i = 0; i <= segments; i++) {
    const u = i / segments,
      a = u * tau * turns;
    const h = 1.21 + (H - 2.18) * u;
    const ring = Array.from({ length: compact ? 4 : 8 }, (_, k) => {
      const b = (k * tau) / (compact ? 4 : 8),
        r = rad + wire * cos(b);
      return [r * cos(a), h + wire * sin(b), r * sin(a)];
    });
    if (last) join(ring, last);
    if (i === 0 || i === segments) {
      const end = i === 0 ? ring.slice().reverse() : ring;
      for (let k = 1; k < end.length - 1; k++) poly(end[0], end[k], end[k + 1]);
    }
    last = ring;
  }
  // Side clips and the bevelled roof form an open cap. The shaft runs in
  // the centre rather than through a solid cube.
  material("Cap", "Upper housing", sw.housing, sw.lidOpacity);

  const socketRadius = roundGuard && sw.guide !== "triangle" ? opening / 2 : 0.36;
  const wide = roof + 1.12;
  const shellBottom = 4.77;
  loft(
    [
      floor(shellBottom, 15.22, corner),
      floor(5.24, 15.22, corner),
      floor(5.39, 14.89, corner),
      roofShape(5.39, 13.91, 13.91, corner),
      roofShape(H - 0.36, roof + 0.59, wide + 0.42, corner),
      roofShape(H, roof, wide, corner),
      floor(H, opening + 0.18, socketRadius),
      floor(H - 0.1, opening, socketRadius),
      floor(H - 0.85, opening, socketRadius),
      roofShape(H - 0.85, roof - 1.22, wide - 1.22, 0.53),
      floor(5.24, 12, 0.53),
      floor(shellBottom, 12, 0.53),
    ],
    true,
  );
  for (const sign of sides) {
    for (let j = 0; j < clips; j++) {
      const z = clips === 2 ? (j - 0.5) * 7.7 : (j - 1) * 4.32;
      box(sign * 7.14, 2.16, z, 1.01, 3, 1.56, 0.16);
      box(sign * 7.18, 1.91, z, 1.21, 0.67, 1.82, 0.13);
    }
    box(sign * 4.21, H - 0.12, 0, 0.43, 0.27, 4.6);
    if (!compact) {
      for (const z of sides) {
        const side = sign * 5.87;
        loft([
          rounded(sign * 6.81, 5.37, z * 5.14, 0.72, 1.1, 0.1),
          rounded(side, H - 0.59, z * 4.52, 0.4, 0.67, 0.08),
        ]);
        pin(sign * (roof / 2 - 1.12), H - 0.04, z * 4.63, 0.29, 0.144);
      }
      for (let j = -1; j <= 1; j++) box(sign * 6.96, 4.99, j * 0.65, 0.72, 0.49, 0.21, 0.05);
    }
  }
  if (crystalline)
    for (const sign of sides)
      for (let j = -2; j <= 2; j++) {
        const x = j * 1.82;
        const a = [x - 0.88, 5.41, sign * 6.96],
          b = [x + 0.88, 5.41, sign * 6.96],
          c = [x, H - 0.39, sign * (wide / 2 + 0.23)],
          m = [x, 6.86, sign * 7.05];
        if (sign > 0) {
          poly(a, b, m);
          poly(a, m, c);
          poly(m, b, c);
        } else {
          poly(b, a, m);
          poly(m, a, c);
          poly(b, m, c);
        }
      }
  material(
    "Cap",
    "Optical insert",
    window === "slot" ? sw.accent : "#e1eff9",
    window === "slot" ? 78 : 66,
  );
  if (window === "dome") {
    const lens = (y, w, d) => rounded(0, y, 6.18, w, d, 0.62);
    loft([
      lens(5.35, 7.05, 2.85),
      lens(6.12, 6.91, 2.72),
      lens(7.32, 5.9, 2.2),
      lens(8.01, 4.02, 1.78),
      lens(8.21, 2.41, 1.51),
    ]);
  } else if (window === "twin") {
    for (const s of sides) box(s * 2.24, 5.46, 6.32, 2.28, 2.52, 1.74, 0.43);
  } else {
    const size = window === "prism" ? 7.11 : 6.63;
    loft([
      rounded(0, 5.4, 6.54, size, 1.34, 0.13),
      rounded(0, 6, 6.47, size, 1.5, 0.13),
      rounded(0, window === "slot" ? 7.1 : 8.29, 6.03, size - 0.41, 1.2, 0.13),
    ]);
    if (!compact && window === "prism")
      for (let i = -6; i <= 6; i++) box(i * 0.45, 5.54, 7.21, 0.14, 1.63, 0.19, 0.045);
  }
  material("Cap", "Shutter", sw.housing, sw.lidOpacity);
  box(0, 5.42, 7.22, 7.39, 0.49, 0.63);
  box(0, H - 0.07, -4.48, 5.4, 0.24, 0.53);
  if (!compact) {
    for (const i of sides) box(0, H - 0.03, 4.61 + i * 0.42, 5.26, 0.12, 0.16, 0.05);
  }

  const stemOpacity =
    sw.shell === "air" && sw.name.includes("Max")
      ? 52
      : sw.shell === "diamond" && sw.baseOpacity < 50
        ? 58
        : 100;
  material("Stem", "Slider", sw.stem, stemOpacity);
  parts.at(-1).recess = H;
  const platform = H - 0.84;
  const diameter = roundGuard ? 6.67 : squareGuard ? 6.5 : 6.01;
  if (roundGuard) pin(0, platform, 0, diameter / 2, 1.05);
  else box(0, platform, 0, diameter, 1.08, diameter, sw.shell === "raw" ? 0.32 : 0.45);
  // A fork, a magnet cup and the moving spring stop.
  collar(H - 1.05, 0.27, 3.44, 1.84);
  collar(platform - 3.17, 3.24, 2.03, 1.6);
  for (const sign of sides) {
    box(sign * 3.96, H - 3.59, 0, 0.66, 2.61, 2.22);
    box(sign * 3.15, H - 1.45, 0, 2.27, 0.52, 2.22);
  }
  const y = H + 0.14;
  // MX cruciform with a small lead-in around its top face.
  const cross = (height, arm, width) => {
    let a = arm / 2,
      b = width / 2;
    return [
      [a, b],
      [b, b],
      [b, a],
      [-b, a],
      [-b, b],
      [-a, b],
      [-a, -b],
      [-b, -b],
      [-b, -a],
      [b, -a],
      [b, -b],
      [a, -b],
    ].map(([x, z]) => [x, height, z]);
  };
  const m = cross(y, 4.09, 1.23),
    n = cross(stemHeight - 0.19, 4.09, 1.23),
    cap = cross(stemHeight, 3.82, 1.02);
  join(m, n);
  join(n, cap);
  for (let j = 0; j < cap.length; j++) poly([0, stemHeight, 0], cap[(j + 1) % cap.length], cap[j]);
  if (sw.guide !== "cross") {
    material("Stem", "Dust guard", sw.stem, stemOpacity);
    const end = stemHeight + (sw.guide === "box" ? 0.02 : 0.04);
    // Closed square guards have one uninterrupted wall, including the corners.
    // An octagonal outside and a *circular* keycap socket are separate paths.
    if (sw.guide === "box") {
      const wall = (height, w, r) => rounded(0, height, 0, w, w, r);
      loft(
        [
          wall(y, 6.23, 0.32),
          wall(end - 0.09, 6.23, 0.32),
          wall(end, 6.11, 0.26),
          wall(end, 5.23, 0.18),
          wall(end - 0.08, 5.11, 0.16),
          wall(y, 5.11, 0.16),
        ],
        true,
      );
    } else if (sw.guide === "ring") {
      collar(y, end - y, 3.2, sw.shell === "polar" ? 2.81 : 2.65);
    } else if (sw.guide === "oct") {
      const oct = (height, r, round = false) => {
        const count = compact ? 16 : 48;
        return Array.from({ length: count }, (_, i) => {
          const t = (i / count) * tau;
          const a = ((t + tau / 16) % (tau / 8)) - tau / 16;
          const radius = round ? r : r / cos(a);
          return [cos(t) * radius, height, sin(t) * radius];
        });
      };
      loft(
        [
          oct(y, 3.14),
          oct(end - 0.1, 3.14),
          oct(end, 3.06),
          oct(end, 2.75, true),
          oct(end - 0.08, 2.68, true),
          oct(y, 2.68, true),
        ],
        true,
      );
    } else if (sw.guide === "triangle") {
      const outline = (a, size) => {
        const path = [];
        for (let i = 0; i < 3; i++)
          for (let j = 0; j <= 8; j++) {
            const t = -tau / 4 + (tau * i) / 3,
              b = t + (tau * (j / 8 - 0.5)) / 3;
            path.push([1.54 * cos(t) + size * cos(b), a, 1.54 * sin(t) + size * sin(b)]);
          }
        return path;
      };
      loft(
        [
          outline(y, 2.13),
          outline(end - 0.09, 2.13),
          outline(end, 2.06),
          outline(end, 1.59),
          outline(end - 0.08, 1.52),
          outline(y, 1.52),
        ],
        true,
      );
    } else {
      // Sweep two opposed, open brackets, including both end caps. The gaps in
      // front and back are intentional. The curved versions cradle the cross.
      const curved = sw.guide === "arc" || sw.guide === "notch";
      if (!curved && sw.guide !== "wings") throw Error("Unknown stem guide " + sw.guide);
      const half = 3.14;
      const gap =
        sw.guide === "notch"
          ? 1.04
          : sw.shell === "orchid"
            ? 1.32
            : sw.shell === "jadePro"
              ? 1.18
              : 1.08;
      const path = [];
      if (curved) {
        const count = compact ? 12 : 32;
        const angle = Math.acos(gap / 2.51);
        for (let j = 0; j <= count; j++) {
          const a = ((2 * j) / count - 1) * angle;
          const q = half / Math.max(cos(a), Math.abs(sin(a)));
          const x = cos(a) * q,
            z = sin(a) * q;
          path.push([j === 0 || j === count ? gap : x, z, cos(a) * 2.51, sin(a) * 2.51]);
        }
      } else {
        path.push(
          [gap, -half, gap, -2.52],
          [half, -half, 2.52, -2.52],
          [half, half, 2.52, 2.52],
          [gap, half, gap, 2.52],
        );
      }
      for (const sign of sides) {
        const sections = path.map(([x, z, u, v]) => {
          const p = (a, r) => [sign * (x + r * (u - x)), a, sign * (z + r * (v - z))];
          return [
            p(y, 0),
            p(end - 0.085, 0),
            p(end, 0.085),
            p(end, 0.92),
            p(end - 0.085, 1),
            p(y, 1),
          ];
        });
        for (let j = 1; j < sections.length; j++) join(sections[j], sections[j - 1]);
        for (const [j, section] of [sections[0], sections.at(-1)].entries()) {
          const cap = j ? section : section.slice().reverse();
          for (let k = 1; k < cap.length - 1; k++) poly(cap[0], cap[k], cap[k + 1]);
        }
        if (sw.guide === "notch") {
          for (const z of sides) box(sign * half, y, z * 1.83, 0.16, end - y - 0.09, 1.87, 0.05);
        }
      }
    }
  }
  if (sw.shell === "kom" || sw.shell === "snow") {
    material("Stem", "Stem insert", sw.accent);
    collar(H - 3.45, 1.57, 2.52, 2);
  }
  material("Magnet", "Magnet", "#a2acba", 100, 0.86);
  pin(0, H - deep - 0.98, 0, 1.54, deep - 1.33);
  return parts;
}

// Y-up, 19.05 mm pitch. The editor and the mesh share the same quarter-unit
// positions, including the three independent space bars and the F-row gap.
// LED locations and switch addresses are different. The outer two
// spacebars have two locations each, independent of their key assignment.
export function positions(state, key) {
  const col = key.col;
  const many = state.board.productId === 0x3009 && key.row === 5;
  const cols = many && col === 4 ? [4, 5] : many && col === 8 ? [7, 8] : [col];
  return cols.map((column, i) => ({
    idx: state.pad ? column : key.row * 21 + column,
    fraction: (i + 0.5) / cols.length,
    span: 1 / cols.length,
    number: many && key.original === 44 ? column - 3 : null,
  }));
}
export function boardLayout(state) {
  const unit = 19.05 / 4,
    pad = !!state.pad;
  const width = Math.max(...state.keys.map((k) => k.x + k.width)) * unit;
  const depth = Math.max(...state.keys.map((k) => k.y + 4)) * unit + (pad ? 21 : 0);
  const caps = state.keys.map((k) => ({
    x: (k.x + k.width / 2) * unit - width / 2,
    z: (k.y + 2) * unit + (pad ? 21 : 0) - depth / 2,
    w: k.width * unit - 1.05,
    h: 18 + (pad ? 0 : [1.3, 1.75, 1.1, 0.5, 0, 0.65][k.row]),
    tilt: pad ? 0 : [-0.045, -0.035, 0.015, 0.055, 0.095, 0.07][k.row],
    key: k,
  }));
  return { pad, width, depth, caps };
}

export function keyboardMesh(state, selected = new Set(), lighting = false) {
  const { parts, material, loft, rounded, box, circle, pin } = primitives(false);
  const { pad, width, depth, caps } = boardLayout(state);
  const su66 = state.board.productId === 0x3009;
  const edge = pad ? 4 : su66 ? 4.3 : 6,
    W = width + 2 * edge,
    D = depth + 2 * edge;
  const shell = (y, inset) =>
    rounded(0, y, 0, W - 2 * inset, D - 2 * inset, (su66 ? 4.6 : edge + 2) - inset, 8);
  material("Body", "Anodized graphite", "#191d22", 100, 0.45);
  loft([shell(0, 2.1), shell(1.7, 0.45), shell(3, 0.15), shell(8, 0.15), shell(9, 0.8)]);
  material("Body", "Seam", "#08090b");
  loft([shell(5.2, 0), shell(5.75, 0)]);
  material("Body", "Top bezel", "#272c32", 100, 0.32);
  loft(
    [
      shell(6, 0.06),
      shell(10, 0.06),
      shell(10.7, 0.75),
      shell(10.7, edge - 1),
      shell(9, edge - 0.4),
    ],
    true,
  );
  material("Body", "Switch plate", "#050709");
  box(0, 9, 0, width + 0.6, 0.25, depth + 0.6, 1);
  material("Body", "USB-C", "#090a0c");
  box(su66 ? -width * 0.38 : 0, 3.6, -D / 2, 9, 3.4, 1, 0.45);
  if (su66) {
    // Narrow chamfered aluminium frame, light guide and stepped rubber feet.
    material("Body", "Perimeter diffuser", "#454953", 100, 0.22);
    loft([shell(5.26, -0.025), shell(5.68, -0.025)]);
    material("Body", "Machined bevel", "#41464e", 100, 0.33);
    loft([shell(10.15, 0.17), shell(10.57, 0.6), shell(10.66, 0.76)], true);
    material("Body", "Feet", "#101114");
    for (const x of [-1, 1])
      for (const side of [-1, 1])
        box(
          x * (W / 2 - 20),
          side < 0 ? -4 : -1,
          side * (D / 2 - 9),
          20,
          side < 0 ? 4.2 : 1.1,
          5,
          1.9,
        );
    material("Body", "Rear grille", "#0b0d11");
    for (let i = -36; i <= 36; i++) box(i * 2.75, 2.45, -D / 2 + 0.09, 0.95, 2, 0.24, 0.08);
  }
  if (pad) {
    const x = width / 2 - 9,
      z = -depth / 2 + 10;
    material("Display", "Black glass", "#080f18", 100, 0.2);
    box(-10, 9.2, z, 34, 1.6, 15, 1.7, 0.36);
    material("Display", "Signal", "#66eec2");
    for (let i = 0; i < 15; i++) {
      const height = 1 + Math.pow(Math.sin(i * 1.96), 4) * 6;
      box(-23 + i * 1.83, 10.82, z + 4 - height / 2, 1.1, 0.15, height);
    }
    material("Dial", "Knurled wheel", "#31373c", 100, 0.55);
    const ring = (h, r, teeth = 0) =>
      circle(x, h, z, r, 128).map(([a, y, b], i) => [
        a + (i % 2 ? teeth * (a - x) : 0),
        y,
        b + (i % 2 ? teeth * (b - z) : 0),
      ]);
    loft([ring(9.2, 7), ring(10, 7.6, 0.034), ring(16.8, 7.6, 0.034), ring(17.6, 7.1)]);
    material("Dial", "Insert", "#1d2228");
    pin(x, 17.6, z, 6.7, 0.3);
    material("Dial", "Index", "#c7ffe7");
    box(x, 17.9, z - 4.8, 0.48, 0.17, 2.7);
  }
  for (const [i, { x, z, w, h, key, tilt }] of caps.entries()) {
    const group = "Key " + key.row + "-" + key.col;
    const color = !lighting && selected.has(i) ? "#57efbb" : su66 ? "#25272d" : "#24292f";
    const slice = (y, inset, r, shift = 0, slope = 0) =>
      rounded(x, y, z + shift, w - inset * 2, 18 - inset * 2, r, 5).map(([x1, y1, z1]) => [
        x1,
        y1 + (z1 - z - shift) * slope,
        z1,
      ]);
    // Sculpted front wall, shallow concave top; spacebars have convex faces.
    const space = key.original === 44;
    material(group, "Skirt", !lighting && selected.has(i) ? "#209d79" : "#101216");
    loft(
      [
        slice(10, 0.22, 1.48),
        slice(10.25, 0, 1.4),
        slice(11.4, 0, 1.4),
        slice(h - 1.2, 1.35, 1.4, -0.42, tilt),
      ],
      true,
    );
    material(group, "Double shot", color);
    loft([
      slice(h - 1.2, 1.35, 1.4, -0.42, tilt),
      slice(h - 0.46, 1.56, 1.42, -0.5, tilt),
      slice(h - 0.12, 1.96, 1.38, -0.55, tilt),
      slice(h, 2.26, 1.34, -0.6, tilt),
      slice(h + (space ? 0.36 : -0.24), 3.25, 1.22, -0.6, tilt),
      slice(h + (space ? 0.66 : -0.46), 5, 1.1, -0.6, tilt),
    ]);
    if (key.original === 9 || key.original === 13) {
      material(group, "Homing bar", "#44494f");
      box(x, h - 0.12, z + 5, 3, 0.44, 0.55);
    }
    if (
      lighting &&
      state.light.power &&
      state.light.brightness &&
      !state.pad?.options?.disableLed
    ) {
      for (const { idx, fraction } of positions(state, key))
        for (const sign of state.double_led ? [-1, 1] : [-1]) {
          const led = (sign === 1 && state.lower ? state.lower : state.leds)[idx];
          if (!led || (!(state.light.power & (sign === 1 ? 1 : 2)) && state.double_led)) continue;
          const rgb = led.custom ? [led.r, led.g, led.b] : state.palette[state.light.slot];
          material(
            group,
            sign === 1 ? "South" : "North",
            "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join(""),
          );
          box(x + w * (fraction - 0.5), h + 0.15, z + 5.35 * sign - 0.6, 5, 0.3, 0.9, 0.3);
        }
    }
  }
  return parts;
}
