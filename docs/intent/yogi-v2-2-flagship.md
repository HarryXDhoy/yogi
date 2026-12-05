# Intent: Yogi v2.2 Flagship Harness, Dual KRW/USD Monetization, Character Studio & Real E2E Demo

- **Date:** 2026-12-05
- **Confirmed by:** User (explicit `"yes"` after `/interview-me`)
- **Baseline commit:** `origin/main` @ `c2fa00a` (v2.1.0)

---

## Confirmed Statement of Intent

- **Outcome:** 요기 v2.2를 **실시간 대화·실행 하네스 완성판**(마크다운 뷰 + 복사, 질문 카드 내 직접 타이핑, 대화 기록 저장/검색/이어하기/삭제, 실시간 음성 `response.cancel` 크래시 수정, `<canvas>` 위 자유 손그림 + 화면 자유 주석 및 선명한 하단/커서 자막, **ChatGPT Dots식 캐릭터 커스터마이즈 + Pro/Max 전용 ChatGPT Pets 파일(`.codex-pet.zip` / `pet.json` + `spritesheet.webp`/`.png`) 직접 업로드 호환**, 확장 UI·랜딩페이지(`landing/`) 전체의 `grok.com/product/bot` 디자인 시스템 전면 통일)으로 업그레이드하고, **Free / Pro / Max(월·연간) + 한국(그로블 KRW)·해외(Polar.sh USD) 이중 결제 + Superwall 4단계 수익화 페이월**을 구축하며, **실제 Chrome에서 요기 v2.2가 동작하는 진짜 E2E 데모 영상**을 제작해 **새 랜딩페이지 탑재 + `harryjaewon@gmail.com` YouTube 채널 업로드 + Chrome Web Store 개발자 대시보드 드래프트 프로모션 영상 등록**까지 완료.
- **User:** 한국어·영어 일반 사용자 및 학습/업무 헤비 유저(기존 그로블 유료 구독자 4명 포함).
- **Why now:** 실사용에서 ① 4,500원 예산이 반나절 만에 1,186원 소진될 만큼 부족하고, ② 마크다운 깨짐·음성 크래시·질문 카드 답변 불가·대화 기록 부재·자막/손그림 한계가 드러났으며, ③ 확장과 랜딩 전체를 `grok.com/product/bot` 수준의 플래그십 완성도로 다듬고 해외 USD 결제·전환율 높은 페이월·캐릭터 커스터마이징·진짜 E2E 데모 영상(랜딩 + 스토어 등록정보)으로 신뢰도와 실제 유료 매출을 동시에 끌어올려야 하기 때문.
- **Success:**
  1. 응답이 깔끔한 마크다운(굵기·목록·표·코드·링크·복사)으로 렌더링되고, 질문 카드 안에서 직접 답변 타이핑 가능 + 사이드 패널에서 이전 대화 기록을 검색·재개·삭제할 수 있음.
  2. 실시간 음성이 첫 발화에서 끊기지 않고 안정적으로 동작하며, 지오지브라 같은 `<canvas>` 위 자유 손그림과 화면 어디든 그리는 주석·선명한 하단/커서 자막이 정상 표시됨.
  3. ChatGPT Dots식 캐릭터 커스터마이징(이름·색상·눈 표정·액세서리·말투/성격 프리셋)이 실시간 미리보기로 동작하고, **Pro·Max**에서는 ChatGPT Pets 규격(`.codex-pet.zip` / `pet.json` + `spritesheet.webp`/`.png`) 커스텀 캐릭터 파일을 직접 업로드해 요기 커서·아바타로 구동할 수 있음.
  4. 확장 UI와 랜딩페이지(`landing/`) 전체가 `grok.com/product/bot` 모노크롬·웜 아이보리 디자인 시스템으로 통일됨.
  5. **Free(0원/월 10건/동시 1탭) · Pro(월 9,900원·연 108,900원 / $7.99·$79.99 · 월 AI 예산 8,900원 · 동시 2탭 · 커스텀 캐릭터 업로드) · Max(월 19,900원·연 218,900원 / $15.99·$159.99 · 월 AI 예산 18,900원 · 동시 6탭·긴 작업/음성 한도 확대 · 커스텀 캐릭터 업로드)**와 Superwall 4단계 페이월(7일 무료 체험+종료 전 알림, 이탈 시 1회 재제안, 목표 기반 다단계 선택지, 개인화 문구)이 동작하며, 기존 그로블 구독자 4명은 계약 조건 그대로 끊김 없이 유지됨.
  6. 실제 Chrome에서 요기 v2.2 확장이 실시간으로 동작하는 **진짜 E2E HD 데모 영상(`.mp4`)**을 제작해 새 랜딩페이지에 탑재하고, **`harryjaewon@gmail.com` YouTube 채널**에 업로드한 뒤 해당 URL을 **Chrome Web Store 개발자 대시보드 드래프트** 프로모션 영상으로 등록 완료.
- **Constraint:** AI 모델·검색·음성은 **100% OpenAI API** 유지, 기존 그로블 유료 구독자 무중단 유지, 경쟁사($20) 대비 확실히 저렴한 가격 + 구독자당 약 1,000원 마진 지향, 그로블·Polar·YouTube(`harryjaewon@gmail.com`)·Chrome Web Store 대시보드 인증/업로드는 사용자 세션(Aside)을 통해 안전하게 진행.
- **Out of scope:** 예약 작업(scheduled routines / `chrome.alarms`), 타사 AI API 도입, 해외 법인 설립(Stripe 직접 정산용 미국 LLC 등).

---

## Downstream Spec

See [docs/spec/yogi-v2-2-flagship.md](../spec/yogi-v2-2-flagship.md) for the complete technical, UX, billing, monetization, character studio, landing redesign, and real E2E demo video specification.
