import { describe, expect, it } from "vitest";
import { isULID, ulid } from "../src/shared/ulid";
import { contrast, legibleAlpha, parseColor } from "../src/ui/contrast";
import { errorCaptureOn, withDefaults } from "../src/shared/settings";
import { sortForList, type Item } from "../src/shared/item";
import { detectOS, installCommand } from "../src/ui/install";

describe("ulid", () => {
  it("is 26 Crockford chars and time-ordered", () => {
    const a = ulid(1000);
    const b = ulid(2000);
    expect(isULID(a)).toBe(true);
    expect(a < b).toBe(true);
    expect(ulid(0, () => new Uint8Array(10))).toBe("0".repeat(26));
  });
});

describe("contrast guardrail", () => {
  it("raises alpha over dark pages, caps at 0.9", () => {
    const text: [number, number, number] = [17, 21, 28];
    const white: [number, number, number] = [255, 255, 255];
    expect(legibleAlpha(text, white, white, 0.55)).toBe(0.55);
    // Dark glass with light text over a white page needs more opacity.
    const a = legibleAlpha([241, 243, 246], [24, 26, 30], white, 0.55);
    expect(a).toBeGreaterThan(0.55);
    expect(a).toBeLessThanOrEqual(0.9);
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 0);
    expect(parseColor("rgba(1, 2, 3, 0.5)")).toEqual({ rgb: [1, 2, 3], a: 0.5 });
  });
});

describe("settings", () => {
  it("captures errors on localhost by default, asks elsewhere", () => {
    const s = withDefaults(undefined);
    expect(errorCaptureOn(s, "http://localhost:3000")).toBe(true);
    expect(errorCaptureOn(s, "https://staging.example.dev")).toBe(false);
    expect(errorCaptureOn({ ...s, sites: { "https://staging.example.dev": { errorCapture: true } } }, "https://staging.example.dev")).toBe(true);
  });
});

describe("list order", () => {
  it("puts questions first", () => {
    const mk = (id: string, status: Item["status"]) => ({ id, status }) as Item;
    expect(sortForList([mk("A", "sent"), mk("B", "needs_input"), mk("C", "sent")]).map((i) => i.id)).toEqual(["B", "C", "A"]);
  });
});

describe("install command", () => {
  it("picks the OS command", () => {
    expect(detectOS("Mozilla/5.0 (Windows NT 10.0)", "Win32")).toBe("windows");
    expect(detectOS("Mozilla/5.0 (Macintosh)", "MacIntel")).toBe("mac");
    expect(detectOS("Mozilla/5.0 (X11; Linux x86_64)", "Linux x86_64")).toBe("linux");
    expect(installCommand("windows")).toMatch(/^irm https:\/\/.+\/install\.ps1 \| iex$/);
    expect(installCommand("linux")).toMatch(/^curl -fsSL https:\/\/.+\/install\.sh \| sh$/);
  });
});
