# Technical Specification: Yogi v2.5 — Wake Word ("요기야" / "Hey Yogi"), Dynamic Character Theme, Unlimited Saved Teammates, Working/Idle Expressions, Bigger Glasses & Accessories, Live E2E First-Use Guide, Tab Ungroup + Confetti, Polar/Groble Coupons & Billing Portal, and Real-World Bugfixes

- **Date:** 2026-12-06
- **Source Intent:** [docs/intent/yogi-v2-5-polish-wakeword-theme-portal-intent.md](../intent/yogi-v2-5-polish-wakeword-theme-portal-intent.md)
- **Extension Target Version:** `2.5.0`
- **Live Endpoints:** Landing `https://yogi-yogi.vercel.app/` · Supabase `zozcmydtvlqinyvevigs`

---

## 1. Critical Real-World Bugfixes (Root-Cause Verified)

### 1.1 Teammate Creator Auto-Closing on Custom Option Click (`extension/sidepanel.js`)
- **Root Cause:** In `sidepanel.js:2278–2282`, the `document.addEventListener('click', ...)` outside-click handler checks `tmCreatorEl.contains(e.target)`. Clicking any color swatch, shape, eye, accessory, or template button inside `#spTeammateCreator` synchronously calls `renderTeammateCreator()`, which clears and recreates the row via `innerHTML = ''` *before* the click event finishes bubbling to `document`. Because `e.target` is now detached from the DOM, `tmCreatorEl.contains(e.target)` evaluates to `false` and invokes `closeTeammateCreator()`.
- **Fix:**
  1. Stop propagation on `tmCreatorEl?.addEventListener('click', (e) => e.stopPropagation())` AND in the document outside-click listener check `(typeof e.composedPath === 'function' && e.composedPath().includes(tmCreatorEl))` before calling `closeTeammateCreator()`.
  2. For option selection inside `#spTeammateCreator` (shape/color/eyes/accessory/template), update `data-selected` attributes on existing buttons in-place instead of nuking and recreating DOM nodes on every click (only build the rows on open/locale change), eliminating focus loss and flicker as well.

### 1.2 Live Voice Mode Screen Flickering (`extension/sidepanel.js`)
- **Root Cause:** `offscreen/voice.js` emits `micLevel` every `150ms` (`YOGI_VOICE_EVENT`). In `sidepanel.js:2478–2500`, *every* `YOGI_VOICE_EVENT` calls full `render()`, which clears and rebuilds `#spTimeline` (re-triggering `.gb-enter` fade-in CSS animations on Progress cards and messages 6–7 times per second!).
- **Fix:**
  1. Split `renderVoiceBar()` (and a lightweight `updateVoiceMeterOnly(micLevel)`) from full `render()`.
  2. When `YOGI_VOICE_EVENT` arrives:
     - If ONLY `micLevel` or streaming `transcript` changed (no `state` transition, no finalized `userTranscript` / `assistantTranscriptDone`, no `error`), update ONLY `#spVoiceBar` waveform bars & live transcript text without touching `#spTimeline`!
     - Call full `render()` only on actual state transitions (`idle`/`connecting`/`listening`/`speaking`/`error`), mute toggle, or finalized transcript lines.
  3. Furthermore, prevent `.gb-enter` from re-running on already-mounted Progress cards by keying or suppressing entrance animations during incremental updates on the same `taskId`.

### 1.3 Restore Extension Uninstall Google Form Survey (`extension/background/index.js`)
- Restore v1's exact Google Form uninstall survey URL via `chrome.runtime.setUninstallURL`:
  ```js
  const UNINSTALL_SURVEY_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q/viewform';
  ```
- Call `ensureUninstallSurvey()` on service worker boot, `chrome.runtime.onStartup`, and `chrome.runtime.onInstalled` (catching errors safely without crashing in non-extension test environments).

---

## 2. Side Panel Teammate Rail Minimize & Unlimited Saved Teammates (Pro / Max)

