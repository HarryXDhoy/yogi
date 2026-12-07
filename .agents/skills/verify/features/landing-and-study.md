# Landing & 3-Tier Trust Docs

The static Vercel site (`landing/`) serves the bilingual KO/EN landing page (`index.html`), 3-Tier Trust Docs (`privacy.html`, `help.html`, `terms.html`, `docs.html`), and `version.json` with Light/Dark theme support and Monthly-default pricing. `/study` is permanently deleted and must return HTTP 404.

## Sub-features

- `landing-theme-bilingual` renders Light and Dark modes cleanly in Korean and English with `#footerYogiFriends` eye-tracking footer.
- `landing-monthly-pricing` initializes Monthly pricing (`interval = 1`) as default with visually highlighted Annual switch and discount pill.
- `landing-mobile-responsive` renders with zero horizontal overflow at `375px`, `390px`, and `430px` and tap targets `>= 40px`.
- `three-tier-docs` serves `/privacy` (plain language), `/help` (searchable Q&A + category chips), `/terms`, and `/docs` (technical & security architecture) with full KO/EN parity and light/dark switching.

## How to get to it (user POV)

- Visit `https://yogi-yogi.vercel.app/` (or local HTTP server serving `landing/index.html`).
- Visit `/privacy`, `/help`, `/terms`, and `/docs`.
- Confirm `/study` returns 404.
- Toggle Light/Dark theme or KO/EN language switcher in the header.

## Driving it with verify-yogi

Preconditions:

- `node .agents/skills/verify/scripts/verify-yogi.mjs doctor` returns `"ok": true`.

- **Smoke check landing desktop + mobile.** Run `node .agents/skills/verify/scripts/verify-yogi.mjs smoke landing --out /tmp/yogi-verify-landing`. Verify `desktopLight.overflow: false`, `mobileOverflow: false`, `hasFriends: true`, and `errors: []`.
- **Smoke check 3-Tier Docs & `/study` 404.** Run `node .agents/skills/verify/scripts/verify-yogi.mjs smoke docs --out /tmp/yogi-verify-docs`. Verify all 4 docs render cleanly with `errors: []` and `/study` returns 404.
- **Inspect visual evidence.** Open `landing-light.png`, `landing-dark.png`, `landing-mobile.png`, and `doc-*.png` with `read_file`.
- **Full responsive, referral `?ref=`, and Gate L verification.** Run `node .agents/skills/verify/scripts/verify-yogi.mjs e2e --out /tmp/yogi-verify-e2e` and confirm Gates `F`, `F2`, `J5`, `K1`, and `L` pass.

## Gotchas

- Never open `landing/*.html` via `file://` when verifying relative assets or query params; always serve `landing/` over HTTP (`verify-yogi.mjs` binds `127.0.0.1:0` automatically).
- `landing/` must never import `extension/` files; Vercel deploys from the repo root with `rootDirectory: "landing"` (`.vercel/project.json`).
- Because `landing/site.css` enables smooth scrolling, always call `window.scrollTo({ top: 0, behavior: 'instant' })` before taking hero/top screenshots.
