# 개인정보처리방침 (Privacy Policy)

[English](PRIVACY.en.md)

2026년 12월 4일 갱신

대상 제품: **요기 (Yogi)** Chrome 확장 프로그램 0.32.0, 요기 서버 및 공개 소개 웹사이트

요기는 Google 로그인으로 계정을 확인하고, 요기 서버를 거쳐 AI 모델을 호출합니다. 이 문서는 요기가 어떤 정보를 어디로 전송하고, 어디에 저장하며, Chrome 권한을 왜 요청하는지 실제 동작 기준으로 설명합니다.

---

## 공개 소개 웹사이트의 방문 통계

요기의 공개 소개 웹사이트는 Vercel Web Analytics로 방문자 수, 페이지 조회 수, 유입 경로 및 기기·브라우저 등의 집계 통계를 확인합니다. 웹사이트 방문 때 통계 요청이 Vercel로 전송됩니다. 이 스크립트는 소개 웹사이트에만 있으며 확장 프로그램이나 사용자가 작업하는 다른 웹사이트에는 추가하지 않습니다.

요기는 통계 이벤트에 계정 ID·이메일·대화 내용·폼 입력값을 추가하지 않으며, 조회 페이지 URL의 쿼리 문자열과 해시를 전송 전에 제거합니다. 별도 사용자 식별·그룹 식별·맞춤 이벤트 기능은 사용하지 않습니다. 브라우저가 Do Not Track 또는 Global Privacy Control을 명시적으로 켠 경우 통계 스크립트를 로드하지 않습니다.

Vercel의 처리 방식과 보관 설명: https://vercel.com/docs/analytics/privacy-policy

루틴과 프로젝트를 저장하면 요청, 시작 페이지, 예약 시각, 최근 실행 결과가 이 Chrome 프로필의 계정별 저장소에 남습니다. 루틴은 Chrome이 열려 있을 때 작업 탭에서 실행됩니다. 놓친 회차는 다음 실행 기회에 한 번 처리하며, 실행 중인 계정의 이용량과 대화 기록에 반영됩니다. 설정에서 저장한 작업을 삭제할 수 있습니다.

연결한 Gmail·Google Docs·Calendar의 자료는 앱별 읽기 권한을 승인한 뒤 선택합니다. Supabase의 Google 로그인 절차로 받은 앱 접근 토큰은 Chrome 세션 저장소에 보관합니다. 사용자 지정 MCP 서버의 이름과 주소는 기기에 계정별로 저장하고, 선택한 인증 토큰은 세션 저장소에 보관합니다. 자료 목록과 미리보기를 요청하면 해당 제공자에게 연결하고, 선택한 본문을 첨부해서 보낼 때 요기 서버와 모델에 전달합니다. 결제창을 닫은 뒤의 추가 제안 표시 여부는 이 기기에 계정별로 저장합니다.

## 1. 요기 서버로 전송·보관되는 정보

요기 서버는 Supabase 프로젝트에서 운영합니다. 확장 프로그램에는 방문 통계용 분석 스크립트나 광고 추적기를 삽입하지 않습니다. 공개 소개 웹사이트의 방문 통계는 아래 별도 항목과 같습니다.

**서버에 보관하는 정보**
- **Google 로그인 계정**: Google 로그인 때 Supabase 인증이 받는 계정 정보(이메일 등)와 요기 계정 ID
- **이용권**: 무료·Pro·Max 이용 상태와 유료 이용·체험 기간
- **결제 기록**: 결제를 시작한 시각·상품 ID·금액과 그때의 포함 사용량, 그로블이 알려 준 결제·환불·해지 사실(주문번호, 상품 ID, 금액, 발생 시각). 그로블이 보낸 원문과 카드 정보는 보관하지 않습니다.
- **사용량**: 요청마다 작업 ID, 단계 수와 실패한 단계 수, 목표 문장의 해시값(SHA-256). 사용량 집계에는 이 해시를 사용합니다. 모델을 호출할 때마다 화면 관찰 ID, 작업 ID, 시각, 실패 여부, 예약·차감한 금액을 기록합니다. 이용 기간별 무료 요청 수와 유료 이용 예산을 계산하고, 같은 단계의 중복 차감을 방지하는 데 씁니다.
- **계정 대화 기록**: 일반 Chrome 창에서 로그인한 사용자의 질문, 요기의 답변과 안내 이유, 제안한 입력 초안, 작업 결과, 시각 및 대화·질문 식별자를 보관합니다. 같은 계정의 기기에서 이어서 볼 수 있도록 최근 질문 최대 30개, 약 1MB까지 동기화합니다. 0.24.0 이전에 기기에만 저장한 대화는 사용자가 **이전 대화도 동기화**를 눌러야 계정에 추가됩니다. 시크릿 창의 대화는 동기화하지 않습니다.

