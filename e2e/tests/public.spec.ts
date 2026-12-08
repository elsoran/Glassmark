import { expect, test } from "@playwright/test";
import { Agent } from "../lib/agent";
import { arm, launch, overlay, waitForLink, type Env } from "../lib/harness";

// A real public page (definition of done 2). Skipped where the network is closed.
const URL_ = process.env.E2E_PUBLIC_URL ?? "https://example.com/";

let env: Env;
test.afterEach(async () => {
  await env?.close();
});

test("comment and pick on a real public page", async () => {
  const reachable = await fetch(URL_, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok).catch(() => false);
  test.skip(!reachable, `${URL_} is not reachable from here`);
  env = await launch();
  const page = env.ctx.pages()[0] ?? (await env.ctx.newPage());
  await page.goto(URL_);
  await page.bringToFront();
  await arm(env, page);
  const link = await waitForLink(env);
  const root = overlay(page);
  await page.keyboard.press("p");
  const h1 = (await page.locator("h1").boundingBox())!;
  await page.mouse.move(h1.x + 10, h1.y + 10);
  await expect(root.locator(".hover-label")).toHaveText(/^h1 /);
  await page.mouse.click(h1.x + 10, h1.y + 10);
  const composer = root.getByRole("dialog", { name: "New comment" });
  await composer.locator("textarea").fill("Make the heading friendlier");
  await composer.locator("textarea").press("Enter");
  await expect(root.locator(".pin")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("s");
  await expect(root.getByText("Sent 1 item")).toBeVisible();
  const agent = new Agent(link);
  const [id] = Agent.ids((await agent.index()).text);
  const details = (await agent.get(`items/${id}`)).text;
  expect(details).toContain(`Page: ${URL_}`);
  expect(details).toMatch(/Target: <page>[^\n]*h1/);
  expect(details).toContain(`Images: items/${id}/crop.png`);
});
