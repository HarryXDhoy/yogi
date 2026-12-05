# Technical Specification: Yogi v2.2 Polish — Aside-Speed Agent Harness, Living Grok-Bot Pets, Interactive Onboarding, Grok-Bot Landing & Dual Billing

- **Date:** 2026-12-05
- **Source Intent:** [docs/intent/yogi-v2-2-polish.md](../intent/yogi-v2-2-polish.md)
- **Extension Version:** `2.2.0` (CWS Draft `klhgppkgfeldolidgodhgfnchoakdbol`, Direct ID `pkdhonmhnimkehmfdklgkgjieaeiiolc`)
- **Live Endpoints:** Landing `https://yogi-yogi.vercel.app/` · Supabase `zozcmydtvlqinyvevigs`

---

## 1. Root-Cause Diagnosis & High-Speed Reliable Agent Harness (Target: 1–2s / Step)

### 1.1 Verified Bottlenecks Found in Codebase Audit
1. **Double Serial OpenAI Network Roundtrip (`supabase/functions/yogi-api/openai.mjs`):**
   - `countAndBoundStep()` currently calls `POST /v1/responses/input_tokens` (+500–1,200 ms) **before every single** `POST /v1/responses` call — even for Free/Trial users (task-counted, not micro-won budgeted) and Paid users with abundant remaining monthly budget.
2. **Heavy Reasoning & Vision Overhead (`openai.mjs` & `orchestrator.js`):**
   - Step 1 runs `reasoning: { effort: 'medium' }` (+2–4 s) and captures/uploads full-resolution JPEG screenshots (`detail: 'auto'`) on Step 1 and every URL change even on clean DOM pages.
   - Calling standalone `update_plan` wastes an entire 3–5 s LLM roundtrip before the cursor makes its first move.
3. **~1,100 ms Artificial Local Dead Time (`orchestrator.js` & `executor.js`):**
   - `sleep(300)` pre-click + `watchMutations(220)` post-click + `sleep(260)` post-step + redundant `ensureMounted` ping/sync every loop iteration.
4. **Screen Perception Gaps (`extension/content/observer.js`):**
   - Line 251 drops icon-only buttons & unlabeled `[role="textbox"]` / `[contenteditable]` editors (ChatGPT, Notion, Gmail, Naver, YouTube comments).
   - Line 17 selector `[contenteditable="true"]` misses `[contenteditable=""]` and `[contenteditable="plaintext-only"]` (used by Gmail, X, Slack, modern React rich editors).
   - Misses interactive `cursor: pointer` cards/triggers and lacks clean editable-target prioritization and viewport-relative geometry + active-focus markers (`focused: true`).
5. **Broken Text Entry Bug (`extension/content/executor.js` lines 449–485):**
   - **Critical false-positive bug:** If the model targets a wrapper `<div>` / `<label>` / search container rather than the inner `<input>` or `[contenteditable]`, `setNativeValue(el, nextVal)` assigns a plain JS expando property `el.value = text` on the `<div>`, and `(verifiedValue || '').includes(text)` evaluates `true` — reporting success while **zero characters were typed** into the real field!
   - Synthetic `InputEvent` + `el.textContent = ''` corrupts Lexical, ProseMirror, Slate, Draft.js, and Korean IME controlled inputs.

### 1.2 Fast-Path Architecture (100% OpenAI API + Zero-Overage Preserved)
- **Zero-Extra-Roundtrip Budget Bound (`supabase/functions/yogi-api/openai.mjs`):**
  - Compute a fast deterministic conservative upper-bound token estimate locally:
    `estimatedInputTokens = ceil(utf8ByteLength(instructions + tools + observation) / 2.2) + (screenshot ? (detail === 'high' ? 2200 : 480) : 0) + 512`.
  - If `reserveCostMicro(env, model, estimatedInputTokens, MAX_OUTPUT_TOKENS) <= availableMicroKrw` (true on >95% of steps and always for Free/Trial task-counted plans), **skip** `/responses/input_tokens` and call `/v1/responses` immediately, then settle exact micro-won cost from `reply.usage`!
  - Only invoke `/v1/responses/input_tokens` when remaining budget is tight (`estimatedUpperCost > availableMicroKrw`), preserving 100% mathematical zero-overage guarantee.
