# Specification: Yogi v2.1 Harness Upgrade, v1 Subscriber Recovery & Store Publish

- **Status:** Draft v1 (pending user review)
- **Date:** 2026-12-05
- **Source Intent:** [docs/intent/yogi-v2-harness-and-recovery.md](../intent/yogi-v2-harness-and-recovery.md)
- **Target Version:** `2.1.0`
- **Baseline:** `origin/main` @ `8bdaf8b` (v2.0.0)

---

## 1. Existing v1 Subscriber & Usage Recovery

### 1.1 Root Cause
During the v2.0.0 clean-slate migration (`202612050001_yogi_v2_clean_schema.sql`), `yogi_private` was dropped and replaced by the clean `yogi` schema. While `auth.users` (all Google accounts and emails) remained 100% intact, active v1 subscriptions (Groble products `f4T5ge` Monthly 4,900 KRW, `px5G39` Annual 53,900 KRW, and legacy `UiUmxn`) were cleared from Postgres, causing existing Pro subscribers to see Free (`10/month`) in v2.

### 1.2 Zero-Loss Recovery Design
1. **Source of Truth Audit (Groble Seller Dashboard + Webhook Logs):**
   - Inspect active Groble subscriptions & recent `subscription_payment.completed` webhook deliveries via the user's signed-in Aside browser session on `groble.im`.
   - Extract for every active subscriber: `buyerEmail`, `sellerReference` (UUID if present), `merchantUid`, `productId` (`f4T5ge`, `px5G39`, or `UiUmxn`), `billingCycleMonths` (`1` or `12`), `paidAmountKrw`, `activatedAt`, and `nextBillingDate`.
2. **Idempotent Recovery Migration & RPC (`supabase/migrations/202612050002_yogi_v2_1_recovery_and_concurrency.sql`):**
   - Add `public.yogi_restore_v1_subscription(...)` (`SECURITY DEFINER`, `service_role` only):
     - Matches subscriber to `auth.users` by verified Google `email` (case-insensitive) or explicit `user_id`.
     - Upserts `yogi.billing_orders` preserving the **exact original Groble `sellerReference` UUID** (or generating a deterministic mapped ref if missing) and original `product_id` (`f4T5ge` / `px5G39` / `UiUmxn`), `price_krw`, `monthly_budget_krw` (`4500`), and `billing_months`.
     - Records an idempotent `yogi.billing_events` row (`event_id = 'v1_restore_' || merchant_uid`) and activates `yogi.entitlements` with `plan = 'pro'`, `period_starts_at = activatedAt`, `period_ends_at = nextBillingDate`.
     - **Subscriber-friendly usage policy:** Grants full remaining `4,500 KRW` monthly AI budget for the current active billing window (or restores exact known usage if supplied), so no v1 subscriber loses paid allowance during migration.
   - **Legacy Product & Renewal Continuity:**
     - Because `yogi.billing_orders` stores the original `sellerReference` and `product_id`, every future Groble monthly/annual renewal, cancellation, or refund webhook (`f4T5ge`, `px5G39`, `UiUmxn`) matches seamlessly with zero HTTP 400 errors.
     - Also extend `groble-webhook` to accept `UiUmxn` via `yogi_known_product` and add a safe fallback lookup by `merchant_uid` / buyer `sellerReference`.
3. **Reusable Operator Script (`scripts/restore_v1_subscribers.mjs`):**
   - Reads a local gitignored JSON snapshot of Groble active orders, invokes `yogi_restore_v1_subscription` via Supabase service-role RPC, and prints an anonymized restoration summary (zero emails or secrets committed to git).

---

## 2. Universal Chrome Surface: Side Panel + Always-On Corner Launcher

### 2.1 Eliminating `"The extensions gallery cannot be scripted."` Forever
Chrome forbids `chrome.scripting.executeScript` on `chrome://newtab`, `chrome://settings`, `chrome://extensions`, `https://chromewebstore.google.com/*`, and PDF viewers.

