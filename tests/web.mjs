// Run after tools/build-web.sh. Exercise bridge.js, real WASM and mocked WebHID.
// Neither a browser nor permission to access physical HID devices is needed.
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { recordSlot, slotFields, slotPlan } from "../dist/library.js";
import { installHid } from "./hid-fixture.mjs";
import { readFile } from "node:fs/promises";
import { switches, hubProfile, presetTravel } from "../dist/switches.js";

assert.equal(new Set(switches.map((s) => s.id)).size, 92);
assert.equal(new Set(switches.map((s) => s.brand)).size, 18);
assert.equal(switches.filter((s) => s.brand === "Wuque Studio").length, 14);
const catalogTravel = Object.fromEntries(switches.map((s) => [s.id, s.travel]));
assert.equal(catalogTravel["Everglide / Wukong HE"], 3400);
assert.equal(catalogTravel["Everglide / Siren"], 3400);
assert.equal(catalogTravel["Gateron / Magnetic Jade"], 3500);
assert.equal(catalogTravel["TTC / King (KOM)"], 3500);
assert.equal(catalogTravel["TTC / RGB King"], 3400);
assert.equal(catalogTravel["Unionwell / Polar Pro+"], 3500);
assert.equal(catalogTravel["Outemu / Chixiao"], 3500);
assert.equal(catalogTravel["HUANO / Starry Pupil"], 3550);
assert.ok(switches.every((s) => s.travel % 10 === 0 && s.travel >= 3200 && s.travel <= 4100));
const axes = switches.flatMap((sw) => (sw.axis ? [sw.axis] : []));
assert.equal(new Set(axes).size, axes.length);
for (const sw of switches) {
  const travel = presetTravel(hubProfile(sw.travel, 10), 3390, 10);
  assert.equal(travel.press % 10, 0);
  assert.ok(travel.press >= travel.top && travel.first <= 3390 - travel.bottom);
  assert.equal(travel.mode, 1);
}
assert.throws(() => presetTravel({ ...hubProfile(3500, 1), press: 3500 }, 3390, 1));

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
  const device = hid.create(config, { sharedLights: true });
  hid.requestDevice = async () => [device];
  const current = await bridge.connect();
  const bank = { slots: current.profiles.map(() => slotFields(current)), owners: {}, last: 0 };
  const leds = structuredClone(current.leds);
  leds[21] = { r: 255, g: 255, b: 255, custom: true };
  const palette = structuredClone(current.palette);
  palette[2] = [50, 90, 200];
  const white = await bridge.run({ op: "apply", profile: 0, keys: [], leds, palette });
  recordSlot(bank, current, white, isDeepStrictEqual);
  const next = await bridge.run({ op: "switch", profile: 1 });
  assert.deepEqual(next.leds, leds);
  const plan = slotPlan(bank, next, isDeepStrictEqual);
  assert.deepEqual(plan.edits.leds, current.leds);
  assert.deepEqual(plan.edits.palette, current.palette);
  const restored = await bridge.run(plan.edits);
  assert.deepEqual(restored.leds, current.leds);
  assert.deepEqual(restored.palette, current.palette);
  assert.deepEqual(slotPlan(bank, restored, isDeepStrictEqual).expected, {});
  assert.deepEqual(device.commitSlots, [0]);
  bank.last = 1;
  device.switchProfile(0);
  const hotkey = await bridge.run({ op: "read" });
  const undo = slotPlan(bank, hotkey, isDeepStrictEqual);
  assert.deepEqual((await bridge.run(undo.edits)).leds, leds);
  device.leds[21] = [111, 44, 18, 255]; // Unrelated edit in another app.
  device.switchProfile(1);
  const external = await bridge.run({ op: "read" });
  assert.equal(slotPlan(bank, external, isDeepStrictEqual).edits.leds, undefined);
  device.switchProfile(2);
  await assert.rejects(bridge.run(plan.edits));
  assert.deepEqual(device.leds[21], [111, 44, 18, 255]);
  assert.deepEqual(device.commitSlots, [0]);
  await bridge.disconnect();
}
console.log("Everglide shared LED and palette restore, external changes and stale slot guard passed");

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
  assert.equal(state.keys[w].range, 3390);
  assert.equal(state.keys[w].coefficient, 20100);
  const preset = (curve, range) =>
    bridge.run({
      op: "apply",
      profile: 0,
      keys: [{ row, col, code, travel: state.keys[w].travel, preset: { curve, range } }],
    });
  const shorter = await preset(14608, 3200);
  assert.equal(shorter.keys[w].range, 3200);
  assert.equal(shorter.keys[w].coefficient, 18432);
  assert.equal(shorter.keys[w].axis, 12464);
  const sensor = new DataView(device.travel.get(row * 32 + col).buffer);
  assert.equal(sensor.getUint16(19, true), 3200);
  assert.equal(sensor.getUint16(21, true), 18432);
  device.depth = 3390;
  assert.equal((await bridge.run({ op: "depth" }))[w], 3390);
  await assert.rejects(preset(14608, 3500));
  device.fixedSwitch = true;
  await bridge.run({ op: "read" });
  await assert.rejects(preset(4112, 3500));
  assert.deepEqual(device.commits, [2, 2]);
  device.fixedSwitch = false;
  await bridge.run({ op: "read" });
  const p1 = result.keys[0],
    p2 = result.keys[1];
  let adv = await bridge.run({ op: "advancedRead" });
  assert.equal(adv.length, result.keys.length);
  assert.equal(
    adv.every((r) => r.type === "NONE"),
    true,
  );
  await bridge.run({
    op: "advancedSet",
    row: p1.row,
    col: p1.col,
    record: { type: "MPT", keycodes: [4, 5, 6], depths: [500, 1000, 1500] },
  });
  adv = await bridge.run({ op: "advancedRead" });
  const mpt = adv.find((r) => r.row === p1.row && r.col === p1.col);
  assert.equal(mpt.type, "MPT");
  assert.deepEqual(mpt.depths, [500, 1000, 1500]);
  await bridge.run({
    op: "advancedSet",
    row: p1.row,
    col: p1.col,
    record: {
      type: "SOCD",
      pairedRow: p2.row,
      pairedCol: p2.col,
      keycodes: [4, 26],
      delay: 10,
      mode: 1,
    },
  });
  adv = await bridge.run({ op: "advancedRead" });
  const socd = adv.filter((r) => r.type === "SOCD");
  assert.equal(socd.length, 2);
  assert.equal(
    socd.some((r) => r.socdMode === 1),
    true,
  );
  assert.equal(
    socd.some((r) => r.socdMode === 2),
    true,
  );
  await bridge.run({ op: "advancedClear", row: p1.row, col: p1.col });
  adv = await bridge.run({ op: "advancedRead" });
  assert.equal(
    adv.every((r) => r.type === "NONE"),
    true,
  );
  // Replacing half of an RS assignment must unlink its old partner.
  const assign = (record) => bridge.run({ op: "advancedSet", row: p1.row, col: p1.col, record });
  await assign({ type: "RS", pairedRow: p2.row, pairedCol: p2.col, keycodes: [4, 26], delay: 10 });
  for (const [type, key] of [
    ["MT", "time"],
    ["END", "delay"],
  ]) {
    const record = { type, keycodes: [4, 26], [key]: 321 };
    await assign(record);
    const active = (await bridge.run({ op: "advancedRead" })).filter((r) => r.type !== "NONE");
    assert.equal(active.length, 1);
    assert.equal(active[0].type, type);
    assert.deepEqual(active[0].keycodes, record.keycodes);
    assert.equal(active[0][key], 321);
  }
  await bridge.run({ op: "advancedClear", row: p1.row, col: p1.col });
  const layerState = await bridge.run({
    op: "apply",
    profile: 0,
    keys: [],
    codes: [{ layer: 1, row: p1.row, col: p1.col, code: 4 }],
    light: null,
    palette: null,
    leds: null,
  });
  assert.equal(layerState.layers[1][0], 4);
  const leds = layerState.leds.map((l) => ({ ...l }));
  leds[0] = { r: 11, g: 22, b: 33, custom: true };
  const lit = await bridge.run({
    op: "apply",
    profile: 0,
    keys: [],
    codes: [],
    light: null,
    palette: null,
    leds,
  });
  assert.deepEqual(lit.leds[0], { r: 11, g: 22, b: 33, custom: true });
  assert.equal(device.commands.filter((n) => n === 0x0504).length, 1);
  const strip = structuredClone(lit.strip);
  strip.leds[37] = { r: 1, g: 2, b: 3, custom: true };
  strip.light.speed = 42;
  strip.palette[1] = [24, 43, 39];
  const both = await bridge.run({ op: "apply", profile: 0, keys: [], strip });
  assert.deepEqual(both.strip, strip);
  assert.deepEqual(device.strip[37], [3, 2, 1, 255]);
  assert.deepEqual(both.leds, lit.leds);
  assert.equal(device.commands.filter((n) => n === 0x0504).length, 2);
  const rgb = await bridge.run({ op: "lightFrame", area: 1 });
  assert.equal(rgb.length, 38);
  assert.deepEqual(rgb[37], [1, 2, 3]);
  await assert.rejects(bridge.run({ op: "lightFrame", area: 2 }));
  const beforeCommits = device.commits.length;
  device.ignoreLeds = true;
  const rejected = structuredClone(lit.leds);
  rejected[125] = { r: 10, g: 0, b: 0, custom: true };
  await assert.rejects(bridge.run({ op: "apply", profile: 0, keys: [], leds: rejected }));
  assert.equal(device.commands.filter((n) => n === 0x0504).length, 3);
  assert.equal(device.commits.length, beforeCommits);
  device.ignoreLeds = false;
  await bridge.run({ op: "read" });
  const before = await bridge.run({ op: "optionsRead" });
  assert.deepEqual(before, { sleep: 5, shake: true });
  const next = { sleep: 10, shake: false };
  assert.deepEqual(await bridge.run({ op: "optionsSet", profile: 0, before, next }), next);
  await assert.rejects(bridge.run({ op: "optionsSet", profile: 0, before, next }));
  const read = () => bridge.run({ op: "macroRead", slot: 2 });
  const write = (data) => bridge.run({ op: "macroSet", profile: 0, slot: 2, data });
  await assert.rejects(bridge.run({ op: "macroRead", slot: 16 }));
  assert.equal((await read()).limit, 944);
  const sequence = {
    valid: true,
    mode: 0,
    repeat: 3,
    actions: Array.from({ length: 16 }, (_, i) => ({ down: i % 2 === 0, delay: 30 + i, code: 4 })),
  };
  await assert.rejects(write({ ...sequence, actions: sequence.actions.slice(0, 1) }));
  assert.equal(device.macros.size, 0);
  await read();
  assert.deepEqual((await write(sequence)).data, sequence);
  assert.equal(device.commits.at(-1), 6);
  assert.deepEqual([...device.pages.get(512).slice(0, 4)], [4, 0, 30, 128]);
  assert.deepEqual([...device.pages.get(513).slice(0, 4)], [4, 0, 45, 0]);
  const macroCommits = device.commits.length;
  device.macros.get(2)[3]++;
  await assert.rejects(write({ ...sequence, repeat: 5 }));
  await read();
  device.ignorePage = true;
  await assert.rejects(
    write({ ...sequence, actions: sequence.actions.map((a) => ({ ...a, code: 5 })) }),
  );
  assert.equal(device.commits.length, macroCommits);
  device.ignorePage = false;
  await read();
  assert.equal((await write({ ...sequence, actions: [] })).data.actions.length, 0);
  const sys = await bridge.run({
    op: "apply",
    profile: 0,
    keys: [],
    codes: [],
    system: 1,
    light: null,
    palette: null,
    leds: null,
  });
  assert.equal(sys.system_mode, 1);
  const renamed = await bridge.run({ op: "renameProfile", profile: 0, name: "Игровой" });
  assert.equal(renamed.profiles[0], "Игровой");
  await assert.rejects(bridge.run({ op: "calibrateStop", save: true }));
  const initialCal = await bridge.run({ op: "calibrateRead" });
  assert.equal(initialCal.status.length, result.keys.length);
  await bridge.run({ op: "calibrateStart" });
  await assert.rejects(bridge.run({ op: "calibrateStart" }));
  await assert.rejects(bridge.run({ op: "switch", profile: 1 }));
  const frame = await bridge.run({ op: "calibrateRead" });
  assert.equal(
    frame.status.every((s) => s === 2),
    true,
  );
  await bridge.run({ op: "calibrateStop", save: true });
  assert.equal(device.calibrating, false);
  assert.equal(device.commits.includes(1), true);
  assert.equal(device.commits.includes(4), true);
  assert.equal(device.commits.includes(5), true);
  assert.deepEqual(await bridge.run({ op: "activeProfile" }), { profile: 0 });
  device.switchProfile(1);
  assert.deepEqual(await bridge.run({ op: "activeProfile" }), { profile: 1 });
  assert.equal((await bridge.run({ op: "read" })).profile, 1);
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

