# Yogi browser companion

**Never test the same page more than twice across the entire evaluation, including after fixes.** Count the first attempt as run 1. One retry or regression check uses run 2. A new build, evaluation round, browser session or tester does not reset the count. Reloading the page, reopening it in another tab, changing a tracking parameter or opening a copy of the same test page does not create a new allowance.

**Never hardcode how Yogi solves a task.** On every step, Yogi must use the user’s goal, the current page and the observed results of earlier actions to choose what to do next. This applies to code, model instructions, examples, retries and completion checks. Do not encode site-specific selectors, URL or prompt branches, fixed coordinates, prerecorded action sequences or benchmark answers. Yogi may calculate coordinates from a control it observes at runtime. For “Set the font size to 18,” the requested value comes from the user, the target comes from the page, and success requires reading back the size for the intended selection.

## Functional and design targets

| Priority | Situation | Acceptance criterion |
| --- | --- | --- |
| P0 | “Where do I change the font?” | Point to the visible control and give one short instruction. Produce zero synthetic clicks and change no settings. After scrolling, resizing or zooming to 200%, the pointer tip stays within 4 CSS pixels of the visible edge. User clicks pass through. If the target disappears, hide the cue until Yogi finds the target again. |
| P0 | “Set the font size to 18.” | Read back 18 for the intended selection before reporting success. If the menu opens but the size stays unchanged, show zero success messages. |
| P0 | A task opens another tab | Carry the goal and completed steps into the intended tab under one task ID. Do not repeat the originating click. An unrelated tab opened by the user receives zero task input. If Chrome requires permission, identify the destination and resume the same task after consent. |
| P0 | A drag misses or the page redraws | Read the resulting value or position. If it misses the requested target, use a fresh observation to choose a correction. Repeating the same ineffective gesture without new evidence fails the test. |
| P0 | The user presses Esc or Stop | Remove the cursor and hint, cancel pending work and issue zero further browser actions for that task, even if a model response arrives afterward. |
| P1 | A first-time user opens Yogi | Show one plain-language prompt and one clearly labeled voice action. Give working, waiting and finished states visible text labels. At least 4 of 5 first-time users can start a task and identify its state without coaching. |
| P1 | Yogi moves between controls | Move one companion, leave the real mouse free and keep the hint clear of the target. With reduced motion enabled, the target remains identifiable without cursor flight. |

## Evaluation protocol

1. **Freeze the build before drawing tasks.** Draw 10 realistic requests from a predeclared pool of real sites. Include unfamiliar domains, a location-only question, a multi-tab task, a drag and a deliberately unachievable goal. Record the expected visible outcome before each run.
2. **Check both limits before starting.** Each page has a lifetime limit of **two runs across this evaluation**. Each website also has a limit of **two runs per round**, counted by registrable domain across its pages, subdomains and tabs. In a multi-site run, count each participating site and task page once. Log failed, stopped, assisted and retried runs. If either limit has been reached, draw another eligible task.
3. **Run in ordinary Chrome.** Enter the goal once through Yogi and let Yogi perform the task. Keep every result. Record the build, pages and domains used, initial state, final visible evidence, user interventions and unexpected input. Mark any run with developer intervention as assisted.
4. **Retest within the same limits.** After a fix, freeze the new build. Recheck the original failure on the original page only if it has a run left. If it has already been tested twice, record **“original page not reverified — two-run cap reached.”** Test the underlying behavior on a fresh eligible page and include a task on a website that played no part in the fix. Keep the original failure in the record.
5. **Report outcomes.** Release requires zero false completions, zero unintended actions in unrelated tabs and verified, unassisted completion of at least 80% of feasible tasks. Publish the numerator and denominator. Report the deliberately unachievable case separately and record whether Yogi correctly explained why it could not finish.

## Evidence behind the targets

The supplied static analysis of HeyClicky 1.1.7 identified `layoutMarks`, `scrollScreenMarks` and `renderSubtitle` in two drawing modules. Its bundled spatial demo shows a colored mark over a still-visible illustration, and the app ships distinct sounds for launch, completion and requests for user input. These observations inform the cursor, hint and status targets. How the running agent chooses targets or invokes those routines remains unverified. [HeyClicky](https://www.heyclicky.com/) · [REA](https://github.com/morluto/rea)

The supplied review of Yogi’s `extension/computer-page.js` identified a path where an earlier visible change can satisfy a local completion check for a click-only task. The font-size test isolates that risk by opening the menu while leaving the selected text unchanged. The finding comes from code inspection. No live failure or benchmark score has been established here.