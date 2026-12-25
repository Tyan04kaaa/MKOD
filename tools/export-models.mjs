import { copyFile, mkdir, writeFile } from "node:fs/promises";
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
