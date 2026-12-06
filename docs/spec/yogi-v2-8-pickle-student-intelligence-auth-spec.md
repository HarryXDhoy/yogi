# Technical Specification: Yogi v2.8.0 — Pickle/GPT Dots Soft-3D Redesign, Apple Messages Friend UI, Aside-Style Pre-Click Intelligence & Vault Auto-Save, Chat Context & File Attachment, Branded `Yogi` Google OAuth & Student Promo/Onboarding

- **Date:** 2026-12-06
- **Source Intent:** [docs/intent/yogi-v2-8-pickle-student-intelligence-auth-intent.md](../intent/yogi-v2-8-pickle-student-intelligence-auth-intent.md)
- **Extension Target Version:** `2.8.0`
- **Live Endpoints:**
  - Landing & Student Playground: `https://yogi-yogi.vercel.app/`, `https://yogi-yogi.vercel.app/study`
  - Supabase Edge Functions: `yogi-api`, `groble-webhook`, `polar-webhook`
  - Chrome Web Store ID: `klhgppkgfeldolidgodhgfnchoakdbol`
  - Uninstall Survey Google Form: `https://docs.google.com/forms/d/e/1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q/viewform`

---

## 1. Full Pickle / GPT Dots Soft-3D Translucent Design System & Apple Messages Friend-Chat UX

### 1.1 Root Causes & Visual Regressions in v2.7.0
1. **Tool-like monochrome feel:** `extension/ui/tokens.css`, `components.css`, `sidepanel.css`, `settings.css`, and `landing/index.html` follow a flat monochrome Grok-Bot dashboard style rather than a friendly, cute, translucent soft-3D companion aesthetic.
2. **Broken native Paywall toggles (`extension/ui/paywall.js:697-704`):** Paywall currency (`한국 원화` / `Global USD`) and billing cycle (`연간` / `월간`) render `<div class="seg-group"><button class="seg-btn">`, but `.seg-group` and `.seg-btn` are only defined in `extension/settings.css:580-605` — NOT in shared `extension/ui/components.css` — so inside Side Panel they render as raw beveled browser-default gray rectangles.
3. **Dated First-Use Guide box (`extension/content/first-use-guide.js:105-158`):** Hardcoded dark charcoal box with neon purple border (`--yg-bg: rgba(19, 18, 17, 0.94)`) and leaked host serif fallback typography looks jarring on both light and dark pages.
4. **Invisible working & file-creation progress (`extension/background/orchestrator.js:1403-1540`):** While `create_file`, `generate_rich_file` (10–30 s OpenAI Code Interpreter), `generate_image`, or multi-step page actions execute, the user does not see an unmistakable animated Pickle-style live working/file-making card in chat.
5. **Host-page Confetti noise (`extension/background/orchestrator.js:1060-1085`, `extension/content/index.js:686`):** Completion confetti currently injects `content/confetti.js` onto the host webpage tab in addition to Side Panel.
6. **Uniform Voice Picker orb (`extension/ui/voice-picker.js:106-122`):** All 8 voices share the exact same spherical dot orb and single accent color instead of expressing distinct personality through color + geometry.
7. **Buried Feedback link & Vault divider glitch (`extension/settings.html:444`):** Feedback link is hidden at the bottom of the Help tab only, and Settings → Yogi Vault displays a stray mini black horizontal bar below the subtitle.

### 1.2 Global Pickle / GPT Dots Visual Tokens (`extension/ui/tokens.css`, `extension/ui/components.css`, `extension/ui/motion.css`, `extension/sidepanel.css`, `extension/settings.css`, `extension/welcome.css`)
- **Soft-3D, Cute, Simple, Clear, Translucent & Eye-Comfortable Tokens:**
  - **Light Mode:** Soft warm canvas (`#FBFBF9`), translucent frosted surfaces (`rgba(255, 255, 255, 0.78)` with `backdrop-filter: blur(22px) saturate(165%)`), gentle warm ink (`#1F1F23` primary, `#666670` secondary — no harsh `#000` contrast glare), soft layered 3D shadows (`0 10px 30px -8px rgba(31, 31, 35, 0.08), 0 2px 6px rgba(31, 31, 35, 0.04), inset 0 1px 0 rgba(255, 255, 255, 0.85)`), generous radii (`20–26px` cards, `999px` pills).
  - **Dark Mode:** Soft eye-comfortable slate charcoal (`#161619` canvas, `rgba(34, 34, 40, 0.78)` translucent frosted cards with `backdrop-filter: blur(22px) saturate(160%)`, soft white `#F2F2F6` primary ink, `#A0A0AE` muted ink, top inner highlight `inset 0 1px 0 rgba(255, 255, 255, 0.08)` — zero harsh neon borders or pure-black OLED smearing).
  - **Frontier Micro-Interactions (`motion.css`):** Tactile spring curves (`cubic-bezier(0.22, 1, 0.36, 1)`), subtle press scale (`scale(0.97)` on active buttons/pills), smooth opacity+translate enters (`180–260 ms`), strictly honoring `prefers-reduced-motion: reduce`.
- **Shared Segmented Pill Controls (`extension/ui/components.css`):**
  - Move and upgrade `.seg-group` and `.seg-btn` into `extension/ui/components.css` as smooth translucent Pickle pill switches (`padding: 4px; border-radius: 999px; background: var(--pk-surface-subtle)`) with elevated soft-3D active thumb (`[aria-pressed="true"]`). Fixes Side Panel Paywall toggles and unifies Settings segmented switches cleanly.

