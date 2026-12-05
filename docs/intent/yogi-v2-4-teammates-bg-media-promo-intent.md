# Intent: Yogi v2.4 — Grok-Bot Persistent Teammates, HeyClicky Background Tasks & Live Subtitles, Image/File Creation, Polar Finalization, UX Bugfixes & Animated Promo Film

- **Date:** 2026-12-06
- **Confirmed by:** User (explicit `"맞아. 의도랑 스펙파일만들어"` after `/interview-me`)
- **Follows:** [docs/intent/yogi-v2-3-harness-multitab.md](./yogi-v2-3-harness-multitab.md)

---

## Confirmed Statement of Intent

- **Outcome:** 요기를 **Grok Bot식 영구 팀메이트** + **HeyClicky식 백그라운드 실행·큰 라이브 음성 자막·OS 알림** + **이미지 생성·파일 생성(브라우저 직접 + OpenAI 코드 인터프리터)** + **완전한 결제 전환 퍼널(Superwall 가격표·이탈 할인·Polar 마무리·기존 ₩4,900 업그레이드 안내)** + **직접 제작한 귀여운 Grok-Bot 스타일 애니메이션 프로모 영상**과 실사용 버그 수정 6종까지 갖춘 완성형 크롬 AI 동반자로 끌어올립니다.
- **User:** 무료 체험 후 멀티 팀메이트·백그라운드 작업·이미지/파일 생성에서 자연스럽게 업그레이드하는 Free 사용자, 기존 ₩4,900 구 Pro 구독자(다음 주기 새 Pro 업그레이드 안내 대상), 그리고 여러 영구 팀메이트 요기를 백그라운드로 동시 운용하는 Pro(2팀메이트/월 8,900원 예산)·Max(6팀메이트/월 18,900원 예산) 유료 사용자.
- **Why now:** 실사용 중 발견된 체감 불편(마우스 이동 정지, 커서 말풍선 `...` 잘림, 빨간 요기 3개 중복, 코너 Pro 색 미반영, 안경 미추적)을 해소하고, Grok Bot 수준의 영구 팀메이트·HeyClicky식 백그라운드·큰 라이브 자막·이미지/파일 생성·Polar 결제 마무리·귀여운 Grok-Bot 애니메이션 프로모 영상까지 완성해 제품력과 전환율을 동시에 높이기 때문.
- **Success:**
  1. **Grok Bot식 영구 팀메이트:** 좌측 사이드바에서 `+`로 이름·모양·색상·눈·악세사리·역할이 고유한 영구 팀메이트 요기를 생성·전환·관리(Free 1 / Pro 2 / Max 6, Free `+` 클릭 시 즉시 페이월).
  2. **HeyClicky식 백그라운드 작업 & OS 알림:** 긴 리서치·다단계 작업은 현재 탭을 방해하지 않는 백그라운드 탭(`요기` 탭 그룹)으로 자동 분류·실행되고, 완료·확인 필요·오류 시 OS 데스크톱 알림(`chrome.notifications`, 클릭 시 해당 탭 포커스)을 보냄(Free 백그라운드 하루 1회, Pro/Max 무제한).
  3. **이미지·파일 생성 & 전환 페이월:** 100% OpenAI API로 **이미지 생성**(`image_generation`) + **코드 인터프리터**(`.xlsx`/`.docx`/`.pdf`/차트) + 브라우저 직접 파일 생성(`MD/CSV/JSON/HTML/TXT/SVG`)을 지원하며, Free 유저는 이미지·고급 파일 첫 시도 및 가벼운 파일 2번째 시도(또는 일일 백그라운드 1회 초과) 시 **랜딩식 가격표 페이월**을 띄우고 닫으려 하면 **Exit-Intent 할인 카드**로 전환을 유도.
  4. **실사용 UX & 시각 버그 6종 완전 수정:**
     - ① 마우스 이동 시 멈춤 삭제(오직 `Esc` 또는 중지/내가 할게요 버튼 클릭만 정지).
     - ② 온페이지 커서 말풍선 `...` 잘림 없이 줄바꿈으로 전체 표시.
     - ③ Live 음성 대화 시 화면 하단 중앙에 HeyClicky식 큰 실시간 자막 표시.
     - ④ 코너 요기 Pro 색상 정상 동기화 + 안경 악세사리가 눈과 함께 마우스 추적.
     - ⑤ 크롬 상단 툴바 확장 아이콘을 유저가 고른 요기 모양·색상으로 동적 변경(`chrome.action.setIcon`) + 잔여 구 로고 파일(`share-yogi-cursor-v1.png` 등) 최신화.
     - ⑥ 기존 ₩4,900(예산 ₩4,500) 구독자 계약 보존 + "다음 달부터 더 넉넉한 새 Pro(월 ₩8,900 예산)로 업그레이드 가능" 안내 배너.
  5. **Polar 셋업 마무리 & Grok-Bot 애니메이션 프로모 영상:** Polar 체크아웃·웹훅·Exit-Intent 할인·랜딩 `?checkout=success` 완료 화면을 최종 점검·연결하고, 랜딩 영상(`landing/assets/yogi-e2e-demo.mp4` + 포스터)은 단순 화면 녹화 대신 **직접 연출한 귀여운 Grok-Bot 스타일 캐릭터 애니메이션 프로모 필름**(키네틱 타이포 + 살아 움직이는 팀메이트 요기들 + 백그라운드 멀티탭·캔버스·라이브 자막·파일/이미지 생성 하이라이트)으로 제작·교체.
- **Constraint:**
  - **100% OpenAI API** 유지 (타사 AI 모델/API 도입 금지).
  - 예약 작업(`chrome.alarms` / scheduled routines) 금지.
  - 모든 생성 비용(이미지·코드 인터프리터 포함)은 기존 KRW 월간 예산 원장에서 추가 과금 없이 정산.
  - 기존 ₩4,900(예산 ₩4,500) 구독자 계약 강제 변경/해지 금지.
  - 단위/백엔드 테스트 및 실제 Chrome E2E 검증 통과 후 배포 및 `git push`.
- **Out of scope:**
  - 단순 웹 화면 녹화 데모 영상.
  - OpenAI `file_search`(로컬 문서 벡터스토어 RAG) 구축.
  - `chrome://extensions` 관리 카드 정적 아이콘의 런타임 변경(Chrome 정책상 툴바 액션 아이콘만 동적 변경 가능).
  - Free 계정에 이미지 생성·고급 문서 생성·무제한 백그라운드 실행 허용.

---

## Downstream Specification

See [docs/spec/yogi-v2-4-teammates-bg-media-promo-spec.md](../spec/yogi-v2-4-teammates-bg-media-promo-spec.md) for the complete architecture, DB migration, OpenAI tool contracts, UI/UX bugfix specs, Polar finalization checklist, animated promo film production spec, and verification plan.
