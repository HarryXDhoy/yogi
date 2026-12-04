# Yogi privacy policy

Updated December 4, 2026. Applies to Yogi 0.32.0 for Chrome, the Yogi service and its public landing website. [한국어](PRIVACY.md)

## Public website analytics

The public landing website uses Vercel Web Analytics for aggregate visitors, page views, referrers and device/browser statistics. Website visits send analytics requests to Vercel. The analytics loader is not included in the Chrome extension or injected into sites where Yogi performs tasks.

Yogi does not add account IDs, email addresses, conversations or form contents to analytics events. It removes query strings and URL fragments from the visited page URL before sending it. User/group identification and custom events are not enabled. The loader respects an explicitly enabled Do Not Track or Global Privacy Control preference.

Vercel processing and retention information: https://vercel.com/docs/analytics/privacy-policy

When you enable clicks and drags on drawing surfaces and sliders, Yogi sends drawings and cropped controls from the task tab, along with their positions and states, to the Yogi service and OpenAI during automatic control. This can include personal drawings. The original capture is processed in device memory. Press Esc or Stop to end control.

## Account, billing and usage

Google sign-in through Supabase Auth gives Yogi an account ID and account information such as your email address. Yogi’s Supabase project stores your plan, subscription periods and usage. Groble collects payment details at checkout. An account-specific checkout reference connects your payment to Yogi. Yogi stores the order and product identifiers, payment amount, allowance, dates, and reported payments, refunds or cancellations. Groble retains the card details.

Usage records include task and observation IDs, timestamps, step counts, failed steps, a SHA-256 hash of the goal and the amounts reserved or charged against your plan. These support allowance calculation and prevent duplicate charging. Yogi separately saves the text of questions as part of signed-in conversations.

## What a request shares

During automatic and approval-based browser tasks, Yogi briefly attaches the Chrome debugger to the task tab to read the accessibility roles and states of eligible elements. It checks the selected element again before acting. The Yogi service sends the permitted choices and task context to OpenAI Decisions to select the next action.

Yogi’s server sends your goal, guidance language and information about the task page to OpenAI to determine the next step. Page information can include temporary element IDs, labels, roles, state, nearby headings and visible passages such as prices or table entries, including on signed-in pages. Yogi filters common sensitive patterns and skips existing form values, code editors and message composition regions when gathering page excerpts. If you switch to another tab, the running task can continue observing its own task document. When Yogi asks you to make a choice, your selection or typed reply is included in subsequent model requests. Chrome temporarily retains the question and answer across page changes. In regular windows they are also saved in your account conversation history.

If a navigation Yogi started reaches another public address, Yogi can inspect that authorized task page and continue the same request. If the page is unsuitable, it can use a previously checked destination address or the search homepage (Google by default, or the homepage selected in Settings) to find the right page. Recovery routes and attempted addresses are held temporarily in device session storage, bound to the task document, account and approval state; the model receives choice labels and one-use IDs. Access to another site still needs Chrome permission. Recovery does not authorize login or verification routes, or the final sending, payment or deletion action.

A request can include summaries of the last 12 actions and excerpts of up to six earlier turns in the same conversation, including suggested drafts, up to 5,200 characters in total. A new conversation starts with empty context. Visual requests may include a numbered layout or symbol diagram generated on the device. The visual pointer setting described above allows the task drawing and verified control crops. Website cookies, credentials and existing form contents are excluded.

Files you explicitly attach are sent with their names when you send the request. Text is sent as text. Images are resized and converted into PNGs on the device. The server excludes the attachments themselves from conversation storage. A saved response might quote an attachment. If you ask Yogi to revise its dictation or explain a selected item, the relevant dictated or selected text and surrounding cues can be included.

## Storage and controls

When you save a routine or project, Chrome stores its request, starting page, schedule and most recent result for the signed-in account on this device. Routines run in their own task tabs while Chrome is open. Yogi catches up once when a scheduled time was missed and records the run in the account’s usage and history. You can delete saved work in Settings.

You can grant read access separately to Gmail, Google Docs and Google Calendar. Yogi uses Supabase’s Google sign-in flow and keeps the provider access token in Chrome session storage. For a custom MCP server, Yogi stores its name and address locally for your account and keeps its optional bearer token in session storage. Listing and previewing resources contacts the selected provider. When you attach a resource and send the request, its selected text goes to the Yogi service and model provider. Yogi stores whether it has shown a follow-up offer after checkout locally for each account.

Supabase stores the latest 30 turns per account, up to about 1 MB, including questions, answers, drafts, results, timestamps and identifiers. Signed-in devices can sync that history. Earlier local-only conversations are imported when you choose to do so. Private browsing uses the current panel’s in-memory context. Raw page observations are excluded from saved conversations.

Chrome’s extension storage holds your sign-in session, plan status, language, action mode, theme, cursor, voice and display preferences, as well as a local copy of history. If a task cannot continue after a link Yogi clicked replaces the page, Yogi briefly keeps a fixed stop reason with that task’s identifier and records it as the conversation’s result. That text contains no page content or goal. Access is restricted to trusted extension contexts. Temporary session storage carries information needed to resume a task, such as its goal, a record of the actions Yogi took in that task (the names of controls it used and short values it entered), processed attachments and tab or document identifiers. Chrome clears session storage when it closes.

You can delete one conversation or clear your history in Yogi. Deletions sync to other devices. Opaque deletion IDs prevent stale copies from restoring deleted content. Sign-out clears the local login session. Removing the extension clears its local data. Synced account history remains available if you sign in again. Allow pending deletions to sync before removing Yogi. Contact the operator to request deletion of server-side account, billing or usage data.

## Voice and feedback

Voice input starts when you turn on Yogi’s microphone. A persistent Chrome grant for the extension can be reused across sites in that profile. Chrome’s speech service may process audio, including while listening for the wake word. Recognition results return to the requesting document. Listening stops when you leave the listening tab or close its panel. Yogi does not store recordings. Automatic spoken guidance uses an available on-device voice for the selected language. Choosing an online voice may send the text being spoken to that voice provider.

The feedback form in Settings and the survey Chrome opens after removal are optional Google Forms. The survey URLs are the same for all users. The operator reads submitted feedback to improve the product.

## Chrome permissions

| Permission | How Yogi uses it |
| --- | --- |
| Active tab and scripting | Read the requested page, show the panel and cursor and perform permitted actions. |
| Storage | Keep the account session, preferences and conversations on the device. |
| Alarms and offscreen documents | End expired access requests and handle voice input while it is enabled. |
| Identity and the Yogi service origin | Sign in, check or upgrade the plan, sync history and submit model requests. |
| Web navigation | Attribute a task-initiated navigation, redirect and exact document ID before continuing. Yogi does not retain or send URLs from unrelated tabs to the model. |
| Optional tabs and site access | Continue a task on an authorized destination. When a task first needs access, **Allow and continue** asks Chrome for access to every website once, and **Only this site** asks for that site alone. You can enable or turn off access to every website in Settings. |

Yogi does not sell user data, provide it for advertising or use analytics and ad trackers. The operator, HarryXDhoy, follows the Chrome Web Store Limited Use requirements for information obtained through Google APIs. Please omit private details from public support requests. [Contact the operator](https://github.com/HarryXDhoy/yogi/issues) · [Chrome Web Store user data policy](https://developer.chrome.com/docs/webstore/program-policies/policies#protecting_user_privacy)