### 1.3 Apple Messages / Pickle Friend-Chat Side Panel, Live Working & File-Creation Cards, Background UX & Chat-Only Confetti (`extension/sidepanel.html`, `extension/sidepanel.js`, `extension/sidepanel.css`, `extension/background/orchestrator.js`, `extension/content/overlay-cursor.js`, `extension/content/confetti.js`, `extension/content/index.js`)
- **Apple Messages / Pickle Friend Layout:**
  - **Contact-Style Header:** Living cute soft-3D Yogi avatar with live presence dot (`#34C759` green when active/working, soft translucent status subtitle e.g. `"요기 · 작업 중"` / `"Yogi · Working"` or `"요기 · 대기 중"` / `"Yogi · Ready"`), compact New Chat `+`, History, Feedback shortcut icon, and Settings gear. Auto-hide teammate rail when `teammates.length <= 1` (preserved from v2.7).
  - **iMessage-Style Rounded Bubbles:**
    - User messages right-aligned in a soft translucent signature accent bubble (gentle lavender-indigo / user accent tint with crisp readable contrast, soft 3D sheen, rounded `20px` corners with subtle bottom-right tail on group end) plus inline attachment pills when files are attached.
    - Yogi replies left-aligned in soft frosted gray/glass bubbles (`#EFEFF4` light / `rgba(46, 46, 54, 0.85)` dark, rounded `20px` with subtle bottom-left tail), embedding rich interactive cards (approvals, file download cards, citations, permission requests) cleanly inside the chat flow.
  - **iMessage Bottom Compose Bar:** Floating frosted pill composer with left **`+` Attach button** (files/images/PDF), auto-growing rounded text field, live voice mic button, and crisp circular Send / Stop button.
- **Unmistakable Working & File-Creation Status (`liveActivity`):**
  - Extend task state in `orchestrator.js` with `liveActivity: { kind, label, detail, filename?, format?, stepNumber?, startedAt, executionMode, searchMode? }`:
    - `kind` values: `'thinking'`, `'observing'`, `'acting'`, `'searching_bg'`, `'searching_page'`, `'creating_file'`, `'generating_image'`, `'background_running'`, `'awaiting_approval'`.
    - **Before** calling `create_file`, `generate_rich_file`, `generate_image`, `requestWebSearch`, or `executeActionOnTab`, immediately persist & broadcast `liveActivity` (e.g., `kind: 'creating_file'`, `label: 'report.docx 파일 만드는 중...' / 'Creating report.docx...'`, `detail: '서식과 내용을 정리하고 있어요'`). Clear `liveActivity` upon finish/error/stop.
  - Render a **Pickle Inline Live Activity Card** directly at the bottom of `#spTimeline` whenever `task.status === 'running'`:
    - Cute animated breathing soft-3D Yogi orb + live action label + subtle shimmer progress bar + file-type badge when creating a file (`.docx`, `.xlsx`, `.pdf`, `.png`, `.md`, etc.) + elapsed timer + 1-tap `중지 / Stop` pill.
- **Pickle-Style Background Task Experience:**
  - When a task runs in background mode (`executionMode === 'background'` or on another tab while the user browses):
    - Pin a sleek **Pickle Dynamic-Island Live Activity pill** right below the Side Panel header (`"백그라운드 작업 중 · <step label>"` with pulsing green/accent orb, live step counter, `"탭 보기"` deep-link button, and `"중지"` button).
    - Also mirror compact Pickle Dynamic-Island styling onto the draggable top-center on-page status pill (`.yogi-driving-pill` in `overlay-cursor.js`), preserving v2.7 drag-and-drop, viewport clamping, `yogiStatusPillPos` persistence, and double-click reset!
    - Clicking the Dynamic-Island pill or approval notification jumps straight into the chat thread's interactive approval card or active tab.
- **Chat-Only Confetti (`orchestrator.js`, `content/index.js`, `sidepanel.js`, `content/confetti.js`):**
  - Remove webpage-tab confetti injection and firing (`orchestrator.js` no longer injects/messages `content/confetti.js` to host tabs; `content/index.js` stops firing confetti on host pages).
  - Confetti fires **exclusively inside the Side Panel chat container** (`#spTimeline` / `.sp-chat-stage`), bounded by the chat container's rect (`position: absolute; inset: 0; pointer-events: none; overflow: hidden`) whenever `confettiEnabled !== false` and a task completes!

### 1.4 Redesigned First-Use Guide, Per-Voice Color & Shape Picker, Prominent Feedback & Settings Polish
- **Cute Soft-3D First-Use Guide (`extension/content/first-use-guide.js`):**
  - Explicitly enforce modern sans-serif typography on `:host` and all inner Shadow DOM selectors (`font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', 'Segoe UI', sans-serif !important;`) so host serif styles NEVER leak.
  - Replace the harsh black neon box with a **translucent Pickle/GPT-Dots floating speech bubble** that automatically matches Light/Dark theme:
    - Light glass card (`rgba(255, 255, 255, 0.90)` + `blur(24px)` + soft 3D shadow + subtle rounded pointer tail toward Yogi) / Dark glass card (`rgba(30, 30, 36, 0.88)` + `blur(24px)` + subtle hairline inner highlight).
    - Soft pastel pill step indicator (`1 / 3`), friendly headline, 1–2 concise lines, pill-styled `건너뛰기 / Skip` button.
- **Per-Voice Distinct Color & Shape (`extension/ui/voice-picker.js`):**
  - Upgrade all 8 entries in `VOICE_CATALOG` with dedicated `palette` (`primary`, `secondary`, `glow`) and `shape` geometry rendered dynamically on the modal `<canvas>`:
    1. `gentle` (`marin` / 마린): Ocean-sky blue (`#4DA3FF` / `#8CE0FF`) — **Breathing Soft Sphere** (`sphere`)
    2. `calm` (`cedar` / 시더): Soft sage green (`#4DC48E` / `#A8E6CF`) — **Faceted Soft Crystal** (`crystal`)
    3. `bright` (`coral` / 코랄): Warm coral peach (`#FF7A6B` / `#FFB899`) — **Blooming Petal Cluster** (`bloom`)
    4. `warm` (`ash` / 애쉬): Honey amber (`#F5A64B` / `#FFD89B`) — **Floating 3D Torus Ring** (`torus`)
    5. `sage` (`sage` / 세이지): Mint teal (`#38BFA7` / `#9BE8D8`) — **Layered Orbital Rings** (`orbit`)
    6. `verse` (`verse` / 버스): Lavender violet (`#9B7BFF` / `#D6C7FF`) — **Morphing Wave Blob** (`wave`)
    7. `shimmer` (`shimmer` / 시머): Ice cyan (`#44C8F5` / `#B5ECFF`) — **Twinkling Starburst** (`star`)
    8. `alloy` (`alloy` / 알로이): Periwinkle silver (`#7B8CDE` / `#C7D2FE`) — **Rounded Cube Lattice** (`cube`)
  - Smoothly cross-fade palette & geometry when cycling `<` / `>`, tint active pagination pill & subtle ambient glow with the selected voice's color, and animate shape amplitude reactively during cached `voice_preview` playback.
