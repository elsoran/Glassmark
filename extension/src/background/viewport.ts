// Viewport control (spec 5.3). Widths the window can reach use
// chrome.windows.update; narrower widths and "Exact device" use debugger
// emulation (Chrome won't size a window below 500 px inner width, spike 3).
import type { Action } from "../shared/keys";

export const MIN_WINDOW_WIDTH = 500;
const MIN_WIDTH = 200;
const MAX_WIDTH = 4000;

export interface Inner {
  width: number;
  height: number;
}

export interface ViewportState {
  emulated: boolean;
  mobile: boolean;
}

export type ViewportOp =
  | { kind: Action; inner: Inner }
  | { kind: "set"; width: number; device?: boolean; inner: Inner }
  | { kind: "drag"; width: number; inner: Inner };

interface Emulation {
  width: number;
  height: number;
  mobile: boolean;
  dpr: number;
}

const emulated = new Map<number, Emulation>(); // tabId
const original = new Map<number, Inner>(); // windowId → inner size before the first change
const windowInner = new Map<number, Inner>(); // windowId → the window's own (un-emulated) inner size
/** Window frame size: outer minus inner. */
const frame = (outer: number, inner: number) => Math.max(0, outer - inner);

/** Target inner size for an op, from the current inner size and presets. */
export function target(op: ViewportOp, presets: number[], cur: Inner): { width: number; height: number; device: boolean } | "restore" | null {
  const clamp = (w: number) => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(w)));
  switch (op.kind) {
    case "set":
    case "drag":
      return { width: clamp(op.width), height: cur.height, device: op.kind === "set" && !!op.device };
    case "viewportRestore":
      return "restore";
    case "narrow10":
      return { width: clamp(cur.width - 10), height: cur.height, device: false };
    case "widen10":
      return { width: clamp(cur.width + 10), height: cur.height, device: false };
    case "narrow100":
      return { width: clamp(cur.width - 100), height: cur.height, device: false };
    case "widen100":
      return { width: clamp(cur.width + 100), height: cur.height, device: false };
    case "swap":
      return { width: clamp(cur.height), height: Math.max(MIN_WIDTH, Math.round(cur.width)), device: false };
    default: {
      const m = /^preset([1-6])$/.exec(op.kind);
      if (!m) return null;
      const w = presets[Number(m[1]) - 1];
      return w ? { width: clamp(w), height: cur.height, device: false } : null;
    }
  }
}

/** DPR for "Exact device": phone-sized widths get 3, tablets 2. */
export function deviceDpr(width: number): number {
  return width <= 480 ? 3 : 2;
}

export function stateOf(tabId: number | undefined): ViewportState {
  const e = tabId === undefined ? undefined : emulated.get(tabId);
  return { emulated: !!e, mobile: !!e?.mobile };
}

export function isEmulated(tabId: number | undefined): boolean {
  return tabId !== undefined && emulated.has(tabId);
}

async function hasDebugger(): Promise<boolean> {
  return chrome.permissions.contains({ permissions: ["debugger"] });
}

async function send<T = unknown>(tabId: number, method: string, params?: object): Promise<T> {
  return (await chrome.debugger.sendCommand({ tabId }, method, params)) as T;
}

async function emulate(tabId: number, e: Emulation): Promise<void> {
  if (!emulated.has(tabId)) await chrome.debugger.attach({ tabId }, "1.3");
  emulated.set(tabId, e);
  await send(tabId, "Emulation.setDeviceMetricsOverride", { width: e.width, height: e.height, deviceScaleFactor: e.mobile ? e.dpr : 0, mobile: e.mobile });
  await send(tabId, "Emulation.setTouchEmulationEnabled", { enabled: e.mobile, maxTouchPoints: e.mobile ? 5 : 1 });
}

export async function stopEmulation(tabId: number): Promise<void> {
  if (!emulated.has(tabId)) return;
  emulated.delete(tabId);
  try {
    await send(tabId, "Emulation.clearDeviceMetricsOverride");
    await send(tabId, "Emulation.setTouchEmulationEnabled", { enabled: false });
    await chrome.debugger.detach({ tabId });
  } catch {
    /* already detached */
  }
}

/** A screenshot of the emulated viewport (captureVisibleTab would show the whole window). */
export async function captureEmulated(tabId: number): Promise<string> {
  const r = await send<{ data: string }>(tabId, "Page.captureScreenshot", { format: "png" });
  return `data:image/png;base64,${r.data}`;
}

/** The page's inner size, read from the tab itself. */
async function measure(tabId: number): Promise<Inner | null> {
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => ({ width: innerWidth, height: innerHeight }) });
    return (r?.result as Inner | undefined) ?? null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until the window reports `state`, up to about a second. */
async function waitForState(windowId: number, state: string): Promise<void> {
  for (let i = 0; i < 10; i++) {
    if ((await chrome.windows.get(windowId)).state === state) break;
    await sleep(100);
  }
}