- **Solution: First-Class Chrome `sidePanel` API (`extension/sidepanel.html`):**
  - Add `"sidePanel"` to `manifest.json` `permissions` and `"side_panel": { "default_path": "sidepanel.html" }`.
  - Clicking the toolbar icon (or `Alt+Shift+Y`) opens Yogi's **Grok-Bot Side Panel** cleanly on **EVERY tab in Chrome**, including New Tab, Chrome Web Store, and internal pages — zero script errors ever.
  - From any restricted page (e.g., New Tab or Chrome Web Store), the user can immediately type or speak any request (e.g., *"유튜브에서 고래 다큐 찾아줘"*, *"네이버에서 서울-도쿄 항공권 검색해줘"*). The orchestrator sees the active tab is non-scriptable (`isRestrictedUrl(url)`), runs `web_search` or calls `navigate` / `open_tab` to a real web destination, and takes over smoothly on the new page!
- **Always-On Corner Yogi Pill on Normal Websites (`extension/content/corner-launcher.js`):**
  - When site access is granted (default prompted gently in Welcome Step 3 and 1-click toggleable in Settings), register a lightweight persistent content script (`chrome.scripting.registerContentScripts`) across `https://*/*` and `http://*/*`.
  - Renders a compact, ultra-clean frosted monochrome pill with Yogi's purple cursor avatar in the bottom-right corner (`bottom: 20px; right: 20px;`).
  - Clicking the corner pill opens Yogi immediately (either expanding the on-page companion or opening the Side Panel) with zero toolbar hunting; users can collapse, drag vertically, or toggle visibility per-site/globally in Settings.

---

## 3. True Claude/GPT/Grok-Bot-Grade Browser Harness ("Smart Eyes, Rich Tools, Unbreakable Hands, Zero Loops")

### 3.1 Upgrade Priority: Quality & Accuracy First (No Dumb Repeats)
Per confirmed intent: spending slightly more tokens per step to finish accurately in 3–5 smart steps is strictly better (and cheaper overall!) than spending 12 dumb, blind steps repeating the same broken click.

### 3.2 Accurate Eyes (`content/observer.js` v2.1 + Set-of-Marks Vision)
1. **Deep Grounded DOM/ARIA Snapshot:**
   - Traverses **main document + open Shadow DOM roots + same-origin `<iframe>` documents** (refs prefixed `e1..e140` and `f1e1..` for frames).
   - **Action-Preview Metadata (know what clicking will do BEFORE clicking):**
     - `href`: normalized destination host + path (e.g., `/search?q=...`, `external:youtube.com/watch`) so the model distinguishes real result links from nav/ad/login links before clicking!
     - `formAction` / `isSubmit`: identifies form submit buttons vs cancel/reset controls.
     - `controls` / `haspopup` / `expanded` / `selected` / `checked` / `disabled`: exposes dropdown, tab, accordion, and toggle state.
     - `section`: nearest heading (`h1`–`h3`), landmark (`nav`, `main`, `aside`, `dialog`), or table header context so duplicate `"선택"` / `"보기"` / `"Edit"` buttons are unambiguously differentiated!
     - `value`: included ONLY for non-sensitive inputs (search queries, filters, titles) so the model never re-types into a box that already has the right text; passwords, OTP, and card fields remain strictly masked (`sensitive: true`, value omitted).
2. **Adaptive Set-of-Marks (SoM) Visual Grounding (`content/som-overlay.js`):**
   - **When captured:** Automatically on **Step 1 of every task**, after **every URL navigation / tab switch**, whenever a **modal/canvas/complex UI** is detected, and on **any recovery step**.
   - **How it works:** Temporarily renders ultra-crisp, high-contrast numbered pill badges (`1`, `2`, `3`...) onto each observed interactive element inside the Shadow DOM overlay, captures a bounded viewport JPEG (`chrome.tabs.captureVisibleTab`), and removes the badges in `< 80ms` (invisible flicker to the user).
   - **Resolution tiering:** Default `detail: 'low'` / `'auto'` (fast + cost-aware within the 4,500 KRW budget); automatically escalates to `detail: 'high'` on recovery steps, dense data tables, or canvas/map UIs.