**AI 모델에 전달하는 정보**

요기가 웹페이지에서 안내나 작업을 수행할 때 요기 서버가 아래 정보를 모델 제공자에게 전달합니다. 대화 기록에는 질문과 요기의 응답이 저장됩니다. 첨부 파일 자체, 화면 캡처, 관찰한 페이지 요소 목록, 작업별 조작 기록 원본은 대화 기록에 포함하지 않습니다.

자동 조작 도중 사용자가 다른 탭으로 전환해도 요기는 작업을 맡긴 문서, 또는 그 작업으로 이동한 문서에서 아래 정보를 계속 읽을 수 있습니다. 사용자가 열어 보고 있는 다른 탭의 화면을 해당 작업에 캡처하지 않습니다.

요기가 시작한 이동이 다른 공개 주소로 연결되면 허용된 작업 탭에서 도착 화면을 확인하고 같은 요청을 이어갑니다. 맞지 않는 페이지라면 이미 확인한 목적지 주소나 검색 시작 사이트(기본 Google 또는 설정에서 선택한 홈페이지)로 이동해 찾을 수 있습니다. 해당 경로와 시도한 주소는 작업의 문서·계정·승인 상태에 묶어 기기의 세션 저장소에 잠시 보관하며, 모델에는 선택용 이름과 일회용 ID를 제공합니다. 다른 사이트 접근은 Chrome 허용이 필요하고, 로그인·인증 주소와 결제·전송·삭제의 최종 실행은 자동 복구로 승인하지 않습니다.

- 사용자가 입력한 질문 또는 목표 문장과 선택한 안내 언어. 작업 도중 요기가 질문하면 사용자가 고른 항목이나 직접 입력한 답을 다음 모델 요청에 포함합니다. 페이지를 이동할 때는 질문과 답을 Chrome 세션에 임시 보관하며, 일반 창에서는 계정 대화 기록에도 남깁니다.
- 사용자가 파일 선택기에서 직접 첨부한 파일의 이름과 본문 또는 이미지. 전송 버튼을 누르면 텍스트는 내용 그대로, 이미지는 기기에서 크기를 줄이고 메타데이터를 제거한 PNG로 요기 서버와 모델 제공자에게 전달됩니다. 요기 서버는 첨부 원본을 데이터베이스에 보관하지 않습니다. 답변에서 인용한 내용은 대화 기록에 포함될 수 있습니다.
- 자동 조작과 승인 후 조작에서는 Chrome 디버거를 작업 탭에 잠시 연결해 조작 가능한 요소의 접근성 역할과 상태를 읽습니다. 요기 서버는 허용된 선택지와 작업 맥락을 OpenAI Decisions에 보내 다음 행동을 선택하며, 확장은 실행 직전에 같은 요소인지 다시 확인합니다.
- **그림판과 슬라이더에서 클릭·드래그 허용**을 켜면 자동 조작 중 작업 탭의 그림판 내용과 허용된 조작 버튼의 이미지, 위치 및 상태를 요기 서버와 OpenAI로 보냅니다. 개인적인 그림도 포함될 수 있습니다. Chrome 디버거는 해당 작업 탭에만 연결해 클릭과 드래그를 수행합니다. 원본 캡처는 기기 메모리에서 처리하며 파일로 저장하지 않습니다. Esc 또는 작업 중지로 연결을 종료할 수 있습니다.
- 현재 화면의 조작 가능한 요소 메타데이터(일회용 ID, 이름, 역할, 허용 동작, 주변 제목/문맥, 선택·체크 상태)
- 현재 화면에 보이는 글의 발췌(제목, 본문, 가격·목록·표 등). 화면에 보이는 로그인 후 내용도 포함될 수 있습니다. 입력폼, 코드, 대화창, 작성란이 있는 영역은 읽지 않으며 카드·주민·계좌번호, 이메일, 전화번호, 비밀번호 형태의 문구는 걸러냅니다
- 현재 작업의 최근 조작 최대 12단계 요약
- 같은 대화에서 이어서 요청할 때, 앞선 질문 최대 6건의 질문·답변과 요기가 제안한 입력 초안 일부(합계 최대 5,200자). 기록에 남은 첫 질문, 최근 질문과 현재 주제에 관련된 질문을 우선합니다. 새 대화는 빈 맥락으로 시작합니다.
- 이미지 입력을 지원하는 모델에 한해, 번호로 표시한 화면 요소 배치 도식 또는 기기에서 분류한 아이콘 기호 도식(기본 요소 안내에서 사용)

