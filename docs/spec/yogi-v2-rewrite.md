# Specification: Yogi v2 Clean-Slate Rewrite

- **Status:** Draft v1 (grounded in confirmed intent & live inspection)
- **Date:** 2026-12-05
- **Source Intent:** [docs/intent/yogi-v2-rewrite.md](../intent/yogi-v2-rewrite.md)
- **Design Reference:** `https://grok.com/product/bot` (live inspected 2026-12-05)
- **UX Reference:** HeyClicky (zero-friction onboarding, cursor buddy, live page glow, instant takeover, zero dead time)
- **Baseline Repo State:** `origin/main` @ `2b36a32` (v0.32.0)

---

## 1. Repository, Branch & Worktree Cleanup

### 1.1 Current Inventory (as of 2026-12-05)

**Git worktrees attached to primary repo (`yeopjari`):**

| Path | Branch / State | Commit | Action |
| --- | --- | --- | --- |
| `/Users/jaech2028/Documents/ChatGPT/CS/yeopjari` | `main` (behind `origin/main` by 61, 174 dirty files) | `fedce21` | Audit dirty files; sync clean to `origin/main` (`2b36a32`) OR make this the single canonical clean `main` repo |
| `/Users/jaech2028/Documents/ChatGPT/CS/yogi-decisions-browser-agent` | `feat/decisions-browser-agent` (synced with `origin/main`) | `2b36a32` | Preserve `docs/intent/yogi-v2-rewrite.md` & `docs/spec/yogi-v2-rewrite.md` into `main`, then remove worktree |
| `/Users/jaech2028/Documents/ChatGPT/CS/yogi-browser-agent-redesign` | `copilot/browser-agent-redesign` (merged) | `f259107` | Remove worktree & delete local branch |
| `/Users/jaech2028/Documents/ChatGPT/CS/yogi-heyclicky-parity` | `hermes/first-run-and-fast-tasks` (uncommitted WIP: `welcome.*`, `docs/intent/`) | `7cc5c16` | Verify nothing unique is needed beyond this spec, then remove worktree & delete branch |
| `/Users/jaech2028/Documents/ChatGPT/CS/yogi-simplify` | `refactor/simplify-yogi` (`googlebf1fa18a6962d850.html` untracked) | `ff0aefd` | Verify GSC file already exists on `main`, then remove worktree & delete branch |
| `/Users/jaech2028/Documents/ChatGPT/CS/yogi-tab-transitions` | `hermes/smooth-tab-transitions` (merged) | `64bb7ed` | Remove worktree & delete local branch |
| `/Users/jaech2028/Documents/ChatGPT/CS/yogi-task-reliability` | `improve/yogi-task-reliability` (behind 24) | `d970bdd` | Remove worktree & delete local branch |
| `/private/tmp/yogi-flow-20261202` | detached HEAD | `a83f2d1` | Remove worktree |
| `/private/tmp/yogi-lifecycle-20261202` | detached HEAD | `825e509` | Remove worktree |
| `/private/tmp/yogi-main-release.lYvfObd9` | detached HEAD | `1714153` | Remove worktree |
| `/private/tmp/yogi-observation-20261202` | detached HEAD | `b2057c3` | Remove worktree |
| `/private/tmp/yogi-visual-integration-20261202` | detached HEAD | `eeda1d6` | Remove worktree |

**Standalone repo folder (not in `worktree list`):**
- `/Users/jaech2028/Documents/ChatGPT/CS/yogi-release-criteria` (`release/verified-browser-tasks` @ `de365a3`) — verify merged/superseded, then remove folder.

**Extra local branches to delete after worktree removal:**
- `codex/flow-20261202`, `codex/lifecycle-20261202`, `codex/observation-20261202`
- `copilot/browser-agent-redesign`, `feat/decisions-browser-agent`
- `hermes/first-run-and-fast-tasks`, `hermes/heyclicky-parity`, `hermes/smooth-tab-transitions`
- `improve/yogi-task-reliability`, `refactor/simplify-yogi`

**Remote branches on `origin` to audit & delete (keeping ONLY `origin/main`):**
- `origin/ewan/bug-hunt`, `origin/ewan/dev`, `origin/ewan/failed-requests`, `origin/ewan/quick-fixes`, `origin/ewan/read-and-search`
- `origin/refactor/simplify-yogi`, `origin/release/verified-browser-tasks`

### 1.2 Safe Zero-Error Execution Procedure
1. Copy/commit `docs/intent/yogi-v2-rewrite.md` and `docs/spec/yogi-v2-rewrite.md` safely before removing worktrees.
2. Inspect `yeopjari` dirty tree and `yogi-heyclicky-parity` uncommitted files to confirm zero irreplaceable secrets or unique assets exist (`supabase/functions/.env`, keys, verification files).
3. Remove all non-main worktrees cleanly with `git worktree remove --force <path>` and run `git worktree prune`.
4. In the single remaining repo (`/Users/jaech2028/Documents/ChatGPT/CS/yeopjari`, or renamed cleanly if desired), `git fetch --prune origin`, reset `main` cleanly to `origin/main`, and verify `git status` is clean.
5. Delete all non-`main` local branches (`git branch -D ...`) and obsolete remote branches (`git push origin --delete ...`).
6. Remove `/Users/jaech2028/Documents/ChatGPT/CS/yogi-release-criteria`.
7. **Post-condition:** `git worktree list` shows **1** entry (`main`), `git branch -a` shows **only** `main` and `remotes/origin/main`, and `git status` is clean with zero broken `.git` pointers.

