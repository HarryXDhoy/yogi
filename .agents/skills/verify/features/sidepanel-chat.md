# Side Panel Chat & Composer

The Yogi Side Panel is the primary conversation surface where users chat with Yogi, select tools or attach files from `+`, toggle Turbo/Background modes, view live task cards, open the Invite modal, and receive account-aware credit-exhaustion popups.

## Sub-features

- `sp-minimal-header` renders the minimalist header with Yogi avatar, `#spBrandTitle`, `#spInviteBtn`, and zero redundant status chips or monthly usage counters.
- `sp-plus-menu` opens `#spPlusMenu` on clicking `#spAttachBtn` without viewport clipping or background bleed-through.
- `sp-composer-chips` surfaces removable pills (selected tool, `TURBO`, webpage auto-quote, file attachments) only when active.
- `sp-quota-and-update` displays plan-aware exhaustion modals (`Free`/`Pro`/`Max`) and `#spUpdateModal` when an extension update is available.

## How to get to it (user POV)

- Click the Yogi toolbar action icon in Chrome (or press `Alt+Shift+Y`).
- Click the corner Yogi companion icon on any permitted webpage.
- Open `chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc/sidepanel.html` directly during isolated verification.

## Driving it with verify-yogi

Preconditions:

- `node .agents/skills/verify/scripts/verify-yogi.mjs doctor` returns `"ok": true`.

- **Smoke check idle header and `+` menu.** Run `node .agents/skills/verify/scripts/verify-yogi.mjs smoke sidepanel --out /tmp/yogi-verify-sp`. Verify exit code `0`, `report.json` shows `idle.hasMonthlyUsage: false`, `menu.visible: true`, `menu.bottom <= menu.viewportH`, `errors: []`, and `swErrors: []`.
- **Inspect visual evidence.** Open `/tmp/yogi-verify-sp/sidepanel-idle.png` and `/tmp/yogi-verify-sp/sidepanel-plus-menu.png` with `read_file` to verify crisp spacing, opaque popover surface, and single-line placeholder text.
- **Full behavioral coverage (bubbles, confetti, Turbo, quote, exhaustion, update, invite, tab cleanup).** Run `node .agents/skills/verify/scripts/verify-yogi.mjs e2e --out /tmp/yogi-verify-e2e` and verify Gates `D`, `G`, `H`, `J1`, `J3`, `K1`, `K2`, and `K4` pass, then inspect `gate-k/*.png`.

## Gotchas

- Side Panel viewport width is narrow (`420x780`); always verify `#spPlusMenu` and `#spInput` at `420px` width rather than a wide `1360px` desktop tab.
- Authenticated server billing calls require live Supabase tokens; full E2E mocks `chrome.runtime.sendMessage` only at the backend boundary in Gate `K4` while exercising real Side Panel DOM and UI state transitions.
