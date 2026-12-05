# 요기 Chrome 웹 스토어 등록

첫 업로드에는 저장소 루트에서 `./package-extension.sh --store`를 실행해 만든 `dist/yogi-chrome-web-store.zip`을 사용합니다. 스토어 ZIP은 최상위에 `manifest.json`이 있고, 스토어가 자체 서명 키와 항목 ID를 발급합니다. 직접 설치용 `extension.zip`은 압축을 풀 때 파일이 흩어지지 않도록 `extension/` 폴더를 포함합니다. [Google 등록 안내](https://developer.chrome.com/docs/webstore/publish)

## 스토어 등록정보

**이름** 요기  
**언어** 한국어, English  
**프로모션 동영상 (YouTube)** `https://www.youtube.com/watch?v=RZz1PscBh-s` (`harryjaewon@gmail.com`, Public)

**카테고리** 워크플로 및 계획(Workflow & Planning)  
**가격** 무료 설치, 선택형 유료 구독 포함  
**단일 목적** 사용자가 요청한 웹 작업을 현재 화면에서 안내하거나, 허용된 클릭·입력·페이지 이동을 수행합니다.

### 상세 설명

낯선 웹사이트에서 어디를 눌러야 할지 모르겠다면 요기에 하고 싶은 일을 말하거나 적어 보세요. 툴바 아이콘이나 단축키(`Alt+Shift+Y`)를 누르면 새 탭과 Chrome 웹 스토어 포함 어느 탭에서나 사이드 패널이 열리며, `Alt+Shift+V` 단축키로 어느 탭에서나 실시간 음성을 바로 켜고 끌 수 있습니다. 사이트 접근을 허용하면 일반 웹페이지 모서리의 살아 움직이는 요기 펫으로 언제든 바로 부를 수 있습니다.

요기는 1–2초 단위 고속 반응과 최대 5단계 연속 동작으로 화면을 매끄럽게 처리하고, 질문과 조사 결과를 깔끔한 마크다운 표·목록·코드 블록으로 정리해 주며, 대화 기록을 자동 저장·검색해 다음 날에도 맥락을 이어갈 수 있습니다. ‘안내만’을 고르면 화면의 핵심 영역에 박스·동그라미·밑줄·화살표·자유 손그림 주석과 선명한 하단 자막으로 위치를 짚어 줍니다. 자동 조작 모드에서는 적응형 시각 인식, 온라인 웹 검색, HTML `<canvas>` 위 직접 곡선·그래프 그리기를 지원하며, 결제·전송·삭제와 비밀번호·카드 입력은 항상 먼저 확인을 받습니다.

나만의 캐릭터 스튜디오에서 시선을 따라 눈이 움직이는 6가지 살아 있는 Grok-Bot 형태(커서·오브·클로버·빈·라운드 배지·돔)와 이름·색상·표정·액세서리·말투를 꾸밀 수 있으며, Pro·Max에서는 `.codex-pet.zip`(ChatGPT Pets 호환)과 투명 PNG/WEBP/GIF 커스텀 펫을 올려 커서와 모서리 펫으로 움직이게 할 수 있습니다.

Google 계정으로 로그인하면 무료 사용량(월 10건, 동시 1탭) 안에서 바로 이용할 수 있으며, 처음 한 번 7일 무료로 Yogi Pro를 체험할 수 있습니다.
• Yogi Pro: 월 9,900원 / 연 99,000원 (2개월 무료 · 글로벌 $7.99/월 · $79.90/년) — 월 AI 예산 8,900원(추가 과금 없음), 동시 2탭 실행, 커스텀 펫 업로드
• Yogi Max: 월 19,900원 / 연 199,000원 (2개월 무료 · 글로벌 $15.99/월 · $159.90/년) — 월 AI 예산 18,900원, 동시 6탭 실행, 최대 512단계 긴 작업 및 음성 한도 대폭 확대

작업 중에는 요기 서버와 OpenAI가 요청 내용, 화면의 버튼 이름과 상태, 주변 문구, 필요한 경우 번호 배지가 표시된 화면 캡처를 처리합니다. 음성은 마이크 버튼을 눌러 켤 때만 OpenAI 실시간 음성 연결에 사용하며 종료 즉시 마이크를 해제합니다. 커스텀 펫 파일은 사용자의 기기 로컬에만 저장됩니다.

### English listing

**Item** `klhgppkgfeldolidgodhgfnchoakdbol` · **Language** English · **Name** Yogi · **Category** Workflow & Planning

**Short description from the uploaded package**

Tell Yogi what you need on a webpage. Let it click, type and search, or follow its cursor and do it yourself.

**Detailed description**

Open Yogi from Chrome’s Side Panel on any tab—including New Tab and Chrome Web Store—press `Alt+Shift+V` to toggle live voice from any tab, or click your living frameless corner Yogi pet on normal websites, and tell it what you need in English or Korean.

With Yogi’s fast 1–2s step harness and up to 5-step batched actions, Yogi formats answers cleanly with rich Markdown headings, lists, tables, and code blocks, automatically saves searchable conversation history so you can pick up where you left off, and lets you reply inline whenever Yogi asks a clarifying question. In Guide Only mode, Yogi draws crisp boxes, circles, underlines, arrows, and freehand annotations with clear bottom subtitles. In Automatic mode, Yogi reads controls, uses adaptive numbered visual grounding, live web search, 60fps curved physics cursor motion, and smooth freehand drawing directly on HTML `<canvas>` whiteboards and graph apps. Press Esc or move your mouse anytime to take over. Payments, sending messages, deletions, and password/card entry always wait for your OK.

Personalize your living Grok-Bot companion in the built-in Character Studio—6 eye-tracking organic shapes (`cursor`, `orb`, `clover`, `bean`, `squircle`, `dome`), name, colors, eyes, accessories, and tone—or upload `.codex-pet.zip` (ChatGPT Pets compatible) and transparent PNG/WEBP/GIF animated pets on Pro & Max (stored 100% locally on your device).

Sign in with Google for 10 free tasks/month (1 active tab) plus a one-time 7-day free Yogi Pro trial:
• Yogi Pro: $7.99/mo · $79.90/yr (2 months free · KRW 9,900/mo · 99,000/yr) — monthly AI budget with zero overage billing, 2 concurrent tabs, custom pet uploads
• Yogi Max: $15.99/mo · $159.90/yr (2 months free · KRW 19,900/mo · 199,000/yr) — expanded monthly AI budget, 6 concurrent tabs, up to 512-step long tasks & extended live voice allowance

To carry out a request, Yogi sends the request, relevant page control metadata, and temporary numbered viewport snapshots when needed to the Yogi service and OpenAI. Live voice mode connects your microphone only while active and releases it immediately when stopped.

**Single purpose**

Help users complete a requested task on a webpage by pointing to the relevant controls or operating those controls with the user's permission.

**Reviewer's typing check**

Sign in with Google, open www.wikipedia.org, open Yogi, select automatic browser control, and enter “Type otter in the search box and stop there.” Check that the search field contains `otter` and the page stays on the Wikipedia home screen. A free account is sufficient.

**Privacy practices — permission justifications**

Paste each explanation into the field with the matching name.

| Field | English explanation |
| --- | --- |
| activeTab | When a user opens Yogi from the toolbar or its shortcut, Yogi needs temporary access to that tab to identify visible controls, display its cursor and guide the user through the requested task. |
| debugger | During automatic or approval-based browser tasks, Yogi attaches Chrome's debugger only as a trusted input fallback (click, text entry, keyboard) when custom web controls ignore standard DOM events, and detaches immediately once the action completes. |
| Host permission | The Supabase host handles Google sign-in, plan and usage checks, synced conversation history, Groble (KRW) and Polar.sh (USD) checkout setup, and server-side AI step and ephemeral voice token requests. The OpenAI host is used solely by the offscreen WebRTC voice host to exchange SDP with a short-lived server-minted token when the user explicitly starts live voice mode. Optional HTTP and HTTPS site access lets Yogi display its companion panel on approved sites and continue a requested task across page or tab changes. |
| identity | Yogi starts a Google sign-in flow through Supabase and uses Chrome's identity API to receive the sign-in result in the extension. This connects the user to their account and usage allowance. |
| offscreen | When the user explicitly activates live voice mode, an offscreen extension document acquires the microphone and maintains a low-latency WebRTC audio connection to OpenAI's Realtime API using a short-lived ephemeral token, releasing the microphone immediately when stopped or closed. |
| scripting | Yogi injects its packaged Shadow DOM scripts into the permitted task page to read visible controls, draw the guide cursor and visual annotations, optionally display the corner launcher button, and perform actions the user requested. |
| sidePanel | Yogi provides a first-class Chrome Side Panel so users can open Yogi cleanly from the toolbar icon or shortcut on any tab—including New Tab and internal Chrome pages—view live step checklists, and manage parallel Pro tasks across tabs without scripting restricted pages. |
| storage | Yogi stores the sign-in session (restricted to trusted extension contexts), preferences (theme, language, action mode, voice style, corner launcher toggle), and temporary session task state so tasks resume cleanly across navigations. |
| tabs | With this optional permission, Yogi can read tab URLs in the working window to find a requested destination or follow a new tab opened by the task, then continue on the matching tab. |
| webNavigation | Yogi listens to navigation completion and SPA history updates on the active task tab so multi-step tasks continue seamlessly after page loads or redirects without stalling. |

**Publisher data-use review**

Review Google's data categories against the linked privacy policy and the uploaded build. In particular, account and sign-in data, subscription and order records, requests and attachments, task-page URLs and content, interactions, visual-control captures and voice input all have data flows to consider. The publisher should confirm the policy certifications after checking the statements on the dashboard. Save the draft on both the Store listing and Privacy practices tabs.

**Privacy policy** [Yogi privacy policy in English](https://yogi-yogi.vercel.app/privacy.html)

**Support** [Yogi support](https://github.com/HarryXDhoy/yogi/issues)

### 개인정보 및 권한

개인정보 처리방침 URL은 [공개 처리방침](https://github.com/HarryXDhoy/yogi/blob/main/PRIVACY.md)입니다. 지원 URL은 [요기 사용 문의](https://github.com/HarryXDhoy/yogi/issues)입니다. 같은 계정으로 대화를 이어가기 위해 Supabase에 질문, 답변, 초안 및 결과를 동기화합니다. 이전 버전의 로컬 기록은 사용자가 선택하면 추가됩니다. 사용자가 직접 첨부해 보낸 텍스트 또는 이미지도 AI 모델이 처리합니다. 개인정보 입력란에는 로그인 식별자·인증 정보, 웹사이트 콘텐츠, 브라우징 활동과 사용자 조작, 사용자가 요청에 직접 포함한 내용을 서비스 동작에 맞춰 신고합니다. 그로블에서 별도로 결제하며 요기 서버는 주문·결제 정보와 이용권을 처리합니다.

| 권한 | 사용 이유 |
| --- | --- |
| `activeTab`, `scripting` | 사용자가 요기를 연 웹 탭에서 화면 요소를 읽고 Shadow DOM 패널과 커서를 표시하며 허용된 조작을 수행합니다. |
| `storage` | Google 로그인 세션(신뢰 컨텍스트 제한), 언어·테마·작업 방식 설정 및 페이지 이동 중 작업 복원 상태를 보관합니다. |
| `webNavigation` | 작업 중인 탭의 페이지 이동·리디렉션·SPA 전환 완료 시점을 감지해 중단 없이 다음 단계를 이어갑니다. |
| `debugger` | 일반 DOM 이벤트에 반응하지 않는 웹 컨트롤에 신뢰 입력(클릭·텍스트·키) 폴백을 수행할 때만 일시적으로 연결하고 즉시 해제합니다. |
| `offscreen` | 사용자가 실시간 음성 모드를 켰을 때만 마이크와 OpenAI Realtime WebRTC 오디오를 연결하고 종료 즉시 마이크를 해제합니다. |
| `identity` | 사용자가 시작한 Google 로그인을 확장으로 돌려받습니다. |
| Supabase / OpenAI 호스트 | Supabase는 로그인·이용량·결제·AI 단계 요청 및 임시 음성 토큰 발급에, OpenAI 호스트는 실시간 음성 WebRTC SDP 교환에만 사용합니다. |
| 선택적 `tabs`, HTTP(S) 사이트 권한 | 사용자가 허용하면 다른 페이지나 새 탭으로 이어지는 작업을 매끄럽게 계속 수행합니다. |

실행 코드는 ZIP에 포함됩니다. 모델이 반환한 JSON의 행동과 대상은 확장이 검증하며, 실행 가능한 행동은 패키지에 정의되어 있습니다.

## 첫 업로드 이후

1. [개발자 대시보드](https://chrome.google.com/webstore/devconsole/)에서 기존 요기 항목이 있으면 그 항목을 사용합니다. 처음이라면 **새 항목 추가**로 스토어 ZIP을 올립니다. **패키지**에서 Google이 발급한 32자리 항목 ID를 복사합니다. [확장 ID 확인](https://developer.chrome.com/docs/extensions/reference/manifest/key)
2. Supabase의 `YOGI_WEBSTORE_EXTENSION_ID`에 **실제 발급된 ID**를 설정합니다. 같은 프로젝트의 Authentication → URL Configuration → Redirect URLs에 `https://<발급된-ID>.chromiumapp.org/supabase`를 추가합니다. 기존 직접 설치본의 URL은 보존합니다.
3. 스토어 **패키지 → 공개 키 보기**의 키로 개발용 사본을 로드하거나 동일 ID의 비공개 스토어 빌드에서 Google 로그인, 무료 사용량과 웹 작업 한 건을 확인합니다. 테스트용 Google 계정만 허용하는 OAuth 앱이라면 외부 Google 계정의 로그인 가능 여부도 확인합니다.
4. 등록정보에 실제 제품 스크린샷(1280×800)과 [128px 아이콘](../extension/icons/icon-128.png)을 첨부합니다. 심사용 안내에는 일반 HTTPS 페이지에서 요기를 열어 Google로 로그인하고, 무료 요청 한 건으로 검색 및 페이지 이동을 확인하는 절차를 적습니다. 공개 등록정보에 계정 비밀번호를 넣지 마세요. [이미지 규격 및 등록정보](https://developer.chrome.com/docs/webstore/cws-dashboard-listing)
5. 개인정보·배포 항목을 작성하고 심사를 제출합니다. 대시보드에 표시된 심사 및 게시 상태를 확인한 뒤 공개 설치 링크를 공유합니다.
