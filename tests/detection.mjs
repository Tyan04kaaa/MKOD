// In this tab the application's Rust/Wasm, UI and transport are unchanged.
// Only the WebHID endpoints are replaced with deterministic USB emulators.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { installHid } from "./hid-fixture.mjs";
import init, { catalog } from "../dist/mkod.js";
export async function checkDiscovery(page) {
  await init({ module_or_path: await readFile(new URL("../dist/mkod_bg.wasm", import.meta.url)) });
  const models = JSON.parse(catalog());
  const click = async (selector) => page.locator(selector).click();
  const status = async (selector) => page.waitForSelector("#status." + selector);
  const until = async (fn) => page.waitForFunction(fn);
  await page.addInitScript(installHid, {
    catalog: models,
    initial: [{ model: 0, productName: "Alias", unplugOnRate: true }],
  });
  await page.reload();
  await page.waitForSelector("#connect:enabled");
  assert.equal(await page.isVisible("#editor"), false);
  assert.deepEqual(
    await page.evaluate(() => [
      navigator.hid.requests,
      navigator.hid.scans,
      navigator.hid.devices[0].commands.length,
    ]),
    [0, 0, 0],
  );
  // The chooser can be cancelled, even with a previous grant.
  await click("#connect");
  await page.waitForSelector("#entry:not([inert]) #loading");
  assert.equal(await page.isVisible("#editor"), false);
  await page.evaluate(() => {
    navigator.hid.grant = { index: 0 };
  });
  await click("#connect");
  await status("online");
  assert.equal(await page.evaluate(() => navigator.hid.requests), 2);
  assert.equal(await page.textContent("#model"), models[0].board.name);
  assert.equal(await page.locator(".key").count(), 66);
  await click("#currentSwitch");
  assert.equal(await page.locator(".tile-card").count(), 89);
  assert.equal(await page.locator("#maker option").count(), 19);
  await page.selectOption("#maker", "Gateron");
  await page.fill("#query", "jade");
  await page.selectOption("#length", "mid");
  await page.getByText("Magnetic Jade", { exact: true }).click();
  await page.selectOption("#scope", "selected");
  await page.fill("#presetPress", "4");
  assert.equal(await page.isDisabled("#setPreset"), true);
  await page.fill("#presetPress", "0.725");
  await click("#setPreset");
  assert.match(await page.innerText("#currentSwitch"), /Magnetic Jade/);
  assert.equal(await page.inputValue("#n-act"), "0,725");
  assert.equal((await page.locator("#panel .scale span").last().innerText()).trim(), "3,50 мм");
  assert.equal(await page.locator(".key.edited").count(), 4);
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].travel.size), 0);
  await click("#save");
  await click("#yes");
  await status("online");
  await until(() => document.querySelector("#save").disabled);
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].travel.size), 4);
  assert.deepEqual(await page.evaluate(() => navigator.hid.devices[0].commits), [2]);
  assert.equal(
    await page.evaluate(() =>
      [...navigator.hid.devices[0].travel.values()].every(
        (v) => new DataView(v.buffer).getUint16(17, true) === 12464,
      ),
    ),
    true,
  );
  await click("#refresh");
  await status("online");
  assert.match(await page.innerText("#currentSwitch"), /Magnetic Jade/);
  assert.equal(await page.inputValue("#n-act"), "0,725");
  assert.equal((await page.locator("#panel .scale span").last().innerText()).trim(), "3,50 мм");
  // Selecting Yaoguang writes both controller fields AND keeps the monitor honest.
  await click("#currentSwitch");
  await page.selectOption("#maker", "Everglide");
  await page.fill("#query", "Yaoguang");
  await page.selectOption("#length", "");
  await page.locator(".tile-card").filter({ hasText: "Yaoguang HE" }).click();
  await page.selectOption("#scope", "selected");
  await page.fill("#presetPress", "0.725");
  await click("#setPreset");
  await click("#save");
  await click("#yes");
  await status("online");
  await until(() => navigator.hid.devices[0].commits.length === 2);
  assert.equal(
    await page.evaluate(() =>
      [...navigator.hid.devices[0].travel.values()].every((bytes) => {
        const view = new DataView(bytes.buffer);
        return view.getUint16(19, true) === 3200 && view.getUint16(21, true) === 18432;
      }),
    ),
    true,
  );
  await click("#refresh");
  await status("online");
  assert.match(await page.innerText("#currentSwitch"), /Yaoguang/);
  await page.evaluate(() => (navigator.hid.devices[0].depth = 3390));
  await click("nav [data-tab=test]");
  await until(() => document.querySelector("#current")?.textContent === "3,390");
  assert.match(await page.innerText("#rangeReadout"), /3,20 мм.*калибровку/);
  await page.evaluate(() => (navigator.hid.devices[0].depth = 3200));
  await until(() => document.querySelector("#current")?.textContent === "3,200");
  await click("#peakMode");
  assert.equal(await page.locator(".key.over-range").count(), 1);
  await click("#resetTest");
  await until(() => !document.querySelector(".key.over-range"));
  await click("nav [data-tab=travel]");
  await click("#templates");
  await click('[data-template="0"]');
  assert.equal(await page.inputValue("#n-act"), "2,00");
  await click("#undo");
  // Choosing a shorter switch must change the visible travel limit as well.
  await click("#currentSwitch");
  await page.selectOption("#maker", "Gateron");
  await page.fill("#query", "Magnetic Jade Silent");
  await page.selectOption("#length", "");
  await page.locator(".tile-card").filter({ hasText: "Magnetic Jade Silent" }).click();
  await page.selectOption("#scope", "selected");
  await click("#setPreset");
  assert.equal(await page.inputValue("#n-act"), "1,371");
  assert.equal((await page.locator("#panel .scale span").last().innerText()).trim(), "3,20 мм");
  await click("#undo");
  assert.equal(await page.inputValue("#n-act"), "0,725");
  console.log("Chooser, switch hub, thresholds on WASD and read-back passed");

  // Custom layers, individual lighting, advanced keys, calibration and profile rename.
  await click("nav [data-tab=custom]");
  await click("#clearSel");
  await page.locator(".key").first().click();
  await page.locator('.layer-btn[data-layer="1"]').click();
  await page.locator('[data-pick-code="4"]').click();
  assert.equal(await page.locator("#panel .mapping-pair kbd").last().innerText(), "A");
  await click("#save");
  await click("#yes");
  await status("online");
  await until(() => navigator.hid.devices[0].layers[1][0] === 4);
  await click("nav [data-tab=light]");
  await page.locator(".key").first().click();
  assert.equal(await page.locator(".key.custom-led").count(), 1);
  await click("#save");
  await click("#yes");
  await status("online");
  await until(() => navigator.hid.devices[0].leds.some((l) => l[3] === 255));
  await click("#readColors");
  await page.waitForSelector("[data-sample]");
  assert.equal(await page.locator("[data-sample]").count(), 66);
  assert.equal(await page.locator("[data-sample]").first().getAttribute("data-sample"), "#ff5d8f");
  await page.locator("[data-sample]").first().click();
  assert.equal(await page.isEnabled("#save"), false);
  await click("#fillWasd");
  assert.equal(await page.locator(".key.custom-led").count(), 5);
  await click("#paintUndo");
  assert.equal(await page.locator(".key.custom-led").count(), 1);
  await click("#paintRedo");
  await click('[data-brush="erase"]');
  await page.locator(".key").first().click();
  assert.equal(await page.locator(".key.custom-led").count(), 4);
  await click("[data-area='1']");
  await click("#gradient");
  assert.equal(await page.locator("[data-pixel][aria-pressed=true]").count(), 38);
  await click("#save");
  await click("#yes");
  await status("online");
  await until(() => navigator.hid.devices[0].strip.every((l) => l[3] === 255));
  await click("[data-area='0']");
  await click('[data-brush="paint"]');
  await page.locator(".key").first().click();
  await page.evaluate(() => (navigator.hid.devices[0].ignoreLeds = true));
  await click("#save");
  await click("#yes");
  await page.waitForSelector("#dismiss");
  assert.match(await page.innerText("#content"), /Связь есть/);
  await click("#dismiss");
  await status("online");
  assert.equal(await page.isEnabled("#save"), true);
  assert.equal(await page.locator(".key.custom-led").count(), 5);
  await page.evaluate(() => (navigator.hid.devices[0].ignoreLeds = false));
  await click("#save");
  await click("#yes");
  await status("online");
  await until(() => navigator.hid.devices[0].leds.filter((l) => l[3] === 255).length === 5);
  await click("#optionsOpen");
  await page.fill("#sleepTime", "15");
  await click("#shake");
  await click("#optionsSave");
  await status("online");
  await until(() => navigator.hid.devices[0].sleep === 15 && navigator.hid.devices[0].shake === 0);
  await click("#macroOpen");
  await page.selectOption("#macroSlot", "3");
  await until(() => document.querySelector("#macroSave").textContent.endsWith("M3"));
  await click("#macroAdd");
  await page.fill("[data-pause='0']", "120");
  await click("#macroSave");
  await click("#no");
  assert.equal(await page.inputValue("[data-pause='0']"), "120");
  await click("#macroSave");
  await click("#yes");
  await status("online");
  await until(() => navigator.hid.devices[0].commits.at(-1) === 6);
  await click("#macroOpen");
  await page.selectOption("#macroSlot", "3");
  await page.waitForSelector("[data-pause='0']");
  assert.equal(await page.inputValue("[data-pause='0']"), "120");
  await click("#close");
  await click("#profile");
  const download = page.waitForEvent("download");
  await click("#exportProfile");
  const snapshot = JSON.parse(await readFile(await (await download).path(), "utf8"));
  assert.equal(snapshot.format, "mkod.profile/1");
  snapshot.main.leds[21] = { r: 3, g: 4, b: 5, custom: true };
  await page.locator("#profileFile").setInputFiles({
    name: "test.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(snapshot)),
  });
  await click("#yes");
  assert.equal(await page.isEnabled("#save"), true);
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].commits.at(-1)), 6);
  await click("#undo");
  console.log(
    "LED recovery without disconnects, strip, macros, settings and profile transfer passed",
  );
  await click("nav [data-tab=advanced]");
  await page.waitForSelector(".adv-modes");
  await page.locator(".key").first().click();
  await page.locator('[data-adv-mode="MPT"]').click();
  await click("#advApply");
  await until(() => navigator.hid.devices[0].advanced.size === 1);
  await click("nav [data-tab=calibrate]");
  await page.waitForSelector("#calStart");
  await page.evaluate(() => {
    navigator.hid.devices[0].pauseCalibration = true;
  });
  await click("#calStart");
  await page.waitForSelector("#calCancel");
  assert.equal(await page.isDisabled("#profile"), true);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
    navigator.hid.devices[0].pauseCalibration = false;
  });
  await until(
    () => !navigator.hid.devices[0].calibrating && navigator.hid.devices[0].commits.includes(1),
  );
  await click("#profile");
  await page.fill("#profileName", "Тест");
  await click("#renameProfile");
  await until(() => navigator.hid.devices[0].profiles[0] === "Тест");
  await click("nav [data-tab=travel]");
  console.log("Custom layers, per-key light, advanced, calibration and profile rename passed");
  await click("#rate");
  assert.equal(await page.locator("[data-hz]").count(), 6);
  await click('[data-hz="1000"]');
  await click("#yes");
  await until(() => document.querySelector("#rate").innerText.includes("1000"));
  await status("online");
  assert.deepEqual(await page.evaluate(() => navigator.hid.devices[0].rateWrites), [3]);
  assert.equal(await page.evaluate(() => navigator.hid.requests), 2);
  // Acknowledgement without an actual change must not report success.
  await page.evaluate(() => {
    navigator.hid.devices[0].ignoreWrite = true;
  });
  await click("#rate");
  await click('[data-hz="2000"]');
  await click("#yes");
  await until(() =>
    document.querySelector("#toast.error")?.textContent.includes("не подтверждено"),
  );
  assert.match(await page.innerText("#rate"), /1000/);
  assert.deepEqual(await page.evaluate(() => navigator.hid.devices[0].rateWrites), [3, 2]);
  await page.evaluate(() => {
    navigator.hid.plug(1);
  });
  await click("#device");
  await page.locator("#usb [data-device]").filter({ hasText: models[1].board.name }).click();
  await status("online");
  assert.equal(await page.locator(".key").count(), 81);
  await click("#rapid");
  await page.evaluate(() => navigator.hid.remove(1));
  await status("offline");
  assert.equal(await page.isDisabled("#save"), true);
  await click("#exit");
  await click("#yes");
  await page.waitForSelector("#entry");
  assert.equal(await page.isVisible("#editor"), false);
  assert.equal(
    await page.locator("#hero mkod-model").getAttribute("data-model"),
    "Gateron / Magnetic Jade Silent",
  );
  console.log("Rate verification, re-enumeration, mismatch and unplug handling passed");
  await page.evaluate(() => {
    navigator.hid.grant = { model: 2 };
  });
  await click("#connect");
  await status("online");
  assert.equal(await page.locator("#keyboard.pad .key").count(), 3);
  assert.equal(await page.isVisible("#rate"), false);
  assert.equal(await page.isVisible("nav [data-tab=travel]"), false);
  await click('[data-pick-code="4"]');
  await click("#save");
  await click("#yes");
  await status("online");
  assert.deepEqual(await page.evaluate(() => navigator.hid.devices[1].commits), [13]);
  assert.equal(await page.evaluate(() => navigator.hid.devices[1].records[0][21]), 4);
  await click("nav [data-tab=test]");
  await until(() => document.querySelector("#current")?.textContent === "1250");
  await click("nav [data-tab=hub]");
  await page.locator("[data-sw]").first().click();
  assert.equal(await page.locator("#setPreset").count(), 0);
  await click("#close");
  await click("#exit");
  await page.waitForSelector("#entry");
  console.log("O3C FN0 remapping, live depth and feature gating passed");
}