- **Snappy Adaptive Reasoning & Vision (`openai.mjs` + `orchestrator.js`):**
  - Default routine steps (`click`, `type`, `scroll`, `batch_actions`, Step 1 on structured DOM): `reasoning.effort = 'low'` (or minimal fast mode when supported by model) + `screenshotDetail = 'low'` (resized <= 1024px JPEG quality 55, ~60–120 KB instead of 1.1 MB).
  - Escalate to `reasoning.effort = 'medium'` + `screenshotDetail = 'high'` ONLY on recovery (`recoveryHint` / `loopWarning`), `<canvas>` tasks (`hasCanvas`), or sparse DOM (`elements.length < 4`).
  - **Eliminate wasted `update_plan` turn:** Add optional `planStepUpdate` / allow `batch_actions` up to 5 micro-steps (e.g., `[click search wrapper, type query with submit: true]` in ONE roundtrip!) and instruct model to act immediately on Step 1 instead of wasting Step 1 solely on `update_plan`.
  - **Trim artificial local delays:** Pre-action cursor glide completes concurrently (~160–240 ms spring curve) instead of blocking 300 ms + 220 ms + 260 ms sequentially; cut inter-step settle delay to 80 ms on DOM-only updates (keeping `waitForTabSettled` on real navigations).

### 1.3 Grounded Screen Perception Upgrade (`extension/content/observer.js`)
- **Richer Interactive Selector:**
  - Include `[contenteditable="true"]`, `[contenteditable=""]`, `[contenteditable="plaintext-only"]`, `input:not([type="hidden"])`, `textarea`, `select`, `a[href]`, `button`, all ARIA interactive roles (`button`, `link`, `textbox`, `searchbox`, `combobox`, `tab`, `menuitem`, `option`, `checkbox`, `radio`, `switch`, `spinbutton`, `slider`), `label[for]`, and visible `cursor: pointer` elements with short direct text or SVG icon/title.
- **Never Drop Editable or Icon Controls:**
  - Never drop `input`, `textarea`, `select`, `[contenteditable]`, `[role="textbox"]`, `[role="searchbox"]`, `[role="combobox"]`, or clickable buttons with SVG/aria/title/neighboring-label context.
  - Mark `editable: true`, `focused: true` (for `document.activeElement`), `inViewport: true/false`, `kind: 'input' | 'textarea' | 'contenteditable' | 'button' | 'link' | ...`, and compact parent/landmark context (`section`) + nearby heading/placeholder hints.
- **Smart Relevance Prioritization:**
  - Sort/prioritize in-viewport editable fields, active modals/dialogs, and prominent primary buttons so they are never truncated past the 140-element cap on dense pages (Naver, Coupang, YouTube, Gmail).

### 1.4 Bulletproof Text Input Engine (`extension/content/executor.js` + `debugger-input.js` + `orchestrator.js`)
- **Real Editable Descendant / Focus Resolution:**
  - Before typing into `el`, resolve the actual editable target:
    1. If `el` is `<input>`, `<textarea>`, or `el.isContentEditable`, use `el`.
    2. Else if `el` is `<label for="...">`, resolve `#id`.
    3. Else query inner `el.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"], [role="searchbox"]')`.
    4. Else click `el` first (handles expanding search bars like YouTube/Naver/GitHub/Linear!), wait 90 ms, and check if `document.activeElement` (including inside Shadow DOM) became editable!
- **Never Fake `.value` on Non-Input Elements:**
  - Only call `setNativeValue()` when `target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'`.
  - For ANY `contenteditable` / rich editor (`ProseMirror`, `Lexical`, `Slate`, `Quill`, `Draft`, `[role="textbox"]`) OR whenever a native `<input>`/`<textarea>` fails strict post-write verification (reading actual `.value` back after 50 ms):
    - Escalate seamlessly in the **same step** (`needsCdp: true, cdpTool: 'type'`) to **Trusted CDP Typing (`cdpTypeText`)**:
      1. `cdpClick(cx, cy)` to guarantee genuine browser focus.
      2. If `clearFirst`: dispatch trusted `Cmd+A` (macOS) / `Ctrl+A` (Windows/Linux) + `Backspace` (via `Input.dispatchKeyEvent`).
      3. Dispatch `Input.insertText` with full UTF-8/Korean string (works cleanly with Hangul, React, Vue, Next.js, Lexical, ProseMirror, Slate, Gmail, Notion, Naver, YouTube!).
      4. If `submit`: dispatch trusted `Enter` (`rawKeyDown` + `keyUp`, `windowsVirtualKeyCode: 13`, `key: 'Enter'`).
      5. Re-read field text via content script verification (unless page navigated) to confirm non-empty persistence.