**전송하지 않는 정보**
- 입력 폼에 이미 적혀 있는 기존 내용이나 코드(변경 여부 비교를 위해 탭 메모리에서만 일시적으로 대조)
- 웹사이트의 쿠키와 로그인 정보
- 사용자가 동기화를 선택하지 않은 이전 로컬 대화 기록 전체 (해당 대화에서 직접 후속 질문을 하면 위에 설명한 일부 맥락이 모델 요청에 포함됩니다)

---

## 2. 제3자 서비스

- **OpenAI**는 요기 서버가 보낸 질문, 화면 요소와 결과 문구, 최근 작업 맥락 또는 화면 도식을 처리하여 다음 행동을 제안합니다. 페이지와 질문에 사용자가 직접 넣은 개인정보가 포함될 수 있습니다. 요기 로그인 세션은 모델에 전달하지 않습니다.
- **Google**: 로그인은 Google 계정 화면에서 진행하며, 요기는 비밀번호를 받지 않습니다.
- **Google 설문지**를 통해 사용 중 개선 의견을 보내거나 확장을 삭제한 뒤 삭제 이유를 남길 수 있습니다. 두 설문 모두 참여는 선택 사항이며, 요기 운영자가 제품 개선을 위해 응답을 읽습니다. 요기는 모든 사용자에게 같은 설문 링크를 제공합니다.
- **그로블(Groble)**: Pro 결제는 그로블 결제창에서 진행합니다. 카드 등 결제 수단 정보는 그로블이 처리하며 요기는 받지 않습니다. 결제를 계정과 연결하기 위해 결제 링크에 계정별 참조값을 붙입니다.
- **Supabase**: 계정, 대화 기록, 이용권, 결제 기록, 사용량을 보관하는 데이터베이스와 서버 함수를 제공합니다.

---

## 3. 기기 내부(로컬)에 저장되는 정보

- **확장 설정과 로그인 세션 (`chrome.storage.local`)**: 로그인 세션 토큰, 이용권 상태, 승인 방식, 안내 언어, 화면 테마, 커서 색상, 로고 위치, 안내 글자 크기, 읽어주는 목소리와 속도, 소리로 듣기 선택, 첫 사용 안내 표시 여부. 신뢰 컨텍스트(`TRUSTED_CONTEXTS`)로 접근을 제한해 일반 웹페이지의 스크립트는 읽을 수 없습니다.
- **대화 기록 (`chrome.storage.local`)**: 같은 계정의 대화 사본과 아직 서버에 반영하지 못한 변경을 보관합니다. 이전 버전에서 저장한 로컬 대화는 별도로 관리합니다. 요기가 누른 링크로 페이지가 바뀐 뒤 작업을 이어가지 못하면, 멈춘 이유를 적은 고정 문구와 해당 작업 식별자를 잠시 보관했다가 그 대화의 결과로 기록합니다. 이 문구에는 페이지 내용이나 목표가 들어가지 않습니다. 시크릿 창에서는 대화 기록을 읽거나 저장하지 않습니다.
- **세션 상태 (`chrome.storage.session`)**: 작업을 이어가기 위해 목표, 요기가 이 작업에서 한 조작의 기록(누른 대상의 이름과 요기가 입력한 짧은 값), 이동 중인 작업에 첨부한 파일의 이름 및 처리된 본문이나 이미지, 작업·탭·문서 식별자, 사용자·설정 확인 정보와 탭 이동 진행 상태를 임시 보관합니다. Chrome을 종료하면 삭제됩니다.

---

## 4. 음성 호출 기능

