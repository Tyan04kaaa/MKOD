import { keyboardMesh, boardLayout, positions } from "./geometry.js?v=53f4a74d9844";
import { encodeGLB } from "./glb.js?v=53f4a74d9844";
import { drawModel } from "./art.js?v=53f4a74d9844";

// Redraw only on interaction. Project the legends from the same camera as
// the mesh so the downloaded model remains independent of UI language.
export function showBoard(state, selection, dialog, label, lighting) {
  const parts = keyboardMesh(state, selection, lighting),
    { caps, pad } = boardLayout(state);
  const view = { board: parts, yaw: -0.21, pitch: 1, zoom: 1, split: 0 };
  dialog(
    state.board.name,
    `
    <canvas id="board3d" tabindex="0" width="1440" height="${pad ? 880 : 670}" aria-label="Трёхмерная модель. Поворот мышью или стрелками."></canvas>
    <div class="dialog-buttons">
      <button id="plan">Сверху</button><button id="angle">Под углом</button>
      <button id="glbBoard" class="primary">Скачать GLB</button>
    </div>
    <p class="tool-note">Потяните модель, чтобы повернуть. Размеры корпуса приблизительные.</p>`,
  );
  const canvas = document.querySelector("#board3d");
  const ctx = canvas.getContext("2d");
  let queued = false;
  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!canvas.isConnected) return;
      drawModel(canvas, view);
      const c = Math.cos(view.yaw),
        s = Math.sin(view.yaw),
        p = Math.sin(view.pitch),
        q = Math.cos(view.pitch),
        k = view.scale;
      if (p < 0.4) return;
      for (const [i, { key, x, z, h, w }] of caps.entries()) {
        ctx.save();
        ctx.setTransform(
          c * k,
          p * s * k,
          -s * k,
          p * c * k,
          canvas.width / 2 + (x * c - z * s) * k,
          canvas.height / 2 + (p * (x * s + z * c) - (h - 9) * q) * k,
        );
        ctx.font = "600 3.9px Inter, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = !lighting && selection.has(i) ? "#092922" : "#f4f6f8";
        ctx.fillText(key.original === 44 ? "━━━━" : label(key.original), 0, 0, w - 5);
        ctx.restore();
      }
    });
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    const { yaw, pitch } = view;
    canvas.onpointermove = (m) => {
      view.yaw = yaw + (m.clientX - e.clientX) * 0.008;
      view.pitch = Math.max(-1.57, Math.min(Math.PI / 2, pitch + (m.clientY - e.clientY) * 0.009));
      draw();
    };
  };
  canvas.onlostpointercapture = () => (canvas.onpointermove = null);
  canvas.onkeydown = (e) => {
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    view.yaw += (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0) * 0.13;
    view.pitch = Math.max(
      -1.57,
      Math.min(
        Math.PI / 2,
        view.pitch + (e.key === "ArrowUp" ? 0.12 : e.key === "ArrowDown" ? -0.12 : 0),
      ),
    );
    draw();
  };
  document.querySelector("#plan").onclick = () => {
    view.yaw = 0;
    view.pitch = Math.PI / 2;
    draw();
  };
  document.querySelector("#angle").onclick = () => {
    view.yaw = -0.21;
    view.pitch = 1;
    draw();
  };
  document.querySelector("#glbBoard").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([encodeGLB({ id: state.board.name }, parts)], { type: "model/gltf-binary" }),
    );
    a.download = "MKOD-" + state.board.name.replaceAll(" ", "-") + ".glb";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  draw();
}

// The hit areas are projected from the same camera as the mesh. Two cached
// render passes keep selection and live monitoring independent of GPU speed.
let baked;
export function layoutScene(state, root) {
  const canvas = document.querySelector("#boardScene");
  const enabled = state.board.productId === 0x3009;
  canvas.hidden = !enabled;
  canvas.parentElement.classList.toggle("scene", enabled);
  if (!enabled) return;
  const { width, depth, caps } = boardLayout(state);
  const scale = 6,
    pitch = 1.255,
    z = Math.sin(pitch),
    y = Math.cos(pitch);
  const W = Math.ceil((width + 10) * scale),
    H = Math.ceil(((depth + 10) * z + 9) * scale);
  if (!baked) {
    const mesh = keyboardMesh(state);
    const render = (parts) => {
      const frame = document.createElement("canvas");
      frame.width = W;
      frame.height = H;
      drawModel(frame, { board: parts, yaw: 0, pitch, zoom: 1, split: 0, fixedScale: scale }, true);
      return frame;
    };
    baked = {
      base: render(mesh),
      green: render(mesh.map((p) => (p.name === "Double shot" ? { ...p, color: "#57efbb" } : p))),
      key: null,
    };
  }
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  root.style.aspectRatio = W + "/" + H;
  canvas.dataset.render = baked.base.dataset.render;
  baked.areas = caps.map(({ x, z: depth, h, key }, i) => {
    const button = root.children[i],
      top = H / 2 + scale * ((depth - 0.35 - 9.525) * z - (h - 9) * y),
      left = W / 2 + scale * (x - (key.width * 19.05) / 8),
      w = ((key.width * 19.05) / 4) * scale,
      height = scale * z * 19.05;
    Object.assign(button.style, {
      left: (left * 100) / W + "%",
      top: (top * 100) / H + "%",
      width: (w * 100) / W + "%",
      height: (height * 100) / H + "%",
    });
    return [Math.round(left), Math.round(top), Math.round(w), Math.round(height)];
  });
  baked.key = null;
}
export function renderScene(state, tab, selection) {
  if (state.board.productId !== 0x3009 || !baked) return;
  const selected = ["travel", "custom", "advanced"].includes(tab) ? [...selection] : [];
  const key = selected.join(".");
  if (key === baked.key) return;
  baked.key = key;
  const canvas = document.querySelector("#boardScene"),
    ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(baked.base, 0, 0);
  for (const i of selected) {
    const r = baked.areas[i];
    if (r) ctx.drawImage(baked.green, ...r, ...r);
  }
}

export { positions };
export function diodeMarkup(state, key) {
  return positions(state, key)
    .map(({ idx, fraction, span, number }) =>
      (state.double_led ? ["upper", "lower"] : ["upper"])
        .map(
          (bank) =>
            `<i class="diode" data-bank="${bank}" data-led="${idx}" data-space="${number || ""}" style="width:${span * 100}%;left:${(fraction - span / 2) * 100}%"></i>`,
        )
        .join(""),
    )
    .join("");
}
export function stripMarkup(state, targets) {
  const ring = state.board.productId === 0x3009 && targets.length === 38;
  const button = (i) => `<button data-pixel="${i}" aria-label="Диод ${i + 1}"></button>`;
  if (!ring) return `<div id="stripLeds">${targets.map((t) => button(t.idx)).join("")}</div>`;
  const side = (edge, start, count, step = 1) =>
    `<div class="${edge}">${Array.from({ length: count }, (_, n) => button((start + step * n) % 38)).join("")}</div>`;
  return `<div id="stripLeds" class="ring">
      ${side("north", 27, 13)}${side("east", 2, 5)}${side("south", 20, 14, -1)}${side("west", 26, 6, -1)}
      <div class="strip-center"><b>SU66 Max</b><span>38 диодов по периметру</span></div></div>`;
}
