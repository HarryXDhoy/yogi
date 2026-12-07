# DESIGN.md — Yogi Design Language & Surface Contract

This document is the binding design contract for `extension/` and `landing/`. Audits (`improve-ui`, `baseline-ui`) and visual verification checks evaluate against these rules.

## 1. Visual Direction

- **Reference aesthetic:** Pickle-style editorial minimalism combined with iMessage conversational warmth.
- **Core rule:** Subtract before adding. Every visible badge, divider, card, and toolbar item must earn its space; remove redundant status indicators and decorative chrome.
- **No AI slop:**
  - Never add unrequested multicolor or purple gradients to extension cards, containers, or badges.
  - Never use glow effects as primary affordances.
  - Limit accent color usage to one primary accent role per view.

## 2. Surface Ownership & Token Isolation

| Surface | Governing Stylesheets | Rule |
| --- | --- | --- |
| Extension pages (`sidepanel.html`, `settings.html`, `welcome.html`, `popup.html`) | `extension/ui/tokens.css`, `extension/ui/components.css`, `extension/ui/motion.css`, page-local CSS | Consume `--pk-*` and `--gb-*` tokens only. Never hardcode mismatched palette hexes when a token exists. |
| Injected page overlays (`corner-launcher`, cursor, guide, vault save prompt) | Shadow DOM + `tokens.css` / `components.css` / `motion.css` | Must survive hostile host CSS (`* { color: red !important; font-family: serif !important; }`). |
| Web landing (`landing/index.html`, `privacy.html`, `help.html`, `terms.html`, `docs.html`) | Self-contained `landing/site.css` + page-local CSS inside `landing/` | Never import files from `extension/`. Support Pure-White Light default (`#FFFFFF`) and Dark (`#111113`) plus KO/EN parity. `/study` is deleted. |

## 3. Color & Surface Tokens

From `extension/ui/tokens.css`:

- **Light canvas & ink:**
  - Canvas: `--pk-bg-canvas: #ffffff` (pure editorial white `#ffffff` for primary surfaces & `--pk-surface-solid`)
  - Primary ink: `--pk-ink-primary: #111113`, Body: `--gb-ink-body: #2c2c30`, Secondary: `--pk-ink-secondary: #6e6e73`
  - Primary action button: `--gb-btn-primary-bg: #111113`, `--gb-btn-primary-fg: #ffffff`
  - Selective Frosted Glass (sticky/floating chrome ONLY — header, composer, popovers, minimized voice pill, drawers; NEVER static chat bubbles): `--yogi-glass-bg: rgba(255, 255, 255, 0.78)`, `--yogi-glass-blur: blur(18px) saturate(165%)`
  - Brand accent (single accent): `--gb-accent-yogi: #885cf5` (`--gb-accent-yogi-soft: rgba(136, 92, 245, 0.12)`)
  - Presence / Success: `--pk-presence-green: #34c759` / `--gb-success: #169c52`
- **Dark canvas & ink:**
  - Canvas: `--pk-bg-canvas: #111113`, Solid surface: `--pk-surface-solid: #1a1a1e`, Agent bubble: `#232327`
  - Primary ink: `--pk-ink-primary: #f5f5f7`, Secondary: `--pk-ink-secondary: #a1a1aa`
  - Primary action button: `--gb-btn-primary-bg: #f5f5f7`, `--gb-btn-primary-fg: #111113`
  - Selective Frosted Glass: `--yogi-glass-bg: rgba(24, 24, 27, 0.76)`
  - Brand accent: `--gb-accent-yogi: #a98bff`
- **Popovers & menus (`#spPlusMenu`, modals, tooltips):**
  - Must use opaque or near-opaque surfaces (`--gb-bg-elevated` / `--pk-surface-solid`) so underlying chips or text never bleed through, and must never clip their last item at default viewport heights (`420x780`).

## 4. Typography & Copy

- **Font families:**
  - UI sans: `--gb-font-sans` (`Pretendard Variable`, `Pretendard`, `-apple-system`, `SF Pro Text`, `Apple SD Gothic Neo`, `Noto Sans KR`, sans-serif).
  - Mono: `--gb-font-mono` (`Geist Mono`, ui-monospace, monospace).
  - Never render serif fallbacks (`Georgia`, `Times`) inside extension surfaces, guides, or overlays.
- **Numeric alignment:** Apply `font-variant-numeric: tabular-nums` to prices, credit counters, percentages, and timers.
- **Copy tone:** Concise, warm, plain Korean/English like a capable AI friend. Avoid developer jargon (DOM, selector, JSON, polling, gate IDs) in user-facing UI. Never expose raw Markdown syntax in plain-text surfaces.

