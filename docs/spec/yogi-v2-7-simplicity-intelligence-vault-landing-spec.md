# Technical Specification: Yogi v2.7.0 — General-User Simplicity, Onboarding→Landing Auto-Guide, Fast & Smart Search/Agent, HeyClicky Cursor, Per-Task Tab Groups, Yogi Vault, Instant Custom Pets & Adaptive Landing/Promo

- **Date:** 2026-12-06
- **Source Intent:** [docs/intent/yogi-v2-7-simplicity-intelligence-vault-landing-intent.md](../intent/yogi-v2-7-simplicity-intelligence-vault-landing-intent.md)
- **Extension Target Version:** `2.7.0`
- **Live Endpoints:**
  - Landing: `https://yogi-yogi.vercel.app/`
  - Supabase Edge Functions: `yogi-api`, `groble-webhook`, `polar-webhook`

---

## 1. Onboarding → Landing Auto-Guide & General-User Universal Compatibility

### 1.1 Root Causes in v2.6.0
1. `extension/background/index.js:771-799` (`resolveGuideTargetTab`) reuses an arbitrary open tab (or falls back to Google/Naver) instead of opening `https://yogi-yogi.vercel.app/` in a fresh active tab when onboarding finishes.
2. On a fresh Chrome install by a general user, `https://*/*` optional host permission is not yet granted, so `YOGI_START_FIRST_USE_GUIDE` cannot mount the on-page guide on an arbitrary page without first prompting.
3. Default locale/platform fallbacks and first-run flows must work cleanly on ANY OS (macOS, Windows, Linux), Chrome profile, screen resolution, and non-Korean browser locale without local-machine assumptions.