/**
 * Size the window so the page's inner size is `inner`. A maximized,
 * fullscreen or minimized window is restored first; Windows applies that
 * restore asynchronously and drops a size change made before it finishes,
 * so wait for it. The frame (outer − inner) is measured from the page and
 * the result is checked, with up to two corrections (side panels, scrollbars
 * and OS borders all change the frame).
 */
async function resizeWindow(windowId: number, tabId: number, inner: Inner, cur: Inner): Promise<Inner> {
  const win = await chrome.windows.get(windowId);
  if (win.state && win.state !== "normal") {
    await chrome.windows.update(windowId, { state: "normal" });
    await waitForState(windowId, "normal");
    await sleep(150);
  }
  let now = (await measure(tabId)) ?? cur;
  for (let attempt = 0; attempt < 3; attempt++) {
    const w = await chrome.windows.get(windowId);
    await chrome.windows.update(windowId, {
      width: inner.width + frame(w.width ?? now.width, now.width),
      height: inner.height + frame(w.height ?? now.height, now.height),
    });
    await sleep(150);
    now = (await measure(tabId)) ?? inner;
    if (Math.abs(now.width - inner.width) <= 1 && Math.abs(now.height - inner.height) <= 1) return now;
  }
  if (Math.abs(now.width - inner.width) > 1) {
    throw new Error(`the window stayed ${now.width} px wide (asked for ${inner.width})`);
  }
  return now;
}

/**
 * Apply a viewport op to a tab. `inner` is the page's current inner size as
 * the content script sees it (emulated size while emulating). Returns the new
 * state, or `needsPermission` when emulation needs the debugger permission.
 */
export async function viewportOp(
  tab: chrome.tabs.Tab | undefined,
  op: ViewportOp,
  presets: number[],
): Promise<ViewportState & { error?: string; needsPermission?: boolean }> {
  if (tab?.id === undefined || tab.windowId === undefined) return { ...stateOf(undefined), error: "no tab" };
  const tabId = tab.id;
  const windowId = tab.windowId;
  const em = emulated.get(tabId);
  const t = target(op, presets, op.inner);
  if (!t) return stateOf(tabId);
  // Without emulation the page's inner size is the window's; remember it,
  // because the content script only sees the emulated size while emulating.
  if (!em) windowInner.set(windowId, { ...op.inner });
  if (!original.has(windowId)) original.set(windowId, { ...(windowInner.get(windowId) ?? op.inner) });
  const sizeWindow = async (to: Inner) => {
    const got = await resizeWindow(windowId, tabId, to, windowInner.get(windowId) ?? op.inner);
    windowInner.set(windowId, { ...got });
  };
  try {
    if (t === "restore") {
      await stopEmulation(tabId);
      const o = original.get(windowId);
      const now = windowInner.get(windowId);
      if (o && now && (o.width !== now.width || o.height !== now.height)) await sizeWindow(o);
      original.delete(windowId);
      return stateOf(tabId);
    }
    if (t.width >= MIN_WINDOW_WIDTH && !t.device) {
      if (em) {
        // Spike 3: after detaching, the page reports its real size only a moment later.
        await stopEmulation(tabId);
        await new Promise((r) => setTimeout(r, 150));
        const real = await measure(tabId);
        if (real) windowInner.set(windowId, real);
      }
      // Keep the window's real height unless swapping: while emulating, the
      // page's height is the emulated one, and the debugging bar takes room.
      const height = op.kind === "swap" ? t.height : (windowInner.get(windowId)?.height ?? t.height);
      await sizeWindow({ width: t.width, height });
      return stateOf(tabId);
    }
    if (!(await hasDebugger())) return { ...stateOf(tabId), needsPermission: true };
    listenForDetach();
    await emulate(tabId, { width: t.width, height: t.height, mobile: t.device, dpr: t.device ? deviceDpr(t.width) : 0 });
    return stateOf(tabId);
  } catch (e) {
    await stopEmulation(tabId).catch(() => {});
    return { ...stateOf(tabId), error: String(e instanceof Error ? e.message : e) };
  }
}

let detachListener = false;
/** chrome.debugger exists only once the optional permission is granted. */
function listenForDetach(): void {
  if (detachListener || !chrome.debugger) return;
  detachListener = true;
  chrome.debugger.onDetach.addListener((src) => {
    if (src.tabId !== undefined && emulated.delete(src.tabId)) onDetached?.(src.tabId);
  });
}

/** Called when the user closes the debugging bar (emulation ends). */
export let onDetached: ((tabId: number) => void) | undefined;
export function setOnDetached(fn: (tabId: number) => void): void {
  onDetached = fn;
}

globalThis.chrome?.tabs?.onRemoved.addListener((tabId) => emulated.delete(tabId));