### 2.1 Collapsible Left Teammate Rail (`extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`)
- Add a sleek collapse/expand toggle button (`#spRailToggleBtn`) in the Side Panel header/rail top edge:
  - **Expanded (default):** Full `58px` Grok-Bot left vertical teammate rail (`data-rail-collapsed="false"`).
  - **Minimized (`data-rail-collapsed="true"`):** Smoothly collapses `.sp-rail` to `0px` (`width: 0; border-right: 0; overflow: hidden; pointer-events: none`) so `.sp-main` expands to 100% width; the header displays a subtle compact expand button (`#spRailToggleBtn`, showing active teammate count badge when `> 1`) to restore the rail in 1 click.
- Persist preference in `chrome.storage.local` (`yogiRailCollapsed: boolean`) so the user's preferred layout sticks across Side Panel opens.

### 2.2 Unlimited Saved Teammates on Pro & Max (Concurrency Caps Preserved)
- **Saved Teammate Registry (`extension/background/teammates.js`, `sidepanel.js`):**
  - Separate **saved teammate storage cap** from **simultaneous running task concurrency cap**:
    - **Free (`plan === 'free'`):** Saved teammates cap = `1` (Slot 0 only; clicking `+` immediately opens Step 3 pricing paywall). Simultaneous running tasks = `1`.
    - **Pro (`plan === 'pro'`):** Saved teammates cap = `Infinity` (`null` / unlimited — users can create and keep as many specialized Yogi teammates as they want!). **Simultaneous running tasks = `2` (preserved!).**
    - **Max (`plan === 'max'`):** Saved teammates cap = `Infinity` (`null` / unlimited). **Simultaneous running tasks = `6` (preserved!).**
  - Update `getTeammateCapForPlan(plan)` (or introduce `getSavedTeammateCapForPlan(plan)` returning `1` for Free and `null`/`Infinity` for Pro/Max while keeping `getConcurrencyCapForPlan(plan)` -> Free `1`, Pro `2`, Max `6`).
  - Update `teammates.js` `createTeammate` slot assignment so teammates beyond slot 5 receive sequential numeric slots (`6, 7, ...`) and cycle cleanly across the 6 distinct Grok-Bot shapes, 9 palette colors, and tab-group colors without throwing a cap error on Pro/Max!
  - Update `#spMultiTabBadge` on the rail `+` button:
    - Free: `PRO` badge -> opens paywall.
    - Pro / Max: show `∞` or active running count vs concurrency (`e.g. 1/2` when running, or clean `+` with tooltip showing *"팀메이트 추가 (저장 무제한 · 동시 실행 최대 2/6)"*).
  - Ensure `.sp-rail-list` scrolls smoothly vertically with hidden scrollbar when the user saves many teammates.

---

## 3. Character Visual Upgrades: `working` vs `idle` Differentiation, Bigger Glasses, More Accessories & Dynamic Character Theme

### 3.1 Distinct `working` vs `idle` Character Expressions & Motion (`extension/content/pet-renderer.js`, `extension/ui/motion.css`, `extension/ui/components.css`)
Make it unmistakable at a glance whether Yogi is actively working vs resting:
- **`idle` state:**
  - Soft gentle floating breathe animation, relaxed user-chosen eyes (`classic`/`happy`/`wink`/`star`/`dot`), calm natural blinks every 2.8–5.2s, soft neutral drop shadow.
- **`working` (`state === 'running'`) state:**
  - **Focused expression:** Eyes slightly narrow/tilt inward into an energetic determined/focused brow posture (`data-yogi-working-eyes`) OR lively animated glint, subtly leaning forward (`rotate(-4deg)` / brisk active bounce `@keyframes yogi-working-bob` instead of slow idle float).
  - **Live work indicator layer (`<g data-yogi-work-fx>`):** Animated orbiting accent spark / dual mini work sparkles + subtle pulsing aura ring in the character's color around the body (respects `prefers-reduced-motion`).
  - **Other states preserved cleanly:** `done` (happy celebratory arcs `^ ^` + gentle hop), `waiting` / `awaiting_approval` (attentive blinking pulse), `error` (calm tilted X/sweat drop).
