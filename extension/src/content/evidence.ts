// Screenshots and errors attached to new items (spec 6.1, 6.3) — step 4.
import type { CapturedError, Item, Viewport } from "../shared/item";

export interface Evidence {
  screenshots: { role: "crop" | "before" | "after"; dataUrl: string; width: number; height: number }[];
  errors: CapturedError[];
}

export function currentViewport(): Viewport {
  return {
    width: innerWidth,
    height: innerHeight,
    dpr: devicePixelRatio,
    zoom: 1,
    emulated: false,
    mobile: false,
    colorScheme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  };
}

export async function collectEvidence(_item: Item, _point: { x: number; y: number } | null, _el: Element | null): Promise<Evidence> {
  return { screenshots: [], errors: [] };
}
