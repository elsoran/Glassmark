import { expect, test } from "@playwright/test";
import { Agent } from "../lib/agent";
import { arm, launch, openSite, overlay, waitForLink, type Env } from "../lib/harness";

let env: Env;
test.beforeEach(async () => {
  env = await launch();
});
test.afterEach(async () => {
  await env?.close();
});

const inner = (page: import("@playwright/test").Page) => page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, coarse: matchMedia("(pointer: coarse)").matches }));

test("presets below 500px emulate; steps, exact device, and restore", async () => {
  const page = await openSite(env);
  await arm(env, page);
  const link = await waitForLink(env);
  const root = overlay(page);
  const label = root.locator("[data-viewport-label]");
  const start = await inner(page);

  await page.keyboard.press("1");
  await expect.poll(async () => (await inner(page)).w).toBe(375);
  await expect(label).toContainText("375 ×");
  await expect(label).toContainText("emulated");
  await page.keyboard.press("]");
  await expect.poll(async () => (await inner(page)).w).toBe(385);
  await page.keyboard.press("[");
  await expect.poll(async () => (await inner(page)).w).toBe(375);

  // A comment made while emulated records it and still gets a screenshot.
  await page.keyboard.press("c");
  await page.mouse.click(120, 60);
  const composer = root.getByRole("dialog", { name: "New comment" });
  await composer.locator("textarea").fill("Heading wraps on phones");
  await composer.locator("textarea").press("Enter");
  await expect(root.locator(".pin")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("s");
  await expect(root.getByText("Sent 1 item")).toBeVisible();
  const agent = new Agent(link);
  const [id] = Agent.ids((await agent.index()).text);
  const details = (await agent.get(`items/${id}`)).text;
  expect(details).toMatch(/viewport 375×\d+ @1x, emulated/);
  expect(details).toContain(`Images: items/${id}/crop.png`);

  // W: exact width as a device (pixel ratio, touch, mobile layout).
  await page.keyboard.press("w");
  const dlg = root.getByRole("dialog", { name: "Exact width" });
  await dlg.getByRole("checkbox").check();
  await dlg.locator("input[type=number]").fill("390");
  await dlg.locator("input[type=number]").press("Enter");
  await expect.poll(() => inner(page)).toMatchObject({ w: 390, dpr: 3, coarse: true });
  await expect(label).toContainText("device");

  // 0 restores the original viewport and ends emulation.
  await page.keyboard.press("0");
  await expect.poll(() => inner(page)).toMatchObject({ w: start.w, dpr: start.dpr, coarse: false });
  await expect(label).not.toContainText("emulated");
  expect(await page.evaluate(() => (window as unknown as { pageKeys: string[] }).pageKeys)).toEqual([]);
});

test("widths the window can reach resize the window", async () => {
  // Under Xvfb without a window manager innerWidth doesn't follow window resizes (spike 3).
  test.skip(process.platform === "linux" && !process.env.E2E_WINDOW_SIZING, "window sizing is checked on macOS and Windows");
  const page = await openSite(env);
  await arm(env, page);
  await waitForLink(env);
  const label = overlay(page).locator("[data-viewport-label]");
  await page.keyboard.press("3");
  await expect.poll(async () => (await inner(page)).w).toBe(768);
  await expect(label).not.toContainText("emulated");
  await page.keyboard.press("1");
  await expect.poll(async () => (await inner(page)).w).toBe(375);
  // Back to a window width from emulation (kept under 1024 px: Windows runners have a 1024×768 screen).
  await page.keyboard.press("w");
  const dlg = overlay(page).getByRole("dialog", { name: "Exact width" });
  await dlg.locator("input[type=number]").fill("640");
  try {
    await dlg.locator("input[type=number]").press("Enter");
    await expect.poll(async () => (await inner(page)).w, { timeout: 10_000 }).toBe(640);
  } catch (e) {
    const win = await env.sw.evaluate(async () => (await chrome.windows.getAll()).map((w) => [w.width, w.height, w.left, w.top, w.state]));
    const toast = await overlay(page).locator(".toast").textContent({ timeout: 1000 }).catch(() => "");
    throw new Error(`${(e as Error).message}\nwindows ${JSON.stringify(win)} toast ${toast}`);
  }
  await expect(label).not.toContainText("emulated");
});