- Applied uniformly across Side Panel rail & header, Corner Launcher, On-Page Live Cursor, Companion Pill, Character Studio live preview (with a quick **"작업 중 미리보기 / Preview working"** toggle button in Character Studio!), and Welcome Tour!

### 3.2 Bigger, Clearer Glasses & Expanded Accessory Catalog (`extension/content/pet-renderer.js`, `extension/background/icon-sync.js`, `extension/ui/character-studio.js`, `extension/sidepanel.js`, `landing/index.html`)
- **Bigger Glasses (`accessory === 'glasses'`):**
  - Enlarge round lens radius from `2.7` → `3.55`, widen frame stroke from `1.35` → `1.65`, add subtle bright lens glare diagonal glint + darker crisp rim (`#131211` / high-contrast rim on dark colors like `#1b1a18` using `#e8e6e1` rim so glasses pop even on obsidian bodies!), while staying inside `<g data-yogi-gaze>` so they track eyes 1:1 without squashing on blink!
- **Expanded Accessory Catalog (rendered in `pet-renderer.js`, `icon-sync.js`, `character-studio.js`, `sidepanel.js`, and `landing/index.html`):**
  - **Free accessories:** `'none'`, `'glasses'` (큰 안경), `'sprout'` (새싹 🌱), `'ribbon'` (리본 🎀).
  - **Pro / Max accessories:** `'cap'` (야구모자), `'sparkles'` (반짝이 ✨), `'halo'` (천사 링), `'crown'` (왕관 👑), `'headphones'` (헤드폰 🎧), `'sunglasses'` (선글라스 🕶️ — also placed inside `<g data-yogi-gaze>`!), `'beret'` (베레모 🎨), `'flower'` (꽃 🌸), `'wizard'` (마법 모자 🧙).
  - All accessories use crisp vector SVG paths designed on the `32×32` coordinate grid, positioned cleanly per `shape` (`cursor` vs centered shapes `orb`/`clover`/`bean`/`squircle`/`dome`) with zero clipping.
  - All labels localized with 100% key parity in `extension/i18n/ko.js` & `extension/i18n/en.js`.

### 3.3 Dynamic Character-Color Theme Across the Entire Extension (`extension/ui/theme-sync.js` NEW + `tokens.css`, `sidepanel.js`, `settings.js`, `welcome.js`, `content/index.js`, `corner-launcher.js`)
Eliminate hardcoded purple `#885cf5` leftovers whenever the user picks another Yogi color (e.g. Mint `#52c47c`, Cobalt `#4080ff`, Coral `#ef4444`, Tangerine `#f97316`, Gold `#f59e0b`, Pink `#d9468f`, Teal `#4fbba8`, Obsidian `#1b1a18`):
- Create shared pure helper **`extension/ui/theme-sync.js`** (`globalThis.YogiThemeSync`):
  - `computeAccentPalette(hexColor, { darkMode })`:
    - Computes accessible primary accent (`--gb-accent-yogi`), hover shade (`--gb-accent-yogi-hover`), soft tinted surface (`--gb-accent-yogi-soft`, ~12–16% alpha), border tint (`--gb-accent-yogi-border`, ~34% alpha), subtle glow (`--gb-accent-yogi-glow`), and WCAG-safe foreground text on accent (`--gb-accent-on-yogi`: `#ffffff` or `#131211`).
    - Special-case dark obsidian `#1b1a18` in dark mode: automatically lifts interactive accent contrast (`#d6d3ce` / subtle ivory highlight) so buttons and rings stay clearly legible in both Light & Dark modes!
  - `applyAccentTheme(rootEl, hexColor, { darkMode })`: sets all `--gb-accent-yogi*` CSS variables on `document.documentElement` (for Side Panel, Settings, Welcome, Popup) and on Shadow DOM `:host` (for On-Page Overlay, Companion Panel, Corner Launcher).
