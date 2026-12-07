# In-Page Overlay, Corner Pet & Auto-Quote

On permitted websites, Yogi injects a Shadow DOM isolated corner companion, automatically quotes highlighted webpage text into the Side Panel composer, and renders Yogi-colored hand-drawn annotations that fade automatically without showing a dark floating working pill.

## Sub-features

- `inpage-corner-pet` renders preset shapes and custom uploaded pet images cleanly under hostile host CSS.
- `inpage-no-dark-pill` guarantees no draggable dark floating status pill (`Looking at the page...`) appears over webpages.
- `inpage-auto-quote` captures non-password page selections and forwards them to the Side Panel quote chip.
- `inpage-drawing` renders stroked SVG paths with explicit `fill="none"` in Yogi's chosen accent color and auto-fades per user setting.

## How to get to it (user POV)

- Visit any permitted `http://` or `https://` website with Yogi installed.
- Highlight text on the webpage to trigger the Side Panel quote chip.
- Ask Yogi to point at, annotate, or draw on a page or `<canvas>`.

## Driving it with verify-yogi

Preconditions:

- `node .agents/skills/verify/scripts/verify-yogi.mjs doctor` returns `"ok": true`.

- **Run full hostile-CSS Chrome E2E verification.** Run `node .agents/skills/verify/scripts/verify-yogi.mjs e2e --out /tmp/yogi-verify-e2e`.
- **Verify passing gates.** Confirm Gates `E`, `H`, `I3`, `K2` (selection auto-quote), and `K3` (corner custom pet, zero working pill, Yogi-color auto-fade drawing) all print `✓` with `0` console/SW errors.
- **Inspect visual evidence.** Read the Gate `K3` drawing and corner pet screenshots under `/tmp/yogi-verify-e2e/gate-k/` with `read_file` to confirm stroked paths never render solid black and host CSS never bleeds into Yogi overlays.

## Gotchas

- Restricted Chrome internal URLs (`chrome://`, Chrome Web Store) forbid content-script injection by browser security policy; verify corner overlays on standard `http://127.0.0.1` / `https://` pages and verify restricted pages fail gracefully without errors (Gate `A`).
- Universal `http://*/*` + `https://*/*` `host_permissions` cause Chrome to auto-inject real `corner-launcher.js` and `vault-capture.js` onto `http://127.0.0.1` test pages; isolated CDP tests must clear `#yogi-corner-host` / `window.__yogiVaultCaptureLoaded` before manually evaluating stubbed content scripts.
- Password inputs (`input[type="password"]`) must never produce auto-quote messages.
