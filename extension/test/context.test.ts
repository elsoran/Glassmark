import { describe, expect, it } from "vitest";
import { accessibleName, elementContext, looksGenerated, looksUtility, selectorFor } from "../src/content/context";

describe("selectorFor", () => {
  it("follows the spec's priority and stays unique", () => {
    document.body.innerHTML = `
      <button data-testid="save" id="save-btn">Save</button>
      <div id="main"><span>One</span><span>Two</span></div>
      <a role="link" aria-label="Home">x</a>
      <div class="card-body css-1x2y3z p-4">A</div><div class="card-body">B</div>
      <ul><li>a</li><li>b</li></ul>`;
    expect(selectorFor(document.querySelector("button")!)).toBe('[data-testid="save"]');
    expect(selectorFor(document.getElementById("main")!)).toBe("#main");
    expect(selectorFor(document.querySelector("a")!)).toBe('[role="link"][aria-label="Home"]');
    const li = document.querySelectorAll("li")[1];
    const s = selectorFor(li);
    expect(document.querySelectorAll(s)).toHaveLength(1);
    expect(document.querySelector(s)).toBe(li);
    const b = document.querySelectorAll(".card-body")[1];
    expect(document.querySelector(selectorFor(b))).toBe(b);
  });

  it("keeps paths through deeply nested markup short", () => {
    const deep = "<div>".repeat(30) + "<section><p>one</p><p>two</p></section>" + "</div>".repeat(30);
    document.body.innerHTML = deep + "<p>three</p>";
    const p = document.querySelectorAll("section p")[1];
    const s = selectorFor(p);
    expect(document.querySelectorAll(s)).toHaveLength(1);
    expect(document.querySelector(s)).toBe(p);
    expect(s.length).toBeLessThan(60);
  });

  it("skips generated ids", () => {
    document.body.innerHTML = `<div id="r1234567"><p>x</p></div>`;
    expect(selectorFor(document.querySelector("div")!)).not.toContain("#r1234567");
  });
});

describe("class heuristics", () => {
  it("flags hashed and utility classes", () => {
    for (const c of ["css-1x2y3z", "sc-bdVaJa", "Button_root__a1B2c", "_3xYz9", "x1234567"]) expect(looksGenerated(c), c).toBe(true);
    for (const c of ["card", "ticket-form", "actions", "nav-item"]) expect(looksGenerated(c), c).toBe(false);
    for (const c of ["p-4", "md:flex", "text-sm", "w-[200px]", "hidden"]) expect(looksUtility(c), c).toBe(true);
    expect(looksUtility("card")).toBe(false);
  });
});

describe("elementContext", () => {
  it("records name, role, text, ancestors and trims HTML", () => {
    document.body.innerHTML = `<form class="ticket-form"><div class="actions"><button data-testid="ticket-save">Save changes</button><script>x</script></div></form>`;
    const ctx = elementContext(document.querySelector("button")!);
    expect(ctx.tag).toBe("button");
    expect(ctx.name).toBe("Save changes");
    expect(ctx.role).toBe("button");
    expect(ctx.ancestors?.slice(0, 2)).toEqual(["div.actions", "form.ticket-form"]);
    expect(ctx.attributes?.["data-testid"]).toBe("ticket-save");
    const big = document.createElement("div");
    big.innerHTML = "<p>" + "x".repeat(5000) + "</p><script>secret()</script>";
    document.body.append(big);
    const c2 = elementContext(big);
    expect(c2.outerHTML!.length).toBeLessThanOrEqual(2048);
    expect(c2.outerHTML).not.toContain("secret()");
  });

  it("computes accessible names from labels", () => {
    document.body.innerHTML = `<label for="s">Subject</label><input id="s">`;
    expect(accessibleName(document.querySelector("input")!)).toBe("Subject");
  });
});
