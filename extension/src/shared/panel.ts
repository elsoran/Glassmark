// The panel page (sidepanel/index.html) runs in two places: inside the in-page
// slide-over, as an iframe in the overlay's shadow root, and as a plain tab
// (?tab=<id>, used by tests and when the page can't host the overlay).
//
// The page is web-accessible so the overlay can frame it, which means any site
// could frame it too. A framed panel therefore renders only with the token the
// overlay registered for its tab with the service worker.

export interface PanelParams {
  /** The tab the panel is about, if pinned. */
  tabId: number | null;
  /** The token in the URL fragment, if any. */
  token: string;
  /** Running inside a frame (the slide-over, or someone else's page). */
  framed: boolean;
}

export function panelURL(base: string, tabId: number, token: string): string {
  return `${base}?tab=${tabId}#${encodeURIComponent(token)}`;
}

export function panelParams(loc: { search: string; hash: string }, framed: boolean): PanelParams {
  const tab = Number(new URLSearchParams(loc.search).get("tab"));
  return {
    tabId: Number.isInteger(tab) && tab > 0 ? tab : null,
    token: decodeURIComponent(loc.hash.replace(/^#/, "")),
    framed,
  };
}

/** A fresh, unguessable token for one overlay's panel frame. */
export function newPanelToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** Whether a framed panel may render: the token must match the one its tab registered. */
export function panelAllowed(p: PanelParams, registered: string | undefined): boolean {
  if (!p.framed) return true;
  return p.tabId !== null && !!registered && p.token.length >= 32 && p.token === registered;
}
