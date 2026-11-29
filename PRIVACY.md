# 개인정보처리방침 (Privacy Policy)

최종 수정일: 2026-11-29  
대상 제품: **요기 (Yogi)** Chrome 확장 프로그램 및 로컬 도우미

요기는 사용자의 브라우징 데이터를 수집하거나 자체 서버로 전송하지 않습니다. 이 문서는 요기가 어떤 정보를 어디로 전송하고, 어떻게 저장하며, Chrome 권한을 왜 요청하는지 실제 동작 기준으로 설명합니다.

---

## 1. 요기 자체 서버 수집 여부

요기는 별도의 백엔드 서버, 분석(Analytics), 광고 추적기, 원격 텔레메트리를 운영하지 않습니다. 사용자의 질문, 화면 정보, API 키, 설정값은 요기 개발자 측 서버로 전송되지 않습니다.

---

## 2. 사용자가 선택한 AI 제공자로 전송되는 정보

요기가 웹페이지에서 안내나 작업을 수행할 때, 사용자가 직접 설정한 AI 제공자(ChatGPT 구독 도우미, Claude API/웹앱, Gemini API/웹앱, 커스텀 OpenAI 호환 API)로만 다음 정보가 전송됩니다.

- 사용자가 입력한 질문 또는 목표 문장
- 현재 화면의 조작 가능한 요소 메타데이터(일회용 ID, 이름, 역할, 허용 동작, 주변 제목/문맥, 짧은 결과 문구)
- 작업 중 이전 단계의 짧은 요약 기록
- 이미지 입력을 지원하는 모델에 한해, 번호로 표시한 화면 요소 배치 도식 또는 온디바이스로 분류된 아이콘 기호 도식(원본 페이지 스크린샷이나 캡처된 픽셀은 전송하지 않음)

**전송하지 않는 정보**
- 입력 폼에 이미 적혀 있는 기존 내용이나 코드(변경 여부 비교를 위해 탭 메모리에서만 일시적으로 대조)
- 사용자의 API 키, 쿠키, 로그인 세션 토큰(API 요청 시 `credentials: 'omit'`, `referrerPolicy: 'no-referrer'` 적용)
- 설정 화면의 연결 확인(`GET /models` 등) 시에는 질문이나 화면 요소를 전송하지 않습니다.

전송된 데이터의 보관 및 처리 기준은 사용자가 선택한 AI 제공자의 개인정보처리방침을 따릅니다.

---

## 3. 기기 내부(로컬)에 저장되는 정보

- **확장 설정 (`chrome.storage.local`)**: 선택한 AI 제공자, 연결 방식, 모델 ID, 승인 방식, 커서 색상, 로고 위치, 새 사이트 로고 표시 여부. 신뢰 컨텍스트(`TRUSTED_CONTEXTS`)로 접근을 제한합니다.
- **API 키 (`IndexedDB`, `yogi-credentials`)**: 확장 프로그램 고유 출처(origin)의 IndexedDB에만 저장되며, 일반 웹페이지의 스크립트에서는 읽을 수 없습니다. 설정 화면의 **저장된 키 지우기** 버튼으로 언제든 삭제할 수 있습니다.
- **세션 상태 (`chrome.storage.session`)**: 진행 중인 탭 이동/작업 이어가기 체크포인트만 브라우저 세션 동안 임시 보관하며 Chrome 종료 시 삭제됩니다.
- **ChatGPT 구독 도우미 (`helper/`)**: 사용자의 컴퓨터에서 공식 OpenAI Codex CLI와 통신하는 로컬 브리지로만 동작합니다. 로그인과 자격 증명은 공식 Codex CLI가 직접 처리하며, 요기는 계정 비밀번호나 토큰을 저장하지 않습니다.

---

## 4. 음성 호출 기능

음성 호출을 사용자가 직접 켠 경우에만 현재 탭의 마이크가 활성화됩니다. 음성 인식은 Chrome의 Web Speech API를 사용하며, 음성이 Chrome 음성 인식 서비스에서 처리될 수 있습니다. 탭을 떠나거나 패널을 닫으면 마이크가 즉시 중지됩니다.

---

## 5. Chrome 권한 사용 목적

| 권한 | 사용 목적 |
|---|---|
| `activeTab` | 사용자가 확장 아이콘이나 단축키로 요기를 호출한 현재 탭의 화면 요소를 읽고 커서/조작을 수행하기 위해 사용합니다. |
| `scripting` | 호출한 웹페이지에 요기 패널과 커서 UI를 표시하고 화면 요소를 관찰·조작하기 위해 사용합니다. |
| `storage` | 사용자의 모델, 승인 방식, 커서 색상, 로고 위치 설정을 유지하기 위해 사용합니다. |
| `nativeMessaging` | ChatGPT 구독 연결을 선택한 사용자가 컴퓨터에 설치한 로컬 도우미(`com.yogi.codex`)와 통신하기 위해 사용합니다. |
| `tabs` (선택 권한) | 사용자가 다른 탭이나 사이트로 작업을 이어갈 때 열린 탭 목록을 확인하고 전환하기 위해 요청 시에만 사용합니다. |
| `http://*/*`, `https://*/*` (선택 권한) | 사용자가 설정한 API 서버에 요청하거나, 사용자가 **새 사이트에도 로고 표시**를 직접 켠 경우에만 요청합니다. |

---

## 6. 데이터 삭제

- Chrome 확장 프로그램 설정에서 **저장된 키 지우기**를 누르면 저장된 API 키가 즉시 삭제됩니다.
- Chrome에서 요기 확장을 제거하면 확장에 저장된 모든 설정과 API 키가 함께 삭제됩니다.
- ChatGPT 구독 도우미를 제거하려면 OS별 요기 도우미 폴더(`Library/Application Support/Yogi`, `%LOCALAPPDATA%\Yogi`, `~/.local/share/yogi`)와 Chrome NativeMessagingHosts 등록 파일(`com.yogi.codex.json`)을 삭제하세요.

---

## English Summary (for Chrome Web Store Review)

- **No developer-hosted backend or tracking:** Yogi does not collect, sell, or transmit user data to any developer-operated server.
- **Direct user-configured AI requests:** Page element metadata (temporary IDs, labels, roles, short context/status cues, and synthetic numbered layout/glyph schematics—never raw page screenshots or pre-existing form values) and the user's prompt are sent only to the AI provider explicitly configured by the user.
- **Local-only storage:** Preferences are stored in `chrome.storage.local` (`TRUSTED_CONTEXTS`), API keys are stored only in extension-origin IndexedDB (`yogi-credentials`), and ChatGPT subscription sign-in is handled locally via the official Codex CLI over Chrome Native Messaging (`com.yogi.codex`).
- **Voice input:** Microphone access is strictly opt-in per session via Chrome's Web Speech API and stops when leaving the tab or closing the panel.
