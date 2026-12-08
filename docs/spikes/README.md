# Spike results

Run on 2026-12-08 with Chrome for Testing 158 and cloudflared 2026.12.0. Linux ran locally and on GitHub's `ubuntu-latest`; macOS (`macos-latest`, arm64) and Windows (`windows-latest`) ran on GitHub Actions (`.github/workflows/spikes.yml`). Harnesses are in `code/`.

## 1. Native host registration and launch

Harness: `code/nm-spike.mjs` loads `code/ext` into a throwaway profile and talks to `code/nmhost` (a Go echo host).

| | Linux | macOS | Windows |
|---|---|---|---|
| Host found via | `<user-data-dir>/NativeMessagingHosts/` | `<user-data-dir>/NativeMessagingHosts/` | `HKCU\Software\Google\Chrome\NativeMessagingHosts\<name>` |
| First launch to first reply | 50–100 ms | 58 ms | 134 ms |
| Arguments | origin | origin | origin, `--parent-window=0` |
| 8 MiB message ext → host | ok | ok | ok |
| > 1 MB message host → ext | port error, host killed | same | same |
| Wrong extension ID in `allowed_origins` | "Access … forbidden", host never starts | same | (see note) |
| Browser quits | host gets stdin EOF | — | stdin EOF |

Findings:
- The per-user manifest directory is the browser's **user data directory** + `NativeMessagingHosts`. With a custom `--user-data-dir` Chrome does not read `~/.config/google-chrome-for-testing/…` or `~/Library/Application Support/Google/ChromeForTesting/…`. For real installs that means `~/.config/google-chrome/NativeMessagingHosts/` etc. (the default user data dir), as the spec says; for e2e, write the manifest into the test profile's directory.
- On Windows, Chrome for Testing reads the `Google\Chrome` registry key, not a `Chrome for Testing` key. The bridge ignores `--parent-window`.
- The wrong-ID run on Windows used an unregistered key, so it only showed "not found"; the "forbidden" result on Linux and macOS is Chrome's check, which is OS-independent. The bridge also checks the origin argument itself (tested in Go).
- Go's `os.Stdin`/`os.Stdout` are raw handles on Windows: no text-mode translation, so no `_setmode` call is needed.

## 2. Quick tunnel

Harness: `code/tunnel` starts a loopback server, runs `cloudflared tunnel --no-autoupdate --url http://127.0.0.1:<port>`, reads the URL from stderr, fetches through it, holds a 45 s request, stops cloudflared and fetches again.

| | Linux | macOS | Windows |
|---|---|---|---|
| URL printed | 3.3 s | 2.8–3.8 s | 2.9–3.6 s |
| Reachable from the same machine | 6.7 s | 6.5 s with direct DNS probe (63 s+ and failing without) | 9.6 s with the IPv4-first probe |
| 45 s long-poll through the tunnel | 200 | 200 | 200 |
| After cloudflared stops | 502 | 502 | 502 |

Findings:
- **macOS caches the NXDOMAIN** if anything looks the hostname up before Cloudflare publishes it. A probe through the system resolver poisoned the cache for over a minute. The bridge therefore probes by resolving through `1.1.1.1` directly (Cloudflare, already the tunnel's operator) and connecting to that IP with the hostname as SNI, and only shows the link once that probe succeeds. Then the system resolver works at once.
- Windows runners have no IPv6 route; the probe resolves IPv4 first.
- One Linux run got no URL within 60 s (quick tunnel creation failed). The tunnel manager retries with backoff, as the spec's "no uptime guarantee" requires.
- After stop, the hostname answers 502 from Cloudflare, so an old link fails immediately; old secrets are 404 anyway.
- A CLI agent on the same machine reaches the link with plain `curl`.
- **Cloud sandbox:** the sandbox this build runs in blocks `*.trycloudflare.com` at its egress proxy (`CONNECT … 403`). That is exactly the allowlist case in spec section 4; the README must tell users to allow `*.trycloudflare.com`. A sandbox with that domain allowed is still to be verified (see the step report).

## 3. Minimum window width vs debugger emulation

Harness: `code/viewport-spike.mjs` (headed; Xvfb on Linux).

| | Linux | macOS | Windows |
|---|---|---|---|
| Smallest window width | 500 | 500 | 516 outer |
| Smallest inner width | 500 | 500 | 500 |
| outer − inner | 0 (no WM under Xvfb) | 0 | 16 |
| `Emulation.setDeviceMetricsOverride` 320 px | 320 | 320 | 320 |

Findings:
- Chrome won't make a window narrower than 500 px inner width on any OS. Presets 375 and 430 always need debugger emulation; 768 and up use `chrome.windows.update`. The extension sets window widths ≥ 500 and emulates below that.
- The outer − inner offset is OS- and theme-dependent (0 on macOS, 16 on Windows); measure it per window as the spec says.
- With `mobile: true`, pages without `<meta name=viewport>` lay out at 980 px (normal mobile behaviour). "Exact device" keeps that; plain narrow widths use `mobile: false` so the page is laid out at exactly the chosen width.
- Clear the override (`Emulation.clearDeviceMetricsOverride`) before detaching and re-measure on the next frame: the page reports the old size for a moment after detach.
- Under Xvfb without a window manager, `innerWidth` sometimes doesn't follow window resizes; e2e checks window-range sizing on macOS/Windows and emulation everywhere.
