import { describe, expect, it } from "vitest";
import { deviceDpr, fit, target } from "../src/background/viewport";

const presets = [375, 430, 768, 1024, 1280, 1440];
const cur = { width: 1280, height: 800 };

describe("viewport targets", () => {
  it("maps presets, steps and swap", () => {
    expect(target({ kind: "preset1", inner: cur }, presets, cur)).toEqual({ width: 375, height: 800, device: false });
    expect(target({ kind: "preset6", inner: cur }, presets, cur)).toEqual({ width: 1440, height: 800, device: false });
    expect(target({ kind: "narrow10", inner: cur }, presets, cur)).toEqual({ width: 1270, height: 800, device: false });
    expect(target({ kind: "widen100", inner: cur }, presets, cur)).toEqual({ width: 1380, height: 800, device: false });
    expect(target({ kind: "swap", inner: cur }, presets, cur)).toEqual({ width: 800, height: 1280, device: false });
    expect(target({ kind: "viewportRestore", inner: cur }, presets, cur)).toBe("restore");
  });
  it("clamps widths and honours exact device", () => {
    expect(target({ kind: "set", width: 50, inner: cur }, presets, cur)).toEqual({ width: 200, height: 800, device: false });
    expect(target({ kind: "set", width: 390, device: true, inner: cur }, presets, cur)).toEqual({ width: 390, height: 800, device: true });
    const small = { width: 250, height: 800 };
    expect(target({ kind: "narrow100", inner: small }, presets, small)).toEqual({ width: 200, height: 800, device: false });
    expect(target({ kind: "preset4", inner: cur }, [375, 430, 768], cur)).toBeNull();
  });
  it("uses phone and tablet pixel ratios", () => {
    expect(deviceDpr(390)).toBe(3);
    expect(deviceDpr(820)).toBe(2);
  });
  it("fits wide widths into the tab by scaling", () => {
    const real = { width: 1000, height: 700 };
    expect(fit({ width: 375, height: 700, device: false }, real, false)).toEqual({ width: 375, height: 700, mobile: false, dpr: 0, scale: 1 });
    expect(fit({ width: 1440, height: 700, device: false }, real, false)).toEqual({ width: 1440, height: 1008, mobile: false, dpr: 0, scale: 1000 / 1440 });
    expect(fit({ width: 390, height: 700, device: true }, real, false)).toMatchObject({ mobile: true, dpr: 3, scale: 1 });
    expect(fit({ width: 700, height: 1000, device: false }, real, true)).toMatchObject({ width: 700, height: 1000 });
  });
});