---

## 2. Living Grok-Bot Pets, Frameless Corner Pet & 60fps Physics Cursor

### 2.1 Living Grok-Bot Character Design (`extension/content/pet-renderer.js`)
Inspired directly by `https://grok.com/product/bot` (`baby-grok-bot` & Teammate Parade):
- **Tactile Organic Shapes (Expanded Dots Family — Zero Heavy Black Outlines):**
  - Built-in organic silhouettes with soft glossy inner depth & expressive dark-ink eyes (`#131211` on bright coats, `#ffffff` on obsidian coat):
    - `cursor` (Yogi Signature Pointer — sleek rounded soft-bevel pointer)
    - `orb` (Classic Grok Bot round blob)
    - `clover` (4-lobe playful cloud/clover like Grok Media/Teal Bot)
    - `bean` (tilted organic capsule like Grok Copy Bot)
    - `squircle` (soft tilted rounded square like Grok Data Bot)
    - `dome` (cute arch/ghost dome like Grok Gold Bot)
  - Rich vibrant Grok-Bot palette: Free (Violet `#885cf5`, Mint `#52c47c`, Cobalt `#4080ff`, Obsidian `#1b1a18`), Pro/Max (Tangerine `#f97316`, Coral `#ef4444`, Seafoam `#4fbba8`, Gold `#f59e0b`, Berry `#d9468f`, plus custom HEX picker).
  - Accessories (`none`, `glasses`, `cap`, `sparkles`, `halo`) + Pro/Max `.codex-pet.zip` (ChatGPT Pets spritesheet) and transparent PNG/WEBP/GIF support.
- **Universal Living Motion Engine (`YogiPetRenderer.mountAvatar` with `interactive: true`):**
  - **Mouse/Target Eye Tracking:** Eyes (`g[data-yogi-eyes]`) smoothly lerp (`±2.4px` horizontal, `±2.0px` vertical) toward the user's pointer (or toward the movement velocity vector when the Yogi cursor is gliding across a page!).
  - **Natural Periodic Blinking:** Randomized 2.6–5.2 s intervals with quick 130 ms `scaleY(0.1)` blink (paused during `happy` or `wink`).
  - **Idle Breathing & Micro-Tilt:** Subtle organic floating bob + gentle squash-and-stretch (`scale(1.03, 0.97)`) + playful hover bounce (`spring` pop + surprised wide eyes or happy smile on hover/click!).
  - **State Expressions:** `idle` (calm breathing + cursor gaze), `running` (energetic tilt + focused darting eyes + speed glow), `waiting` (curious tilted head + pulsing dot), `done` (joyful happy-arc eyes + celebratory hop), `error` (confused wobble).
  - Applies identically across **every surface**: Corner Launcher, On-Page Yogi Cursor, Side Panel header & empty state, Onboarding (`welcome.html`), Settings Character Studio, and Landing Page (`landing/`).

### 2.2 Frameless Living Corner Pet Launcher (`extension/content/corner-launcher.js`)
- **Remove the ugly pill box completely:** Zero pill border, zero opaque background capsule, zero "요기" text badge blocking the page!
- **Pure Living Pet Floating in the Corner (`48×48px` clickable hit area, frameless):**
  - Only the cute living Yogi pet (or Pro/Max custom animated pet sprite) sits in the bottom-right corner with a soft ambient ground shadow (`radial-gradient` drop shadow underneath that shrinks/grows as the pet gently floats!).
  - Eyes continuously follow the user's mouse cursor across the webpage, blink naturally, perk up and hop slightly on hover, and show a tiny whisper tooltip (`요기 열기` / custom pet name) + tiny `×` dismiss icon **only on hover**.
  - Still draggable smoothly to any corner/edge (persisted in `chrome.storage.local`) and hides gracefully when Yogi's on-page cursor or panel is open.

