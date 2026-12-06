# 요기 Chrome 웹 스토어 등록

첫 업로드에는 저장소 루트에서 `./package-extension.sh --store`를 실행해 만든 `dist/yogi-chrome-web-store.zip`을 사용합니다. 스토어 ZIP은 최상위에 `manifest.json`이 있고, 스토어가 자체 서명 키와 항목 ID를 발급합니다. 직접 설치용 `extension.zip`은 압축을 풀 때 파일이 흩어지지 않도록 `extension/` 폴더를 포함합니다. [Google 등록 안내](https://developer.chrome.com/docs/webstore/publish)

## 스토어 등록정보

**이름** 요기 (Yogi)  
**언어** 한국어, English  
**프로모션 동영상 (YouTube)** `https://www.youtube.com/watch?v=RZz1PscBh-s` (`harryjaewon@gmail.com`, Public)  
**카테고리** 워크플로 및 계획(Workflow & Planning)  
**가격** 무료 설치, 선택형 유료 구독 포함  
**단일 목적** 사용자가 요청한 웹 작업을 현재 화면에서 안내하거나, 허용된 클릭·입력·페이지 이동을 수행합니다.

### 상세 설명 (한국어 · ~135단어)

크롬에서 해야 할 모든 것, 이제 **요기**에게 말만 하세요. 과제·공부·자료 조사·문서 작성부터 반복적인 웹 작업까지, 크롬 사이드 패널에서 다정한 AI 친구 요기가 직접 찾아보고 깔끔하게 끝내드립니다.

• **대화하듯 파일 첨부와 이어 질문하기** — 강의 PDF·문서·이미지를 채팅창에 바로 올려 요약·비교하고, 그래프나 `<canvas>` 위에 도함수 곡선과 핵심 포인트를 직접 작도할 수 있어요.
• **안내만·자동 실행·실시간 음성까지 한 번에** — 화면 위에 박스·화살표로 위치를 짚어주거나 직접 클릭·입력을 대신 수행하고, `"요기야"` 또는 `Alt+Shift+V`로 8가지 목소리와 자연스럽게 대화하세요.
• **로컬 암호화 Vault와 안전한 확인** — 기기 내부 WebCrypto(AES-GCM)로 비밀번호를 안전하게 보관·자동 저장 제안하며, 결제·전송·삭제 앞에서는 항상 멈춰 확인을 기다립니다.

Google 로그인으로 매달 무료 10건과 7일 무료 Pro 체험을 바로 시작할 수 있으며, Pro·Max에서는 동시 2~6탭 실행과 커스텀 펫 업로드를 지원합니다(추가 초과 요금 없음).

---

### English Listing (~145 words)

**Item** `klhgppkgfeldolidgodhgfnchoakdbol` · **Language** English · **Name** Yogi · **Category** Workflow & Planning

**Short description from the uploaded package**

Your AI friend in Chrome that handles study, assignments, research, writing, and any web task for you.

**Detailed description**

Whatever you need done in Chrome, just tell **Yogi**. Open the Side Panel on any tab and chat naturally—Yogi handles study, assignments, research, document drafting, and everyday web tasks right on your screen.

• **Drop Files in Chat & Plot Live on Canvas** — Attach lecture PDFs, docs, or images directly in chat for instant summaries, follow-up research, or live curves and annotations sketched onto `<canvas>` graphs.
• **Guide, Automate, or Speak Hands-Free** — Follow clear visual hints on screen, let Yogi click and type across 1–6 tabs, or press `Alt+Shift+V` (or say *"Hey Yogi"*) to talk with 8 distinct voices.
• **Private Local Vault & Always-On Safety** — Passwords stay encrypted locally on your device via WebCrypto (AES-GCM), and Yogi always pauses for your confirmation before payments, sends, or deletions.

Sign in with Google to start with 10 free tasks/month and a 7-day free Pro trial—zero surprise overage charges on any plan.

---

**Single purpose**

Help users complete a requested task on a webpage by pointing to relevant controls, answering with attached files/context, or operating controls with the user's permission.

**Reviewer's typing check**

Sign in with Google, open www.wikipedia.org, open Yogi, select automatic browser control, and enter “Type otter in the search box and stop there.” Check that the search field contains `otter` and the page stays on the Wikipedia home screen. A free account is sufficient.

**Privacy practices — permission justifications**

| Field | English explanation |
| --- | --- |
| activeTab | When a user opens Yogi from the toolbar or shortcut, Yogi reads visible controls on that tab to answer questions, draw visual guidance, or carry out the requested task. |
| debugger | During automatic or approval-based tasks, Yogi attaches Chrome's debugger only as a trusted input fallback (click, text entry, keyboard) when custom web controls ignore standard DOM events, detaching immediately once the action completes. |
| Host permission | The Supabase host handles Google sign-in, plan and credit checks, synced conversation history, Groble (KRW) and Polar.sh (USD) checkout setup, and server-side AI step requests. The OpenAI host is used solely by the offscreen WebRTC voice document for SDP exchange using a short-lived server-minted token when live voice is enabled. The `yogi-yogi.vercel.app` host enables Yogi's interactive student playground (`/study`) and onboarding guide without extra permission prompts. Optional HTTP/HTTPS site access lets Yogi run tasks across tabs and offer local-only Vault save prompts when enabled. |
| identity | Yogi signs in via Google OpenID Connect (`openid email profile`) or Supabase Auth PKCE fallback using Chrome's identity API (`launchWebAuthFlow`) to connect the user to their account and allowance. |
| offscreen | Only while live voice mode is active, an offscreen document acquires the microphone and maintains a WebRTC connection to OpenAI's Realtime API, releasing the microphone immediately when stopped. |
| scripting | Yogi injects its packaged Shadow DOM scripts into permitted task pages to read pre-click control metadata, render the soft-3D cursor/annotations/Vault save card, and execute requested actions. |
| sidePanel | Yogi provides a first-class Chrome Side Panel on any tab—including New Tab and internal pages—featuring Apple Messages-style chat, live activity cards, file attachments, and Dynamic-Island background controls. |
| storage (`unlimitedStorage`) | Stores the sign-in session (restricted to trusted extension contexts), preferences, WebCrypto AES-GCM encrypted local Vault (`yogiVaultEntries`, `yogiVaultExcludedDomains`—never transmitted to servers/AI), local non-PII domain layout memory (`yogiSiteMemory`), custom pets, and local conversation history. |
| tabs | With this optional permission, Yogi locates matching destination tabs or follows newly opened tabs during multi-step tasks. |
| webNavigation | Detects navigation completions and SPA updates on active task tabs and preserves post-login local Vault save offers across immediate redirects without tracking unrelated browsing. |

**Privacy policy** [Yogi privacy policy in English](https://yogi-yogi.vercel.app/privacy.html)  
**Support** [Yogi support](https://github.com/HarryXDhoy/yogi/issues)

### 개인정보 및 권한 요약 (한국어)

개인정보 처리방침 URL은 [공개 처리방침](https://yogi-yogi.vercel.app/privacy.html)이며, 지원 URL은 [요기 사용 문의](https://github.com/HarryXDhoy/yogi/issues)입니다.

- **로컬 전용 암호화 Vault**: 로그인 자격 증명(`yogiVaultEntries`)과 제외 사이트(`yogiVaultExcludedDomains`)는 기기 내부 WebCrypto AES-GCM으로만 암호화 저장되며 요기 서버·AI 모델·로그로 절대 전송되지 않습니다.
- **로컬 비개인정보 사이트 메모리(`yogiSiteMemory`)**: 이메일·비밀번호·토큰·쿼리 값을 제거한 일반 내비게이션 구조만 기기 로컬(최대 60개 호스트)에 캐시합니다.
- **채팅 파일 첨부 직접 처리**: 첨부한 텍스트·DOCX·이미지는 브라우저에서 로컬 파싱/리사이즈되고, PDF는 본문 추출 또는 크기 제한 내 모델 전달에만 쓰이며 서버 DB에 첨부 원본을 보관하지 않습니다.
- **Google 로그인**: 비민감 OpenID Connect 범위(`openid email profile`)와 Supabase PKCE 폴백만 사용하며, `chrome.alarms` 권한은 사용하지 않습니다.
