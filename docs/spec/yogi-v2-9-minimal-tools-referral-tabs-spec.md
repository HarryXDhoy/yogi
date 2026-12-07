# Technical Specification: Yogi v2.9.0 — Radical Pickle Minimalism, `+` Tool Selector, Highlight Auto-Quote & Chat Turbo Toggle, Aside-Style Agent Tab Groups & Auto-Cleanup, Paid Referral Credit Milestones, Monthly-Default Pricing & Exhaustion/Update Popups, and Corner Pet / Drawing / Voice Fixes

- **Date:** 2026-12-06
- **Source Intent:** [docs/intent/yogi-v2-9-minimal-tools-referral-tabs-intent.md](../intent/yogi-v2-9-minimal-tools-referral-tabs-intent.md)
- **Extension Target Version:** `2.9.0`
- **Live Endpoints & Forms:**
  - Landing, Playground & Version Manifest: `https://yogi-yogi.vercel.app/`, `https://yogi-yogi.vercel.app/study`, `https://yogi-yogi.vercel.app/version.json`
  - Supabase Edge Functions (`zozcmydtvlqinyvevigs`): `yogi-api`, `groble-webhook`, `polar-webhook`
  - Chrome Web Store ID: `klhgppkgfeldolidgodhgfnchoakdbol`
  - Feedback Google Form (`/feedback` redirect): `https://docs.google.com/forms/d/e/1FAIpQLSdTcnEsnuaJgMEsd0hAHzB4U4ypmnk_UF6rVmKR1Osv_QBWyA/viewform`
  - Uninstall Survey Google Form: `https://docs.google.com/forms/d/e/1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q/viewform`

---

## 1. Radical Pickle Minimalism Across Extension & Landing, Monthly-Default Pricing, Usage Hiding & Plan-Aware Credit-Exhaustion Popup

### 1.1 Root Causes in v2.8.0
1. **Side Panel visual clutter (`extension/sidepanel.html:95-157, 216-245`):**
   - Header stacks duplicate status indicators simultaneously (`#spBrandTitle`, `#spContactSub` `"Yogi · Ready"`, `#spRoleChip` `"Primary As..."`, `#spStatusChip` `"• Ready"`, `#spPlanBtn` `"Pro · 463/2,225 cr"`, plus 4 action icons), followed by `#spContextBar` (`• Web search & direct launch`) and a permanent bottom toolbar (`• Background`, `• Wake word off`, `?`).
2. **Monthly usage noise (`extension/sidepanel.js:804-806`, `extension/settings.html:348`, `extension/settings.js:148, 659-695`):**
   - Both Side Panel plan tooltip/pill and Settings display monthly credit totals (`월간 총 사용량 / Monthly total`) even though users only need clean plan status without cluttered usage counters.
3. **Annual-default pricing everywhere (`extension/ui/paywall.js:245`, `extension/settings.html:406-407`, `landing/index.html:2420`):**
   - All three pricing views initialize `interval = 12` / `pInt = 12` (Annual) instead of Monthly default with visually highlighted Annual switch + discount badge.
4. **Incomplete credit-exhaustion handling (`extension/background/orchestrator.js`, `extension/sidepanel.js:2745`):**
   - When credits/tasks run out (`402` / `429` `insufficient_credits` / `quota_exceeded`), tasks render a passive inline notice (`quotaLimitNotice`) instead of immediately stopping execution cleanly and popping up an account-state-aware subscription or credit top-up modal.
5. **Heavy Landing Page (`landing/index.html`, 2,478 lines / 115 KB):**
   - Too many overlapping sections, badges, and micro-cards dilute the crisp, breathing Pickle soft-3D minimalist feel.

### 1.2 Radical Pickle Minimalism (`extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`, `extension/settings.html`, `settings.css`, `settings.js`, `extension/popup.html`, `landing/index.html`, `landing/study.html`, `landing/english.js`)
- **Side Panel Header Cleanup (`extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`):**
  - Keep ONLY core elements in `.sp-header`:
    - Left: teammate rail toggle (auto-hidden when `teammates.length <= 1`), clean Yogi avatar with subtle green presence dot (`#spPresenceDot`), and single concise title (`#spBrandTitle`, e.g., `요기` / `Yogi`).
    - Remove/hide redundant `#spContactSub`, `#spRoleChip`, `#spStatusChip`, and verbose usage text from `#spPlanBtn`! Replace `#spPlanBtn` with a minimal plan badge ONLY when relevant (e.g., `Free` / `Upgrade` pill for free users; clean minimal `Pro` / `Max` chip with zero `463/2,225 cr` usage counter for paid users).
    - Right: compact icon buttons ONLY — **History**, **New Chat (`+`)**, **Invite/Referral gift icon** (opens concise Invite dialog), and **Settings gear** (keep Feedback icon neatly accessible in Settings sidebar & optional subtle menu without crowding the top header).
  - Hide `#spContextBar` (`• Web search & direct launch`) by default when idle/empty; surface compact context only when actively inspecting a specific tab or running a background task (`#spDynamicIsland`).
- **Side Panel Composer Cleanup (`extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`):**
  - Remove the permanent bottom pill strip (`.sp-composer-toolbar` with `• Background`, `• Wake word off`, `?`) from default view!
  - Default resting composer shows ONLY the single clean floating Pickle pill: **`+` button | text input | Voice mic | Send/Stop**.
  - Compact removable **active chips** appear right above the pill ONLY when actually active: active selected tool pill, `TURBO` active toggle pill, `Background` active pill, webpage auto-quote chip (`❝ ... ×`), and pending file attachment chips.
  - Keep **Wake Word** cleanly configurable in Settings (and optionally in the `+` menu without cluttering the idle composer).
- **Hide Monthly Usage Everywhere (`extension/sidepanel.js`, `extension/settings.html`, `extension/settings.js`, `extension/popup.js`):**
  - Remove `#monthlyUsageRow` / `monthlyCreditsLabel` (`월간 총 사용량 / Monthly total`) bars, counters, and tooltips across Settings, Side Panel, and Popup.
  - Keep server-side monthly/weekly ledger settlement and zero-overage caps 100% intact in Supabase — ONLY remove the noisy monthly usage UI readout.
