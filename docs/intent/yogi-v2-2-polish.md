# Intent: Yogi v2.2 Polish — Aside-Speed Harness, Living Grok-Bot Pets, Interactive Onboarding, Grok-Bot Landing & Dual Billing Cleanup

- **Date:** 2026-12-05
- **Confirmed by:** User (explicit `"yes"` after `/interview-me`)
- **Follows:** [docs/intent/yogi-v2-2-flagship.md](./yogi-v2-2-flagship.md)

---

## Confirmed Statement of Intent

- **Outcome:** Yogi v2.2를 (1) 1~2초 내 매끄럽게 반응하고 화면 인식·클릭·텍스트 입력 실패율이 현저히 낮은 고속 에이전트 엔진, (2) 테두리 없는 살아 움직이는 눈동자·물리 펫(코너 버튼·커서·패널·온보딩·랜딩 전체), (3) `https://grok.com/product/bot` 디자인 시스템과 스크롤 인터랙션을 충실히 반영한 랜딩 페이지 & 친근한 인터랙티브 온보딩, (4) 모든 탭에서 안정적으로 동작하는 `Alt+Shift+V` 라이브 보이스 단축키, (5) Polar.sh 직접 셋업 + 불필요한 그로블 상품 정리 + 연간 **2개월 무료**(Pro ₩99,000 / $79.90, Max ₩199,000 / $159.90) 할인 비주얼 강조, (6) Supabase·Vercel·CWS 드래프트 갱신 및 `git push`까지 완성합니다.
- **User:** 한국·글로벌 크롬 일반 사용자(무료/Pro/Max) 및 실사용 테스트·출시를 준비 중인 메이커 본인.
- **Why now:** v2.2 기능 체크리스트는 구현됐으나 실사용 테스트에서 ① 스텝당 체감 속도가 느리고(3~7초+) 화면 인식·텍스트 입력 실패율이 높으며, ② 커서 움직임과 애니메이션이 부드럽지 않고, ③ 코너 런처 버튼의 윤곽/배지 디자인이 촌스러우며 펫이 Grok Bot처럼 살아 움직이지 않고, ④ 온보딩(`welcome.html`)과 랜딩 페이지(`landing/`)가 단순하고 스크롤 이펙트가 부족하며, ⑤ `Alt+Shift+V` 라이브 보이스 단축키 미작동·Polar.sh 미연동·그로블 불필요 상품 잔존·연간 2개월 할인 미적용·원격 `git push`가 남아 있기 때문.
- **Success:**
  1. 실제 웹페이지에서 **1~2초 이내**에 커서가 60fps 물리 곡선(베지에 + 스프링 + 눈동자 방향 추적)으로 이동해 정확히 클릭하고, 일반 `<input>`·`<textarea>`·React/Vue 제어 입력·`contenteditable`(Notion/Gmail/네이버/유튜브 등)·Shadow DOM 입력창에 텍스트를 누락 없이 안정적으로 입력한다.
  2. 코너 런처 버튼은 **테두리·배경 pill 없이 살아 움직이는 펫 단독 형태**로 바뀌고, 펫이 등장하는 모든 화면(코너 런처, 온페이지 커서, 사이드 패널, 캐릭터 스튜디오, 온보딩, 랜딩)에서 Grok Bot처럼 눈동자가 마우스/타깃을 따라 움직이고 자연스럽게 깜빡이며 호흡·탄성 애니메이션을 보여준다.
  3. `Alt+Shift+V` 단축키가 일반 웹페이지와 제한된 탭(`chrome://newtab` 등) 모두에서 라이브 보이스를 즉시 토글(시작/중지)한다.
  4. 온보딩(`welcome.html`)이 살아 움직이는 펫의 인사 → 나만의 펫 꾸미기 → 1클릭 Google 로그인 & 권한 허용 → 매끄러운 60fps 라이브 데모 → 7일 무료 체험으로 자연스럽게 이어진다.
  5. 랜딩 페이지(`landing/`)가 `https://grok.com/product/bot`의 다크-퍼스트 웜 차콜(`#131211` / `#201f1d`, 라이트 웜 아이보리 전환 지원), 좌우 비대칭 에디토리얼 히어로, 인터랙티브 앱 쇼케이스, 마우스·스크롤 반응형 Grok Bot 펫 퍼레이드, 2열 인터랙티브 벤토 카드, Before/After 케이스 카드, 스크롤 연동 모션으로 전면 업그레이드된다.
  6. 연간 결제가 **정확히 2개월 무료**(Pro ₩99,000 / $79.90, Max ₩199,000 / $159.90)로 통일되고 취소선 원가 + 할인 배지로 비주얼 강조되며, 불필요한 그로블 상품 중 삭제 가능한 것만 정리(기존 구독자 상품 `f4T5ge` 등 무중단 보존)하고, Polar.sh Organization·상품 4개·웹훅·API 토큰·Supabase secrets를 직접 연결한 뒤(정부 신분증 KYC/정산 계좌 연결만 필요 시 안내), Vercel·Supabase·CWS `v2.2.0` 드래프트 갱신 및 `git push origin main`까지 완료한다.
- **Constraint:**
  - **100% OpenAI API** 유지 (타사 AI 모델/API 도입 금지).
  - 기존 그로블 유료 구독자 계약(`f4T5ge` 등 활성 구독자 연결 상품)은 **절대 무중단 보존**, 삭제 가능한 불필요 상품만 제거.
  - Polar.sh에서 법적 본인인증(정부 신분증 KYC / 정산 은행 계좌)이 강제되는 단계만 사용자에게 안내하고, 그 외 설정은 전부 직접 수행.
  - 예약 작업(`chrome.alarms` / scheduled routines) 금지.
- **Out of scope:**
  - Chrome Web Store 최종 **Submit for review** 클릭 (드래프트 저장까지만 유지).
  - OpenAI 외 타사 LLM 도입.
  - 백그라운드 예약/루틴 기능 추가.
  - Polar.sh 정부 신분증 KYC 대리 제출.

---

## Downstream Specification

See [docs/spec/yogi-v2-2-polish.md](../spec/yogi-v2-2-polish.md) for the complete architecture, performance engineering, living pet & cursor physics, onboarding, Grok-Bot landing system, billing, and verification plan.