- **Prominent Feedback Link & Vault UI Cleanup (`extension/sidepanel.html`, `extension/settings.html`, `extension/settings.css`, `landing/index.html`):**
  - Add a clean, visible Feedback link (`https://yogi-yogi.vercel.app/feedback`) in:
    1. Side Panel header/quick-action bar (crisp tooltip + accessible label `개선 의견 / Feedback`),
    2. Settings left sidebar footer (permanently visible at the bottom of the sidebar across all 6 tabs, styled as a friendly translucent pill button),
    3. Landing page top nav / footer.
  - Remove the stray mini horizontal `<hr>` / bar below the Settings → Yogi Vault subtitle (`#vaultSection`).

---

## 2. Aside-Style Pre-Click Intelligence, Chat Context Retention, Chat File Attachment, Smart Search Routing & Aside-Style Vault Auto-Save

### 2.1 Root Causes in v2.7.0
1. **Clicking blind without knowing consequences:** `observer.js` omits full destination `href` semantics, `aria-controls`/`aria-haspopup`, form/landmark ownership, and cross-session domain navigation patterns, forcing trial-and-error clicks.
2. **Weak in-chat context retention:**
   - Direct `web_search` in `orchestrator.js` passes only `goal` and `query` — zero `conversationHistory`! Follow-up queries in the same chat lose all prior context.
   - `orchestrator.js:2635, 2893` resets `lastExtractedData` and `lastWebSources` to `null` on every follow-up turn.
   - `openai.mjs:192-211` embeds `conversationHistory` as a small JSON key inside one monolithic user JSON string instead of structured conversation context + thread artifacts/attachments.
3. **No chat file attachment:** Students cannot drop lecture PDFs, assignment sheets, screenshots, or DOCX files into chat for Yogi to read and act on.
4. **Ambiguous search routing:** `isDirectWebSearchGoal()` sends `"구글에서 OO 검색해줘"` / `"유튜브에서 OO 찾아줘"` to background `web_search` even when the user wanted Yogi to search directly on that website in Chrome.
5. **Manual-only Vault entry:** Users must open Settings → Vault and manually type domain/username/password instead of being prompted seamlessly when logging into a website.

### 2.2 Aside-Style Pre-Click Semantic Map & Local Site Memory (`extension/content/observer.js`, `extension/background/site-memory.js`, `extension/background/orchestrator.js`, `supabase/functions/yogi-api/handler.mjs`, `supabase/functions/yogi-api/tools.mjs`)
- **Pre-Click Semantic Map (`extension/content/observer.js`):**
  - For every indexed interactive element (`elements[]` and YAML `ariaTree`), extract and attach deterministic pre-click consequence fields (strictly excluding sensitive inputs/tokens):
    - `href`: concise normalized path or external host (e.g., `/courses/123/assignments`, `docs.google.com/document/...`, `#section`) + `newTab: true` when `target="_blank"`.
    - `ariaControls`, `ariaHaspopup` (`menu` | `listbox` | `dialog` | `tree`), `ariaExpanded` (`true` | `false`), `ariaSelected`, `ariaChecked`, `disabled`.
    - `landmark`: concise parent semantic container (`form`, `dialog`, `nav`, `main`, `toolbar`, `header`) + nearest section heading (`<= 40 chars`).
    - `effectHint`: deterministic predicted outcome tag derived from DOM semantics BEFORE clicking:
      - `'navigates'` (`a[href]` non-hash), `'jumps_section'` (`#hash`), `'opens_menu'` (`aria-haspopup="menu"|"listbox"`), `'opens_dialog'` (`aria-haspopup="dialog"` or modal trigger), `'submits_form'` (`type="submit"` or primary form button), `'toggles'` (`checkbox`/`radio`/`switch`/`aria-expanded`), `'edits_text'` (`input`/`textarea`/`contenteditable`).
  - Optional fast CDP AXTree augmentation: when the Chrome debugger is already attached on a complex/iframe-heavy tab, supplement DOM observation with `Accessibility.getFullAXTree` node roles/states (strictly bounded, graceful fallback to DOM walker).
- **Local Per-Site Memory (`extension/background/site-memory.js`):**
  - Privacy-safe, on-device domain knowledge cache stored in `chrome.storage.local` under `yogiSiteMemory` (LRU max 60 domains, each ≤ 800 bytes; strictly strips emails, passwords, tokens, query secrets, and free-text personal inputs).
  - Schema per registrable host (e.g. `classroom.google.com`, `docs.google.com`, `canvas.instructure.com`, `notion.so`, `geogebra.org`):
    - `{ host, updatedAt, landmarks: [{ label, role, effectHint, pathPattern }], workflows: [{ goalKind, summary, hits }] }`.
  - After a task finishes cleanly (`status === 'done'`), distill the successful high-signal navigation/action pattern (ignoring sensitive tools & personal text) into `yogiSiteMemory`.
  - On subsequent visits to that host, attach compact `observation.siteMemory` (sanitized in `handler.mjs`, ≤ 600 chars) and instruct the model in `tools.mjs` to inspect `effectHint`, `href`, `ariaControls`, and `siteMemory` BEFORE clicking so it predicts consequences accurately on Step 1!

