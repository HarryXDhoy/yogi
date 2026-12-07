# Technical Specification: Yogi v2.10.0 — Pickle/Aside-Grade Efficiency & Accuracy, Weekly-Limit 429 Fix & Quiet Percent Billing UX, Frosted-Glass Minimalism & Matte-Clay Yogi Friends, Two-Tier Background Progress UI, Security Highlight & 3-Tier Plain-Language Docs, and Universal Corner Icon + Simple Live-Voice Onboarding

- **Date:** 2026-12-07
- **Source Intent:** [docs/intent/yogi-v2-10-pickle-friend-efficiency-minimal-intent.md](../intent/yogi-v2-10-pickle-friend-efficiency-minimal-intent.md)
- **Extension Target Version:** `2.10.0`
- **Live Endpoints:**
  - Web: `https://yogi-yogi.vercel.app/` (Landing), `/privacy` (Plain Privacy Essay), `/help` (Plain Help & Q&A), `/docs` (Technical & Security Docs), `/terms` (Plain Terms), `/feedback` (Redirect), `/version.json` (`2.10.0`)
  - Removed Route: `/study` (`landing/study.html` deleted; no `/try` route created)
  - Supabase Edge Functions (`zozcmydtvlqinyvevigs`): `yogi-api`, `groble-webhook`, `polar-webhook`
  - Chrome Web Store ID: `klhgppkgfeldolidgodhgfnchoakdbol`

---

## 1. Pickle/Aside-Grade Accuracy & Token Efficiency Engine

### 1.1 Verified Bottlenecks in v2.9.0
1. **Unstable prompt prefix & missing cache key (`supabase/functions/yogi-api/openai.mjs:537-545`):**
   - `buildAgentInstructions(...)` mixes dynamic teammate/character bio, active mode tweaks, and `preferredTool` directives directly into `instructions`, and never passes OpenAI's `prompt_cache_key`, breaking prompt prefix cache hits (missing 50–90% cached-input discount).
2. **Duplicate DOM payloads (`extension/content/observer.js`, `openai.mjs:484-547`):**
   - Every step sends BOTH `ariaTree` (up to 9,000 chars) AND a redundant `elements` JSON array (up to 140 objects) plus verbose synthetic `effectHint` guesses that frontier GPT models already infer from `role`, accessible name, and `href`.
3. **Unnecessary tool schemas & screenshots (`tools.mjs`, `openai.mjs:128-176, 532-534`):**
   - All 25+ tool definitions (~43 KB) are serialized on every turn regardless of mode or task phase.
   - Heavy `auto`/`high` screenshots (~2,200 tokens each) are sent even on clean DOM pages where the ARIA snapshot alone is unambiguous.
4. **No identical-error retry cap (`extension/background/anti-loop.js`, `orchestrator.js`):**
   - Repeated failures against the same blocked/unresponsive element can waste multiple turns before surfacing a clear handoff message.

### 1.2 Static Cache Prefix & `prompt_cache_key` (`supabase/functions/yogi-api/openai.mjs`, `tools.mjs`)
- **Strict Static/Dynamic Split:**
  - `instructions` contains **ONLY byte-stable static system rules** parameterized strictly by `(locale, mode, toolsetBucket)` — zero character name, zero bio, zero speech style, zero `preferredTool`, zero memory snippets, zero URL/time strings!
  - Inject all dynamic context (character name, `speechStyle`, `customBio`, user memories, `preferredTool`, `pageQuote`, compact page snapshot) inside the structured user/developer turn content **after** the cached prefix.
- **Deterministic Cache Key:**
  - Pass `prompt_cache_key: "yogi-agent-v210:${locale}:${mode}:${toolsetBucket}"` on `agent_step` Responses API calls and `prompt_cache_key: "yogi-search-v210:${locale}"` on `web_search` calls.
  - Keep tool array order strictly deterministic per `toolsetBucket` so OpenAI prefix caching stays hot across turns and across users.

### 1.3 Single Slim Interactive ARIA Snapshot (`extension/content/observer.js`, `extension/background/orchestrator.js`, `supabase/functions/yogi-api/openai.mjs`)
- **Client Snapshot Reform (`observer.js`):**
  - Emit ONE compact, deduplicated interactive ARIA snapshot (`ariaTree`) formatted as clean one-line entries with stable numeric `[id]` refs and ONLY high-signal attributes: `role`, accessible `name`, `value` (masked if sensitive), `href` (domain+path), `newTab`, `checked`, `expanded`, `disabled`, `selected`, `required`.
  - **Stop serializing the redundant 140-object `elements` array and synthetic `effectHint` guesses into the API payload** (`openai.mjs`). Retain lightweight local `elementMap` strictly client-side in `content/observer.js` + `background/orchestrator.js` so `executor.js` and `safety.js` continue resolving target refs, bounds, and consequential/sensitive element checks with zero regressions!
  - Hard cap `ariaTree` cleanly (e.g., 6,500 chars with viewport-prioritized interactive nodes first + focused scroll context) and strip decorative/invisible nodes.
