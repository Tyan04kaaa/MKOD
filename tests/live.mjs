// Run against the public URL in a fresh browser profile. No WebHID permission is requested.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { checkDiscovery } from "./detection.mjs";

const browser = await chromium.launch({
  channel: "chrome",
  executablePath: process.env.CHROME_BIN,
  headless: true,
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error.message);
  });
  const url = process.env.SITE || "https://tyan04kaaa.github.io/MKOD/";
  // A first-run Chrome trust-store refresh can interrupt the initial navigation.
  const response = await page.goto(url).catch((error) => {
    if (!error.message.includes("ERR_CERT_VERIFIER_CHANGED")) throw error;
    return page.goto(url);
  });
  assert.equal(response.status(), 200);
  await page.waitForSelector("#connect:enabled");
  assert.equal(await page.isVisible("#editor"), false);
  await page.click("#tryDemo");
  await page.click('[data-demo="0"]');
  const checkBoard = async (name, count) => {
    await page.locator("#model").filter({ hasText: name }).waitFor();
    assert.equal(await page.locator("#matrix .key").count(), count);
    console.log("Rendered", name, count, "keys at", page.url());
  };
  await checkBoard("Everglide SU66 Max", 66);
  await page.click("#currentSwitch");
  await page.selectOption("#maker", "Gateron");
  await page.fill("#query", "Magnetic Jade");
  await page.locator(".tile-card").filter({ hasText: "Magnetic Jade" }).first().click();
  const model = page.locator(".studio-view .studio");
  assert.match(await model.locator("canvas").getAttribute("data-render"), /^(webgl2|software)$/);
  await page.click("#explode");
  assert.equal(await model.evaluate((el) => el.view.split), 1);
  await page.click("#topView");
  assert.equal(await model.evaluate((el) => el.view.pitch), Math.PI / 2);
  await model.press("ArrowLeft");
  assert.notEqual(await model.evaluate((el) => el.view.yaw), 0);
  await page.click("#resetView");
  assert.equal(await model.evaluate((el) => el.view.split), 0);
  const download = page.waitForEvent("download");
  await page.click("#downloadModel");
  assert.equal((await download).suggestedFilename(), "Gateron-Magnetic-Jade.glb");
  assert.equal(await (await download).failure(), null);
  await page.click("#setPreset");
  assert.equal(await page.inputValue("#n-act"), "1,50");
  assert.equal((await page.locator("#panel .scale span").last().innerText()).trim(), "3,50 мм");
  await page.click("#undo");
  await page.locator("#device").click();
  await page.locator('[data-demo="1"]').click();
  await checkBoard("Everglide SU75 Pro V2", 81);
  await page.click("#device");
  await page.click('[data-demo="2"]');
  await checkBoard("SayoDevice O3C", 3);
  await checkDiscovery(page);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