### 2.3 Full Multi-Turn In-Chat Context Retention (`extension/background/orchestrator.js`, `extension/background/history.js`, `supabase/functions/yogi-api/handler.mjs`, `supabase/functions/yogi-api/openai.mjs`)
- **Persistent Thread Context (`orchestrator.js`, `history.js`):**
  - Keep `conversationContext` hydrated across all tasks sharing `conversationId` (including after `reopenConversation`):
    - Carry up to **16 recent messages** (up to `1,400 chars` per turn, tagging generated artifact filenames & cited URLs cleanly).
    - Carry forward `lastExtractedData` (bounded ≤ 4,000 chars), `lastWebSources` (last 8 cited sources), and active `attachments` metadata + extracted text summaries across follow-up messages within the same `conversationId` (only reset when the user clicks **New Chat** or deletes the conversation!).
- **Structured Context in `openai.mjs` (BOTH `agent_step` AND `runWebSearch`):**
  - In `buildResponsesInput` (`agent_step`): emit prior turns from `observation.conversationHistory` as structured prior conversation turns (`role: 'user' | 'assistant'`) BEFORE the final current-step observation message, AND include `observation.attachments` text/images cleanly so the model immediately resolves follow-up pronouns and builds on prior answers!
  - In `runWebSearch` (`web_search`): accept sanitized `conversationHistory` (last 8 turns) and `attachmentsContext` (bounded ≤ 3,000 chars) from `handler.mjs` so follow-up web searches (e.g., *"방금 말한 논문 출판 연도만 알려줘"*, *"첨부한 PDF 주제 관련 최신 기사 찾아줘"*) stay 100% grounded in the active chat!

### 2.4 Chat File Attachment — Direct Reading, Zero Vector DB (`extension/sidepanel.html`, `extension/sidepanel.js`, `extension/background/attachments.js`, `extension/background/orchestrator.js`, `supabase/functions/yogi-api/handler.mjs`, `supabase/functions/yogi-api/openai.mjs`)
- **UI (`sidepanel.html`, `sidepanel.js`, `sidepanel.css`):**
  - Add a Pickle/iMessage **`+` attach button** (`#spAttachBtn`) + hidden `<input type="file" id="spFileInput" multiple>` + drag-and-drop overlay on `#spChatStage` + clipboard image paste inside `#spInput`.
  - Render pending attachments as removable translucent pills above the composer (filename, format badge, size, image thumbnail if image, `×` remove) and as clean file chips inside sent user message bubbles.
- **Client-Side Parsing & Bounds (`extension/background/attachments.js`):**
  - Limits: up to **3 files per message**, max **8 MB raw per file**, max **12 MB total per message** (clear KO/EN inline notice if exceeded).
  - Format handling:
    - **Images** (`image/png`, `image/jpeg`, `image/webp`, `image/gif`): client-side canvas resize to max `1280px` long edge (JPEG/WebP quality `0.84`) → passed as `input_image` alongside the prompt.
    - **Text / Code / Data** (`.txt`, `.md`, `.csv`, `.json`, `.html`, `.js`, `.ts`, `.py`, `.css`, `.xml`): direct UTF-8 read, bounded to `18,000 chars` per file.
    - **DOCX** (`.docx`): lightweight zero-dependency JS ZIP reader (using `DecompressionStream('deflate-raw')` built into Chrome MV3!) extracting clean paragraph text from `word/document.xml`, bounded to `18,000 chars`.
    - **PDF** (`.pdf`): lightweight text-stream extraction first; if extracted text is readable (`>= 120 chars`), pass clean text (up to `18,000 chars`), AND for scanned/visual/math PDFs (`<= 4 MB`), optionally pass base64 `input_file` (`filename`, `file_data: 'data:application/pdf;base64,...'`) directly to OpenAI Responses API!
- **Backend Handling (`handler.mjs`, `openai.mjs`):**
  - Sanitize `attachments` array (strict allowlist of `kind: 'text' | 'image' | 'pdf'`, bounded sizes/counts, zero executable eval) and include inside `agent_step`, `web_search`, and `code_interpreter` (`generate_rich_file`) inputs while preserving exact OpenAI token accounting & zero-overage billing!

### 2.5 Improved Direct Background Search vs On-Page Browser Search (`extension/background/orchestrator.js`, `extension/sidepanel.js`)
- Upgrade `isDirectWebSearchGoal(goal, activeTabUrl, { hasAttachments = false, hasFileEditIntent = false } = {})`:
  - **ALWAYS route to On-Page Browser Control (returns `false`)** when the goal:
    1. Names a specific website/platform or search engine to operate on (`구글에서/구글에`, `네이버에서/네이버에`, `유튜브에서/유튜브에`, `구글 스칼라`, `구글 독스`, `클래스룸`, `노션`, `쿠팡`, `에브리타임`, `위키피디아 열어`, `search on Google/Naver/YouTube/Scholar/Amazon`, `open ...`), OR
    2. Requests visible on-screen action (`브라우저에서 직접`, `화면에서 검색`, `탭 열어서`, `on this site`, `in Chrome`, `in the browser`), OR
    3. Combines attached files with browser editing/submission (e.g., *"이 PDF 보고 구글 독스에 써줘"*).
  - **Route to Fast 1-Call Background `web_search` (returns `true`)** when the goal is a pure fact/concept/study Q&A, summary, comparison, translation, news/weather/price lookup, or text-only question about attached files/prior chat with no browser target!
- **Transparent Search Mode UX (`sidepanel.js`):**
  - Direct search live card clearly states `"웹에서 빠르게 찾는 중 · 백그라운드 검색"` / `"Quick web search"`.
  - Completed direct search answer bubbles include a subtle 1-tap footer chip `"브라우저 탭에서 직접 검색하기 / Search in browser tab"` so users can seamlessly escalate to on-page browsing anytime.

