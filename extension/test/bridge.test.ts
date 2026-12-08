import { describe, expect, it } from "vitest";
import { Bridge, type PortLike } from "../src/background/bridge";
import type { Envelope } from "../src/shared/protocol";

class FakePort implements PortLike {
  sent: Envelope[] = [];
  private msg: ((m: unknown) => void)[] = [];
  private disc: (() => void)[] = [];
  disconnected = false;
  postMessage(m: unknown) {
    this.sent.push(m as Envelope);
  }
  disconnect() {
    this.disconnected = true;
  }
  onMessage = { addListener: (cb: (m: unknown) => void) => this.msg.push(cb) };
  onDisconnect = { addListener: (cb: () => void) => this.disc.push(cb) };
  emit(m: unknown) {
    this.msg.forEach((cb) => cb(m));
  }
  drop() {
    this.disc.forEach((cb) => cb());
  }
}

const hello = { version: "t", settings: { idleMinutes: 10, allowQuestions: true, localOnly: false, retentionDays: 30 } };

function setup(lastError?: string) {
  const port = new FakePort();
  const events = { status: [] as string[], sessions: [] as unknown[], items: [] as unknown[] };
  const b = new Bridge(() => port, {
    onStatus: (s) => events.status.push(s),
    onSession: (s) => events.sessions.push(s),
    onItem: (i) => events.items.push(i),
  }, () => lastError);
  return { b, port, events };
}

describe("Bridge", () => {
  it("handshakes, correlates replies and forwards pushes", async () => {
    const { b, port, events } = setup();
    const ready = b.connect(hello);
    expect(port.sent[0]).toMatchObject({ v: 1, type: "hello", id: "r1", payload: hello });
    port.emit({ v: 1, type: "hello", id: "r1", payload: { ok: true } });
    expect(await ready).toBe(true);
    expect(b.connected).toBe(true);
    port.emit({ v: 1, type: "session.state", payload: { sessionId: "s", link: "https://x/s/y/", prompt: "p", tunnel: "up", localOnly: false, agentConnected: false, ended: false } });
    expect(b.session?.link).toBe("https://x/s/y/");
    port.emit({ v: 1, type: "item.update", payload: { id: "I" } });
    expect(events.items).toEqual([{ id: "I" }]);
    const p = b.request("item.send", { ids: ["I"] });
    port.emit({ v: 1, type: "item.send", id: "r2", payload: { ok: true, sent: ["I"] } });
    expect(await p).toEqual({ ok: true, sent: ["I"] });
    port.emit({ v: 2, type: "item.update", payload: { id: "ignored" } });
    expect(events.items).toHaveLength(1);
  });

  it("reports a missing app", async () => {
    const { b, port, events } = setup("Specified native messaging host not found.");
    const ready = b.connect(hello);
    port.drop();
    expect(await ready).toBe(false);
    expect(events.status.at(-1)).toBe("missing");
  });

  it("marks the session ended and the link dead when the port drops", async () => {
    const { b, port } = setup();
    const ready = b.connect(hello);
    port.emit({ v: 1, type: "hello", id: "r1", payload: { ok: true } });
    await ready;
    port.emit({ v: 1, type: "session.state", payload: { sessionId: "s", link: "L", prompt: "p", tunnel: "up", localOnly: false, agentConnected: false, ended: false } });
    port.drop();
    expect(b.session).toMatchObject({ ended: true, link: "", deadLinks: ["L"] });
    expect(b.connected).toBe(false);
  });

  it("ends the session by closing the port", async () => {
    const { b, port } = setup();
    const ready = b.connect(hello);
    port.emit({ v: 1, type: "hello", id: "r1", payload: { ok: true } });
    await ready;
    b.disconnect();
    expect(port.disconnected).toBe(true);
    expect(b.connected).toBe(false);
  });
});
