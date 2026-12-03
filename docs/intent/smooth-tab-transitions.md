# Intent: Keep Yogi working across tab changes

Confirmed by Jaewon with an explicit “yes.”

## Why

A tab change or redirect should not turn into work the user has to do. Yogi stopped after a link led to a different URL and asked the user to start over on the page that opened. This is a general tab-transition problem, not a fix for one site or request.

## Who

Anyone using Yogi on desktop Chrome.

## Outcome and success

- When Yogi changes tabs, it carries the original request with it and continues without asking the user to retype it.
- If Yogi lands on the right page, it continues even if the URL changed. If it lands on the wrong page, it quickly goes straight to the right page when it knows the URL; otherwise, it finds the right page itself and resumes the same task.
- Yogi asks only if it cannot find the page, choosing between plausible destinations would matter, or it needs permission.

## Constraints

- Yogi does not repeat the original click.
- If the user switches tabs themselves, Yogi keeps working in its own task tab without stealing focus.
- Sending, paying, and deleting stay with the user.

## Out of scope

Onboarding, voice, and unrelated UI changes.