### 2.3 Silky 60fps Physics Cursor (`extension/content/overlay-cursor.js`)
- Replace stiff CSS linear `transform` transitions with a dedicated **`requestAnimationFrame` Cubic-Bezier + Critically-Damped Spring Cursor Engine**:
  - Computes a graceful curved arc (quadratic/cubic Bezier control offset proportional to travel distance, clamped 18–72 px) over **220–420 ms** (fast and snappy, never sluggish!).
  - **Velocity-Driven Body Lean & Eye Gaze:** Pet tilts naturally (`±12°`) in the direction of motion and looks directly at the destination target while flying there!
  - **Tactile Click Press:** Smooth press-down squash (`scale(0.84, 1.08)` → elastic spring rebound `1.06` → `1.0`) synchronized with a crisp expanding ring ripple right at the exact click point.
  - **Smooth Target Highlight:** Soft rounded focus halo animates smoothly to the target bounding rect without jarring jumps.

---

## 3. Live Voice Shortcut Fix (`Alt+Shift+V`)

### 3.1 Root Causes
- `chrome.commands.onCommand` called `await chrome.tabs.query(...)` before `chrome.sidePanel.open()`, breaking Chrome's synchronous user-gesture requirement in many states.
- Called `ensureMounted(..., { startVoice: true })`, which failed silently on restricted tabs (`chrome://newtab`, Chrome Web Store, PDFs) and never toggled OFF when voice was already active.

### 3.2 Reliable Cross-Tab Toggle Design (`extension/background/index.js` + `sidepanel.js`)
- Track `voiceStateActive` directly in the service worker (`voiceSessionState`: `'idle' | 'connecting' | 'listening' | 'speaking'`).
- On `chrome.commands.onCommand('toggle-voice', tab)` (Chrome passes `tab` synchronously as the 2nd argument!):
  1. Immediately invoke `chrome.sidePanel.open({ windowId: tab.windowId })` synchronously (no `await` beforehand!) when opening so the user-gesture token is preserved!
  2. If voice is currently active (`['connecting', 'listening', 'speaking'].includes(voiceSessionState)`):
     - Immediately stop offscreen voice (`OFFSCREEN_VOICE_STOP` + `closeOffscreenVoiceDoc()`) and broadcast `{ type: 'YOGI_VOICE_EVENT', state: 'ended' }` to Side Panel + active tab.
  3. If voice is idle:
     - Start voice **directly inside the background service worker** (`startVoiceSessionForTab(tab?.id)`) — works identically on **normal websites AND restricted pages** (`chrome://newtab`, Chrome Web Store, PDFs) without depending on content-script injection!
     - Sync active voice state to Side Panel (and content overlay if mounted on a normal page) so the live mic meter, mute button, and live transcript bar appear immediately!

---

## 4. User-Friendly Interactive Onboarding (`extension/welcome.html`, `welcome.css`, `welcome.js`)

Upgrade from static 3-card form to a **delightful, Grok-Bot-grade 4-beat guided flow** (fast — completable in <30 seconds, zero jargon, light + dark support):
1. **Beat 1 — Meet & Customize Your Living Yogi Pet (Instant Delight):**
   - Large living Yogi pet right on stage following the user's mouse with blinking eyes and a warm greeting bubble.
   - 1-tap inline quick customizer right in onboarding (pick shape: Cursor / Orb / Clover / Bean / Squircle / Dome + pick color + optional name) — saves live to `yogiCharacter` immediately so the user bonds with *their* Yogi in 3 seconds!
   - Pick primary goal chip (Superwall Step 1 personalization: 반복 작업 자동화 / 웹 조사·요약 / 공부·그래프 / 클릭 안내).
2. **Beat 2 — 3-Second Google Sign-In & 1-Click Site Access:**
   - Clear, calm visual explanation ("결제·전송·삭제·비밀번호는 절대 혼자 누르지 않아요") + big primary **Google로 3초 만에 시작하기** pill button + optional 1-click site access permission toggle (allowing the frameless corner pet & cross-tab workflows).
3. **Beat 3 — Live 60fps Interactive Playground ("Aha!" Moment):**
   - Interactive mock browser using the user's **just-customized living pet**!
   - Clicking a sample task ("고래 문서 검색해서 요약해줘" / "문의 버튼에 동그라미로 알려줘") triggers the real 60fps curved-spring pet cursor flying to the search bar, typing smoothly character-by-character, clicking, rendering a crisp Markdown summary card, or drawing a freehand coral annotation + bottom subtitle!
