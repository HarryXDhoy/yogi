# Intent: Yogi v2.3 — Human-Level Screen Perception Harness, Context Suggestions, Pro/Max Multi-Yogi Tabs & Side Panel Rail, Grok-Bot Logo & Clean Landing

- **Date:** 2026-12-06
- **Confirmed by:** User (explicit `"예"` after `/interview-me`)
- **Follows:** [docs/intent/yogi-v2-2-polish.md](./yogi-v2-2-polish.md)

---

## Confirmed Statement of Intent

- **Outcome:** ① Aside·최신 브라우저 에이전트 하네스(계층형 접근성/시맨틱 트리 + 매 스텝 SoM 시각 캡처 + 상태 변화 추적) 수준의 화면 인식·판단 성능으로 요기가 사람처럼 정확히 웹페이지를 파악·실행하게 만들고, ② 현재 탭 화면에 맞춘 동적 추천 제안(Suggestion), ③ 사이드 패널 열림 시 코너 요기 클릭으로 닫기 토글, ④ 사이드 패널 좌측 Grok Bot식 팀메이트 사이드바를 통해 **누구나 멀티탭 기능을 발견**할 수 있되, **Free 계정이 2번째 탭/멀티탭 버튼을 누르면 즉시 구독(페이월) 패널이 열리고 Pro(2탭)·Max(6탭) 계정에서만 실제로 병렬 실행**되며 작업 중인 탭들이 Chrome 탭 그룹(`요기`)과 탭 파비콘 위 요기 캐릭터 배지로 표시되도록 하며, ⑤ 프레임리스 Grok-Bot 최신 로고 전체 통일, ⑥ 랜딩 페이지의 자잘한 잔글·단일 업무 세부 설명 정리까지 완성합니다.
- **User:** 실제 웹페이지에서 똑똑하게 동작하는 AI 동반자를 원하는 일반 사용자(Free: 1탭 + 멀티탭 업그레이드 유도) 및 여러 탭에 팀메이트 요기를 띄워 동시에 일 시키는 Pro(2탭)·Max(6탭) 유료 사용자.
- **Why now:** 기능과 겉모습은 갖춰졌지만 ① 아직 모델이 화면 문맥·시각 변화를 Aside처럼 영리하게 못 읽고, ② 빈 화면 추천(Suggestion)이 고정 문구라 현재 페이지와 안 맞으며, ③ 멀티탭 요기가 탭 그룹·파비콘 캐릭터·사이드 패널 사이드바로 Grok Bot처럼 드러나지 않고 Free 유저가 기능을 인지·전환할 접점도 약하며, ④ 로고 박스·랜딩 잔글·코너 닫기 토글이 아쉽기 때문.
- **Success:**
  1. Aside·주요 agentic 브라우저 하네스의 화면 파싱·시각 그라운딩 기법을 깊이 조사해 요기에 적용하고, 모델이 매 스텝 구조 트리 + 최신 화면을 정확히 읽어 클릭·입력·탐색 실패를 현저히 줄인다(성능·정확도 최우선).
  2. 사이드 패널 첫 화면(`무엇을 도와드릴까요?`)에서 **현재 열린 탭의 페이지 맥락에 맞춘 3개 추천 버튼**이 동적으로 생성되고, 상단/빈 화면·확장 아이콘이 박스 없는 최신 프레임리스 Grok-Bot 커서 로고로 통일된다.
  3. 사이드 패널 좌측 Grok Bot식 팀메이트 사이드바에 **멀티탭 요기 기능(`+ 다른 탭에서 요기 추가` 등)이 항상 눈에 띄게 표시**되며, **Free 유저가 멀티탭 추가를 누르거나 2번째 작업을 시도하면 즉시 구독(Paywall) 모달이 열린다.** **Pro(2탭)·Max(6탭) 계정에서만** 실제 병렬 실행이 허용되고, 작업 중인 탭들은 Chrome 탭 그룹과 탭 파비콘 위 각 요기 캐릭터 커서 배지로 표시된다(완료 시 원래 파비콘 복원).
  4. 사이드 패널이 열려 있을 때 코너의 살아 있는 요기 아이콘을 누르면 사이드 패널이 닫힌다(열기/닫기 토글).
  5. 랜딩 페이지는 기존 Grok Bot 디자인 시스템과 핵심 메시지·기능/요금 정보만 남기고 자잘한 작은 글자·과도하게 상세한 단일 업무 설명을 걷어내 깔끔해진다.
- **Constraint:**
  - **100% OpenAI API** 유지 (타사 AI 모델/API 도입 금지).
  - 예약 작업(`chrome.alarms` / scheduled routines) 금지.
  - 실제 멀티탭 병렬 실행은 **Pro(2탭)·Max(6탭) 전용** (Free는 1탭 제한 + 멀티탭 시도 시 즉시 구독 패널 표시).
  - 기존 그로블 유료 구독자 계약 무중단 보존.
  - 단위/백엔드 테스트 및 실제 Chrome E2E 검증 통과 후 배포 및 `git push`.
- **Out of scope:**
  - OpenAI 외 타사 LLM 모델/API 사용.
  - Free 계정에 실제 멀티탭 실행 허용.
  - 랜딩 페이지 전체 구조 백지화 재설계.

---

## Downstream Specification

See [docs/spec/yogi-v2-3-harness-multitab.md](../spec/yogi-v2-3-harness-multitab.md) for the researched agentic perception design (`ariaTree` + `stepDelta` + per-step SoM vision), dynamic context suggestions, Pro/Max multi-Yogi tab groups & favicon character badges, Side Panel Grok-Bot teammate rail, corner close toggle, unified Grok-Bot logo, and clean landing spec.
