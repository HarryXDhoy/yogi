# Technical Specification: Yogi v2.3 — Human-Level Screen Perception Harness, Context Suggestions, Pro/Max Multi-Yogi Tabs & Side Panel Rail, Grok-Bot Logo & Clean Landing

- **Date:** 2026-12-06
- **Source Intent:** [docs/intent/yogi-v2-3-harness-multitab.md](../intent/yogi-v2-3-harness-multitab.md)
- **Extension Target Version:** `2.3.0` (or updated `2.2.x`/`2.3.0` build)
- **Live Endpoints:** Landing `https://yogi-yogi.vercel.app/` · Supabase `zozcmydtvlqinyvevigs`

---

## 1. Research-Backed Agentic Screen Perception Harness (Priority #1)

### 1.1 Findings from Auditing Aside, Playwright MCP, Browser-Use, and OpenAI Computer-Use Harnesses
Auditing how Aside (`snapshot`), Playwright MCP (`ariaSnapshot`), Browser-Use (`buildDomTree.js`), and OpenAI Responses API achieve near-human page comprehension revealed **4 concrete structural gaps** in Yogi's current harness:

1. **Flat Score-Shuffled `elements[]` Destroyed Reading & Parent-Child Order (`extension/content/observer.js:446`):**
   - Yogi currently runs `scoredCandidates.sort((a, b) => (b.score - a.score) || (a.domOrder - b.domOrder))` and separates `pageText` (a flat 5,400-char dump) from `elements[]`.
   - **Result:** The model loses which button/input belongs to which product card, table row, navigation menu, dialog, or heading, and reading order is scrambled.
   - **Aside / Playwright Benchmark:** An indented hierarchical **ARIA/Semantic Tree** (`banner`, `navigation`, `main`, `dialog`, `table` → `row` → `cell`, `list` → `listitem`, `heading [level=N]`) placing **inline text right next to interactive `[ref=eN]` controls** in true visual/DOM reading order with state flags (`[focused]`, `[disabled]`, `[expanded]`, `[selected]`, `[checked]`, `[editable]`, `[value="..."]`).
2. **Missing Paint-Order & Modal-Backdrop Occlusion Filtering (`observer.js`):**
   - **Browser-Use Benchmark:** Evaluates `elementFromPoint(cx, cy)` and active dialog/overlay stacking contexts so covered elements behind sticky headers, dropdowns, or cookie modals are marked `[occluded]` or pruned rather than tricking the model into clicking invisible targets.
3. **Blind Step 2+ Execution (`extension/background/orchestrator.js:618`):**
   - Yogi currently skips screenshots whenever `url` stays the same and no `[role="dialog"]` is detected (`shouldCaptureSom = isFirstStep || urlChanged || needsHighDetail || Boolean(snapshot.activeModal)`).
   - **Result:** After clicking a tab, opening a dropdown, scrolling, or interacting with an SPA (YouTube, Gmail, Naver, Notion, ChatGPT), Step 2+ executes with `screenshot = null`.
4. **Blurry `detail: 'low'` Screenshots & No State Diff (`orchestrator.js:244` & `openai.mjs:70`):**
   - `detail: 'low'` downsamples screenshots to 512×512 tokens, blurring small Korean UI labels and Set-of-Marks numbers (`1..90`).
   - Aside returns `{ tree, diff }` so the agent knows **immediately** what appeared, disappeared, moved, or changed focus after its previous action.

### 1.2 Yogi v2.3 Hybrid Perception Architecture (100% OpenAI API + Zero Debugger Infobar)
Why not keep `chrome.debugger` permanently attached for `Accessibility.getFullAXTree`? Chrome displays a persistent *"Yogi started debugging this browser"* warning banner whenever `chrome.debugger` remains attached. Instead, we implement **native in-page ARIA + DOM semantic tree extraction + per-step SoM vision** with zero persistent debugger banner:

1. **Hierarchical Semantic Tree (`ariaTree`) in `extension/content/observer.js`:**
   - Traverse `document.body` + open Shadow DOM + visible same-origin `<iframe>` in **true top-to-bottom visual/DOM reading order** (never score-shuffle the tree!).
   - Prune meaningless layout wrappers (`<div>`/`<span>` without semantic role, clickability, or direct text).
   - Emit indented YAML-like lines (Aside/Playwright format), capping cleanly around ~6,500 chars prioritizing active modals/dialogs and viewport/near-viewport sections:
     ```yaml
     - banner:
       - link "YouTube 홈" [ref=e1]
       - searchbox "검색" [ref=e2] [editable] [placeholder="검색"] [focused]
       - button "검색" [ref=e3]
     - main:
       - heading "추천 동영상" [level=2]
       - article:
         - link "영상 제목..." [ref=e14]
         - text: "조회수 12만회 · 2일 전"
       - dialog "쿠키 설정":
         - button "모두 수락" [ref=e28]
     ```
   - **Paint-Order Occlusion Check (`isOccluded`):** For in-viewport elements, check `elementFromPoint(cx, cy)` and active modal coverage; mark covered background controls `[occluded]` so the model immediately resolves popups/backdrops first.
   - **Aligned `elements[]` + Stable Reading Order:** Assign `e1..e140` / `f1e1..` sequentially in reading order (within active modal/viewport-first sections when total elements exceed 140) so `[ref=eN]` in `ariaTree`, `elements[]`, and SoM badges `1..90` correspond 1:1.

2. **Aside-Style `stepDelta` State Diffing (`extension/background/orchestrator.js`):**
   - Store the previous step's lightweight digest (`url`, `title`, `scrollY`, `activeModal`, `focusedRef`, set of `ariaTree` semantic lines).
   - Before each LLM call, compute compact `stepDelta`:
     - URL / title / scroll position delta
     - Modal opened / closed
     - Focused control change
     - Up to 24 added / removed semantic lines (`+ button "장바구니 담기" [ref=e19]`, `- dialog "쿠키 설정"`)
   - Pass `ariaTree` + `stepDelta` + `elements` inside `observation` (validated and preserved in `supabase/functions/yogi-api/handler.mjs`).