4. **Beat 4 — Ready to Go + 7-Day Free Pro Trial Offer:**
   - Crisp reminder of `Alt+Shift+Y` (사이드 패널) & `Alt+Shift+V` (라이브 음성), plus a clean 1-click **7일 무료 Pro 체험 시작** (highlighting 2개월 무료 연간 혜택) or **무료로 바로 시작하기** button that opens the Side Panel immediately.

---

## 5. `grok.com/product/bot`-Grade Landing Page with Scroll Choreography (`landing/`)

Grounded directly in our live capture of `https://grok.com/product/bot`:
- **Visual System:**
  - **Dark-first warm obsidian default** (`#131211` canvas, `#1b1a18` surface, `#201f1d` elevated stage, `1px solid #2b2927` hairline borders, `#ffffff` headings, `#9d9992` muted editorial copy) + crisp **Light warm-ivory toggle** (`#ffffff` / `#f7f6f2` / `#0a0a0a`), keeping `#885cf5` Yogi accent and `#00c853` done indicator.
  - **Zero third-party website screenshots**, zero pastel rainbows; preserves `googlebf1fa18a6962d850.html`, `privacy.html`, `vercel.json`, `analytics.js`, and KO/EN switcher (`english.js` + `language.js`).
- **Editorial Layout & Scroll-Driven Effects (`IntersectionObserver` + `requestAnimationFrame` scroll progress — smooth 60fps, `prefers-reduced-motion` safe):**
  1. **Sticky Glass Header + Top Scroll Progress Hairline:** Minimal brand mark, clean nav links, KO/EN toggle, Light/Dark toggle, high-contrast white pill `Chrome에 추가` CTA.
  2. **Asymmetric Split Hero (`grok.com/product/bot` signature):**
     - Eyebrow: `YOGI V2.2 | 크롬 브라우저 AI 동반자`
     - Left: Bold 68px tight-tracked display headline + dual pill CTAs (`Chrome에 무료로 추가 · 7일 Pro 체험`, `요금제 보기`).
     - Right: Two-tone editorial statement (bright primary clause + muted continuation).
  3. **Interactive `baby-yogi-bot` Live App Stage (Hero Centerpiece):**
     - Rounded `28px` `#201f1d` macOS-chrome stage with clickable left-sidebar Yogi characters (`리서치 요기`, `캔버스 요기`, `멀티탭 요기`, `음성 요기`) — each with its own living eye-tracking Grok-Bot character, switching live animated demo threads + real embedded HD E2E video (`assets/yogi-e2e-demo.mp4`, with Play/Sound/Fullscreen controls + smooth scroll scale-in!).
  4. **Living Pet Parade Section (`Work with Yogi like a teammate` — Scroll Parallax + Mouse Eye Tracking):**
     - Full-width notched hairline divider + split editorial header + **8 distinct living organic Grok-Bot pets** (terracotta, coral, tangerine, gold dome, mint bean, seafoam clover, cobalt squircle, violet orb) in a playful horizontal wave that **shifts laterally on scroll (parallax), tracks your mouse cursor with all 16 eyes simultaneously, blinks organically, and springs/bounces when clicked or hovered!**
  5. **Interactive 2-Column Bento Showcase (`What Yogi can do`):**
     - Staggered scroll-reveal cards (`translateY(28px) -> 0`, blur-to-sharp fade) with live animated inner UI previews:
       - Fast 1–2s Browser Control & Bulletproof Text Entry (mini animated cursor + `• 내가 제어 중` badge)
       - Rich Markdown Tables, Checklists & Searchable History
       - Direct `<canvas>` Freehand Drawing & Layered Screen Annotations
       - Live OpenAI Realtime Voice (`Alt+Shift+V` + animated waveform bars)
  6. **Stacked Editorial Before/After Case Cards (Scroll-Linked Stagger):**
     - Mirrors `grok.com/product/bot` Section 4: left side headline + `Before` vs `After` metric comparison, right side live workflow checklist + floating living-pet callout bubble.
  7. **Interactive Dots Character Studio + Pro/Max ChatGPT Pets Preview:**
     - Live interactive studio right on the landing page with all 6 organic shapes, colors, eyes, accessories, and living eye-tracking preview.
  8. **Dual KRW/USD Pricing with Bold Visual 2-Months-Free Annual Discount:**
     - Prominent Annual toggle pill with glowing **`2개월 무료 · 17% 할인`** badge.
     - On Annual selected: strikethrough original 12-month price (`₩118,800` → **`₩99,000/년`**, `₩238,800` → **`₩199,000/년`**; `$95.88` → **`$79.90/yr`**, `$191.88` → **`$159.90/yr`**) + monthly-equivalent callout (`월 8,250원 꼴 · 19,800원 절약` / `월 16,583원 꼴 · 39,800원 절약`) + highlighted discount pill on Pro & Max cards!

