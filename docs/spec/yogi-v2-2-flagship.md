# Specification: Yogi v2.2 Flagship Harness, Dual KRW/USD Monetization, Character Studio, Grok-Bot Landing & Real E2E Demo

- **Status:** Draft v1 (pending user review)
- **Date:** 2026-12-05
- **Source Intent:** [docs/intent/yogi-v2-2-flagship.md](../intent/yogi-v2-2-flagship.md)
- **Target Version:** `2.2.0`
- **Baseline:** `origin/main` @ `c2fa00a` (v2.1.0)

---

## 1. Real-Time Agent Harness Fixes & Grok-Bot Core Features

### 1.1 Safe Markdown View & Copy Controls (`extension/ui/markdown.js`)
- **Problem:** Agent replies currently render with `textContent`, displaying raw `**bold**` and `- list` syntax.
- **Solution:** Add a lightweight, zero-dependency, XSS-safe DOM-based Markdown renderer (`YogiMarkdown.render(text)`) used in both Side Panel (`sidepanel.js`) and On-Page Companion (`companion-panel.js`):
  - Supports headings (`#`–`###`), **bold**, *italic*, ~~strikethrough~~, bullet & ordered lists, Markdown tables, blockquotes, inline `` `code` ``, fenced code blocks (with 1-click Copy button), and safe clickable `https://` / `http://` links (`target="_blank" rel="noopener noreferrer"`).
  - Never uses unsanitized `innerHTML` for untrusted model text (constructs DOM nodes safely and blocks `javascript:` / `data:` URLs).
  - Adds a subtle bottom action bar under every agent bubble (`복사 / Copy`, `다시 시도 / Retry` when applicable).

### 1.2 Interactive `ask_user` Card with Inline Freeform Reply + Composer Routing
- **Problem:** When the agent calls `ask_user` (e.g., asking for a GeoGebra equation or clarification), the card shows only `[진행하기]` / `[직접 할게요]`, with no text field to answer, and typing in the bottom composer starts a brand-new task that loses context.
- **Solution:**
  - Every `choice` / `handoff` / `approval` card renders:
    - Any model-supplied clickable `options` pills (if provided), PLUS
    - An **inline freeform reply input + send button** (`직접 입력해서 답하기...` / `Type your own reply...`) inside the card!
  - Furthermore, if the currently active task is in `status === 'awaiting_approval'` and the user types in the **bottom main composer**, Side Panel / Companion routes that message directly into `YOGI_RESOLVE_APPROVAL` (`decision: 'select', option: typedText`) and appends it to the conversation timeline — preserving the exact running task, tab context, and multi-turn memory!

### 1.3 Persistent Conversation History & Grok-Bot Session Drawer (`extension/background/history.js`)
- **Problem:** Users cannot see, search, reopen, or resume past conversations, and switching tabs or restarting Chrome drops history.
- **Solution:**
  - Persist full conversation threads (`id`, `title`, `tabUrl`, `tabTitle`, `createdAt`, `updatedAt`, `messages`, `plan`, `status`, `summary`) in `chrome.storage.local` (up to 100 recent threads, bounded per thread) AND sync metadata/messages cleanly to Supabase (`yogi.conversations` table via `yogi-api` `history_list` / `history_save` / `history_delete` actions) when signed in so history survives across machines!
  - Add a **Grok Bot History Drawer** button (clock/sidebar icon in Side Panel header):
    - Instant live search filter by title/message content.
    - Grouped by *오늘 / 지난 7일 / 이전* (*Today / Last 7 days / Earlier*).
    - Click any thread to view its full Markdown transcript and **continue the conversation right on the current tab** (passing the last 8 conversation turns in `observation.conversationHistory` so Yogi remembers prior context like equations, preferences, or researched URLs!).
    - Hover/menu actions to **rename** or **delete** a thread.
  - Also pass `conversationHistory` (prior user/agent turns from the active thread) inside `agent_step` observations so follow-up prompts never forget what the user just asked 1 turn ago!

