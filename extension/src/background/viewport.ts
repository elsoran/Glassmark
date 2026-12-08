// Viewport control (spec 5.3) — implemented in step 7.
export async function viewportOp(_tab: chrome.tabs.Tab | undefined, _op: unknown): Promise<{ error: string }> {
  return { error: "not implemented" };
}