{
  // Only the short report endpoint responds on this dual-collection v1.
  const device = hid.create(catalog[2], {
    analog: 20,
    collections: [
      { usagePage: 0xff11, usage: 1 },
      { usagePage: 0xff12, usage: 2 },
    ],
  });
  hid.requestDevice = async () => [device];
  const state = await bridge.connect();
  assert.equal(state.board.usagePage, 0xff11);
  assert.equal(state.pad.analog, 20);
  assert.deepEqual(device.writes, []);
  await bridge.disconnect();
}
// Reproduce the browser connection failure directly after the WebHID picker.
for (const usagePage of [0xff11, 0xff12]) {
  const shortAck = hid.create(catalog[2], {
    analog: 20,
    shortDepthAckOnce: true,
    collections: [{ usagePage, usage: usagePage === 0xff11 ? 1 : 2 }],
  });
  hid.requestDevice = async () => [shortAck];
  const recovered = await bridge.connect();
  assert.equal(recovered.pad.analog, 20);
  assert.equal(recovered.pad.readOnly, false);
  assert.deepEqual(shortAck.writes, []);
  await bridge.disconnect();

  const device = hid.create(catalog[2], {
    analog: 20,
    depthQueryRequiresPoll: true,
    collections: [{ usagePage, usage: usagePage === 0xff11 ? 1 : 2 }],
  });
  hid.requestDevice = async () => [device];
  const initial = await bridge.connect();
  assert.equal(initial.pad.readOnly, false);
  assert.equal(initial.pad.analog, 20);
  assert.deepEqual(
    device.packets.filter((r) => r.cmd === 0x15).map(({ echo, length }) => ({ echo, length })),
    [{ echo: 0x12, length: 1 }],
  );
  assert.deepEqual(device.writes, []);
  assert.deepEqual(device.commits, []);

  // Corruption during one read is recoverable. Permanent damage is not.
  device.hook = ({ cmd, echo, frame }) => {
    if (cmd === 16 && echo !== 3) frame[2] ^= 1;
  };
  assert.equal((await bridge.connect()).pad.readOnly, false);
  device.hook = ({ cmd, frame }) => {
    if (cmd === 21) frame[2] ^= 1;
  };
  const limited = await bridge.connect();
  assert.equal(limited.pad.readOnly, true);
  assert.equal(limited.capabilities.liveDepth, false);
  assert.equal(limited.capabilities.actuation, true);
  assert.match(limited.pad.connectionIssue, /15\/01.+контрольная сумма/);
  await assert.rejects(bridge.run({ op: "depth" }));
  await assert.rejects(bridge.run({ op: "apply", profile: 0, keys: [] }));
  device.hook = ({ cmd, frame }) => {
    if (cmd === 16) frame[2] ^= 1;
  };
  const noMap = await bridge.connect();
  assert.equal(noMap.pad.readOnly, true);
  assert.equal(noMap.capabilities.remap, false);
  assert.deepEqual(noMap.layers[0], [0, 0, 0]);
  assert.deepEqual(await bridge.run({ op: "depth" }), [0, 1250, 0]);

  device.hook = ({ cmd, frame }) => {
    if (cmd === 0) frame[2] ^= 1;
  };
  const sysOnly = await bridge.connect();
  assert.equal(sysOnly.pad.readOnly, true);
  assert.equal(sysOnly.pad.model, 0);
  assert.match(sysOnly.pad.connectionIssue, /DeviceInfo 00\/00/);
  device.sysPid = 99;
  await assert.rejects(bridge.connect(), /SysInfo 02\/00/);
  device.sysPid = 9;
  device.corrupt = true;
  device.hook = null;
  await assert.rejects(
    bridge.connect(),
    /O3C · FF1[12]\/2[12] · DeviceInfo 00\/00 · не совпала контрольная сумма/,
  );
  assert.equal(device.opened, false);
  assert.equal(bridge.activeId, null);
  device.corrupt = false;
  assert.deepEqual(device.writes, []);
  assert.deepEqual(device.commits, []);

  // Lose an ACK during Apply. Neither the write nor Save can be retried.
  const apply = () =>
    bridge.run({
      op: "apply",
      profile: 0,
      keys: [{ row: 0, col: 0, code: 4, travel: initial.keys[0].travel }],
    });
  await bridge.connect();
  device.hook = ({ cmd, length, frame }) => {
    if (cmd === 16 && length) frame[2] ^= 1;
  };
  await assert.rejects(apply(), /KeyInfo 10\/00/);
  assert.deepEqual(device.writes, [16]);
  assert.deepEqual(device.commits, []);
  device.hook = null;
  device.records[0][21] = 29;
  await bridge.connect();
  device.hook = ({ cmd, frame }) => {
    if (cmd === 13) frame[2] ^= 1;
  };
  await assert.rejects(apply(), /0D\/00/);
  assert.deepEqual(device.writes, [16, 16]);
  assert.deepEqual(device.commits, [13]);
  await bridge.disconnect();
}
{
  const device = hid.create(catalog[2], { analog: 20, headerOnly: true });
  hid.requestDevice = async () => [device];
  const state = await bridge.connect();
  assert.equal(state.pad.readOnly, true);
  assert.match(state.pad.connectionIssue, /заголовок/);
  assert.equal(state.pad.options, null);
  assert.deepEqual(state.rates, []);
  assert.deepEqual(await bridge.run({ op: "depth" }), [0, 1250, 0]);
  assert(state.pad.editable.flat().every((v) => !v));
  await assert.rejects(bridge.run({ op: "rate", hz: 8000 }));
  await assert.rejects(bridge.run({ op: "apply", profile: 0, keys: [] }));
  device.hook = ({ cmd, echo, frame }) => {
    if (cmd === 16 && echo === 3) frame[21] ^= 1;
  };
  await assert.rejects(bridge.connect(), /двумя чтениями/);
  device.hook = null;
  // Prefer verified short reports on the very same granted object.
  device.dualReports = true;
  device.collections.push({ usagePage: 0xff11, usage: 1 });
  const full = await bridge.connect();
  assert.equal(full.board.usagePage, 0xff11);
  assert.equal(full.pad.readOnly, false);
  // A partial response appearing during a fresh snapshot blocks all writes.
  device.headerOnly = false;
  device.collections.pop();
  await bridge.connect();
  device.headerOnly = true;
  await assert.rejects(
    bridge.run({
      op: "apply",
      profile: 0,
      keys: [{ row: 0, col: 0, code: 4, travel: full.keys[0].travel }],
    }),
  );
  assert.deepEqual(device.writes, []);
  assert.deepEqual(device.commits, []);
  await bridge.disconnect();
}
console.log(
  "O3C initial ACK, checksums, limited views, interface selection and single-shot writes passed",
);