---

## 2. Grok Bot Design System (Extracted from `grok.com/product/bot`)

> **Strict Surface Scope:** Apply this design system to **ALL Yogi UI outside the landing page** — onboarding/welcome tour, toolbar popup, on-page floating companion & chat panel, live cursor/badge/highlight overlays, approval cards, voice live overlay, upgrade modal, and settings page. **Do NOT apply to `landing/`.**

### 2.1 Aesthetic Principles
1. **High-contrast monochrome editorial restraint:** Pure white / warm ivory surfaces with crisp near-black ink (`#0a0a0a`) and warm stone muted text (`#7e7a74`). No purple-washed gradients, no generic "AI slop" glow clutter.
2. **Frosted glass chrome with `0.5px` hairlines:** Floating containers use translucent surfaces (`backdrop-filter: blur(20px–28px) saturate(160%–180%)`) bounded by hairline `0.5px–1px` rings rather than heavy drop shadows.
3. **Full-pill interactive affordances:** Primary buttons, secondary buttons, composers, and status chips are `9999px` full-pills (`40px` standard CTA height, `32px–36px` compact controls).
4. **Expressive character as the focused color anchor:** Yogi's character mark and cursor/draw ink provide warmth and life against monochrome surfaces; semantic colors appear only for status, approval states, and live audio/active indicators.
5. **First-class Light & Dark mode:** Automatic OS `prefers-color-scheme` with explicit Light / Dark / System override in Settings.

### 2.2 Design Tokens (`extension/ui/tokens.css`)

#### Color Tokens — Light Mode (Default)
```css
:root, [data-theme="light"] {
  color-scheme: light;

  /* Surfaces */
  --gb-bg-canvas: #ffffff;
  --gb-bg-ivory: #f9f8f5;         /* outer cards, onboarding stage */
  --gb-bg-muted: #f9f8f7;         /* subtle wells */
  --gb-bg-editor: #fcfcfc;        /* main app surface */
  --gb-bg-chrome: #fbfbfb;        /* header/sidebar tint */
  --gb-bg-elevated: #fefefc;      /* raised cards, popovers */
  --gb-bg-glass: rgba(252, 252, 252, 0.84);
  --gb-bg-glass-strong: rgba(251, 251, 251, 0.92);
  --gb-bg-card-subtle: rgba(0, 0, 0, 0.04);
  --gb-bg-hover: rgba(0, 0, 0, 0.05);

  /* Ink / Text */
  --gb-ink-primary: #0a0a0a;
  --gb-ink-body: #2c2c2b;
  --gb-ink-secondary: #7e7a74;
  --gb-ink-tertiary: #a29e98;
  --gb-ink-inverse: #ffffff;

  /* Borders & Hairlines */
  --gb-border-hairline: rgba(0, 0, 0, 0.08);
  --gb-border-default: #e6e5e3;
  --gb-border-control: #d4d3cf;
  --gb-border-strong: rgba(10, 10, 10, 0.16);
  --gb-ring-card: rgba(28, 28, 28, 0.12);

  /* Interactive & Chat Bubbles */
  --gb-btn-primary-bg: #0a0a0a;
  --gb-btn-primary-fg: #ffffff;
  --gb-btn-primary-hover: #252525;
  --gb-bubble-user-bg: #111110;
  --gb-bubble-user-fg: #ffffff;
  --gb-bubble-agent-bg: rgba(16, 16, 0, 0.04);
  --gb-bubble-agent-fg: #0a0a0a;

  /* Brand & Semantic Accents */
  --gb-accent-blue: #1084fe;
  --gb-accent-blue-hover: #0475e6;
  --gb-accent-orange: #ff6008;
  --gb-accent-yogi: #885cf5;      /* Yogi cursor/character signature */
  --gb-success: #00854a;
  --gb-success-soft: rgba(0, 133, 74, 0.10);
  --gb-warning: #b26a00;
  --gb-warning-soft: rgba(178, 106, 0, 0.10);
  --gb-danger: #c0362c;
  --gb-danger-soft: rgba(192, 54, 44, 0.10);
}
```