사용자가 음성 입력이나 받아쓰기를 켜면 요기 확장에서 마이크를 사용합니다. 첫 사용 시 요기 화면에서 Chrome의 마이크 권한을 요청합니다. 지속적으로 허용하면 같은 Chrome 프로필에서 다른 사이트를 열어도 이 권한을 재사용합니다. 사이트별 마이크 권한은 바뀌지 않습니다.

Chrome의 Web Speech API로 음성을 인식하며 호출을 기다리는 동안에도 Chrome 음성 서비스가 음성을 처리할 수 있습니다. 인식 결과는 음성 입력을 요청한 탭의 해당 문서에 전달됩니다. 요기 음성 입력 탭에서 원래 문서로 돌아갈 때는 사이트 이름과 탭·문서·요청 식별자를 Chrome 세션에 잠시 보관합니다. 사용 중인 탭을 떠나거나 패널을 닫으면 듣기가 중지됩니다. 요기는 음성 녹음 파일을 저장하지 않습니다.

요기가 안내를 읽을 때는 Chrome의 음성 합성을 사용합니다. 자동 선택은 기기에서 선택한 언어의 음성을 사용합니다. 설정에서 온라인 목소리를 직접 선택하면 읽을 문장이 해당 음성 제공자에게 전달될 수 있습니다.

받아쓰기 결과는 사용자가 선택한 입력칸에 넣습니다. 사용자가 그 글을 다듬어 달라고 요청하면, 요기가 직전에 입력한 부분과 수정 요청을 요기 서버에 보내 수정안을 만듭니다. 화면에서 선택한 부분을 설명하거나 가리켜 달라고 요청하면 해당 영역에서 읽을 수 있는 문구와 요소의 이름·역할·주변 문맥을 모델에 보냅니다.

---

## 5. Chrome 권한 사용 목적

| 권한 | 사용 목적 |
|---|---|
| `activeTab` | 사용자가 확장 아이콘이나 단축키로 요기를 호출한 현재 탭의 화면 요소를 읽고 커서/조작을 수행하기 위해 사용합니다. |
| `scripting` | 호출한 웹페이지에 요기 패널과 커서 UI를 표시하고 화면 요소를 관찰·조작하기 위해 사용합니다. |
| `storage` | 로그인 세션, 이용권 상태, 승인 방식, 안내 언어, 화면 테마, 커서 색상, 로고 위치, 대화 기록을 유지하기 위해 사용합니다. |
| `alarms` | 작업 탭의 사이트 접근 확인 시간이 지나면 Chrome을 통해 요기를 깨워 대기 상태와 권한 요청 표시를 정리합니다. |
| `offscreen` | 사용자가 마이크를 켠 동안 요기 확장 안에서 음성을 인식해 현재 문서의 요기 패널에 전달합니다. |
| `identity` | Google 로그인 창을 열고 로그인 결과를 확장으로 돌려받기 위해 사용합니다. |
| 요기 서버 주소 (`https://…supabase.co/*`) | 로그인, 이용권 확인, 대화 동기화, 모델 호출에 사용합니다. |
| `webNavigation` | 요기가 시작한 이동의 출처·리디렉션·문서 ID를 확인해 같은 작업을 이어가고 사용자가 직접 연 다른 페이지로 요청이 따라가지 않도록 합니다. 작업이 없는 탭의 주소를 저장하거나 모델로 보내지 않습니다. |
| `tabs` (선택 권한) | 사용자가 다른 탭이나 사이트로 작업을 이어갈 때 열린 탭 목록을 확인하고 전환하기 위해 요청 시에만 사용합니다. |
| `http://*/*`, `https://*/*` (선택 권한) | 도구 모음의 요기 입력창에서 작업을 보내면 사이트 접근 권한을 요청합니다. **허용하고 계속**을 누르면 Chrome에서 모든 웹사이트 접근을 한 번에 요청하고, **이 사이트만**을 누르면 목적지 사이트만 요청합니다. 허용한 접근은 설정의 **다른 사이트와 새 탭의 접근을 미리 허용**을 꺼서 해제할 수 있습니다. 작업을 이어갈 사이트에 권한이 필요하면 해당 탭의 Chrome 도구 모음에서 사이트 접근을 허용할 수 있습니다. 자동 작업을 맡긴 패널에서도 **사이트 접근 허용**을 선택할 수 있습니다. 설정에서 **다른 사이트와 새 탭의 접근을 미리 허용** 또는 **새 사이트에도 로고 표시**를 켜면 여러 사이트에 대한 접근을 요청합니다. |