### 3.3 Full Agent Tool Suite (`supabase/functions/yogi-api/tools.mjs` v2.1 — 100% OpenAI API)
Replace the bare 12-tool set with a complete, Claude/ChatGPT-extension-grade toolset:

| Category | Tool | Purpose |
| --- | --- | --- |
| **Online Research** | `web_search` | Live OpenAI Responses API `web_search` capability — instantly resolves URLs, current facts, prices, docs, or answers without wasting 8 clicks on a search engine. |
| **Pointer & Input** | `click(ref, button?, reason)` | Verified DOM + automatic CDP fallback click. |
| | `click_point(x, y, reason)` | Trusted CDP click at viewport coordinates (for canvas, maps, icon-only controls spotted in SoM vision). |
| | `double_click(ref, reason)` | Double-click for inline editors, spreadsheet cells, list items. |
| | `hover(ref, reason)` | Triggers hover menus, flyouts, and tooltips (DOM + CDP `mouseMoved`). |
| | `type(ref, text, submit?, clearFirst?, reason)` | Native React/Vue/contenteditable input + CDP fallback. |
| | `select(ref, value, reason)` | `<select>` and ARIA combobox selection. |
| | `drag(fromRef?, toRef?, fromPoint?, toPoint?, reason)` | Smooth interpolated pointer/CDP drag for sliders, canvases, Kanban boards. |
| | `key(combo, reason)` | Keyboard shortcuts (`Enter`, `Escape`, `Tab`, `Cmd/Ctrl+A`, arrows, etc.). |
| | `scroll(direction, amount?, ref?, reason)` | Page or inner scroll container scrolling. |
| **Speed / Latency** | `batch_actions(steps, reason)` | Executes 2–4 safe sequential micro-actions (e.g., `click` search box → `type` query → `key` Enter) in a **single OpenAI round-trip**, cutting step latency by 2–3×. Hard safety guard checks every sub-step first; aborts immediately if any sub-step fails or navigates. |
| **Navigation & Tabs** | `navigate(url, reason)` / `go_back(reason)` | Direct safe navigation & browser history back. |
| | `open_tab(url, reason)` / `switch_tab(tabId, reason)` / `close_tab(tabId, reason)` | Clean multi-tab management. |
| **Reading & Extraction** | `find_in_page(query, reason)` | Searches full page text (including offscreen sections), scrolls to match, and returns surrounding excerpts + matching element refs. |
| | `extract_content(scope, reason)` | Returns clean structured text, headings, tables, or links (`main`, `table`, `links`, `selection`) for accurate summarization/comparison. |
| **HeyClicky Visual Teaching** | `annotate(ref?, rect?, textMatch?, style, caption, reason)` | Draws a crisp animated **hand-drawn red/purple box or underline** around any paragraph, phrase, or control AND displays a sleek **floating dark bottom-center subtitle pill** explaining what it found! |
| **Grok Bot Planning** | `update_plan(steps)` | Updates the live Grok Bot checklist card (`pending` / `active` / `done` with green checkmarks). |
| **Control & Safety** | `wait(ms, reason)` / `ask_user(question, options?, kind)` / `finish(summary, evidence)` | Controlled waiting, `Needs your OK` cards, and evidence-backed completion. |

### 3.4 Unbreakable Hands & Hard Anti-Loop Breaker
1. **Inline Same-Step CDP Escalation (`executor.js` + `orchestrator.js`):**
   - If a DOM click/type/hover produces zero mutation, zero focus change, and zero URL change after 220ms (or is obstructed by a custom wrapper), the orchestrator **immediately escalates to Chrome Debugger CDP** (`Input.dispatchMouseEvent` / `Input.insertText` / `Input.dispatchKeyEvent`) within the same step and re-verifies — eliminating wasted LLM turns.
