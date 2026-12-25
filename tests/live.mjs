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
  page.on("pageerror", (error) => console.error(error.message));
  const url = process.env.SITE || "https://tyan04kaaa.github.io/MKOD/";
  // A first-run Chrome trust-store refresh can interrupt the initial navigation.
  const response = await page.goto(url).catch((error) => {
    if (!error.message.includes("ERR_CERT_VERIFIER_CHANGED")) throw error;
    return page.goto(url);
  });
  assert.equal(response.status(), 200);
  await page.locator("#matrix .key").first().waitFor();
  const checkBoard = async (name, count) => {
    await page.getByText(name, { exact: true }).first().waitFor();
    assert.equal(await page.locator("#matrix .key").count(), count);
    console.log("Rendered", name, count, "keys at", page.url());
  };
  await checkBoard("Everglide SU66 Max", 66);
  await page.locator("#device").click();
  await page.locator('[data-demo="1"]').click();
  await checkBoard("Everglide SU75 Pro V2", 81);
  await checkDiscovery(page);
} finally {
  await browser.close();
}