### 2.6 Aside-Style Automatic Vault Save Suggestion (`extension/content/vault-capture.js`, `extension/content/index.js`, `extension/background/vault.js`, `extension/background/index.js`)
- **Login Submission Detection (`extension/content/vault-capture.js`):**
  - Active ONLY on `https:` origins (plus `http://localhost` / `http://127.0.0.1`).
  - Detects real login attempts via:
    1. `<form>` `submit` events containing a non-empty `input[type="password"]` and a nearby username/email input (`input[type="email"]`, `input[type="text"]`, `autocomplete="username"`), OR
    2. `keydown` (`Enter`) inside a non-empty password input, OR
    3. Click on a submit/login button within 5 seconds of a non-empty password input edit (for SPA/React login forms without `<form>` submit).
  - Ignores signup/change-password forms with 2+ distinct password fields (unless matching confirm password) and ignores forms filled programmatically by `YOGI_FILL_VAULT` (cooldown flag `3 s` so Yogi never prompts to save a password it just auto-filled!).
- **Ephemeral Zero-Leak Service Worker Handshake (`background/index.js`, `background/vault.js`):**
  - Content script sends `{ type: 'YOGI_VAULT_OFFER_SAVE', domain, origin, username, password }` to Service Worker.
  - Service Worker checks:
    1. Is `domain` in `yogiVaultExcludedDomains` (`chrome.storage.local`)? → Ignore.
    2. Does an existing decrypted entry for `domain` already match `username` + `password`? → Ignore (no redundant prompt!).
    3. Otherwise: store `{ domain, origin, username, password, createdAt }` strictly in an **in-memory ephemeral Map (`pendingVaultSaveOffers`, 60 s TTL, NEVER written to storage/logs/history/LLM)** keyed by random `offerId`, and send metadata-only `{ type: 'YOGI_SHOW_VAULT_SAVE_PROMPT', offerId, domain, usernameMasked, isUpdate }` to the active tab (persisting across immediate post-login navigation for up to 12 s via `webNavigation.onCompleted` on the same tab/domain so the prompt still appears cleanly right after login redirect!).
- **Pickle/Aside Translucent Floating Prompt Card (`vault-capture.js`):**
  - Shadow DOM card anchored top-right (`top: 16px; right: 16px`), soft translucent 3D glass matching page theme:
    - Cute Yogi key/shield mini-icon, title `"요기 Vault에 저장할까요?" / "Save login to Yogi Vault?"` (or `"비밀번호를 업데이트할까요?"` if `isUpdate`), domain pill + masked account ID, and 3 crisp pill actions:
      - **`저장 / Save`** → sends `{ type: 'YOGI_VAULT_CONFIRM_SAVE', offerId }` → SW encrypts via WebCrypto `AES-GCM` (`saveVaultEntry`), deletes ephemeral entry, shows brief `"이 기기에 암호화 저장됨"` confirmation toast!
      - **`나중에 / Not now`** → sends `{ type: 'YOGI_VAULT_DISMISS_SAVE', offerId }` → purges ephemeral entry.
      - **`이 사이트 제외 / Never`** → adds domain to `yogiVaultExcludedDomains` (manageable/clearable in Settings → Vault) and purges ephemeral entry.

---

## 3. Zero-Error Branded Google OAuth (`Yogi` instead of `zozcmydtvlqinyvevigs.supabase.co`)

### 3.1 Root Cause in v2.7.0
`extension/background/auth.js:153` initiates OAuth against `https://zozcmydtvlqinyvevigs.supabase.co/auth/v1/authorize`, so Google's account chooser displays `"Choose an account — to continue to zozcmydtvlqinyvevigs.supabase.co"`, which looks untrustworthy to new student users.

### 3.2 Direct Google OpenID Connect + Supabase `signInWithIdToken` with Zero-Breakage Fallback (`extension/background/auth.js`, `extension/account-config.js`, `scripts/configure_account.py`)
- **Config (`extension/account-config.js`):**
  - Add optional `googleOAuthClientId` field to `YogiAccountConfig` (populated via `scripts/configure_account.py` / release setup).
- **Branded Direct Flow (`extension/background/auth.js`):**
  - When `cfg.googleOAuthClientId` is a non-empty string ending in `.apps.googleusercontent.com`:
    1. Generate random `rawNonce` (32 bytes base64url) and `hashedNonce = sha256Hex(rawNonce)`.
    2. Build Google OAuth URL `https://accounts.google.com/o/oauth2/v2/auth` with:
       - `client_id: cfg.googleOAuthClientId`
       - `redirect_uri: chrome.identity.getRedirectURL('google')` (`https://klhgppkgfeldolidgodhgfnchoakdbol.chromiumapp.org/google` on CWS)
       - `response_type: 'id_token'`
       - `scope: 'openid email profile'` (**strictly non-sensitive scopes — zero red "Google hasn't verified this app" warning when OAuth Consent Screen is `In Production`!**)
       - `nonce: hashedNonce`
       - `prompt: 'select_account'`
    3. Call `chrome.identity.launchWebAuthFlow({ url, interactive: true })` (works across Chrome, Brave, Arc, Edge — unlike `getAuthToken`!).
    4. Extract `id_token` from redirect URL hash fragment (`#id_token=...`), then exchange with Supabase:
       - `POST ${cfg.origin}/auth/v1/token?grant_type=id_token`
       - Body: `{ provider: 'google', id_token: idToken, nonce: rawNonce }`
    5. Store returned Supabase session via existing `buildSessionRecord` + `writeSession` (`TRUSTED_CONTEXTS` `chrome.storage.local` + existing refresh token lifecycle untouched!).
  - **Automatic Zero-Error Fallback:**
    - If user explicitly cancels the popup (`cancelled`), immediately surface the friendly cancellation message (do NOT open a second popup!).
    - If `cfg.googleOAuthClientId` is missing OR direct Google ID-token exchange fails due to misconfiguration / non-cancellation error (e.g. unpacked local dev extension ID not matching redirect URI or Supabase client ID mismatch), log a concise warning and **automatically fall back to the existing Supabase PKCE OAuth flow** (`signInViaSupabasePkce`) so login NEVER breaks!