#### Color Tokens — Dark Mode (`[data-theme="dark"]`)
```css
[data-theme="dark"] {
  color-scheme: dark;

  --gb-bg-canvas: #0a0a0a;
  --gb-bg-ivory: #171717;
  --gb-bg-muted: #1a1a1a;
  --gb-bg-editor: #1c1c1c;
  --gb-bg-chrome: #141414;
  --gb-bg-elevated: #262626;
  --gb-bg-glass: rgba(28, 28, 28, 0.84);
  --gb-bg-glass-strong: rgba(20, 20, 20, 0.92);
  --gb-bg-card-subtle: rgba(255, 255, 255, 0.06);
  --gb-bg-hover: rgba(255, 255, 255, 0.08);

  --gb-ink-primary: #f2f2f2;
  --gb-ink-body: #dedede;
  --gb-ink-secondary: #9c9891;
  --gb-ink-tertiary: #6e6b66;
  --gb-ink-inverse: #141414;

  --gb-border-hairline: rgba(255, 255, 255, 0.09);
  --gb-border-default: #2b2b2b;
  --gb-border-control: #3a3a38;
  --gb-border-strong: rgba(255, 255, 255, 0.18);
  --gb-ring-card: rgba(255, 255, 255, 0.14);

  --gb-btn-primary-bg: #f2f2f2;
  --gb-btn-primary-fg: #141414;
  --gb-btn-primary-hover: #ffffff;
  --gb-bubble-user-bg: #ecece8;
  --gb-bubble-user-fg: #141414;
  --gb-bubble-agent-bg: rgba(255, 255, 255, 0.07);
  --gb-bubble-agent-fg: #f2f2f2;

  --gb-accent-blue: #64b5ff;
  --gb-accent-blue-hover: #8ac8ff;
  --gb-accent-orange: #ff7a2f;
  --gb-accent-yogi: #a98bff;
  --gb-success: #34d399;
  --gb-success-soft: rgba(52, 211, 153, 0.14);
  --gb-warning: #fbbf24;
  --gb-warning-soft: rgba(251, 191, 36, 0.14);
  --gb-danger: #f87171;
  --gb-danger-soft: rgba(248, 113, 113, 0.14);
}
```

