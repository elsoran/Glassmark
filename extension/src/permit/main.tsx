// Asks for the optional debugger permission, which Chrome only grants from a
// click on an extension page. Used for widths below 500 px and "Exact device".
import { render } from "preact";
import { glassCSS } from "../ui/glass.css";
import { pageCSS } from "../ui/page.css";

const style = document.createElement("style");
style.textContent = glassCSS + pageCSS;
document.head.append(style);

async function answer(granted: boolean): Promise<void> {
  await chrome.runtime.sendMessage({ t: "permitDone", granted });
  window.close();
}

function Permit() {
  return (
    <main style={{ padding: "18px 20px" }}>
      <h1>Allow narrow widths</h1>
      <p>Widths below 500 px and exact devices use Chrome's page emulation. Chrome shows a bar at the top of the window while it's on.</p>
      <div class="row">
        <button
          class="btn primary"
          onClick={async () => {
            const ok = await chrome.permissions.request({ permissions: ["debugger"] }).catch(() => false);
            await answer(ok);
          }}
        >
          Allow
        </button>
        <button class="btn" onClick={() => answer(false)}>
          Not now
        </button>
      </div>
    </main>
  );
}

render(<Permit />, document.getElementById("app")!);