## 5. Component & Layout Contracts

1. **Side Panel Header (`.sp-header`):**
   - Left: teammate rail toggle (auto-hidden when `teammates.length <= 1` unless user toggled explicitly), matte-clay Yogi avatar with `#spPresenceDot`, single concise name (`#spBrandTitle`), plus `#spLiveSubline` visible ONLY while actively running.
   - Right: compact icon buttons only (History, New Chat, Invite, Settings). Icon-only buttons MUST have `aria-label`. **Zero credit/plan badges or upgrade pills in the Side Panel header (`#spPlanBtn` hidden).**
   - Hide redundant `#spContextBar` and duplicate Ready/Role pills when idle.
2. **Chat Timeline (`#spTimeline`):**
   - **iMessage bubble style (solid surfaces, zero blur):** User bubbles right-aligned (`--gb-bubble-user-bg`, customizable via `chatBubbleColor`), assistant bubbles left-aligned (`#F2F2F7` / `#232327`), **Tier A** single-line expandable disclosure (`{label} · 18s ›`) for read/search tasks, **Tier B** Pickle-style rounded Live Browser Card for active browser automation (`{이름}의 브라우저`, live viewport thumbnail when secret-safe, `탭 열기` + `직접 하기` + handoff `다 했어요`), and explicit `Approve / Decline` confirmation cards (including checkout price-increase re-confirmation).
   - **Confetti scope:** Task/guide celebration confetti renders strictly inside `#spTimeline` (never leaking onto the host webpage or outside the timeline container).
3. **Composer (`.sp-composer`):**
   - Resting state is a single floating pill (`--pk-radius-pill: 999px`): `+` trigger | single-line `#spInput` | **empty-input Live Voice waveform button** (`#spSendBtn[data-mode="voice"]`, morphing smoothly to Send arrow when text/attachment/quote is present, or Stop square while running).
   - Collapsible frosted Live Voice banner (`#spVoiceBar`) with Minimize/Expand toggle.
   - Removable active chips (selected tool, `TURBO`, `Background`, webpage auto-quote, file attachments) appear above the pill ONLY when active.
   - Never show a permanent bottom status strip (`Background`, `Wake word off`, `?`) by default.
4. **Characters & Branding:**
   - Retain Yogi's 6 core character shapes with ceramic matte soft-clay 3D finish, subtle floor contact shadow, and distinct default friend names (`cursor→요기/Yogi`, `orb→여기/Yeogi`, `clover→거기/Geogi`, `bean→저기/Jeogi`, `squircle→조기/Jogi`, `dome→어디/Eodi`; custom renames preserved).
   - Monochrome minimal Yogi geometric cursor-dot mark (`#111113` Light / `#FFFFFF` Dark).
   - Every stroked SVG annotation/sketch path (`.yogi-sketch-path`) MUST declare explicit `fill="none" stroke-linecap="round" stroke-linejoin="round"` attributes so unstyled frames never flash solid black.
5. **Pricing & Usage Displays:**
   - Every pricing view (`paywall.js`, `settings.html`, `landing/index.html`) initializes with **Monthly billing active (`interval = 1`)** and visually highlights the **Annual switch + discount pill** (`2개월 무료 · 17% 할인` / `2 mo free · 17% off`).
   - Settings displays a quiet **weekly `%` ONLY** summary card (`주간 N% 사용`) and hides full plan/pack grids behind `업그레이드` unless clicked or at 100% weekly limit. **Zero monthly usage bars or counters** anywhere in the UI.
   - Distinguish weekly vs. monthly `429` exhaustion accurately on every modal and inline notice.
6. **Overlays & In-Page Presence:**
   - Never display a draggable dark floating status pill (`Looking at the page...`) over webpages.
   - Corner companion must render cleanly across preset shapes and uploaded custom images/sprites on every permitted `http`/`https` site.
7. **Responsive Landing (`landing/`):**
   - Must have zero horizontal overflow (`scrollWidth <= innerWidth`) at `375px`, `390px`, and `430px` viewports in both KO and EN.
   - Primary mobile tap targets must be `>= 40px` tall.

## 6. Motion & Accessibility

- Animate compositor properties (`transform`, `opacity`) only; never animate layout properties (`width`, `height`, `top`, `left`, `margin`, `padding`).
- Keep micro-interaction transitions `<= 200ms` (`--gb-dur-micro: 160ms`, `--gb-ease: cubic-bezier(0.22, 1, 0.36, 1)`).
- Respect `@media (prefers-reduced-motion: reduce)` across extension overlays, cursor flight, and landing animations.
- Pause off-screen looping animations and never block paste in `<input>` or `<textarea>` controls.