- **Minimalist Landing & Playground Overhaul (`landing/index.html`, `landing/study.html`, `landing/english.js`):**
  - Apply true Pickle soft-3D minimalism across `landing/index.html` and `landing/study.html`: generous whitespace, crisp hierarchy, zero cluttered floating badges or dense multi-paragraph grids.
  - Keep ONLY high-signal core sections on `landing/index.html`:
    1. Minimal sticky nav (logo + `Yogi` + `가격 / Pricing` + `시작하기 / Add to Chrome` + compact theme/lang switch),
    2. Breathing Hero (1 crisp headline, 1 short subtitle, 1 primary CTA, 1 clean Pickle Promo Video showcase),
    3. Ultra-minimal 3-point core capability strip (concise 1-line cards, general student-friendly positioning),
    4. Clean Pricing section (Monthly default, highlighted Annual switch + highlighted discount pill),
    5. Minimal Footer with `#footerYogiFriends` mouse-tracking eyes, Privacy, Feedback, and Invite/Referral link support.
  - Preserve 100% KO/EN parity (`landing/english.js`, `landing/language.js`), auto Light/Dark theme, and `share-yogi-v28.png` / updated OG tags.

### 1.3 Monthly-Default Pricing + Highlighted Annual Switch & Discount (`extension/ui/paywall.js`, `extension/ui/components.css`, `extension/settings.html`, `extension/settings.js`, `landing/index.html`)
- **Monthly Default Everywhere:**
  - `extension/ui/paywall.js:245`: change `let interval = 12;` → `let interval = 1;`.
  - `extension/settings.html:406-407` & `extension/settings.js`: initialize billing cycle toggle to Monthly (`data-int-val="1" aria-pressed="true"`, `data-int-val="12" aria-pressed="false"`), placing Monthly first (`월간 | 연간 · 17% 할인`).
  - `landing/index.html:2420`: change `let pInt = 12;` → `let pInt = 1;`, rendering Monthly prices by default (`월 9,900원` / `월 19,900원` or `$7.99/mo` / `$15.99/mo`).
- **Highlighted Annual Button & Discount Pill (`extension/ui/components.css`, `landing/index.html`):**
  - Add `.seg-btn-annual-highlight` styling to the Annual button (`data-int="12"`, `data-int-val="12"`, `data-p-int="12"`) so even while Monthly is selected by default, the Annual button visibly stands out with a soft Pickle accent tint/border (`rgba(136, 92, 245, 0.14)` light / `rgba(155, 123, 255, 0.22)` dark, soft accent ring) AND embeds a high-contrast highlighted discount pill (`.pk-discount-badge`: `2개월 무료 · 17% 할인` / `2 mo free · 17% off`) in vibrant gradient/accent fill!
  - When the user clicks Annual, keep the discount pill highlighted alongside the strikethrough annual savings (`₩118,800 → ₩99,000/년`, `$95.88 → $79.90/yr`).

### 1.4 Immediate Stop & Account-Aware Credit-Exhaustion Popup (`extension/background/orchestrator.js`, `extension/sidepanel.js`, `extension/ui/paywall.js`, `supabase/functions/yogi-api/handler.mjs`)
- **Immediate Task Halt (`orchestrator.js`):**
  - Whenever `agent_step`, `web_search`, `generate_image`, `generate_rich_file`, or `realtime_session` returns HTTP `402` or `429` with `quotaState === 'insufficient_credits'` / `code === 'quota_exceeded'` / `code === 'insufficient_credits'` / `code === 'free_limit_reached'` / `code === 'trial_limit_reached'`:
    1. Immediately abort the running loop (zero extra step retries), clear `liveActivity`, stop cursor/driving state, and transition task status cleanly to `'paused'` / `'stopped'` (`stopReason: 'quota_exhausted'`).
    2. Emit `{ type: 'YOGI_QUOTA_EXHAUSTED', plan, isPaid, trial, trialEligible, currency, reason, message }` to Side Panel immediately (persisting once per exhausted task so Side Panel opens the modal even if freshly focused).