3. **Crisp Per-Step SoM Vision + Adaptive Reasoning (`orchestrator.js` + `openai.mjs` + `som-overlay.js`):**
   - **Always capture fresh SoM viewport screenshot** on every interactive/visual step (`!restricted`, skipping only immediately after pure non-visual `web_search` or `wait` if DOM/scroll didn't change).
   - Upgrade capture resolution to `<= 1280px`, JPEG quality `68`, and send `screenshotDetail = 'auto'` by default (escalating to `'high'` on `<canvas>`, dense UI `> 30` viewport controls, active modal, sparse DOM `< 4`, or recovery/anti-loop steps).
   - Calibrate `estimateInputTokensLocal()` in `supabase/functions/yogi-api/openai.mjs` (`2200` tokens for `auto`/`high` images, `480` for `low`), keeping the zero-extra-roundtrip budget fast-path when remaining monthly KRW budget is sufficient and `/responses/input_tokens` fallback when tight.
   - Escalate `reasoning.effort = 'medium'` on **Step 1** (accurate initial strategy & page comprehension), `<canvas>`, active modal, or recovery steps, while keeping sequential follow-up steps fast at `'low'`.
   - Upgrade `SomOverlay` (`extension/content/som-overlay.js`) badge placement (center-top/left edge non-colliding high-contrast pill) and add `scroll` `ref` target scrolling (`scrollIntoView`) + updated `buildAgentInstructions` in `supabase/functions/yogi-api/tools.mjs` instructing the model to ground decisions jointly in `observation.ariaTree`, `observation.stepDelta`, and the SoM screenshot.

---

## 2. Context-Aware Empty-State Suggestions (`Side Panel`)

- Add `Observer.getQuickContext()` in `extension/content/observer.js` (also invoked via `YOGI_GET_PAGE_CONTEXT` in `content/index.js` & `background/index.js`) returning lightweight page signals in `< 20ms` (zero LLM tokens):
  - `{ url, title, h1, hasCanvas, hasVideo, hasSearchInput, hasTable, hasPricePattern, hasFormInputs, topActions: string[] }`
- In `extension/sidepanel.js`, replace the 3 static empty-state buttons with `buildContextSuggestions(pageCtx, activeTab, locale)`:
  - **YouTube / Video (`hasVideo` or `youtube.com/watch`):** Video summary, comment reaction summary, find related videos/timestamps.
  - **GeoGebra / Canvas (`hasCanvas`):** Draw curve on canvas, circle key point/extremum, explain graph.
  - **Shopping / Product (`hasPricePattern` or shopping domains):** Summarize price/options/reviews table, compare similar items, check shipping/return terms.
  - **Table / Docs / Article (`hasTable` or long article/`h1`):** Summarize key points & table, extract key links/numbers, find specific term on page.
  - **Form / App (`hasFormInputs`):** Guide where to fill in, check fields step-by-step, highlight primary next button.
  - **Restricted (`chrome://newtab`, PDF, Web Store):** Live web news/topic search, product comparison table via `web_search`, navigate to site.
- Refresh suggestions automatically on tab switch (`tabs.onActivated`) and page load (`tabs.onUpdated`).

---

## 3. Pro/Max Multi-Yogi Parallel Execution, Tab Groups, Favicon Character Badges & Side Panel Rail

### 3.1 Strict Plan Gating + Visible Multi-Tab Discovery & Free Paywall Trigger
- **Free (`plan === 'free'`):** Strictly limited to **1 active task** (`maxConcurrentTasks = 1`).
  - Inside the Side Panel's Grok-Bot left teammate rail, the **`+` Multi-Tab (`멀티탭` / `2–6탭`)** button is clearly visible to **all** users (including Free!).
  - **Trigger:** Whenever a Free user clicks `+` (multi-tab button) OR submits a task on a second tab while another task is still `running`, **do NOT start a 2nd concurrent task** — immediately open `openUpgradePaywall()` (Superwall 7-day Pro Trial + Pro 2-tab / Max 6-tab modal)!
- **Pro (`plan === 'pro'`):** Up to **2 simultaneous Yogi teammates** across different tabs.
- **Max (`plan === 'max'`):** Up to **6 simultaneous Yogi teammates** across different tabs.

### 3.2 Shared Grok-Bot Teammate Roster (`TEAMMATE_ROSTER`)
Each parallel task is assigned a deterministic teammate slot (`0..5`) in `extension/background/orchestrator.js`:
- **Slot 0:** User's custom `yogiCharacter` (default `#885cf5` `cursor`, Chrome TabGroup color `'purple'`)
- **Slot 1:** Mint/Seafoam Clover (`#4fbba8` `clover`, `'cyan'`)
- **Slot 2:** Cobalt Squircle (`#4080ff` `squircle`, `'blue'`)
- **Slot 3:** Tangerine Bean (`#f97316` `bean`, `'orange'`)
- **Slot 4:** Coral Orb (`#ef4444` `orb`, `'red'`)
- **Slot 5:** Gold Dome (`#f59e0b` `dome`, `'yellow'`)

The assigned `task.teammate` controls:
1. That tab's **on-page Yogi Cursor** (`Overlay.setCharacter` uses `task.teammate` when running in multi-Yogi mode!).
2. That tab's **Favicon Character Badge**.
3. The Chrome **Tab Group** membership & color.
4. The teammate avatar in the **Side Panel left rail**.

### 3.3 Chrome Tab Groups & Tab Favicon Character Badge (`manifest.json` + `orchestrator.js` + `content/index.js`)
- Add `"tabGroups"` to `extension/manifest.json` `permissions`.
- **Tab Grouping (`syncYogiTabGroup` in `orchestrator.js`):**
  - When Pro/Max starts a task on `tabId` (and `chrome.tabs.group` / `chrome.tabGroups.update` are available):
    - Group active Yogi task tabs into a `"요기"` / `"Yogi"` Chrome Tab Group (`color` matching primary/active Yogi teammate, `collapsed: false`).
    - When a task finishes/stops/closes and user closes/finishes all tasks (or optional clean ungroup on `clearConversation`), keep tabs clean and accessible.
- **Tab Favicon Character Badge (`YOGI_SET_TAB_FAVICON` in `content/index.js`):**
  - While `taskState.status === 'running'`, render a crisp `32×32` `<canvas>` icon drawing the active site favicon softly in the background + that Yogi teammate's organic Grok-Bot cursor character (`color`, `shape`, eyes!) prominently as a crisp badge in the foreground, and set `<link rel="icon" data-yogi-favicon="true" href="data:image/png;base64,...">` (storing and temporarily detaching original `link[rel*="icon"]` nodes cleanly in memory).
  - The instant the task transitions away from `'running'` (`done`, `paused`, `awaiting_approval`, `error`, `idle`, or `clearConversation`), **restore original `<link rel*="icon">` nodes immediately** and remove the Yogi favicon node!

### 3.4 Grok-Bot Side Panel Left Teammate Rail (`sidepanel.html`, `sidepanel.css`, `sidepanel.js`)
- Replace the top-only pill bar (`#spTaskStrip`) with a clean **Grok-Bot-style split Side Panel workspace**:
  - **Left Vertical Rail (`58px` wide, collapsible/compact):**
    - Renders each active/recent Yogi teammate (`slot 0..N`) using living `YogiPetRenderer.mountAvatar` (`size: 30`), status indicator ring (`running` pulse, `awaiting_approval` amber, `done` green), and short host/tab tooltip; clicking switches the viewed conversation AND focuses that Chrome tab (`chrome.tabs.update(tabId, { active: true })`).
    - Bottom/top of the rail features a crisp **`+` 멀티탭 (`2–6탭`)** button:
      - **Pro/Max:** lets user pick another open tab or open a fresh tab to dispatch a new parallel Yogi teammate (up to tier cap 2 / 6).
      - **Free:** clearly communicates multi-tab availability (`PRO`) and clicking it **opens `openUpgradePaywall()`**!

---

## 4. Corner Pet Open / Close Side Panel Toggle

- **`extension/sidepanel.js`:** On mount, open a persistent runtime port `chrome.runtime.connect({ name: 'yogi-sidepanel' })`, immediately post `{ type: 'YOGI_SIDEPANEL_HELLO', windowId }`, and listen for `{ type: 'YOGI_CLOSE_SIDEPANEL' }` → call `window.close()`.
- **`extension/background/index.js`:**
  - Track `sidePanelPortsByWindow` (`Map<number, Set<Port>>`) via `chrome.runtime.onConnect` and clean up on `port.onDisconnect`.
  - Broadcast/sync open state via `chrome.storage.session.set({ yogiSidePanelOpenWindows: [...] })` (or tab message `YOGI_SIDEPANEL_STATE`).
  - Update `YOGI_OPEN_FROM_CORNER`:
    - If `winId` currently has an open Side Panel (`sidePanelPortsByWindow.get(winId)?.size > 0`):
      - Close it via `chrome.sidePanel?.close?.({ windowId: winId }).catch(() => {})` **AND** post `{ type: 'YOGI_CLOSE_SIDEPANEL' }` to all tracked ports in `winId` (`window.close()` works on all Chrome versions 116+!).
    - Else open it (`chrome.sidePanel.open({ windowId: winId })`).
- **`extension/content/corner-launcher.js`:**
  - Keep corner pet visible when Chrome's Side Panel is open (`data-panel-open="true"`), switch hover tooltip dynamically between `요기 열기` / `요기 닫기` (`Open Yogi` / `Close Yogi`), and remain frameless (`48×48`).

---

## 5. Unified Frameless Grok-Bot Logo Across All Surfaces

- Canonical Yogi brand mark = **frameless organic soft-bevel Grok-Bot cursor** (`#885cf5` gradient with `#ffffff` rounded eyes, **zero** dark outline stroke and **zero** rounded-square container box):
  - Regenerate `extension/icons/icon-16.png`, `icon-32.png`, `icon-48.png`, `icon-128.png` and `landing/assets/logo.png` cleanly at crisp vector-rendered alpha transparency (no jagged thick dark outline).
  - Remove rounded-square container border/background from `.sp-empty-pet` and `.sp-signin-orb` in `extension/sidepanel.css` (`background: transparent; border: 0`) and let the living frameless Grok-Bot Yogi sit directly on the clean surface (with subtle ambient shadow).
  - Update `landing/index.html` header `<a class="brand">svg</a>`, `landing/privacy.html`, `extension/popup.html`, `extension/welcome.html`, and `extension/settings.html` so every logo uses the exact unified organic Grok-Bot cursor.

---

## 6. Landing Page Simplification (`landing/index.html`, `landing/english.js`)

Keep the dark-first warm obsidian `#131211` Grok Bot design system, split hero, interactive `baby-yogi-bot` stage + E2E video, 8-pet parade, 6-shape studio, and dual KRW/USD 2-months-free pricing — while **removing small/over-detailed clutter and single-task-focused micro-copy**:
- Remove `.hero-note` fine-print under hero CTA.
- Trim `.video-caption` micro-metadata (`HD 1280×720` and long disclaimer sentence).
- Simplify `.bento-card` blocks: concise 1-line title + crisp 1-sentence core summary + visual preview only (strip nested `.check-list` micro-text rows).
- Simplify `#cases` Before/After section: concise high-contrast workflow summaries without long multi-bullet single-task essays or tiny quote captions.
- Trim redundant `.price-sub` duplicate line & tiny `.price-note` footer fine print while preserving essential plan allowances, `₩99,000`/`$79.90`, `₩199,000`/`$159.90`, strikethrough original prices, and `2개월 무료 · 17% 할인` badges.
- Sync `landing/english.js` 1:1 with the trimmed Korean copy.

---

## 7. Verification, Packaging & Deployment Plan

1. **Unit & Backend Tests (`./run-tests.sh`):**
   - `observer.js`: `ariaTree` preserves top-to-bottom DOM reading order across sections/cards/tables/dialogs, marks `[occluded]` behind modal/overlay, maps `[ref=eN]` 1:1 with `elements[]`, and `getQuickContext()` detects YouTube/Canvas/Shopping/Docs/Form signals.
   - `orchestrator.js` + `openai.mjs`: `stepDelta` detects added/removed `ariaTree` lines & scroll/focus changes, captures SoM screenshots on Step 2+ visual/interactive steps (`detail: 'auto'`/`'high'`), calibrates `estimateInputTokensLocal()`, and preserves zero-overage math.
   - `anti-loop.js` & multi-Yogi: enforces Free=1 (triggers paywall on 2nd tab), Pro=2, Max=6; assigns distinct `TEAMMATE_ROSTER` slots; validates `"tabGroups"` in `manifest.json`.
   - Corner toggle & Side Panel: `YOGI_OPEN_FROM_CORNER` opens when closed and closes tracked Side Panel port (`window.close()` + `chrome.sidePanel.close`) when open.
   - Landing & icons: `landing/index.html` uses organic Grok-Bot cursor brand SVG, passes trimmed cleanliness + KRW/USD pricing assertions, and keeps `english.js` parity.
2. **Real Chrome E2E (`node tests/chrome-e2e/verify-chrome.mjs`):**
   - **Harness & Observer Gate:** Verify `ariaTree` reading order + occlusion flagging + `stepDelta` + context-aware suggestions on multiple simulated page types (video/canvas/shopping/docs).
   - **Side Panel & Corner Toggle Gate:** Verify Grok-Bot left teammate rail, Free user `+` multi-tab button opening Superwall paywall, Pro 2-tab / Max 6-tab teammate rendering, frameless `.sp-empty-pet`, and corner pet open/close toggle.
   - **Tab Favicon & Group Gate:** Verify `YOGI_SET_TAB_FAVICON` paints Yogi cursor character onto tab favicon while running and cleanly restores original `<link rel="icon">` on done/clear.
   - **Landing Gate:** Visually inspect refreshed Dark & Light screenshots via `read_file` confirming trimmed clutter and unified Grok-Bot logo.
3. **Production Deploy & Git Sync:**
   - Deploy Supabase `yogi-api`, Vercel production `https://yogi-yogi.vercel.app/`, rebuild `extension.zip` / `dist/yogi-chrome-web-store.zip`, commit clean changes on `main`, and `git push origin main`.