// O3C v1 can keep returning 0x4004 forever, including when its model ID is
// missing or its long reports only checksum the header. Never fake zeroes.
for (const config of [
  { analog: 20 },
  { analog: 28 },
  { analog: 20, headerOnly: true },
  { analog: 20, emptyInfo: true },
  { analog: 20, modelCode: 3 },
  {},
]) {
  const device = hid.create(catalog[2], { ...config, alwaysAck: true });
  hid.requestDevice = async () => [device];
  const state = await bridge.connect();
  assert.equal(state.board.usagePage, 0xff12);
  assert.equal(state.capabilities.remap, true);
  assert.equal(state.capabilities.liveDepth, !!config.analog);
  assert.equal(state.pad.depthViaKeys, !!config.analog);
  assert.equal(state.pad.readOnly, !!(config.headerOnly || config.modelCode || config.emptyInfo));
  assert.equal(device.commands.filter((c) => c === 21).length, 2);
  if (config.analog) {
    const offset = config.analog === 20 ? 12 : 2;
    assert.deepEqual(await bridge.run({ op: "depth" }), [0, 1250, 0]);
    new DataView(device.sensors[2].buffer).setUint16(offset, 3140, true);
    assert.deepEqual(await bridge.run({ op: "depth" }), [0, 1250, 3140]);
    assert.equal(device.commands.filter((c) => c === 21).length, 2);
    new DataView(device.sensors[2].buffer).setUint16(offset, 0xffff, true);
    await assert.rejects(bridge.run({ op: "depth" }));
    new DataView(device.sensors[2].buffer).setUint16(offset, 0, true);
  } else await assert.rejects(bridge.run({ op: "depth" }));
  assert.deepEqual(device.writes, []);
  assert.deepEqual(device.commits, []);
  const write = () => bridge.run({
    op: "apply", profile: 0,
    keys: [{ row: 0, col: 0, code: 4, travel: state.keys[0].travel }],
  });
  if (state.pad.readOnly) {
    await assert.rejects(write());
    assert.deepEqual(device.writes, []);
  } else {
    assert.equal((await write()).keys[0].code, 4);
    assert.deepEqual(device.commits, [13]);
  }
  await bridge.disconnect();
}
{
  const device = hid.create(catalog[2], { analog: 20, ackBeforeDepth: true });
  hid.requestDevice = async () => [device];
  const state = await bridge.connect();
  assert.equal(state.pad.depthViaKeys, false);
  assert.equal(device.commands.filter((c) => c === 21).length, 1);
  device.ackBeforeDepth = false;
  device.alwaysAck = true;
  assert.deepEqual(await bridge.run({ op: "depth" }), [0, 1250, 0]);
  device.records[1][4] = 0;
  await assert.rejects(bridge.connect(), /раскладка/);
  assert.deepEqual(device.writes, []);
  await bridge.disconnect();
}
console.log("Permanent O3C 4004, delayed samples and per-key raw_um fallback passed");

