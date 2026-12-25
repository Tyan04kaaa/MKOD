// Stylised isometric magnetic switch (MX-style housing, visible stem, spring,
// magnet and contact pins). Colours come from the real switch colourway.
let sequence = 0;
function shade(color, amount) {
  const value = parseInt(color.slice(1), 16);
  const rgb = [16, 8, 0].map((shift) => {
    const channel = (value >> shift) & 255;
    return Math.round(channel * (1 - Math.abs(amount)) + 255 * Math.max(0, amount));
  });
  return `rgb(${rgb.join(",")})`;
}

export function switchArt(sw, mode = "tile", press = 0) {
  const id = "sw" + ++sequence;
  const hero = mode === "hero";
  const full = mode !== "tile";
  const { stem, housing, shape = 0 } = sw;
  const p = (x, y, z) =>
    `${(220 + (x - y) * 0.86).toFixed(1)},${(205 + (x + y) * 0.45 - z).toFixed(1)}`;
  const poly = (points, fill, stroke = "#ffffff26", width = 0.9, extra = "") =>
    `<polygon points="${points.join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" ${extra}/>`;

  const gradient = (name, color, mode = "side") => {
    const stops =
      mode === "top"
        ? [shade(color, 0.42), shade(color, 0.16), shade(color, -0.08)]
        : mode === "left"
          ? [shade(color, 0.1), shade(color, -0.18), shade(color, -0.38)]
          : [shade(color, -0.05), shade(color, -0.26), shade(color, -0.48)];
    return `<linearGradient id="${id}${name}" x1="0%" y1="0%" x2="100%" y2="70%">${stops
      .map((c, i) => `<stop offset="${(i / (stops.length - 1)) * 100}%" stop-color="${c}"/>`)
      .join("")}</linearGradient>`;
  };
  const defs =
    gradient("ht", housing, "top") +
    gradient("hl", housing, "left") +
    gradient("hr", housing, "right") +
    gradient("st", stem, "top") +
    gradient("sl", stem, "left") +
    gradient("sr", stem, "right") +
    `<linearGradient id="${id}gold" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0" stop-color="#fff2bd"/><stop offset=".45" stop-color="#d5a944"/><stop offset="1" stop-color="#8a6423"/></linearGradient>` +
    `<linearGradient id="${id}silver" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0" stop-color="#ffffff"/><stop offset=".4" stop-color="#b8c6cd"/><stop offset="1" stop-color="#66737d"/></linearGradient>` +
    `<linearGradient id="${id}magnet" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0" stop-color="#2b3139"/><stop offset=".45" stop-color="#8794a3"/><stop offset="1" stop-color="#1d2228"/></linearGradient>`;

  // Isometric prism: z0..z1, half-size s. Returns visible left/right faces and top.
  function prism(s, z0, z1, gradTop, gradLeft, gradRight, opacity = 1, top = true) {
    const a = p(-s, s, z1),
      b = p(s, s, z1),
      c = p(s, -s, z1),
      d = p(-s, -s, z1);
    const a0 = p(-s, s, z0),
      b0 = p(s, s, z0),
      c0 = p(s, -s, z0),
      d0 = p(-s, -s, z0);
    let out = `<g opacity="${opacity}">`;
    out += poly([a0, b0, b, a], `url(#${id}${gradLeft})`, "#07101726");
    out += poly([b0, c0, c, b], `url(#${id}${gradRight})`, "#07101733");
    if (top) out += poly([d, c, b, a], `url(#${id}${gradTop})`, "#ffffff55", 1.2);
    out += "</g>";
    return out;
  }

  let parts = "";
  // Soft contact shadow.
  parts += `<ellipse cx="220" cy="292" rx="140" ry="53" fill="#04090d" opacity=".55"/>`;

  // Contact pins and bottom magnet stem (visible in detail/hero views).
  if (full) {
    const pin = (x, y) => {
      const t = p(x, y, 4),
        q = p(x + 9, y, 4),
        t2 = p(x + 4, y, -37),
        q2 = p(x + 13, y, -37);
      return `<polygon points="${t} ${q} ${q2} ${t2}" fill="url(#${id}gold)" stroke="#4d3914" stroke-width=".7"/><ellipse cx="${
        220 + (x + 8 - y) * 0.86
      }" cy="${(205 + (x + 8 + y) * 0.45 + 37).toFixed(1)}" rx="3.6" ry="2" fill="#f7d985"/>`;
    };
    parts += pin(-58, 68) + pin(42, 68);
    parts += prism(15, -42, 8, "magnet", "magnet", "magnet", 1, true);
  }

  // Bottom housing.
  parts += prism(101, 0, 59, "hl", "hl", "hr", 0.98);
  // Inner dark cavity visible through the transparent top.
  parts += prism(86, 59, 61, "magnet", "magnet", "magnet", 0.78);

  // Spring and central magnet seen through the clear housing.
  parts += `<g opacity=".85">`;
  for (let i = 0; i < 5; i++) {
    const z = 63 + i * 8;
    parts += `<ellipse cx="220" cy="${(205 - z).toFixed(1)}" rx="${59 - i * 2}" ry="${29 - i}" fill="none" stroke="url(#${id}silver)" stroke-width="2.6"/>`;
  }
  parts += `</g>`;
  parts += prism(21, 62, 108, "magnet", "magnet", "magnet", 0.96);

  // Transparent top housing with a clear optical window.
  parts += prism(96, 59, 114, "ht", "hl", "hr", 0.74);
  // Recessed stem well.
  const well = [p(-47, 47, 114.5), p(47, 47, 114.5), p(47, -47, 114.5), p(-47, -47, 114.5)];
  parts += poly(well, "#0c171d", "#ffffff40", 1, 'fill-opacity=".38"');
  const inner = [p(-35, 35, 115), p(35, 35, 115), p(35, -35, 115), p(-35, -35, 115)];
  parts += poly(inner, shade(housing, -0.42), "#ffffff22", 0.7, 'fill-opacity=".65"');

  // Top housing latches / clips.
  const clip = (x, y) => {
    const k = 11;
    return poly(
      [p(x - k, y, 115), p(x + k, y, 115), p(x + k, y - 16, 115), p(x - k, y - 16, 115)],
      `url(#${id}ht)`,
      "#ffffff55",
      0.7,
      'fill-opacity=".88"',
    );
  };
  parts += clip(22, 91) + clip(-22, 91) + clip(91, 22) + clip(91, -22);

  // Stem: shape 4 is the octagonal Wuque Flux stem, 3 round, 2/1 boxed dual-rail.
  const zt = 158;
  parts += `<g class="moving" style="transform:translateY(${press * 14}px)">`;
  if (shape === 3) {
    parts += prism(27, 114, zt, "st", "sl", "sr", 1, false);
    parts += `<ellipse cx="220" cy="${205 - zt}" rx="23.2" ry="12.1" fill="url(#${id}st)" stroke="#ffffff66" stroke-width="1"/>`;
    parts += `<ellipse cx="220" cy="${205 - zt}" rx="10" ry="5.2" fill="${shade(stem, -0.25)}" opacity=".75"/>`;
  } else if (shape === 4) {
    // Octagonal stabilising stem.
    const oct = (s, z) =>
      Array.from({ length: 8 }, (_, i) => {
        const a = (Math.PI / 4) * i + Math.PI / 8;
        const x = Math.cos(a) * s,
          y = Math.sin(a) * s;
        return p(x, y, z);
      });
    parts += poly(oct(30, zt - 11), `url(#${id}sl)`, "#07101733", 1);
    parts += poly(oct(30, zt), `url(#${id}st)`, "#ffffff88", 1.2);
    parts += poly(oct(13, zt + 0.4), shade(stem, -0.2), "#ffffff30", 0.7, 'fill-opacity=".8"');
  } else if (shape === 1 || shape === 2) {
    parts += prism(30, 114, zt, "st", "sl", "sr", 1, false);
    // Boxed rail walls around the cross.
    const wall = shape === 2 ? 38 : 31;
    const rails = [
      [p(-wall, wall, zt), p(wall, wall, zt), p(wall, wall, 131), p(-wall, wall, 131)],
      [p(wall, -wall, zt), p(wall, wall, zt), p(wall, wall, 131), p(wall, -wall, 131)],
    ];
    for (const r of rails) parts += poly(r, `url(#${id}sl)`, "#07101733", 0.9);
    parts += poly([p(-28, -28, zt), p(28, -28, zt), p(28, 28, zt), p(-28, 28, zt)], `url(#${id}st)`, "#ffffff66", 1);
    parts += poly([p(-9, -21, zt), p(9, -21, zt), p(9, 21, zt), p(-9, 21, zt)], shade(stem, -0.25), "none", 0, 'fill-opacity=".75"');
    parts += poly([p(-21, -9, zt), p(21, -9, zt), p(21, 9, zt), p(-21, 9, zt)], shade(stem, -0.25), "none", 0, 'fill-opacity=".75"');
  } else {
    // Classic MX cross stem with visible side walls.
    parts += prism(29, 114, zt, "st", "sl", "sr", 1, false);
    const cross = (s, k, z) => [
      [-k, -s],
      [k, -s],
      [k, -k],
      [s, -k],
      [s, k],
      [k, k],
      [k, s],
      [-k, s],
      [-k, k],
      [-s, k],
      [-s, -k],
      [-k, -k],
    ].map(([x, y]) => p(x, y, z));
    parts += poly(cross(29, 9, zt - 2), shade(stem, -0.22), "#07101740", 0.8);
    parts += poly(cross(28, 8.5, zt), `url(#${id}st)`, "#ffffff80", 1);
    parts += poly(cross(10, 3.5, zt + 0.2), shade(stem, 0.22), "#ffffff40", 0.5, 'fill-opacity=".5"');
  }
  parts += "</g>";

  // Glossy reflection on the clear cover.
  parts += `<path d="M92 137 L205 82 L252 106" fill="none" stroke="#ffffff" stroke-opacity=".42" stroke-width="2.2" stroke-linecap="round"/>`;
  parts += `<path d="M126 171 L238 116" fill="none" stroke="#ffffff" stroke-opacity=".16" stroke-width="8" stroke-linecap="round"/>`;

  const view = hero ? "0 8 440 330" : "0 0 440 360";
  return `<svg class="switch-art ${mode}" aria-hidden="true" viewBox="${view}" data-shape="${shape}" style="--tint:${stem}"><defs>${defs}</defs>${parts}</svg>`;
}