---

## 6. 데이터 삭제

- **요기 패널 → 대화 목록**에서 대화 하나를 삭제하거나 **전체 삭제**를 선택할 수 있습니다. 삭제를 확인하면 해당 질문, 답변과 입력 초안이 지워지며 동기화된 대화의 삭제는 서버와 같은 계정의 다른 기기에도 연결 후 반영됩니다. 오래된 기기가 삭제한 기록을 다시 올리지 않도록 서버에는 내용 없이 삭제된 식별자를 보관합니다. **설정 → 대화 기록**에서도 대화 하나를 삭제할 수 있습니다.
- 로그아웃하면 이 기기에 저장된 로그인 세션이 삭제됩니다.
- Chrome에서 요기 확장을 제거하면 해당 기기의 설정, 로그인 세션과 로컬 대화 사본이 지워집니다. 계정에 동기화된 대화는 다시 로그인하면 볼 수 있습니다. 기기에서만 대기 중인 변경은 제거 전에 동기화해야 서버에 반영됩니다.
- 서버에 보관된 계정, 이용권, 결제 기록, 사용량의 삭제는 요기 운영자에게 요청해 주세요.

운영자는 HarryXDhoy입니다. 공개 문의에는 이메일, 결제번호 등 개인정보를 적지 마세요. [운영자 문의](https://github.com/HarryXDhoy/yogi/issues)

요기는 이용자 데이터를 판매하거나 광고 목적으로 제공하지 않습니다. Google API에서 받은 정보는 Chrome 웹 스토어 사용자 데이터 정책의 제한적 사용 요건에 따라 처리합니다. [Chrome 웹 스토어 사용자 데이터 정책](https://developer.chrome.com/docs/webstore/program-policies/policies#protecting_user_privacy)

---

## English Summary (for Chrome Web Store Review)

- **Account and hosted model:** Users sign in with Google through Supabase Auth. The Yogi server (a Supabase project) stores the account, plan and subscription periods, normalized billing facts received from the payment provider (Groble), and usage records for plan allowances and duplicate request detection (task ID, step and failed-step counts, a SHA-256 hash of the goal text, observation ID, time, whether the step failed, and the amount charged against the plan). Usage accounting uses the hash. Prompts are separately stored in signed-in conversation history. No analytics, ad tracking, or telemetry is used.
- **Data sent for model requests:** The user's prompt and page element metadata (temporary IDs, labels, roles, short context/status cues, and synthetic numbered layout/glyph schematics, plus the task drawing and verified control crops when visual pointer control is enabled) are sent to the Yogi server, which forwards them to the operator's AI model provider. Raw observations are not part of the saved conversation.
- When users explicitly send a file, its name and text or locally resized PNG are sent to the Yogi server and AI provider. The attachment itself is excluded from the conversation database. A temporary extension session checkpoint can carry it across a task navigation. Saved answers may quote it.
- Follow-ups can include excerpts of up to six earlier turns from the selected conversation, including questions, responses and model-generated drafts (5,200 characters total). The current task also carries up to 12 recent action summaries. A new conversation starts with empty conversation context.
- **Account history:** Signed-in users can open and continue conversations on another device. Supabase stores up to 30 recent turns (about 1 MB) of questions, replies, suggested drafts and outcomes per account. Pre-update local conversations are uploaded only when the user chooses to import them. Deletions sync across devices. Opaque deletion IDs prevent older copies from restoring deleted content.
- **Local storage:** The sign-in session, preferences, and conversation history (up to the 30 most recent entries per account, never saved in incognito windows) are kept in `chrome.storage.local` (`TRUSTED_CONTEXTS`).
- **Payments:** Card details are entered on Groble's checkout page and never reach Yogi.
- After removal, Chrome opens the same Google Forms survey URL for every user. Respondents may submit their reasons for removing Yogi and suggestions to the operator, or close the tab.
- **Spoken guidance:** Automatic narration uses an available on-device voice for the selected language. If the user selects an online voice, the speech provider may receive the text being read.
- **Voice input:** Starting voice input or dictation activates the extension’s microphone. A persistent Chrome permission for Yogi can be reused across websites within the same profile. The website does not receive microphone access. Chrome’s speech service may process audio, including while listening for the wake word. Recognition results go to the requesting document. Capture stops when leaving the listening tab or closing the panel. Yogi does not save audio recordings.
