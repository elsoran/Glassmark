import { describe, expect, it } from "vitest";
import { newPanelToken, panelAllowed, panelParams, panelURL } from "../src/shared/panel";

describe("panel frame guard", () => {
  const token = newPanelToken();
  const url = new URL(panelURL("chrome-extension://abc/sidepanel/index.html", 42, token));

  it("round-trips the tab and token through the URL", () => {
    const p = panelParams(url, true);
    expect(p).toEqual({ tabId: 42, token, framed: true });
    expect(panelAllowed(p, token)).toBe(true);
  });

  it("tokens are long and fresh", () => {
    expect(token).toMatch(/^[0-9a-f]{48}$/);
    expect(newPanelToken()).not.toBe(token);
  });

  it("refuses a framed panel without the registered token", () => {
    expect(panelAllowed(panelParams(url, true), undefined)).toBe(false);
    expect(panelAllowed(panelParams(url, true), newPanelToken())).toBe(false);
    expect(panelAllowed(panelParams({ search: "?tab=42", hash: "" }, true), "")).toBe(false);
    expect(panelAllowed(panelParams({ search: "", hash: `#${token}` }, true), token)).toBe(false);
    expect(panelAllowed(panelParams({ search: "?tab=42", hash: "#short" }, true), "short")).toBe(false);
  });

  it("allows the panel as a top-level extension tab", () => {
    expect(panelAllowed(panelParams({ search: "", hash: "" }, false), undefined)).toBe(true);
  });
});