- Replace remaining hardcoded `rgba(136, 92, 245, ...)` / `#885cf5` highlights in `sidepanel.css`, `components.css`, `settings.css`, `welcome.css`, and `corner-launcher.js` with `var(--gb-accent-yogi)`, `var(--gb-accent-yogi-soft)`, `var(--gb-accent-yogi-border)`, and `var(--gb-accent-yogi-glow)`!
- **Dynamic Switching in Side Panel:** Switching between persistent teammates in the rail dynamically tints the Side Panel accent to the *currently selected teammate's color* (e.g. selecting Mint Clover `리서치 요기` smoothly shifts pills, waveform, mic button, active borders, and focus rings to Mint `#4fbba8`!).

---

## 4. Hands-Free Wake Word ("요기야" / "Hey Yogi") Auto Live Voice Mode

### 4.1 Zero-Extra-Cost Local Wake-Word Detection Architecture
- **Engine:** Browser-native Web Speech API (`webkitSpeechRecognition` / `SpeechRecognition`) running locally in a dedicated offscreen listener (`extension/offscreen/wakeword.html` + `extension/offscreen/wakeword.js`, OR integrated cleanly into the existing `offscreen/voice.html` — **important MV3 constraint:** Chrome only allows **one** active offscreen document per extension at a time! Therefore, **integrate wake-word listening cleanly inside `extension/offscreen/voice.html` + `extension/offscreen/wakeword-core.js`** so Live Voice and Wake-Word share the single MV3 offscreen document seamlessly without ever colliding!).
- **Pure Matcher (`extension/offscreen/wakeword-core.js`, unit-testable in Node):**
  - Export `matchesWakePhrase(transcript)`:
    - Normalizes whitespace, punctuation, and case.
    - Matches Korean variants: `요기야`, `요기 야`, `여기야`(only when closely phrased as callout? — keep conservative to avoid false triggers: `요기야`, `요기아`, `헤이 요기`, `헤이요기`, `안녕 요기`, `이봐 요기`).
    - Matches English variants: `hey yogi`, `hi yogi`, `ok yogi`, `okay yogi`, `yo yogi`.
  - Enforces cooldown (`>= 2500ms`) so one utterance triggers Live Voice exactly once.
- **Seamless Handoff & Auto-Resume Lifecycle:**
  1. **Opt-in Toggle (`wakeWordEnabled: boolean`, default `false`):** Exposed in **Settings** (Voice card) AND as a sleek quick toggle badge in **Side Panel** (near voice button / voice bar tooltip).
  2. When user toggles `wakeWordEnabled = true`:
     - Request mic permission cleanly (if not yet granted, open a tiny mic-permission helper tab or prompt inside Side Panel/Settings where Chrome shows the standard mic permission dialog cleanly, since offscreen documents cannot show interactive permission prompts directly!).
     - Start continuous `SpeechRecognition` (`continuous = true`, `interimResults = true`, `lang` matching user locale `ko-KR` / `en-US`, auto-restarting cleanly on `onend` with backoff if still enabled and Live Voice is `idle`).
  3. When `matchesWakePhrase(interimOrFinalTranscript)` fires:
     - Immediately pause/stop `SpeechRecognition` (releasing mic for WebRTC cleanly!).
     - Notify `background/index.js` (`OFFSCREEN_WAKEWORD_DETECTED`), play a gentle soft chime (Web Audio 2-note chime), open/focus Side Panel if closed (best-effort), and invoke `startVoiceSessionForTab(activeTabId)`!
  4. When Live Voice ends (`stopVoiceSession` / `OFFSCREEN_VOICE_STATE: 'ended'`):
     - If `wakeWordEnabled === true`, keep the single offscreen document open and automatically resume wake-word standby after `800ms` (instead of closing the offscreen document); only close the offscreen document when BOTH Live Voice is `idle` AND `wakeWordEnabled === false`!
