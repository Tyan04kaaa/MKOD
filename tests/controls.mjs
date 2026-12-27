// Run against a local or a published MKOD build. No actual USB traffic.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import { installHid } from "./hid-fixture.mjs";
import init, { catalog } from "../dist/mkod.js";
await init({ module_or_path: await readFile(new URL("../dist/mkod_bg.wasm", import.meta.url)) });
const models = JSON.parse(catalog());
const browser = await chromium.launch({
  channel: "chrome",
  executablePath: process.env.CHROME_BIN,
  headless: true,
});
try {
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error.stack);
  });
  await page.addInitScript(installHid, {
    catalog: models,
    initial: [
      { model: 0, dual: true, split: true },
      { model: 2, analog: 20, firstStatus: true },
      { model: 2, analog: 28 },
      { model: 2, analog: 20, modelCode: 3 },
      { model: 0, dual: true },
      { model: 0, dual: true, split: true, sharedLights: true, sharedLayers: true },
      { model: 2, analog: 20, alwaysAck: true, headerOnly: true },
      { model: 2, analog: 20, alwaysAck: true },
    ],
  });
  const go = async (i) => {
    await page.goto(process.env.SITE || "http://127.0.0.1:48766/");
    await page.waitForSelector("#connect:enabled");
    await page.evaluate((index) => {
      navigator.hid.grant = { index };
      navigator.hid.getDevices = async () => [navigator.hid.devices[index]];
    }, i);
    await click("#connect");
    await page.waitForSelector("#status.online");
  };
  const click = (sel) => page.locator(sel).first().click();
  const saved = async () => {
    await click("#save");
    await click("#yes");
    await page.waitForSelector("#status.online");
    assert.equal(
      await page.locator("#modal").isVisible(),
      false,
      await page.locator("#content").textContent(),
    );
  };
  const slot = async (i) => {
    await click("#profile");
    await click('[data-profile="' + i + '"]');
    await page.waitForSelector("#status.online");
    await page.waitForSelector("#profile:enabled");
  };
  const field = async (sel, n) => {
    await page.fill(sel, n);
    await page.press(sel, "Tab");
  };
  await go(0);
  assert(await page.isVisible("#boardScene[data-render]"));
  await click("#clear");
  await click(".key");
  assert.equal(await page.locator('.key[aria-pressed="true"]').count(), 1);
  await click("#viewBoard");
  await page.waitForSelector("#board3d[data-render]");
  const exporting = page.waitForEvent("download");
  await click("#glbBoard");
  const file = await exporting;
  assert.equal(file.suggestedFilename(), "MKOD-Everglide-SU66-Max.glb");
  assert.equal((await readFile(await file.path())).toString("ascii", 0, 4), "glTF");
  await click("#close");
  await click("nav [data-tab=light]");
  assert.equal(await page.locator(".diode").count(), 136);
  for (const bank of ["upper", "lower"])
    assert.deepEqual(
      await page
        .locator('[data-bank="' + bank + '"][data-space]:not([data-space=""])')
        .evaluateAll((nodes) => nodes.map((n) => +n.dataset.led)),
      [109, 110, 111, 112, 113],
    );
  const dot = (n, bank) => `[data-space="${n}"][data-bank="${bank}"]`;
  await click('[data-ink="#69d6ff"]');
  await click(dot(2, "lower"));
  await click('[data-ink="#ff5d8f"]');
  await click(dot(4, "upper"));
  await click("#paintUndo");
  await click("#paintRedo");
  assert.match(await page.innerText("#paintCount"), /^2 /);
  await click("[data-area='1']");
  await click("[data-pixel='36']");
  await saved();
  assert.deepEqual(
    await page.evaluate(() => {
      const d = navigator.hid.devices[0];
      return [d.leds[112], d.lower[110], d.leds[110][3], d.strip[36][3]];
    }),
    [[143, 93, 255, 255], [255, 214, 105, 255], 0, 255],
  );
  await click("nav [data-tab=custom]");
  await click("#clearSel");
  await click('[data-layer="1"]');
  await click('.key[data-index="2"]'); // SU66 Max: Fn + 2 is assigned on Fn1 layer.
  await click('[data-pick-code="61958"]'); // P2 (0xf206), saved in the keyboard keymap.
  await saved();
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].layers[1][2]), 0xf206);
  await slot(1);
  await click("nav [data-tab=custom]");
  await click("#clearSel");
  await click('[data-layer="1"]');
  await click('.key[data-index="1"]'); // Fn + 1 switches back from profile 2.
  await click('[data-pick-code="61957"]'); // P1 (0xf205), the reciprocal shortcut.
  await saved();
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].layers[1][1]), 0xf205);
  await page.evaluate(() => navigator.hid.devices[0].switchProfile(0));
  await page.waitForFunction(
    () => document.querySelector("#profile span:nth-child(2)")?.textContent === "Профиль 1",
  );
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].lower[110][2]), 105);
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].layers[1][2]), 0xf206);
  await page.evaluate(() => navigator.hid.devices[0].switchProfile(1));
  await page.waitForFunction(
    () => document.querySelector("#profile span:nth-child(2)")?.textContent === "Профиль 2",
  );
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].layers[1][1]), 0xf205);
  await click("nav [data-tab=light]");
  await click('[data-ink="#ffffff"]');
  await click(dot(2, "lower"));
  await saved();
  await page.evaluate(() => navigator.hid.devices[0].switchProfile(0));
  await page.waitForFunction(
    () => document.querySelector("#profile span:nth-child(2)")?.textContent === "Профиль 1",
  );
  await click("nav [data-tab=light]");
  assert.equal(await page.getAttribute(dot(2, "lower"), "data-ink-value"), "#69d6ff");
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].lower[110][2]), 105);
  console.log("Scene, GLB, dual RGB, per-profile LEDs, and keyboard profile shortcuts passed");
  await go(4);
  await click("nav [data-tab=light]");
  await click('[data-bank-mode="2"]');
  await click(dot(2, "upper"));
  await saved();
  assert.equal(await page.evaluate(() => navigator.hid.devices[4].leds[110][3]), 255);
  assert.equal(
    await page.evaluate(() => navigator.hid.devices[4].commands.some((v) => v >> 8 === 19)),
    false,
  );
  console.log("Linked pair uses only advertised commands");
  // No independent firmware LED pages here, including the five space positions.
  await page.evaluate(() => localStorage.clear());
  await go(5);
  const onBoard = () => page.evaluate(() => {
    const d = navigator.hid.devices[5];
    return [d.profile, d.leds[110], d.lower[110], d.strip[36][3], d.colors.get(0)?.[2],
      d.sleep, d.layers[1][2], d.commitSlots];
  });
  const hotkey = async (slot) => {
    await page.evaluate((slot) => navigator.hid.devices[5].switchProfile(slot), slot);
    await page.waitForFunction((slot) => document.querySelector("#status.online") &&
      document.querySelector("#profile span:nth-child(2)")?.textContent === "Профиль " + (slot + 1), slot);
  };
  const white = [255, 255, 255, 255], mint = [187, 239, 105, 255];
  await field("#n-act", "1.25");
  await click("nav [data-tab=custom]");
  await click("#clearSel");
  await click('[data-layer="1"]');
  await click('.key[data-index="2"]');
  await click('[data-pick-code="4"]');
  await click("nav [data-tab=light]");
  await field("#n-brightness", "65");
  await click('[data-ink="#ffffff"]');
  await click("#fillAll");
  await click('[data-area="1"]');
  await click("#fillAll");
  await saved();
  await click("#optionsOpen");
  await field("#sleepTime", "12");
  await click("#optionsSave");
  await page.waitForSelector("#status.online");
  const one = [0, white, white, 255, 65, 12, 4, [0, 0, 0]];
  assert.deepEqual(await onBoard(), one);
  await slot(1);
  assert.equal(await page.inputValue("#n-act"), "1,50");
  let other = await onBoard();
  assert.equal(other[1][3], 0);
  assert.equal(other[2][3], 0);
  assert.deepEqual(other.slice(3), [0, 35, 5, models[0].keys[2].code, [0, 0, 0]]);
  await click("nav [data-tab=light]");
  await click('[data-ink="#69efbb"]');
  await click("#fillAll");
  await saved();
  const two = [1, mint, mint, ...other.slice(3, 7), [0, 0, 0, 1]];
  assert.deepEqual(await onBoard(), two);
  await hotkey(0);
  one[7].push(1);
  assert.deepEqual(await onBoard(), one);
  assert.equal(await page.inputValue("#n-act"), "1,25");
  await click("nav [data-tab=light]");
  await click('[data-ink="#ff5d8f"]');
  await click("#fillAll"); // unsaved. It must not become a profile's stored colour.
  await hotkey(1);
  assert.deepEqual(await onBoard(), two);
  await hotkey(0);
  assert.deepEqual(await onBoard(), one);
  assert(await page.isEnabled("#undo"));
  await click("#undo");
  await slot(1);
  assert.deepEqual(await onBoard(), two);
  await slot(3);
  assert.equal((await onBoard())[1][3], 0);
  await slot(0);
  assert.deepEqual(await onBoard(), one);
  await click("#exit");
  await page.waitForSelector("#entry");
  await page.evaluate(() => navigator.hid.devices[5].switchProfile(1));
  await click("#connect");
  await page.waitForSelector("#yes");
  assert.deepEqual(await onBoard(), [1, ...one.slice(1)]);
  await click("#yes");
  await page.waitForSelector("#status.online");
  assert.deepEqual(await onBoard(), two);
  console.log("Shared RGB, brightness, strip, travel, layers and sleep restored without flash commits");
  await go(1);
  await field("#n-act", "1.25");
  assert.equal(await page.inputValue("#n-release"), "1,20");
  await click("#optionsOpen");
  await field('[data-pad="screen"]', "17");
  await click("#padFast");
  await click("nav [data-tab=hub]");
  await page.selectOption("#maker", "O3C");
  assert.equal(await page.locator("[data-sw]").count(), 4);
  await page.locator("[data-sw]").filter({ hasText: "Magnetic Pink" }).click();
  await page.selectOption("#scope", "selected");
  await click("#setPreset");
  await saved();
  await page.waitForFunction(
    () => document.querySelector("#status.online") && navigator.hid.devices[1].options[22] === 1,
  );
  assert.deepEqual(
    await page.evaluate(() => {
      const d = navigator.hid.devices[1];
      return [d.options[10], d.options[8], d.options[24], d.sensors[0][2]];
    }),
    [17, 0, 0, 34],
  );
  await slot(1);
  await field("#n-act", "1.05");
  await saved();
  await slot(0);
  assert.equal(await page.inputValue("#n-act"), "1,70");
  await saved();
  await go(2);
  await field("#padStroke", "3.2");
  await click("nav [data-tab=custom]");
  await click('[data-layer="4"]');
  await click('[data-pick-code="4"]');
  await click("nav [data-tab=light]");
  await click(".diode");
  await click('[data-led-layer="4"]');
  await click('[data-ink="#69d6ff"]');
  await click(".diode");
  await saved();
  assert.deepEqual(
    await page.evaluate(() => {
      const d = navigator.hid.devices[2];
      return [d.sensors[0][8], d.records[0][53], d.lamps[0][20], d.lamps[0][52]];
    }),
    [64, 4, 255, 105],
  );
  await go(3);
  assert.match(await page.innerText("#status"), /Только чтение/);
  assert(await page.isDisabled("#save"));
  assert.deepEqual(await page.evaluate(() => navigator.hid.devices[3].writes), []);
  await click("#optionsOpen");
  assert.match(await page.innerText("#diagnostic"), /DeviceInfo 00\/00/);
  assert(await page.isVisible("#copyDiagnostic"));
  await click("#close");
  for (const [index, limited] of [[6, true], [7, false]]) {
    await go(index);
    assert.equal((await page.innerText("#status")).includes("Только чтение"), limited);
    await click("nav [data-tab=test]");
    await page.waitForFunction(() => document.querySelector("#current")?.textContent === "1,250");
    await page.evaluate((index) => {
      new DataView(navigator.hid.devices[index].sensors[1].buffer).setUint16(12, 2400, true);
    }, index);
    await page.waitForFunction(() => document.querySelector("#current")?.textContent === "2,400");
    assert.deepEqual(await page.evaluate((i) => navigator.hid.devices[i].writes, index), []);
  }
  console.log("O3C v1 FF12 permanent 4004 after picker, real-time per-key readings passed");
  await page.goto(process.env.SITE || "http://127.0.0.1:48766/");
  await page.waitForSelector("#connect:enabled");
  await page.evaluate(() => {
    navigator.hid.grant = { index: 1 };
    navigator.hid.devices[1].corrupt = true;
    navigator.hid.getDevices = async () => [navigator.hid.devices[1]];
  });
  await click("#connect");
  await page.waitForSelector("#copyDiagnostic");
  assert.match(
    await page.innerText("#diagnostic"),
    /MKOD \d+\.\d+\.\d+ · WebHID[\s\S]+FF12\/22 · DeviceInfo 00\/00.+контрольная сумма/,
  );
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    }),
  );
  await click("#copyDiagnostic");
  assert.equal(await page.evaluate(() => window.copied), await page.textContent("#diagnostic"));
  assert.deepEqual(await page.evaluate(() => navigator.hid.devices[1].writes), []);
  assert.deepEqual(errors, []);
  console.log("O3C v1/v2 controls, presets, profiles, fast mode, FN4 and read-only mode passed");
} finally {
  await browser.close();
}
