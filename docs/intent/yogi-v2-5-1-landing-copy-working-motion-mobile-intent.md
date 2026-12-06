# Intent: Yogi v2.5.1 — 랜딩 과장 숫자 제거, 움직임만으로 '작업 중' 구별, 모바일 랜딩 정리

- **Date:** 2026-12-06
- **Confirmed by:** User (explicit `"맞아"` after `/interview-me`)
- **Follows:** [docs/intent/yogi-v2-5-polish-wakeword-theme-portal-intent.md](./yogi-v2-5-polish-wakeword-theme-portal-intent.md)

---

## Confirmed Statement of Intent

- **Outcome:**
  1. **랜딩 문구 현실화:** Before/After 카드의 `"탭 8개 수동 복사 · 18분"` / `"비교표·출처 자동 정리 · 42초"`처럼 근거 없는 시간 숫자를 **삭제**하고, 실제로 하는 일의 차이만 담은 현실적인 문장으로 바꿉니다(`landing/english.js` 영어판 동기화 포함). 같은 성격의 과장된 시간·효율 숫자가 랜딩 다른 곳에 있으면 함께 정리합니다.
  2. **작업 중 캐릭터 단순화:** `working` 상태에서 **표정을 바꾸지 않습니다.** 사용자가 고른 눈을 그대로 유지하고, 작업 중은 **움직임으로만** 구별합니다. v2.5에서 추가된 찌푸린 눈썹(`data-yogi-working-eyes`), 궤도 링·반짝이(`data-yogi-work-fx`)는 제거합니다.
  3. **모바일 랜딩 정리:** 모바일 폭(약 375–430px)에서 랜딩을 직접 열어보고 깨지거나 잘리는 곳을 고칩니다.
- **User:** 랜딩을 보는 방문자, 그리고 확장 프로그램에서 요기가 일하는 모습을 보는 사용자.
- **Why now:** v2.5의 작업 중 연출이 과하고(찌푸린 눈·링·반짝이·액세서리가 한꺼번에 겹침), 랜딩 숫자가 믿기 어려워 신뢰를 깎고 있음.
- **Success:**
  1. 랜딩(한/영)에 근거 없는 시간 숫자(`18분`, `42초` 등)가 없습니다.
  2. 작업 중 요기는 대기 중과 **같은 얼굴**로, 더 활발한 움직임만으로 한눈에 구분됩니다.
  3. 모바일 폭 랜딩 스크린샷에서 가로 스크롤·잘림·겹침 없이 레이아웃이 정상입니다.
- **Constraint:**
  - 작업 중 움직임 하나를 사이드패널, 모서리 펫, 실시간 커서, 컴패니언, Character Studio, 랜딩 미리보기에 똑같이 적용합니다.
  - `prefers-reduced-motion: reduce` 설정을 지킵니다.
- **Out of scope:**
  - 확장 프로그램 화면(사이드패널·설정 등)의 모바일 대응.
  - 완료(`done`)·대기 확인(`waiting`)·오류(`error`) 상태 연출 변경.
  - 랜딩 전체 리디자인.

---

## Downstream Specification

See [docs/spec/yogi-v2-5-1-landing-copy-working-motion-mobile-spec.md](../spec/yogi-v2-5-1-landing-copy-working-motion-mobile-spec.md).
