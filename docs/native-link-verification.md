# Native new-tab link regression — 0.27.2

## Scope

Finishes the pending changes to `agent-runner.js`, `page-agent.js`, and `companion.js`.

- While the source document is visible and focused, a `click` on a link declared to open a new tab arms the existing child-tab handoff, then executes the site's link once. It does not substitute `chrome.tabs.create` for that click.
- Explicit `open_tab` requests and background execution retain worker-managed navigation. A focus change while arming disarms before falling back.
- If a native click does not produce a confirmed child, stop without repeating the click or opening a second tab.
- Candidates describe the link's default target separately from available actions.
- Pointer/click events inside the companion stop at its shadow-root bubble boundary. Native defaults and control handlers remain enabled; this does not block capture listeners belonging to the site.

## Verification performed

- `./run-tests.sh`: 573 Node tests passed; Python helper tests passed.
- Added runner regressions for foreground clicks in auto/browser/ask modes, unconfirmed-child stopping, switching away while arming, and cancellation before execution.
- Regular installed Google Chrome 158.0.8127.89, isolated profile, headless, real MediaFire homepage and Careers page. Submitted one goal through Yogi's real panel. The extension executed the action and continued in the destination tab.
- The original site's Careers link received exactly one click. Exactly one destination tab was created, and Chrome reported the source tab as its opener. The destination runner received the same goal and preceding click history, read the destination's actual text, and completed.
- Before/after comparison on the same site: committed 0.27.1 received zero site-link clicks and created a worker-managed tab without the source opener; the pending fix received one site-link click and a source-attributed child.
- Final 0.27.2 smoke run left Chrome's normal popup blocker enabled.

## Limits

The browser regression used a deterministic planner and isolated in-memory account/history adapters, not the production AI, login or billing service. Site access was pregranted in the isolated test copy; the distributed manifest permissions are unchanged. The tester initially scrolled the real link into view. This verifies execution and handoff, not autonomous discovery, unfamiliar-site success rates, or production-account end-to-end behavior. No real purchase or personal Chrome-profile test was performed.

Existing unsuccessful field trials remain in `tests/field-runs/journal.jsonl`; they have not been reclassified as successes. The older `tests/live-chrome.cjs --chat-history` scenario failed on both committed HEAD and the pending changes before any planner call. Its stub omits fields required by the current account state contract; that legacy scenario is not counted as passing.