#### Typography, Spacing, Radii, Elevation & Motion
- **Font stacks:**
  - `--gb-font-sans`: `'Pretendard Variable', 'Pretendard', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', sans-serif` (clean Korean/Latin parity with Grok Bot's medium-weight grotesque feel)
  - `--gb-font-mono`: `'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace`
- **Type scale:**
  - Onboarding Hero `h1`: `36px–44px`, weight `550`, line-height `1.08`, tracking `-0.02em`
  - Section Title `h2`: `22px–28px`, weight `550`, line-height `1.18`, tracking `-0.015em`
  - Card Title `h3`: `16px–18px`, weight `550`, line-height `1.25`, tracking `-0.01em`
  - Body / Composer / Approval Title: `14px`, weight `450` (title `500`), line-height `1.45`, tracking `-0.01em`
  - Meta / Status Pill / Caption: `12px`, weight `500`, line-height `1.35`
- **Radii:**
  - Outer stage / onboarding bento cards: `24px–28px`
  - Floating companion shell: `20px`
  - Approval / task progress cards: `16px`
  - Rows / list items: `10px`
  - Buttons / composer / chips / avatar badges: `9999px` (`rounded-full`)
- **Shadows & Blur:**
  - Floating window: `0 14px 40px rgba(0, 0, 0, 0.16), 0 0 0 0.5px var(--gb-border-hairline)`
  - Approval card: `0 0 0 0.5px var(--gb-ring-card), 0 2px 8px rgba(15, 13, 10, 0.06)`
  - Composer pill: `0 2px 6px rgba(0, 0, 0, 0.04), 0 8px 16px rgba(0, 0, 0, 0.06)` + `backdrop-filter: blur(20px) saturate(160%)`
  - Companion glass shell: `backdrop-filter: blur(28px) saturate(165%)`
- **Motion:**
  - Signature easing: `--gb-ease: cubic-bezier(0.22, 1, 0.36, 1)`
  - Micro-transitions: `160ms` hover/press, `280ms` card/pill enter (`fadeSlideUp`), `320ms–450ms` smooth cursor glide. Respects `prefers-reduced-motion`.
- **Signature Divider:** `1px solid var(--gb-border-hairline)` with a subtle `12px × 1px` high-contrast notch (`var(--gb-ink-primary)`) on the leading edge in onboarding/settings sections.

### 2.3 Core Component Specifications (All inside Shadow DOM on web pages so host CSS never leaks)
1. **Floating Companion Pill & Expandable Panel:**
   - Collapsed idle state: compact frosted pill in bottom-right (`Yogi character + subtle status dot + mic icon`) — stays out of the way.
   - Expanded state (`360px` wide, max `520px` tall): frosted header pill with Yogi avatar, live status badge (`Thinking`, `Acting`, `Listening`, `Needs your OK`), minimize/close/settings icons; clean scrollable timeline of user bubbles (`#111110`), agent updates, and structured cards; pinned glass `rounded-full` composer at bottom with voice orb toggle and circular send/stop button.
2. **Grok-Bot-Style Interactive Approval / Choice Card (`Needs your OK`):**
   - `16px` elevated white/dark card with `0.5px` ring, crisp action summary (e.g., *"이 주문을 결제할까요?"* / *"어느 항목을 열까요?"*), and `rounded-full` primary + secondary buttons (`진행하기` / `직접 할게요` or clickable choice pills).
3. **HeyClicky Visual Execution Layer (Page Overlay):**
   - **Subtle active tab glow:** Soft inner viewport edge aura while Yogi is driving so the user immediately knows Yogi has the wheel.
   - **Yogi Cursor:** Smooth interpolated cursor moving to the real element center before clicking/typing, accompanied by a compact monochrome-glass action label (`"검색칸 클릭"`, `"'고래' 입력 중"`).
   - **Hand-drawn Target Ring / Highlight:** Crisp animated ring/underline around the target control right before interaction (and when guiding/explaining).
   - **Instant Takeover Pill (Top-Center):** Compact frosted floating pill (`요기가 작업 중 · Esc 또는 마우스로 바로 멈춤` + `내가 할게요` / `중지`).

---

## 3. HeyClicky-Grade UX, Onboarding & Non-Expert Experience

### 3.1 First-Run Interactive Onboarding (`extension/welcome.html`)
- **Rule #1:** Installing Yogi **NEVER** dumps the user into a dry Settings page. It automatically opens the full-page Grok-Bot-styled **Welcome Tour** (`welcome.html`).
- **3-step frictionless flow (< 60 seconds total):**
  1. **Welcome & One-Click Google Sign-In:** Clean warm-ivory bento hero with Yogi character, 1-sentence value prop (*"말로 부탁하면 요기가 직접 움직여요"*), single dark pill CTA **`Google로 3초 만에 시작하기`**, and inline language toggle (`한국어 / English`).
  2. **Live Interactive Sandbox Demo (Right inside the Welcome Page):** No scary permission walls first — Yogi immediately demonstrates itself on a built-in mini interactive card on the welcome page: the user clicks a 1-tap sample prompt (or speaks), watches Yogi's cursor smoothly glide, ring a button, type, and complete the mini-task in ~2 seconds with zero dead time.
  3. **Ready & Optional Site Access / Mic Permission:** One clear button to enable seamless multi-site browsing (explaining in plain non-expert language: *"다른 페이지로 넘어가도 이어서 일할 수 있어요"*), optional mic test for Gemini-Live-style voice, and a live shortcut hint (`Alt+Shift+Y` / `⌥⇧Y` or toolbar icon).
- **Zero-jargon Guarantee:** Never expose model names (`gpt-...`), API URLs, JSON, tokens, selectors, or debug toggles in primary UI.

### 3.2 Zero-Dead-Time Interaction Loop
- **Immediate ack (< 150ms):** Submitting a text or voice task immediately shifts the companion into an animated thinking pulse (Grok Bot shimmer / organic dots) + clear Korean/English status (*"화면을 살펴보는 중..."*).
- **Continuous visible progress:** Yogi never sits frozen silently for > 2 seconds; every observe/plan/act/navigate transition updates the live step pill and cursor state.
- **Natural interruption:** Moving the mouse deliberately during takeover, pressing `Esc`, clicking `내가 할게요` (`Take over`), or speaking `"잠깐 멈춰"` immediately pauses execution cleanly with zero errors; clicking `이어서 하기` (`Resume`) re-observes fresh state and continues.

### 3.3 Simplified Settings Page (`extension/settings.html`)
Designed for non-experts — fits cleanly in 4 minimal Grok-Bot ivory cards:
1. **계정 및 이용권 (Account & Plan):** Google profile, remaining allowance bar + reset date, clear Monthly/Annual upgrade comparison (`무료` / `Pro 월 4,900원` / `Pro 연 53,900원`), single Groble checkout CTA.
2. **작업 방식 (How Yogi Acts):** Simple 3-way selector (no confusing 4-mode jargon):
   - **자동으로 진행 (기본 / Default):** Safe actions (read, scroll, navigate, search, fill drafts) run smoothly; consequential actions (pay, send, submit final order, delete, passwords) always show a `Needs your OK` card.
   - **매번 확인 (Ask First):** Shows approval card before each click/type.
   - **안내만 (Guide Only):** Points and highlights where to click without clicking.
3. **음성 및 화면 (Voice & Appearance):** Realtime voice voice-style/language, Light / Dark / System theme, Korean / English language switch.
4. **도움말 및 단축키 (Help & Shortcuts):** Shortcut display + link to `chrome://extensions/shortcuts`, feedback link, privacy policy, sign-out.

### 3.4 Localization (Korean & English)
- Complete first-class i18n (`extension/i18n/ko.js`, `extension/i18n/en.js`) across onboarding, companion, approval cards, voice prompts, error messages, and settings.
- Auto-detects Chrome UI locale on first run, remembers user override in `chrome.storage.sync`, and sends `locale` to backend so AI status messages, replies, and voice speak in the user's chosen language.

---

## 4. Clean-Slate Agentic Browser Harness (100% OpenAI / GPT API)

### 4.1 Design Goal: "Never Acts Stupid, Never Randomly Stalls"
Replace the fragile legacy runner (`agent-runner.js` / `computer-page.js` / `decisions.mjs` tangle) with a clean, modular, deterministic **Agentic Browser Harness** built from scratch.

### 4.2 OpenAI Model Allocation (All from OpenAI API)
All model IDs are configured centrally via server environment variables on Supabase (`supabase/functions/.env`) and strictly selected from OpenAI's official API (`https://api.openai.com/v1`):
- **Primary Agentic Harness Model (`YOGI_AGENT_MODEL`):** OpenAI's flagship reasoning + vision + tool-calling model via the **Responses API** (`/v1/responses`), e.g. `gpt-6.2-sol` (matching existing configured priced model) or configurable latest GPT flagship model with native vision + structured tool calling.
- **Fast Triage / Verification Assist (optional `YOGI_FAST_MODEL`):** Lightweight GPT model from OpenAI API only if needed for ultra-fast intent classification; default uses single coherent Responses API chain (`previous_response_id` or clean stateful conversation history) so context is never lost mid-task.
- **Realtime Voice Model (`YOGI_REALTIME_MODEL`):** OpenAI Realtime API (`gpt-realtime-2.1` or `gpt-realtime-2.1-mini`).

### 4.3 Harness Architecture
```
[User Text / Realtime Voice]
        │
        ▼
[Service Worker: Task Orchestrator (background/orchestrator.js)]
   - Owns persistent TaskState (persisted in chrome.storage.session across SW restarts & navigations)
   - Tracks taskId, goal, activeTabId, childTabIds, stepHistory, userChoices, status
   - Survives same-tab navigation, HTTP redirects, SPA route changes, and target="_blank" child tabs
        │
        ├─► [Page Observer (content/observer.js)]
        │      1. Builds compact, stable interactive accessibility/DOM snapshot:
        │         - Visible controls (buttons, links, inputs, selects, tabs, dialogs, custom ARIA roles)
        │         - Stable ephemeral ref IDs (`e1`, `e2`, ...) mapped live to WeakRef/DOM nodes + bounding boxes
        │         - Visible page text summary, URL, title, scroll position, active modals/alerts
        │         - Excludes password values, credit card inputs, and sensitive form contents
        │      2. Captures bounded viewport screenshot (`chrome.tabs.captureVisibleTab`) when visual grounding is needed
        │         (e.g., canvas/icon-only UI, complex layout, verification after ambiguous DOM change)
        │
        ├─► [Supabase Edge Function: /agent/step]
        │      - Verifies Google JWT, checks Free/Pro quota & reserves cost atomically
        │      - Calls OpenAI Responses API with structured browser tools:
        │          • click(ref, reason)
        │          • type(ref, text, submit?, clearFirst?, reason)
        │          • select(ref, value, reason)
        │          • key(combo, reason)          // Enter, Escape, Tab, ArrowDown, etc.
        │          • scroll(direction, amount?, ref?, reason)
        │          • navigate(url, reason)
        │          • open_tab(url, reason) / switch_tab(tabId, reason)
        │          • wait(ms, reason)
        │          • highlight(ref, note)        // Guide-only / teaching mode
        │          • ask_user(question, options?, kind)  // Choice or safety approval
        │          • finish(summary, evidence)   // Requires verified outcome
        │      - Settles exact OpenAI token usage (or releases hold on verified server error)
        │
        └─► [Action Executor & Verifier (content/executor.js + debugger/input.js)]
               1. Pre-flight check: element still connected, visible, unobstructed, non-sensitive
               2. Safety Classifier (hard client + server guard):
                  - NEVER auto-clicks payment, purchase, final send/post, account/data delete,
                    or fills passwords / OTP / credit card fields → triggers `Needs your OK` card or human handoff
               3. Visual choreography: smooth cursor glide → target ring → real trusted input
                  (uses DOM + Chrome Debugger CDP fallback for stubborn React/SPA/shadow inputs & real clicks)
               4. Post-action verification: detects DOM mutation, URL change, new tab creation, or value update.
                  - If an action had NO observable effect (stale element, overlay blocked click, form didn't submit),
                    reports the exact diagnostic back to the model on the next turn so the AI self-corrects
                    instead of looping or falsely claiming completion.
```

### 4.4 Anti-Stall & Self-Correction Guarantees
1. **Service-Worker-resilient task state:** Every step checkpoint writes to `chrome.storage.session` so MV3 worker suspension never kills an active task.
2. **Seamless navigation & new-tab handoff:** Listens to `chrome.webNavigation` (`onCommitted`, `onCompleted`, `onHistoryStateUpdated`) and `chrome.tabs.onCreated` (linked by `openerTabId`). When a click opens a new tab or navigates, the orchestrator automatically re-attaches the companion overlay and continues from the exact step context without re-asking the user.
3. **Stuck-loop recovery:** Tracks action fingerprints `(url, action, refLabel, outcome)`. If 2 consecutive attempts produce no page change, injects a crisp recovery hint into the next model observation (e.g., scroll to reveal, try alternative element, or fall back to viewport visual grounding) rather than aborting prematurely.
4. **Honest completion verification:** `finish()` must be backed by observed page state (e.g., target page/element/text actually present in the latest observation). If a wall blocks completion (login required, CAPTCHA, paywall), Yogi clearly explains why and hands control to the user with a `완료했어요, 이어서 해줘` (`Done, resume`) button.
5. **Zero scheduled-work code:** No `chrome.alarms` routines, no recurring job storage, no routine UI, no routine API routes.

---

## 5. Gemini-Live-Style Realtime Voice (OpenAI Realtime API)

### 5.1 User Experience
- Clicking the **Voice Orb** in the companion (or pressing the voice shortcut) opens a live, hands-free **Voice Mode** styled in the Grok Bot aesthetic (smooth monochrome-and-accent reactive audio waveform inside the floating pill).
- Feels like **Gemini Live**:
  - **Bidirectional low-latency streaming:** Speak naturally in Korean or English, hear natural spoken responses in real time (~300–600ms turn latency).
  - **Barge-in / interruption:** Speaking while Yogi is talking immediately interrupts Yogi's audio and listens to the new instruction.
  - **Action-capable voice:** The Realtime session has function tools wired directly into the browser harness (`start_browser_task`, `steer_or_stop_task`, `read_current_page`, `answer_approval_card`). Asking *"요기야, 여기서 제일 싼 항공권 찾아줘"* immediately triggers the live browser harness while Yogi narrates concise progress naturally!
  - **Clean privacy & teardown:** Leaving/closing the companion or clicking stop immediately closes the WebRTC/WebSocket session and releases the microphone track (no lingering red mic icon).

### 5.2 Technical Architecture (100% OpenAI API)
1. **Ephemeral Token Minting (`POST /functions/v1/yogi-api` → `action: "realtime_session"`):**
   - Authenticated extension requests a short-lived OpenAI Realtime client secret from Supabase Edge Function (`POST https://api.openai.com/v1/realtime/sessions` or `/v1/realtime/client_secrets` using server-only `YOGI_MODEL_API_KEY` and `YOGI_REALTIME_MODEL`).
   - Enforces the user's account authentication and voice usage guardrails server-side before minting; the user never sees or touches an API key.
2. **Direct WebRTC Audio Session (Offscreen Document / Extension Page):**
   - Uses WebRTC (`RTCPeerConnection` + `oai-events` data channel) between the Chrome extension audio host and OpenAI Realtime API for native echo cancellation, ultra-low latency, and smooth barge-in.
   - Server-VAD (`semantic_vad` or tuned `server_vad`) handles natural turn detection for both Korean and English.
3. **Live Tool Bridge:**
   - Realtime `response.function_call_arguments.done` events dispatch straight to the `background/orchestrator.js` harness, which executes browser steps and streams concise status/result back as `conversation.item.create` (`function_call_output`) so Yogi responds smoothly out loud.
4. **Graceful Fallback:** If microphone permission is denied or network blocks WebRTC, displays a clear non-expert 1-line prompt (never a raw error stack) and keeps text mode working seamlessly.

---

## 6. Clean-Slate Supabase Backend, Google Auth & Preserved Billing/Quota Numbers

> **Freedom & Constraint:** Backend schema and Edge Functions may be rewritten cleanly from scratch and redeployed without legacy cruft, **while strictly preserving every existing price, monthly AI budget, and quota figure**.

### 6.1 Preserved Pricing & Quota Numbers (EXACT PARITY)

| Plan / Resource | Exact Preserved Number | Rule / Reset Behavior |
| --- | --- | --- |
| **Free Plan** | **0원 / 월 10건** (`10` tasks/month; optional server-configurable daily cap if set in policy) | Resets 1st of month 00:00 KST (or 00:00 KST daily if daily mode enabled). 1 user task = 1 request regardless of multi-step clicks/navigations inside that task. Max `33` model calls/task. Verified server-error steps roll back (up to `20` rollbacks / 24h per user). |
| **Yogi Pro (Monthly)** | **월 4,900원** (VAT incl.) · **월 AI 예산 4,500원** (`4,500,000,000` micro-won ledger) | Auto-renews monthly via Groble (`productId` e.g. `f4T5ge`). Unused budget does not roll over. Max `256` browser steps / `515` model calls per task. Stops cleanly if remaining budget cannot cover next step; **zero overage billing**. |
| **Yogi Pro (Annual)** | **연 53,900원** (VAT incl., 1개월 무료 효과) · **매월 AI 예산 4,500원** | Auto-renews annually via Groble (`productId` e.g. `px5G39`). Opens fresh `4,500원` budget each month within the 12-month entitlement window; prorates on partial refund. |
| **Model Token Pricing Ledger (OpenAI Standard, 1 USD = 1,400 KRW)** | Default priced schedule (`gpt-6.2-sol`): Input **2,800원 / 1M**, Cached Input **140원 / 1M**, Output **14,000원 / 1M**, Short-context cap **272,000 tokens**, Max output **4,096 tokens**, Min output reserve **512 tokens** | Configurable via env vars when switching OpenAI models; atomic pre-step reservation via `/v1/responses/input_tokens` + post-step actual settlement. |
| **Operator-Funded Voice / Speech Safety Caps** | Per-user: `4 req/min`, `20 req/day`, `100 req/month` (or equivalent Realtime minute/session budget cap); Global guard: `20 req/min`, `120 req/day`, `2,000 req/month` | Keeps operator voice spend safely bounded while supporting Realtime voice sessions cleanly (Realtime sessions also reserve/meter against account tier & global safety guardrails). |
| **Future Extensible Catalog (`YOGI_AGENT_OFFERS`)** | Supports optional Max tier & one-time trials via env JSON without schema breakage | Compatible with Groble checkout URL + webhook signature verification. |

### 6.2 Clean Backend Architecture (`supabase/`)
1. **Authentication:**
   - Google OAuth via `chrome.identity.launchWebAuthFlow` → Supabase Auth (`https://pkdhonmhnimkehmfdklgkgjieaeiiolc.chromiumapp.org/supabase`).
   - Manifest preserves the stable extension public key so the Chrome extension ID and OAuth redirect URL stay intact.
2. **Database Schema (Clean Consolidated Migrations):**
   - `yogi.entitlements` — current plan (`free` | `pro` | `max`), billing period, renewal/cancel timestamps, committed monthly KRW budget.
   - `yogi.usage_periods` & `yogi.step_reservations` — atomic micro-won ledger & free task counter with `reserve` / `settle` / `rollback` PostgreSQL `SECURITY DEFINER` RPCs (service-role only; strict RLS).
   - `yogi.billing_orders` & `yogi.billing_events` — idempotent Groble webhook processing (`subscription_payment.completed`, refunds, cancel request/completion, renewal failure) keyed by unique order `ref` / `merchantUid`.
   - `yogi.voice_usage` — atomic per-user and global rate/budget guardrails for OpenAI Realtime voice sessions.
   - **Removed completely:** All scheduled-work / routine tables and RPCs.
3. **Edge Functions (Simplified to 2 clean functions):**
   - `supabase/functions/yogi-api`:
     - `GET/POST status` (account, plan, exact remaining quota/budget, reset date, available Groble offers)
     - `POST agent/step` (atomic reserve → OpenAI Responses API → atomic settle/rollback)
     - `POST realtime/session` (atomic voice guard → OpenAI Realtime ephemeral client secret)
     - `POST billing/checkout` (validates offer & mints signed Groble order `ref`)
   - `supabase/functions/groble-webhook`:
     - HMAC signature verification, strict `groble.im` product & amount validation, idempotent entitlement activation/renewal/refund/cancellation.

---

## 7. Landing Page Fix (Mock Examples Only — Preserve Existing Design)

> **Strict Boundary:** Do **NOT** change the landing page's overall aesthetic, palette, typography, layout, hero, or animations. Keep `landing/index.html` design completely intact.

### 7.1 What Changes in `landing/`
1. **Replace Real Wikipedia Screenshots in Scene 1 (`#s-task`, lines 456–463 of `landing/index.html`):**
   - **Remove:** `assets/step-type.png`, `assets/step-results.png`, `assets/step-article.png` (real Wikipedia captures) and the caption `"Chrome에서 요기가 위키백과를 검색한 실제 화면"`.
   - **Replace with:** A crisp, self-contained **HTML/CSS animated mock browser** (using the exact same `.screen > .mock` architecture already proven in Scene 2 `#s-mode`!) depicting a **fictional mock website** (e.g., `encyclopedia.example` / **모두의 백과** — note the CSS & English translations for `모두의 백과` / `고래` / `고래상어` / `고래자리` are ALREADY partially scaffolded in `landing/index.html` & `landing/english.js`!).
   - **3 interactive scroll/click steps inside the mock browser:**
     - **Step 01 (`검색칸에 '고래' 입력`):** Clean mock encyclopedia home (`encyclopedia.example`), Yogi cursor moves to search box, rings it, types `고래` live, and the mini Yogi companion widget (updated to subtly reflect Yogi's crisp new monochrome-glass card look!) shows `"검색칸에 '고래' 입력 중"`.
     - **Step 02 (`바뀐 화면 다시 읽기`):** Autocomplete dropdown smoothly opens (`고래`, `고래상어`, `고래자리`), Yogi reads the newly appeared items and selects `고래` with cursor ring + ripple.
     - **Step 03 (`고래 문서 도착`):** Transitions cleanly to the mock article page (`encyclopedia.example/whale`), highlights the key paragraph, and Yogi companion reports completion (`"고래 문서를 열고 핵심 내용을 확인했어요"`).
   - **Caption:** `"이해를 돕기 위한 예시 화면입니다."` / `"Illustrative demo"` (matching Scene 2).
2. **Audit All Other Landing Assets & Copy:**
   - Check `assets/approval-menu.png` and `assets/share-yogi-cursor-v1.png` — ensure NO real third-party website screenshots remain anywhere in `landing/` or `.github/yogi-landing/` (keep `.github/yogi-landing/` in sync or removed if unused).
   - Remove stale mentions of **`예약 루틴` / `schedule routines`** from the Pricing cards in `landing/index.html` (lines 557–559) and `landing/english.js` (lines 7–10), and make sure the Pricing cards accurately display the preserved prices (**무료 월 10건**, **요기 Pro 월 4,900원 / 연 53,900원 · 매월 AI 예산 4,500원**).

---

## 8. Target Repository Structure (Clean Slate)

```text
yogi/ (single clean `main` repo)
├── docs/
│   ├── intent/yogi-v2-rewrite.md
│   ├── spec/yogi-v2-rewrite.md
│   ├── service-setup.md
│   └── chrome-web-store.md
├── extension/
│   ├── manifest.json              # MV3, stable public key, minimal permissions, no `alarms`
│   ├── _locales/                  # Chrome Web Store ko / en metadata
│   ├── icons/
│   ├── ui/
│   │   ├── tokens.css             # Grok Bot Design System tokens (light + dark)
│   │   ├── components.css         # Pills, glass panels, approval cards, waveforms
│   │   └── motion.css             # Easing, cursor glide, ring draw, shimmer
│   ├── i18n/
│   │   ├── ko.js
│   │   ├── en.js
│   │   └── index.js
│   ├── background/
│   │   ├── index.js               # MV3 service worker entry
│   │   ├── auth.js                # Google OAuth + Supabase session refresh
│   │   ├── api.js                 # Typed client for yogi-api
│   │   ├── orchestrator.js        # Persistent multi-step/multi-tab task harness
│   │   ├── debugger-input.js      # Trusted CDP input fallback
│   │   └── safety.js              # Consequential action & sensitive field guards
│   ├── content/
│   │   ├── index.js               # Shadow DOM mount & message router
│   │   ├── observer.js            # Grounded DOM/ARIA snapshot + ephemeral refs
│   │   ├── executor.js            # Pre-flight verify + cursor choreography + post-verify
│   │   ├── overlay-cursor.js      # HeyClicky cursor, target ring, active page glow
│   │   ├── companion-panel.js     # Grok Bot floating pill, chat, approval cards, voice UI
│   │   └── voice-client.js        # Realtime voice UI bridge
│   ├── offscreen/
│   │   ├── voice.html             # WebRTC host for OpenAI Realtime API audio
│   │   └── voice.js
│   ├── welcome.html / welcome.js / welcome.css   # HeyClicky + Grok Bot first-run tour
│   ├── popup.html / popup.js / popup.css         # Minimal 1-click launcher / status
│   └── settings.html / settings.js / settings.css # Non-expert 4-card settings & plans
├── supabase/
│   ├── migrations/                # Clean consolidated schema & atomic RPCs
│   ├── functions/
│   │   ├── _shared/
│   │   ├── yogi-api/              # Auth, quota, OpenAI Responses, OpenAI Realtime, checkout
│   │   └── groble-webhook/        # Signed Groble subscription lifecycle
│   └── tests/                     # Billing, quota, webhook, and API regression tests
├── landing/                       # Existing landing design preserved; Scene 1 mock fixed
├── scripts/
│   ├── build-extension.mjs        # Deterministic zip packager + manifest validation
│   └── configure_account.py       # Public URL & publishable key injector
└── tests/
    ├── unit/                      # Harness, observer, safety, i18n, billing, Realtime
    └── chrome-e2e/                # Real Google Chrome E2E verification suite
```

---

## 9. Verification & Acceptance Criteria

The rewrite is **NOT done** until every single gate passes:

1. **Repo Hygiene Gate:**
   - Only `main` worktree and `main` / `origin/main` branches exist; `git status` clean; zero broken git references.
2. **Landing Page Gate:**
   - Zero real third-party website screenshots (`step-type.png`, `step-results.png`, `step-article.png` deleted and replaced by interactive mock browser).
   - Existing landing page layout/design unchanged; Korean & English switch (`?lang=ko`, `?lang=en`) both render cleanly on desktop and mobile; zero `예약 루틴` copy remains.
3. **Design System & UX Gate:**
   - Onboarding, popup, floating companion, approval cards, voice overlay, and settings all render exclusively from `tokens.css` (Grok Bot light + dark mode) with zero leaked host-page CSS.
   - Fresh install opens `welcome.html` (never Settings), completes interactive mini-demo smoothly, and lets a non-expert sign in and run a task in < 60 seconds.
4. **Agentic Harness Reliability Gate (Real Chrome E2E):**
   - Zero uncaught console/extension/service-worker errors across all runs.
   - Multi-step task spanning search → click → redirect / new-tab handoff completes end-to-end without arbitrary stalls and verifies outcome before reporting completion.
   - Deliberate mid-task interruption (`Esc` / mouse / `내가 할게요`) pauses cleanly and resumes cleanly on fresh observation.
   - Safety guard blocks auto-clicking payment/send/delete and password fields, showing the `Needs your OK` card instead.
5. **Realtime Voice Gate:**
   - Voice button connects via OpenAI Realtime API ephemeral token, responds in real time (Korean & English), supports barge-in interruption, triggers browser tasks cleanly, and releases microphone immediately on stop/close.
6. **Billing & Quota Parity Gate:**
   - Automated unit + Supabase SQL/Deno tests verify exact preserved numbers: Free `10건/월`, Pro Monthly `4,900원` / Annual `53,900원`, `4,500원/월` micro-won AI budget, Groble webhook idempotency/refunds, rollback on verified 5xx, zero overage, and zero scheduled-work code anywhere in the repo.