- **One-Time External Cloud Setup (Section 6):**
  - Google Cloud Console OAuth Consent Screen: External → **In Production**, App Name = `Yogi`, Privacy Policy = `https://yogi-yogi.vercel.app/privacy`, Homepage = `https://yogi-yogi.vercel.app/`, Authorized Domain = `yogi-yogi.vercel.app`, Scopes = ONLY `openid`, `email`, `profile`.
  - Google Cloud Web OAuth Client ID: add Authorized Redirect URI `https://klhgppkgfeldolidgodhgfnchoakdbol.chromiumapp.org/google`.
  - Supabase Dashboard → Authentication → Providers → Google: add the new Web OAuth Client ID to **Authorized Client IDs** (preserving existing Supabase redirect client ID so fallback also works!).

---

## 4. Student Onboarding Playground, Full Pickle Landing + Mouse-Tracking Footer Yogi Friends, 4-Variant Pickle Student Promo Video, Branding/OG/Store & Research Kit

### 4.1 Student-Relevant Onboarding Guide Destination (`landing/study.html`, `landing/vercel.json`, `extension/welcome.js`, `extension/background/index.js`)
- Create a clean, zero-login **Interactive Student Study & Assignment Playground** at `landing/study.html`, served cleanly at `https://yogi-yogi.vercel.app/study` (already covered by `host_permissions: ["https://yogi-yogi.vercel.app/*"]` — zero permission prompt friction!).
- Designed in the full Pickle / GPT Dots translucent soft-3D style (auto Light/Dark + KO/EN) with 3 realistic student modules in one uncluttered view:
  1. **Classroom Assignment Card** (sample economics/calculus assignment brief + rubric checklist),
  2. **Editable Student Doc Draft** (`contenteditable` Docs-like workspace where Yogi can directly write/format an outline),
  3. **Interactive Function Graph Canvas** (`<canvas>` showing `f(x) = x³ - 3x` where Yogi can explain and draw the derivative `f'(x) = 3x² - 3` live!).
  - Plus subtle quick-launch chips at top to jump into real **Google Docs**, **Google Classroom**, or **GeoGebra** after trying Yogi!
- On onboarding completion (`welcome.js` → `YOGI_START_FIRST_USE_GUIDE`), open `https://yogi-yogi.vercel.app/study?lang=ko|en` in a new active tab and start the redesigned soft-3D First-Use Guide immediately!

### 4.2 Full Pickle / GPT Dots Landing Page & Mouse-Tracking Footer Yogi Friends (`landing/index.html`, `landing/english.js`, `landing/language.js`)
- **Complete Pickle / GPT Dots Soft-3D Translucent Overhaul:**
  - Warm eye-comfortable Light (`#FBFBF9`) and soft Dark (`#161619`) surfaces, gentle pastel ambient blobs, frosted translucent glass cards, pillowy soft-3D buttons/badges, frontier-smooth spring micro-interactions, automatic OS theme (`prefers-color-scheme`) & browser language (`navigator.languages`) detection with manual overrides preserved.
  - **General Student-Friendly Copy (100% KO/EN parity):**
    - Frame Yogi broadly as **학생들의 공부·과제·조사·문서 작성 등 모든 웹 작업을 대신 끝내주는 크롬 AI 친구** (*"Your AI friend in Chrome that handles study, assignments, research, and any web task for you"*) — showcase vivid examples naturally without locking product descriptions narrowly into only 2 use cases!
    - Preserve exact `#pricing` tiers, weekly/monthly credits, and KRW/USD figures accurately (zero internal cost leaks).
- **Interactive Footer Yogi Friends (`#footerYogiFriends`):**
  - At the bottom of the landing `<footer>`, render a charming lineup of **5 distinct cute soft-3D Yogi friends** peeking/resting side-by-side along the footer baseline (e.g., Lavender Cursor Yogi, Sky-Blue Round Dot, Mint Sage Buddy, Coral Peach Star, Butter-Cream Squishy Ghost — crafted in clean scalable SVG/CSS soft-3D radial shading & highlights).
  - **Real-Time Mouse-Tracking Eyes:** A single lightweight `pointermove` listener (`requestAnimationFrame`-throttled) computes the vector from each Yogi friend's eye center to the cursor and translates each pupil smoothly inside its eye socket (`maxOffset ~3.5px`), paired with staggered natural blinking animations and a playful gentle bounce/tilt when hovering an individual Yogi! Respects `prefers-reduced-motion: reduce` (renders adorable centered gaze without motion).

### 4.3 Pickle-Style 4-Variant Student Promo Video (`scripts/render_promo_video.mjs`, `landing/assets/`)
- Redesign `scripts/render_promo_video.mjs` completely in the **Pickle / GPT Dots soft-3D translucent aesthetic** across all 4 variants (`ko-dark`, `ko-light`, `en-dark`, `en-light`, plus backwards-compatible `yogi-e2e-demo.mp4` / `-poster.png`, `< 1.5 MB` each), cutting minor filler features and focusing strictly on **3 flagship student scenes + general outro**:
  1. **Scene 1 — Interactive Graph Explanation + Deep Derivative Sketching (`0–5.5 s`):**
     - Student asks in the Apple-Messages chat to understand `f(x) = x³ - 3x` and see its derivative.
     - Yogi explains cleanly on screen AND **actively sketches the derivative curve `f'(x) = 3x² - 3` directly onto the graph canvas** with smooth animated stroke, critical point callouts (`x = -1, +1`), and slope annotations!
  2. **Scene 2 — Google Classroom → Google Docs Autonomous Assignment (`5.5–11.5 s`):**
     - Yogi opens a Google Classroom assignment brief, moves smoothly to Google Docs, and drafts/formats a clean structured assignment report while the Pickle Live Activity card & Dynamic-Island pill show live progress!
  3. **Scene 3 — Chat File Drop → Research & Complete Deliverable (`11.5–16.5 s`):**
     - Student drops `lecture-week4.pdf` directly into the iMessage chat bar → Yogi reads the PDF, pulls cited web info, fills/generates the finished assignment, and celebrates with **chat-only confetti**!
  4. **Scene 4 — General All-Purpose Student Friend Outro (`16.5–20 s`):**
     - Cute soft-3D Yogi friends lineup + clean general headline (*"크롬에서 해야 할 모든 것, 요기에게 말만 하세요"* / *"Whatever you need done in Chrome, just tell Yogi"*).