---

## 6. Dual Billing Updates: Annual 2-Months-Free, Groble Cleanup & Direct Polar.sh Setup

### 6.1 Exact Updated Pricing Matrix (2 Months Free = 10× Monthly)
| Tier | Korea KRW (Groble) | Global USD (Polar.sh) | Monthly AI Budget | Tabs | Steps / Calls | Voice (min/day/mo) | Custom Pets |
|---|---|---|---|---:|---:|---:|---|
| **Free** | ₩0 | $0 | 10 tasks/mo | 1 | 30 / 33 | 4 / 20 / 100 | Built-in Dots (4 colors) |
| **Pro** | **₩9,900/mo** · **₩99,000/yr** (~~₩118,800~~, **2개월 무료**) | **$7.99/mo** · **$79.90/yr** (~~$95.88~~, **2 mos free**) | ₩8,900/mo | 2 | 256 / 515 | 6 / 40 / 200 | Full Dots + `.codex-pet.zip` / PNG / WEBP / GIF |
| **Max** | **₩19,900/mo** · **₩199,000/yr** (~~₩238,800~~, **2개월 무료**) | **$15.99/mo** · **$159.90/yr** (~~$191.88~~, **2 mos free**) | ₩18,900/mo | 6 | 512 / 1,024 | 12 / 120 / 600 | Full Dots + `.codex-pet.zip` / PNG / WEBP / GIF |

*Synced identically across:*
- `supabase/functions/yogi-api/billing.mjs` (`V22_PRICING`: `annualPriceKrw: 99000 / 199000`, `annualPriceUsdCents: 7990 / 15990`)
- `extension/ui/paywall.js`, `extension/settings.html/.js`, `extension/i18n/ko.js`, `extension/i18n/en.js` (with visual strikethrough original price + `2개월 무료` / `2 months free` pill badge!)
- `landing/index.html`, `landing/english.js`, `docs/chrome-web-store.md`

### 6.2 Groble Product Cleanup & Annual Price Update (via Aside)
- **Strict Zero-Disruption Safety Rule:** Inspect sales/subscriber count on EVERY existing product before touching anything!
  - `f4T5ge` (₩4,900/mo, active grandfathered subscribers) → **NEVER delete or modify**.
  - `px5G39` (₩53,900/yr) → Check if it has active subscribers; if 0 subscribers and deletable, delete (or pause); if >=1 subscriber, leave untouched!
  - `UiUmxn` (₩9,900/mo, `판매중단`) → Check if deletable (if Groble allows deleting with no active subscribers, delete cleanly; if Groble blocks deletion due to past order history, confirm & report clearly).
  - `VYawLk` (Pro v2.2 연간) & `CkRwEY` (Max 연간) → Update price from ₩108,900 → **₩99,000** and ₩218,900 → **₩199,000** (or recreate cleanly if Groble locks price editing on published subscriptions, deleting the old zero-sale ones), and update Supabase secrets (`GROBLE_PRO_ANNUAL_PRICE_KRW=99000`, `GROBLE_MAX_ANNUAL_PRICE_KRW=199000` + IDs/URLs).