### 1.4 OpenAI Realtime Voice Crash Fix (`extension/offscreen/voice.js` & `extension/sidepanel.js`)
- **Root Cause Found:** In `extension/offscreen/voice.js`:
  1. `case 'input_audio_buffer.speech_started':` unconditionally sent `{ type: 'response.cancel' }` even when no AI response was currently generating.
  2. OpenAI Realtime API returned `{ type: 'error', error: { code: 'response_cancel_not_active', message: 'Cancellation failed: no active response found' } }`.
  3. `case 'error':` treated EVERY Realtime error as fatal and called `cleanup()`, killing the WebRTC call on the user's very first syllable!
- **Fix:**
  - Track `let hasActiveResponse = false` across `response.created` (`true`) and `response.done` / `response.cancelled` (`false`).
  - Only send `{ type: 'response.cancel' }` on `input_audio_buffer.speech_started` when `hasActiveResponse === true`!
  - Treat non-fatal Realtime error codes (`response_cancel_not_active`, `conversation_already_has_active_response`, `input_audio_buffer_commit_empty`) gracefully without calling `cleanup()` or disconnecting the session!
  - Surface live user transcript (`conversation.item.input_audio_transcription.completed`) + AI speech transcript cleanly inside the Side Panel timeline and live voice bar, and add a real-time mic input energy indicator + 1-click mute toggle.
  - Ensure `remoteAudio.muted = false; remoteAudio.volume = 1;` and verify WebRTC ICE/audio tracks cleanly before transitioning state to `listening`.

### 1.5 Freehand `<canvas>` Drawing + Freeform On-Screen Annotations + Crisp Visible Subtitles
- **Canvas Drawing (`draw_canvas` tool in `tools.mjs` + `debugger-input.js` + `executor.js`):**
  - New `draw_canvas(ref?, strokes, reason)` tool enabling Yogi to draw freely directly onto interactive `<canvas>` apps (GeoGebra, Excalidraw, Figma/FigJam, web whiteboards, paint apps)!
  - Each stroke supports either:
    - `type: 'polyline'` (`points: [[x, y], ...]` normalized `0..1` relative to the canvas rect OR viewport CSS pixels) — smooth Catmull-Rom / cubic-interpolated pointer & CDP mouse drag path!
    - `type: 'circle'` (`cx, cy, r`) — automatically sampled into 36 smooth stroke points!
    - `type: 'rect'` / `type: 'polygon'` (`points`) — crisp closed stroke path!
    - `type: 'function_curve'` (`samples: [[x, y], ...]`) — smooth mathematical curves (e.g., cubic functions `y = x^3 - 3x` on GeoGebra)!
  - Executes via trusted CDP `mouseMoved` -> `mousePressed` -> interpolated `mouseMoved` steps -> `mouseReleased` while visually gliding Yogi's cursor along the stroke!
- **Freeform On-Screen Teaching Annotations (`annotate` v2.2 in `overlay-cursor.js`):**
  - Upgrade `annotate` `style` to support:
    - `'box'` (hand-drawn organic rectangle)
    - `'circle'` (hand-drawn organic oval/circle loop)
    - `'underline'` (wavy hand-drawn underline)
    - `'arrow'` (curved hand-drawn arrow pointing from `(fromX, fromY)` or callout offset directly to target control/text!)
    - `'freehand'` (arbitrary normalized SVG `strokes: [[[x, y], ...]]` drawn anywhere on screen!)
    - `'ring'` (crisp focus ring)
  - Support `color` choice (`coral` `#ef4444`, `yogi` `#885cf5`, `obsidian` `#111110`, `emerald` `#00c853`) and `clearPrevious: boolean` (default `true`; `false` lets Yogi layer multiple arrows/boxes/circles on one screen!).