- **Privacy & Transparency:**
  - Zero audio leaves the machine to OpenAI until the wake phrase is heard (zero OpenAI token/voice cost while waiting).
  - Clear status pill in Side Panel (`"요기야" 대기 중` / `Listening for "Hey Yogi"`) whenever enabled, plus 1-click mute/off.

---

## 5. Sign-In-First Checkout Flow, Live E2E Interactive First-Use Guide, Tab Group Auto-Ungroup & Confetti

### 5.1 Instant Google Sign-In Before Checkout (`extension/ui/paywall.js`, `extension/settings.js`, `extension/background/index.js`)
- When a user clicks **any** Upgrade / Checkout / Start Trial CTA (in Paywall Step 3, Exit-Intent Discount Card, Settings Pro/Max cards, or Welcome Beat 4) while **signed out**:
  1. Instead of failing with `"Google로 로그인해 주세요"`, automatically invoke `chrome.runtime.sendMessage({ type: 'YOGI_SIGN_IN' })` with an inline button spinner (`"Google 로그인 중..."`).
  2. If the user cancels Google OAuth, show a gentle non-alarming inline message and leave the paywall/settings open.
  3. On sign-in success, immediately refresh account status (`yogiPlanIsPaid`, UI state) and **automatically continue straight into `YOGI_START_CHECKOUT`** (or `YOGI_START_TRIAL`) with the exact tier/interval/currency/exitOffer the user just clicked — zero second click required!
  4. Guard against already-paid users: if the signed-in Google account is *already* on that tier or higher, show an informative notice (*"이미 Pro 이용권을 사용 중이에요!"*) instead of double-charging!

### 5.2 Real-Webpage Interactive E2E First-Use Coach Guide (`extension/welcome.js`, `extension/background/index.js`, `extension/content/first-use-guide.js` NEW, `extension/sidepanel.js`)
Right after onboarding finishes (`finishWelcomeBtn` or `startTrialBtn` in `welcome.js`), guide the user through completing their **very first REAL task** on a live webpage using their own prompt (NOT a canned fake demo!):
- **Storage State (`chrome.storage.local`):**
  ```js
  yogiFirstUseGuide: {
    active: boolean,
    step: 1 | 2 | 3 | 4, // 1: Open Yogi panel, 2: Type or speak YOUR own request, 3: Watch Yogi work (Esc/Stop tip), 4: First task complete!
    targetTabId: number | null,
    completedAt: number | null,
    dismissed: boolean,
  }
  ```