// Firmware advertises either a linked pair or two independently addressed banks.
for (const split of [undefined, false, true]) {
  const device = hid.create(catalog[0], { dual: true, split });
  hid.requestDevice = async () => [device];
  let state = await bridge.connect();
  assert.equal(state.double_led, true);
  assert.equal(state.split_enabled, split ?? null);
  const apply = (edits) => bridge.run({ op: "apply", profile: 0, keys: [], ...edits });
  if (split === undefined) {
    assert.equal(state.lower, null);
    const result = await apply({ light: { ...state.light, power: 2 } });
    assert.equal(result.light.power, 2);
    const before = device.commits.length;
    await assert.rejects(apply({ lower: state.leds }));
    assert.equal(device.commits.length, before);
    assert(!device.commands.some((c) => c >> 8 === 19));
  } else {
    if (!split) state = await bridge.run({ op: "splitLighting", enabled: true });
    assert.equal(state.lower.length, 126);
    const red = { r: 230, g: 1, b: 4, custom: true },
      blue = { r: 8, g: 4, b: 216, custom: true };
    state.leds[23] = red;
    state.lower[23] = blue;
    state.lower[125] = blue;
    const result = await apply({ leds: state.leds, lower: state.lower });
    assert.deepEqual(result.leds[23], red);
    assert.deepEqual(result.lower[23], blue);
    assert.deepEqual(result.lower[125], blue);
    assert.deepEqual((await bridge.run({ op: "lightFrame", area: 2 }))[23], [8, 4, 216]);
    assert.equal(device.strip[23][3], 0);
    assert(!device.commands.includes(0x0504));
    assert.equal(device.commands.filter((c) => c === 0x1304).length, 3);
  }
  await bridge.disconnect();
}
console.log("Linked, switchable and independent LED banks passed");

