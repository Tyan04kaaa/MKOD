// Run after tools/build-web.sh. Exercise bridge.js, real WASM and mocked WebHID.
// Neither a browser nor permission to access physical HID devices is needed.
import assert from "node:assert/strict";
import { installHid } from "./hid-fixture.mjs";
import { readFile } from "node:fs/promises";
import { switches, styles, presetTravel, profileFor } from "../dist/switches.js";

assert.equal(new Set(switches.map((s) => s.id)).size, 80);
assert.equal(new Set(switches.map((s) => s.brand)).size, 18);
const catalogTravel = Object.fromEntries(switches.map((s) => [s.id, s.travel]));
assert.equal(catalogTravel["Everglide / Wukong HE"], 3400);
assert.equal(catalogTravel["Everglide / Siren"], 3400);
assert.equal(catalogTravel["Gateron / Magnetic Jade"], 3500);
assert.equal(catalogTravel["TTC / King (KOM)"], 3500);
assert.equal(catalogTravel["TTC / RGB King"], 3400);
assert.equal(catalogTravel["Unionwell / Polar Pro+"], 3500);
assert.equal(catalogTravel["Outemu / Chixiao"], 3500);
assert.equal(catalogTravel["HUANO / Starry Pupil"], 3550);
assert.ok(switches.every((s) => s.travel % 10 === 0 && s.travel >= 3200 && s.travel <= 4000));
const axes = switches.flatMap((sw) => (sw.axis ? [sw.axis] : []));
assert.equal(new Set(axes).size, axes.length);
for (const sw of switches) {
  for (const i of styles.keys()) {
    const travel = presetTravel(profileFor(sw, i), 3390, 10);
    assert.equal(travel.press % 10, 0);
    assert.ok(travel.press >= travel.top && travel.first <= 3390 - travel.bottom);
    assert.equal(travel.mode, Number(styles[i].rt));
  }
}
assert.throws(() => presetTravel({ ...styles[1], press: 3500 }, 3390, 1));

globalThis.location = new URL("https://example.org/MKOD/");
globalThis.fetch = async (url) => {
  assert.equal(url.protocol, "file:");
  assert.equal(url.pathname.endsWith("/dist/mkod_bg.wasm"), true);
  return new Response(await readFile(url), { headers: { "Content-Type": "application/wasm" } });
};
const hid = installHid();
const bridge = await import("../dist/bridge.js");
const catalog = await bridge.init(() => {
  throw Error("unexpected disconnect");
});
assert.equal(catalog.length, 3);

for (const config of catalog.slice(0, 2)) {
  const device = hid.create(config);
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
  assert.deepEqual(other.rates, [8000, 4000, 2000, 1000, 500, 250]);
  await assert.rejects(bridge.run({ op: "rate", hz: 375 }));
  assert.deepEqual(await bridge.run({ op: "rate", hz: 2000 }), { ack: true, reconnect: true });
  assert.deepEqual(device.rateWrites, [2]);
  await bridge.disconnect();
  assert.equal((await bridge.connect()).hz, 2000);
  await bridge.disconnect();
  assert.equal(device.opened, false);
  console.log("WebHID simulation passed for", result.board.name);
}

for (const [usagePage, usage] of [
  [0xff12, 2],
  [0xff11, 1],
]) {
  const device = hid.create(catalog[2], { collections: [{ usagePage, usage }] });
  hid.requestDevice = async ({ filters }) => {
    assert(
      filters.some(
        (f) =>
          f.vendorId === 0x8089 &&
          f.productId === 9 &&
          f.usagePage === usagePage &&
          f.usage === usage,
      ),
    );
    return [device];
  };
  const sayo = await bridge.connect();
  assert.equal(sayo.board.name, "SayoDevice O3C");
  assert.equal(sayo.keys.length, 3);
  assert.deepEqual(sayo.rates, []);
  assert.equal(sayo.capabilities.actuation, false);
  assert.deepEqual(await bridge.run({ op: "depth" }), [0, 1250, 0]);
  if (usagePage === 0xff12)
    assert.deepEqual(device.depthHeader, [0x22, 0x12, 0x3c, 0x13, 5, 0, 0x15, 1]);
  await assert.rejects(bridge.run({ op: "rate", hz: 4000 }));
  const apply = (code) =>
    bridge.run({
      op: "apply",
      profile: 0,
      keys: [{ row: 0, col: 0, code, travel: sayo.keys[0].travel }],
    });
  const initial = device.records[0].slice();
  assert.equal((await apply(4)).keys[0].code, 4);
  initial[21] = 4;
  assert.deepEqual(device.records[0], initial);
  assert.equal((await apply(225)).keys[0].code, 225);
  assert.deepEqual(device.commits, [13, 13]);
  device.ignoreWrite = true;
  await assert.rejects(apply(6));
  assert.deepEqual(device.commits, [13, 13]);
  device.corrupt = true;
  await assert.rejects(bridge.connect());
  device.corrupt = false;
  device.boardId = 10;
  await assert.rejects(bridge.connect(), /O3C/);
  device.boardId = 9;
  device.records[0][22] = 1;
  assert.equal((await bridge.connect()).keys[0].mappable, false);
  await assert.rejects(apply(5));
  await bridge.disconnect();
  console.log("SayoDevice O3C USB simulation passed on", usagePage.toString(16));
}

// Previously granted keyboards are discovered without a permission request.
// An unrelated manufacturer, usage or marketing name must not open a session.
const unrelated = hid.create(catalog[0], { vendorId: 0x1234 });
const wrongPage = hid.create(catalog[1], { collections: [{ usagePage: 1, usage: 6 }] });
const first = hid.create(catalog[1], { productName: "SU75 Ultra" });
const second = hid.create(catalog[1]);
hid.devices = [unrelated, wrongPage, first, second, first];
hid.requestDevice = () => {
  throw Error("unexpected picker");
};
const choices = await bridge.list();
assert.equal(choices.length, 2);
assert.notEqual(choices[0].id, choices[1].id);
hid.devices.reverse();
assert.deepEqual(
  (await bridge.list()).map((d) => d.id),
  choices.map((d) => d.id),
);
const verified = await bridge.connect(choices[0]);
assert.equal(verified.board.manufacturer, "Everglide");
assert.equal(verified.board.model, "SU75 Pro V2");
assert.equal(verified.keys.length, 81);
assert.equal(first.opened, true);
assert.equal(second.opened, undefined);
assert.equal(unrelated.opened, undefined);
assert.equal(wrongPage.opened, undefined);
assert.deepEqual(first.commits, []);
await bridge.disconnect();
hid.remove(0);
await assert.rejects(bridge.connect(choices[0]), /отключена/);
const impostor = hid.create(catalog[0], { boardId: 0x00300002 });
hid.devices = [impostor];
await assert.rejects(bridge.connect((await bridge.list())[0]), /ревизия/);
assert.deepEqual(impostor.commands, [0x0102]);
assert.equal(impostor.opened, false);
assert.equal(bridge.activeId, null);
console.log("Discovery passed for aliases, identical models, mismatched interfaces and board IDs");