- **Fixing Bottom Subtitle & Cursor Subtitle Visibility:**
  - **Root Cause:** When tasks started from the Side Panel, `Overlay.setDriving(false)` ran after steps or `hidePanel: true` didn't persist captions, AND `yogi-cursor-label` was hidden on short actions or clipped near edges, PLUS `corner-launcher.js` inherited serif fallback fonts on some pages when Pretendard wasn't loaded locally.
  - **Fix:**
    - Force explicit high-legibility system sans font stack (`-apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard', 'Noto Sans KR', 'Segoe UI', sans-serif`) across ALL Shadow DOM hosts (fixes Screenshot #1!).
    - Keep the **cursor action subtitle pill** (`yogi-cursor-label`) high-contrast (`#111110` fill, `#ffffff` crisp `12.5px` text, `1px` subtle white border, drop shadow, viewport-clamped) visible on EVERY pointer action (`click`, `type`, `hover`, `drag`, `draw_canvas`, `annotate`, `highlight`)!
    - Keep the **bottom-center floating dark subtitle pill** (`yogi-caption-pill`) automatically synced with both `annotate(caption)` AND live step narration (`liveStatus` while Yogi is actively working, toggleable via a subtle subtitle toggle in Settings — ON by default!), centered cleanly at `bottom: 24px`, `z-index: 2147483647`, with high-contrast white text (`14.5px`, `font-weight: 550`) and dismiss `×` button!

---

## 2. ChatGPT Dots-Style Character Studio & Pro/Max ChatGPT Pets Compatibility

### 2.1 Built-In Dots Character Customizer (`extension/ui/character-studio.js`)
- Accessible from both **Settings → Character Studio** and a quick avatar badge in the **Side Panel header**.
- Live interactive preview canvas showing the customized character in `idle`, `working`, and `done` states!
- **Customizable Attributes:**
  1. **Name (`name`):** Custom companion name (default `요기` / `Yogi`, max 20 chars; reflected in Side Panel header, corner pill, and system prompt).
  2. **Persona / Tone (`persona`):**
     - Presets: `warm_polite` (따뜻한 존댓말 · 기본), `friendly_casual` (친근한 반말), `concise_pro` (간결한 비서), `energetic_coach` (활기찬 코치).
     - Optional short custom instruction (`customBio`, max 160 chars, injected safely into system prompt without overriding hard safety boundaries!).
  3. **Body Shape (`shape`):** `cursor` (Yogi Cursor), `dot` (ChatGPT-Dots style minimal orb with halo ring), `squircle` (soft rounded companion badge).
  4. **Color Palette (`color`):**
     - **Free presets (4):** Yogi Purple (`#885cf5`), Obsidian (`#111110`), Sky Blue (`#1084fe`), Emerald (`#00c853`).
     - **Pro / Max unlocks:** Coral (`#ff5a36`), Amber Gold (`#f59e0b`), Rose (`#ec4899`), plus **arbitrary custom hex color picker**!
  5. **Eyes & Expressions (`eyes`):** `classic` (세로 눈), `happy` (`^ ^`), `wink` (`; )`), `star` (`★ ★`), `dot` (미니멀 도트).
  6. **Accessories (`accessory`):** `none`, `glasses` (안경), `cap` (모자), `sparkles` (반짝이), `halo` (링) — `none` & `glasses` free, additional accessories unlocked on Pro/Max.
- Character config is stored in `chrome.storage.sync` (`yogiCharacter`) and applied live across **Side Panel avatar**, **Always-On Corner Launcher**, and **Live On-Page Yogi Cursor**!

### 2.2 Pro & Max Exclusive Custom Pet Upload (ChatGPT / Codex Pets v2 Compatible)
- **Gating:** Upload UI is visible to all users with a live showcase preview; actual upload/activation is enforced strictly for `plan in ('pro', 'max')` (verified against live account status + server preference check). Free users clicking Upload see a crisp Pro/Max unlock CTA!
- **Supported Upload Formats (`extension/ui/pet-loader.js` + `extension/content/pet-renderer.js`):**
  1. **ChatGPT / Codex Pets v2 `.zip` package (`.codex-pet.zip` or `.zip` containing `pet.json` + `spritesheet.webp` / `.png`)** OR **multi-file folder drop (`pet.json` + `spritesheet.webp`/`.png`)**:
     - Pure-JS ZIP extractor using standard browser `DecompressionStream('deflate-raw')` (zero external npm bundles, MV3 CSP compliant!).
     - Parses `pet.json` fields: `id`, `name`, `grid` (`cols`, `rows`, `frameWidth`, `frameHeight` — defaults to standard `8 × 11` / `192 × 208` if omitted), `fps`, and state row mappings (`idle`, `running`, `waiting`, `failed`, `review`).
     - Maps Yogi live states -> Pet animation states:
       - `idle` → `idle`
       - `running` → `running`
       - `awaiting_approval` / `paused` → `waiting`
       - `error` → `failed`
       - `done` → `review` (or `idle`)
     - Renders crisp hardware-accelerated sprite-sheet frame animation (`background-position` / `<canvas>` blitter) cleanly inside the **Yogi on-page cursor buddy**, **Corner Launcher**, and **Side Panel avatar**!
  2. **Single-Image / Sprite Sheet Fallback:** Transparent `.webp`, `.png`, `.gif`, or `.svg` (<= 4 MB) automatically accepted as a custom character avatar/cursor buddy.
- Stored locally in IndexedDB (`yogiCustomPetsDb`) and passed to content scripts cleanly as bounded data URLs (never sent to OpenAI or third-party servers!).

---

## 3. Tiered Pricing, Dual Checkout (Korea Groble KRW + Global Polar.sh USD) & Grandfathering

### 3.1 New Tier Matrix (Significantly Cheaper Than $20/mo Competitors, ~1,000 KRW Target Margin)

| Feature | **Free** | **Pro** | **Max** |
| --- | --- | --- | --- |
| **Korea Price (Groble KRW)** | ₩0 | **₩9,900 / 월** · **₩108,900 / 연** (1개월 무료) | **₩19,900 / 월** · **₩218,900 / 연** (1개월 무료) |
| **Global Price (Polar.sh USD)** | \$0 | **\$7.99 / mo** · **\$79.99 / yr** (~2 mos free) | **\$15.99 / mo** · **\$159.99 / yr** (~2 mos free) |
| **Monthly Allowance** | 10 tasks / mo (KST 1st reset) | **₩8,900 AI budget / mo** (8,900,000,000 micro-won, resets on monthly billing anniversary) | **₩18,900 AI budget / mo** (18,900,000,000 micro-won, resets on monthly billing anniversary) |
| **Concurrent Tabs** | 1 active task | **2 concurrent tabs** | **6 concurrent tabs** |
| **Max Steps / Model Calls per Task** | 30 steps / 33 calls | **256 steps / 515 calls** | **512 steps / 1,024 calls** |
| **Realtime Voice Caps (User)** | 4/min · 20/day · 100/mo | **6/min · 40/day · 200/mo** | **12/min · 120/day · 600/mo** |
| **Dots Character Studio** | 4 base colors + basic accessories | Full palette + custom hex + all accessories | Full palette + custom hex + all accessories |
| **Custom ChatGPT Pets Upload** | Preview only | **Enabled** (`.codex-pet.zip` / `pet.json` + sprite) | **Enabled** (`.codex-pet.zip` / `pet.json` + sprite) |
| **7-Day Free Pro Trial** | Eligible once (30 tasks / Pro features) | — | — |

### 3.2 Zero-Disruption Grandfathering & Clear Billing-Cycle Reset UX
- **Existing 4 Groble Subscribers (`f4T5ge` ₩4,900 & `UiUmxn` ₩9,900):**
  - Remain 100% active on their existing Groble subscriptions with zero interruption!
  - Because `yogi.billing_orders` stores each subscriber's exact contracted `product_id`, `price_krw`, `monthly_budget_krw`, and `billing_months`, their renewals continue matching cleanly forever while new signups route to the new v2.2 Pro/Max products!
  - Note on `yogi.usage_periods`: Paid monthly budgets reset automatically on **each billing anniversary renewal** (`paid/<new_merchant_uid>` for monthly renewals, `paid-yr/<merchant_uid>/<sub_idx>` every 1 month for annual subscriptions). Settings and Side Panel explicitly show *"다음 갱신 및 예산 초기화: YYYY.MM.DD"* so users always know the exact reset date.

### 3.3 Provider-Neutral Backend & Polar.sh Global USD Integration
1. **Migration (`supabase/migrations/202612050003_yogi_v2_2_tiers_polar_history.sql`):**
   - `yogi.policy`: add `max_max_concurrent_tasks = 6`, `max_max_steps = 512`, `max_max_model_calls = 1024`, update `pro_max_concurrent_tasks = 2` (so Max clearly unlocks 6-tab parallelism!).
   - `yogi.billing_orders`, `yogi.billing_events`, `yogi.entitlements`: add `provider text not null default 'groble' check (provider in ('groble', 'polar', 'stripe'))`, `currency text not null default 'KRW' check (currency in ('KRW', 'USD'))`, `external_subscription_id text`, `price_minor integer` (USD cents when `currency = 'USD'`, KRW won when `currency = 'KRW'`).
   - `yogi.voice_usage` & `public.yogi_reserve_voice`: scale per-user voice caps dynamically by user plan (`free`: 4/20/100, `pro`: 6/40/200, `max`: 12/120/600; global guardrail preserved).
   - `yogi.conversations` table + `public.yogi_list_conversations`, `public.yogi_upsert_conversation`, `public.yogi_delete_conversation` (`SECURITY DEFINER`, `service_role` only) for synced conversation history.
   - `yogi.user_profiles` table storing optional onboarding goal (`goal_tag`) and paywall exit-offer eligibility (`exit_offer_shown_at`, `trial_reminder_dismissed_at`) so Superwall personalization persists across devices!
   - `public.yogi_apply_polar_event(...)`: idempotent Polar.sh webhook processor handling `subscription.active`, `subscription.updated`, `subscription.canceled`, `subscription.revoked`, `order.paid`, `order.refunded`, mapping USD Pro/Max plans into the exact unified `yogi.entitlements` + micro-won AI budget ledger (`₩8,900` for Pro, `₩18,900` for Max — zero overage guarantee!).
2. **New Edge Function (`supabase/functions/polar-webhook/`):**
   - Verifies Standard Webhooks signature (`webhook-id`, `webhook-timestamp`, `webhook-signature` HMAC-SHA256 using `POLAR_WEBHOOK_SECRET`, 5-minute replay window).
   - Processes Polar subscription & order lifecycle events idempotently via `public.yogi_apply_polar_event`.
3. **Dual Checkout Router (`supabase/functions/yogi-api/billing.mjs` & `handler.mjs`):**
   - `action: 'checkout'` accepts `{ tier: 'pro' | 'max', months: 1 | 12, currency: 'KRW' | 'USD', discountCode?: string }`.
   - **`KRW` (Korea):** Creates `yogi_create_checkout` ref and returns the Groble checkout URL (`?ref=<uuid>`) for the matching new v2.2 Pro/Max monthly or annual Groble product (with optional launch/exit-offer coupon link!).
   - **`USD` (Global):** Calls Polar.sh Checkout API (`POST https://api.polar.sh/v1/checkouts/`) with `product_id`, `metadata: { yogi_order_ref: ref, yogi_user_id: userId }`, `customer_email`, `allow_discount_codes: true`, optional `discount_id` for the exit-intent save offer, and returns the hosted Polar Checkout URL (supports global cards, Apple Pay, Google Pay, automatic VAT/sales tax, and 7-day trials)!
   - **External Account Setup (via Aside):** Operator creates the 4 new Groble products (Pro 9,900 / 108,900, Max 19,900 / 218,900 + optional 20% exit coupon) and configures Polar.sh Starter (\$0/mo) account + 4 USD products (Pro \$7.99 / \$79.99, Max \$15.99 / \$159.99 + webhook endpoint) and saves env secrets to Supabase.

---

## 4. Superwall 4-Stage Monetization & Conversion Flow (`extension/ui/paywall.js`)

Implemented cleanly in pure Grok-Bot monochrome styling (zero scammy dark patterns, full pricing transparency):

1. **Stage 1 — 7-Day Free Pro Trial + Actual Pre-Expiry Reminder:**
   - Eligible users see a prominent **"7일 무료로 Pro 체험하기"** (*"Try Pro free for 7 days"*) button alongside paid plans.
   - Displays the explicit promise: **"체험이 끝나기 2일 전에 미리 알려 드릴게요. 원치 않으면 클릭 한 번으로 무료로 돌아가요."**
   - **Real Reminder Implementation:** Whenever `status.trial === true` and `proUntil - now <= 48 hours`, both Side Panel and Settings render a calm, honest top banner (*"Pro 무료 체험이 N시간 뒤 종료돼요 · 계속 쓰려면 Pro를 선택하거나 그대로 무료로 이어갈 수 있어요"*).
2. **Stage 2 — Exit-Intent Save Offer ("한 번 더 묻기"):**
   - When a Free user opens the Upgrade/Paywall modal (or returns after opening checkout without converting) and clicks Close/`×` for the first time in 14 days, display a clean 1-time Grok-Bot save card:
     - If trial-eligible: *"잠깐! 부담 없이 7일 무료 Pro 체험부터 먼저 써보시겠어요?"* OR *"첫 달 20% 할인 코드로 바로 시작하기"*!
     - If trial already used: *"첫 달 20% 할인 혜택으로 Pro 시작하기"* (applies configured Groble/Polar launch discount link/code).
3. **Stage 3 — Goal-First Multi-Step Paywall & Choice Cards:**
   - Embedded cleanly into **Welcome Tour** and **Upgrade Modal**:
     - **Step A (Goal Selection):** *"요기를 주로 어떤 일에 쓰실 건가요?"* — 4 tactile pills: `반복 웹 업무 자동화`, `자료 조사·요약`, `학습·지오지브라·문서 보조`, `복잡한 사이트 안내`.
     - **Step B (Tailored Value Preview):** Highlights the exact Yogi capabilities matching their chosen goal (e.g., *지오지브라 캔버스 손그림 + 마크다운 요약*, or *최대 6개 탭 동시 자동 실행*).
     - **Step C (Choice Screen):** Currency toggle (`KRW ₩` / `USD $`, auto-defaulted by locale) + Billing interval toggle (`연간 · 최대 2개월 무료` / `월간`) + Clear cards for **7일 무료 체험** / **Pro** / **Max**!
4. **Stage 4 — Personalized Paywall & Retention Copy:**
   - Dynamically pulls the user's saved `goal_tag`, total completed tasks count, saved conversation history count, and custom character name:
     - Upgrade header: e.g., *"‘자료 조사·요약’을 위해 지금까지 N건의 작업을 대신 처리했어요. 한도 걱정 없이 이어가세요."*
     - Downgrade / Cancel confirmation card in Settings: lists the exact personalized perks they would lose (*"월 8,900원 AI 예산, 2개 탭 동시 실행, 나만의 커스텀 펫 캐릭터, 저장된 M개 워크플로우의 여유 한도가 무료 한도(월 10건)로 줄어듭니다"*) before linking to subscription management.

---

## 5. Full `grok.com/product/bot` Visual Unification (Extension + Entire `landing/` Site)

### 5.1 Design System Audit & Extension Polish
- Enforce unified Grok Bot monochrome warm-ivory tokens everywhere:
  - Light: Canvas `#ffffff`, Ivory `#f9f8f5`, Elevated `#fefefc`, Primary Ink `#0a0a0a`, Secondary `#7e7a74`, Hairline `rgba(0,0,0,0.08)`, Single Yogi Accent `#885cf5`, Emerald Done `#00c853`.
  - Dark: Canvas `#0a0a0a`, Ivory `#171717`, Elevated `#262626`, Primary Ink `#f2f2f2`, Hairline `rgba(255,255,255,0.09)`.
- Fix `corner-launcher.js` explicit sans-serif font stack & subtle border polish (resolving Screenshot #1).
- Unify Side Panel, Welcome Tour, Settings, Character Studio, History Drawer, and Paywall Modal under one crisp typography, pill radius, and `cubic-bezier(0.22, 1, 0.36, 1)` motion language.

### 5.2 Complete Redesign of `landing/` (`landing/index.html`, `landing/english.js`, `landing/install-demo.css`)
- **Eliminate pastel rainbow clutter:** Remove `--mint`, `--coral`, `--t-violet`, `--t-mint`, `--t-peach`, `--t-yellow`, `--t-blue`. Rebuild the entire landing page in authentic **`grok.com/product/bot`** editorial minimalism (Light + Dark mode toggle, KO/EN instant switch, generous negative space, crisp 0.5px hairlines, pill CTAs, subtle notched dividers).
- **Page Sections:**
  1. **Minimal Sticky Nav:** Yogi cursor mark + wordmark, anchors (`기능`, `캐릭터`, `요금`, `개인정보`), Language switch (`KO / EN`), Theme toggle, obsidian pill CTA (`Chrome에 추가`).
  2. **Hero + Real E2E Demo Video Stage:** Bold tight-tracked headline, 1-line value proposition, primary CTA (`Chrome에 무료로 추가 · 7일 Pro 체험`), and an elevated Grok-Bot browser window frame playing the **real Chrome E2E HD Demo Video** (`assets/yogi-e2e-demo.mp4`, autoplay muted loop + click-to-unmute/fullscreen controls + clean poster frame).
  3. **Core Capabilities Bento (Warm Ivory + White Inner Cards):**
     - Live Side Panel + Grok Bot Green-Checkmark Checklist & Markdown Answers
     - Freehand `<canvas>` Drawing + HeyClicky Visual Boxes & Subtitles
     - Real-Time Voice & Pro/Max Multi-Tab Parallel Execution (2 tabs / 6 tabs)
     - Safety First: Payments, Sending, Deletions & Passwords Always Wait for Your OK
  4. **Interactive Dots & Custom Pets Character Preview:** Visitors can click colors, eyes, accessories, and preview a live animated character right on the landing page!
  5. **Transparent Global + Korea Pricing Section:** Monthly/Annual toggle + `KRW ₩ / USD $` toggle displaying **Free (`0원` / `\$0`)**, **Pro (`월 9,900원` / `\$7.99`)**, and **Max (`월 19,900원` / `\$15.99`)** with 7-day Pro free trial badge and clear comparison against \$20+ alternatives.
  6. **Footer:** Clean links to Chrome Web Store, Privacy Policy (`/privacy.html`), Feedback (`/feedback`), and GitHub.
- Preserve `landing/googlebf1fa18a6962d850.html`, `landing/vercel.json`, `landing/privacy.html`, `landing/analytics.js`, and zero third-party real-site screenshots! Deploy live to `https://yogi-yogi.vercel.app/` via `vercel --prod`.

---

## 6. Real Chrome E2E HD Demo Video → Landing Page + `harryjaewon@gmail.com` YouTube + Chrome Web Store Draft

### 6.1 Real Chrome E2E Recording Pipeline (`scripts/record_e2e_demo.mjs`)
- Launches **real Google Chrome** (1280×720 / 16:9 HD at 2× crisp rendering) with the actual unpacked Yogi v2.2 extension loaded.
- Uses CDP `Page.startScreencast` (or desktop-quality frame capture synchronized to timestamps) + local `ffmpeg` (`H.264` yuv420p, faststart, crisp text) to record genuine end-to-end extension execution — **zero fake mockups**:
  - **Scene 1 (0–10s):** Opening Yogi Side Panel cleanly + Grok Bot UI & Corner Launcher on a clean interactive web app.
  - **Scene 2 (10–24s):** Running a real browser task → live green-checkmark checklist (`진행 단계`), 32px Yogi cursor gliding & clicking/typing, structured **Markdown view** answer (bold, bullets, table).
  - **Scene 3 (24–38s):** **Freehand `<canvas>` drawing** (plotting a smooth cubic curve on a math canvas) + **HeyClicky hand-drawn red box/arrow annotation** + **crisp floating dark bottom-center subtitle pill**!
  - **Scene 4 (38–50s):** **Dots Character Studio & Custom Pet** switch + **Pro/Max Multi-Tab parallel switcher** + final brand card (`yogi-yogi.vercel.app`).
- Outputs:
  - `landing/assets/yogi-e2e-demo.mp4` (web-optimized <= 8 MB) + `landing/assets/yogi-e2e-demo-poster.png`
  - `dist/yogi-v2-2-e2e-demo.mp4` (full-quality YouTube upload master)
  - Fresh 1280×800 Chrome Web Store screenshots in `dist/cws-screenshots/`.

### 6.2 YouTube Upload & Chrome Web Store Developer Draft Integration (via Aside Browser)
1. **YouTube Studio (`https://studio.youtube.com`) under `harryjaewon@gmail.com`:**
   - Upload `dist/yogi-v2-2-e2e-demo.mp4` to **`harryjaewon@gmail.com`**'s YouTube channel with clean KO/EN title (*"Yogi (요기) — Chrome AI Browser Companion E2E Demo"*), description linking `https://yogi-yogi.vercel.app/`, visibility set to **Public** (required by Chrome Web Store Promo Video embed), and capture the final `https://www.youtube.com/watch?v=...` URL!
2. **Chrome Web Store Developer Dashboard (`klhgppkgfeldolidgodhgfnchoakdbol`):**
   - Upload `dist/yogi-chrome-web-store.zip` (`version: "2.2.0"`, `"key"` stripped, zero `alarms`) into the developer draft (note: if v2.1.0 is still pending review when we reach this gate, check with user before cancelling pending review OR save cleanly as instructed).
   - Paste the `harryjaewon@gmail.com` YouTube URL into **Store listing → Promo video (YouTube URL)** and confirm preview loads cleanly.
   - Upload refreshed 1280×800 Grok-Bot v2.2 screenshots, update KO/EN descriptions with v2.2 features & new KRW/USD pricing, keep Official URL `https://yogi-yogi.vercel.app/`, and save the draft cleanly!

---

## 7. Verification & Acceptance Gates (6 Hard Gates)

The v2.2 flagship release is **NOT complete** until all 6 gates pass:

1. **Harness & Voice Fix Gate (Unit + Real Chrome E2E):**
   - Markdown renderer renders bold/lists/tables/code/links cleanly with zero raw `**...**` and blocks XSS (`javascript:` / `<script>`).
   - `ask_user` cards accept inline typed answers AND bottom composer replies resume the awaiting task cleanly.
   - Conversation history saves, searches, reopens, deletes, and passes multi-turn context into subsequent `agent_step` calls.
   - `offscreen/voice.js` regression test proves `input_audio_buffer.speech_started` with NO active response does NOT send `response.cancel`, and benign `response_cancel_not_active` errors do NOT kill the WebRTC session.
   - `draw_canvas` executes smooth multi-point strokes on an HTML `<canvas>` (verified by non-empty canvas pixel delta in Chrome E2E!), and `annotate` renders freeform box/circle/arrow/freehand + clearly visible dark bottom caption & cursor subtitle pill.
2. **Character Studio & Custom Pets Gate (Unit + Real Chrome E2E):**
   - Dots Character Studio updates name, color, eyes, accessories, and persona live across Side Panel, Corner Launcher, and live cursor.
   - Pure-JS `.codex-pet.zip` loader parses `pet.json` + `spritesheet.webp`/`.png`, maps states (`idle`, `running`, `waiting`, `failed`, `review`), and animates frames on Pro/Max while cleanly gating Free users to preview + upgrade prompt.
3. **Dual Billing, New Tiers & Superwall Paywall Gate (Backend + Unit + Chrome E2E):**
   - SQL migration & backend tests verify Free (10/mo, 1 tab), Pro (₩9,900 / \$7.99, ₩8,900 budget, 2 tabs), Max (₩19,900 / \$15.99, ₩18,900 budget, 6 tabs, 512 steps, higher voice caps), and Polar.sh HMAC webhook idempotency + micro-won settlement.
   - Existing 4 restored Groble v1 subscribers remain 100% intact with zero schema/data loss.
   - Superwall 4 stages verified in Chrome E2E: 7-day trial + 48h pre-expiry reminder banner, exit-intent 1-time save card, 3-step goal-first paywall with KRW/USD + Monthly/Annual toggle, and personalized usage/goal copy.
4. **Grok-Bot Visual Unification Gate (`landing/` + Extension):**
   - `landing/` contains zero pastel rainbow tokens, zero third-party real-site screenshots, passes KO/EN & Light/Dark visual checks in real Chrome with zero broken images/videos, and deploys live to `https://yogi-yogi.vercel.app/`.
   - Corner Launcher font stack verified crisp sans-serif in hostile-CSS Chrome E2E.
5. **Real Chrome E2E HD Demo Video Gate:**
   - `scripts/record_e2e_demo.mjs` generates a valid playable HD `.mp4` from real Chrome extension execution (`ffprobe` confirms 16:9 HD H.264 stream + duration >= 30s), key frames extracted and visually inspected via `read_file`, and embedded smoothly in `landing/index.html`.
6. **YouTube (`harryjaewon@gmail.com`) & Chrome Web Store Draft Gate:**
   - Demo video uploaded to `harryjaewon@gmail.com`'s YouTube channel (verified playable URL).
   - Chrome Web Store developer draft (`klhgppkgfeldolidgodhgfnchoakdbol`) saved with the YouTube Promo Video URL, refreshed Grok-Bot screenshots, Official URL `https://yogi-yogi.vercel.app/`, and `v2.2.0` package (with screenshot proof).
