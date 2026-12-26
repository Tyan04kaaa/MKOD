import { copyFile, mkdir, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { keyboardMesh } from "../ui/geometry.js";
import { join } from "node:path";
import { switches } from "../ui/switches.js";
import { encodeGLB, modelFileName } from "../ui/glb.js";

const directory = process.argv[2] || "build/MKOD-3D";
const files = new Set();
for (const sw of switches) {
  const path = join(directory, sw.brand, modelFileName(sw));
  if (files.has(path.toLowerCase())) throw Error("Duplicate model file " + path);
  files.add(path.toLowerCase());
  await mkdir(join(directory, sw.brand), { recursive: true });
  await writeFile(path, encodeGLB(sw));
}
await copyFile(new URL("../docs/references.md", import.meta.url), join(directory, "references.md"));
console.log("Exported", files.size, "models to", directory);

// Use the same Rust catalogue as the editor. A switch-only export is still
// available from a source checkout before the WebAssembly build.
const wasm = new URL("../dist/mkod_bg.wasm", import.meta.url);
if (existsSync(wasm)) {
  const { default: init, catalog } = await import("../dist/mkod.js");
  await init({ module_or_path: await readFile(wasm) });
  const boards = JSON.parse(catalog());
  const folder = join(directory, "Keyboards");
  await mkdir(folder, { recursive: true });
  for (const state of boards) {
    const parts = keyboardMesh(state);
    const keys = new Set(parts.filter((p) => p.name === "Double shot").map((p) => p.group));
    if (keys.size !== state.keys.length) throw Error(state.board.name + " missing keycap");
    for (const part of parts) {
      if (
        !part.vertices.every(Number.isFinite) ||
        !part.indices.length ||
        part.indices.some((i) => i >= 65535 || i * 6 >= part.vertices.length)
      )
        throw Error("Invalid board mesh " + part.name);
    }
    const name = state.board.name;
    const glb = encodeGLB({ id: name }, parts);
    await writeFile(join(folder, "MKOD-" + name.replaceAll(" ", "-") + ".glb"), glb);
  }
  console.log("Exported", boards.length, "keyboard models to", folder);
}
