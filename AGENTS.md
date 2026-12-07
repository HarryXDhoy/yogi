# AGENTS.md — Yogi v2 Workspace Contract

Read this file before changing code, writing specs, or claiming a task is done.

## 1. Repository Map & Ownership Boundaries

- `extension/` — Chrome MV3 extension (vanilla ES modules + CSS; zero build bundler required).
  - `background/` — Service worker (`index.js`), task orchestrator (`orchestrator.js`), auth/account/billing state.
  - `content/` — Page observer, cursor/drawing overlays, corner launcher, selection auto-quote, Vault autofill.
  - `ui/` — Shared design tokens (`tokens.css`), components (`components.css`), motion (`motion.css`), paywall, voice picker, pet loader, character studio.
  - Top-level surfaces: `sidepanel.{html,css,js}`, `settings.{html,css,js}`, `welcome.{html,css,js}`, `popup.{html,css,js}`, `offscreen/`.
- `landing/` — Static marketing site deployed to Vercel (`https://yogi-yogi.vercel.app/`, `/privacy`, `/help`, `/docs`, `/terms`, `/feedback`, `/version.json`). `/study` is permanently deleted; do not recreate `/study` or `/try`.
  - **Boundary rule:** `landing/` MUST remain self-contained and NEVER import `extension/ui/tokens.css` or other extension files.
- `supabase/` — Edge Functions (`yogi-api`, `groble-webhook`, `polar-webhook`), SQL migrations (`supabase/migrations/`), and backend tests (`supabase/tests/backend.test.mjs`).
- `tests/` — Offline test suite (`tests/unit/*.test.mjs`) and real headless Chrome CDP E2E suite (`tests/chrome-e2e/verify-chrome.mjs`).
- `evaluation/` — Manual live-site evaluation protocol (`criteria.md`, `pool.tsv`). **Never run `evaluation/` tasks in CI or automated loops** (each site has a strict 2-run lifetime cap).
- `docs/intent/` & `docs/spec/` — Always use distinct filenames with explicit role suffixes: `<topic>-intent.md` and `<topic>-spec.md`. Keep internal cross-links synced.

## 2. Non-Negotiable Product & Security Invariants

1. **Zero hardcoded task solving:** Never add site-specific selectors, URL/prompt branches, fixed coordinates, or prerecorded sequences to make Yogi solve web tasks (see `evaluation/criteria.md`).
2. **100% OpenAI API boundary:** `supabase/functions/yogi-api/` must stay strictly on OpenAI APIs (no silent third-party LLM drift).
3. **Local-only AES-GCM Vault:** Passwords and secrets are encrypted locally in Chrome (`chrome.storage.local`), never sent to servers, never returned in AI tool results, and never captured in screenshots while exposed.
4. **Zero-overage credit settlement & pricing display:**
   - Never break server-side zero-overage credit caps or Groble/Polar idempotency.
   - Distinguish weekly vs. monthly `429` exhaustion accurately (never label a weekly exhaustion as monthly).
   - Keep **Monthly billing selected by default** on every pricing surface (`paywall`, `settings`, `landing`) with Annual switch + discount visually highlighted.
   - Keep **monthly usage meters hidden** across all UI surfaces.
5. **No Chrome New Tab override:** Never add `chrome_url_overrides.newtab` to `extension/manifest.json`.
6. **Binary packaging rule:** Never commit rebuilt binary `extension.zip` on feature branches. `.github/workflows/package.yml` rebuilds `extension.zip` on `main`.
7. **Plain-text store copy:** Chrome Web Store descriptions do not render Markdown — never leave raw `**bold**` or backticks in store listing text.

## 3. UI & Design Contract

- Read [DESIGN.md](./DESIGN.md) before modifying any extension or landing UI.
- For visual or UX redesigns, build throwaway scratch prototypes first (2–3 options) and compare real Chrome screenshots before editing production code.
- After editing UI files, run `baseline-ui` and `improve-ui` checks to catch AI-slop regressions (unrequested gradients, clipped popovers, missing contrast, layout animations).

## 4. Required Verification Before Claiming Done

Never claim completion from code reading or a green syntax check alone.

1. **Offline unit, backend, and packaging suite (required for every change):**
   ```bash
   ./run-tests.sh
   ```
