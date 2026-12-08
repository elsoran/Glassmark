// Tiny observable store for the overlay.
import { useEffect, useState } from "preact/hooks";
import type { Item, Chip } from "../shared/item";
import type { Snapshot } from "../shared/messages";
import { withDefaults } from "../shared/settings";

export type Mode = "mouse" | "comment" | "pick" | "draw" | "text";

export interface DraftTarget {
  el: Element;
  x: number; // viewport point
  y: number;
  extra?: Element[]; // pick: shift+click additions
}

export interface OverlayState {
  mode: Mode;
  snapshot: Snapshot;
  items: Item[];
  draft: (DraftTarget & { kind: Item["kind"]; comment: string; chip?: Chip }) | null;
  openItem: string | null;
  hidden: boolean;
  help: boolean;
  toast: string | null;
  passNext: boolean;
}

type Listener = () => void;

export class Store {
  host!: HTMLElement;
  /** Saves in flight (screenshots take a moment); Send waits for them. */
  saving = new Set<Promise<unknown>>();
  track<T>(p: Promise<T>): Promise<T> {
    this.saving.add(p);
    const done = () => this.saving.delete(p);
    p.then(done, done);
    return p;
  }
  state: OverlayState = {
    mode: "mouse",
    snapshot: { app: "unknown", session: null, settings: withDefaults(undefined) },
    items: [],
    draft: null,
    openItem: null,
    hidden: false,
    help: false,
    toast: null,
    passNext: false,
  };
  private listeners = new Set<Listener>();

  set(patch: Partial<OverlayState> | ((s: OverlayState) => Partial<OverlayState>)): void {
    const p = typeof patch === "function" ? patch(this.state) : patch;
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l();
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export function useStore(store: Store): OverlayState {
  const [, force] = useState(0);
  useEffect(() => store.subscribe(() => force((n) => n + 1)), [store]);
  return store.state;
}
