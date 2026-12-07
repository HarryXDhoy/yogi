# Yogi Verification Feature Map

This directory is the maintained user-facing verification map for Yogi v2. Read this index before driving the extension or landing site, then follow the matching feature recipe.

## Baseline Preconditions

- Run `node .agents/skills/verify/scripts/verify-yogi.mjs doctor` and verify `"ok": true` with the expected Chrome binary and `manifest_version: 3`.
- Use an isolated `--out /tmp/yogi-verify-<slug>` directory for every run so proof artifacts survive cleanup.
- Never drive the user's daily Chrome profile or run `evaluation/` live external sites automatically (strict 2-run lifetime site cap).

## Driving Conventions

- Start every targeted check via `node .agents/skills/verify/scripts/verify-yogi.mjs smoke <target> --out <dir>`.
- Run the full offline + Chrome E2E suite (`node .agents/skills/verify/scripts/verify-yogi.mjs e2e --out <dir>`) before shipping or merging.
- Treat `0` page console errors and `0` MV3 service worker exceptions as mandatory pass criteria.
- Visually inspect every captured PNG screenshot with `read_file` whenever UI layout, typography, or colors changed.

## Proof and Skip Reporting

- Report exact command run, exit code, `report.json` path, and inspected PNG paths.
- Never mark an untested entry point as passed via a different path.
- Record unmet preconditions (for example, missing live Supabase/Stripe credentials) explicitly under `Gotchas` rather than weakening assertions.

## Features

- [Side Panel Chat & Composer](./sidepanel-chat.md) — pure-white + selective frosted glass, zero header credit pill, iMessage bubbles, empty-input Live Voice CTA, Tier A/Tier B progress, `+` tool/file popover, Turbo toggle, Invite modal, and weekly-vs-monthly 429 popups.
- [Settings, Pricing & Local Vault](./settings-and-vault.md) — 7-tab settings (including Memory & Security/Access Log), quiet weekly `%` card (zero monthly meter), Monthly-default pricing hidden behind Upgrade, Character Studio (6 matte-clay friends), 8-voice picker, and local AES-GCM Vault with auto/instant lock.
- [Onboarding & First-Use Welcome](./onboarding-welcome.md) — fresh-install auto-open minimal `welcome.html`, 6 matte-clay friend switcher, and 3-step live Side Panel onboarding with Confetti + welcome bonus.
- [In-Page Overlay, Corner Pet & Auto-Quote](./inpage-overlay-and-quote.md) — default universal corner icon (no New Tab override), hostile-CSS Shadow DOM isolation, webpage highlight auto-quote, and Yogi-color auto-fade drawing.
- [Landing & 3-Tier Docs](./landing-and-study.md) — Pure-White Light & Dark KO/EN landing, Security Highlight, mobile responsive checks (`375/390/430px`), Monthly-default pricing, `/privacy`, `/help`, `/terms`, `/docs`, and `/study` 404 check.
