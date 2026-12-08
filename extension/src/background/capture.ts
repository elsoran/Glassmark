// Screenshots (spec 6.1) — implemented in step 4.
export async function capture(_tab: chrome.tabs.Tab | undefined, _rect: unknown, _dpr: number): Promise<{ error: string }> {
  return { error: "not implemented" };
}
