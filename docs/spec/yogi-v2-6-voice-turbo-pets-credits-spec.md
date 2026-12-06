# Technical Specification: Yogi v2.6.0 — Reliable Wake-Word Live Voice, Confirm-Then-Execute & Turbo Mode, Flicker-Free Custom Pets + Corner Sync, Credits & Weekly Limits + Tiered Top-Up Packs

- **Date:** 2026-12-06
- **Source Intent:** [docs/intent/yogi-v2-6-voice-turbo-pets-credits-intent.md](../intent/yogi-v2-6-voice-turbo-pets-credits-intent.md)
- **Extension Target Version:** `2.6.0`
- **Live Endpoints:**
  - Landing: `https://yogi-yogi.vercel.app/`
  - Supabase Edge Functions: `yogi-api`, `groble-webhook`, `polar-webhook`

---

## 1. Reliable Wake-Word ("요기야" / "Hey Yogi") → Live Voice Surface Routing

### 1.1 Root Causes in v2.5.1
1. **Chrome MV3 Offscreen `SpeechRecognition` stall/reap:** `extension/background/index.js` creates the offscreen doc with `reasons: ['USER_MEDIA', 'WEB_RTC']`, while `extension/offscreen/voice.js` calls `webkitSpeechRecognition` without holding an active `MediaStream`. Chrome MV3 terminates `USER_MEDIA` offscreen documents after ~30 s without an open `MediaStream`, and `webkitSpeechRecognition` inside hidden offscreen documents frequently stalls or fails with `not-allowed` / `service-not-allowed` / `aborted` without surfacing speech.
2. **Unconditional `chrome.sidePanel.open()` failure & wrong surface:** `OFFSCREEN_WAKEWORD_DETECTED` (`extension/background/index.js:1394`) calls `chrome.sidePanel.open({ windowId })` from an async message (which Chrome rejects without a user gesture) and tries to force-open the Side Panel even when the user wants a lightweight on-page Live Voice bar when the panel is closed.