- **Account-State-Aware Modal (`extension/ui/paywall.js` → `openQuotaExhaustedModal(...)`, `extension/sidepanel.js`):**
  - Automatically pop open a focused, ultra-clean Pickle modal tailored strictly to the user's live subscription state:
    1. **Signed Out (`state !== 'signed_in'`):** Crisp sign-in prompt (`Google로 시작하기 / Sign in with Google`).
    2. **Free / Expired Trial (`plan === 'free'` or `trial === true`):** Headline `"이번 사용량을 모두 썼어요 · 계속하려면 플랜을 시작하세요"` (`"You've used your allowance — subscribe to keep going"`). Shows **Pro & Max subscription cards** (Monthly default + highlighted Annual/discount, plus 7-day free trial CTA if `trialEligible`) AND compact secondary **1-time extra credit packs** (`free_s` / `free_l`).
    3. **Active Paid Pro (`plan === 'pro' && isPaid && !trial`):** Headline `"Pro 크레딧을 모두 사용했어요"` (`"You've used your Pro credits"`). Prominently shows **1-Click Extra Credit Top-Up Packs (`4,500 cr` / `9,500 cr`)** at top (matching user's KRW/USD currency via `YOGI_START_TOPUP_CHECKOUT`) PLUS a clean **Upgrade to Max (`18,900 cr/월 · 6탭`)** button directly below!
    4. **Active Paid Max (`plan === 'max' && isPaid && !trial`):** Headline `"Max 크레딧을 모두 사용했어요"` (`"You've used your Max credits"`). Prominently shows **1-Click Extra Credit Top-Up Packs (`4,500 cr` / `9,500 cr`)** with zero irrelevant Pro/Max subscription cards!
  - All checkout buttons reuse existing `YOGI_START_CHECKOUT` and `YOGI_START_TOPUP_CHECKOUT` flows cleanly (zero billing regressions).

---

## 2. Chat `+` Tool Selector (`select`), Chat Turbo Toggle, Webpage Highlight Auto-Quote, and Aside-Style Agent Tab Groups & Auto-Cleanup (`close_tab`)

### 2.1 Chat `+` Unified File & Tool Selector Menu + Inline Turbo Toggle (`extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`, `extension/background/orchestrator.js`, `supabase/functions/yogi-api/handler.mjs`, `openai.mjs`, `tools.mjs`)
- **Pickle `+` Popover Menu (`#spPlusMenu` anchored above `#spAttachBtn`):**
  - Clicking `#spAttachBtn` (`+`) opens a sleek frosted translucent upward menu (closes on Escape, outside click, or item select) organized into 2 minimalist groups:
    1. **Files & Media:**
       - `파일·이미지 첨부 / Add files & images` → triggers `#spFileInput.click()` (existing client-side Image/PDF/DOCX/Text pipeline untouched).
    2. **Yogi Tools (`요기 도구 선택 / Select a tool`):**
       - **`web_search`** (`웹 검색 / Web Search`) — fast cited background search
       - **`browser_auto`** (`브라우저 직접 조작 / Browser Control`) — direct page clicking/typing/navigation
       - **`draw_annotate`** (`화면에 그리기·설명 / Draw & Annotate`) — on-screen hand-drawn markings & `<canvas>` drawing
       - **`create_file`** (`문서·파일 만들기 / Create File`) — `.docx`, `.xlsx`, `.pdf`, `.md`, `.csv` generation
       - **`generate_image`** (`이미지 생성 / Generate Image`) — AI image creation
       - **`background`** (`백그라운드 실행 / Background Mode`) — toggle toggleable execution in background tab group (`aria-checked`)
       - **`turbo`** (`터보 모드 / Turbo Mode`) — toggle Turbo Mode ON/OFF directly from chat (`chrome.storage.sync.set({ turboMode })`, synced live with Settings!)
- **Active Selection & Quick Turbo UX (`sidepanel.js`, `sidepanel.css`):**
  - Choosing an explicit tool (`web_search`, `browser_auto`, `draw_annotate`, `create_file`, `generate_image`) renders a single removable Pickle tool pill above the input (`[icon] 도구 이름 ×`) and forwards `selectedTool` into `startTask` / `followUp`!
  - Clicking the `TURBO` indicator pill (shown cleanly in the composer active strip whenever Turbo is ON, plus directly toggleable inside `+` menu) toggles Turbo Mode ON/OFF in 1 tap — no need to visit Settings!
- **Backend & Orchestrator Tool Steering (`orchestrator.js`, `handler.mjs`, `openai.mjs`, `tools.mjs`):**
  - Honor `selectedTool` deterministically:
    - `selectedTool === 'web_search'` → forces direct background `runWebSearch`.
    - `selectedTool === 'browser_auto'` → bypasses direct background `web_search` (`isDirectWebSearchGoal` returns `false`) so Yogi acts directly in Chrome.
    - `selectedTool === 'draw_annotate' | 'create_file' | 'generate_image'` → passes sanitized `preferredTool` in `observation` to `yogi-api`, where `tools.mjs` / `openai.mjs` injects a clear system directive prioritizing that exact tool (`annotate`/`draw_canvas`, `generate_rich_file`/`create_file`, or `generate_image`).

### 2.2 Automatic Webpage Text Highlight → Chat Quote Chip (`extension/content/selection-quote.js`, `extension/background/index.js`, `extension/sidepanel.html`, `extension/sidepanel.js`, `extension/sidepanel.css`, `extension/background/orchestrator.js`)
- **Selection Detector (`extension/content/selection-quote.js`):**
  - Lightweight content script registered alongside `corner-launcher.js` whenever host origin permission is active (and injected on activeTab engage).
  - Listens to `mouseup`, `keyup`, and `selectionchange` (debounced `180ms`):
    - Extracts `window.getSelection()?.toString()?.trim() || ''`.
    - Strictly ignores selections inside `input[type="password"]`, inside `#yogi-v2-shadow-host` / `#yogi-corner-launcher-host`, or strings `< 2 chars`.
    - Bounds quote length to `1,200 chars` (preserving word boundary + `…`).
    - Sends `{ type: 'YOGI_PAGE_SELECTION_CHANGED', text, url: location.href, title: document.title }` to Service Worker (or `{ type: 'YOGI_PAGE_SELECTION_CHANGED', text: '' }` when selection collapses, ONLY clearing if the user hasn't pinned/edited the quote).
- **Side Panel Auto-Quote Chip (`sidepanel.html`, `sidepanel.js`, `sidepanel.css`):**
  - Service Worker relays `YOGI_PAGE_SELECTION_CHANGED` from the active tab of the same window to Side Panel (and caches latest active-tab selection per tab in memory so opening Side Panel right after highlighting still picks it up!).
  - Side Panel renders a clean ChatGPT/Pickle-style quote chip right above `#spInput`:
    - `❝ "<preview up to 110 chars>" [×]` with subtle tooltip showing page title.
    - Clicking `×` dismisses the quote (won't re-appear for the same selection text until a new highlight is made).
  - On send: includes `pageQuote: { text, url, title }` in the user's message payload, renders a sleek indented quote block inside the user's iMessage bubble, and passes `pageQuote` cleanly into `orchestrator.js` → `yogi-api` (`observation.pageQuote`, sanitized ≤ 1,200 chars) for both `agent_step` and `runWebSearch`!

### 2.3 Aside-Style Chrome Tab Groups, Minimal Tab Opening & Automatic Cleanup + `close_tab` (`extension/background/orchestrator.js`, `supabase/functions/yogi-api/tools.mjs`)
- **Root Cause in v2.8.0:**
  - `extension/background/orchestrator.js:1143-1169` (`cleanupFinishedTaskTabs`) only calls `ungroupYogiTabIfIdle(...)` — it **never closes temporary tabs opened by Yogi** when a task completes, leaving browser tab clutter behind!
  - `supabase/functions/yogi-api/tools.mjs:344` narrows `close_tab` to `"Close a tab opened during the task"`, discouraging Yogi from closing tabs when users explicitly ask `"이 탭 닫아줘"` / `"유튜브 탭 닫아줘"`.
- **Aside-Style Tab Group & Auto-Cleanup Lifecycle (`orchestrator.js`):**
  - Track `originTabId` (the user's pre-existing tab when the task started) separately from `openedByYogiTabIds: number[]` (every tab created via `open_tab` or background worker creation during the task).
  - Track `userRequestedOpenTabIds: number[]` ONLY when the user's explicit goal is to open/visit a destination for them to view/keep (e.g., `"유튜브 열어줘"`, `"구글 독스 열어줘"`, `"Open Notion"`), so Yogi closes helper/lookup tabs without closing a destination page the user literally asked to open.
  - **While working:**
    - Whenever Yogi works in a task that opens or controls tabs (foreground or background), place active agent tabs cleanly inside Yogi's Chrome Tab Group (`syncYogiTabGroup`, using existing `"tabGroups"` manifest permission — zero new permissions!).
    - Keep `tools.mjs` instructions strict: **only open a new tab (`open_tab`) when genuinely needed** (prefer reusing the current tab, `web_search`, or existing `openTabs`).
  - **Enhanced `close_tab` tool (`tools.mjs`, `orchestrator.js:1754-1768`):**
    - Update `close_tab` description & handler so Yogi can cleanly close **any** specified `tabId` (or current active tab if user explicitly asks `"이 탭 닫아줘 / Close this tab"`), verify safe fallback focus to a remaining non-restricted tab in the same window (never crashing if the closed tab was the active task tab), remove closed IDs from `childTabIds` / `openedByYogiTabIds`, and record clear `stepDelta`.
  - **On Task Finish / Stop / Error (`cleanupFinishedTaskTabs`):**
    1. Close every tab in `openedByYogiTabIds` that is NOT used by another active task AND NOT marked in `userRequestedOpenTabIds` (`chrome.tabs.remove(tid)`).
    2. Ungroup any remaining user-origin tab (`originTabId`) or kept destination tab (`chrome.tabs.ungroup(tid)`) if no other active Yogi task uses it.
    3. Result: **While Yogi works, agent tabs live neatly inside the Yogi Tab Group; the moment work finishes, temporary agent tabs and the entire Yogi Tab Group disappear cleanly — just like Aside!**

---

## 3. Unlimited Paid Referral Program & Credit Milestones (`Pro 1mo`, `5 → Max 1mo`, `10 → Max 1yr`)

### 3.1 Economics & Rules (Zero Abuse, Unlimited Referrals)
- **Eligibility:** Every signed-in Yogi user automatically receives a unique short referral code (`8` uppercase alphanumeric characters, e.g. `YOGI7K2M` or `8`-char base32 without confusing `0/O/1/I`) and shareable invite URL: `https://yogi-yogi.vercel.app/?ref=<CODE>`.
- **Trigger:** Rewards trigger **ONLY when an invited user completes their first real paid `Pro` or `Max` subscription purchase** (via Groble KRW or Polar USD webhook `p_kind = 'paid' AND p_order_kind = 'subscription' AND p_plan_tier IN ('pro', 'max')`). Free signups, free trials, one-time top-ups, and self-referrals (`referrer_user_id = referred_user_id`) NEVER trigger rewards.
- **Reward Schedule (Unlimited Qualified Referrals, Credited Directly into Rollover Extra Credits `extra_credits_micro_krw`):**
  1. **Every qualified paid referral (`1, 2, 3, ...`, no cap):** Grants **+1 month of Pro credits (`8,900 credits` = `8,900,000,000 micro_krw`)** to the referrer (once per unique referred user; renewals do not re-trigger).
  2. **5 Qualified Paid Referrals Milestone (`qualified_count = 5`):** Grants an additional **1 month of Max credits (`18,900 credits` = `18,900,000,000 micro_krw`)** milestone bonus (idempotent, awarded once per referrer).
  3. **10 Qualified Paid Referrals Milestone (`qualified_count = 10`):** Grants an additional **1 year of Max credits (`226,800 credits` = `226,800,000,000 micro_krw`, i.e. `18,900 × 12`)** milestone bonus (idempotent, awarded once per referrer).
- **Auditability & Idempotency:** Every attribution and credit grant is recorded atomically inside Postgres with strict `UNIQUE` keys so webhook retries NEVER double-credit.

### 3.2 Supabase Migration (`supabase/migrations/202612060007_yogi_v2_9_referrals.sql`)
- **Tables (in `yogi` schema, strict RLS — service-role RPC access only):**
  1. `yogi.referral_codes`:
     - `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
     - `code text NOT NULL UNIQUE` (`^[A-Z2-9]{6,16}$`)
     - `created_at timestamptz NOT NULL DEFAULT now()`
  2. `yogi.referrals`:
     - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
     - `referrer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
     - `referred_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE`
     - `code text NOT NULL`
     - `status text NOT NULL CHECK (status IN ('attributed', 'qualified', 'revoked')) DEFAULT 'attributed'`
     - `qualified_event_id text UNIQUE`
     - `qualified_plan_tier text` (`'pro' | 'max'`)
     - `attributed_at timestamptz NOT NULL DEFAULT now()`
     - `qualified_at timestamptz`
     - `CONSTRAINT yogi_no_self_referral CHECK (referrer_user_id <> referred_user_id)`
  3. `yogi.referral_rewards`:
     - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
     - `referrer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
     - `referred_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL`
     - `reward_key text NOT NULL UNIQUE` (e.g., `ref_base:<referred_user_id>`, `ref_milestone_5:<referrer_user_id>`, `ref_milestone_10:<referrer_user_id>`)
     - `reward_kind text NOT NULL CHECK (reward_kind IN ('pro_month', 'max_month_milestone', 'max_year_milestone'))`
     - `credits_micro_krw bigint NOT NULL CHECK (credits_micro_krw > 0)`
     - `source_event_id text`
     - `created_at timestamptz NOT NULL DEFAULT now()`
- **RPC Functions:**
  1. `public.yogi_get_or_create_referral_summary(p_user_id uuid)` → creates a collision-safe code if missing, returns `{ code, inviteUrl, qualifiedCount, pendingCount, totalEarnedCredits, nextMilestone: { target, rewardCredits, remaining }, milestones: { fiveReached, tenReached }, referredByCode }`.
  2. `public.yogi_claim_referral(p_referred_user_id uuid, p_code text)` → validates code exists, rejects self-referral (`self_referral`), rejects if user already claimed a code (`already_claimed`) or already had a paid subscription (`already_paid`), inserts into `yogi.referrals` (`status = 'attributed'`).
  3. `yogi.grant_referral_rewards_for_paid_sub(p_referred_user_id uuid, p_plan_tier text, p_event_id text)` → internal atomic helper called directly inside BOTH `public.yogi_apply_groble_event(...)` AND `public.yogi_apply_polar_event(...)` whenever a subscription `paid` event for `pro` or `max` succeeds:
     - Locks the `yogi.referrals` row where `referred_user_id = p_referred_user_id AND status = 'attributed'` (`FOR UPDATE`).
     - Marks it `status = 'qualified'`, `qualified_at = now()`, `qualified_plan_tier = p_plan_tier`, `qualified_event_id = p_event_id`.
     - Inserts `ref_base:<referred_user_id>` (`8_900_000_000` micro_krw) with `ON CONFLICT (reward_key) DO NOTHING` and adds to referrer's `extra_credits_micro_krw` (creating/updating `yogi.entitlements` / credit balance row atomically via existing rollover extra-credit ledger!).
     - Counts referrer's total `status = 'qualified'` rows:
       - If `>= 5`: inserts `ref_milestone_5:<referrer_user_id>` (`18_900_000_000` micro_krw, Max 1mo) `ON CONFLICT DO NOTHING` and credits referrer if newly inserted.
       - If `>= 10`: inserts `ref_milestone_10:<referrer_user_id>` (`226_800_000_000` micro_krw, Max 1yr) `ON CONFLICT DO NOTHING` and credits referrer if newly inserted.

### 3.3 API, Extension & Landing Integration (`supabase/functions/yogi-api/handler.mjs`, `extension/background/api.js`, `extension/background/index.js`, `extension/sidepanel.js`, `extension/settings.html`, `extension/settings.js`, `extension/welcome.js`, `landing/index.html`)
- **`yogi-api` Endpoints:**
  - `GET /v1/referral` (authenticated) → returns referral summary from `yogi_get_or_create_referral_summary`.
  - `POST /v1/referral/claim` (authenticated, body `{ code }`) → sanitizes code and calls `yogi_claim_referral`.
- **Attribution Capture (General Chrome User Friendly):**
  - `landing/index.html` detects `?ref=<CODE>` in URL, stores `yogiRefCode` in `localStorage` (30-day TTL), shows a subtle Pickle banner (`"친구 초대로 방문했어요 · Pro/Max 시작 시 친구에게 1달치 Pro 크레딧이 선물돼요"`), and allows 1-click copy of the code.
  - Because `https://yogi-yogi.vercel.app/*` is already in `host_permissions`, on first sign-in / Welcome screen (`welcome.js` / `background/index.js`), Yogi can read any saved referral code entered by the user (or captured from an open `yogi-yogi.vercel.app` tab via safe read-only storage handoff) and call `POST /v1/referral/claim` automatically! Users can also paste an invite link or code anytime before their first Pro/Max purchase in Settings → Invite Friends.
- **Minimalist Invite UI (`extension/settings.html`, `extension/sidepanel.js`):**
  - Clean Invite card in Settings + 1-click Invite modal from the Side Panel header gift icon:
    - Shows shareable link `https://yogi-yogi.vercel.app/?ref=<CODE>`, 1-click **`링크 복사 / Copy Invite Link`** button, live qualified count (`N명 완료`), progress bar toward **5명 (Max 1달치 크레딧)** & **10명 (Max 1년치 크레딧)**, and a collapsible `"초대 코드 입력 / Have an invite code?"` field for users who haven't subscribed yet.

---

## 4. Critical Bug Fixes, HeyClicky-Style Drawings, Distinct 8-Voice Shapes, Version Update Popup & External Forms/Polar

### 4.1 Fix Corner Character Invisibility for ALL Presets & Custom Files (`extension/content/corner-launcher.js`, `extension/background/index.js`, `extension/content/pet-renderer.js`, `extension/ui/character-studio.js`)
- **Verified Root Causes:**
  1. `extension/background/auth.js:8-9` sets `chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })`, causing **every `chrome.storage.local.get/set` call inside content scripts (`corner-launcher.js:430, 497, 388`) to fail silently**!
  2. `extension/background/index.js:523` strips `dataUrl` (`stripPetPayload(customPet)`) in `broadcastCustomPetUpdate`, expecting `corner-launcher.js:497` to hydrate `yogiActiveCustomPet` from `chrome.storage.local` — which is blocked by `TRUSTED_CONTEXTS`, leaving `customPet.dataUrl === undefined`!
  3. `extension/background/index.js:369-392` (`syncCornerLauncherRegistration`) only calls `chrome.scripting.registerContentScripts`, which **never injects into already-open tabs**, and checks `hasOriginPerm` for BOTH `http://*/*` and `https://*/*` simultaneously.
  4. `extension/content/pet-renderer.js:65` suppresses `useCustomPet` whenever `isProOrMax` hasn't hydrated yet (or failed to load because `yogiPlanIsPaid` lived in `TRUSTED_CONTEXTS` `chrome.storage.local`!).
  5. Custom uploaded image files (PNG/JPG/WebP/GIF/SVG/spritesheet) fail silently in strict-CSP or slow bitmap decode scenarios without falling back cleanly.
- **Complete Fix:**
  1. **Zero `chrome.storage.local` reads/writes in `corner-launcher.js`:** Replace ALL `chrome.storage.local` access in `corner-launcher.js` with trusted Service Worker RPCs:
     - `YOGI_GET_CORNER_STATE` (or upgraded `YOGI_GET_ACTIVE_CUSTOM_PET`) returning `{ ok: true, enabled, locale, theme, cornerBottom, character, customPet (FULL object including dataUrl!), isProOrMax, sidePanelOpen }`.
     - `YOGI_SET_CORNER_BOTTOM` to persist vertical drag position in `chrome.storage.local` from the Service Worker.
  2. **Reliable Live Updates:** When `corner-launcher.js` receives `YOGI_CUSTOM_PET_UPDATED` (or `sync` `yogiCharacter` change), if `msg.customPet` lacks `dataUrl`, immediately call `chrome.runtime.sendMessage({ type: 'YOGI_GET_ACTIVE_CUSTOM_PET' })` to fetch the full `customPet` + `isProOrMax` + `character` from the Service Worker!
  3. **Allow Any Uploaded File & Preset to Render in Corner:**
     - Ensure `pet-renderer.js` renders ANY uploaded file (`PNG`, `JPG`, `JPEG`, `WebP`, `GIF`, `SVG`, `BMP`, `spritesheet` ZIP/PNG) smoothly inside the corner `<canvas>` or `<img>` (with resilient `createImageBitmap` → `<img>` → SVG fallback so a bad decode NEVER leaves an empty invisible box!).
     - Ensure `normalizeCharacter` + Character Studio + `background/index.js` always persist `useCustomPet: true` and `yogiActiveCustomPet` consistently whenever a user selects/uploads a custom file, and keep corner launcher visible across every `http://` and `https://` tab (checking `https://*/*` OR per-tab origin permission cleanly instead of failing when only `https://*/*` is granted).
  4. **Proactive Injection into Already-Open Tabs:** Whenever `syncCornerLauncherRegistration()` runs (install, startup, permission granted, character changed, or `cornerLauncherEnabled` turned on), also proactively inject `['ui/theme-sync.js', 'content/pet-renderer.js', 'content/corner-launcher.js', 'content/selection-quote.js']` into already-open non-restricted tabs (guarded by `__yogiCornerLauncherMounted` so double-mount is impossible!).

### 4.2 Remove Draggable Dark Working Status Pill (`extension/content/overlay-cursor.js`, `extension/ui/components.css`, `extension/content/index.js`)
- **Verified Root Cause:** Both `pillEl` (`.yogi-takeover-pill.yogi-driving-pill`, `overlay-cursor.js:458`) and live-narration mode of `captionEl` (`.yogi-caption-pill` showing `"Looking at the page... [x]"`, Screenshot 4, `overlay-cursor.js:485, 633-635, 669-671`) render draggable dark floating pills over the user's webpage while Yogi works.
- **Fix:**
  - Completely remove `pillEl` (`.yogi-takeover-pill.yogi-driving-pill`) from the webpage overlay DOM, remove `attachStatusPillDrag(...)` and `STATUS_PILL_POS_KEY` drag persistence, and STOP showing live working status (`Looking at the page...`) in `captionEl` during `setDriving()` / `moveCursor()`.
  - Keep **Escape key** to pause/stop Yogi immediately, keep Yogi's living cursor + subtle viewport edge aura + on-page drawings (`annotationSvg`), and keep `captionEl` strictly non-draggable and ONLY for explicit `annotate()` teaching captions (which auto-fade together with the drawings!) and live voice subtitles.
  - All working status & 1-click Stop live cleanly in the Side Panel's Pickle Live Activity card & Dynamic Island!

### 4.3 Yogi Page Drawings: Match Yogi Color + HeyClicky Auto-Disappear Duration Setting (`extension/content/overlay-cursor.js`, `extension/content/index.js`, `extension/settings.html`, `extension/settings.js`, `extension/background/orchestrator.js`, `supabase/functions/yogi-api/tools.mjs`)
- **Match Yogi's Color:**
  - In `overlay-cursor.js:109-114` (`resolveStrokeColor`), change default stroke color from `COLOR_MAP.coral` (`#ef4444`) to **`activeColor`** (the user's active Yogi character accent color!). Even when `color` is `'yogi'` or omitted (or `'coral'` only when explicitly requested for contrast — better yet, default `'yogi'` in `tools.mjs:405` and map omitted/`'yogi'` to `activeColor`!), every box, circle, underline, curved arrow, freehand stroke, target ring, and click ripple matches Yogi's exact color!
  - Sync `activeColor` immediately whenever Yogi's character color changes (`YOGI_CUSTOM_PET_UPDATED` / `yogiCharacter` sync storage change).
- **HeyClicky Auto-Disappear Duration Setting (`annotationAutoFadeMs` in `chrome.storage.sync`):**
  - Add a clean segmented setting in Settings → General/Display: **`그린 표시 자동 사라짐 / Auto-hide drawings`** with 4 HeyClicky-style choices:
    - `2초 / 2s` (`2000`)
    - `4초 / 4s` (`4000`, default)
    - `8초 / 8s` (`8000`)
    - `유지 / Keep` (`0` — stays until Escape or next task)
  - Sync `annotationAutoFadeMs` into `content/index.js` → `Overlay.setAnnotationAutoFadeMs(ms)` on mount, on `YOGI_SYNC_PREFS`, and on `chrome.storage.onChanged`.
  - In `Overlay.showAnnotation(...)`: cancel any prior fade timer; if `annotationAutoFadeMs > 0`, schedule a fade timer that applies `data-fading="true"` (`opacity: 0; transition: opacity 320ms ease`) on `annotationSvg` (and explicit annotation caption), then clears `annotationSvg.innerHTML = ''` and hides the caption cleanly after `340ms`!

### 4.4 Unmistakably Distinct 8-Voice Colors & Shapes (`extension/ui/voice-picker.js`, `extension/ui/components.css`)
- **Root Cause (Screenshot 1):** All 8 voices rendered as 160 sparse tiny dots (`1.1–3px`) that visually blended into similar round dot clouds, and older/fallback renders tinted purple.
- **Fix:**
  - Replace the sparse uniform dot cloud in `voice-picker.js` with **bold, unmistakable, sculpted soft-3D geometric figures** (using crisp layered 2D canvas radial gradients, translucent solid facets/strokes, specular highlights, and voice-reactive harmonic motion) so every single voice is immediately distinguishable in BOTH **color** AND **silhouette**:
    1. `gentle` (`마린 / Marin`): Ocean Blue (`#3B82F6` / `#93C5FD`) — **Glossy Soft 3D Sphere** with soft specular dome
    2. `calm` (`시더 / Cedar`): Emerald Green (`#10B981` / `#6EE7B7`) — **Faceted 3D Diamond Crystal** (sharp polygonal gem facets)
    3. `bright` (`코랄 / Coral`): Warm Coral (`#FF6B5B` / `#FDBA74`) — **5-Petal Blooming Flower** (5 plump rounded petals + glowing core)
    4. `warm` (`애쉬 / Ash`): Honey Amber (`#F59E0B` / `#FDE68A`) — **Hollow 3D Torus Donut Ring** (clear center hole + glossy curved tube)
    5. `sage` (`세이지 / Sage`): Crisp Teal (`#14B8A6` / `#99F6E4`) — **Saturn Orb + Tilted Orbital Rings** (bold tilted ring crossing front/back)
    6. `verse` (`버스 / Verse`): Electric Violet (`#8B5CF6` / `#DDD6FE`) — **Flowing 3D Infinity Ribbon Wave** (curved figure-8 / sine ribbon)
    7. `shimmer` (`시머 / Shimmer`): Ice Cyan (`#06B6D4` / `#A5F3FC`) — **Sharp 4-Point Sparkle Star** (crisp four-pointed star + satellite glints)
    8. `alloy` (`알로이 / Alloy`): Vivid Rose (`#EC4899` / `#FBCFE8`) — **Rotating 3D Rounded Cube** (visible 3 isometric shaded faces)
  - Dynamically tint the modal ambient glow, active pagination dot, focus ring, and primary CTA button accent with the currently selected voice's `palette.primary` (NEVER stuck on default purple!).

### 4.5 Auto-Update Notification Popup When Outdated (`landing/version.json`, `supabase/functions/yogi-api/handler.mjs`, `extension/background/index.js`, `extension/sidepanel.js`, `extension/sidepanel.css`)
- **Authoritative Version Source:**
  - Add `landing/version.json`: `{ "latestVersion": "2.9.0", "updateUrl": "https://chromewebstore.google.com/detail/klhgppkgfeldolidgodhgfnchoakdbol" }`.
  - Also include `clientVersion: { latest: env('YOGI_LATEST_EXTENSION_VERSION') || '2.9.0', updateUrl: 'https://chromewebstore.google.com/detail/klhgppkgfeldolidgodhgfnchoakdbol' }` inside `yogi-api` `GET /v1/status` response (zero extra network request for signed-in users, with `https://yogi-yogi.vercel.app/version.json` fallback for signed-out users!).
- **Semver Check & Popup UX (`background/index.js`, `sidepanel.js`):**
  - Implement clean `compareSemver(current, latest)` (`extension/background/index.js` + shared helper) comparing `chrome.runtime.getManifest().version` against `latestVersion`.
  - When `compareSemver(currentVersion, latestVersion) < 0` and user has not dismissed that exact `latestVersion` within the last `24h` (`yogiUpdateDismissedVersion` / `yogiUpdateDismissedAt` in `chrome.storage.local`):
    - Render a clean translucent Pickle **Update Available Modal** inside Side Panel (`#spUpdateModal`):
      - Title: `"새 버전 Yogi v2.9.0 업데이트"` / `"Yogi v2.9.0 is available"`
      - Body: `"현재 vX.Y.Z 버전을 사용 중이에요. 최신 버전으로 업그레이드하면 새 기능과 버그 수정이 바로 적용돼요."`
      - Primary CTA: **`최신 버전으로 업그레이드 / Update to Latest`** → calls `chrome.runtime.requestUpdateCheck?.()` AND opens `updateUrl` (`chrome://extensions` / Chrome Web Store listing) cleanly in a new tab!
      - Secondary CTA: **`나중에 / Later`** → snoozes for `24h` for that version.

### 4.6 All Google Forms Bilingual & Polar Settings (No Custom Domain Scope)
- **ALL Google Forms Bilingual (English directly above Korean):**
  1. **Feedback Google Form (`1FAIpQLSdTcnEsnuaJgMEsd0hAHzB4U4ypmnk_UF6rVmKR1Osv_QBWyA`):** Update title, description, and every question/option via Aside so English sits directly above Korean.
  2. **Uninstall Google Form (`1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q`):** Verify every title, description, question, and option has English directly above Korean and fill any missing bilingual text.
- **Polar Organization Settings (Screenshots 2 & 3 — within no-custom-domain scope):**
  - Via Aside, confirm `https://yogi-yogi.vercel.app/` (`Save`) and `harryjaewon@icloud.com` (`Save`) are saved cleanly in Polar organization settings.
  - **Explicitly Out of Scope:** Custom domain purchase, `_polar-challenge.yogi-yogi.vercel.app` DNS TXT verification (impossible on Vercel-owned `vercel.app`), and domain-matched business email issuance.

---

## 5. Verification & Tests

1. **Unit & Backend Tests (`./run-tests.sh`):**
   - `supabase/tests/backend.test.mjs`:
     - Referral SQL/RPC & webhook integration: unique code generation, `POST /v1/referral/claim` self-referral rejection & duplicate-claim rejection, paid `pro`/`max` subscription webhook (both Groble & Polar) grants `8,900` credits (`8_900_000_000` micro_krw) idempotently once per unique referred user (never on free signup, trial, top-up, or renewal), 5th qualified referral triggers `+18,900` credits (Max 1mo), 10th qualified referral triggers `+226,800` credits (Max 1yr), unlimited 11+ referrals keep granting `+8,900` credits.
     - `yogi-api`: `GET /v1/status` returns `clientVersion.latest`; `agent_step` & `runWebSearch` accept and sanitize `preferredTool` and `pageQuote`; `tools.mjs` exposes expanded `close_tab` and `yogi`-default `annotate` color.
   - `tests/unit/v29-minimal-tools-referral-tabs.test.mjs`:
     - **Minimalism & Pricing:** `paywall.js`, `settings.html`/`settings.js`, and `landing/index.html` all default to Monthly (`interval = 1` / `pInt = 1`) with Annual highlight class & discount badge; monthly usage elements (`monthlyCreditsLabel` / monthly bars) are removed/hidden across Side Panel, Settings, and Popup; Side Panel header hides duplicate status chips and idle composer hides permanent bottom toolbar clutter.
     - **Quota Exhaustion Modal:** `orchestrator.js` immediately halts task and emits `YOGI_QUOTA_EXHAUSTED` on `402`/`429` `insufficient_credits`; `paywall.js` renders plan-specific modal variants (`free` → Pro/Max subscription, `pro` → Top-up packs + Max upgrade, `max` → Top-up packs only).
     - **`+` Tool Selector, Turbo Toggle & Highlight Auto-Quote:** `#spPlusMenu` lists Attach File + Yogi tools (`web_search`, `browser_auto`, `draw_annotate`, `create_file`, `generate_image`, `background`, `turbo`); toggling Turbo in chat writes `turboMode` to `chrome.storage.sync`; `selection-quote.js` ignores password/Shadow DOM inputs, bounds quotes to `1,200 chars`, and Side Panel renders/dismisses/attaches `pageQuote`.
     - **Aside Tab Groups & Auto-Cleanup:** `orchestrator.js` tracks `openedByYogiTabIds` separately from `originTabId`, groups active tabs during work, closes temporary `openedByYogiTabIds` and ungroups `originTabId` in `cleanupFinishedTaskTabs`, and supports `close_tab` for any requested `tabId`.
     - **Corner Pet, Overlay Pill Removal, HeyClicky Drawings, Voices & Update Popup:** `corner-launcher.js` has zero direct `chrome.storage.local` calls (hydrates full `customPet` + `isProOrMax` via SW RPC `YOGI_GET_ACTIVE_CUSTOM_PET` / `YOGI_GET_CORNER_STATE`); `overlay-cursor.js` mounts zero draggable dark working status pills (`.yogi-driving-pill` removed, `setDriving` never shows `Looking at the page...` on page), defaults drawing stroke color to `activeColor`, and auto-fades drawings after `annotationAutoFadeMs`; `voice-picker.js` renders 8 distinct solid geometric shapes & per-voice accent colors; `compareSemver` triggers update popup strictly when installed version `< latestVersion`; `manifest.json` is `2.9.0` with zero new permissions and zero hardcoded local paths.
2. **Real Chrome E2E (`tests/chrome-e2e/verify-chrome.mjs` — Gates A–K):**
   - Preserve existing Gates A–J (updating assertions where v2.9 intentionally streamlines Side Panel, removes draggable status pill, and defaults pricing to Monthly) and add **Gate K**:
     - **K1 (Minimalist Side Panel, Monthly-Default Pricing + Annual Highlight & Zero Monthly Usage):** Verify uncluttered Side Panel header & composer, verify Paywall/Settings/Landing open on Monthly by default with highlighted Annual toggle & discount pill, and verify zero monthly usage readout.
     - **K2 (`+` Tool Menu, Chat Turbo Toggle & Webpage Highlight Auto-Quote):** Click `+` in Side Panel, select a tool and toggle Turbo ON/OFF cleanly; highlight text on a test webpage and assert the auto-quote chip (`❝ ...`) appears in Side Panel composer and attaches on send.
     - **K3 (Corner Character Fix for Preset + Custom Uploaded File, Zero Black Working Pill, HeyClicky Auto-Fade Drawing in Yogi Color & 8 Distinct Voices):** Load a test webpage with BOTH a preset character AND an uploaded custom image file → assert `#yogi-corner-launcher-host` renders visible non-empty avatar on the page (despite `TRUSTED_CONTEXTS` on `chrome.storage.local`!); trigger driving + `annotate()` → assert `0` visible draggable black status pills, SVG stroke color matches Yogi's accent color, and SVG auto-fades cleanly after configured `annotationAutoFadeMs`; cycle Voice Picker across all 8 voices verifying distinct silhouettes & colors.
     - **K4 (Quota Exhaustion Plan-Aware Modal, Version Update Popup, Aside Tab Group Auto-Cleanup & Referral UI):** Simulate quota exhaustion for Free, Pro, and Max states and assert the exact tailored modal appears immediately; simulate outdated version (`2.8.0 < 2.9.0`) and assert Update Available modal renders; verify agent-opened tab is grouped during execution and automatically closed/ungrouped on completion; verify Invite modal renders referral link & 5/10 Max milestones.
   - Visually inspect Gate K screenshots (Minimalist Side Panel, Minimalist Landing, 8-Voice Picker, Corner Custom Pet, Monthly-Default Pricing with Annual Highlight) via `read_file` before release!

---

## 6. Release & External Setup

1. Apply Supabase database migration `supabase/migrations/202612060007_yogi_v2_9_referrals.sql` to project `zozcmydtvlqinyvevigs`.
2. Redeploy Supabase Edge Functions (`yogi-api`, `groble-webhook`, `polar-webhook`) to `zozcmydtvlqinyvevigs` (`--no-verify-jwt`), ensuring `YOGI_LATEST_EXTENSION_VERSION=2.9.0`.
3. Update **ALL** live Google Forms via Aside so English sits directly above Korean on every title, description, question, and option:
   - Feedback Form: `https://docs.google.com/forms/d/e/1FAIpQLSdTcnEsnuaJgMEsd0hAHzB4U4ypmnk_UF6rVmKR1Osv_QBWyA/viewform`
   - Uninstall Form: `https://docs.google.com/forms/d/e/1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q/viewform`
4. Confirm Polar organization settings via Aside: ensure `https://yogi-yogi.vercel.app/` (`Save`) and `harryjaewon@icloud.com` (`Save`) are saved cleanly (leaving custom-domain DNS TXT and domain-matched business email explicitly out of scope).
5. Bump `extension/manifest.json` → `2.9.0` and `landing/version.json` → `2.9.0`, run `./run-tests.sh`, `node scripts/build-extension.mjs`, and `node tests/chrome-e2e/verify-chrome.mjs` (Gates A–K) with 0 console errors and 0 Service Worker errors, and visually inspect Gate K screenshots via `read_file`.
6. Deploy minimalist `landing/` (including `index.html`, `study.html`, `version.json`, referral `?ref=` capture) to Vercel (`https://yogi-yogi.vercel.app/`), run `./package-extension.sh --all`, commit & push `main`.
7. Upload `dist/yogi-chrome-web-store.zip` (v2.9.0) and refreshed release notes/screenshots to Chrome Web Store via Aside and submit for review.
