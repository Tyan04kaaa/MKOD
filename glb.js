import { switchMesh } from "./geometry.js?v=0adaa0d6bffb";

export function modelFileName(sw) {
  return (sw.brand + " " + sw.name).replace(/[^\p{L}\p{N}+.\-]+/gu, "-") + ".glb";
}

function linear(hex) {
  return hex
    .slice(1)
    .match(/../g)
    .map((pair) => {
      const v = parseInt(pair, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
}

// The same geometry and materials drive the viewer and the standalone files.
// Keep each moving component a separate, named object in glTF's Y-up space.
export function encodeGLB(sw, mesh = switchMesh(sw)) {
  const doc = {
    asset: { version: "2.0", generator: "MKOD" },
    scene: 0,
    scenes: [{ name: sw.id, nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    bufferViews: [],
    accessors: [],
    buffers: [],
    extras: {
      model: sw.id,
      reference: sw.reference,
      evidence: sw.evidence,
      dimensions: "Estimated for visualization",
      nominalTravelMm: sw.travel ? sw.travel / 1000 : undefined,
    },
  };
  const buffers = [],
    groups = new Map();
  let length = 0;
  function attribute(values, range = {}) {
    const index = values instanceof Uint16Array;
    const bufferView = doc.bufferViews.length;
    doc.bufferViews.push({
      buffer: 0,
      byteOffset: length,
      byteLength: values.byteLength,
      target: index ? 34963 : 34962,
    });
    buffers.push(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
    length = (length + values.byteLength + 3) & ~3;
    return (
      doc.accessors.push({
        bufferView,
        componentType: index ? 5123 : 5126,
        count: values.length / (index ? 1 : 3),
        type: index ? "SCALAR" : "VEC3",
        ...range,
      }) - 1
    );
  }
  for (const part of mesh) {
    const { group, name, vertices, indices, opacity, metal, color } = part;
    if (!groups.has(group)) {
      const mesh = doc.meshes.length;
      doc.meshes.push({ name: group, primitives: [] });
      groups.set(group, doc.meshes[mesh]);
      doc.scenes[0].nodes.push(doc.nodes.push({ name: group, mesh }) - 1);
    }
    const material =
      doc.materials.push({
        name,
        pbrMetallicRoughness: {
          baseColorFactor: [...linear(color), opacity],
          metallicFactor: metal,
          roughnessFactor: metal ? 0.27 : opacity === 1 ? 0.36 : 0.19,
        },
        alphaMode: opacity === 1 ? "OPAQUE" : "BLEND",
      }) - 1;
    if (vertices.length / 6 >= 65535) throw Error("Too many vertices in " + name);
    const xyz = new Float32Array(vertices.length / 2),
      normal = new Float32Array(xyz.length);
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < xyz.length; i++) {
      const axis = i % 3,
        src = i * 2 - axis;
      xyz[i] = vertices[src] / 1000;
      normal[i] = vertices[src + 3];
      min[axis] = Math.min(xyz[i], min[axis]);
      max[axis] = Math.max(xyz[i], max[axis]);
    }
    groups.get(group).primitives.push({
      material,
      attributes: { POSITION: attribute(xyz, { min, max }), NORMAL: attribute(normal) },
      indices: attribute(Uint16Array.from(indices)),
    });
  }
  doc.buffers.push({ byteLength: length });
  const json = new TextEncoder().encode(JSON.stringify(doc));
  const padded = (json.length + 3) & ~3;
  const bytes = new Uint8Array(28 + padded + length);
  const header = new DataView(bytes.buffer);
  const put = (offset, value) => header.setUint32(offset, value, true);
  put(0, 0x46546c67);
  put(4, 2);
  put(8, bytes.length);
  put(12, padded);
  put(16, 0x4e4f534a);
  bytes.fill(32, 20, 20 + padded);
  bytes.set(json, 20);
  put(20 + padded, length);
  put(24 + padded, 0x004e4942);
  buffers.forEach((block, i) => bytes.set(block, 28 + padded + doc.bufferViews[i].byteOffset));
  return bytes;
}
