import { describe, expect, it } from "vitest";
import { fit, toPixels } from "../src/background/capture";
import { cropRect } from "../src/content/evidence";

describe("screenshot geometry", () => {
  it("pads targets by 24px and clamps to the viewport", () => {
    expect(cropRect({ x: 100, y: 100, width: 50, height: 20 }, null, 1000, 800)).toEqual({ x: 76, y: 76, width: 98, height: 68 });
    expect(cropRect({ x: 0, y: 0, width: 50, height: 20 }, null, 1000, 800)).toEqual({ x: 0, y: 0, width: 74, height: 44 });
  });
  it("uses 600×400 around a comment point", () => {
    expect(cropRect(null, { x: 500, y: 400 }, 1280, 900)).toEqual({ x: 200, y: 200, width: 600, height: 400 });
    expect(cropRect(null, { x: 10, y: 10 }, 1280, 900)).toEqual({ x: 0, y: 0, width: 310, height: 210 });
  });
  it("maps CSS px to image px (DPR × zoom) and caps the long edge at 1600", () => {
    expect(toPixels({ x: 10, y: 10, width: 100, height: 50 }, 2, 4000, 4000)).toEqual({ x: 20, y: 20, width: 200, height: 100 });
    expect(toPixels({ x: 1900, y: 0, width: 200, height: 50 }, 1, 2000, 1000)).toEqual({ x: 1900, y: 0, width: 100, height: 50 });
    expect(fit(3200, 1000)).toEqual({ width: 1600, height: 500 });
    expect(fit(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
