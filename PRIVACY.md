# 개인정보처리방침 (Privacy Policy)

2026년 11월 29일 갱신

대상 제품: **요기 (Yogi)** Chrome 확장 프로그램 0.23.0 및 요기 서버

요기는 Google 로그인으로 계정을 확인하고, 요기 서버를 거쳐 AI 모델을 호출합니다. 이 문서는 요기가 어떤 정보를 어디로 전송하고, 어디에 저장하며, Chrome 권한을 왜 요청하는지 실제 동작 기준으로 설명합니다.

---

## 1. 요기 서버로 전송·보관되는 정보

요기 서버는 Supabase 프로젝트에서 운영합니다. 분석(Analytics) 도구, 광고 추적기, 원격 텔레메트리는 사용하지 않습니다.

**서버에 보관하는 정보**
- **Google 로그인 계정**: Google 로그인 때 Supabase 인증이 받는 계정 정보(이메일 등)와 요기 계정 ID
- **이용권**: 무료·Pro 이용 상태와 Pro 이용 기간
- **결제 기록**: 결제를 시작한 시각·상품 ID·금액과 그때의 포함 사용량, 그로블이 알려 준 결제·환불·해지 사실(주문번호, 상품 ID, 금액, 발생 시각). 그로블이 보낸 원문과 카드 정보는 보관하지 않습니다.
- **사용량**: 요청마다 작업 ID, 단계 수와 실패한 단계 수, 목표 문장의 해시값(SHA-256). 목표 문장 원문은 보관하지 않습니다. 모델을 호출할 때마다 화면 관찰 ID, 작업 ID, 시각, 실패 여부, 예약·차감한 금액을 기록합니다. 월 무료 요청 수와 Pro 이용 예산을 계산하고, 같은 단계의 중복 차감을 방지하는 데 씁니다.

**서버를 거쳐 가지만 보관하지 않는 정보**

요기가 웹페이지에서 안내나 작업을 수행할 때 아래 정보를 요기 서버로 보냅니다. 서버는 이를 데이터베이스에 저장하지 않고, 운영자가 계약한 AI 모델 제공자에게 전달해 답을 받습니다.

자동 조작 도중 사용자가 다른 탭으로 전환해도 요기는 작업을 맡긴 문서, 또는 그 작업으로 이동한 문서에서 아래 정보를 계속 읽을 수 있습니다. 사용자가 열어 보고 있는 다른 탭의 화면을 해당 작업에 캡처하지 않습니다.

- 사용자가 입력한 질문 또는 목표 문장
- 현재 화면의 조작 가능한 요소 메타데이터(일회용 ID, 이름, 역할, 허용 동작, 주변 제목/문맥, 선택·체크 상태)
- 현재 화면에 보이는 글의 발췌(제목, 본문, 가격·목록·표 등). 화면에 보이는 로그인 후 내용도 포함될 수 있습니다. 입력폼, 코드, 대화창, 작성란이 있는 영역은 읽지 않으며 카드·주민·계좌번호, 이메일, 전화번호, 비밀번호 형태의 문구는 걸러냅니다
- 현재 작업의 최근 조작 최대 12단계 요약
- 같은 대화에서 이어서 요청할 때, 앞선 질문 최대 6건의 질문·답변과 요기가 제안한 입력 초안 일부(합계 최대 5,200자). 기기에 남은 첫 질문, 최근 질문과 현재 주제에 관련된 질문을 우선합니다. 새 대화는 빈 맥락으로 시작합니다.
- 이미지 입력을 지원하는 모델에 한해, 번호로 표시한 화면 요소 배치 도식 또는 기기에서 분류한 아이콘 기호 도식(원본 페이지 스크린샷이나 캡처한 픽셀은 전송하지 않음)

