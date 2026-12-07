---
name: verify
description: >-
  Drive and verify the real Yogi Chrome MV3 extension and static landing site in headless Google Chrome via CDP, capturing DOM/console/SW evidence and PNG screenshots. Use whenever proving UI, extension, landing, or behavioral changes in this repository.
---

# Verify Yogi (Chrome MV3 Extension & Landing)

This project-local verification skill drives the real unpacked Yogi Chrome MV3 extension (`extension/`, deterministic extension ID `pkdhonmhnimkehmfdklgkgjieaeiiolc`) and static landing site (`landing/`) inside an isolated headless Google Chrome instance over CDP.

Read [features/README.md](./features/README.md) before driving a feature so you cover every mapped entry point and precondition.

## Launch

Every run is fully isolated: it binds an ephemeral local HTTP server on `127.0.0.1:0` (serving `landing/` and a hostile-CSS fixture page), creates a disposable Chrome `--user-data-dir` under `os.tmpdir()`, starts Chrome with `--headless=new --enable-unsafe-extension-debugging --remote-debugging-port=0`, waits for `DevToolsActivePort`, loads `extension/` via `Extensions.loadUnpacked`, and confirms the MV3 service worker target is active with zero uncaught errors.

Never reuse or drive the user's personal Chrome profile. Concurrent runs are safe because each run allocates its own port, temp profile, and output directory.

```bash
# Quick targeted real-Chrome proof (~5s): sidepanel | settings | welcome | landing | docs | all
node .agents/skills/verify/scripts/verify-yogi.mjs smoke sidepanel --out /tmp/yogi-verify-run

# Full regression suite (offline unit/backend/packaging + Chrome E2E Gates A–L)
node .agents/skills/verify/scripts/verify-yogi.mjs e2e --out /tmp/yogi-verify-e2e
```

Ready means:
1. `Extensions.loadUnpacked` returns `pkdhonmhnimkehmfdklgkgjieaeiiolc`.
2. The MV3 service worker target (`chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc/background/index.js`) is attached with `0` runtime exceptions.
3. For a fresh profile, `welcome.html` auto-opens cleanly.

## Doctor

Run this read-only preflight whenever anything looks off or before starting a verification pass:

```bash
node .agents/skills/verify/scripts/verify-yogi.mjs doctor
```

It checks without mutating workspace state:
- Node.js runtime (`>= 22`, required for native global `WebSocket` used by CDP)
- Google Chrome binary (`$CHROME_BIN`, `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, or `google-chrome` on Linux) and version
- `extension/manifest.json` validity, `manifest_version === 3`, and current `version`
- Presence of `tests/chrome-e2e/verify-chrome.mjs`, `run-tests.sh`, and `landing/index.html`

## Drive

Use the helper commands below (see [features/README.md](./features/README.md) for per-feature user flows and preconditions):

- **Targeted surface verification (fast loop):**
  - `node .agents/skills/verify/scripts/verify-yogi.mjs smoke sidepanel --out <dir>` — opens `sidepanel.html` at `420x780@2x`, checks minimalist header (`#spBrandTitle`, `#spInviteBtn`), resting composer (`#spAttachBtn`, `#spInput`), opens `#spPlusMenu` via real click, verifies zero monthly usage text and zero console/SW errors, saves `sidepanel-idle.png` and `sidepanel-plus-menu.png`.
  - `node .agents/skills/verify/scripts/verify-yogi.mjs smoke settings --out <dir>` — opens `settings.html` at `1280x880`, checks 7-tab sidebar (including Memory and Security/Access Log), quiet weekly `%` card (zero monthly usage meter), Monthly-default billing cycle, Character Studio mount (`#characterStudioMount`), saves `settings-general.png` and `settings-plans.png`.
  - `node .agents/skills/verify/scripts/verify-yogi.mjs smoke welcome --out <dir>` — verifies auto-opened `welcome.html`, checks 6 matte-clay friend shapes (`요기~어디`), tone/shortcuts controls, and start CTA, saves `welcome.png`.
  - `node .agents/skills/verify/scripts/verify-yogi.mjs smoke landing --out <dir>` — serves `landing/index.html` locally in Light + Dark desktop (`1360x880`) and Mobile (`390x844`), checks Monthly-default pricing, zero horizontal overflow, `#footerYogiFriends`, saves `landing-light.png`, `landing-dark.png`, `landing-mobile.png`.
  - `node .agents/skills/verify/scripts/verify-yogi.mjs smoke docs --out <dir>` — serves 3-Tier Trust Docs (`/privacy`, `/help`, `/terms`, `/docs`), confirms KO/EN toggle + zero console errors + `/study` returns 404, saves `doc-privacy.png`, `doc-help.png`, `doc-terms.png`, `doc-docs.png`.
  - `node .agents/skills/verify/scripts/verify-yogi.mjs smoke all --out <dir>` — runs all five targets in one Chrome session.
- **Full end-to-end verification (required before shipping):**
  - `node .agents/skills/verify/scripts/verify-yogi.mjs e2e --out <dir>` — runs `./run-tests.sh` (including `scripts/lint-invariants.mjs`) followed by `tests/chrome-e2e/verify-chrome.mjs` (all Gates A–L).

## Evidence

Every run writes durable proof into the `--out <dir>` directory (default: `/tmp/yogi-verify-<timestamp>`):
- `report.json` — run metadata, extension version/ID, exact assertions, page/SW error arrays, and captured PNG paths.
- `*.png` (and `gate-k/*.png` in full E2E) — real rendered Chrome screenshots.

Proof standards:
1. Exercise real clicks/inputs in Chrome, not internal state setters alone.
2. Require `0` page console errors and `0` service-worker exceptions.
3. Visually inspect every relevant PNG screenshot with `read_file` before reporting UI work as verified.
4. Keep `evaluation/` live-site runs strictly separate from automated verification (2-run lifetime cap per site).
5. Before capturing scroll-top screenshots on pages with CSS `scroll-behavior: smooth`, scroll with `window.scrollTo({ top: 0, behavior: 'instant' })` so captures never freeze mid-scroll.
6. When verifying theme or bubble tokens, test both explicit `[data-theme="dark"]` AND default `[data-theme="system"]` under CDP `Emulation.setEmulatedMedia({ features: [{ name: 'prefers-color-scheme', value: 'dark' }] })`.

## Gotchas

- Because `extension/manifest.json` grants universal `http://*/*` + `https://*/*` `host_permissions`, Chrome automatically injects real `corner-launcher.js` and `vault-capture.js` onto local `http://127.0.0.1` fixture pages. Any isolated CDP test that injects a stubbed content script MUST remove/reset auto-injected hosts (`#yogi-corner-host`, `window.__yogiVaultCaptureLoaded`) first to avoid double-binding or service-worker races.

## Cleanup

The driver's `finally` block sends `SIGTERM` strictly to the child Chrome PID it spawned, closes its local HTTP server, and removes only its disposable `userDataDir` under `os.tmpdir()`. Never `pkill` Chrome by process name. Cleanup never deletes `--out <dir>` so all proof artifacts survive teardown.

## Helpers

- [scripts/verify-yogi.mjs](./scripts/verify-yogi.mjs) — executable zero-dependency Node.js driver (`doctor`, `smoke`, `e2e`).
- [tests/chrome-e2e/verify-chrome.mjs](../../../tests/chrome-e2e/verify-chrome.mjs) — full Gates A–L Chrome CDP E2E suite.
- [run-tests.sh](../../../run-tests.sh) — offline unit, backend, landing, and packaging suite.