### 1.2 Dual-Engine Reliable Wake Detection (`extension/offscreen/voice.js`, `supabase/functions/yogi-api/handler.mjs`)
- **Active mic stream retention:** When `OFFSCREEN_WAKEWORD_START` runs, first acquire `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })` and keep the track open in `wakeStream` while listening (keeps Chrome's `USER_MEDIA` offscreen doc alive indefinitely and immediately validates mic permission, returning `permission_required` cleanly if denied).
- **Engine A (Primary — Browser SpeechRecognition):**
  - Start `SpeechRecognition` / `webkitSpeechRecognition` (`continuous = true`, `interimResults = true`, `maxAlternatives = 3`, `lang = ko-KR | en-US`). If Chrome supports `rec.start(audioTrack)`, pass `wakeStream.getAudioTracks()[0]`.
  - Feed every interim & final transcript into `YogiWakeWordCore.createWakeWordTracker()`.
- **Engine B (Automatic Fallback — Local VAD + Lightweight OpenAI Wake Check):**
  - Run a lightweight `AudioContext` + `AnalyserNode` RMS energy gate (`150 ms` tick) on `wakeStream` (zero network traffic during silence).
  - Track whether Engine A (`SpeechRecognition`) is actually delivering results (`onstart` + healthy state without `service-not-allowed`/`aborted`/`network` loop, or receiving transcripts when speech bursts occur).
  - If Engine A is unavailable, errors (`service-not-allowed`, `network`, `aborted` ≥ 2 times), or detects ≥ 2 speech bursts with zero `onresult` callbacks, automatically switch to **VAD Burst mode**:
    - Record only the active speech burst (`0.5 s – 2.2 s` WebM/Opus via `MediaRecorder` on `wakeStream`, gated by RMS threshold + 450 ms trailing silence).
    - Send the tiny audio burst to `yogi-api` `action: 'wake_check'` (authenticated, strictly OpenAI `POST https://api.openai.com/v1/audio/transcriptions` with `gpt-4o-mini-transcribe`, prompt hint `"요기야, 요기, Hey Yogi"`, rate-capped to prevent abuse, NOT billed against user's agent task cap).
    - Run the returned transcript through the same `YogiWakeWordCore.matchesWakePhrase()` matcher.
  - On match: immediately stop `wakeStream` + `MediaRecorder` + `SpeechRecognition` so the mic is released cleanly before WebRTC Live Voice acquires it, play the 2-note wake chime, and emit `OFFSCREEN_WAKEWORD_DETECTED`.
- **Permission UX (`extension/sidepanel.js`, `extension/settings.js`):**
  - If mic permission is `prompt` or `denied` when enabling wake-word from Side Panel, open Settings focused on the wake-word card (`#wakeWordSection`) with a one-click **"마이크 권한 허용 및 호출 대기 켜기 / Allow mic & enable wake word"** button that runs `getUserMedia` in the visible extension tab, releases the test track, and immediately calls `YOGI_WAKEWORD_ENABLE`.

### 1.3 Surface Routing on Wake Detection (`extension/background/index.js`, `extension/content/index.js`, `extension/content/companion-panel.js`)
- In `OFFSCREEN_WAKEWORD_DETECTED`:
  - Query active tab in `lastFocusedWindow` (`activeTab`).
  - Determine whether the Side Panel is currently open for `activeTab.windowId` via the existing open-window port tracker (`openSidePanelWindows.has(activeTab.windowId)` / `yogiSidePanelOpenWindows`).
  - **Do NOT call `chrome.sidePanel.open()`** when the Side Panel is closed.
  - **Branch A — Side Panel IS open:**
    - Call `startVoiceSessionForTab(activeTab?.id || null, { surface: 'sidepanel' })`.
    - Broadcast `YOGI_VOICE_EVENT` with `surface: 'sidepanel'` so Side Panel renders its live voice bar & waveform directly.
  - **Branch B — Side Panel IS closed:**
    - Call `startVoiceSessionForTab(activeTab?.id || null, { surface: 'bottom_bar' })`.
    - Ensure the content script overlay is mounted on `activeTab` (if non-restricted URL and host permission granted).
    - Broadcast `YOGI_VOICE_EVENT` with `surface: 'bottom_bar'` to `activeTab`.
    - In `extension/content/companion-panel.js` + `extension/content/index.js`: render a **dedicated compact bottom floating Live Voice Chat dock** (`#yogi-live-chat-dock` inside the Shadow DOM, centered at bottom `bottom: 20px`) showing:
      - Living Yogi avatar (`running` bounce when listening/speaking),
      - Live mic level bars,
      - Rolling user & Yogi live transcript lines,
      - Mute toggle button, Stop (`×`) button, and optional subtle "패널 열기 / Open Panel" icon.
    - Keep the full Side Panel closed and keep the expanded Companion Panel hidden while only the bottom Live Chat dock is active.
    - Hide the bottom Live Chat dock cleanly when the voice session ends (`state === 'ended' | 'error'`) or if the user opens the Side Panel mid-session (seamless handoff to Side Panel).
    - On restricted pages (`chrome://`, Chrome Web Store, PDF) where content scripts cannot inject, still run the audio WebRTC session and show active voice badge on the toolbar icon.

---

## 2. Confirm-Then-Execute Sensitive Actions & Settings Turbo Mode

### 2.1 Root Causes in v2.5.1
1. `supabase/functions/yogi-api/tools.mjs:665` and `realtime.mjs:100` instruct the model to **"NEVER execute / 절대 대신 실행하지 말고"** sensitive actions. Even after the user explicitly asks or clicks Approve on an `ask_user(kind="approval")` card, the model re-reads rule 14 and refuses or asks the user to click manually.
2. `extension/background/safety.js` returns `kind: 'handoff'` (hard block) on `sensitive_field` and re-triggers `consequential_action` on the next step even when the user already approved an `ask_user(kind="approval")` card (double-confirmation / refusal loop).

### 2.2 Normal Mode (Default, `turboMode = false`) — Standard Agent Harness Behavior
- **Prompt update (`supabase/functions/yogi-api/tools.mjs`, `supabase/functions/yogi-api/realtime.mjs`):**
  - Replace rule 14: **Never refuse** a user's requested browser action (sending messages/emails, posting, deleting, submitting forms, checkout/payments, etc.).
  - In Normal mode, either call the target action directly (the client harness will automatically pause and show an approval card bound to that exact action) OR call `ask_user(kind="approval")` with a concise summary.
  - **When `userAnswers` contains an approval for that action, NEVER refuse and NEVER ask again — execute the action immediately and continue the task to completion.**
- **Client safety & approval memory (`extension/background/safety.js`, `extension/background/orchestrator.js`):**
  - In `orchestrator.js`, maintain `state.approvedIntents` (list of recently approved action/question entries + `approvedStepQuota` window when the user approves an `ask_user(kind="approval")` card).
  - When `answerApproval` receives `decision === 'approve'`:
    - If `pending.pendingAction` is present, execute `pending.pendingAction` immediately via `executeActionOnTab` (already implemented) and record the approved signature so follow-up sub-clicks in the same confirmation don't re-block.
    - If `pending.pendingAction` is `null` (model called `ask_user(kind="approval")`), set `state.approvalBypassNextConsequential = true` (valid for the immediately following consequential action step) so the model's next click/submit/type executes immediately without popping a redundant second card!
  - In `safety.js`:
    - When `tool === 'type'` on `isSensitiveElement(target)`: if `args.text` was supplied (user asked Yogi to type it), return `kind: 'approval'` (confirm-then-execute!) rather than a dead-end `handoff`, so clicking Approve actually types the value and continues. Keep `handoff` only when `args.text` is empty / credentials aren't known.

### 2.3 Turbo Mode (`turboMode = true`, default `false`)
- **Storage & UI (`extension/settings.html`, `extension/settings.js`, `extension/sidepanel.html`, `extension/sidepanel.js`, `extension/i18n/`):**
  - Add `turboMode: false` to `chrome.storage.sync`.
  - In Settings (`settings.html` / `settings.js`), add a dedicated **터보 모드 / Turbo Mode** toggle row with clear helper copy:
    - `ko`: `"터보 모드"` / `"결제·전송·삭제를 포함한 모든 작업을 확인 카드 없이 바로 실행합니다."`
    - `en`: `"Turbo Mode"` / `"Execute every action—including sends, deletions, and checkouts—without confirmation cards."`
  - Show a compact `"TURBO"` pill indicator in Side Panel header whenever `turboMode === true` (clicking it jumps to Settings or toggles cleanly).
- **Execution behavior (`extension/background/safety.js`, `extension/background/orchestrator.js`, `supabase/functions/yogi-api/`):**
  - Pass `{ turboMode: Boolean(state.turboMode) }` into `evaluateActionSafety(action, observation, state.mode, state.locale, { turboMode })`.
  - When `turboMode === true`:
    - Still validate `isSafeHttpUrl(args.url)` on `navigate`/`open_tab` (protocol safety only — blocks `javascript:`/`file:` injection).
    - Return `{ allowed: true }` for all `consequential_action`, `sensitive_field`, `ask_mode`, and valid `batch_actions` without pausing!
  - Forward `turboMode: Boolean(state.turboMode)` in `yogi-api` `agent_step` and `realtime_session` payloads. When `turboMode === true`, inject a system directive telling the model that Turbo Mode is enabled: **do not pause for `ask_user(kind="approval")` on consequential actions; execute the user's request end-to-end.**

---

## 3. Custom Pet Upload (Drag & Drop + Freer Formats), Zero-Flicker Sprite Playback & Corner Pet Sync

### 3.1 Root Causes in v2.5.1
1. **Strict format filter & missing drag-and-drop:** `extension/ui/character-studio.js:356` restricts `accept` to `.zip,.codex-pet.zip,.json,.webp,.png,.gif,.svg`, has no drag-and-drop listeners on `.cs-pets-box`, and `pet-loader.js:263` rejects `.jpg`/`.jpeg`/`.avif`/`.bmp`/`.ico` and other browser-supported `image/*` files.
2. **Stale & Korean-only error message:** `character-studio.js:417-428` (`Apply` click) does not clear `uploadError`, leaving a previous red error visible beneath an Active pet; `pet-loader.js` throws hardcoded Korean strings even when locale is English.
3. **Pets Sprite (`unicorn-gundam-chibi`) flickering:**
   - Official ChatGPT/Codex Pets v2 (`spriteVersionNumber: 2`, 8×11 grid, 192×208 cells) uses **only columns 0–5 (6 frames)** on `idle` (row 0), `waiting` (row 6), `running` (row 7), and `review` (row 8) — **columns 6 and 7 are fully transparent**!
   - `pet-loader.js:20-26` hardcoded `frames: 8` on every row AND mapped wrong rows (`running: row 1`, `waiting: row 2`, `failed: row 3`, `review: row 4`), causing `pet-renderer.js` to flash completely blank on columns 6–7 every loop!
   - `pet-renderer.js:536` used CSS `background-image: url("data:...")` and destroyed/recreated the DOM node on every `setState()`, forcing Chrome to re-decode multi-megabyte data URLs and causing visible flash/flicker + subpixel seams.
4. **Corner Pet not reflecting applied custom pet:**
   - `extension/manifest.json` lacks `"unlimitedStorage"`, so `pet-loader.js:325` (`chrome.storage.local.set({ yogiActiveCustomPet: pet })`) can silently fail quota (`try {} catch {}`) for multi-MB sprite packs while IndexedDB succeeds (so Settings shows the pet, but `corner-launcher.js` reads `null` from `chrome.storage.local`).
   - CSS `background-image: url("data:...")` / `<img src="data:...">` inside content-script Shadow DOM can also be blocked by strict host-page CSP (`img-src 'self' https:`).
   - `corner-launcher.js` only reads `chrome.storage.local` at boot without a background IndexedDB fallback or live `YOGI_CUSTOM_PET_UPDATED` push.

### 3.2 Drag-and-Drop & Broad Format Support (`extension/ui/character-studio.js`, `extension/ui/pet-loader.js`, `extension/settings.css`)
- Make `.cs-pets-box` a full **drag-and-drop dropzone** (`dragenter`, `dragover`, `dragleave`, `drop`) with visual dashed-border highlight (`[data-drag-over="true"]`) and helper hint (`"여기에 파일을 끌어다 놓거나 클릭해 업로드하세요"` / `"Drag & drop files here or click to upload"`).
- Support dragging a single image, multiple files (`pet.json` + image), `.zip` / `.codex-pet.zip`, or an unzipped folder (recursively traversing `DataTransferItem.webkitGetAsEntry()` when present).
- Broaden accepted files:
  - Input `accept="image/*,.zip,.codex-pet.zip,.json,.png,.jpg,.jpeg,.jfif,.webp,.gif,.svg,.avif,.bmp,.ico"`.
  - In `pet-loader.js`: accept ANY file where `file.type.startsWith('image/')` or extension matches `\.(?:webp|png|gif|svg|jpe?g|jfif|avif|bmp|ico|tiff?)$/i`. Inside ZIP archives, accept `spritesheet.*` or the largest image entry of any supported image extension.
  - Raise single-file cap to `12 MB` and ZIP cap to `20 MB`; if a standalone image (non-spritesheet, non-GIF) exceeds `512×512`, optionally resize on canvas to max `256×256` WebP/PNG so storage stays fast and crisp.
- Clear `uploadError = ''` on every upload start, `Apply`, `Delete`, and `Switch back to built-in Dots`.
- Return structured error codes from `pet-loader.js` (e.g. `err.code = 'invalid_format' | 'too_large' | 'invalid_zip' | 'missing_sprite' | 'invalid_json'`) and render localized KO/EN messages via `YogiI18n`.

### 3.3 Flicker-Free ChatGPT Pets v2 Sprite Parser & Canvas Renderer (`extension/ui/pet-loader.js`, `extension/content/pet-renderer.js`)
- **Official v2 Default Row & Duration Map (`pet-loader.js`):**
  - `idle`: `{ row: 0, frames: 6, durations: [280, 110, 110, 140, 140, 320] }`
  - `running`: `{ row: 7, frames: 6, durations: [120, 120, 120, 120, 120, 220] }`
  - `waiting`: `{ row: 6, frames: 6, durations: [150, 150, 150, 150, 150, 260] }`
  - `failed`: `{ row: 5, frames: 8, durations: [140, 140, 140, 140, 140, 140, 140, 240] }`
  - `review`: `{ row: 8, frames: 6, durations: [150, 150, 150, 150, 150, 280] }`
- **Smart `pet.json` parsing + automatic alpha blank-cell trimmer (`pet-loader.js`):**
  - Support v2 `pet.json` schemas (`spriteVersionNumber`, `grid` / `atlas` / `cols` / `columns` / `rows` / `frameWidth` / `frameHeight`, `states` / `animations`, `frames`, `durations`).
  - When running in a browser context (`createImageBitmap` / `OffscreenCanvas` / `<canvas>` available), scan each state row's cells for non-zero alpha pixels (`alpha > 8`) and trim trailing completely transparent columns (clamping `frames` to the last non-empty column + 1, minimum 1). Store the trimmed `states` metadata directly on the saved pet object (and also auto-repair previously uploaded pets on render if `spriteVersionNumber` or legacy `frames: 8` with blank trailing cells is detected!).
- **Zero-flicker `<canvas>` renderer (`pet-renderer.js`):**
  - Decode `customPet.dataUrl` into an `ImageBitmap` (cached in a module-level `Map` keyed by `${pet.id}:${dataUrl.length}` so switching states or remounting NEVER re-decodes the image!).
  - Render spritesheet frames onto a DPR-scaled `<canvas>` (`ctx.clearRect` + `ctx.drawImage(bitmap, col * fw, row * fh, fw, fh, 0, 0, canvasW, canvasH)`) driven by per-frame `durations[frame]` (fallback `1000 / fps`).
  - Render standalone static images (PNG/JPG/WEBP/AVIF/BMP) via the same cached `ImageBitmap` → `<canvas>` path (keep `<img>` for animated `.gif` so GIF frame animation plays, with canvas fallback if blocked by CSP).
  - **In-place `setState(nextState)`:** When a custom pet is mounted and `setState` is called, update `livingWrap.dataset.petState` and switch the active sprite row/frame index **in place without clearing `containerEl.innerHTML` or recreating the canvas**.
  - Respect `prefers-reduced-motion: reduce`: render frame 0 of the active row without advancing frames.

### 3.4 Guaranteed Corner Pet & All-Surface Custom Pet Sync
- Add `"unlimitedStorage"` to `extension/manifest.json` `permissions` (no user prompt impact, prevents silent `chrome.storage.local` quota failures on large `.codex-pet.zip` packs).
- In `extension/ui/pet-loader.js`: on `savePetToStore` / `setActivePet` / `deleteStoredPet`, always mirror to `chrome.storage.local[yogiActiveCustomPet]` (logging/propagating any failure cleanly instead of silently swallowing) AND notify background via `chrome.runtime.sendMessage({ type: 'YOGI_CUSTOM_PET_CHANGED', pet })`.
- In `extension/background/index.js`:
  - Handle `YOGI_CUSTOM_PET_CHANGED`: persist `yogiActiveCustomPet` in `chrome.storage.local` if needed and broadcast `{ type: 'YOGI_CUSTOM_PET_UPDATED', customPet, character }` to all tabs so already-open tabs update immediately.
  - Handle `YOGI_GET_ACTIVE_CUSTOM_PET`: return `{ ok: true, customPet, character, isProOrMax }` from `chrome.storage.local` + `chrome.storage.sync`.
- In `extension/content/corner-launcher.js`:
  - Hydrate `customPet`, `character`, and `isProOrMax` from storage + `YOGI_GET_ACTIVE_CUSTOM_PET` fallback on mount.
  - Listen for `YOGI_CUSTOM_PET_UPDATED` in `chrome.runtime.onMessage` as well as `chrome.storage.onChanged`.
  - Avoid destroying/recreating `avatarCtrl` when the same `(character, customPet.id, isProOrMax)` is already mounted (use key diffing just like `companion-panel.js`!).

---

## 4. Universal Credits System, Pro/Max Weekly Limits (Inside Monthly Cap) & Tiered 1-Time Top-Up Packs

### 4.1 Zero Cost Exposure Rule (Everywhere)
- **Internal unit:** `1 credit = 1 KRW internal AI cost = 1,000,000 micro-credits` (keeps existing micro-won OpenAI token settlement math 100% exact with zero overage).
- **User-facing rule:** NEVER display raw won AI cost anywhere (`"4,500원어치"`, `"9,500원어치"`, `"월 AI 예산 8,900원"`, `"₩2,104 / ₩4,500"`, `"남은 AI 예산"`). Display **크레딧 / credits** everywhere across Side Panel, Settings, Paywall, Backend 429 error copy, and Landing Pricing table! (Subscription & pack **checkout prices** remain in ₩ / $ as prices, while **allowances & usage** are strictly in **크레딧 / credits**.)

### 4.2 Plan Credit Allowances & Weekly Cap Structure
| Plan | Checkout Price | Monthly Credit Cap | Weekly Credit Cap (1/4, 7-day reset inside monthly cap) |
|---|---|---:|---:|
| **Free** | ₩0 / \$0 | 10 tasks/mo (unchanged) | None (monthly 10 tasks) |
| **Pro (New & `UiUmxn` normalized)** | ₩9,900/mo · ₩99,000/yr (\$7.99 / \$79.90) | **8,900 credits** | **2,225 credits / week** |
| **Max** | ₩19,900/mo · ₩199,000/yr (\$15.99 / \$159.90) | **18,900 credits** | **4,725 credits / week** |
| **Legacy ₩4,900 Pro (`f4T5ge`/`px5G39`)** | ₩4,900/mo · ₩53,900/yr | **4,500 credits** | **1,125 credits / week** |

- **One-Time Data Normalization (in migration):**
  - Update existing active `UiUmxn` (₩9,900 paid, currently `monthly_budget_krw = 4500`) subscriber rows (`harryjaewon@gmail.com`) in `yogi.entitlements`, `yogi.billing_orders`, and active `yogi.usage_periods` from `4500` → **`8900`** credits (`8,900,000,000` micro-credits) so a ₩9,900 subscriber receives the full 8,900 monthly / 2,225 weekly credit allowance!

### 4.3 Tiered One-Time Extra Credit Packs (Rollover Until Consumed)
| Pack | Price (KRW / USD) | **Pro · Max Credits** | **Free Credits** (~3× cost/credit to anchor Pro!) |
|---|---|---|---|
| **Pack S (Small)** | **₩5,000** / **\$3.99** | **4,500 credits** | **1,500 credits** |
| **Pack L (Large)** | **₩10,000** / **\$7.99** | **9,500 credits** | **3,500 credits** |

- **Unused extra credits NEVER expire** on weekly or monthly reset — they roll over until consumed.
- **When Free hits 10 monthly tasks:**
  - Open the Upgrade Paywall featuring **Yogi Pro (₩9,900/mo · 8,900 credits + all features)** prominently at the top.
  - Below/beside it, offer the **Free 1-time credit packs** (`5,000원 → 1,500 크레딧` / `10,000원 → 3,500 크레딧`) with an explicit value comparison badge (`"Pro 구독이 크레딧당 최대 3배+ 더 알뜰해요"` / `"Pro gives 3×+ more credits per dollar + all features"`).
  - If a Free user purchases a pack anyway, their extra credits unlock continued tasks immediately (deducting actual micro-credit usage per step from `extra_credit_micro`, keeping Free feature caps like 1 tab intact).
- **When Pro / Max hits weekly OR monthly limit:**
  - Show a crisp **"이번 주 크레딧을 모두 사용했어요"** (or monthly) card with the exact reset countdown AND one-click **5,000원 (4,500 크레딧)** / **10,000원 (9,500 크레딧)** top-up buttons (plus Pro → Max upgrade shortcut if on Pro).

### 4.4 Database Schema & Atomic RPCs (`supabase/migrations/202612060005_yogi_v2_6_weekly_credits_topups.sql`)
1. **Extra Credit Wallet & Top-Up Ledger:**
   - Add columns to `yogi.accounts`:
     - `extra_credit_micro bigint not null default 0 check (extra_credit_micro >= 0)`
     - `reserved_extra_micro bigint not null default 0 check (reserved_extra_micro >= 0)`
   - Add columns to `yogi.billing_orders`:
     - `order_kind text not null default 'subscription' check (order_kind in ('subscription', 'topup'))`
     - `pack_id text` (`'pro_s' | 'pro_l' | 'free_s' | 'free_l'`)
     - `credit_grant_micro bigint check (credit_grant_micro is null or credit_grant_micro > 0)`
   - Add columns to `yogi.step_reservations`:
     - `weekly_window_key text`
     - `plan_hold_micro bigint not null default 0`
     - `extra_hold_micro bigint not null default 0`
2. **Weekly Window inside Monthly Window (`yogi.resolve_window`):**
   - For active paid `pro` / `max`:
     - Compute current billing month slice `[m_start, m_end)` (from `period_starts_at`/`period_ends_at` for monthly, or `sub_start`/`sub_end` for annual sub-month).
     - `week_idx := greatest(0, floor(extract(epoch from (p_now - m_start)) / 604800)::integer)`.
     - `w_week_key := w_month_key || '/w/' || week_idx`.
     - `w_week_resets := least(m_start + ((week_idx + 1) * interval '7 days'), m_end)`.
     - `w_month_limit := ent.monthly_budget_krw::bigint * 1000000`.
     - `w_week_limit := floor(w_month_limit::numeric / 4)::bigint`.
     - Read BOTH `yogi.usage_periods` rows (`w_month_key` and `w_week_key`).
     - Expose in `yogi_status` response:
       - `usage`: `{ unit: 'credits', used: weekUsedCredits, limit: weekLimitCredits, resetsAt: w_week_resets, period: 'week', weekly: { used, limit, resetsAt }, monthly: { used, limit, resetsAt }, extraCredits: floor((extra_credit_micro - reserved_extra_micro) / 1e6) }`
       - Keep backwards-compatible fields (`usedMicroKrw`, `limitMicroKrw`, `monthlyBudgetKrw`) internally for backend/tests, while UI strictly formats as `credits`.
   - For `free` / `trial`: keep `unit: 'tasks'` (`used`, `limit`, `resetsAt`) AND expose `extraCredits` so Free users who bought a top-up pack see their remaining credits.
3. **Atomic Dual-Bucket Reserve & Settle (`public.yogi_reserve_step`, `public.yogi_settle_step`):**
   - **Pro / Max:**
     - Compute `plan_avail = max(0, min(week_limit - week_used - week_reserved, month_limit - month_used - month_reserved))`.
     - Compute `extra_avail = max(0, acct.extra_credit_micro - acct.reserved_extra_micro)`.
     - Total `avail = plan_avail + extra_avail`.
     - If `avail < min_micro`: return `{ allowed: false, reason: (month_avail < min_micro ? 'monthly_limit' : 'weekly_limit'), ... }` (with reset timestamp + top-up eligibility!).
     - Allocate `hold = min(max(reserve_micro, min_micro), avail)`: take `plan_hold = min(hold, plan_avail)` from BOTH weekly & monthly `usage_periods.reserved_amount`, and take `extra_hold = hold - plan_hold` from `yogi.accounts.reserved_extra_micro`.
     - On `yogi_settle_step(actual_micro)`: charge `plan_actual = min(actual_micro, plan_hold)` to BOTH weekly & monthly `used_amount` (releasing `plan_hold` from `reserved_amount`), and charge `extra_actual = max(0, actual_micro - plan_actual)` from `extra_credit_micro` (releasing `extra_hold` from `reserved_extra_micro`). On verified OpenAI 5xx rollback, refund both buckets identically.
   - **Free with Extra Credits:**
     - If `new_task` and `period.used_amount >= period.limit_amount` (10 tasks used):
       - Check `extra_avail = max(0, acct.extra_credit_micro - acct.reserved_extra_micro)`.
       - If `extra_avail < min_micro` → return `{ allowed: false, reason: 'monthly_limit', plan: 'free', ... }` (triggers Upgrade Paywall + Free expensive top-up pack).
       - Otherwise reserve `extra_hold` from `yogi.accounts.reserved_extra_micro` and settle actual step cost from `extra_credit_micro`!
4. **Top-Up Checkout & Idempotent Webhook Fulfillment:**
   - Add `public.yogi_create_topup_checkout(p_user_id, p_pack_id, p_product_id, p_price_krw, p_credit_grant_micro, p_provider, p_currency, p_price_minor)` — works for ANY signed-in user (Free, Pro, Max) without blocking `already_pro`.
   - Extend `public.yogi_apply_groble_event` and `public.yogi_apply_polar_event`: when the matched `yogi.billing_orders.order_kind = 'topup'` (or metadata `order_kind === 'topup'`), idempotently insert `yogi.billing_events` and add `credit_grant_micro` to `yogi.accounts.extra_credit_micro` on paid event (and subtract up to balance on refund) **without modifying `yogi.entitlements`**!
   - Edge Function `yogi-api` (`billing.mjs` & `handler.mjs`):
     - Add `action: 'topup_checkout'` accepting `{ packSize: 'small' | 'large', currency: 'KRW' | 'USD' }`.
     - Server resolves the user's current plan (`pro`/`max` → `4,500` / `9,500` credits; `free`/trial → `1,500` / `3,500` credits) so clients cannot spoof paid pack credits while Free!
     - Expose `topupPacks` catalog in `status` response (for the user's current tier + currency) so Settings, Side Panel, and Paywall render accurate prices and credits dynamically.
     - Env vars for Groble (KRW) and Polar (USD) one-time pack products:
       - Groble KRW: `GROBLE_TOPUP_SMALL_PRODUCT_ID`, `GROBLE_TOPUP_SMALL_URL` (₩5,000), `GROBLE_TOPUP_LARGE_PRODUCT_ID`, `GROBLE_TOPUP_LARGE_URL` (₩10,000) (plus optional tier-specific overrides `GROBLE_TOPUP_FREE_SMALL_*` / `GROBLE_TOPUP_FREE_LARGE_*`).
       - Polar USD: `POLAR_TOPUP_SMALL_PRODUCT_ID` (\$3.99), `POLAR_TOPUP_LARGE_PRODUCT_ID` (\$7.99) (plus optional `POLAR_TOPUP_FREE_*`).

### 4.5 UI Updates (Extension + Landing Pricing Section ONLY)
- **Settings (`extension/settings.html`, `extension/settings.js`):**
  - Show **주간 크레딧 게이지** (`예: 820 / 2,225 크레딧 · 다음 주간 초기화 ...`) + **월간 총 사용량** (`예: 2,104 / 8,900 크레딧 · 다음 결제일 ...`) + **추가 크레딧 잔액** (when > 0, `이월 유지`) + **추가 크레딧 충전 버튼** (5,000원 / 10,000원 팩, USD toggle aware).
  - For Free: show `N / 10건` + extra credit balance if > 0.
- **Side Panel & Paywall (`extension/sidepanel.js`, `extension/ui/paywall.js`, `extension/i18n/ko.js`, `extension/i18n/en.js`):**
  - Replace ALL `"AI 예산"`, `"원"` budget displays with `"크레딧"` / `"credits"`.
  - On `weekly_limit` / `monthly_limit` 429 error:
    - Pro/Max → render inline top-up action card (5,000원 4,500 크레딧 / 10,000원 9,500 크레딧) + reset time.
    - Free → open Upgrade Paywall with Pro plan highlighted + secondary Free top-up pack section (`5,000원 1,500 크레딧` / `10,000원 3,500 크레딧`) showing the ~3× Pro advantage.
- **Landing (`landing/index.html` `#pricing` ONLY + `landing/english.js`):**
  - Do NOT touch hero, stage, parade, bento, workflows, or studio sections.
  - Inside `#pricing`:
    - Pro bullet: `월 8,900 크레딧 (주간 2,225 크레딧) · 자동 초과 과금 없음` / `8,900 monthly credits (2,225/week) · No surprise overage`
    - Max bullet: `월 18,900 크레딧 (주간 4,725 크레딧) · 자동 초과 과금 없음` / `18,900 monthly credits (4,725/week) · No surprise overage`
    - Pricing subtitle: `주간·월간 크레딧 한도, 연간 2개월 무료, 7일 무료 Pro 체험.` / `Weekly & monthly credit limits, 2 months free annually, and a 7-day free Pro trial.`
    - Compact **추가 크레딧 팩** callout inside `#pricing`: `필요할 때만 1회성 추가 충전 · Pro·Max 5,000원(4,500 크레딧) / 10,000원(9,500 크레딧) · 미소진분 이월` (EN synced).
    - Verify zero raw won AI budget strings (`8,900원`, `18,900원`, `AI 예산`) remain anywhere on the landing page!

---

## 5. Verification & Tests

1. **Unit & Backend Tests (`./run-tests.sh`):**
   - `supabase/tests/backend.test.mjs`:
     - Weekly cap (1/4) inside monthly cap: reserving up to weekly cap returns `weekly_limit`; advancing 7 days unlocks next 1/4; total across 4+ weeks never exceeds 100% monthly cap.
     - `UiUmxn` normalization to 8,900 / 2,225 credits.
     - Extra credit top-up fulfillment (Groble + Polar, idempotent, does not touch `entitlements`), spillover deduction after weekly/monthly/Free cap, refund/5xx rollback, rollover across weekly & monthly resets.
     - Tiered pack grants: Pro/Max (`4500`/`9500`) vs Free (`1500`/`3500`), server-enforced plan check.
     - `wake_check` endpoint OpenAI boundary & rate limit.
     - `agent_step` / `realtime_session` prompt contract: Normal mode confirm-then-execute (no blanket refusal), Turbo mode direct execution.
   - `tests/unit/v26-voice-turbo-pets-credits.test.mjs`:
     - `safety.js`: Normal mode `sensitive_field` with text → `approval`, `turboMode: true` bypasses consequential/sensitive/ask pauses while still blocking `javascript:` URLs.
     - `pet-loader.js`: v2 row map (`idle` 6f row 0, `running` 6f row 7, `waiting` 6f row 6, `failed` 8f row 5, `review` 6f row 8), broad formats (`.jpg`, `.jpeg`, `.avif`, `.bmp`, `image/*`, `.zip`), localized error codes.
     - `pet-renderer.js`: zero-flicker in-place `setState` (canvas node preserved, no innerHTML teardown).
     - Zero raw won AI budget leak check across `extension/i18n/`, `extension/ui/`, `extension/sidepanel.js`, `extension/settings.js`, `landing/index.html`, `landing/english.js`, and `supabase/functions/yogi-api/`.
     - `manifest.json` version `2.6.0`, has `unlimitedStorage`, zero `alarms`.
2. **Real Chrome E2E (`tests/chrome-e2e/verify-chrome.mjs`):**
   - **Wake-word surface routing:** simulate wake detection with Side Panel closed → verify compact bottom Live Voice chat dock appears on page without opening Side Panel; with Side Panel open → verify Side Panel voice bar activates instead.
   - **Turbo mode toggle & approval continuation:** verify Settings Turbo toggle persists `turboMode`, Side Panel shows indicator, and approving a sensitive action card executes without refusal.
   - **Custom Pet Upload + Corner Pet + Zero Flicker:** drag-and-drop a `.jpg` and a v2 8×11 `.codex-pet.zip` (with transparent cols 6–7 on row 0) onto `.cs-pets-box`; assert 0 stale errors, frame count trimmed to 6 (never renders transparent cols 6–7), canvas preserved across `setState`, and **corner pet on a live web page renders the exact active custom pet**.
   - **Credits UI & Landing Pricing:** assert Settings, Side Panel, Paywall, and Landing `#pricing` display credits (zero `8,900원`/`18,900원`/`4,500원` budget strings) and show both weekly + monthly credit gauges and top-up pack options.
   - Visually inspect screenshots via `read_file` before release.

---

## 6. Release & External Setup

1. Apply Supabase migration `202612060005_yogi_v2_6_weekly_credits_topups.sql` (including `UiUmxn` 9,900 KRW → 8,900 credit normalization) and redeploy `yogi-api`, `groble-webhook`, `polar-webhook`.
2. Create one-time top-up products on Groble (₩5,000 / ₩10,000) and Polar.sh (\$3.99 / \$7.99) and configure Supabase secrets.
3. Bump `extension/manifest.json` → `2.6.0`, verify `./run-tests.sh` + real Chrome E2E pass with 0 errors, deploy `landing/` to Vercel, run `./package-extension.sh --all`, commit & push `main`.
