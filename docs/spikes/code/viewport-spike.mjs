// Spike: smallest inner width reachable with chrome.windows.update vs debugger emulation.
// Run headed (xvfb-run on Linux). Usage: node viewport-spike.mjs
import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";

const srv = http.createServer((_, res) => { res.setHeader("content-type", "text/html"); res.end(_.url.includes("meta") ? "<meta name=viewport content=\"width=device-width\"><h1>meta</h1>" : "<h1>viewport spike</h1>"); }).listen(0, "127.0.0.1");
await new Promise((r) => srv.once("listening", r));

const ext = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "ext");
const udd = fs.mkdtempSync(path.join(os.tmpdir(), "vp-udd-"));
const ctx = await chromium.launchPersistentContext(udd, {
  executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  headless: false, viewport: null,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--window-size=1280,800"],
});
let [sw] = ctx.serviceWorkers();
sw ??= await ctx.waitForEvent("serviceworker");
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto(`http://127.0.0.1:${srv.address().port}/`);
await page.bringToFront();
const windowResults = [];
for (const w of [1440, 1024, 768, 500, 430, 400, 375, 320, 200, 100]) {
  windowResults.push(await sw.evaluate((w) => globalThis.setWindowWidth(w), w));
}
const emu = {
  desktop320: await sw.evaluate(() => globalThis.emulate(320, 640, 1, false)),
  mobile375NoMeta: await sw.evaluate(() => globalThis.emulate(375, 812, 3, true)),
};
await page.goto(`http://127.0.0.1:${srv.address().port}/meta`);
emu.mobile375Meta = await sw.evaluate(() => globalThis.emulate(375, 812, 3, true));
await ctx.close();
srv.close();
console.log(JSON.stringify({ platform: process.platform, windowResults, emu }, null, 1));
