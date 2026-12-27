import { switchMesh } from "./geometry.js?v=53f4a74d9844";
import { switches, fallback } from "./switches.js?v=53f4a74d9844";

// One drawing context for the whole hub. Each card retains a single frame.
// No animation loop runs while the viewer is at rest.
let gl, program, buffer, indices, uniforms;
const target = () => document.createElement("canvas");
const vertex = `#version 300 es
layout(location=0) in vec3 xyz;
layout(location=1) in vec3 norm;
uniform vec4 angles;
uniform vec4 offset;
uniform vec2 scale;
out vec3 vN;
out vec3 local;
out vec3 eye;
vec3 rotateView(vec3 p) {
  vec2 xz=vec2(p.x*angles.x-p.z*angles.y,p.x*angles.y+p.z*angles.x);
  return vec3(xz.x,p.y*angles.z-xz.y*angles.w,p.y*angles.w+xz.y*angles.z);
}
void main() {
  vN=rotateView(norm);
  local=xyz;
  vec3 p=xyz;
  p.y=p.y*offset.x+offset.y;
  eye=rotateView(p);
  gl_Position=vec4(eye.xy*scale,-eye.z/(offset.w>0.?512.:48.),1.);
}`;
const fragment = `#version 300 es
precision highp float;
in vec3 vN;
in vec3 local;
in vec3 eye;
uniform vec4 pigment;
uniform vec4 offset;
uniform float metal;
out vec4 color;
float lamp(vec3 r,vec3 v,float n){
  return pow(max(dot(r,normalize(v)),0.),n);
}
void main(){
  vec3 N=normalize(vN);
  if(N.z<0.)N=-N;
  vec3 V=normalize(vec3(-eye.xy*.017,1.));
  vec3 R=reflect(-V,N);
  float f=pow(1.-abs(dot(N,V)),3.);
  float glass=1.-pigment.a;
  float top=dot(N,normalize(vec3(-.53,.78,.46)));
  float key=.55+.53*max(0.,top)+.16*max(N.y,0.)+.075*N.x;
  float shadow=.76+.24*smoothstep(.3,4.2,local.y);
  shadow*=1.-.23*exp(-abs(local.y-4.65)*1.9);
  shadow*=1.-.17*exp(-abs(local.y-9.5)*1.6)*exp(-length(local.xz)*.16);
  if(offset.z>0.) shadow*=.63+.37*smoothstep(offset.z+.2,offset.z+3.1,local.y);
  vec3 hue=pigment.rgb;
  float spec=lamp(R,vec3(-.38,.9,.04),20.)+.78*lamp(R,vec3(.74,.45,-.62),32.);
  float strip=smoothstep(.93,.99,abs(R.x+.13*R.y))*.42+smoothstep(.975,.993,abs(R.y+.17*R.x))*.51;
  float reflection=spec+strip;
  vec3 base=hue*key*shadow;
  base+=vec3(.81,.93,1.)*(.026+.07*max(-N.x,0.)+f*.24+reflection*(.16+glass*.66));
  float steel=.19+.92*lamp(R,vec3(-.25,.78,.24),3.)+.55*abs(R.y)+strip;
  base=mix(base,hue*steel+vec3(reflection*.52),metal);
  if(offset.w>0.){
    // Studio softbox with a dark side wall. Preserve neutral black anodising.
    vec3 lampDir=normalize(vec3(-.36,.82,.49));
    float diffuse=.49+.53*max(dot(N,lampDir),0.)+.19*max(N.z,0.);
    float gloss=.035*lamp(R,vec3(-.3,.8,.7),8.)+.15*lamp(R,vec3(-.2,.9,-.3),19.);
    base=hue*diffuse*(.79+.21*smoothstep(9.,18.,local.y)) + vec3(.88,.93,1.)*(gloss+.082*f);
  }
  color=vec4(base,min(1.,pigment.a+glass*(.38*f+.25*reflection)));
}`;
function init() {
  try {
    gl = target().getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) return;
    program = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    buffer = gl.createBuffer();
    indices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12);
    }
    uniforms = Object.fromEntries(
      ["angles", "scale", "offset", "pigment", "metal"].map((s) => [
        s,
        gl.getUniformLocation(program, s),
      ]),
    );
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.canvas.addEventListener("webglcontextlost", () => {
      gl = null;
    });
  } catch (error) {
    console.warn("MKOD 3D", error.message);
    gl = null;
  }
}
const rgb = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
function placement(part, v) {
  if (v.board) return [1, -9, 0];
  const travel = (v.sw.travel / 1000) * v.press * (1 - v.split);
  const lift = v.split;
  const group = part.group;
  const delta =
    group === "Base"
      ? -5.5 * lift
      : group === "Cap"
        ? 3.78 * lift
        : group === "Coil"
          ? -5.5 * lift
          : group === "Magnet"
            ? 6.95 * lift - travel
            : 9.1 * lift - travel;
  const stretch = group === "Coil" ? 1 + (0.15 * lift - travel / 6.85) : 1;
  const recess = part.name === "Slider" ? part.recess : 0;
  return [stretch, delta - 5.44 - 2.0 * lift - (stretch - 1) * 1.21, recess];
}
function renderGPU(parts, view, ctx, W, H, scale, rotation) {
  const { canvas } = gl;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  gl.viewport(0, 0, W, H);
  gl.depthMask(true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.uniform4fv(uniforms.angles, rotation);
  gl.uniform2f(uniforms.scale, (scale * 2) / W, (scale * 2) / H);
  // Sort translucent components behind the nearest wall. Render the internal
  // assembly before the cover to keep the spring and slider visible.
  const ordered = parts.slice().sort((a, b) => b.opacity - a.opacity);
  for (const p of ordered) {
    gl.bufferData(gl.ARRAY_BUFFER, p.vertices, gl.STREAM_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.indices, gl.STREAM_DRAW);
    gl.uniform4f(uniforms.offset, ...placement(p, view), view.board ? 1 : 0);
    gl.uniform4f(uniforms.pigment, ...p.rgb, p.opacity);
    gl.uniform1f(uniforms.metal, p.metal);
    if (p.opacity < 1) {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
    } else gl.disable(gl.CULL_FACE);
    gl.drawElements(gl.TRIANGLES, p.indices.length, gl.UNSIGNED_SHORT, 0);
  }
  ctx.drawImage(canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
}

// A per-pixel depth buffer keeps thin walls visible even if a single triangle
// passes both behind and in front of the lens. No WebGL or GPU is required.
function renderCPU(parts, view, ctx, W, H, scale, [ca, sa, cb, sb]) {
  const output = ctx.createImageData(W, H),
    pixels = output.data;
  const depth = new Float32Array(W * H).fill(-Infinity);
  for (const p of parts.slice().sort((a, b) => b.opacity - a.opacity)) {
    const [factor, dy, recess] = placement(p, view),
      v = p.vertices,
      I = p.indices;
    const pts = [];
    for (let i = 0; i < v.length; i += 6) {
      const x = v[i] * ca - v[i + 2] * sa,
        z = v[i] * sa + v[i + 2] * ca,
        y = v[i + 1] * factor + dy;
      const nx = v[i + 3] * ca - v[i + 5] * sa,
        nz = v[i + 3] * sa + v[i + 5] * ca;
      const ny = v[i + 4] * cb - nz * sb;
      const light =
        0.59 + 0.54 * Math.max(0, -nx * 0.54 + ny * 0.75 + (v[i + 4] * sb + nz * cb) * 0.47);
      const shade = recess && v[i + 1] < recess + 0.6 ? 0.64 : 1;
      pts.push([
        W / 2 + x * scale,
        H / 2 - (y * cb - z * sb) * scale,
        y * sb + z * cb,
        light * shade,
      ]);
    }
    const alpha = p.opacity;
    for (let i = 0; i < I.length; i += 3) {
      const a = pts[I[i]],
        b = pts[I[i + 1]],
        c = pts[I[i + 2]];
      const bx = b[0] - a[0],
        by = b[1] - a[1],
        cx = c[0] - a[0],
        cy = c[1] - a[1];
      const area = bx * cy - by * cx;
      if (area >= 0) continue;
      const left = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5));
      const right = Math.min(W - 1, Math.floor(Math.max(a[0], b[0], c[0]) - 0.5));
      const top = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5));
      const bottom = Math.min(H - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5));
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const dx = x + 0.5 - a[0],
            dy = y + 0.5 - a[1];
          const u = (dx * cy - dy * cx) / area,
            w = (dy * bx - dx * by) / area;
          if (u < 0 || w < 0 || u + w > 1) continue;
          const k = y * W + x;
          const z = a[2] + u * (b[2] - a[2]) + w * (c[2] - a[2]);
          if (z <= depth[k]) continue;
          depth[k] = z;
          const prev = (pixels[k * 4 + 3] / 255) * (1 - alpha);
          const shade = 245 * (a[3] + u * (b[3] - a[3]) + w * (c[3] - a[3]));
          for (let channel = 0; channel < 3; channel++) {
            const at = 4 * k + channel;
            const value = Math.min(255, p.rgb[channel] * shade + 10);
            pixels[at] = (value * alpha + pixels[at] * prev) / (prev + alpha);
          }
          pixels[k * 4 + 3] = (prev + alpha) * 255;
        }
      }
    }
  }
  ctx.putImageData(output, 0, 0);
}
export function drawModel(canvas, view, compact = false) {
  if (gl === undefined) init();
  const ctx = canvas.getContext("2d");
  const { yaw, pitch, zoom, split, sw } = view;
  const rotation = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const W = canvas.width,
    H = canvas.height;
  let scale = zoom * Math.min(W / 23.2, H / (21.3 + split * 12.4));
  ctx.clearRect(0, 0, W, H);
  const mesh = (view.mesh ??= (view.board || switchMesh(sw, compact)).map((p) => ({
    ...p,
    vertices: Float32Array.from(p.vertices),
    indices: Uint16Array.from(p.indices),
    rgb: rgb(p.color),
  })));
  // Leave room for the flange and the two alignment legs, including when
  // the user rotates the zoomed top view past a corner of the housing.
  if (!compact) {
    const [ca, sa, cb, sb] = rotation;
    let right = 0,
      top = 0;
    for (const part of mesh) {
      const [stretch, delta] = placement(part, view);
      const v = part.vertices;
      for (let i = 0; i < v.length; i += 6) {
        right = Math.max(right, Math.abs(v[i] * ca - v[i + 2] * sa));
        top = Math.max(
          top,
          Math.abs((v[i + 1] * stretch + delta) * cb - (v[i] * sa + v[i + 2] * ca) * sb),
        );
      }
    }
    scale = Math.min(scale, (W * 0.48) / right, (H * 0.48) / top);
  }
  if (view.board) view.scale = scale = view.fixedScale || scale;
  if (gl) renderGPU(mesh, view, ctx, W, H, scale, rotation);
  else renderCPU(mesh, view, ctx, W, H, scale, rotation);
  canvas.dataset.render = gl ? "webgl2" : "software";
}

