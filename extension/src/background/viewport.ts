// Viewport control (spec 5.3). Every width is rendered inside the tab with
// debugger emulation; the browser window is never resized. Widths wider than
// the tab are scaled down to fit.
import type { Action } from "../shared/keys";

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
  scale: number;
}

const emulated = new Map<number, Emulation>(); // tabId
const tabInner = new Map<number, Inner>(); // tabId → the tab's own (un-emulated) inner size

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
  await send(tabId, "Emulation.setDeviceMetricsOverride", {
    width: e.width,
    height: e.height,
    deviceScaleFactor: e.mobile ? e.dpr : 0,
    mobile: e.mobile,
    scale: e.scale,
  });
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

/**
 * Emulation for a target size inside a tab of `real` size: wider than the
 * tab is scaled down to fit, and the height then grows so the scaled page
 * still fills the tab (unless an explicit height was asked for by swapping).
 */
export function fit(t: { width: number; height: number; device: boolean }, real: Inner, keepHeight: boolean): Emulation {
  const scale = t.width > real.width ? real.width / t.width : 1;
  const height = keepHeight ? t.height : Math.round(real.height / scale);
  return { width: t.width, height, mobile: t.device, dpr: t.device ? deviceDpr(t.width) : 0, scale };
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
  if (tab?.id === undefined) return { ...stateOf(undefined), error: "no tab" };
  const tabId = tab.id;
  const em = emulated.get(tabId);
  // The content script sees the emulated size while emulating, so remember
  // the tab's own size from before.
  if (!em) tabInner.set(tabId, { ...op.inner });
  const real = tabInner.get(tabId) ?? op.inner;
  const t = target(op, presets, em ? { width: em.width, height: em.height } : op.inner);
  if (!t) return stateOf(tabId);
  try {
    if (t === "restore") {
      await stopEmulation(tabId);
      return stateOf(tabId);
    }
    if (!(await hasDebugger())) return { ...stateOf(tabId), needsPermission: true };
    listenForDetach();
    await emulate(tabId, fit(t, real, op.kind === "swap"));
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

globalThis.chrome?.tabs?.onRemoved.addListener((tabId) => {
  emulated.delete(tabId);
  tabInner.delete(tabId);
});