for (const analog of [20, 28]) {
  const device = hid.create(catalog[2], {
    analog,
    firstAck: true,
    shortDepth: analog === 20,
    collections:
      analog === 20 ? [{ usagePage: 0xff11, usage: 1 }] : [{ usagePage: 0xff12, usage: 2 }],
  });
  hid.requestDevice = async () => [device];
  const state = await bridge.connect();
  assert.equal(state.pad.analog, analog);
  assert.equal(state.pad.cpu, 144000000);
  assert.deepEqual(state.rates, [8000, 4000, 2000, 1000]);
  assert.equal(state.hz, 1000);
  assert.equal(state.keys[0].travel.first, 1500);
  assert.equal(state.keys[1].travel.down, 200);
  assert.equal(state.step, analog === 20 ? 50 : 1);
  assert.equal(state.layers.length, 5);
  assert.deepEqual(await bridge.run({ op: "depth" }), [0, 1250, 0]);
  const apply = (args) => bridge.run({ op: "apply", profile: 0, keys: [], ...args });
  const { travel, code } = state.keys[0];
  const change = {
    row: 0,
    col: 0,
    code,
    travel: { ...travel, mode: analog === 20 ? 1 : 3, first: 1200, press: 1200, release: 1050 },
  };
  const preset = { curve: 0, range: 3200 };
  const next = {
    ...state.pad.options,
    pressDelay: 0,
    releaseDelay: 0,
    screen: 10,
    disableLed: true,
  };
  const leds = structuredClone(state.leds);
  leds[1] = { r: 30, g: 113, b: 227, custom: true };
  await assert.rejects(apply({ keys: [change], pad: { ...next, screen: 255 } }));
  assert.deepEqual(device.writes, []);
  await bridge.run({ op: "read" });
  await assert.rejects(apply({ keys: [{ ...change, preset: { ...preset, range: 3221 } }] }));
  assert.deepEqual(device.writes, []);
  await bridge.run({ op: "read" });
  const result = await apply({
    keys: [analog === 28 ? { ...change, preset } : change],
    codes: [{ layer: 4, row: 0, col: 1, code: 5 }],
    pad: next,
    leds,
  });
  assert.deepEqual(device.commits, [13]);
  assert.equal(result.keys[0].range, analog === 28 ? 3200 : 4000);
  assert.deepEqual(result.keys[0].travel, change.travel);
  assert.deepEqual(result.leds, leds);
  assert.equal(device.lamps[1][52], 86);
  assert.equal(result.layers[4][1], 5);
  assert.equal(device.records[1][30], 79);
  assert.equal(device.options[4], 0x48);
  assert.deepEqual(result.pad.options, next);
  if (analog === 28) assert.equal(device.sensors[0][10], 19);
  else assert.equal(device.sensors[0][14], 23);
  await bridge.run({ op: "rate", hz: 8000 });
  assert.equal((await bridge.connect()).hz, 8000);
  assert.deepEqual(device.commits, [13, 13]);
  device.modelCode = 3;
  const count = device.writes.length;
  assert.equal((await bridge.connect()).pad.readOnly, true);
  await assert.rejects(apply({ keys: [change] }));
  assert.equal(device.writes.length, count);
  device.sysPid = 99;
  await assert.rejects(bridge.connect(), /SysInfo/);
  device.sysPid = 9;
  device.emptyInfo = true;
  assert.equal((await bridge.connect()).pad.readOnly, true);
  device.records[2][4] = 0;
  await assert.rejects(bridge.connect(), /раскладка/);
  assert.equal(device.writes.length, count);
  await bridge.disconnect();
}
console.log("O3C v1/v2 sensor, five-layer mapping, timing, profile LED and identity checks passed");
// An unrelated manufacturer, usage or marketing name must not open a session.
// Previously granted keyboards are discovered without a permission request.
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