const models = new Map([...switches, fallback].map((sw) => [sw.id || "", sw]));
const thumbnails = new Map();
const pending = new Set();
let task = 0;
function drainQueue() {
  task = 0;
  const deadline = performance.now() + 9;
  for (const card of pending) {
    pending.delete(card);
    if (card.isConnected) card.render();
    if (performance.now() >= deadline) break;
  }
  if (pending.size) task = requestAnimationFrame(drainQueue);
}
const observer = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) {
        pending.add(target);
        if (!task) task = requestAnimationFrame(drainQueue);
      } else pending.delete(target);
    }
  },
  { rootMargin: "100px" },
);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
class ModelElement extends HTMLElement {
  connectedCallback() {
    const mode = this.dataset.mode;
    this.small = mode === "tile" || mode === "detail";
    this.hero = mode === "hero";
    this.canvas = target();
    this.canvas.width = this.small ? 270 : this.hero ? 980 : 740;
    this.canvas.height = this.hero ? 1190 : this.small ? 248 : 610;
    this.replaceChildren(this.canvas);
    this.reset();
    if (mode === "tile") observer.observe(this);
    else this.render();
    if (!this.small) this.orbit();
  }
  disconnectedCallback() {
    observer.unobserve(this);
    pending.delete(this);
    cancelAnimationFrame(this.frame);
    this.view = null;
  }
  reset() {
    this.view = {
      sw: models.get(this.dataset.model) || fallback,
      yaw: 0.57,
      pitch: this.hero ? 0.47 : 0.59,
      press: Number(this.dataset.press) || 0,
      zoom: 1,
      split: this.hero ? 1 : 0,
    };
  }
  update(props) {
    Object.assign(this.view, props);
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      if (this.isConnected) this.render();
    });
  }
  render() {
    const id = this.dataset.model;
    if (this.dataset.mode === "tile") {
      observer.unobserve(this);
      if (thumbnails.has(id)) {
        this.canvas.getContext("2d").drawImage(thumbnails.get(id), 0, 0);
        this.canvas.dataset.render = "cache";
      } else {
        drawModel(this.canvas, this.view, true);
        const copy = target();
        copy.width = this.canvas.width;
        copy.height = this.canvas.height;
        copy.getContext("2d").drawImage(this.canvas, 0, 0);
        thumbnails.set(id, copy);
      }
      this.view.mesh = null;
    } else drawModel(this.canvas, this.view, this.small);
  }
  orbit() {
    this.tabIndex = 0;
    this.title = "Перетаскивайте для вращения. Дважды щёлкните для сброса.";
    this.setAttribute("role", "img");
    this.setAttribute(
      "aria-label",
      this.view.sw.name + ". Вращение мышью или стрелками. Двойной щелчок сбрасывает ракурс.",
    );
    let drag = null;
    this.onpointerdown = (e) => {
      if (e.button !== 0) return;
      this.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, yaw: this.view.yaw, pitch: this.view.pitch };
    };
    this.onpointermove = (e) => {
      if (!drag || !this.hasPointerCapture(e.pointerId)) return;
      this.update({
        yaw: drag.yaw - (e.clientX - drag.x) * 0.014,
        pitch: clamp(drag.pitch + (e.clientY - drag.y) * 0.013, -1.56, 1.56),
      });
    };
    this.onlostpointercapture = () => {
      drag = null;
    };
    this.ondblclick = () => this.update({ yaw: 0.57, pitch: this.hero ? 0.47 : 0.59, zoom: 1 });
    this.onkeydown = (e) => {
      if (!e.key.startsWith("Arrow") && e.key !== "Home") return;
      e.preventDefault();
      if (e.key === "Home") return this.ondblclick();
      const dir = ["ArrowUp", "ArrowLeft"].includes(e.key) ? 1 : -1;
      if (e.key === "ArrowUp" || e.key === "ArrowDown")
        this.update({ pitch: clamp(this.view.pitch + dir * 0.16, -1.56, 1.56) });
      else this.update({ yaw: this.view.yaw + dir * 0.17 });
    };
  }
}
customElements.define("mkod-model", ModelElement);
export function switchArt(sw, mode = "tile", press = 0) {
  const id = (sw.id || "").replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return `<mkod-model class="switch-art ${mode}" data-model="${id}" data-mode="${mode}" data-press="${Number(press)}"></mkod-model>`;
}