- **Expected Savings:** 45–60% fewer text input tokens per browser step while improving model clarity (matching Aside's clean snapshot pattern).

### 1.4 Adaptive Vision & DOM-First Screenshot Policy (`extension/background/orchestrator.js`, `supabase/functions/yogi-api/openai.mjs`)
- **Skip screenshots (`screenshot: null`)** on turns where ALL hold:
  1. `ariaTree` has healthy interactive coverage (`interactiveCount >= 4`),
  2. Page has no active `<canvas>` / chart / image-map / modal-without-ARIA / visual-only target,
  3. User did not attach visual ambiguity or explicitly request visual inspection (`draw_annotate`, "이 화면 봐줘", etc.),
  4. Previous step did NOT fail to locate/click a control.
- When a screenshot IS needed, default to `detail: 'low'` (~480 tokens) and escalate to `detail: 'auto'` (~2,200 tokens) ONLY for `<canvas>` plotting, dense grids/seat maps, OCR-heavy pages, or click-recovery retries.

### 1.5 Dynamic Tool Subsetting, Multi-Step `batch_actions` & Tiered Model Routing (`supabase/functions/yogi-api/tools.mjs`, `openai.mjs`, `handler.mjs`)
- **Tool Subsets (`toolsetBucket`):**
  - `guide`: read/observe/highlight/annotate/ask_user/finish ONLY (omits click/type/form/file/image mutation schemas).
  - `browser_core`: core navigation, click, type, select, scroll, `batch_actions`, `extract_content`, `open_tab`, `close_tab`, `vault_fill`, `ask_user`, `finish` (omits `generate_image` / `generate_rich_file` / `draw_canvas` unless `preferredTool` or goal cues request them).
  - `browser_full`: includes `draw_canvas`, `annotate`, `generate_rich_file`, `generate_image` when signaled by goal/attachment/`preferredTool`.
- **Multi-Step Batching First:**
  - Reinforce in static instructions that multi-field forms, search + submit, and filter sequences should execute in **1 `batch_actions` call** (up to 6 atomic non-consequential actions) instead of 4–6 sequential LLM round-trips.
- **Tiered Model Routing (`openai.mjs`):**
  - Introduce `OPENAI_FAST_MODEL` (optional env var; falls back cleanly to configured `model` if unset or unpriced in `pricingSchedule`) for straightforward single-tab click/type/scroll/extract turns when no previous error occurred, no `<canvas>`/`attachments` exist, and `turboMode` is not requesting deep reasoning.
  - Escalate automatically to flagship `config.model` on: first planning turn of complex multi-step goals, recovery after any failed step, attached PDFs/images, `<canvas>` drawing, or multi-tab synthesis.
  - Pricing & exact Zero-overage settlement (`reserveCostMicro` / `actualCostMicro`) always settle against the exact model used for that turn.

### 1.6 Identical-Error 2-Retry Circuit Breaker (`extension/background/anti-loop.js`, `extension/background/orchestrator.js`)
- Track normalized `(tool, targetRefOrUrl, errorCode)` failure signatures per task.
- When the **exact same failure signature occurs 2 consecutive times** (inspired by Pickle's 2-retry rule), immediately halt further blind retries of that action, transition the task cleanly to waiting/handoff state (`needs_user_handoff` or clear failure summary), explain in plain language what blocked Yogi, and offer **`직접 하기 / Take Over`** + **`다 했어요 / I'm done`** resume!

---

## 2. Weekly-vs-Monthly 429 Fix, Quiet Percent-Only Billing UX & Onboarding Welcome Bonus

### 2.1 Root-Cause Fix for Weekly-vs-Monthly 429 Mislabeling
- **Verified Root Cause:**
  - `supabase/migrations/202612060005_yogi_v2_6_weekly_credits_topups.sql` (`yogi_reserve_step:453` vs `557-558` and `yogi_bound_step:589`): when a Pro/Max user has a small remainder left in their weekly bucket (e.g., `2,214 / 2,225 cr` = `11 cr` left), `yogi_reserve_step` passes `minHold` and clamps `reservedMicroKrw = 11_000_000` **without returning which bucket (`week` vs `month`) caused the clamp**. Then `openai.mjs:621, 677`, `handler.mjs:1585, 1742`, and `yogi_bound_step:589` all hardcode `monthly_limit` (`"이번 달 크레딧을 모두 사용했어요"`), even while showing the 7-day weekly reset date!
- **Database Migration (`supabase/migrations/202612070008_yogi_v2_10_weekly_limit_and_welcome_bonus.sql`):**
  1. Update `public.yogi_reserve_step` to ALWAYS return on paid credit-metered reservations:
     - `limitingBucket`: `'week'` if `week_avail <= month_avail` else `'month'`
     - `usagePeriod`: `'week'` or `'month'` (matching `limitingBucket`)
     - `weeklyResetsAt`: `w_week_resets`
     - `monthlyResetsAt`: `w_resets`
     - `weeklyRemainingMicroKrw`: `week_avail`
     - `monthlyRemainingMicroKrw`: `month_avail`
     - `resetsAt`: `case when week_avail <= month_avail then w_week_resets else w_resets end`
  2. Update `public.yogi_bound_step` to inspect both weekly and monthly headroom and return:
     - `reason`: `'weekly_limit'` when weekly bucket is insufficient vs `'monthly_limit'` ONLY when monthly bucket is actually exhausted (`usagePeriod`, `resetsAt`, `weeklyResetsAt`, `monthlyResetsAt`).
- **Edge Function Fix (`supabase/functions/yogi-api/openai.mjs`, `handler.mjs`):**
  - Create helper `buildCreditLimitProblem(reservation, fallbackContext)` used at all 4 throw sites (`openai.mjs:621, 677` and `handler.mjs:1585, 1742`):
    - Resolves `isWeekly = (reservation?.limitingBucket === 'week' || reservation?.usagePeriod === 'week')`.
    - Throws `429` with `code: isWeekly ? 'weekly_limit' : 'monthly_limit'`, `usagePeriod: isWeekly ? 'week' : 'month'`, `resetsAt: isWeekly ? reservation.weeklyResetsAt : reservation.monthlyResetsAt`, `quotaState: 'insufficient_credits'`, and accurate localized message (`"이번 주 사용량에 도달했어요. 추가 요금 없이 멈췄어요."` vs monthly message).
- **Client Fix (`extension/sidepanel.js`, `extension/ui/paywall.js`, `extension/i18n/ko.js`, `en.js`):**
  - Update `sidepanel.js:3389` and `openQuotaExhaustedModal` so `weekly_limit` / `usagePeriod === 'week'` NEVER renders `"이번 달 크레딧을 모두 사용했어요"`; instead it renders `"이번 주 사용량을 모두 사용했어요"` (`"You've reached this week's usage limit"`) with the exact weekly reset timestamp!

### 2.2 Quiet Pickle-Style Billing UX (Weekly `%` Only in Settings, Zero Chat Pressure, Monthly Default)
- **Side Panel Chat Header (`extension/sidepanel.html`, `sidepanel.css`, `sidepanel.js`):**
  - **Completely remove** the always-visible credit counter / plan pill (`Pro · 2,214/2,225 크레딧`, `#spPlanBtn` usage readout) and idle upgrade banners from the chat header.
  - Chat header remains ultra-clean: teammate rail toggle (auto-hidden at `<=1`), matte-clay character avatar + presence dot + character name + subtle live task status sub-line (ONLY while running), and minimal icon actions (History, New Chat, Settings).
- **Settings Usage Card (`extension/settings.html`, `settings.css`, `settings.js`, `extension/popup.js`):**
  - Display ONE calm, minimal card at the top of Settings:
    - Current plan label (`Free` / `Pro` / `Max`),
    - **Weekly usage percentage ONLY** (`40% 사용` / `40% used` — calculated cleanly as `Math.min(100, Math.round((weeklyUsed / weeklyLimit) * 100))`, or task count `%` for free tier),
    - Single slim progress bar + exact reset timestamp (`다음 초기화: 월요일 오전 4:00` / `Resets Mon 4:00 AM`),
    - One quiet **`업그레이드 / Upgrade`** button (hidden or changed to `플랜 관리 / Manage plan` for Max).
  - **Monthly usage UI (`#monthlyUsageRow`, `monthlyCreditsLabel`, monthly bar/tooltip) MUST be 100% absent** across Settings, Side Panel, and Popup (server-side monthly ledger settlement stays intact).
- **Show Full Options ONLY on Explicit Trigger (`extension/ui/paywall.js`, `settings.js`, `sidepanel.js`):**
  - Full plan cards (Pro/Max) and 1-time extra credit packs appear **ONLY when**:
    1. User explicitly clicks **`업그레이드 / Upgrade`** (or plan management in Settings), OR
    2. User reaches **100% of their usage limit** (`429` `weekly_limit` / `monthly_limit` / `free_limit_reached`), rendering a calm Pickle-style limit card/modal (`"이번 주 사용량을 모두 사용했어요 · 다음 초기화: ..."` + optional `"기다리지 않고 이어쓰기"` packs/upgrade).
  - **Monthly Default Guaranteed Everywhere:** `paywall.js`, `settings.html/js`, and `landing/index.html` ALWAYS default to Monthly (`interval = 1`, `₩9,900/월` · `₩19,900/월` / `\$7.99/mo` · `\$15.99/mo`).

### 2.3 One-Time Onboarding Welcome Bonus Credit (`202612070008` migration, `handler.mjs`, `extension/background/api.js`)
- **No separate paid Reset-Ticket currency.**
- **Schema & RPC (`supabase/migrations/202612070008_yogi_v2_10_weekly_limit_and_welcome_bonus.sql`):**
  - Table `yogi.onboarding_bonuses`:
    - `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
    - `credits_micro_krw bigint NOT NULL CHECK (credits_micro_krw > 0)`
    - `granted_at timestamptz NOT NULL DEFAULT now()`
  - RPC `public.yogi_claim_onboarding_bonus(p_user_id uuid)`:
    - Atomically inserts `(p_user_id, 300000000)` (`300 credits` rollover extra credit) with `ON CONFLICT (user_id) DO NOTHING`.
    - Only if newly inserted, adds `300_000_000` to `extra_credits_micro_krw` via the existing rollover extra-credit balance ledger and returns `{ granted: true, bonusCredits: 300 }`; otherwise returns `{ granted: false, bonusCredits: 0, alreadyClaimed: true }`.
- **API Endpoint (`supabase/functions/yogi-api/handler.mjs`):**
  - `POST /v1/onboarding/bonus` (authenticated) → invokes `yogi_claim_onboarding_bonus` and returns `{ ok: true, granted, bonusCredits }`.

---

## 3. Pickle + ChatGPT Frosted-Glass Minimalism, Monochrome Logo, Matte-Clay Yogi Friends & iMessage Companion UX

### 3.1 Pure-White Canvas + Selective Frosted Glass (`extension/ui/tokens.css`, `components.css`, `sidepanel.css`, `settings.css`, `landing/index.html`)
- **Base Surface:** Crisp `#FFFFFF` (Light) / `#111113` (Dark) for main conversation feeds, settings forms, and reading columns — zero muddy tinting or stacked gray boxes.
- **Selective Frosted Glass Token (`--yogi-glass-bg`, `--yogi-glass-blur`, `--yogi-glass-border`):**
  - Light: `background: rgba(255, 255, 255, 0.78); backdrop-filter: blur(18px) saturate(165%); border: 1px solid rgba(15, 23, 42, 0.08); box-shadow: 0 8px 28px rgba(15, 23, 42, 0.06);`
  - Dark: `background: rgba(24, 24, 28, 0.78); backdrop-filter: blur(18px) saturate(165%); border: 1px solid rgba(255, 255, 255, 0.10); box-shadow: 0 8px 28px rgba(0, 0, 0, 0.35);`
  - **Applied ONLY to floating chrome:**
    1. Landing sticky top navigation bar (scrolling characters/content blur softly behind it),
    2. Extension Side Panel sticky top header, floating pill composer, `+` menu popover, minimized voice-call pill, and slide-out History/Teammate drawer.
  - Never apply heavy glass effects to static message bubbles or form rows.

### 3.2 Ultra-Minimal Monochrome Yogi Logo (`extension/icons/*`, `landing/assets/*`)
- Create an original ultra-minimal monochrome geometric **Yogi symbol** (clean thick rounded outline cursor-smile / soft rounded mark in pure `#111113` on white, inverted `#FFFFFF` on dark — inspired by Pickle's minimal single-stroke curved pill symbol, 100% original Yogi geometry) paired with clean geometric wordmark `Yogi`.
- Export crisp icons at `16×16`, `32×32`, `48×48`, `128×128` (`extension/icons/icon-*.png`) plus SVG/PNG (`landing/assets/logo.svg`, `landing/assets/logo.png`).

### 3.3 Matte Soft-Clay 3D Texture on Existing 6 Shapes + Default Names (`extension/content/pet-renderer.js`, `extension/background/teammates.js`, `extension/ui/character-studio.js`)
- **Keep Existing 6 Shapes Intact:** `cursor`, `orb`, `clover`, `bean`, `squircle`, `dome`.
- **Matte Soft-Clay 3D Surface Upgrade (`pet-renderer.js`):**
  - Replace glossy/flat fills with velvety matte soft-clay SVG/Canvas shading:
    - Base body gradient: warm diffused top-left highlight (+12% lightness, soft matte falloff — NO sharp glossy oval glare!) blending into rich midtone and deep velvety inner ambient-occlusion edge (-18% lightness) + subtle bottom rim bounce.
    - Subtle tactile micro-grain / matte inner shadow (`feDropShadow` / soft inner bevel) so every color looks like a smooth sculpted soft-clay toy (like Pickle's `pieup` clay material).
    - **Eyes:** Deep matte-black vertical ovals (`#111113`) with one crisp circular top-right white catchlight (and smooth mouse/gaze tracking preserved).
- **Default Names per Shape (100% User-Editable Anytime):**
  - Export `DEFAULT_SHAPE_NAMES` in `pet-renderer.js` & `teammates.js`:
    | Shape ID | Korean Default Name | English Default Name |
    | --- | --- | --- |
    | `cursor` | **요기** | `Yogi` |
    | `orb` | **여기** | `Yeogi` |
    | `clover` | **거기** | `Geogi` |
    | `bean` | **저기** | `Jeogi` |
    | `squircle` | **조기** | `Jogi` |
    | `dome` | **어디** | `Eodi` |
  - When a user switches shape in Character Studio / Teammates and hasn't typed a custom override name (or their current name matches another shape's default), automatically preview/apply that shape's default name while ALWAYS keeping the text input editable to any custom name (1–20 chars)!

### 3.4 Friendly Companion Chat, iMessage Bubbles, Speech Style (`존댓말/반말`), Continuous Voice & Editable Memory
- **iMessage-Style Chat Bubbles (`extension/sidepanel.css`, `sidepanel.js`, `settings.html/js`):**
  - User bubbles: right-aligned pill-rounded bubbles (`border-radius: 20px 20px 6px 20px`) with subtle selected bubble color (`Default` soft tint, `Black`, `Cream`, `Lavender`, `Teal` — persisted in `chrome.storage.sync.chatBubbleColor`).
  - Assistant bubbles: left-aligned soft neutral fill (`#F2F2F7` light / `#232327` dark, `border-radius: 20px 20px 20px 6px`), clean generous line-height, centered compact timestamps between message clusters, subtle green inline confirmation ticks (`✓ 승인했어요`).
- **Speech Style Toggle (`존댓말 / 반말`, `extension/settings.html/js`, `character-studio.js`, `openai.mjs`):**
  - Add clean `말투 / Speech style` control (`polite`: 존댓말 default vs `casual`: 반말) with a live 2-bubble preview (`"필요한 거 있으면 편하게 말해줘!"` vs `"필요한 게 있으시면 편하게 말씀해 주세요!"`).
  - Also recognize explicit in-chat requests ("반말로 말해줘" / "존댓말로 해줘") and sync `speechStyle` cleanly into dynamic prompt context!
- **Continuous Text + Live Voice Thread (`sidepanel.html/css/js`, `offscreen/voice-core.js`):**
  - When `#spInput` is empty, the right primary composer button displays the **Live Voice Call icon**; as soon as text is typed (or file attached), it morphs smoothly into the **Send arrow** (keeping the secondary mic button accessible).
  - During an active Live Voice call, show a floating frosted-glass **Call Banner Card** at the top of the Side Panel (character clay avatar + waveform + elapsed time + Mute / Minimize / End) so the user can collapse it and keep chatting or viewing live browser cards in the same thread! Voice transcripts append directly into the same conversation history (raw audio is never stored).
- **Inspectable & Editable Memory (`extension/background/site-memory.js`, `extension/settings.html/js`):**
  - Add a clean **`기억 / Memory`** section in Settings listing saved preferences/site notes with 1-click inline Edit and Delete (plus `"모두 지우기 / Clear all"`).
- **Warm AI Friend Copy Overhaul (`extension/i18n/ko.js`, `extension/i18n/en.js`):**
  - Rewrite stiff tool/system copy into warm, plain everyday friend language across Side Panel, Settings, Welcome, Guide, and empty states.

---

## 4. Two-Tier Background Progress UI & Tab-Group Refinement

### 4.1 Automatic Tool-Based Classification (`extension/background/orchestrator.js`)
- Maintain `state.activityKind` (`'read' | 'browser'`) and structured `state.traceSteps[]` (`{ id, ts, kind, label, detail, url?, domain?, status }`) on every task:
  - **Starts as `'read'`** for `web_search`, `extract_content`, `find_in_page`, attachment reading, and pure conversation/Q&A.
  - **Transitions deterministically to `'browser'`** the instant any browser-mutating or active-navigation tool runs (`click`, `type`, `navigate`, `open_tab`, `fill_form`, `select`, `press_key`, `scroll`, `batch_actions`, `draw_canvas`, `annotate`, `vault_fill`, `close_tab`).
- **Tab Group Rule Refinement (`orchestrator.js`):**
  - **Tier A (`'read'`)**: Do NOT call `syncYogiTabGroup(...)` if Yogi is only reading/searching without opening or mutating browser tabs!
  - **Tier B (`'browser'`)**: Keep v2.9.0's clean Aside-style auto-colored Chrome Tab Group (`syncYogiTabGroup`) during active tab work, and preserve `cleanupFinishedTaskTabs` closing temporary Yogi tabs and ungrouping all remaining tabs on completion.

### 4.2 Tier A UI — Single-Line Expandable Disclosure (`extension/sidepanel.js`, `sidepanel.css`)
- Directly beneath the user's message bubble, render a minimal single-line muted disclosure button:
  - Example: `Baze 학생 무료 토큰 만료일 확인 중  18s  >` / `Searching details  18s  >`
- Live 1-second timer runs while active and freezes cleanly (`18s`) on completion.
- Clicking anywhere on the row smoothly expands/collapses the detailed step log (search queries, domains read, extracted snippets, elapsed time per step).

### 4.3 Tier B UI — Pickle-Style Live Browser Card (`extension/sidepanel.js`, `sidepanel.css`, `extension/background/orchestrator.js`)
- When `activityKind === 'browser'`, render a clean rounded inline card modeled after Pickle's browser card:
  - Header row: small character clay avatar + **`{캐릭터 이름}의 브라우저`** + live status (`자리 고르는 중 · 0:24`) + compact **`자세히 >`** toggle.
  - Preview area: live cropped viewport thumbnail (captured via throttled `captureVisibleTab` ONLY when no Vault secret is exposed!) + clean domain pill.
  - Action row: solid primary pill **`탭 열기 / Open Tab`** (focuses active task tab) + subtle **`직접 하기 / Take Over`** button (pauses Yogi so the user can interact directly).
  - **User Handoff State (CAPTCHA, passkey, bank approval, manual login, 2-retry circuit breaker):**
    - Card highlights cleanly: `"직접 진행이 필요한 단계예요"` + **`탭 열기`** + **`다 했어요 / I'm done`** button (resumes Yogi from the updated page state!).
  - Clicking **`자세히 >`** expands the full step-by-step action log (`열기 → 입력 → 클릭`).

---

## 5. Security Guardrails, Local Access Log, Secret-Safe Screenshots & 3-Tier Plain-Language Docs

### 5.1 Secret-Safe Screenshots & DOM/Output Masking (`extension/background/vault.js`, `extension/content/observer.js`, `extension/background/orchestrator.js`)
- **Refuse Screenshots While Secret Exposed:**
  - Before any `captureVisibleTab` screenshot (both for LLM observation AND for Tier B browser card thumbnails), check:
    1. Whether a Vault fill is currently in flight on that tab, OR
    2. Whether any visible `input[type="text"]` / revealed password field contains a value matching a freshly filled Vault secret on that tab (`secretExposedOnTab`).
  - If exposed, **refuse screenshot capture completely** (`screenshot = null`, log `'screenshot_blocked_secret_exposed'`).
- **Zero Secret Leakage to OpenAI:**
  - Scrub/redact any Vault secret value from `ariaTree`, `extract_content`, tool return strings, and error messages before returning to `orchestrator.js` or sending to `yogi-api`.
  - Enforce strict eTLD+1 domain / subdomain match before decrypting any Vault credential (`vault.js`).

### 5.2 Local Access Log (`사용 기록`) & Auto-Lock Controls (`extension/background/vault.js`, `extension/settings.html`, `settings.js`)
- **Before-Action Local Audit Log (`yogiAccessLog` in `chrome.storage.local`):**
  - Write a structured log entry **before** executing any Vault autofill, consequential form submit/send, or delete action (if logging fails, abort Vault autofill!).
  - Schema: `{ id, ts, category: 'read' | 'fill_send' | 'delete', domain, label, rawAction, tabUrl }` (rolling 365-day retention, capped cleanly at 2,000 entries).
- **Settings → `보안 및 사용 기록 / Security & Activity` Screen:**
  - Top **7-day summary strip**: `읽음 (N)` · `입력·전송 (N)` · `삭제 (N)`.
  - Day-grouped timeline (`오늘`, `어제`, 날짜별) showing domain, plain action label, and exact timestamp; clicking a row reveals exact raw tool/target detail.
  - **Vault Access Controls:**
    - **`금고 접근 유지 기간 / Keep Vault unlocked for`**: `1일`, `7일`, `14일`, `30일` (default `7일` — resets whenever Yogi is opened; expires automatically if idle).
    - **`지금 금고 잠그기 / Turn off Vault access`**: 1-tap instant lock toggle (blocks all Vault autofills until user turns access back on).

### 5.3 Checkout & Irreversible Action Price-Increase Re-Confirmation (`extension/background/safety.js`, `extension/background/orchestrator.js`, `extension/sidepanel.js`)
- When Yogi proposes an irreversible purchase, booking, or paid checkout, capture structured approval metadata (`{ summary, items, totalAmount, currency, dateTime }`) in the inline **Approval Card** (`승인 / Approve` · `거절 / Decline`).
- Before clicking final checkout/pay after prior approval, inspect visible checkout totals in the current ARIA snapshot:
  - If the detected price **increased by any amount** (e.g., added delivery fee, tax, or tip) or the item/time changed, **force a fresh re-confirmation card** highlighting the exact difference (`예정 ₩25,000 → 최종 ₩31,000 (+₩6,000) · 진행할까요?`).
- If a page disconnects or errors mid-payment, prohibit automatic payment retry until Yogi checks order/confirmation history first.

### 5.4 Landing Overhaul, Removal of `/study`, 3-Tier Plain-Language Web Pages & 2-Line CWS Description
- **Delete `/study` Completely & Do Not Create `/try`:**
  - Delete `landing/study.html`.
  - Remove the `/study` rewrite from `landing/vercel.json`.
  - Remove every link, button, welcome redirect, and copy mention of `/study` across `landing/`, `extension/`, and `docs/chrome-web-store.md`.
- **Tier 1 — Main Landing (`landing/index.html`, `landing/english.js`, `landing/language.js`):**
  - Pure white Pickle editorial minimalism + **frosted-glass sticky nav** (`Yogi` monochrome symbol + wordmark + `보안 / Privacy` + `도움말 / Help` + `가격 / Pricing` + `시작하기 / Add to Chrome` + KO/EN & theme switch).
  - **Hero:** Warm everyday AI friend headline (`"내 크롬에 사는 AI 친구, 요기"` / `"Your personal AI friend in Chrome"`), 1 easy subtitle, primary CTA, clean showcase with matte-clay Yogi friends (`요기·여기·거기·저기·조기·어디`).
  - **Everyday Relatable Showcase:** Ordinary Chrome tasks everyone immediately gets (검색·비교, 예약·폼 채우기, 긴 글/문서 요약, 라이브 음성으로 대화하며 안내받기 — zero student-only lock-in).
  - **Dedicated Security Highlight Section (Pickle-Inspired, Real Yogi Guarantees):**
    - Plain-language headline (`"내 정보는 내가 지킵니다"` / `"Built so your data stays yours"`),
    - 4 crisp easy promises (zero jargon):
      1. **비밀번호는 내 컴퓨터에만** (기기 안 로컬 암호화, 서버·AI에 절대 미전달)
      2. **입력 중엔 화면 캡처 차단** (비밀번호가 보일 땐 스크린샷 자동 차단)
      3. **언제 어디서 썼는지 직접 확인** (로컬 사용 기록 + 자동 잠금 설정)
      4. **결제·삭제 전엔 꼭 먼저 확인** (금액이 조금만 올라도 다시 물어봄)
    - Links to `/privacy` ("쉽게 알아보기") and `/docs` ("기술 문서 보기").
  - **Pricing Section:** Monthly default (`₩9,900/월`, `₩19,900/월` / `\$7.99/mo`, `\$15.99/mo`) with clean Annual switch + honest `"자동 초과 요금 없음"` promise.
  - **Minimal Footer:** Mouse-tracking matte-clay Yogi friends + `/help`, `/privacy`, `/docs`, `/terms`, `/feedback`.
- **Tier 2 — Plain-Language User Docs (`landing/privacy.html`, `landing/help.html`, `landing/terms.html`):**
  - Written in 100% everyday Korean & English (zero technical jargon).
  - **`/privacy.html`:** Modeled on `pickle.com/how-your-pickle-protects-your-privacy` & `/privacy`:
    - Top **"한눈에 보기 / The short version"** 6-bullet summary,
    - Plain narrative of what stays in Chrome vs what goes to OpenAI/Supabase,
    - **"내 정보는 누가 볼 수 있나요?" 4자 표** (`요기 AI / AI 제공사 OpenAI / 요기 팀 / 다른 사람`),
    - Plain explanation of **프롬프트 인젝션** ("웹페이지에 적힌 글은 내 허락이 아니에요"),
    - Transparent provider list (`OpenAI`, `Supabase`, `Vercel`, `Groble`, `Polar`),
    - Link to `/docs` for technical readers.
  - **`/help.html`:** Clean searchable/categorized plain-language Q&A (시작하기, 채팅과 음성, 브라우저 작업, 사용량과 요금제, 보안과 금고).
  - **`/terms.html`:** Plain-language Terms of Service with top **"한눈에 보기 / In brief"** 6-bullet summary.
- **Tier 3 — Technical Documentation (`landing/docs.html`):**
  - Clean, structured technical specification for developers and security reviewers: WebCrypto AES-GCM 256-bit key storage (IndexedDB), domain-scoped Vault autofill, screenshot-refusal & DOM secret scrubbing rules, local Access Log schema, Chrome permission map (`host_permissions`, `debugger`, `tabGroups`, `offscreen`), OpenAI Responses API & Supabase zero-overage data flow.
- **Vercel Routing (`landing/vercel.json`):**
  - Keep `cleanUrls: true` so `/`, `/privacy`, `/help`, `/docs`, `/terms` resolve cleanly; keep `/feedback` redirect; remove `/study` rewrite.
- **Chrome Web Store Listing (`docs/chrome-web-store.md`, `extension/_locales/ko/messages.json`, `extension/_locales/en/messages.json`):**
  - **Strictly 2-line plain text** with ZERO Markdown (`**`, `` ` ``, bullets):
    - **KO (2 lines):**
      ```
      크롬에서 함께 대화하고 웹 작업까지 도와주는 나만의 AI 친구, 요기.
      말로 부탁하면 대신 클릭·입력·정리해 주고, 중요한 결제나 전송 전엔 꼭 먼저 물어봐요.
      ```
    - **EN (2 lines):**
      ```
      Yogi is your personal AI friend in Chrome that chats with you and gets things done on any website.
      Just ask by text or voice to click, type, and summarize—Yogi always asks first before payments or sending anything.
      ```
  - Update `docs/chrome-web-store.md` permission justifications for default `https://*/*` + `http://*/*` host permissions and remove all `/study` references.

---

## 6. Universal Website Corner Icon (No New Tab Override), Simple Live-Voice Onboarding/Guide, Light Sound Effects & Guide Confetti

### 6.1 Default `host_permissions` Without Overriding Chrome New Tab (`extension/manifest.json`, `extension/background/index.js`, `extension/content/corner-launcher.js`)
- Update `extension/manifest.json`:
  - Bump `"version": "2.10.0"`.
  - Move `"https://*/*"` and `"http://*/*"` into `"host_permissions"` alongside the existing API hosts (removing `"optional_host_permissions"`).
  - **DO NOT add `chrome_url_overrides`** — Chrome's built-in New Tab (`chrome://newtab`) remains 100% untouched.
- Update `syncCornerLauncherRegistration()` in `extension/background/index.js`:
  - On install, startup, and active tab navigation (`tabs.onUpdated` / `webNavigation.onCompleted`), ensure `['ui/theme-sync.js', 'content/pet-renderer.js', 'content/corner-launcher.js', 'content/selection-quote.js']` are registered and injected into every open `http://` and `https://` tab (cleanly ignoring restricted `chrome://`, `edge://`, `about:`, and Chrome Web Store URLs) with idempotent `__yogiCornerLauncherMounted` guard.
  - Result: 100% of normal websites show the matte-clay Yogi corner icon immediately upon install with zero extra permission prompt.

### 6.2 Ultra-Simple Live Onboarding & Interactive Guide (`extension/welcome.html/css/js`, `extension/content/first-use-guide.js`, `extension/sidepanel.js`, `extension/background/index.js`)
- **Delete all `/study` redirects and multi-page synthetic onboarding hurdles.**
- **3-Step Live Interactive Onboarding Flow (`firstUseGuideState` in `chrome.storage.sync`):**
  1. **Step 1 — 요기 열기 (`open_yogi`):** Immediately after install, welcome screen / on-page pointer invites the user to click the matte-clay corner icon (or toolbar button) to open the Side Panel. Advances automatically when Side Panel connects!
  2. **Step 2 — Google 로그인 (`sign_in`):** Clean 1-click Google sign-in card inside the Side Panel (skipped automatically if already signed in).
  3. **Step 3 — 아무 일이나 한 번 시켜보기 (`first_task`):** Friendly inline prompt inside the Side Panel: *"이제 채팅이나 음성으로 아무 일이나 한 번 부탁해 보세요!"*
     - Shows 3 lightweight 1-tap starter chips (e.g., `"이 페이지 3줄로 정리해 줘"`, `"오늘 서울 날씨 알려줘"`, `"여기서 검색창 위치 짚어줘"`) PLUS a clear highlighted **Live Voice button** so the user can experience live voice conversation right during onboarding (works seamlessly in BOTH Auto mode and Guide-Only mode!).
  4. **Step 4 — 완료 (`complete`):** The moment that first task finishes (chat OR live voice OR guide-only):
     - Fire **Confetti** (`extension/content/confetti.js` in the active tab AND/OR Side Panel celebration overlay),
     - Play **light celebratory sound chime** (`sound-effects.js`),
     - Call `POST /v1/onboarding/bonus` to credit the 1-time welcome bonus (`+300 cr`) and show a warm 1-line toast (`"첫 작업 완료! 환영 보너스를 드렸어요 🎉"`),
     - Mark `firstUseGuideDone = true`.
- **Guide-Only Mode Live Voice Guarantee:** Ensure the Live Voice trigger and offscreen WebRTC session work identically when mode is `'guide'` (Guide-Only) as well as `'auto'`, both during the guide and afterward.

### 6.3 Simple Light Tactile Sound Effects (`extension/ui/sound-effects.js`, `extension/content/confetti.js`, `extension/content/first-use-guide.js`, `extension/welcome.js`, `extension/settings.html/js`)
- Build `extension/ui/sound-effects.js` using pure Web Audio API (`AudioContext`, soft triangle/sine oscillators with gentle exponential decay, low volume `<= 0.16`, safe autoplay catch):
  - `playGuideStep()` — ultra-light soft woody/marimba tap (`~60ms`)
  - `playOnboardingVoice()` — gentle airy 2-note rising chime (`~180ms`)
  - `playConfettiCelebrate()` — light sparkling 3-note major chord (`~340ms`) synced to Confetti launch
- **Strict Scope Enforcement:**
  - Sound effects fire **ONLY** on: (1) Confetti (task completion + guide completion), (2) Onboarding transitions, (3) First-Use Guide transitions.
  - Zero sounds on ordinary clicks, chat typing, background polling, or errors.
- **Mute Setting (`chrome.storage.sync.soundEffectsEnabled`, default `true`):**
  - Clean toggle in Settings (`효과음 / Sound effects`); when `false`, every sound helper returns immediately as a no-op.

---

## 7. Verification, Testing & Release Plan

### 7.1 Automated Unit & Backend Tests
- **New Unit Suite (`tests/unit/v210-pickle-friend-efficiency-minimal.test.mjs`):**
  1. Prompt cache static prefix purity + deterministic `prompt_cache_key` across turns.
  2. Slim ARIA snapshot omits redundant `elements`/`effectHint` payload bloat while keeping `href`/state attrs and client-side `safety.js` accuracy.
  3. Adaptive vision skips screenshots on clean DOM turns and blocks screenshots completely whenever a Vault secret is exposed.
  4. 2-retry identical-error circuit breaker halts repeated failures cleanly.
  5. Weekly-vs-monthly 429 classification returns `'weekly_limit'` + weekly `resetsAt` when weekly bucket is the bottleneck (never `'monthly_limit'`).
  6. Quiet billing UI: Side Panel has zero header credit counter; Settings shows weekly `%` only and zero monthly usage; full pricing options hidden until Upgrade click or 100% limit; Monthly price default everywhere.
  7. Matte-clay character defaults (`cursor→요기`, `orb→여기`, `clover→거기`, `bean→저기`, `squircle→조기`, `dome→어디`) + custom renaming preserved; speech style (`존댓말/반말`) and iMessage bubble color persisted.
  8. Two-tier progress classification (`'read'` single-line expandable without creating Tab Group vs `'browser'` live browser card with Tab Group & auto-cleanup).
  9. Local Access Log records before Vault autofill, aggregates 7-day Read/Fill·Send/Delete counts, honors auto-lock expiry & instant lock toggle; checkout price-increase forces re-confirmation card.
  10. Manifest `host_permissions` includes `https://*/*` and `http://*/*` with ZERO `chrome_url_overrides`; `landing/study.html` deleted and `/study` absent from `landing/vercel.json`; `/privacy`, `/help`, `/docs`, `/terms` exist with 6-line summaries; CWS description is strictly 2 plain-text lines with zero Markdown (`**` / `` ` ``).
  11. Sound effects trigger ONLY on Confetti/Onboarding/Guide and obey `soundEffectsEnabled === false`.
- **Supabase Backend Tests (`supabase/tests/backend.test.mjs`):**
  - Verify `yogi_reserve_step` + `yogi_bound_step` weekly clamp returns `weekly_limit` + weekly `resetsAt`, while genuine monthly exhaustion returns `monthly_limit`.
  - Verify `yogi_claim_onboarding_bonus` grants `300 credits` once and is strictly idempotent on repeated calls.
- **Full Regression Suite:** `./run-tests.sh` passes 100% with 0 failures.

### 7.2 Real Chrome E2E Verification (`tests/chrome-e2e/verify-chrome.mjs`)
- Extend real Chrome E2E gates to verify and visually inspect screenshots (`read_file`) of:
  1. Matte-clay corner icon appearing automatically on normal `https://` pages without extra permission prompt (and Chrome New Tab untouched).
  2. Pure-white + Frosted Glass Side Panel: iMessage bubbles, zero header credit counter, empty-input Live Voice call button, `존댓말/반말` switch, Tier A single-line expandable progress (`>`) vs Tier B live browser card.
  3. Settings: quiet weekly `%` card (zero monthly usage), Security & Access Log timeline, Memory editor, Sound effects toggle.
  4. Simple 3-step live guide ending with Confetti + celebratory sound + welcome bonus call.
  5. Redesigned Landing (`/`), Security highlight, `/privacy`, `/help`, `/docs`, `/terms` in Light & Dark and KO/EN, plus confirming `/study` returns 404.

### 7.3 Packaging & Deployment Targets
1. Push Supabase migration `202612070008_yogi_v2_10_weekly_limit_and_welcome_bonus.sql`, set `YOGI_LATEST_EXTENSION_VERSION=2.10.0`, deploy `yogi-api` (`--no-verify-jwt`).
2. Deploy `landing/` to Vercel (`https://yogi-yogi.vercel.app/`, `/version.json` → `2.10.0`, `/privacy`, `/help`, `/docs`, `/terms`, `/study` removed).
3. Build release zips via `./package-extension.sh --all` (`extension.zip`, `dist/yogi-chrome-web-store.zip`, `dist/yogi-release.zip`).
4. Update Chrome Web Store (`klhgppkgfeldolidgodhgfnchoakdbol`) listing with the clean **2-line plain-text description** (KO & EN), updated `host_permissions` justification, and upload `v2.10.0` package.