### 4.4 Brand Logo, OG Link Preview, Concise CWS Overview, Enhanced Safe Browsing Hygiene, Bilingual Uninstall Form & Student Discovery Research Kit
- **New Cute Soft-3D Brand Logo (`scripts/generate_brand_assets.mjs` → `extension/icons/icon-{16,32,48,128}.png`, `landing/assets/logo.png`):**
  - Replace the flat black-outlined purple cursor with a **sculpted soft-3D Pickle / GPT Dots Yogi mascot icon** (pillowy rounded purple-to-lavender 3D gradient body, top specular sheen, soft ambient drop shadow, bright friendly expressive eyes, crisp readability at 16px, 32px, 48px, and 128px).
- **New OG Link Preview (`landing/assets/share-yogi-v28.png` 1200×630 + `landing/index.html` OG/Twitter tags):**
  - Generate a clean, high-contrast Pickle soft-3D 1200×630 share card (`share-yogi-v28.png`) featuring the new Yogi character, friendly Apple-Messages mini preview, and general tagline (replacing outdated `share-yogi-cursor-v1.png` `"어디를 눌러야 할지 바로 가리켜요"`).
  - Update `og:title`, `og:description`, `og:image`, `twitter:title`, `twitter:description`, and `twitter:image` in `landing/index.html` to reference `https://yogi-yogi.vercel.app/assets/share-yogi-v28.png` and clean general copy (cache-busting KakaoTalk/Slack/Discord immediately).
- **Concise Chrome Web Store Overview (`docs/chrome-web-store.md`):**
  - Rewrite KO and EN Chrome Web Store Overviews into ultra-scannable, clean, general copy (~120–160 words, 3 crisp bullet highlights instead of dense paragraphs), reflecting the new AI-friend positioning without boxing Yogi into only 2 narrow examples.
- **Chrome Web Store Security & Enhanced Safe Browsing Hygiene:**
  - Verify `extension/manifest.json` stays at version `2.8.0` with minimal `host_permissions` (`supabase.co`, `api.openai.com`, `yogi-yogi.vercel.app`), `optional_host_permissions` for general web pages, `unlimitedStorage`, and zero `alarms`.
  - Sync `landing/privacy.html` & CWS Privacy Practices (explicitly noting local-only encrypted Vault, local site memory with zero PII, direct chat file parsing, and basic `openid email profile` Google login).
  - Submit CWS **Featured** badge self-nomination via Aside during release (the official Google path to accelerate Enhanced Safe Browsing trust for new extensions!).
- **Bilingual Uninstall Google Form:**
  - Update every heading, description, question, and option in the live Google Form (`1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q`) via Aside so **English sits directly above Korean** on every single item:
    - Title: `Tell us why you uninstalled Yogi\n요기를 삭제하신 이유를 들려주세요`
    - Description: `Thank you for trying Yogi. Feel free to answer either question, or just close this tab. Your feedback helps us make Yogi better.\n요기를 써 주셔서 고맙습니다. 두 질문 중 편한 것만 답해 주세요. 답하지 않고 이 탭을 닫으셔도 됩니다. 남겨 주신 의견은 요기를 개선하는 데 사용합니다.`
    - Q1: `What was the main reason you removed Yogi?\n요기를 삭제한 가장 큰 이유는 무엇인가요?` with bilingual options (`Yogi couldn't finish the task I asked for. / 요기가 부탁한 일을 끝까지 해내지 못했어요.`, etc.)
    - Q2: `What would make you want to use Yogi again?\n요기를 다시 쓰고 싶어지려면 무엇이 달라지면 좋을까요?`
    - Footer: `Thank you! 😊 / 감사합니다! 😊`
- **Student Validation Research Kit (`docs/research/student-homework-discovery-guide.md`):**
  - Ready-to-post short survey copy (KO for 에브리타임/오르비/오픈채팅, EN for Reddit `r/college`, `r/GetStudying`, Discord study servers) + 10-minute 1:1 Mom-Test interview guide explicitly structured around the user's 4 core questions:
    1. Which AI tools students currently use for assignments & exact copy-paste workflow,
    2. Whether they know AI can directly control their browser/computer,
    3. How frequently they use Agentic AI tools today,
    4. Whether they know what "Agentic AI" is — sequenced naturally from past behavior first to avoid leading bias.

---

## 5. Verification & Tests