2. **Real Chrome E2E & visual evidence (required for any `extension/` or `landing/` change):**
   - Follow the project verification skill at [`.agents/skills/verify/SKILL.md`](./.agents/skills/verify/SKILL.md).
   - Run `tests/chrome-e2e/verify-chrome.mjs` with an isolated screenshot directory, confirm **0 page/service-worker console errors**, and **inspect the captured PNG screenshots visually with `read_file`**.
3. **Adversarial review (required before shipping non-trivial features or backend/billing changes):**
   - Run `/pstack-interrogate` (proof-backed repro findings only) or `/pstack-thermos` before finalizing.

## 5. Subagent & pstack Model Configuration (Antigravity)

Authoritative global sheet: `~/.gemini/config/pstack-models.md`. For skills-only Antigravity sessions without a native `SessionStart` hook, apply these role overrides directly:

- Use built-in `TypeName: "self"` (write/shell/MCP) and `TypeName: "research"` (read-only without shell/network/MCP). Never dispatch legacy custom plugin agent names.
- Omit `Model` on `invoke_subagent` (uses `inherit` — parent session's active model) unless an explicit tier override is configured below:

```text
feature, refactoring: inherit
bug-fix: inherit
perf-issue: inherit
hillclimb: inherit
judgment and prose: inherit
strongest judgment: inherit
arena runners: inherit, inherit, inherit
arena cross-judge pool: inherit
swarm workers: inherit
interrogate reviewers: inherit, inherit
thermos reviewers: inherit
no-comments reviewer: inherit
```

## 6. Rule Enforcement Table (`/pstack-correct`)

Every recurring mistake class in this repo is paired with its automated enforcer (run locally via `./run-tests.sh` and in CI via `.github/workflows/test.yml`):

| Rule / Mistake Class | Level | Automated Enforcer |
| --- | --- | --- |
| Every `chrome.runtime.sendMessage({ type: 'YOGI_*' })` in `extension/` has a handler in `extension/background/index.js` | Lint | `scripts/lint-invariants.mjs` (`ipc-action-parity`) + `tests/unit/invariants-guard.test.mjs` |
| Weekly vs. monthly `429` classification (including generic `insufficient_credits` + `code`, and `month=0 & week=0` priority) | Architecture + Test | Single owner `YogiPaywall.classifyQuotaPeriod` (`extension/ui/paywall.js`, called by `sidepanel.js`) + `tests/unit/invariants-guard.test.mjs` + `supabase/tests/backend.test.mjs` |
| Fail-closed local security (Access Log writes, `isSecretExposedOnTab`, `getVaultLockState`, `touchVaultOpened` expiry lock) | Lint + Test | `scripts/lint-invariants.mjs` (`security-fail-closed`) + `tests/unit/v210-pickle-friend-efficiency-minimal.test.mjs` |
| `batch_actions` max step limit parity across `safety.js`, `executor.js`, `orchestrator.js`, and `tools.mjs` | Lint | `scripts/lint-invariants.mjs` (`batch-actions-step-parity`) |
| Chrome Web Store localized description `<= 132` chars, strictly 2 lines, plain text (zero Markdown) | Lint + Test | `scripts/lint-invariants.mjs` (`cws-description-policy`) + `tests/unit/v210-pickle-friend-efficiency-minimal.test.mjs` |
| Zero `/study` resurrection across `extension/`, `landing/`, `scripts/`, docs & verify skills | Lint + Chrome E2E | `scripts/lint-invariants.mjs` (`no-study-resurrection`) + `tests/chrome-e2e/verify-chrome.mjs` (Gate L) |
| `landing/` self-containment, zero `chrome_url_overrides`, `[data-theme="system"]` dark default bubble specificity | Lint | `scripts/lint-invariants.mjs` (`boundary-manifest-tokens`) |
| 100% OpenAI API boundary in `supabase/functions/yogi-api/` | Lint + Test | `scripts/lint-invariants.mjs` (`openai-only-boundary`) + `supabase/tests/backend.test.mjs` |
| Monthly billing default + Annual highlight + zero monthly usage meters across all UI surfaces | Test + Chrome E2E | `tests/unit/v29-minimal-tools-referral-tabs.test.mjs`, `tests/unit/v210-pickle-friend-efficiency-minimal.test.mjs`, `tests/chrome-e2e/verify-chrome.mjs` (Gates K & L) |