**전송하지 않는 정보**
- 입력 폼에 이미 적혀 있는 기존 내용이나 코드(변경 여부 비교를 위해 탭 메모리에서만 일시적으로 대조)
- 웹사이트의 쿠키와 로그인 정보
- 이 기기에 저장한 대화 기록 전체

---

## 2. 제3자 서비스

- **OpenAI**는 요기 서버가 보낸 질문, 화면 요소와 결과 문구, 최근 작업 맥락 또는 화면 도식을 처리하여 다음 행동을 제안합니다. 페이지와 질문에 사용자가 직접 넣은 개인정보가 포함될 수 있습니다. 요기 로그인 세션은 모델에 전달하지 않습니다.
- **Google**: 로그인은 Google 계정 화면에서 진행하며, 요기는 비밀번호를 받지 않습니다.
- **Google 설문지**는 확장을 삭제한 후 선택적으로 제출하는 삭제 이유와 개선 의견을 받습니다. 요기 운영자가 제품 개선을 위해 응답을 읽습니다. Chrome에는 모든 사용자에게 동일한 설문 주소를 등록합니다. 응답을 원하지 않으면 탭을 닫을 수 있습니다.
- **그로블(Groble)**: Pro 결제는 그로블 결제창에서 진행합니다. 카드 등 결제 수단 정보는 그로블이 처리하며 요기는 받지 않습니다. 결제를 계정과 연결하기 위해 결제 링크에 계정별 참조값을 붙입니다.
- **Supabase**: 계정, 이용권, 결제 기록, 사용량을 보관하는 데이터베이스와 서버 함수를 제공합니다.

---

## 3. 기기 내부(로컬)에 저장되는 정보

- **확장 설정과 로그인 세션 (`chrome.storage.local`)**: 로그인 세션 토큰, 이용권 상태, 승인 방식, 화면 테마, 커서 색상, 로고 위치, 안내 글자 크기, 읽는 속도, 첫 사용 안내 표시 여부. 신뢰 컨텍스트(`TRUSTED_CONTEXTS`)로 접근을 제한해 일반 웹페이지의 스크립트는 읽을 수 없습니다.
- **대화 기록 (`chrome.storage.local`)**: 질문, 요기의 안내와 이유, 모델이 제안한 입력 초안, 작업 결과를 계정별로 최근 30개, 약 1MB까지 보관합니다. 화면 캡처와 요소 목록은 넣지 않으며, 시크릿 창에서는 저장하지 않습니다.
- **세션 상태 (`chrome.storage.session`)**: 작업을 이어가기 위해 목표, 작업·탭·문서 식별자, 사용자·설정 확인 정보와 탭 이동 진행 상태를 임시 보관합니다. Chrome을 종료하면 삭제됩니다.

---

## 4. 음성 호출 기능

음성 호출을 사용자가 직접 켠 경우에만 현재 탭의 마이크가 활성화됩니다. 음성 인식은 Chrome의 Web Speech API를 사용하며, 음성이 Chrome 음성 인식 서비스에서 처리될 수 있습니다. 탭을 떠나거나 패널을 닫으면 마이크가 즉시 중지됩니다.

---

## 5. Chrome 권한 사용 목적

