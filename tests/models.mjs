// Run against the revisioned modules used by the browser after build-web.sh.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { switches } from "../dist/switches.js";
import { switchMesh } from "../dist/geometry.js";
import { encodeGLB, modelFileName } from "../dist/glb.js";

// Shoot horizontal rays from the centre at mid-stem height. This tests actual
// triangulated wall coverage, including the thumbnail version of the mesh.
function wall(guard, angle) {
  const dx = Math.cos(angle),
    dz = Math.sin(angle);
  const { indices: I, vertices: V } = guard;
  const coord = (i, j) => V[6 * I[i] + j];
  const height = coord(0, 1) + 1.65;
  for (let k = 0; k < I.length; k += 3) {
    const edge = [];
    for (let i = 0; i < 3; i++) {
      const a = k + i,
        b = k + ((i + 1) % 3);
      const y = coord(a, 1),
        q = coord(b, 1);
      if (y > height === q > height) continue;
      const t = (height - y) / (q - y);
      const get = (j) => coord(a, j) * (1 - t) + coord(b, j) * t;
      edge.push([get(0), get(2)]);
    }
    if (edge.length !== 2) continue;
    const [[x, z], [u, v]] = edge;
    const f = dx * z - dz * x,
      g = dx * v - dz * u;
    if (f * g <= 0 && dx * (x + u) + dz * (z + v) > 0) return true;
  }
  return false;
}
const anchors = {
  "Wukong HE": "box",
  "Magnetic Jade Gaming": "wings",
  "Magnetic Jade Sapphire": "cross",
  "Magnetic Jade Ultra": "ring",
  "Magnetic Jade Delta": "triangle",
  "Magnetic Green Dragon": "wings",
  "HiFi Snow": "notch",
  "Dragon Lord": "arc",
  "Babao L": "oct",
  "Starry Pupil": "ring",
};
const unique = new Set(),
  files = new Set();
for (const sw of switches) {
  if (Object.hasOwn(anchors, sw.name)) assert.equal(sw.guide, anchors[sw.name], sw.id);
  assert.equal(new URL(sw.reference).protocol, "https:");
  assert(["model", "series"].includes(sw.evidence));
  for (const compact of [false, true]) {
    const mesh = switchMesh(sw, compact);
    for (const p of mesh) {
      assert(p.vertices.every(Number.isFinite), sw.id);
      assert(p.indices.length > 0 && p.indices.length % 3 === 0);
      assert(p.indices.every((i) => i * 6 < p.vertices.length && i >= 0 && i < 65535));
    }
    const guard = mesh.find((p) => p.name === "Dust guard");
    assert.equal(!!guard, sw.guide !== "cross", sw.id);
    if (!guard) continue;
    const split = ["wings", "arc", "notch"].includes(sw.guide);
    for (let j = 0; j < 16; j++) {
      const isGap = split && Math.abs((j % 8) - 4) <= (sw.shell === "orchid" ? 1 : 0);
      assert.equal(wall(guard, (Math.PI * j) / 8 + 0.001), !isGap, sw.id + " direction " + j);
    }
  }
  const data = Buffer.from(encodeGLB(sw));
  assert.equal(data.toString("ascii", 0, 4), "glTF");
  assert.equal(data.readUInt32LE(4), 2);
  assert.equal(data.readUInt32LE(8), data.length);
  const n = data.readUInt32LE(12);
  const doc = JSON.parse(data.toString("utf8", 20, 20 + n));
  assert.equal(doc.extras.model, sw.id);
  assert.equal(doc.buffers[0].byteLength, data.length - n - 28);
  assert.deepEqual(doc.nodes.map((x) => x.name).sort(), ["Base", "Cap", "Coil", "Magnet", "Stem"]);
  unique.add(
    createHash("sha256")
      .update(data.subarray(n + 28))
      .update(JSON.stringify(doc.materials))
      .digest("hex"),
  );
  files.add(modelFileName(sw).toLowerCase());
}
assert.equal(unique.size, switches.length);
assert.equal(files.size, switches.length);
console.log("Verified stem walls, meshes and GLB exports for", unique.size, "switches.");
