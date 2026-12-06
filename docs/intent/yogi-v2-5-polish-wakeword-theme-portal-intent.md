# Intent: Yogi v2.5 — Hands-Free Wake Word ("요기야" / "Hey Yogi"), Dynamic Character Theme, Unlimited Saved Teammates, Working/Idle Expressions, Bigger Glasses & Accessories, Live E2E First-Use Guide, Tab Ungroup + Confetti, Polar/Groble Coupons & Portal, and Real-World Bugfixes

- **Date:** 2026-12-06
- **Confirmed by:** User (explicit `"확정"` after `/interview-me`)
- **Follows:** [docs/intent/yogi-v2-4-teammates-bg-media-promo-intent.md](./yogi-v2-4-teammates-bg-media-promo-intent.md)

---

## Confirmed Statement of Intent

- **Outcome:** Yogi v2.4 실사용에서 드러난 버그(팀메이트 커스텀 중 자동 닫힘, 라이브 음성 화면 깜빡임, 빌링 포털 미작동, 삭제 설문 누락)를 모두 수정하고, **좌측 팀메이트 레일 미니마이즈 · Pro/Max 팀메이트 저장 무제한(동시 실행은 Pro 2/Max 6 유지) · `working`/`idle` 캐릭터 차별화 · 더 큰 안경과 신규 액세서리 다수 · 캐릭터 색상 기반 전체 동적 테마 · `"요기야"` / `"Hey Yogi"` 웨이크워드 자동 Live 음성 모드 · 비로그인 결제 시 즉시 Google 로그인 연동 · 온보딩 직후 실제 웹페이지 위 스텝별 E2E 첫 사용 가이드 · 작업 완료 시 `"요기"` 탭 그룹 자동 해제 + Confetti 설정 · 외화(USD)=Polar / 원화(KRW)=그로블 양쪽 쿠폰 및 빌링 포털 완성 · Settings 푸터 랜딩 버튼**을 갖춘 Yogi v2.5로 완성합니다.
- **User:** 처음 설치해 실제 웹페이지에서 자기 요청으로 첫 작업을 완료하는 신규 사용자, `"요기야"` / `"Hey Yogi"` 호출로 손을 대지 않고 Live 음성을 켜는 사용자, 비로그인 상태에서 바로 결제하려는 전환 사용자, 개성 있는 팀메이트를 무제한 저장해 운용하는 Pro/Max 유료 사용자, 그리고 구독 관리·삭제 피드백 경로를 이용하는 기존 사용자.
- **Why now:** 실사용 중 확인된 핵심 마찰(팀메이트 추가 자동 닫힘·라이브 음성 깜빡임·빌링 포털 링크)을 즉시 해소하고, 호출 한마디로 깨어나는 동반자 경험과 첫 사용 전환·애착감을 한 단계 끌어올리기 위함.
- **Success:**
  1. **삭제 설문 복구 & Settings 푸터 랜딩 링크:** 확장 삭제 시 기존 Google Form 설문(`chrome.runtime.setUninstallURL`)이 다시 열리고, Settings 푸터에 랜딩 페이지(`https://yogi-yogi.vercel.app/`) 이동 버튼이 추가됨.
  2. **좌측 팀메이트 레일 미니마이즈 & 커스텀 자동 닫힘 버그 수정 & Pro/Max 저장 무제한:**
     - 좌측 58px 팀메이트 세로 레일을 원클릭으로 접고 펼쳐 채팅 영역을 넓게 사용할 수 있음.
     - `+` 팀메이트 생성기에서 색상·모양·눈·액세서리·템플릿을 클릭해도 창이 자동으로 닫히지 않고 정상 저장됨.
     - Free는 1명, Pro·Max는 영구 팀메이트를 **개수 제한 없이 무제한 저장**할 수 있으며, **동시 실행 탭 한도는 기존대로 유지**(Free 1 / Pro 2 / Max 6).
  3. **캐릭터 색상 기반 전체 동적 테마 & `working`/`idle` 차별화 & 큰 안경·다수 신규 액세서리:**
     - 현재 활성 요기(또는 선택한 팀메이트) 색상에 맞춰 사이드패널·배지·마이크 버튼·프로그레스·포커스 링 등 전체 액센트 테마가 실시간 동기화됨(민트 요기일 때 보라색 잔여 UI 없음).
     - `working` 상태(집중 표정 + 작업 스파크/궤도 링 + 활기찬 모션)와 `idle` 상태(여유로운 숨쉬기 + 깜빡임)가 한눈에 구분됨.
     - 안경을 더 크고 선명하게 키우고, 왕관·헤드폰·베레모·리본·선글라스·새싹·꽃·마법모자 등 신규 액세서리를 다수 추가.
  4. **라이브 음성 모드 깜빡임 완전 제거 & `"요기야"` / `"Hey Yogi"` 웨이크워드 자동 Live 음성:**
     - `micLevel` 고빈도 업데이트가 타임라인을 재렌더해 깜빡이게 하지 않고 웨이브폼 바만 부드럽게 갱신.
     - Settings 및 사이드패널 토글로 웨이크워드를 켜두면 브라우저 내장 음성 인식(`SpeechRecognition`, 추가 AI 비용 0원)으로 대기하다가 `"요기야"` / `"헤이 요기"` / `"Hey Yogi"` 감지 시 자동으로 OpenAI Realtime Live 음성 모드를 켜고, 대화 종료 후 자동 재대기.
  5. **비로그인 즉시 로그인 결제 & 온보딩 직후 실제 웹페이지 E2E 첫 사용 가이드:**
     - 로그인하지 않은 상태에서 업그레이드/결제 버튼 클릭 시 자동으로 Google 로그인을 먼저 실행하고 로그인 완료 즉시 선택한 결제로 자연스럽게 이어감.
     - 온보딩 완료 직후 미리 정해진 가짜 데모가 아니라 **실제 웹페이지 위에서 유저가 직접 자기 요청을 입력해 첫 작업을 완료**할 때까지 스텝별로 안내하는 인터랙티브 E2E 코치 가이드가 실행됨.
  6. **작업 완료 시 `"요기"` 탭 그룹 자동 해제 & Confetti 설정:**
     - 작업 완료(`done`)·중지(`stop`)·오류(`error`) 시 해당 탭이 더 이상 실행 중인 작업이 없으면 `"요기"` 탭 그룹을 자동 해제.
     - 작업 완료 시 축하 Confetti 효과(기본 ON)를 재생하며, Settings에서 ON/OFF 토글 가능.
  7. **외화(USD)=Polar / 원화(KRW)=그로블 유지 + 양쪽 쿠폰 및 Billing Portal 정상화:**
     - 외화(USD)는 Polar.sh, 원화(KRW)는 그로블 결제 유지.
     - `Open billing portal`이 Polar 구독자에게는 공식 Polar Customer Portal 인증 세션 링크를 열어주고, 그로블 구독자에게는 실제 그로블 구매/구독 관리 페이지를 열어줌.
     - Polar(`POLAR_EXIT_DISCOUNT_ID`)와 그로블(`GROBLE_PRO_MONTHLY_DISCOUNT_URL`) 양쪽 이탈 할인 쿠폰까지 직접 셋업·시크릿 반영 후 프로덕션 배포·검증·`git push`까지 마무리.