- **Flow:**
  1. When `welcome.js` completes onboarding:
     - Set `onboardingComplete: true` and `yogiFirstUseGuide: { active: true, step: 1, dismissed: false }`.
     - Navigate to / focus a real live `http(s)` tab (reuse user's existing non-restricted web tab if one exists, otherwise open `https://www.google.com` or `https://www.naver.com` based on locale), and inject `content/first-use-guide.js`.
  2. **Step 1 (On-Page Coach Tooltip anchored near Corner Yogi / Top-Right Toolbar):**
     - *"1/3 · 먼저 요기를 열어보세요!"* — spotlights the floating corner Yogi pet (and mentions toolbar icon / `Alt+Shift+Y`). Auto-advances to **Step 2** the instant the Side Panel connects (`YOGI_SIDEPANEL_STATE: open: true`)!
  3. **Step 2 (Inside Side Panel Coach Banner anchored above Composer):**
     - *"2/3 · 이 페이지에서 해보고 싶은 일을 직접 입력하거나 마이크를 눌러 말해보세요!"* — shows 2–3 clickable *optional* inspiration chips adapted to the real current page, while highlighting the real composer input & mic button so the user types/speaks **their own real request**. Auto-advances to **Step 3** when `YOGI_START_TASK` (or live voice) fires!
  4. **Step 3 (Live Execution Tip — Non-Blocking):**
     - Compact floating coach tip while Yogi runs: *"3/3 · 요기가 직접 움직이고 있어요! 언제든 `Esc` 키나 중지 버튼으로 멈출 수 있어요."*
  5. **Step 4 (First Task Complete Celebration):**
     - When the user's real first task finishes (`status === 'done'`), show a crisp celebration toast + confetti burst (*"첫 요기 작업을 완료했어요! 이제 어떤 웹페이지에서든 자유롭게 부탁해 보세요."*), set `yogiFirstUseGuide.active = false, completedAt = Date.now()`, and never nag again!
  - Every step has a clean **"건너뛰기 / Skip guide"** button that immediately dismisses and persists `dismissed: true`.

### 5.3 Auto-Ungroup `"요기"` Tab Group on Task Finish (`extension/background/orchestrator.js`)
- Currently `ungroupYogiTabIfIdle(tabId)` is only called in `clearConversation()`.
- Upgrade `orchestrator.js` so that whenever ANY task transitions to a terminal state (`done`, `error`, `stopTask`):
  - For every tab associated with that task (`state.activeTabId` + `state.childTabIds`), check whether any *other* task is still actively `running` or `awaiting_approval` on that tab.
  - If idle, restore its original favicon (`syncTabFaviconBadge(tid, { active: false })`) AND automatically call `ungroupYogiTabIfIdle(tid)` so the `"요기"` Chrome Tab Group cleanly dissolves as soon as Yogi finishes!

### 5.4 Completion Confetti Effect + Settings Toggle (`extension/content/confetti.js` NEW, `extension/sidepanel.js`, `extension/settings.html`, `extension/settings.js`, `extension/background/orchestrator.js`)
- **Preference:** `chrome.storage.sync.confettiEnabled` (default `true` — ON by default, toggleable ON/OFF in Settings → Display / Notifications section!).
- **Implementation (`extension/content/confetti.js` + Side Panel lightweight canvas burst):**
  - Pure zero-dependency lightweight `<canvas>` particle burst (48 crisp paper/circle/star confetti pieces tinted in Yogi's active character palette + complementary accents, 1.4s physics decay, `pointer-events: none`, auto-cleans canvas from DOM on finish, strictly skipped when `confettiEnabled === false` or `prefers-reduced-motion: reduce`).
  - Triggered cleanly once when a task transitions to `status === 'done'` (broadcast `YOGI_TASK_CONFETTI` to the focused task tab + Side Panel so user sees the celebration wherever they're looking!).

---

## 6. Polar.sh + Groble Billing Portal, Dual Coupons & Settings Footer Landing Link

### 6.1 Dual Payment Split Preserved (USD = Polar.sh · KRW = Groble)
- Keep exact currency routing:
  - `KRW` → **Groble** (monthly ₩9,900 / annual ₩99,000 Pro; monthly ₩19,900 / annual ₩199,000 Max; legacy ₩4,900 Pro contracts untouched).
  - `USD` → **Polar.sh** (monthly `$7.99` / annual `$79.90` Pro; monthly `$15.99` / annual `$159.90` Max).
- Audit Polar USD checkout end-to-end (`billing.mjs` `createPolarCheckoutSession`, `handler.mjs`, `paywall.js`, `settings.js`) to ensure USD selection always launches a real Polar checkout session cleanly.

### 6.2 Real Working `Open Billing Portal` (`supabase/functions/yogi-api/billing.mjs`, `handler.mjs`, `extension/background/api.js`, `extension/background/index.js`, `extension/ui/paywall.js`, `extension/settings.js`)
- **Root Cause Audit:** Currently `openRetentionModal` renders `<a href="https://www.groble.im">` for Groble users and static `https://polar.sh/purchases/subscriptions` for Polar users (which requires separate Polar login and isn't an authenticated customer portal session).
- **Fix:**
  1. **Backend `action: 'billing_portal'` in `supabase/functions/yogi-api/handler.mjs` + `billing.mjs`:**
     - Looks up user's active entitlement (`provider`, `external_subscription_id`, `email`) via `yogi_status` / DB query.
     - **If `provider === 'polar'`:** Calls Polar Customer Sessions API (`POST https://api.polar.sh/v1/customer-sessions` using `POLAR_ACCESS_TOKEN`, looking up `customer_id` via `GET /v1/subscriptions/{external_subscription_id}` or `GET /v1/customers?email=...`) to mint an authenticated one-click `customer_portal_url`! Falls back gracefully to `https://polar.sh/purchases/subscriptions` only if Polar API returns no customer match.
     - **If `provider === 'groble'`:** Returns Groble's direct purchase/subscription management URL (`env('GROBLE_MANAGE_SUBSCRIPTION_URL') || 'https://www.groble.im/users/profile/purchase'`, configurable via secret).
     - Returns `{ url, provider }`.
  2. **Extension (`api.js` `requestBillingPortal()`, `background/index.js` `YOGI_OPEN_BILLING_PORTAL`, `paywall.js` `openRetentionModal`):**
     - Convert `Open billing portal` in `openRetentionModal` from a static `<a>` link into an interactive button that calls `YOGI_OPEN_BILLING_PORTAL` (showing brief loading state, opening the returned authenticated portal URL in a new tab via `chrome.tabs.create({ url })`, and falling back cleanly on error with a clear inline message — never a dead link!).
     - Also inspect why clicking `Open billing portal` in Settings felt broken (fix focus ring / styling to use dynamic character theme accent instead of hardcoded purple border, and ensure it works smoothly for both Groble & Polar subscribers!).

### 6.3 Polar & Groble Exit-Intent Coupons Live Setup
- Wire **both** providers' exit-intent 20% discount flows cleanly in `billing.mjs` + `paywall.js`:
  - **Polar (USD):** `POLAR_EXIT_DISCOUNT_ID` applied to `discount_id` in `createPolarCheckoutSession` when `applyExitOffer: true` (verify `allow_discount_codes: true` on Polar checkouts as well!).
  - **Groble (KRW):** `GROBLE_PRO_MONTHLY_DISCOUNT_URL` (and optional `GROBLE_PRO_ANNUAL_DISCOUNT_URL`) used when `applyExitOffer: true`.
- **Direct Setup During Implementation:** Using signed-in browser session (with user confirmation if login/2FA is required), create/verify the 20% exit discount in **Polar Dashboard** (`POLAR_EXIT_DISCOUNT_ID`) and **Groble Seller Dashboard** (`GROBLE_PRO_MONTHLY_DISCOUNT_URL`), register both via `supabase secrets set --project-ref zozcmydtvlqinyvevigs`, and verify live checkout creation with `applyExitOffer: true`!

### 6.4 Settings Footer Landing Page Link (`extension/settings.html`, `extension/i18n/ko.js`, `extension/i18n/en.js`)
- Add a clean button/link right inside `.settings-footer` alongside Privacy Policy and Send Feedback:
  - URL: `https://yogi-yogi.vercel.app/` (`target="_blank" rel="noopener noreferrer"`)
  - Label (`ko`): `"요기 홈페이지"` · (`en`): `"Yogi Website"`

---

## 7. Verification, Packaging & Deployment Plan

1. **Unit & Backend Tests (`./run-tests.sh`):**
   - `supabase/tests/backend.test.mjs`:
     - `action: 'billing_portal'` for Polar (mints `/v1/customer-sessions` portal URL + fallback), Groble (direct purchase management URL), and unauthenticated/free handling.
     - Polar `applyExitOffer` with `POLAR_EXIT_DISCOUNT_ID` + Groble `applyExitOffer` with `GROBLE_PRO_MONTHLY_DISCOUNT_URL`.
     - Preserves USD=Polar / KRW=Groble split and legacy ₩4,900 Pro contracts.
   - `tests/unit/v25-polish-wakeword-theme.test.mjs` (NEW):
     - `teammates.js`: Free cap = `1`, Pro & Max saved teammates unlimited (create 10+ teammates cleanly with distinct styles!), concurrency cap still Free `1` / Pro `2` / Max `6`.
     - `wakeword-core.js`: `matchesWakePhrase` matches `"요기야"`, `"헤이 요기"`, `"Hey Yogi"`, `"OK Yogi"` and rejects unrelated speech + enforces cooldown.
     - `theme-sync.js`: `computeAccentPalette` produces WCAG-safe light/dark accent variables for every palette color including `#52c47c`, `#ef4444`, `#1b1a18`.
     - `pet-renderer.js`: `working` (`state: 'running'`) renders distinct `[data-yogi-working-eyes]` + `[data-yogi-work-fx]` vs `idle`; bigger glasses (`r >= 3.4`) & sunglasses live inside `[data-yogi-gaze]`; all new accessories (`sprout`, `ribbon`, `crown`, `headphones`, `sunglasses`, `beret`, `flower`, `wizard`) render cleanly across all 6 shapes.
     - `sidepanel.js`: clicking options inside `#spTeammateCreator` does NOT close the drawer; `micLevel`-only `YOGI_VOICE_EVENT` does NOT rebuild `#spTimeline`; rail collapse toggle persists `yogiRailCollapsed`.
     - `orchestrator.js`: `done` / `stopTask` / `error` calls `ungroupYogiTabIfIdle` and broadcasts `YOGI_TASK_CONFETTI` when `confettiEnabled !== false`.
     - `background/index.js`: calls `chrome.runtime.setUninstallURL` with the Google Form URL; `YOGI_OPEN_BILLING_PORTAL` handler works.
     - `paywall.js` & `settings.js`: signed-out checkout click triggers `YOGI_SIGN_IN` then seamlessly continues to `YOGI_START_CHECKOUT`; Settings footer contains `https://yogi-yogi.vercel.app/` link and Confetti / Wake-word toggles.
     - `manifest.json`: version `2.5.0`, zero `alarms`.
2. **Real Chrome E2E (`tests/chrome-e2e/verify-chrome.mjs`):**
   - Verify Gate A–F + new v2.5 checks:
     - `chrome.runtime.setUninstallURL` registered with zero SW errors.
     - Side Panel: rail minimize/expand toggle, clicking shapes/colors/accessories inside `#spTeammateCreator` keeps drawer open and creates >2 teammates on Pro without cap error, dynamic mint/coral theme CSS vars applied, `micLevel` burst causes 0 DOM rebuilds of `#spTimeline`.
     - Settings: Confetti toggle, Wake-word toggle, bigger glasses + new accessories in Character Studio, `working` preview toggle, `Open billing portal` button wiring, footer landing link `https://yogi-yogi.vercel.app/`.
     - Signed-out checkout click triggers `YOGI_SIGN_IN` flow before `YOGI_START_CHECKOUT`.
     - On-page: `first-use-guide.js` renders live E2E coach spotlight & advances step-by-step; `confetti.js` mounts and cleans up canvas burst cleanly.
     - Visual screenshot inspection via `read_file` of Side Panel (dynamic Mint theme + minimized rail + teammate creator open), Settings (new accessories + working preview + footer), and On-Page First-Use Guide + Confetti!
3. **Production Deploy & Packaging:**
   - Configure Polar & Groble exit coupons in Supabase Secrets, deploy `yogi-api`, deploy Vercel if landing updated, run `./package-extension.sh --all`, commit cleanly on `main`, and `git push origin main`.
