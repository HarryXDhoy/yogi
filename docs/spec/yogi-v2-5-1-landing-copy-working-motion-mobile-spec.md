# Technical Specification: Yogi v2.5.1 — Realistic Landing Copy, Motion-Only Working State, Mobile Landing Fixes

- **Date:** 2026-12-06
- **Source Intent:** [docs/intent/yogi-v2-5-1-landing-copy-working-motion-mobile-intent.md](../intent/yogi-v2-5-1-landing-copy-working-motion-mobile-intent.md)
- **Extension Target Version:** `2.5.1`
- **Live Endpoints:** Landing `https://yogi-yogi.vercel.app/`

---

## 1. Landing Copy: Remove Unfounded Numbers

### 1.1 Before/After card (`landing/index.html` ~L1477–1481, `landing/english.js` L48–49)
Replace the time claims with plain, realistic descriptions of the work difference (no numbers):

| | Korean (`index.html`) | English (`english.js`) |
|---|---|---|
| Before (current) | `탭 8개 수동 복사 · 18분` | `Manual copy across 8 tabs · 18 min` |
| Before (new) | `탭을 하나씩 오가며 직접 복사·붙여넣기` | `Switching tabs and copy-pasting by hand` |
| After (current) | `비교표·출처 자동 정리 · 42초` | `Auto-extracted table & sources · 42 sec` |
| After (new) | `요기가 탭을 돌며 비교표와 출처를 정리` | `Yogi visits each tab and builds the table with sources` |

- Update the `english.js` dictionary **keys** to the new Korean strings (the dictionary is keyed by the Korean text), so the English toggle keeps working.

### 1.2 Sweep for other unfounded efficiency numbers
- Search `landing/index.html` and `landing/english.js` for time/efficiency claims (`분`, `초`, `min`, `sec`, `배 빠르게`, `x faster`, `%` savings) that are not product facts.
- **Keep** factual plan/pricing numbers: prices, `2개월 무료 · 17% 할인` (annual math), `최대 256단계 · 음성 한도 2배`, `최대 6탭` (real concurrency cap), etc.
- Rewrite any unfounded claim found the same way (no number, describe the work).

---

## 2. Motion-Only Working State (no expression change)

### 2.1 Remove the working expression and FX
- **`extension/content/pet-renderer.js`:**
  - Eye renderer (~L144–152): delete `browMarkup` and the `data-yogi-working-eyes` attribute. `running` renders the user's chosen eyes exactly as `idle` does (including normal blinking and gaze tracking).
  - Delete `renderWorkFxMarkup` and its call (~L155–175, L362, L368). No `data-yogi-work-fx` layer in any state.
- **`landing/index.html` Character Studio preview (~L1970–2042):** delete the running `browMarkup`, `workFx`, and `data-yogi-working-eyes` so the landing preview matches the extension.
- **`extension/background/icon-sync.js` `drawWorkIndicator` (~L575):** toolbar icons are static, so keep only the single green status dot; remove the extra spark so it stays simple.

### 2.2 Distinguish working purely by motion (`extension/ui/motion.css`)
- `idle`: keep `gb-pet-breathe` (slow, 3.4s).
- `running`: one clearly livelier motion, e.g. refine `yogi-working-bob` into a brisk bounce:
  ```css
  @keyframes yogi-working-bob {
    0%, 100% { transform: translateY(0) scale(1, 1) rotate(0deg); }
    30%      { transform: translateY(-3px) scale(0.97, 1.04) rotate(-3deg); }
    60%      { transform: translateY(0) scale(1.04, 0.97) rotate(3deg); }
  }
  .yogi-pet-living[data-pet-state="running"] { animation: yogi-working-bob 0.6s ease-in-out infinite; }
  ```
  Final values are tunable; the rule is: faster tempo + small hop/tilt than idle, no extra shapes.
- Delete `yogi-work-fx-orbit` and the `[data-yogi-work-fx]` rules (normal and reduced-motion blocks).
- `prefers-reduced-motion: reduce`: `running` animation stays `none` (unchanged behavior).

### 2.3 Apply uniformly on every surface
Every surface that shows the character must set `data-pet-state="running"` on a `.yogi-pet-living` wrapper (or reuse the same keyframes) while working:
- Side Panel header + teammate rail (`sidepanel.js` `renderHeaderCharacter`, `renderTeammateRail`)
- Corner launcher (`content/corner-launcher.js`), live cursor (`content/overlay-cursor.js`), companion pill (`content/companion-panel.js`)
- Character Studio "작업 중 미리보기 / Preview working" toggle (`ui/character-studio.js`): keep the toggle, it now previews motion only.
- Landing Character Studio preview (`대기 / 작업 중 / 완료` segmented control): `작업 중` uses the same bounce keyframes in the landing's inline CSS.
- Audit surfaces that render the SVG without `.yogi-pet-living` and wrap them so the motion actually shows.

---

## 3. Mobile Landing Fixes (`landing/index.html` only)

### 3.1 Inspect
- Render `https://yogi-yogi.vercel.app/` (and local `landing/index.html`) in headless Chrome at **375×812, 390×844, 430×932**, full-page screenshots, both KO and EN toggle.
- Programmatic checks per viewport:
  - `document.documentElement.scrollWidth <= window.innerWidth` (no horizontal scroll).
  - No element's `getBoundingClientRect().right > innerWidth + 1` among visible content (list offenders).
  - Tap targets in nav/CTA ≥ 40px tall.

### 3.2 Fix
- Existing breakpoint is only `@media (max-width: 920px)`. Add a `@media (max-width: 480px)` block as needed for: hero headline size/line breaks, nav/CTA buttons, demo stage (`.stage-workspace`, `.stage-sidebar` tabs), bento/cases cards, Before/After cards, pricing cards and toggles, character studio shell + segmented control, parade grid (`.parade-track`), footer links.
- Korean text: use `word-break: keep-all; overflow-wrap: anywhere;` on headings/cards so words don't split mid-syllable or overflow.
- No desktop layout changes beyond what shared rules require.

---

## 4. Tests

- **`tests/unit/v25-polish-wakeword-theme.test.mjs`** (~L650–682): invert the working assertions — `running` SVG must **not** contain `data-yogi-working-eyes` or `data-yogi-work-fx`, and its eye markup must equal the `idle` eye markup for the same character.
- **New assertions** (same file or `tests/unit/v251-landing-motion.test.mjs`):
  - `motion.css` has a `running` animation distinct from `idle` and no `yogi-work-fx-orbit`.
  - `landing/index.html` and `landing/english.js` contain no `18분`, `42초`, `18 min`, `42 sec`; every Korean `ba-text` string has an `english.js` entry.
  - `landing/index.html` contains a `max-width: 480px` media block.
  - `manifest.json` version `2.5.1`, zero `alarms`.
- **`tests/chrome-e2e/verify-chrome.mjs`** (~L1309–1380): replace the working-eyes/work-fx checks with: preview toggle sets `data-pet-state="running"` and the computed `animation-name` differs from idle; SVG has no working-eyes/work-fx.
- Add a mobile landing check (375/390/430) asserting no horizontal overflow, and save screenshots for visual inspection via `read_file`.

---

## 5. Release

1. `./run-tests.sh` passes; Chrome E2E passes with 0 errors.
2. Visually inspect: mobile landing screenshots (3 widths), Before/After card, landing studio `작업 중`, Settings Character Studio working preview.
3. Bump `extension/manifest.json` → `2.5.1`, deploy landing to Vercel, `./package-extension.sh --all`, commit on `main`, `git push origin main`.
