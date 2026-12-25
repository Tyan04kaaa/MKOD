// Run in the same fresh Chrome tab as the public demo test. Only the HID API
// is replaced, so the production WebAssembly, discovery and UI all run.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { installHid } from "./hid-fixture.mjs";
import init, { catalog } from "../dist/mkod.js";

export async function checkDiscovery(page) {
  await init({ module_or_path: await readFile(new URL("../dist/mkod_bg.wasm", import.meta.url)) });
  const models = JSON.parse(catalog());
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const status = async (state) =>
    page.waitForFunction(
      (value) => document.querySelector("#status span")?.textContent === value,
      state,
    );
  const check = async (index) => {
    await status("Подключено");
    const model = models[index];
    assert.equal(await page.locator("#model").textContent(), model.board.name);
    assert.equal(await page.locator(".key").count(), model.keys.length);
  };
  await page.addInitScript(installHid, {
    catalog: models,
    initial: [
      { model: 0, vendorId: 0x1234 },
      { model: 1, productName: "SU75 Ultra", profileCount: 1, effects: 0 },
    ],
  });
  await page.reload();
  await check(1);
  assert.equal(await page.locator("#profile").isVisible(), false);
  assert.equal(await page.locator('[data-tab="light"]').isVisible(), false);
  assert.equal(await page.evaluate(() => navigator.hid.requests), 0);
  assert.equal(await page.evaluate(() => navigator.hid.devices[0].commands.length), 0);
  await page.locator("#details").click();
  const fields = await page.locator(".hardware dd").allTextContents();
  assert.deepEqual(fields.slice(0, 2), ["Everglide", "SU75 Pro V2"]);
  await page.locator("#close").click();
  await page.evaluate(() => navigator.hid.remove(1));
  await status("Нет связи");
  await page.evaluate(() => {
    navigator.hid.plug(0);
  });
  await check(0);
  assert.equal(await page.locator("#profile").isVisible(), true);
  assert.equal(await page.locator('[data-tab="light"]').isVisible(), true);
  console.log(
    "Auto-detection passed for a previously granted device, limited features and USB replacement",
  );

  // Do not switch a second keyboard into an edited profile.
  await page.locator("#rapid").click();
  assert.equal(await page.locator("#save").isEnabled(), true);
  await page.evaluate(() => {
    navigator.hid.plug(1);
  });
  await page.locator("#device").click();
  await page.waitForSelector("#usb [data-device]:nth-of-type(2)");
  assert.equal(await page.locator("#usb [aria-current]").count(), 1);
  await page.locator("#close").click();
  await page.evaluate(() => navigator.hid.remove(1));
  await status("Нет связи");
  assert.equal(await page.locator("#save").isDisabled(), true);
  assert.equal(await page.locator("#model").textContent(), models[0].board.name);
  await page.locator("#connect").click();
  await page.locator("#no").click();
  assert.equal(await page.locator("#undo").isEnabled(), true);
  await page.locator("#undo").click();
  await check(1);
  assert.equal(await page.evaluate(() => navigator.hid.devices[1].commits.length), 0);
  // Manual disconnect must survive another scan.
  await page.locator("#details").click();
  await page.locator("#disconnect").click();
  await status("Деморежим");
  await page.locator("#device").click();
  await page.locator("#close").click();
  await status("Деморежим");
  assert.equal(await page.evaluate(() => navigator.hid.devices[1].opened), false);
  console.log("Kept unsaved changes isolated, respected manual disconnect");

  // Two allowed devices arriving together must not be selected by list order.
  await page.evaluate(() => {
    navigator.hid.remove(1);
    navigator.hid.plug(1);
    navigator.hid.plug(0);
  });
  await page.waitForSelector("#modal[open] #usb [data-device]:nth-of-type(2)");
  assert.equal(await page.evaluate(() => navigator.hid.devices.some((d) => d.opened)), false);
  await page.locator("#usb [data-device]").last().click();
  await check(0);
  assert.equal(await page.evaluate(() => navigator.hid.requests), 0);
  console.log("Multiple devices require explicit selection");
  await page.evaluate(() => {
    navigator.hid.remove(2);
    navigator.hid.remove(1);
  });
  await status("Нет связи");
  await page.locator("#connect").click();
  await status("Нет связи");
  assert.equal(await page.locator("#modal").isVisible(), false);
  await page.evaluate(() => {
    navigator.hid.grant = { model: 1 };
  });
  await page.locator("#connect").click();
  await check(1);
  assert.equal(await page.evaluate(() => navigator.hid.requests), 2);
  console.log("Only explicit clicks requested permission, cancellation kept the editor intact");
  assert.deepEqual(errors, []);
}