2. **Hard Anti-Loop Breaker:**
   - Every executed action records a fingerprint `(normalizedUrl, tool, ref, normalizedText, outcome)`.
   - **Strike 1 (`no_change`):** Injects explicit diagnostic feedback into the next observation (e.g., *"Clicked e12 via DOM+CDP with no visible DOM/URL change; element may be inert, behind a modal, or require a different control"*).
   - **Strike 2 (identical `(url, tool, ref)` attempted again after `no_change`):** The orchestrator **blocks the duplicate call locally** without re-executing it, immediately captures a `detail: 'high'` Set-of-Marks screenshot, and injects a mandatory pivot instruction (*"Action blocked to prevent loop. Inspect the high-resolution screenshot and choose a different control, use `click_point`, `scroll`, `web_search`, or `ask_user`."*).
   - **Global Circuit Breaker:** If 3 consecutive steps across any tools produce zero observable progress on the same URL, Yogi smoothly pauses and asks the user for a 1-click hint rather than burning tokens endlessly.
3. **Minimal Step Latency & Smart Reasoning:**
   - Keep `yogi-api` single-hop (no intermediate "decision classifier" LLM call!).
   - Configure OpenAI Responses API with `reasoning: { effort: 'low' }` for routine visual steps and automatically step up to `reasoning: { effort: 'medium' }` on initial planning or recovery turns.
   - Use OpenAI prompt caching cleanly (stable system instructions + tool schema prefix) so cached input tokens bill at the preserved **140 KRW / 1M** rate (20× cheaper than uncached!).

---

## 4. Grok Bot Visual Craft, HeyClicky Annotations & Pro Concurrent Multi-Tasking

### 4.1 High-Visibility Cursor, Hand-Drawn Annotations & Grok Bot Animations
- **Unmistakable Yogi Cursor (`overlay-cursor.js` v2.1):**
  - Upgrade to `32px` crisp high-contrast purple Yogi cursor with dark plum outline, soft ambient drop glow, spring-eased glide (`cubic-bezier(0.22, 1, 0.36, 1)`), bright expanding concentric click ripple, and frosted monochrome action pill that stays inside viewport bounds (never clips off screen edges!).
- **HeyClicky Hand-Drawn Box & Bottom Caption Pill:**
  - Animated SVG sketchy rectangle (`stroke-dashoffset` draw-in animation in vibrant coral-red `#ef4444` or Yogi purple `#885cf5`, `2.5px` stroke, organic slightly rounded hand-drawn path) placed around any element or text range (`Range.getClientRects()`).
  - Sleek floating dark frosted bottom-center caption pill (`rgba(17, 17, 16, 0.90)` + `backdrop-filter: blur(20px)`, crisp white `14px` text) mirroring the HeyClicky visual experience from the user's reference screenshot.
- **Grok Bot Checklist & Initiative Cards (Matching `grok.com/product/bot`):**
  - Warm ivory card surfaces (`#f9f8f5` / dark `#171717`), `0.5px` hairlines, crisp white elevated inner task list card with **emerald green circular checkmarks (`#00c853`)** for completed steps, subtle pulse dot for the active step, smooth `fadeSlideUp` stagger animations, and contextual 1-tap suggested actions when opening Yogi on a page!

### 4.2 Pro Multi-Task Concurrency (`프로 쓰면 grok bot처럼 여러개 돌릴수 있게`)
- **Multi-Task Orchestrator (`background/orchestrator.js` v2.1):**
  - Refactor storage from a single `yogiActiveTaskState` object to a **`tasksById` map** (`Record<taskId, TaskState>`) + `tabToTaskId` map persisted in `chrome.storage.session`.
  - Independent `AbortController` and execution loop per `taskId`, cleanly bound to each task's own `activeTabId` and `childTabIds`.
