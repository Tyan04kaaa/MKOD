// Run after tools/build-web.sh. Exercise bridge.js, real WASM and mocked WebHID.
// Neither a browser nor permission to access physical HID devices is needed.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

globalThis.location = new URL("https://example.org/MKOD/");
globalThis.fetch = async (url) => {
  assert.equal(url.protocol, "file:");
  assert.equal(url.pathname.endsWith("/dist/mkod_bg.wasm"), true);
  return new Response(await readFile(url), { headers: { "Content-Type": "application/wasm" } });
};
const hid = new EventTarget();
Object.defineProperty(navigator, "hid", { value: hid });
const bridge = await import("../dist/bridge.js");
const catalog = await bridge.init(() => {
  throw Error("unexpected disconnect");
});
assert.equal(catalog.length, 2);

class FakeDevice extends EventTarget {
  constructor(model) {
    super();
    this.model = model;
    Object.assign(this, model.board);
    this.collections = [{ usagePage: 0xffb0, usage: 1 }];
    this.profile = 0;
    this.travel = new Map();
    this.commits = [];
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id, packet) {
    assert(this.opened);
    assert.equal(id, 0);
    assert.equal(packet.length, 64);
    const a = packet.slice();
    const view = new DataView(a.buffer);
    const [group, command, x, y] = packet;
    switch (group * 256 + command) {
      case 0x0102:
        a[2] = 1;
        view.setUint32(4, this.boardId);
        break;
      case 0x0101:
        a[2] = 1;
        a[3] = 3;
        break;
      case 0x0203:
        if (x === 2) this.profile = y;
        a[3] = x === 0 ? 4 : x === 1 ? this.profile : y;
        break;
      case 0x0205:
        break;
      case 0x020c:
        a[3] = 1;
        break;
      case 0x0208:
        a[3] = 1;
        a[5] = 20;
        break;
      case 0x0305:
        for (const key of this.model.keys) if (key.row === x) a[3 + 2 * key.col] = 1;
        break;
      case 0x0301:
        for (const key of this.model.keys)
          if (key.row === y) view.setUint16(4 + key.col * 2, key.code, true);
        break;
      case 0x0401:
        if (this.travel.has(x * 32 + y)) a.set(this.travel.get(x * 32 + y), 4);
        else
          for (const [i, n] of [
            [5, 1500],
            [7, 1500],
            [9, 250],
            [11, 150],
            [13, 150],
            [23, 3500],
          ])
            view.setUint16(i, n, true);
        break;
      case 0x0402:
        this.travel.set(x * 32 + y, a.slice(4));
        break;
      case 0x0403:
        if (y === 2) view.setUint16(8, 1150, true);
        break;
      case 0x0501:
        if (y === 0) a.set([3, 0, 35, 25, 0, 3], 4);
        break;
      case 0x0202:
        this.commits.push(x);
        break;
      default:
        throw Error("Unexpected HID request");
    }
    const report = new Event("inputreport");
    report.reportId = 0;
    report.data = view;
    queueMicrotask(() => this.dispatchEvent(report));
  }
}

for (const config of catalog) {
  const device = new FakeDevice(config);
  hid.requestDevice = async ({ filters }) => {
    assert(
      filters.some(
        (f) =>
          f.vendorId === device.vendorId &&
          f.productId === device.productId &&
          f.usagePage === 0xffb0 &&
          f.usage === 1,
      ),
    );
    return [device];
  };
  const result = await bridge.connect();
  assert.equal(result.board.name, config.board.name);
  const w = result.keys.findIndex((k) => k.original === 26);
  const values = await bridge.run({ op: "depth" });
  assert.equal(values[w], 1150);
  assert.deepEqual(device.commits, []);
  const { row, col, travel, code } = result.keys[w];
  const state = await bridge.run({
    op: "apply",
    profile: 0,
    keys: [{ row, col, travel: { ...travel, press: 1321, release: 1321 }, code }],
  });
  assert.deepEqual(device.commits, [2]);
  assert.equal(state.keys[w].travel.press, 1321);
  const other = await bridge.run({ op: "switch", profile: 2 });
  assert.equal(other.profile, 2);
  await bridge.disconnect();
  assert.equal(device.opened, false);
  console.log("WebHID simulation passed for", result.board.name);
}