### 6.3 Direct Polar.sh Global USD Setup (via Aside — Signed in as `harryjaewon@gmail.com`)
Execute directly in Aside browser on `https://polar.sh`:
1. Complete Organization creation (`Set up my business` → create org e.g. `Yogi` / slug `yogi-app` or `yogi`, website `https://yogi-yogi.vercel.app/`).
2. Create the 4 Recurring USD Subscription Products:
   - `Yogi Pro (Monthly)` — **$7.99 / month**
   - `Yogi Pro (Annual — 2 Months Free)` — **$79.90 / year**
   - `Yogi Max (Monthly)` — **$15.99 / month**
   - `Yogi Max (Annual — 2 Months Free)` — **$159.90 / year**
3. Create Webhook Endpoint:
   - URL: `https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/polar-webhook`
   - Events: `order.paid`, `order.refunded`, `subscription.active`, `subscription.updated`, `subscription.canceled`, `subscription.revoked`
   - Capture generated `POLAR_WEBHOOK_SECRET`.
4. Generate Organization Access Token (`checkouts:write`, `products:read`, `subscriptions:read`, `orders:read`) → capture `POLAR_ACCESS_TOKEN`.
5. Wire all 6 Polar secrets into Supabase (`supabase secrets set POLAR_ACCESS_TOKEN=... POLAR_WEBHOOK_SECRET=... POLAR_PRO_MONTHLY_PRODUCT_ID=... POLAR_PRO_ANNUAL_PRODUCT_ID=... POLAR_MAX_MONTHLY_PRODUCT_ID=... POLAR_MAX_ANNUAL_PRODUCT_ID=...`) without ever printing secret values!
6. Verify live `polar-webhook` endpoint responds cleanly (401 on unsigned POST, no longer 503!).
7. If Polar requires government-ID KYC / payout bank link before live customer charges clear, stop ONLY at that legal verification screen and report the exact remaining 1-step link to the user.

---

## 7. Verification Gates, Deployment & Git Push

1. **Unit & Backend Tests (`./run-tests.sh`):**
   - Add tests verifying: fast-path token-bound bypass when budget is sufficient + tight-budget `/input_tokens` fallback; `observer.js` captures `[contenteditable=""]`, `plaintext-only`, and icon controls; `executor.js` resolves wrapper->inner `<input>` and never false-positives `.value` on a `<div>`; `V22_PRICING` 2-months-free annual numbers (`99000`, `199000`, `7990`, `15990`); living pet eye-tracking & 6-shape rendering; frameless corner launcher (zero `.pill` border).
2. **Real Chrome E2E Verification (`node tests/chrome-e2e/verify-chrome.mjs`):**
   - **Gate A:** MV3 SW v2.2 active, zero errors, `toggle-voice` command triggers voice start/stop cleanly even on restricted tabs.
   - **Gate B:** New interactive Onboarding (`welcome.html`) — living pet customization + 60fps playground demo + goal capture.
   - **Gate C:** Settings Character Studio (all 6 Grok-Bot shapes + living eyes + Pets) & Paywall (visual 2-months-free strikethrough + discount badges in KRW & USD).
   - **Gate D:** Side Panel (Markdown, History Drawer, inline `ask_user`, 48h trial banner, living header pet).
   - **Gate E:** Hostile-CSS Web App — **frameless living corner pet** (zero pill border), **bulletproof text typing** into (i) normal `<input>`, (ii) wrapper `<div>` containing nested React-like `<input>`, and (iii) `<div contenteditable="plaintext-only">` verifying real typed text persists, plus `<canvas>` `draw_canvas`, layered annotations, and 60fps curved cursor!
   - **Gate F:** New `grok.com/product/bot`-grade Landing Page — Dark & Light visual screenshots inspected via `read_file`, interactive `baby-yogi-bot` tabs, living 8-pet parade, scroll-reveal triggers, real MP4 video, and KRW/USD 2-months-free visual strikethrough discount!
3. **Production Deploy & Sync:**
   - Deploy Supabase Edge Functions (`yogi-api`, `groble-webhook`, `polar-webhook`).
   - Deploy redesigned `landing/` to Vercel production (`https://yogi-yogi.vercel.app/`) and verify HTTP 200.
   - Re-record refreshed CWS screenshots & demo video if needed, rebuild `dist/yogi-chrome-web-store.zip`, and update CWS `klhgppkgfeldolidgodhgfnchoakdbol` unpublished draft (`v2.2.0`) with updated annual 2-months-free copy & refreshed build.
   - Commit clean changes on `main` (never committing `.env.local` or secrets) and **`git push origin main`**.
