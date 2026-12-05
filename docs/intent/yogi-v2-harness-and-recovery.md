# Intent: Yogi v2.1 Harness Upgrade, v1 Subscriber Recovery & Chrome Web Store Publish

- **Date:** 2026-12-05
- **Confirmed by:** User (explicit `"yes"` after `/interview-me`)
- **Baseline commit:** `origin/main` @ `8bdaf8b` (v2.0.0)

---

## Confirmed Statement of Intent

- **Outcome:** 기존 v1 그로블 유료 구독자들의 구독과 사용량을 v2 DB에 누락 없이 복구하고, 요기 v2를 Chrome Side Panel + 모서리 상시 런처 + Grok Bot급 비주얼·애니메이션·Pro 다중 동시 실행 + HeyClicky식 화면 박스/자막·선명한 커서 + 빈약하지 않은 눈과 도구(상시/적응형 Set-of-Marks 비전, 클릭 목적지·상태 포함 스냅샷, 온라인 웹 검색 도구, 배치 실행, 드래그·호버·추출·CDP 폴백, 동일 실패 무한 반복 원천 차단)를 갖춘 진정한 크롬 에이전트 하네스로 고도화한 뒤, Chrome Web Store에 공식 홈페이지(Official URL) 연결과 함께 배포.
- **User:** 일반 비전문가(한국어/영어) 및 기존 v1 Pro 유료 구독자.
- **Why now:** v2 배포 직후 기존 유료 구독자가 무료로 표시되는 문제가 생겼고, 실제 9건 사용 테스트에서 Chrome 내부/웹스토어 페이지 스크립트 오류(`The extensions gallery cannot be scripted.`), 빈약한 눈·도구, 같은 동작을 무식하게 반복하는 한계가 드러났기 때문.
- **Success:**
  1. 기존 v1 유료 구독자가 재로그인/새로고침만으로 본인 Pro 이용권과 사용량을 정상 불러옴.
  2. 새 탭·크롬 웹스토어 포함 어떤 탭에서도 오류 없이 열리며 일반 웹 모서리 요기 버튼으로 즉시 호출됨.
  3. 실제 웹 작업에서 같은 실패를 반복하지 않고 비전·온라인 검색·박스/자막 안내·선명한 커서·Pro 다중 동시 실행이 Grok Bot/Claude 확장처럼 매끄럽게 동작함.
  4. Chrome Web Store 등록정보에 공식 홈페이지 링크(`yogi-yogi.vercel.app`)가 연결되어 최신 빌드가 제출됨.
- **Constraint:** AI 모델·검색·실시간 음성은 **100% OpenAI API** 유지, 기존 원화 가격과 한도(무료 월 10건 / Pro 월 4,900원·연 53,900원·매월 AI 예산 4,500원) 유지, 토큰을 다소 더 쓰더라도 멍청한 반복 없이 한 번에 정확히 끝내는 품질 우선, Chrome Web Store·그로블 대시보드 로그인 본인 확인은 사용자 브라우저 세션(Aside)을 통해 안전하게 진행.
- **Out of scope:** 예약 작업(scheduled routines) 부활, 랜딩 페이지 레이아웃·디자인 개편, OpenAI 외 타사 AI API 도입, 원화 가격·예산 정책 변경.

---

## Downstream Spec

See [docs/spec/yogi-v2-harness-and-recovery.md](../spec/yogi-v2-harness-and-recovery.md) for the complete technical, UX, recovery, and verification specification.
