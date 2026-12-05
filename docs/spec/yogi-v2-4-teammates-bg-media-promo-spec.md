# Technical Specification: Yogi v2.4 — Grok-Bot Persistent Teammates, HeyClicky Background Tasks & Live Subtitles, Image/File Creation, Polar Finalization, UX Bugfixes & Animated Promo Film

- **Date:** 2026-12-06
- **Source Intent:** [docs/intent/yogi-v2-4-teammates-bg-media-promo-intent.md](../intent/yogi-v2-4-teammates-bg-media-promo-intent.md)
- **Extension Target Version:** `2.4.0`
- **Live Endpoints:** Landing `https://yogi-yogi.vercel.app/` · Supabase `zozcmydtvlqinyvevigs`

---

## 1. Grok-Bot Persistent Teammates (Replacing Duplicate Task Icons)

### 1.1 Root Cause of v2.3 Duplicate Red Cursors
In v2.3, `orchestrator.js` assigned teammate slots only across *running* tasks, so completed or sequential tasks all fell back to Slot 0 (the user's red cursor) and stacked up as identical avatars in `spTeammateRail`.

### 1.2 Persistent Teammate Registry (`extension/background/teammates.js` + `chrome.storage.local` / `sync`)
Model teammates after **Grok Bot** — persistent digital coworkers, each with its own identity, rules, appearance, and continuous conversation thread:
- **Data Model (`YogiTeammate`):**
  ```js
  {
    id: 'tm_default' | 'tm_<uuid>',
    slot: 0..5,
    name: string,               // e.g. "요기", "리서치 요기", "정리 요기"
    role: string,               // e.g. "웹 조사 및 표 정리", "이메일·문서 초안"
    instructions: string,       // Persistent teammate rules/bio injected into system prompt
    shape: 'cursor' | 'orb' | 'clover' | 'bean' | 'squircle' | 'dome',
    color: '#885cf5' | ...,     // Distinct default palette per slot (never duplicating Slot 0!)
    eyes: 'classic' | 'happy' | 'wink' | 'star' | 'dot',
    accessory: 'none' | 'glasses' | 'cap' | 'sparkles' | 'halo',
    tabGroupColor: 'purple' | 'cyan' | 'blue' | 'orange' | 'red' | 'yellow',
    pinned: boolean,
    isDefault: boolean,         // Slot 0 syncs with user's primary yogiCharacter
    lastTaskId: string | null,
    lastTabId: number | null,
    createdAt: number,
    updatedAt: number,
  }
  ```
- **Default Roster Presets (Auto-assigned Distinct Defaults on `+ New Teammate`):**
  - **Slot 0 (Primary):** Mirrors `chrome.storage.sync.yogiCharacter` (default `#885cf5` `cursor`).
  - **Slot 1:** Mint Clover (`#4fbba8`, `clover`, `happy`, `'cyan'`, default name `리서치 요기` / `Research Yogi`).
  - **Slot 2:** Cobalt Squircle (`#4080ff`, `squircle`, `classic`, `'blue'`, default name `정리 요기` / `Docs Yogi`).
  - **Slot 3:** Tangerine Bean (`#f97316`, `bean`, `wink`, `'orange'`, default name `쇼핑 요기` / `Shop Yogi`).
  - **Slot 4:** Coral Orb (`#ef4444`, `orb`, `star`, `'red'`, default name `크리에이터 요기` / `Creative Yogi`).
  - **Slot 5:** Gold Dome (`#f59e0b`, `dome`, `classic`, `'yellow'`, default name `데이터 요기` / `Data Yogi`).
  - If Slot 0 uses one of those colors (e.g. `#ef4444`), new teammate creation automatically picks the first unused `(color, shape)` pair so two teammates in the rail NEVER look identical by default!
- **Tier Caps:**
  - **Free (`plan === 'free'`):** 1 persistent teammate (Slot 0). Clicking `+` (`#spMultiTabBtn`) immediately opens the Superwall landing-style pricing modal (with Exit-Intent save card on dismiss).
  - **Pro (`plan === 'pro'`):** Up to **2 persistent teammates** (and up to 2 simultaneous running tasks). Clicking `+` when already at 2 offers 1-click upgrade to Max (6 teammates).
  - **Max (`plan === 'max'`):** Up to **6 persistent teammates** (and up to 6 simultaneous running tasks).
- **Side Panel Rail UX (`extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`):**
  - Left `58px` rail renders **persistent teammates** (1 avatar per teammate — NEVER duplicating completed tasks!).
  - Clicking a teammate switches the active conversation thread to that teammate (`selectedTeammateId`), shows its name/role in the header, and if that teammate has a running/active tab, focuses that tab cleanly.
  - Clicking `+` on Pro/Max opens a sleek **Create Teammate Modal/Drawer** (`#spTeammateCreator`): Name input, Role/Instructions input, 6-shape selector, Pro color swatches, eyes/accessory selector, and "Create & Start" CTA (with 1-click quick templates like *리서치*, *자료 정리*, *쇼핑 비교*, *이미지·문서 제작*).
  - Right-click or `⋯` button on a non-default teammate allows **Edit / Pin / Delete** cleanly.
- **Orchestrator Wiring (`extension/background/orchestrator.js`):**
  - `startTask({ tabId, goal, teammateId, executionMode, ... })` binds the task to `teammateId`, passes `teammate` identity (`name`, `persona`, `role`, `instructions`) in `observation.character`, and uses `teammate` for that tab's on-page cursor, favicon badge, and Chrome Tab Group color.
  - Background messages: `YOGI_TEAMMATES_LIST`, `YOGI_TEAMMATES_CREATE`, `YOGI_TEAMMATES_UPDATE`, `YOGI_TEAMMATES_DELETE`.

---

## 2. HeyClicky-Style Background Task Classification, Execution & OS Desktop Notifications

### 2.1 Automatic Foreground vs. Background Task Classification
Export pure classifier `classifyExecutionMode({ goal, activeTabUrl, teammateId, activeTeammateId, explicitMode })` in `extension/background/orchestrator.js`:
- **Explicit override:** User can toggle **"백그라운드로 실행 / Run in background"** pill in the Side Panel composer (or force foreground).
- **Automatic Background Classification (HeyClicky parity):**
  - Long multi-step research/comparison/collection prompts (e.g., matching multi-site search, comparison tables, crawling/summarizing multiple pages, generating reports/spreadsheets/images, "조사해줘/비교해줘/정리해서 파일로/찾아서 정리/백그라운드로/뒤에서/알아서 찾아줘", English "research/compare/compile/gather/find across/create spreadsheet/in background").
  - Any task dispatched to a **secondary teammate** while the user stays on their current tab.
  - Any task started from a **restricted URL** (`chrome://newtab`) that needs web browsing.
- **Foreground Execution:**
  - Immediate on-page interactive actions on the current page (`click`, `fill`, `draw_canvas`, `annotate`, `guide` mode, "여기 눌러줘", "이 화면 설명해줘", "그래프 그려줘").

### 2.2 Non-Intrusive Background Execution Mechanics
- When `executionMode === 'background'`:
  - If the task needs a webpage (or a secondary teammate starts fresh), spawn/reuse a background tab with `chrome.tabs.create({ url, active: false })` — **NEVER stealing active tab focus** from the user!
  - Immediately place the background tab into the `"요기"` (`"Yogi"`) Chrome Tab Group (`collapsed: false`, matching teammate color) and paint that teammate's **Tab Favicon Character Badge** while running.
  - Skip `captureVisibleTab` when the tab is unfocused (`!tab.active`) and rely on our upgraded v2.3 hierarchical `ariaTree` + `stepDelta` + `elements[]` (zero wrong-tab screenshots!).
  - Show a compact live **Background Working** chip + step progress inside the Side Panel teammate rail & timeline, with a 1-click **"탭 보기 / View tab"** button.
  - When done, keep the result tab accessible in the `"요기"` tab group (or close scratch blank tabs if the result is purely a downloaded file/summary) and restore its original favicon cleanly.

### 2.3 Free Daily Background Limit (1/day) & Pro/Max Unlimited
- **Free (`plan === 'free'`):** Strictly **1 background task per KST day** (`freeDailyBackgroundLimit = 1`).
  - Attempting a **2nd background task on the same day** returns `code: 'background_daily_limit'` (and client-side pre-check from `accountStatus.quotas.backgroundTasksUsedToday >= 1`) and **immediately opens the Superwall landing-style pricing paywall** (with Exit-Intent 20% discount save card when dismissed)!
- **Pro / Max / 7-Day Trial:** **Unlimited** background tasks (subject only to monthly budget & concurrency cap 2 / 6).

### 2.4 OS Desktop Notifications (`chrome.notifications`)
- Add `"notifications"` (and `"downloads"` for Section 3) to `extension/manifest.json` `"permissions"`.
- In `extension/background/orchestrator.js` & `extension/background/index.js`:
  - Trigger crisp native OS notifications via `chrome.notifications.create(notifId, ...)` whenever:
    1. **Task Completed (`done`)** — especially when the task ran in background OR its tab/window isn't currently focused! Title: `"{teammateName} 작업 완료"`, Message: concise 1–2 line summary, Icon: teammate icon or `icons/icon-128.png`.
    2. **User Input / Approval Needed (`awaiting_approval`)** — Title: `"{teammateName} · 확인이 필요해요"`, Message: exact approval/question text.
    3. **Task Error (`error`)** — when running in background so user isn't left waiting silently.
  - Store `notificationId -> { taskId, tabId, windowId, teammateId }` in memory/session.
  - Handle `chrome.notifications.onClicked`: immediately focus that Chrome window (`chrome.windows.update(windowId, { focused: true })`), activate the task tab (`chrome.tabs.update(tabId, { active: true })`), open Side Panel if needed, and clear the notification!

---

## 3. File Creation (`create_file` + OpenAI `code_interpreter`) & Image Generation (`generate_image`)

### 3.1 Strict 100% OpenAI API + Unified KRW Ledger + Free Conversion Funnel

| Capability | Engine | Plan Policy | Trigger on Exceed / Block |
|---|---|---|---|
| **Lightweight File (`create_file`)** (`md`, `csv`, `txt`, `json`, `html`, `svg`) | Browser Blob / data URL + `chrome.downloads.download` (₩0 extra API fee) | **Free:** 1 free taste file total/period (`freeLightFilesLimit = 1`); **Pro/Max/Trial:** Unlimited | Free 2nd file attempt → **Superwall Pricing Paywall + Exit-Intent Discount** |
| **Rich Document / Chart (`run_code_interpreter`)** (`xlsx`, `docx`, `pdf`, `png` chart, Python analysis) | **100% OpenAI Responses API** `code_interpreter` tool (`container: { type: 'auto' }`) | **Pro / Max / Trial only** (Free = 0) | Free 1st attempt → **Superwall Pricing Paywall + Exit-Intent Discount** |
| **Image Generation (`generate_image`)** (`png` / `webp`, 1024×1024 / landscape / portrait) | **100% OpenAI API** (`/v1/images/generations` `gpt-image-1` or Responses `image_generation`) | **Pro / Max / Trial only** (Free = 0) | Free 1st attempt → **Superwall Pricing Paywall + Exit-Intent Discount** |

### 3.2 Backend & Tool Implementation (`supabase/functions/yogi-api/`)
1. **New Migration `supabase/migrations/202612060004_yogi_v2_4_bg_media_quotas.sql`:**
   - Add per-user daily background counter & free light file counter tracking in `yogi.usage_periods` (or columns on `yogi.user_profiles`: `bg_day_key text`, `bg_day_count integer default 0`, `free_files_created integer default 0`) with atomic RPC helpers:
     - `yogi.consume_feature_quota(p_user_id uuid, p_feature text, p_now timestamptz)` returning `{ allowed, plan, reason, used, limit }` for `'background_task'`, `'light_file'`, `'rich_file'`, `'image_generation'`.
   - Extend `yogi.resolve_window` / `yogi_status` to return:
     - `monthlyBudgetKrw` (exact DB entitlement budget, e.g. `4500`, `8900`, `18900`),
     - `legacyProUpgradeAvailable`: `boolean` (`true` when `plan = 'pro' AND not is_trial AND monthly_budget_krw < 8900`),
     - `quotas`: `{ backgroundUsedToday, backgroundDailyLimit, lightFilesUsed, lightFilesLimit, imageGenAllowed, codeInterpreterAllowed }`.
   - Zero scheduled-routine tables.
2. **OpenAI Pricing & Settlement (`billing.mjs`, `openai.mjs`, `handler.mjs`):**
   - Add `action: 'generate_image'` and `action: 'code_interpreter'` (and `action: 'check_feature_quota'`) endpoints to `yogi-api/handler.mjs`:
     - **Image Generation (`generate_image`):** Calls `https://api.openai.com/v1/images/generations` (`model: env('YOGI_IMAGE_MODEL') || 'gpt-image-1'`, `size`, `quality: 'medium'`), enforces strict 100% OpenAI origin, reserves & settles exact KRW cost (`IMAGE_MEDIUM_KRW ≈ 60원` / configurable env `YOGI_IMAGE_GEN_KRW`), returns `{ imageDataUrl, revisedPrompt, mimeType: 'image/png', filename }`.
     - **Code Interpreter (`code_interpreter`):** Calls `https://api.openai.com/v1/responses` with `tools: [{ type: 'code_interpreter', container: { type: 'auto' } }]`, fetches any container-generated file bytes (`GET /v1/containers/{container_id}/files/{file_id}/content`) with size guard (`<= 8 MB`), reserves & settles token + container session cost (`CONTAINER_SESSION_KRW ≈ 45원` / configurable env `YOGI_CODE_INTERPRETER_KRW`), returns `{ summary, files: [{ filename, mimeType, base64 }] }`.
   - Add 3 new agent tools in `supabase/functions/yogi-api/tools.mjs`:
     - `create_file({ filename, format, content, reason })` — instant browser download for `md/csv/txt/json/html/svg`.
     - `generate_rich_file({ task, outputFormat, dataSummary, reason })` — invokes `code_interpreter` backend for `.xlsx`, `.docx`, `.pdf`, charts.
     - `generate_image({ prompt, size, reason })` — invokes `generate_image` backend for crisp generated images.
   - All 3 tools support clean Side Panel rendering: generated images show inline thumbnail + **"다운로드 / Save PNG"** button; generated files show crisp file card (`filename`, size, format badge, **"다시 다운로드 / Download"** button) and auto-save via `chrome.downloads.download`!
3. **Free Paywall Trigger on Limit Hit (`orchestrator.js` + `sidepanel.js` + `paywall.js`):**
   - Whenever Free attempts `generate_image`, `generate_rich_file`, 2nd `create_file`, or 2nd daily background task, emit structured error `{ code: 'paywall_required', feature, plan: 'free', requiresUpgrade: true }`.
   - Side Panel immediately calls `openUpgradePaywall({ initialStep: 3, triggerFeature: feature })` displaying the **landing-style KRW/USD 2-months-free pricing cards** right away, and if the user clicks Close (`×`), triggers **Superwall Stage 2 Exit-Intent Discount Save Card**!

---

## 4. Six Real-World UX & Visual Bugfixes

### 4.1 Remove Mouse-Movement Interrupt (Esc & Buttons Only)
- **`extension/content/overlay-cursor.js`:**
  - Delete the `window.addEventListener('mousemove', ...)` takeover block (`lines 314-333`) and unused `mouseAnchor`/`mouseTravel`/`ignoreMouseUntil` tracking.
  - Keep `Escape` key handler (`e.key === 'Escape'`), `"내가 할게요"` (`takeoverBtn`), and `"중지"` (`stopBtn`) intact.
- **`extension/i18n/ko.js` & `en.js`:**
  - Update `takeoverBanner` copy:
    - `ko`: `'요기가 작업 중 · Esc 또는 중지 버튼으로 바로 멈춤'`
    - `en`: `'Yogi is working · Press Esc or Stop to pause'`

### 4.2 Unwrapped Full-Text On-Page Cursor Speech Bubble
- **`extension/ui/components.css` (`.yogi-cursor-label`):**
  - Remove `white-space: nowrap; overflow: hidden; text-overflow: ellipsis;`!
  - Set `white-space: normal; word-break: keep-all; overflow-wrap: anywhere; max-width: min(360px, calc(100vw - 48px)); width: max-content; line-height: 1.45; border-radius: 14px; padding: 7px 12px;` so the full Korean/English sentence is always 100% visible with zero `...` truncation.
- **`extension/content/overlay-cursor.js`:**
  - Ensure `moveCursor` clamps flip-x/flip-y cleanly based on the actual measured label box (`cursorLabelEl.getBoundingClientRect()`) so wrapped multi-line bubbles never clip off the right/bottom edge of the screen!

### 4.3 HeyClicky-Style Large Bottom Live-Voice Subtitles
- **`extension/ui/components.css` (`.yogi-caption-pill[data-mode="voice"]`):**
  - Add a dedicated large, cinema-legible live subtitle variant at bottom-center (`bottom: 28px`, `max-width: min(760px, calc(100vw - 48px))`, `padding: 16px 24px`, `border-radius: 20px`, `font-size: 19px`, `font-weight: 600`, `line-height: 1.45`, subtle animated Yogi avatar/dot indicator, crisp dark frosted glass `rgba(14, 14, 13, 0.92)` with subtle `#885cf5` glow).
- **`extension/content/voice-client.js`, `extension/content/overlay-cursor.js`, `extension/background/index.js`:**
  - Add `Overlay.showVoiceSubtitle(text, { speaking, done })` and `Overlay.hideVoiceSubtitle()`.
  - When `YOGI_VOICE_EVENT` delivers `transcript` (streaming AI answer) or `state: 'speaking' | 'listening' | 'ended'`, broadcast to the currently **active** http(s) tab (even if user switches tabs mid-call!) so the user always sees Yogi's live spoken answer in large HeyClicky-style subtitles at the bottom of the webpage, fading out gently a few seconds after speech ends or on `ended` / close click.

### 4.4 Corner Icon Pro Color Sync Fix
- **Root Cause:** On already-open tabs or fresh reloads before Side Panel opened, `chrome.storage.local.yogiPlanIsPaid` was `false`/unset, causing `YogiPetRenderer.normalizeCharacter` in `corner-launcher.js` to clamp Pro colors (`#ef4444`, `#f97316`, etc.) back to `#885cf5` while keeping `eyes: 'wink'`.
- **Fix (`extension/background/index.js`, `extension/content/corner-launcher.js`, `extension/content/index.js`):**
  - Add `YOGI_GET_PLAN_FLAGS` in `background/index.js` (returns `{ isProOrMax }` from live/cached `fetchAccountStatus()` and persists `chrome.storage.local.set({ yogiPlanIsPaid: isProOrMax })`).
  - Also sync `yogiPlanIsPaid` on `onStartup` / `onInstalled` / `YOGI_GET_STATUS` / `YOGI_START_TRIAL` / `YOGI_SIGN_IN`.
  - In `corner-launcher.js` boot: query `YOGI_GET_PLAN_FLAGS` alongside `chrome.storage.local.get` so `isProOrMax` is ALWAYS accurate on every tab immediately, and re-render cleanly whenever `yogiPlanIsPaid` or `yogiCharacter` updates!

### 4.5 Glasses Accessory Moves With Eyes (`extension/content/pet-renderer.js`)
- **Root Cause:** `renderAccessoryMarkup('glasses', shape)` was rendered outside `<g data-yogi-eyes>`, so gaze translation moved only the eyes while glasses stayed frozen.
- **Fix (`extension/content/pet-renderer.js`):**
  - Split SVG face layer into:
    - Outer `<g data-yogi-gaze>` (receives `translate3d(dx, dy, 0)` for mouse gaze tracking):
      - Inner `<g data-yogi-eyes>` (receives `scaleY(0.1)` during natural blink — keeping `[data-yogi-eyes]` attribute for backwards test compatibility!),
      - When `accessory === 'glasses'`, render the glasses inside `<g data-yogi-gaze>` right after `<g data-yogi-eyes>` so the glasses follow the eye gaze 1:1 WITHOUT squashing flat when the eyes blink!
  - Apply the same fix to `landing/index.html`'s Character Studio SVG preview if glasses are rendered there.

### 4.6 Dynamic Chrome Toolbar Extension Icon & Latest Static Logo Assets
- **Dynamic Toolbar Icon (`extension/background/icon-sync.js` imported by `background/index.js`):**
  - Render the user's current `yogiCharacter` (`shape`, `color`, `eyes`, `accessory`, respecting `isProOrMax`) onto `OffscreenCanvas` at `16×16` and `32×32` (crisp transparent RGBA, identical Grok-Bot organic paths & gradient sheen), extract `ImageData`, and call `chrome.action.setIcon({ imageData: { 16, 32 } })`!
  - Trigger automatically on `onStartup`, `onInstalled`, `chrome.storage.onChanged` (`yogiCharacter`, `yogiPlanIsPaid`), and `YOGI_SIGN_IN` / `YOGI_SIGN_OUT`.
  - Note: Chrome's `chrome://extensions` card statically uses `manifest.json` icons, while the browser toolbar icon dynamically reflects the user's personalized Yogi!
- **Static Logo Asset Refresh:**
  - Regenerate `landing/assets/share-yogi-cursor-v1.png` (1200×630 OG/share image) with the latest frameless Grok-Bot cursor logo, dark warm obsidian `#131211` backdrop, and clean Yogi v2.4 branding (retaining filename for zero broken links).
  - Verify `extension/icons/icon-{16,32,48,128}.png` and `landing/assets/logo.png` match 100%.

---

## 5. Legacy ₩4,900 Pro Upgrade Notice & Polar.sh Setup Finalization

### 5.1 Legacy ₩4,900 Subscriber Next-Cycle Upgrade Banner
- Preserve existing v1 ₩4,900 (`monthly_budget_krw = 4500`) entitlements untouched with zero forced cancellation.
- When `accountStatus.plan === 'pro' && !accountStatus.trial && accountStatus.usage?.unit === 'krw' && accountStatus.usage?.limit < 8900` (or `accountStatus.legacyProUpgradeAvailable === true`):
  - Render a warm, dismissible notice banner in Side Panel (`#spLegacyUpgradeSlot`) and Settings:
    - `ko`: *"현재 구 Pro(월 4,500원 예산)를 이용 중이에요. 다음 결제 주기부터 더 넉넉한 새 Pro(월 8,900원 AI 예산 · 멀티 요기 2팀메이트 · 이미지/파일 생성)로 업그레이드할 수 있어요."* + **"새 Pro 보기"** button (opens paywall/pricing cards).
    - `en`: *"You're on legacy Pro (₩4,500 AI budget). Upgrade next cycle to the new Pro (₩8,900 budget, 2 teammates, image & file creation)."* + **"See new Pro"** button.

### 5.2 Polar.sh End-to-End Setup Finalization
- Audit and verify live Polar.sh configuration:
  - Confirm all 4 Polar products (`POLAR_PRO_MONTHLY`, `POLAR_PRO_ANNUAL`, `POLAR_MAX_MONTHLY`, `POLAR_MAX_ANNUAL`) & `polar-webhook` endpoint (`https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/polar-webhook`).
  - Configure/verify `POLAR_EXIT_DISCOUNT_ID` (20% off exit-intent coupon) via Polar API / Supabase secrets if Polar token grants discount creation (or surface exact 1-line credential/action status if Polar scopes disallow programmatic discount creation).
  - Add `?checkout=success` landing confirmation banner in `landing/index.html` + `landing/english.js`: when a user returns from Polar checkout (`?checkout=success&checkout_id=...`), show a crisp Grok-Bot celebration toast/banner (*"결제가 완료되었어요! 크롬 우측 상단 요기 아이콘을 열어 바로 Pro/Max를 시작하세요"*) so checkout completion feels polished and trustworthy.
  - Deploy `polar-webhook` & `yogi-api` and run live webhook signature + checkout payload verification tests.

---

## 6. Handcrafted Cute Grok-Bot Animated Promo Film (`landing/assets/yogi-e2e-demo.mp4` + Poster)

Replace the old screen-recording demo with a **handcrafted Grok-Bot-style kinetic animation promo video** (`scripts/render_promo_video.mjs`):
- **Aesthetic:** Warm obsidian `#131211` dark canvas alternating cleanly with crisp warm-ivory `#f9f8f5` cards, `#885cf5` Yogi purple + mint/cobalt/tangerine/coral teammates, smooth cubic-bezier spring bounces, playful blinking & gaze-tracking eyes, zero clunky raw webpage recording!
- **5-Act Storyboard (~14–16 seconds, 1280×720, 30fps H.264 `yuv420p` + `-movflags +faststart`):**
  1. **Act 1 — Meet Yogi (0–2.5s):** Cute frameless purple Grok-Bot Yogi hops onto the obsidian stage, blinks, looks at the viewer, kinetic headline: *"말로 부탁하면, 요기가 직접 해결해요."*
  2. **Act 2 — Persistent Teammates (2.5–5.5s):** Cute multi-Yogi squad pops into a sleek Grok-Bot sidebar rail (Purple Cursor, Mint Clover, Cobalt Squircle, Tangerine Bean — each waving/bouncing with living eyes!), showing *"각자 역할이 다른 나만의 요기 팀메이트"*.
  3. **Act 3 — Background Magic & OS Alert (5.5–8.5s):** Mint Clover zooms into a `"요기"` Chrome Tab Group pill running quietly in the background while the user keeps reading -> pops a cute macOS-style completion notification (*"리서치 요기 작업 완료!"*).
  4. **Act 4 — Canvas, Live Subtitles & Image/File Creation (8.5–12.5s):** Cute Yogi draws a glowing purple curve on a clean board, speaks with a bold HeyClicky bottom live subtitle pill, and pops out crisp `.xlsx` report + generated image cards!
  5. **Act 5 — Cute Outro (12.5–15s):** All 6 living Grok-Bot shapes bounce in parade above the frameless Yogi mark + *"지금 Chrome에 추가 · 7일 무료 Pro 체험"*.
- **Output:** Overwrites `landing/assets/yogi-e2e-demo.mp4` (`< 2.5 MB`, crisp 30fps) and `landing/assets/yogi-e2e-demo-poster.png` (keyframe with living Yogi squad + crisp headline), and updates `landing/index.html` `.video-caption` to match (*"요기 프로모 필름"* / *"Yogi Promo Film"*). Visually inspect key frames & poster via `read_file`!

---

## 7. Verification, Packaging & Deployment Plan

1. **Unit & Backend Tests (`./run-tests.sh`):**
   - `supabase/tests/backend.test.mjs`: `generate_image`, `code_interpreter`, `consume_feature_quota` (Free 1 bg/day, Free 1 light file then paywall, Free 0 images/rich files, Pro/Max unlimited), `legacyProUpgradeAvailable`, Polar checkout + exit discount + webhook verification, 100% OpenAI API boundary, zero-overage settlement.
   - `tests/unit/v24-teammates-bg-media.test.mjs`:
     - Persistent teammates CRUD, distinct color/shape slot allocation, Free(1)/Pro(2)/Max(6) caps.
     - `classifyExecutionMode` foreground vs background classification + daily Free limit trigger.
     - `overlay-cursor.js`: mousemove does NOT interrupt; only `Escape` & Stop/Takeover buttons interrupt; `.yogi-cursor-label` has unwrapped multi-line CSS; `.yogi-caption-pill[data-mode="voice"]` live voice subtitle rendering.
     - `pet-renderer.js`: `glasses` rendered inside `<g data-yogi-gaze>` (moves with gaze, doesn't squash on blink).
     - `corner-launcher.js`: hydrates `isProOrMax` via `YOGI_GET_PLAN_FLAGS` so Pro colors (`#ef4444`) render without clamping to `#885cf5`.
     - `icon-sync.js`: renders `16×16` & `32×32` `ImageData` and calls `chrome.action.setIcon`.
     - `manifest.json`: version `2.4.0`, includes `"tabGroups"`, `"notifications"`, `"downloads"`, excludes `"alarms"`.
     - `landing.test.mjs`: `?checkout=success` banner, updated `share-yogi-cursor-v1.png`, valid H.264 promo MP4 & poster.
2. **Real Chrome E2E (`tests/chrome-e2e/verify-chrome.mjs`):**
   - Verify persistent teammate creation modal & distinct avatars (zero duplicate red cursors), mousemove non-interrupt + Esc interrupt, full multi-line cursor bubble, large bottom voice subtitle, glasses moving inside `[data-yogi-gaze]`, Pro corner color `#ef4444` rendering accurately, legacy ₩4,900 upgrade banner, Free paywall + exit-intent discount on 2nd file / image / 2nd bg task, and visually inspect promo video frames + poster + Side Panel + Landing Dark/Light screenshots via `read_file`.
3. **Production Migration, Packaging & Deploy:**
   - Apply Supabase migration `202612060004_yogi_v2_4_bg_media_quotas.sql` (`supabase db push`), verify/configure Polar secrets, deploy `yogi-api` & `polar-webhook`, deploy Vercel production `https://yogi-yogi.vercel.app/`, rebuild `extension.zip` / `dist/yogi-chrome-web-store.zip` / `dist/yogi-release.zip` via `./package-extension.sh --all`, commit cleanly on `main`, and `git push origin main`.