1. **Unit & Backend Tests (`./run-tests.sh`):**
   - `supabase/tests/backend.test.mjs`:
     - `agent_step`: preserves structured multi-turn `conversationHistory`, sanitizes `siteMemory` and `attachments` (`text`/`image`/`pdf`), enforces size/count limits, and keeps exact token settlement & zero-overage invariants.
     - `runWebSearch`: accepts & forwards `conversationHistory` + `attachmentsContext` for contextual follow-up searches.
     - `tools.mjs`: instructs inspecting `effectHint`, `href`, `ariaControls`, and `siteMemory` before clicking.
   - `tests/unit/v28-pickle-student-intelligence-auth.test.mjs`:
     - **Design & UI:** `.seg-group`/`.seg-btn` defined in shared `components.css`; Side Panel renders Pickle/iMessage bubbles, inline `liveActivity` card for `creating_file`/`generating_rich_file`/`searching_bg`, Dynamic-Island background task pill, prominent Feedback links, and chat-only confetti (zero host-tab confetti calls in `orchestrator.js` / `content/index.js`); `first-use-guide.js` enforces sans-serif font stack & translucent light/dark glass; `voice-picker.js` assigns 8 distinct palettes & 8 distinct canvas shapes across all 8 voices.
     - **Intelligence & Context:** `observer.js` outputs `href`, `ariaHaspopup`, `ariaControls`, `landmark`, and `effectHint`; `site-memory.js` stores/distills/caps domain memory with zero PII/passwords; `orchestrator.js` carries `conversationHistory`, `lastExtractedData`, `lastWebSources`, and `attachments` across same-thread follow-ups; `attachments.js` validates limits and extracts text/DOCX/image/PDF payloads cleanly; `isDirectWebSearchGoal` separates site-targeted browser searches (`"구글에서 검색해줘"`, `"유튜브에서 찾아줘"`) from pure background `web_search`.
     - **Vault Auto-Save:** `vault-capture.js` + SW `YOGI_VAULT_OFFER_SAVE` detects login submit, skips excluded domains & identical saved entries, stores candidate strictly in ephemeral SW memory (never in storage/history/LLM), encrypts via AES-GCM on confirm, and clears ephemeral memory on confirm/dismiss.
     - **Branded Google OAuth:** `auth.js` builds `accounts.google.com/o/oauth2/v2/auth` with `scope: 'openid email profile'`, SHA-256 `nonce`, exchanges via `grant_type=id_token`, respects user cancel, and automatically falls back to Supabase PKCE OAuth on config/provider error.
     - **Landing, Promo & Branding:** `landing/study.html` exists and is wired to onboarding finish; `landing/index.html` includes `#footerYogiFriends` eye-tracking markup/script, `share-yogi-v28.png` OG tags, general student copy, 100% KO/EN parity; all 4 Pickle promo MP4s + posters + `share-yogi-v28.png` + new soft-3D icons exist; `manifest.json` is `2.8.0`, zero `alarms`, zero hardcoded local paths/emails.
2. **Real Chrome E2E (`tests/chrome-e2e/verify-chrome.mjs` — Gates A–J):**
   - Preserve all existing Gates A–I (updating assertions where v2.8 intentionally improves UI, e.g. `/study` onboarding URL & chat-only confetti) and add **Gate J**:
     - **J1 (Pickle Side Panel, Live Working/File Card, Background Dynamic-Island, Chat-Only Confetti & Paywall Toggles):** Verify Side Panel iMessage bubble layout, active file-creation `liveActivity` card, Dynamic-Island background pill, Paywall `.seg-btn` styled pill computed styles (NOT native gray border!), Feedback button visible in Side Panel & Settings sidebar, and verify completion confetti mounts ONLY inside `#spTimeline` with `0` `[data-yogi-confetti]` canvases on the host webpage!
     - **J2 (Soft-3D First-Use Guide on `/study` + 8-Voice Distinct Color/Shape Picker):** Open `/study`, verify soft-3D guide bubble computes sans-serif font & translucent surface, open Voice Picker modal and cycle through voices verifying distinct color/shape canvas output & zero console errors.
     - **J3 (Aside Pre-Click Semantics, Chat File Attachment, Context Retention & Search Routing):** Verify `observer.js` emits `effectHint`/`href`/`landmark` on test fixture, attach a sample `.txt`/`.png` file in Side Panel composer and verify attachment pill + payload forwarding, verify direct vs on-page search routing & escalation chip.
     - **J4 (Aside-Style Vault Auto-Save Prompt):** Submit a mock HTTPS/localhost login form → verify floating translucent `"요기 Vault에 저장할까요?"` card appears → click Save → verify encrypted entry saved in `chrome.storage.local` (never plaintext!) and re-submitting identical credentials does NOT re-prompt!
     - **J5 (Full Pickle Landing, Mouse-Tracking Footer Yogi Friends, 4-Variant Student Promo & OG/Logo):** Load `landing/index.html`, move pointer across `#footerYogiFriends` and assert pupil transform offsets track cursor coordinates smoothly; verify 4-variant Pickle promo video swap across `ko/en × dark/light`; verify `share-yogi-v28.png` and new soft-3D `logo.png` load cleanly with `HTTP 200` and `0` console/SW errors.
   - Visually inspect Gate J screenshots, new logo, `share-yogi-v28.png`, and promo video keyframes via `read_file` before release!

---

## 6. Release & External Setup

1. Generate new soft-3D icons (`extension/icons/icon-{16,32,48,128}.png`, `landing/assets/logo.png`), new OG preview (`landing/assets/share-yogi-v28.png`), and render all 4 Pickle student promo videos (`node scripts/render_promo_video.mjs --all`); visually inspect every generated asset via `read_file`.
2. Set up Branded Google OAuth via Aside (Google Cloud Console OAuth Consent Screen `In Production` + App Name `Yogi` + `openid email profile` + Web OAuth Client redirect `https://klhgppkgfeldolidgodhgfnchoakdbol.chromiumapp.org/google` + Supabase Authorized Client IDs), write `googleOAuthClientId` into `extension/account-config.js`, and verify zero-warning login (with PKCE fallback tested).
3. Redeploy `yogi-api` (`supabase functions deploy yogi-api --project-ref zozcmydtvlqinyvevigs --no-verify-jwt`).
4. Update the live Uninstall Google Form (`1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q`) via Aside with English directly above Korean on every heading, question, and option.
5. Bump `extension/manifest.json` → `2.8.0`, verify `./run-tests.sh`, `node scripts/build-extension.mjs`, and `node tests/chrome-e2e/verify-chrome.mjs` (Gates A–J) pass with 0 console/SW errors.
6. Deploy `landing/` (with Pickle redesign, `/study`, `#footerYogiFriends`, new logo, `share-yogi-v28.png`, 4 Pickle promo videos) to Vercel (`https://yogi-yogi.vercel.app/`), run `./package-extension.sh --all`, commit & push `main`.
7. Upload `dist/yogi-chrome-web-store.zip` (v2.8.0), update CWS Store Icon (new soft-3D 128px logo), concise KO/EN Overview, updated screenshots/promo, and submit CWS **Featured** badge self-nomination via Aside.
8. Save the ready-to-use student validation survey & 1:1 interview kit in `docs/research/student-homework-discovery-guide.md`.