### 1.2 Specification (`extension/manifest.json`, `extension/welcome.js`, `extension/background/index.js`, `extension/content/first-use-guide.js`)
- **Official Landing Host Permission (`extension/manifest.json`):**
  - Add `"https://yogi-yogi.vercel.app/*"` to `host_permissions` (only Yogi's own official landing page; keep `"https://*/*"` / `"http://*/*"` in `optional_host_permissions`).
  - Bump version to `2.7.0`, keep `unlimitedStorage`, keep zero `alarms`.
- **Onboarding Finish → New Landing Tab + Guide (`extension/welcome.js`, `extension/background/index.js`):**
  - When the user clicks `finishWelcomeBtn` in `welcome.js`, pass `{ type: 'YOGI_START_FIRST_USE_GUIDE', openNewTab: true, url: landingUrl }` where `landingUrl` is `https://yogi-yogi.vercel.app/?lang=en` for English locale and `https://yogi-yogi.vercel.app/?lang=ko` for Korean locale.
  - In `extension/background/index.js`:
    - When `msg.openNewTab === true` (onboarding completion), ALWAYS call `chrome.tabs.create({ url: landingUrl, active: true })` in the user's current window.
    - Wait cleanly for tab load (`status === 'complete'` via `chrome.tabs.onUpdated` with a bounded 8 s timeout), inject `first-use-guide.js` + `corner-launcher.js` on the landing tab (guaranteed permitted by `host_permissions`), and start Step 1 of the interactive First-Use Guide immediately!
- **General-User First-Run Hygiene:**
  - Auto-detect extension locale cleanly from `chrome.i18n.getUILanguage()` (`ko` only when `^ko`, `en` for all other languages) unless explicitly saved in `chrome.storage.sync.locale`.
  - When a general user runs their first browser automation task on an external website without `optional_host_permissions`, surface a crisp 1-click `"사이트 제어 권한 허용 / Allow page control"` button directly in the Side Panel card (no silent failure or cryptic error).
  - Zero hardcoded local paths, user emails, or machine-specific assumptions anywhere in `extension/`, `landing/`, or `supabase/functions/`.

---

## 2. Minimalist Grok-Bot UI: Side Panel, Settings Sidebar/Search, Info Popups, Antigravity Voice Picker & Draggable Status Pill

### 2.1 Root Causes in v2.6.0
1. **Wall-of-text clutter:** Settings cards and Side Panel headers display dense multi-line explanatory prose, redundant mode/status badges, and an always-visible teammate rail even when the user only has 1 Yogi.
2. **History delete stale view (`extension/sidepanel.js:1656-1663`):** Deleting all conversations leaves the previous chat messages rendered in `#spTimeline` instead of returning cleanly to a fresh New Chat screen.
3. **Bottom status pill blocks chat composers (`extension/content/overlay-cursor.js`, `extension/ui/components.css`):** The dark `"화면을 살펴보는 중... ×"` driving pill sits dead-center at the bottom (`bottom: 20px`), directly covering Facebook Messenger, ChatGPT, Slack, and Discord input boxes.
4. **Plain voice `<select>` dropdown (`extension/settings.html`):** Users cannot hear voices before selecting them and the UI feels utilitarian.

### 2.2 Side Panel Simplification & Empty-History Reset (`extension/sidepanel.html`, `extension/sidepanel.js`, `extension/sidepanel.css`)
- **Clean Grok-Bot × ChatGPT Layout:**
  - Auto-hide the left teammate rail (`#spTeammateRail`) when the user has only 1 saved Yogi (`teammates.length <= 1` and creator drawer is closed), keeping a single sleek header button to add/manage teammates when desired.
  - Declutter `.sp-header`: show living Yogi avatar + name, compact `TURBO` pill (only when active), compact credits/plan pill, history toggle, new-chat `+`, and settings gear. Move verbose sub-banners and multi-line explanations behind compact `?` info buttons that open a lightweight popover (`YogiInfoPopover`).
  - Keep empty state ultra-clean: living Yogi avatar, 1 short greeting line, 3 concise 1-tap suggestion chips, and the rounded composer bar (text + voice mic + send).
- **Zero-History Auto-Reset to New Chat (`extension/sidepanel.js`):**
  - On `YOGI_HISTORY_DELETE`: if the deleted `conversationId` matches the active conversation OR if the refreshed history list now has `0` items, immediately reset to a brand-new empty chat (`activeConversationId = null`, clear task timeline view, close history drawer, render fresh empty-state New Chat).

### 2.3 Settings Sidebar, Search & Info Popups (`extension/settings.html`, `extension/settings.js`, `extension/settings.css`)
- **ChatGPT-Style Sidebar + Search in Grok-Bot Aesthetic:**
  - Two-column desktop layout (collapses cleanly to top horizontal tabs on narrow widths `< 760px`):
    - **Left Sidebar (`220px`):**
      - Compact Yogi brand header + live **Search input (`#settingsSearchInput`)** filtering all settings sections/rows in real time across KO & EN labels, keywords, and section titles (with instant empty-state feedback and clear `×` button).
      - Clean navigation tabs (`[data-settings-tab]`):
        1. `general` — **일반 / General** (Mode, Turbo Mode, Appearance/Theme, Language, Corner Yogi, Subtitles, Confetti)
        2. `character` — **캐릭터 & 펫 / Character & Pets** (Character Studio + Custom Pet Upload)
        3. `voice` — **음성 / Voice** (Antigravity Voice Picker trigger + Wake Word `"요기야"` / `"Hey Yogi"` + mic permission CTA)
        4. `vault` — **요기 Vault / Yogi Vault** (Local encrypted login vault)
        5. `billing` — **결제 및 크레딧 / Billing & Credits** (Account, Weekly/Monthly/Extra credits, 1-time top-up packs, Monthly↔Annual plan switch UX)
        6. `help` — **도움말 / Help** (Shortcuts, Replay Onboarding, Feedback, Privacy, Website)
    - **Right Content Pane:** Renders the active section cleanly (or all matching rows across sections when `#settingsSearchInput` is non-empty). Deep-link hashes (`#turbo`, `#wakeWordSection`, `#character-studio`, `#vault`, `#billing`) automatically activate the matching sidebar tab and scroll/highlight cleanly!
- **Trim Copy + `?` Detail Popups (`extension/ui/info-popover.js`):**
  - Shorten all inline row descriptions in Settings & Side Panel to ≤ 1 short line (or label-only where self-evident).
  - Attach subtle `?` info icon buttons (`button.gb-info-btn[data-info-key]`) next to rows that have deeper explanations (e.g., Turbo Mode, Wake Word, Weekly Credits & Rollover, Yogi Vault local encryption, Action Modes). Clicking opens a clean Grok-Bot floating popover/modal with the concise explanation, dismissible via click-outside, `×`, or `Esc`.

### 2.4 Antigravity-Style Voice Picker Modal with Live Audio Preview (`extension/ui/voice-picker.js`, `supabase/functions/yogi-api/realtime.mjs`, `supabase/functions/yogi-api/openai.mjs`, `supabase/functions/yogi-api/handler.mjs`)
- **Expanded OpenAI Realtime Voice Catalog (`realtime.mjs` + `voice-picker.js`):**
  - Map 8 curated OpenAI Realtime voices with friendly persona names & short KO/EN vibe subtitles (keeping backwards-compatibility with legacy `gentle`/`calm`/`bright`/`warm` keys!):
    - `gentle` → `marin` (**Marin / 마린** — 차분하고 또렷한 / Clear & gentle)
    - `calm` → `cedar` (**Cedar / 시더** — 안정적이고 차분한 / Calm & steady)
    - `bright` → `coral` (**Coral / 코랄** — 밝고 활기찬 / Bright & upbeat)
    - `warm` → `ash` (**Ash / 애쉬** — 따뜻하고 친근한 / Warm & conversational)
    - `sage` → `sage` (**Sage / 세이지** — 명료하고 지적인 / Crisp & thoughtful)
    - `verse` → `verse` (**Verse / 버스** — 자연스럽고 부드러운 / Natural & expressive)
    - `shimmer` → `shimmer` (**Shimmer / 시머** — 산뜻하고 경쾌한 / Light & lively)
    - `alloy` → `alloy` (**Alloy / 알로이** — 균형 잡힌 기본 / Balanced & neutral)
- **Antigravity-Style Modal UI (`extension/ui/voice-picker.js`, `extension/ui/components.css`):**
  - Clean centered modal (`#yogiVoicePickerModal`) matching the reference aesthetic in Grok-Bot light/dark tokens:
    - Header: title (`요기 목소리 선택 / Choose Yogi's Voice`) + close `×`.
    - Centerpiece: `<canvas>` animated glowing dotted-particle orb tinted with Yogi's active accent color, pulsing gently at rest and reacting smoothly to Web Audio playback amplitude during preview!
    - Navigation: left `<` and right `>` arrows (plus keyboard `ArrowLeft`/`ArrowRight` support) cycling through voices, Voice Name (`22px` bold), 1-line vibe caption, and pill-expanded pagination dots below.
    - Primary CTA: full-width rounded button (`"{name} 사용하기" / "Use {name}"`) that saves `voiceStyle` to `chrome.storage.sync`, updates Settings immediately, and closes the modal.
- **Instant Live Voice Preview (`yogi-api` `action: 'voice_preview'`):**
  - Authenticated endpoint calling OpenAI `POST https://api.openai.com/v1/audio/speech` (`model: 'gpt-4o-mini-tts'`, `voice`, `response_format: 'mp3'`), returning base64 MP3 of a short 1-sentence localized greeting (`"안녕하세요, 요기예요! 오늘 어떤 일을 도와드릴까요?"` / `"Hi, I'm Yogi! What can I help you get done today?"`).
  - Rate-capped (e.g. 30 previews/min/user), NOT billed against user's agent credits/tasks, strictly OpenAI API boundary.
  - Client caches fetched audio blobs in memory (`Map`) keyed by `${voice}:${locale}` so cycling back plays instantaneously with zero network delay; graceful fallback to a subtle chime + error-free state if signed out or offline.

### 2.5 Non-Blocking Draggable On-Page Status Pill (`extension/content/overlay-cursor.js`, `extension/ui/components.css`)
- **Default Position Out of Bottom Composer Zone:**
  - Change `.yogi-driving-pill` / `.yogi-caption` default anchor from bottom-center to **top-center** (`top: 14px; left: 50%; transform: translateX(-50%)`) so it NEVER obscures chat inputs on Facebook Messenger, ChatGPT, Slack, Discord, or comment forms.
- **Pointer-Draggable + Position Memory:**
  - Add a subtle drag affordance (`cursor: grab` / `grabbing` on pointer down, ignoring clicks on the `×` Stop / Takeover buttons).
  - Dragging moves the pill smoothly across the viewport, clamps cleanly within `[8px, viewport - rect - 8px]` (and re-clamps on window resize), and persists `{ xRatio, yRatio }` in `chrome.storage.local` (`yogiStatusPillPos`).
  - Double-clicking the pill body resets it cleanly back to top-center.

---

## 3. Fast Search, Smarter & Credit-Efficient Agent, HeyClicky Cursor Speed & Per-Task Tab Grouping

### 3.1 Root Causes in v2.6.0
1. **Slow 3-hop Web Search:** A simple search currently takes: (1) screenshot + `agent_step` (`reasoning: 'medium'`) to decide `web_search` → (2) `runWebSearch` with heavy default reasoning model & default `search_context_size` → (3) another `agent_step` round-trip just to call `finish()`. Total: 15–35 s and 3× token cost!
2. **Context amnesia & repeated questions/actions:** `orchestrator.js` compresses `stepHistory` too aggressively, lacks a duplicate-question guard on `ask_user`, and lets the model re-ask the exact same question or repeat ineffective clicks across multiple steps while draining user credits.
3. **Weak DOM/Composer perception:** `observer.js` misses `contenteditable` / ARIA textbox composers inside modern SPAs (Facebook Messenger, Notion, Slack) and Shadow DOM controls, causing misclicks ("헛발질").
4. **Over-fast cursor snap:** `overlay-cursor.js:60` defaults `moveDur = 280` ms, making Yogi zip across the screen too abruptly compared to HeyClicky's calm, followable motion.
5. **Single shared `"요기"` tab group:** `orchestrator.js:875` (`yogiTabGroupIdByWindow`) puts every task in one window into one flat `"요기"` group instead of grouping cleanly per task.

### 3.2 Direct Fast-Path Web Search & Tuned Search Speed (`extension/background/orchestrator.js`, `supabase/functions/yogi-api/openai.mjs`, `supabase/functions/yogi-api/handler.mjs`)
- **Direct Search Fast-Path (`orchestrator.js`):**
  - Add a precise `isDirectWebSearchGoal(goal, activeTabUrl)` classifier: when the user asks a pure lookup/fact/news/weather/price/comparison/translation/how-to question that does NOT reference the current page (`"이 페이지"`, `"여기"`, `"클릭"`, `"입력"`, `"눌러"`, `"그려"`, `"로그인"`, `"예약"`, `"결제"`, `"this page"`, `"click"`, `"fill"`, `"draw"`, `"log in"`, etc.), execute `requestWebSearch` **directly on step 0** — skipping screenshot capture, step-1 `agent_step`, and post-search `agent_step`, streaming/rendering the cited Markdown answer and immediately completing the task in **1 single fast call**!
- **Fast Search Model & Parameters (`openai.mjs`):**
  - Inside `runWebSearch`:
    - Use `env('YOGI_SEARCH_MODEL')?.trim() || config.model`, pass `tools: [{ type: 'web_search', search_context_size: 'low' }]` (with clean fallback if endpoint requires `web_search_preview` without `search_context_size`), and set `reasoning: { effort: 'low' }` for reasoning models so web search returns crisp, cited answers in **~2–5 seconds** instead of 15–35 seconds!
    - Keep 100% exact OpenAI token settlement & zero-overage billing invariants.

### 3.3 Smarter Agent Intelligence, Anti-Duplicate-Question & Credit Efficiency (`extension/background/orchestrator.js`, `extension/background/anti-loop.js`, `extension/content/observer.js`, `supabase/functions/yogi-api/tools.mjs`, `supabase/functions/yogi-api/openai.mjs`)
- **Duplicate-Question Interceptor (`orchestrator.js` + `anti-loop.js`):**
  - Maintain `state.askedQuestions` (normalized question text + answer) per task.
  - Before surfacing an `ask_user` card to the user, check similarity (exact normalized match or ≥ 0.72 token Jaccard overlap against any previously asked question in this task).
  - If duplicate: **do NOT annoy the user with the same question again!** Automatically reject the duplicate `ask_user` locally and inject a stern `recoveryHint` containing the user's prior answer, instructing the model to act immediately or call `finish()`.
- **Richer Step Memory & Tighter Loop Breaker (`orchestrator.js`, `anti-loop.js`):**
  - Include structured recent step outcomes (`tool`, target `ref`/label, `outcome`, concise `detail`, extracted text/URLs, and prior `userAnswers`) in `observation.stepHistory` (last 8 steps, bounded cleanly so token cost stays lean).
  - Tighten no-progress circuit breaker: after 2 consecutive identical/no-effect actions or 3 no-progress steps, force either a distinct recovery action (`scroll`, `navigate`, `web_search`, or `press_key`) OR a clean `finish()` summary explaining what succeeded and what blocked, rather than burning extra steps of credits.
- **Better Page & Composer Comprehension (`extension/content/observer.js`):**
  - Detect and index `contenteditable="true"`, `[role="textbox"]`, `[role="combobox"]`, `[role="searchbox"]`, `[role="dialog"]` primary buttons, and shallow open Shadow DOM interactive controls (`el.shadowRoot`) with accurate bounding boxes, `aria-label` / `aria-placeholder` / `data-placeholder`, and `composer` tag hints.
  - Include viewport scroll progress (`scrollPercent`, `canScrollDown`, `canScrollUp`) and concise visible page summary (`pageText` prioritized around main content/headings, skipping nav/footer boilerplate) so the model understands the page on Step 1 without blind scrolling.
- **Smart Token & Step Efficiency (`openai.mjs`, `tools.mjs`, `orchestrator.js`):**
  - Default `detail: 'low'` on clean, DOM-rich non-canvas pages; escalate to `detail: 'high'` + SoM ONLY on canvas, modal, dense/sparse DOM (`< 4` or `> 45` elements), or Strike 1 recovery.
  - Strengthen `tools.mjs` instructions to prefer single-step `batch_actions` (e.g. `click` search box → `type` query → `press_key("Enter")`) over 3 separate LLM turns, and to call `finish()` immediately once the user's goal is visibly achieved (no "just checking one more time" steps!).

### 3.4 HeyClicky-Paced Smooth Cursor Speed (`extension/content/overlay-cursor.js`)
- Replace the abrupt `moveDur = 280` ms constant with calm, readable **HeyClicky-paced distance-adaptive glide physics**:
  - `const dist = Math.hypot(dx, dy);`
  - `moveDur = clamp(460 + dist * 0.45, 500, 920)` ms (for short clicks ~520 ms; across-screen moves ~780–920 ms — smooth, natural, visually followable!).
  - Use smooth `easeInOutCubic` easing (`t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2`) along the curved Cubic-Bezier arc so starts and landings feel weighted and human rather than snappy/teleporting.
  - Keep `prefers-reduced-motion: reduce` instant (`0 ms`), and align pre-click visual settle wait in `executor.js` cleanly so clicks fire smoothly right as the cursor arrives.

### 3.5 Per-Task Tab Grouping (`extension/background/orchestrator.js`)
- Store `tabGroupId: null` and `tabGroupTitle: ''` directly on each task state (instead of one flat `yogiTabGroupIdByWindow` map shared across unrelated tasks).
- Whenever a task operates on a browser tab (or opens child tabs via `open_tab` / background mode):
  - Create or update a dedicated Chrome tab group **for that specific task** with a short readable title (e.g. `요기 · <6–10자 핵심 목표>` / `Yogi · <short goal>`) and the teammate's color (or a clean distinct color cycling across active tasks: `purple`, `blue`, `cyan`, `green`, `orange`, `pink`).
  - Place any child tabs opened by that task into the SAME `task.tabGroupId`.
  - When that task finishes, errors, or is stopped (`cleanupFinishedTaskTabs`), ungroup/clean up **only tabs belonging to that finished task** (if no other active task uses that tab), without disturbing any other running task's group!
  - Works cleanly whenever `chrome.tabs.group` / `chrome.tabGroups.update` is available (graceful no-op if pinned tab or single-tab restriction).

---

## 4. Instant Custom Pet Upload & Apply Fix, Monthly ↔ Annual Billing Switch UX & Local Encrypted Yogi Vault

### 4.1 Custom Pet Upload & Apply Instant Fix (`extension/ui/pet-loader.js`, `extension/ui/character-studio.js`, `extension/background/index.js`, `extension/content/corner-launcher.js`, `extension/sidepanel.js`)
- **Root Cause (evidenced by `deathscythe-hell-chibi` screenshot):**
  - `pet-loader.js:827` awaited `chrome.runtime.sendMessage({ type: 'YOGI_CUSTOM_PET_CHANGED', pet })` containing the full multi-MB base64 `pet.dataUrl`, and `background/index.js:391` re-broadcast that multi-MB `pet` object via `chrome.tabs.sendMessage` to every open tab. For large ChatGPT Pets packs (3–12 MB), IPC serialization/broadcast stalls or fails, preventing `saveCharacter()` and `render()` from completing so clicking `"적용"` leaves the button stuck on `"적용"` and the stage stuck on the default cursor!
- **Architectural Fix:**
  - **Storage-first, metadata-only IPC:**
    - `savePetToStore` and `setActivePet` persist the full pet (with `dataUrl`) strictly in IndexedDB + `chrome.storage.local[yogiActiveCustomPet]` (protected by `unlimitedStorage`).
    - `YOGI_CUSTOM_PET_CHANGED` and `YOGI_CUSTOM_PET_UPDATED` carry **ONLY lightweight metadata** (`{ petId, updatedAt, cleared, character, isProOrMax }` — **NEVER `dataUrl`!**).
    - Receivers (`corner-launcher.js`, `content/index.js`, `sidepanel.js`) hydrate the full pet object directly from `chrome.storage.local.get('yogiActiveCustomPet')` upon receiving `YOGI_CUSTOM_PET_UPDATED` or `chrome.storage.onChanged`!
  - **Optimistic, Non-Blocking Studio Apply & Upload (`character-studio.js`):**
    - On upload or clicking `"적용"`: immediately set `activePet`, `character.useCustomPet = true`, `character.customPetId = pet.id`, write `chrome.storage.local` + `chrome.storage.sync`, call `render()` immediately (so `"적용"` flips to `"적용 중"` and the preview stage displays `deathscythe-hell-chibi` in `< 50 ms`), and dispatch the tiny metadata-only `YOGI_CUSTOM_PET_CHANGED` message fire-and-forget!
    - Also repair legacy stored pets (`spriteVersionNumber: 2` or 8×11 spritesheets uploaded before v2.6) on load/apply so previously saved `deathscythe-hell-chibi` packs trim blank cols 6–7 automatically without needing re-upload!

### 4.2 Monthly ↔ Annual Billing Switch UX (`extension/settings.js`, `extension/ui/paywall.js`, `supabase/functions/yogi-api/handler.mjs`, `supabase/migrations/202612060006_yogi_v2_7_billing_cycle_switch.sql`)
- **Backend (`202612060006_yogi_v2_7_billing_cycle_switch.sql` + `handler.mjs`):**
  - Update `public.yogi_create_checkout`: allow a paid `pro` or `max` subscriber to create a checkout order for the **same tier with a different `billing_months`** (`1 → 12` or `12 → 1`) when `ent.cancel_at_period_end = true` OR when `p_allow_cycle_switch = true` (after explicit client double-charge confirmation on Groble). Keep blocking duplicate identical `(tier, billing_months, budget)` checkouts (`already_pro`).
  - Expose `billingMonths` (`1` | `12`), `provider` (`groble` | `polar`), and `cancelAtPeriodEnd` cleanly in `status` (already present in `resolve_window`).
- **Extension UI (`extension/settings.js`, `extension/ui/paywall.js`):**
  - Inside **Settings → 결제 및 크레딧 (Billing & Credits)** (for active paid users):
    - Display current cycle clearly (`Pro 월간 구독 중` / `Pro 연간 구독 중`) + a dedicated **"결제 주기 변경 (월간 ↔ 연간)"** action row:
      - **Polar (USD):** 1-click **"Polar 구독 포털에서 월간↔연간 변경"** button (`YOGI_OPEN_BILLING_PORTAL`) with concise `?` info note (prorated cycle switch inside Polar portal).
      - **Groble (KRW):** Clear 2-step cycle-switch card & modal:
        - If `cancelAtPeriodEnd === false`: explain concisely that Groble monthly & annual are separate subscriptions, show Step 1 button **"1. 기존 Groble 구독 먼저 해지하기"** (`GROBLE_MANAGE_SUBSCRIPTION_URL`), and Step 2 button **"2. 해지 완료 후 연간(2개월 무료) / 월간으로 전환"** gated by a 1-checkbox double-charge confirmation modal!
        - If `cancelAtPeriodEnd === true`: highlight that the old cycle is already scheduled to end and offer direct 1-click switch checkout!

### 4.3 Local Encrypted Yogi Vault (`extension/background/vault.js`, `extension/background/index.js`, `extension/background/orchestrator.js`, `extension/background/safety.js`, `extension/content/executor.js`, `extension/settings.html`, `extension/settings.js`, `supabase/functions/yogi-api/tools.mjs`)
- **On-Device WebCrypto Encryption (`extension/background/vault.js`):**
  - Encrypt every saved password locally using **WebCrypto `AES-GCM` (256-bit key, random 96-bit IV per save)** stored in `chrome.storage.local` (`yogiVaultEntries` + device-local key material in IndexedDB/storage).
  - Domain normalization & strict matching (`matchVaultEntriesForUrl(url)`):
    - ONLY matches `https:` URLs (plus `http://localhost` / `http://127.0.0.1` for local dev testing).
    - Exact hostname or registrable parent-domain match (e.g. `nid.naver.com` matches saved `naver.com`; `evilnaver.com` or `naver.com.attacker.io` NEVER matches!).
  - Public Vault API (Service Worker & Settings): `listVaultEntries()` (returns metadata ONLY — never plaintext passwords!), `saveVaultEntry({ id?, label, domain, username, password })`, `deleteVaultEntry(id)`, `getMatchingVaultMetadata(url)` (safe metadata for LLM observation), `decryptVaultEntryForDomain(id, tabUrl)` (internal SW-only helper enforcing strict domain check before decrypting!).
- **Zero-Password-to-LLM Tool Flow:**
  - `orchestrator.js` attaches `observation.vaultMatches = [{ id, label, domain, usernameHint }]` (masked username like `ha***@gmail.com` or label; **ZERO passwords**).
  - `tools.mjs` defines `fill_vault_credential({ vaultId, usernameRef?, passwordRef?, submit? })` and instructs the model: when a login page is shown and `observation.vaultMatches` contains a matching account, call `fill_vault_credential` instead of asking the user to type their password manually!
  - `safety.js`:
    - Always verifies `vaultId` exists in `observation.vaultMatches`.
    - Normal mode (`turboMode = false`): returns `{ allowed: false, kind: 'approval', title: '요기 Vault 로그인 입력', ... }` showing the exact domain & account label.
    - Turbo mode (`turboMode = true`): returns `{ allowed: true }` (executes immediately after Service Worker re-verifies exact HTTPS domain match!).
  - `orchestrator.js` + `executor.js`:
    - Service Worker decrypts the credential strictly inside `executeVaultFillOnTab(tabId, args)` after verifying `tab.url` domain matches the entry, sends `{ type: 'YOGI_FILL_VAULT', username, password, usernameRef, passwordRef, submit }` directly to the tab's `executor.js`, fills username/password via native value setter + `input`/`change` events (handling React/Vue controlled inputs cleanly!), and optionally presses Enter / clicks submit.
    - **Redaction guarantee:** `stepHistory`, conversation history, telemetry/logs, and error strings NEVER record `username` or `password` values — only `"Filled Yogi Vault credential for <domain>"`.
- **Settings Vault UI (`요기 Vault` tab):**
  - Clean Grok-Bot list of saved logins (site favicon/domain pill, label, username, `••••••••`, Edit / Delete), `"+ 로그인 추가"` form modal, and clear local-only security badge + `?` info popover.

---

## 5. Simplified Landing Page, System Auto Theme & Language, and 4-Variant Adaptive Promo Video

### 5.1 Root Causes in v2.6.0
1. `landing/language.js:8` hardcodes `'ko'` fallback instead of detecting `navigator.languages` / `navigator.language`.
2. `landing/index.html` defaults to Dark mode rather than following the visitor's OS `prefers-color-scheme` automatically (and live-updating when OS theme changes).
3. Landing copy across sections is verbose; user requested a cleaner, simpler landing page.
4. `landing/assets/yogi-e2e-demo.mp4` is a single Korean Dark video regardless of whether the visitor is viewing English or Light mode!

### 5.2 Specification (`landing/index.html`, `landing/language.js`, `landing/english.js`, `scripts/render_promo_video.mjs`)
- **System Auto Language (`landing/language.js`):**
  - Resolution order: `?lang=ko|en` URL param → saved manual choice (`localStorage['yogi.language']`) → browser language (`navigator.languages` / `navigator.language`: if primary language starts with `ko`, use `'ko'`; otherwise `'en'`).
  - Expose `globalThis.YogiSiteLang = language` and dispatch a custom `yogi:langchange` event so the promo video & dynamic pricing sync immediately.
- **System Auto Theme (`landing/index.html`):**
  - Resolution order: `?theme=light|dark` URL param → saved manual choice (`localStorage['yogi.theme']`) → OS `window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'`.
  - Listen to `matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ...)` — if the user hasn't set a manual override, switch `document.documentElement.dataset.theme` AND the promo video instantaneously when the OS switches Light ↔ Dark!
  - Manual theme toggle button remains in the top nav and saves user preference cleanly.
- **Simpler Landing Copy & Layout (`landing/index.html`, `landing/english.js`):**
  - Tighten verbose section headings, subcopy, and card paragraphs across Hero, Stage, Bento, Workflows, and Studio so every block reads at a glance (short crisp headlines + 1-line subcopy, clean whitespace, preserved credit pricing accuracy in `#pricing` and 100% KO↔EN dictionary parity in `landing/english.js`).
- **4-Variant Promo Video & Auto-Sync (`scripts/render_promo_video.mjs`, `landing/assets/`, `landing/index.html`):**
  - Upgrade `scripts/render_promo_video.mjs` to support `--variant ko-dark|ko-light|en-dark|en-light` and `--all` (rendering all 4 compact web-optimized H.264 MP4s + posters under `landing/assets/`):
    - `yogi-e2e-demo-ko-dark.mp4` + `yogi-e2e-demo-ko-dark-poster.png` (also copied to `yogi-e2e-demo.mp4` / `yogi-e2e-demo-poster.png` for backwards compatibility)
    - `yogi-e2e-demo-ko-light.mp4` + `yogi-e2e-demo-ko-light-poster.png`
    - `yogi-e2e-demo-en-dark.mp4` + `yogi-e2e-demo-en-dark-poster.png`
    - `yogi-e2e-demo-en-light.mp4` + `yogi-e2e-demo-en-light-poster.png`
  - Keep each MP4 lean (`< 1.2 MB` via clean CRF/framerate/palette tuning) so total repo & CDN transfer stay blazing fast.
  - In `landing/index.html`, add `syncPromoVideoMedia(lang, theme)` that swaps `<video>` `src` and `poster` cleanly to `assets/yogi-e2e-demo-${lang}-${theme}.mp4` & `-poster.png` on initial load, theme change, and language change!

---

## 6. Verification & Tests

1. **Unit & Backend Tests (`./run-tests.sh`):**
   - `supabase/tests/backend.test.mjs`:
     - `voice_preview` endpoint: auth check, OpenAI `/v1/audio/speech` (`gpt-4o-mini-tts`), all 8 voices mapped, rate-cap, zero credit billing, strict OpenAI boundary.
     - `runWebSearch`: passes `search_context_size: 'low'` & `reasoning: { effort: 'low' }` (with fallback) and settles exact cost.
     - `yogi_create_checkout` migration `202612060006`: allows monthly↔annual switch when canceled or explicitly confirmed while still blocking duplicate same-cycle checkouts.
     - `tools.mjs`: includes `fill_vault_credential` schema and never instructs asking for plaintext passwords when `vaultMatches` exist.
   - `tests/unit/v27-simplicity-intelligence-vault-landing.test.mjs`:
     - Onboarding finish opens new tab to `https://yogi-yogi.vercel.app/` and starts guide; `manifest.json` is `2.7.0`, includes `https://yogi-yogi.vercel.app/*` and `unlimitedStorage`, zero `alarms`.
     - Side Panel: auto-hides rail at 1 teammate, empty-history delete resets to New Chat, `?` info popover opens/closes cleanly.
     - Settings: sidebar tab switching, live KO/EN search filter across rows, Antigravity Voice Picker modal navigation & preview caching, Monthly↔Annual switch UX (Polar portal vs Groble 2-step confirmation).
     - Overlay: status pill defaults to top-center (not bottom composer zone), supports drag-reposition + viewport clamp + storage persistence; cursor `moveDur` uses calm HeyClicky range (`500–920 ms`).
     - Orchestrator & Anti-Loop: `isDirectWebSearchGoal` routes pure search straight to 1-call `web_search`; duplicate `ask_user` interceptor blocks repeat questions; per-task `tabGroupId` groups/cleans up independently per task.
     - Custom Pets: `YOGI_CUSTOM_PET_CHANGED` / `YOGI_CUSTOM_PET_UPDATED` carry zero `dataUrl` payload; clicking `적용` flips immediately to `적용 중` and updates preview stage & corner pet.
     - Yogi Vault: WebCrypto AES-GCM encrypt/decrypt roundtrip, strict domain matching (`nid.naver.com` matches `naver.com`, rejects `evilnaver.com` & `http://`), zero password in LLM `observation` or `stepHistory`, Normal mode `approval` vs Turbo mode immediate fill.
     - Landing: `language.js` auto-detects `navigator.languages`, `index.html` follows `prefers-color-scheme`, promo `<video>` switches cleanly across all 4 `ko/en × dark/light` asset files, all 4 MP4 + poster files exist under `landing/assets/`, zero won AI budget strings.
2. **Real Chrome E2E (`tests/chrome-e2e/verify-chrome.mjs` — Gate I):**
   - **I1 (Onboarding → Landing Auto-Guide + Adaptive Landing & Promo):** Verify onboarding finish targets `https://yogi-yogi.vercel.app/`; verify landing auto-switches theme (`prefers-color-scheme: light` vs `dark`), auto-switches language (`en-US` vs `ko-KR`), and swaps `<video>` `src` + `poster` to the matching 4-variant asset (`ko-light`, `ko-dark`, `en-light`, `en-dark`) with zero console errors!
   - **I2 (Simple UI + Settings Sidebar/Search + Voice Picker Modal + Info Popover + Empty History Reset):** Verify Settings left sidebar + live search filter, open Antigravity Voice Picker modal & cycle `<`/`>` with animated `<canvas>` orb, click `?` info popover, delete last history item in Side Panel → returns to clean New Chat!
   - **I3 (Draggable Top Status Pill + HeyClicky Cursor Speed):** Verify `"화면을 살펴보는 중..."` renders at top-center (does NOT overlap bottom chat input!), drag it via pointer events to a custom position and verify persisted coordinates, and verify cursor glide duration is in the calm HeyClicky range (`>= 480 ms`).
   - **I4 (Instant Custom Pet Apply + Yogi Vault Local Fill + Monthly↔Annual UX):** Upload & click `적용` on a multi-MB v2 sprite pack → assert immediate `적용 중` + stage `<canvas>` + corner pet `<canvas>` with zero IPC hang; save a login in Yogi Vault, verify password is encrypted in `chrome.storage.local` (never plaintext!), and verify Vault domain fill + Billing cycle switch UI!
   - Visually inspect all Gate I screenshots via `read_file` before release.

---

## 7. Release & External Setup

1. Render all 4 promo video variants (`node scripts/render_promo_video.mjs --all`) and visually verify keyframes across KO/EN × Light/Dark.
2. Apply Supabase migration `202612060006_yogi_v2_7_billing_cycle_switch.sql` and redeploy `yogi-api` (including `voice_preview` & fast `web_search`).
3. Bump `extension/manifest.json` → `2.7.0`, verify `./run-tests.sh` + real Chrome E2E (Gates A–I) pass with 0 errors, deploy `landing/` to Vercel, run `./package-extension.sh --all`, commit & push `main`, and upload `dist/yogi-chrome-web-store.zip` (v2.7.0) to Chrome Web Store via Aside.
