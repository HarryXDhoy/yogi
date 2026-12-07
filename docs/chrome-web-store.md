# 요기 Chrome 웹 스토어 등록

첫 업로드에는 저장소 루트에서 `./package-extension.sh --store`를 실행해 만든 `dist/yogi-chrome-web-store.zip`을 사용합니다. 스토어 ZIP은 최상위에 `manifest.json`이 있고, 스토어가 자체 서명 키와 항목 ID를 발급합니다. 직접 설치용 `extension.zip`은 압축을 풀 때 파일이 흩어지지 않도록 `extension/` 폴더를 포함합니다. [Google 등록 안내](https://developer.chrome.com/docs/webstore/publish)

## 스토어 등록정보

- 이름: 요기 (Yogi)
- 항목 ID: `klhgppkgfeldolidgodhgfnchoakdbol`
- 언어: 한국어, English
- 프로모션 동영상 (YouTube): `https://www.youtube.com/watch?v=RZz1PscBh-s`
- 카테고리: 워크플로 및 계획 (Workflow & Planning)
- 가격: 무료 설치, 선택형 유료 구독 포함
- 단일 목적: 사용자가 요청한 웹 작업을 현재 화면에서 안내하거나, 허용된 클릭·입력·페이지 이동을 수행합니다.

## Chrome 웹 스토어 설명 (한국어 · 정확히 2줄, 마크다운 없음)

```text
크롬에서 함께 대화하고 웹 작업까지 도와주는 나만의 AI 친구, 요기.
말로 부탁하면 대신 클릭·입력·정리해 주고, 중요한 결제나 전송 전엔 꼭 먼저 물어봐요.
```

## Chrome Web Store Description (English · Strictly 2 Lines, Plain Text Only)

```text
Your personal AI friend in Chrome for chat and web tasks.
Ask by text or voice—always asks first before paying or sending.
```

## Single Purpose & Reviewer Check

- Single purpose: Help users complete a requested task on a webpage by answering questions, pointing to relevant controls, or operating webpage controls with the user's permission.
- Reviewer's typing check: Sign in with Google, open `https://www.wikipedia.org/`, click Yogi in the bottom-right corner or open the Side Panel, select automatic browser control, and enter `"Type otter in the search box and stop there."` Verify that the search field contains `otter` and the page remains on the Wikipedia home screen. A free account is sufficient.

## Privacy Practices — Permission Justifications

| Field | English explanation |
| --- | --- |
| activeTab | When a user invokes Yogi from the toolbar or keyboard shortcut, Yogi reads visible controls on the active tab to answer questions, draw visual guidance, or carry out the requested task. |
| debugger | During automatic or approval-based tasks, Yogi attaches Chrome's debugger only as a trusted input fallback (click, text entry, keyboard) when custom web controls ignore standard DOM events, detaching immediately once the action completes. |
| Host permission (`https://*/*`, `http://*/*`, Supabase, OpenAI) | Default `https://*/*` and `http://*/*` host permissions mount Yogi's lightweight corner launcher icon on ordinary websites immediately upon install without overriding Chrome's New Tab page, allow Yogi to run user-requested tasks across tabs without repetitive permission prompts, and support opt-in local-only Vault autofill. The Supabase host handles Google sign-in, plan and credit checks, synced conversation history, Groble (KRW) and Polar.sh (USD) checkout setup, and server-side AI requests. The OpenAI host is used solely by the offscreen WebRTC voice document for SDP exchange using a short-lived server-minted token when live voice is enabled. |
| identity | Yogi signs in via Google OpenID Connect (`openid email profile`) or Supabase Auth PKCE fallback using Chrome's identity API (`launchWebAuthFlow`) to connect the user to their account and allowance. |
| offscreen | Only while live voice mode is active, an offscreen document acquires the microphone and maintains a WebRTC connection to OpenAI's Realtime API, releasing the microphone immediately when stopped. |
| scripting | Yogi injects its packaged Shadow DOM scripts into permitted task pages to mount the corner icon, read pre-click control metadata, render the soft-3D cursor/annotations/Vault save card, and execute requested actions. |
| sidePanel | Yogi provides a first-class Chrome Side Panel on any tab featuring iMessage-style chat, live progress cards, file attachments, and collapsible live voice controls. Chrome's built-in New Tab page is never overridden. |
| storage (`unlimitedStorage`) | Stores the sign-in session (restricted to trusted extension contexts), user preferences, WebCrypto AES-GCM 256-bit encrypted local Vault (`yogiVaultEntries`, `yogiVaultExcludedDomains`, `yogiVaultLockState`—never transmitted to servers/AI), local Access Log (`yogiAccessLog`—rolling 365-day local audit trail), local editable memories (`yogiSiteMemory`, `yogiUserMemoryNotes`), custom pets, and local conversation history. |
| tabGroups | Organizes tabs opened or mutated by Yogi during multi-step browser automation into a clean colored Chrome Tab Group and automatically ungroups/closes temporary tabs upon completion. |
| tabs | Locates matching destination tabs or follows newly opened tabs during user-requested multi-step tasks and mounts the corner icon cleanly on normal web tabs. |
| webNavigation | Detects navigation completions and SPA updates on active task tabs, mounts the corner icon cleanly, and preserves post-login local Vault save offers across immediate redirects without tracking unrelated browsing. |

## Links

- Homepage: https://yogi-yogi.vercel.app/
- Privacy Policy (Plain Language): https://yogi-yogi.vercel.app/privacy
- Help & Q&A: https://yogi-yogi.vercel.app/help
- Technical & Security Documentation: https://yogi-yogi.vercel.app/docs
- Terms of Service: https://yogi-yogi.vercel.app/terms
- Support & Feedback: https://yogi-yogi.vercel.app/feedback