- **Tier Concurrency Policy (Client + Server Enforced):**
  - **Free Plan:** Maximum **1 active task** at a time. Starting a 2nd task while one is running offers a clean Grok Bot prompt (*"현재 진행 중인 작업을 마친 뒤 실행하거나 Pro로 업그레이드하면 여러 탭에서 동시에 돌릴 수 있어요"*).
  - **Pro / Max Plan:** Up to **4 concurrent tasks** running simultaneously across separate tabs! Each task reserves & settles micro-won atomically via the existing `yogi.usage_periods.reserved_amount` lock (zero overage billing even with 4 parallel workers!).
- **Grok Bot Active Tasks Switcher (Side Panel Top Bar):**
  - Compact horizontal pill strip showing every running/recent task (tab favicon/title + status dot or green checkmark). Clicking any task switches the Side Panel view (and optionally focuses its Chrome tab) instantly!

---

## 5. Chrome Web Store Official URL & v2.1 Release

1. **Google Search Console Verification (`yogi-yogi.vercel.app`):**
   - `landing/googlebf1fa18a6962d850.html` is already live on `https://yogi-yogi.vercel.app/googlebf1fa18a6962d850.html`.
   - Using Aside Browser (under `harryjaewon@gmail.com`), verify `https://yogi-yogi.vercel.app/` in Google Search Console if not already verified.
2. **Chrome Web Store Developer Dashboard (`klhgppkgfeldolidgodhgfnchoakdbol`):**
   - Build & validate `dist/yogi-chrome-web-store.zip` (`version: "2.1.0"`, `"key"` stripped, `sidePanel` included, zero `alarms`).
   - Upload package, link **Official URL** to `https://yogi-yogi.vercel.app/` (making the clickable domain appear next to the store rating), update KO/EN listing descriptions & Privacy permission justifications (adding `sidePanel`, `webNavigation`, `https://api.openai.com/*`, removing `alarms`), and submit for review.

---

## 6. Verification & Acceptance Gates

The upgrade is **NOT complete** until all 5 gates pass:

1. **v1 Subscriber Recovery Gate:**
   - All active v1 Groble subscribers (`f4T5ge`, `px5G39`, `UiUmxn`) restored into `yogi.entitlements` + `yogi.billing_orders` with original `sellerReference`.
   - Verified via live `yogi-api` `status` call returning `plan: "pro"` and `4,500 KRW` monthly AI budget, plus automated regression test confirming future Groble renewal/refund webhooks succeed for restored v1 subscribers.
2. **Universal Chrome Surface Gate (Real Chrome E2E):**
   - Opening Yogi on `chrome://newtab`, `chrome://settings`, and `https://chromewebstore.google.com` opens the Side Panel cleanly with **zero** `"The extensions gallery cannot be scripted."` errors.
   - Regular web pages display the unobtrusive corner Yogi launcher pill with zero leaked host CSS.
3. **Harness Intelligence, Visual Grounding & Anti-Loop Gate (Real Chrome E2E + Unit Tests):**
   - `Observer` extracts open Shadow DOM + iframe controls + destination `href` + section context while masking sensitive fields.
   - Set-of-Marks badges render, capture, and clear cleanly in `< 80ms`.
   - `annotate` draws the animated hand-drawn box and displays the bottom-center floating caption pill (visually verified via Chrome screenshot).
   - `batch_actions` executes multi-step input+submit in 1 turn and respects hard safety guards.
   - Hard anti-loop breaker blocks a 2nd identical `no_change` click locally and triggers high-detail visual recovery.
   - `web_search` tool works cleanly via OpenAI Responses API and meters accurately under the preserved micro-won ledger.
4. **Pro Multi-Task Concurrency Gate:**
   - Unit + Chrome E2E tests verify 2 concurrent tasks execute independently in 2 tabs simultaneously on Pro with live Grok Bot checklist cards and zero cross-tab state corruption, while Free cleanly enforces 1 concurrent task.
5. **Chrome Web Store Release Gate:**
   - `v2.1.0` ZIP uploaded, **Official URL** (`yogi-yogi.vercel.app`) selected on Store listing, Privacy justifications updated, and item submitted for review.
