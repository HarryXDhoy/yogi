# 요기 Chrome 웹 스토어 등록

첫 업로드에는 저장소 루트에서 `./package-extension.sh --store`를 실행해 만든 `dist/yogi-chrome-web-store.zip`을 사용합니다. 스토어 ZIP은 최상위에 `manifest.json`이 있고, 스토어가 자체 서명 키와 항목 ID를 발급합니다. 직접 설치용 `extension.zip`은 압축을 풀 때 파일이 흩어지지 않도록 `extension/` 폴더를 포함합니다. [Google 등록 안내](https://developer.chrome.com/docs/webstore/publish)

## 스토어 등록정보

**이름** 요기  
**언어** 한국어, English

**카테고리** 워크플로 및 계획(Workflow & Planning)  
**가격** 무료 설치, 선택형 유료 구독 포함  
**단일 목적** 사용자가 요청한 웹 작업을 현재 화면에서 안내하거나, 허용된 클릭·입력·페이지 이동을 수행합니다.

### 상세 설명

낯선 웹사이트에서 어디를 눌러야 할지 모르겠다면 요기에 하고 싶은 일을 말하거나 적어 보세요. ‘안내만’을 고르면 색을 고른 AI 커서가 실제 버튼이나 입력칸을 가리킵니다. 자동 조작을 선택하면 요기가 화면을 읽고, 클릭한 뒤 무엇이 바뀌었는지 확인하며 다음 단계로 넘어갑니다. 같은 사이트에서 페이지가 바뀌어도 하던 일을 이어가며, 다른 사이트와 새 탭에서는 허용한 사이트 접근 범위에서 작동합니다.

Google 계정으로 로그인하면 매달 10건을 무료로 사용할 수 있습니다. 선택형 Pro 구독은 월 4,900원 또는 연 53,900원(부가세 포함)이며, 결제 주기와 관계없이 매월 AI 예산 4,500원을 제공합니다. 두 플랜 모두 남은 사용량을 확인할 수 있습니다.

작업 중에는 요기 서버와 OpenAI가 질문, 화면의 버튼 이름과 상태, 주변 문구, 조작 요약, 필요한 경우 번호가 붙은 화면 도식을 처리합니다. 같은 대화의 후속 요청에는 이전 질문·답변과 요기가 작성한 초안 일부도 포함됩니다. 새 대화를 시작하면 이전 대화는 전송하지 않습니다. 음성은 마이크 버튼을 눌러 켜며 Chrome 음성 서비스가 호출 대기 중의 소리도 처리할 수 있습니다.

### English listing

**Name** Yogi

Tell Yogi what you want to do on a webpage. For example, ask “Where is the search box?” and follow the cursor, or ask “Find the registration deadline” and let Yogi open menus, search and read the result. You choose how much control to give it and can stop at any time. Yogi offers spoken requests and guidance in English and Korean.

Google sign-in includes 10 free requests a month. Optional Pro costs KRW 4,900 monthly or KRW 53,900 annually, including VAT. Both include a KRW 4,500 AI usage budget each month. Check your remaining usage and renewal date in Settings.

Yogi’s server and its AI provider process your request and relevant parts of the task page. Follow-ups can include excerpts of the current conversation. With voice input enabled, Chrome’s speech service may process your audio. [Privacy policy in English](https://github.com/HarryXDhoy/yogi/blob/main/PRIVACY.en.md)

### 개인정보 및 권한

개인정보 처리방침 URL은 [공개 처리방침](https://github.com/HarryXDhoy/yogi/blob/main/PRIVACY.md)입니다. 지원 URL은 [요기 사용 문의](https://github.com/HarryXDhoy/yogi/issues)입니다. 같은 계정으로 대화를 이어가기 위해 Supabase에 질문, 답변, 초안 및 결과를 동기화합니다. 이전 버전의 로컬 기록은 사용자가 선택하면 추가됩니다. 사용자가 직접 첨부해 보낸 텍스트 또는 이미지도 AI 모델이 처리합니다. 개인정보 입력란에는 로그인 식별자·인증 정보, 웹사이트 콘텐츠, 브라우징 활동과 사용자 조작, 사용자가 요청에 직접 포함한 내용을 서비스 동작에 맞춰 신고합니다. 그로블에서 별도로 결제하며 요기 서버는 주문·결제 정보와 이용권을 처리합니다.

| 권한 | 사용 이유 |
| --- | --- |
| `activeTab`, `scripting` | 사용자가 요기를 연 웹 탭에서 화면 요소를 읽고 패널과 커서를 표시하며 허용된 조작을 수행합니다. |
| `storage` | Google 로그인 세션, 환경설정, 대화 기록과 작업을 이어가는 데 필요한 상태를 보관합니다. |
| `alarms` | 목적지 사이트의 접근 확인 시간이 끝나면 서비스 워커를 깨워 해당 요청을 정리합니다. |
| `offscreen` | 사용자가 음성 입력이나 받아쓰기를 켰을 때만 확장의 마이크 권한으로 음성을 인식하고 요청한 문서에 결과를 전달합니다. |
| `identity` | 사용자가 시작한 Google 로그인을 확장으로 돌려받습니다. |
| Supabase 프로젝트 호스트 | 로그인, 대화 동기화, 이용권·사용량 조회, 결제창 생성과 모델 요청에 사용합니다. |
| 선택적 `tabs`, HTTP(S) 사이트 권한 | 사용자가 허용하면 작업 대상 탭을 찾아 페이지 이동 뒤에 이어가거나 사이트에 접힌 요기 로고를 표시합니다. |

실행 코드는 ZIP에 포함됩니다. 모델이 반환한 JSON의 행동과 대상은 확장이 검증하며, 실행 가능한 행동은 패키지에 정의되어 있습니다.

## 첫 업로드 이후

1. [개발자 대시보드](https://chrome.google.com/webstore/devconsole/)에서 기존 요기 항목이 있으면 그 항목을 사용합니다. 처음이라면 **새 항목 추가**로 스토어 ZIP을 올립니다. **패키지**에서 Google이 발급한 32자리 항목 ID를 복사합니다. [확장 ID 확인](https://developer.chrome.com/docs/extensions/reference/manifest/key)
2. Supabase의 `YOGI_WEBSTORE_EXTENSION_ID`에 **실제 발급된 ID**를 설정합니다. 같은 프로젝트의 Authentication → URL Configuration → Redirect URLs에 `https://<발급된-ID>.chromiumapp.org/supabase`를 추가합니다. 기존 직접 설치본의 URL은 보존합니다.
3. 스토어 **패키지 → 공개 키 보기**의 키로 개발용 사본을 로드하거나 동일 ID의 비공개 스토어 빌드에서 Google 로그인, 무료 사용량과 웹 작업 한 건을 확인합니다. 테스트용 Google 계정만 허용하는 OAuth 앱이라면 외부 Google 계정의 로그인 가능 여부도 확인합니다.
4. 등록정보에 실제 제품 스크린샷(1280×800)과 [128px 아이콘](../extension/icons/icon-128.png)을 첨부합니다. 심사용 안내에는 일반 HTTPS 페이지에서 요기를 열어 Google로 로그인하고, 무료 요청 한 건으로 검색 및 페이지 이동을 확인하는 절차를 적습니다. 공개 등록정보에 계정 비밀번호를 넣지 마세요. [이미지 규격 및 등록정보](https://developer.chrome.com/docs/webstore/cws-dashboard-listing)
5. 개인정보·배포 항목을 작성하고 심사를 제출합니다. 대시보드에 표시된 심사 및 게시 상태를 확인한 뒤 공개 설치 링크를 공유합니다.
