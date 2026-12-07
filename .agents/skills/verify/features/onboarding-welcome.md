# Onboarding & First-Use Welcome

On fresh installation, Yogi automatically opens `welcome.html` so new users customize their companion, experience an interactive first-use demo, and understand keyboard shortcuts and trial access cleanly.

## Sub-features

- `welcome-auto-open` automatically opens `welcome.html` on fresh unpacked extension install.
- `welcome-pet-customizer` lets users customize Yogi's look and preview live motion smoothly.
- `welcome-handoff` transitions smoothly from onboarding to live browser usage without console errors.

## How to get to it (user POV)

- Install the Yogi Chrome extension for the first time (`welcome.html` opens automatically).
- Click the onboarding replay button (`#openWelcomeBtn`) inside Settings.

## Driving it with verify-yogi

Preconditions:

- Fresh disposable Chrome profile (created automatically by `verify-yogi.mjs`).

- **Smoke check fresh-install welcome auto-open.** Run `node .agents/skills/verify/scripts/verify-yogi.mjs smoke welcome --out /tmp/yogi-verify-welcome`. Confirm `welcome.html` auto-opened in the target list, rendered non-empty content, and logged `0` errors.
- **Inspect visual evidence.** Open `/tmp/yogi-verify-welcome/welcome.png` with `read_file`.
- **Full 4-beat onboarding and landing handoff verification.** Run `node .agents/skills/verify/scripts/verify-yogi.mjs e2e --out /tmp/yogi-verify-e2e` and confirm Gates `A`, `B`, and `I1` pass.

## Gotchas

- Reusing an existing Chrome profile suppresses `chrome.runtime.onInstalled` (`reason: 'install'`); always verify onboarding in a brand-new temp profile.