- **Constraint:**
  - **100% OpenAI API** 유지 (웨이크워드 대기만 브라우저 내장 SpeechRecognition으로 무과금 처리).
  - 예약 작업(`chrome.alarms`) 금지.
  - 기존 그로블 ₩4,900(예산 ₩4,500) 구독자 계약 보존.
  - 외화=Polar / 원화=그로블 결제 분담 유지.
  - 동시 실행 탭 한도(Free 1 / Pro 2 / Max 6) 유지.
  - 크롬 마이크 정책상 웨이크워드 상시 대기는 마이크 권한 동의 + 토글 기반으로 투명하게 동작.
  - 단위/백엔드 테스트 및 실제 Chrome E2E 검증 통과 후 배포 및 `git push`.
- **Out of scope:**
  - 한국 원화 결제의 Polar 전환.
  - Pro/Max 동시 실행 탭 한도 확대.
  - 미리 정해진 고정 시나리오대로만 돌아가는 온보딩 가짜 데모.
  - 마이크 권한 없이 몰래 녹음하는 비인가 백그라운드 청취.
  - 외부 대시보드(Polar/그로블) 접근 통제 우회(로그인이 필요한 경우 사용자 확인 요청).

---

## Downstream Specification

See [docs/spec/yogi-v2-5-polish-wakeword-theme-portal-spec.md](../spec/yogi-v2-5-polish-wakeword-theme-portal-spec.md) for the complete architecture, bugfix details, wake-word engine, dynamic character theming, interactive E2E first-use guide, Polar Customer Portal & coupon wiring, and verification plan.
