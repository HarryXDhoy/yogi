# Intent: Yogi v2 Clean-Slate Rewrite (HeyClicky UX + Grok Bot Design System + Landing Mock Fix)

- **Date:** 2026-12-05
- **Confirmed by:** User (explicit `"yes"` after `/interview-me`)
- **Baseline commit:** `origin/main` @ `2b36a32` (v0.32.0)

---

## Confirmed Statement of Intent

- **Outcome:** `main`에 최신본을 sync하고 불필요한 워크트리·미커밋 작업·원격 브랜치를 오류 없이 전부 정리한 뒤, Google 로그인·Supabase·한/영 지원·결제/크레딧·Gemini Live 같은 실시간 음성 호출을 포함해 요기(온보딩·확장·백엔드)를 백지에서 새로 작성하고, `grok.com/product/bot`에서 직접 뽑은 디자인 시스템과 HeyClicky 느낌의 UX/UI를 적용하며, 랜딩 페이지의 실제 웹사이트(위키백과 등) 스크린샷을 가짜 예시로 교체.
- **User:** 복잡한 설정이나 전문 지식 없이 바로 설치해서 쓰고 싶은 일반 비전문가 사용자(한국어/영어).
- **Why now:** 여러 브랜치로 흩어진 기존 코드와 중간에 멈추거나 멍청하게 행동하는 에이전트·실제 사이트 캡처가 들어간 랜딩을 정리하고, 처음부터 매끄러운 HeyClicky급 브라우저 agentic AI 하네스로 리셋하기 위함.
- **Success:** 실제 Chrome에서 에러가 없고, 비전문가가 간단한 설정·온보딩 직후 텍스트나 실시간 음성으로 아무 작업이나 시켰을 때 AI가 Grok Bot처럼 똑똑하게 임의 중단 없이 끝까지 브라우저를 매끄럽게 조작하며, 온보딩과 확장 전체가 완전히 HeyClicky 느낌의 UX/UI + `grok.com/product/bot` 디자인 시스템으로 완성됨.
- **Constraint:** AI 모델 구성(에이전트·실시간 음성 포함)은 **전부 OpenAI(GPT) API**에서만 선택하고, 결제/크레딧은 새로 코딩하되 **원래 가격과 사용량 제한 수치를 동일하게 유지**하며, Supabase 백엔드는 기존 호환에 묶이지 않고 자유롭게 갈아엎고 배포.
- **Out of scope:** 예약 작업(scheduled work) 기능(전면 삭제), 랜딩 페이지 자체의 디자인/레이아웃 개편(랜딩에는 Grok Bot 디자인 시스템·HeyClicky UX 미적용, 사진만 가짜 예시로 교체), OpenAI(GPT) 외 타사 AI API 사용, 랜딩에 위키백과 같은 실제 서드파티 웹사이트 캡처 사용.

---

## Key Decisions Locked During Interview

1. **Repository hygiene first:** Consolidate onto a single clean `main` repository synced to the latest `origin/main`, inspect uncommitted changes and remote branches, and delete every unnecessary worktree/branch cleanly without git errors.
2. **True clean-slate rewrite:** Do not patch legacy extension or Supabase spaghetti — rewrite extension, onboarding, and Supabase backend cleanly from scratch, including Google sign-in, Korean/English i18n, and billing/quota enforcement.
3. **Strict surface boundary for design & UX:**
   - **Landing page:** Keep existing layout and visual design intact. Only replace real-site screenshots (e.g., Wikipedia captures) with clean mock/illustrative examples (and remove stale scheduled-routine text).
   - **Onboarding + Extension (everything except landing page):** Apply the **Grok Bot Design System** (extracted directly from `https://grok.com/product/bot`) paired with **HeyClicky-grade UX/UI** and agentic execution feel.
4. **AI provider boundary:** **100% OpenAI (GPT) API** for both the browser agent harness and the Gemini-Live-like real-time voice experience (via OpenAI Realtime API).
5. **Pricing & usage parity:** Rewrite billing/quota logic cleanly from scratch, preserving the exact existing KRW prices and usage limits (Free 10/month; Pro Monthly 4,900 KRW / Annual 53,900 KRW with 4,500 KRW monthly AI budget; Groble payment flow; no overage billing).
6. **Non-expert bar:** Zero developer jargon, zero API-key setup, minimal settings, zero runtime errors, and resilient autonomous execution that self-corrects instead of stalling mid-task.
7. **Explicit removal:** Completely delete scheduled work / routines (`예약 작업`).

---

## Downstream Spec

See [docs/spec/yogi-v2-rewrite.md](../spec/yogi-v2-rewrite.md) for the complete technical, UX, design system, and verification specification.