| 권한 | 사용 목적 |
|---|---|
| `activeTab` | 사용자가 확장 아이콘이나 단축키로 요기를 호출한 현재 탭의 화면 요소를 읽고 커서/조작을 수행하기 위해 사용합니다. |
| `scripting` | 호출한 웹페이지에 요기 패널과 커서 UI를 표시하고 화면 요소를 관찰·조작하기 위해 사용합니다. |
| `storage` | 로그인 세션, 이용권 상태, 승인 방식, 화면 테마, 커서 색상, 로고 위치, 대화 기록을 유지하기 위해 사용합니다. |
| `identity` | Google 로그인 창을 열고 로그인 결과를 확장으로 돌려받기 위해 사용합니다. |
| 요기 서버 주소 (`https://…supabase.co/*`) | 로그인, 이용권 확인, 모델 호출을 위해 요기 서버에만 요청합니다. |
| `tabs` (선택 권한) | 사용자가 다른 탭이나 사이트로 작업을 이어갈 때 열린 탭 목록을 확인하고 전환하기 위해 요청 시에만 사용합니다. |
| `http://*/*`, `https://*/*` (선택 권한) | 요기 시작 탭에서 작업을 보내면 시작할 사이트의 접근 권한을 요청합니다. 작업을 이어갈 사이트에 권한이 필요하면 해당 탭의 Chrome 도구 모음에서 사이트 접근을 허용할 수 있습니다. 자동 작업을 맡긴 패널에서도 **이 사이트 접근 허용**을 선택할 수 있습니다. 설정에서 **다른 사이트와 새 탭의 접근을 미리 허용** 또는 **새 사이트에도 로고 표시**를 켜면 여러 사이트에 대한 접근을 요청합니다. |

---

## 6. 데이터 삭제

- **요기 패널 → 대화 목록**에서 대화 하나를 삭제하거나 **전체 삭제**를 선택할 수 있습니다. 삭제를 확인하면 이 Chrome 프로필에서 현재 요기 계정의 해당 질문, 답변과 입력 초안이 함께 지워집니다. **설정 → 대화 기록**에서도 대화 하나를 삭제할 수 있습니다.
- 로그아웃하면 이 기기에 저장된 로그인 세션이 삭제됩니다.
- Chrome에서 요기 확장을 제거하면 확장에 저장된 모든 설정, 로그인 세션, 대화 기록이 함께 삭제됩니다.
- 서버에 보관된 계정, 이용권, 결제 기록, 사용량의 삭제는 요기 운영자에게 요청해 주세요.

운영자는 HarryXDhoy입니다. 공개 문의에는 이메일, 결제번호 등 개인정보를 적지 마세요. [운영자 문의](https://github.com/HarryXDhoy/yogi/issues)

요기는 이용자 데이터를 판매하거나 광고 목적으로 제공하지 않습니다. Google API에서 받은 정보는 Chrome 웹 스토어 사용자 데이터 정책의 제한적 사용 요건에 따라 처리합니다. [Chrome 웹 스토어 사용자 데이터 정책](https://developer.chrome.com/docs/webstore/program-policies/policies#protecting_user_privacy)

---

## English Summary (for Chrome Web Store Review)

- **Account and hosted model:** Users sign in with Google through Supabase Auth. The Yogi server (a Supabase project) stores the account, plan and subscription periods, normalized billing facts received from the payment provider (Groble), and usage records for plan allowances and duplicate request detection (task ID, step and failed-step counts, a SHA-256 hash of the goal text, observation ID, time, whether the step failed, and the amount charged against the plan). The goal text itself is not stored. No analytics, ad tracking, or telemetry is used.
- **Data sent for model requests:** The user's prompt and page element metadata (temporary IDs, labels, roles, short context/status cues, and synthetic numbered layout/glyph schematics, never raw page screenshots or pre-existing form values) are sent to the Yogi server, which forwards them to the operator's AI model provider without storing them in its database.
- Follow-ups can include excerpts of up to six earlier turns from the selected conversation, including questions, responses and model-generated drafts (5,200 characters total). The current task also carries up to 12 recent action summaries. A new conversation starts with empty conversation context.
- **Local storage:** The sign-in session, preferences, and conversation history (up to the 30 most recent entries per account, never saved in incognito windows) are kept in `chrome.storage.local` (`TRUSTED_CONTEXTS`).
- **Payments:** Card details are entered on Groble's checkout page and never reach Yogi.
- After removal, Chrome opens the same Google Forms survey URL for every user. Respondents may submit their reasons for removing Yogi and suggestions to the operator, or close the tab.
- **Voice input:** Microphone access is strictly opt-in per session via Chrome's Web Speech API and stops when leaving the tab or closing the panel.
