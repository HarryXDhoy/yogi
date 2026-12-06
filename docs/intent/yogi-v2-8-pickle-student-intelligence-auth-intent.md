# Intent: Yogi v2.8 — Pickle/GPT Dots 전면 소프트 3D 리디자인, Aside식 사전 파악·맥락·파일 첨부·Vault 자동 저장, `Yogi` 구글 로그인 브랜딩 & 학생 중심 프로모·온보딩

- **Date:** 2026-12-06
- **Confirmed by:** User (explicit `"네. 의도랑 스펙 파일 저장."` after `/interview-me`)
- **Follows:** [docs/intent/yogi-v2-7-simplicity-intelligence-vault-landing-intent.md](./yogi-v2-7-simplicity-intelligence-vault-landing-intent.md)

---

## Confirmed Statement of Intent

- **Outcome:**
  1. **전면 Pickle / GPT Dots 감성 소프트 3D · 반투명 리디자인 + Apple Messages 친구형 UI:**
     - 확장 프로그램(사이드 패널, 설정, 페이월, 온보딩, 첫 사용 가이드, 보이스 피커, 상태 필)과 랜딩 페이지, 로고, 링크 미리보기(OG), 프로모 영상까지 **전체 디자인을 기존의 도구 느낌(Grok-Bot)에서 벗어나 Pickle / GPT Dots 스타일의 귀엽고 심플하며 명료하고 반투명(translucent)한 눈이 편한 소프트 3D 감성**으로 전면 개편합니다.
     - 사이드 패널 채팅은 **Apple Messages(iMessage) / Pickle 스타일**의 친구와 대화하는 말풍선 UI로 바꾸고, 요기가 작업 중일 때(페이지 탐색, 백그라운드 작업, **파일 생성·리치 문서 생성·이미지 생성 포함**) 사용자가 진행 상태를 즉시 알 수 있도록 **Pickle식 인라인 라이브 작업 카드 & 백그라운드 Dynamic-Island 스타일 상태 필**을 제공합니다.
     - 작업 완료 **Confetti는 웹페이지 전체가 아니라 채팅창 내부에만** 표시합니다.
     - 깨진 페이월 통화/결제 주기 토글 버튼 CSS를 수정하고, 촌스러운 첫 사용 가이드 툴팁을 산세리프 기반의 깔끔한 소프트 3D 말풍선으로 개선하며, 보이스 피커의 **8개 목소리마다 고유한 색깔과 모양(오브 형태)** 을 부여합니다.
     - 피드백 링크를 사이드 패널·설정·랜딩에서 바로 눈에 띄게 노출하고, 삭제 시 열리는 Google Form 설문에는 **각 항목·질문·선택지의 한국어 바로 위에 영어 문장을 병기**합니다.
  2. **Aside식 사전 파악 에이전트, 채팅 맥락 유지, 파일 첨부, 검색 구분 개선 & Aside식 Vault 자동 저장:**
     - **Aside식 사전 파악(Pre-Click Intelligence + 로컬 사이트 메모리):** 버튼을 누르기 전에 `href` 목적지·`aria-controls`/`aria-haspopup`/상태·소속 폼/섹션 맥락과 도메인별 로컬 학습 메모리를 먼저 파악해 시행착오 없이 빠르고 정확하게 조작합니다.
     - **채팅 내 맥락(Context) 파악 강화:** 같은 채팅방 안에서 이어지는 대화·이전 작업 결과·추출 데이터·웹 검색 후속 질문까지 끊김 없이 맥락을 유지합니다.
     - **채팅 파일 첨부(직접 읽기):** 학생들이 강의 PDF·과제 안내·이미지·문서를 채팅창에 바로 넣어 읽고 과제·문서 작성에 활용할 수 있게 합니다(무거운 서버 벡터 DB 장기 RAG 대신 첨부 파일 즉시 읽기 방식).
     - **뒤에서 검색(`web_search`) vs 화면에서 직접 검색 구분 개선:** 사용자가 특정 사이트/검색창에서 직접 찾아보길 원할 때와 백그라운드 빠른 답변을 원할 때를 명확히 구분하고 현재 방식을 투명하게 안내합니다.
     - **Aside식 Vault 자동 저장 추천:** 사용자가 웹사이트에서 로그인할 때 자동으로 감지해 요기 Vault 로컬 암호화 저장을 자연스럽게 제안(저장 / 이번엔 안 함 / 이 사이트 제외)합니다.
  3. **경고 없는 `Yogi` 구글 로그인 브랜딩 & 학생 실전 온보딩 가이드:**
     - 구글 로그인 화면에 낯선 `zozcmydtvlqinyvevigs.supabase.co` 대신 **`Yogi`** 가 표시되도록 무료 대안(`chrome.identity.launchWebAuthFlow` + `openid email profile` 기본 스코프 + `supabase.auth.signInWithIdToken` + 기존 OAuth 안전 폴백)을 오류 없이 구현하고 Google Cloud OAuth 동의 화면을 `In Production`으로 구성합니다.
     - 온보딩 후 첫 사용 가이드는 학생이 실제로 자주 마주치는 학습·과제 환경에서 바로 체험할 수 있도록 구성합니다.
  4. **랜딩 Footer 마우스 추적 요기 친구들, Pickle 스타일 4종 학생 프로모 영상, 새 로고·OG·간결한 CWS Overview & 학생 리서치 키트:**
     - 랜딩 페이지 **Footer 하단에 요기 캐릭터 친구들이 나란히 자리 잡고, 사용자의 마우스 커서를 눈으로 실시간 따라보는** 인터랙티브 디테일을 추가합니다.
     - **4종 프로모 영상(`ko/en` × `dark/light`)** 은 자잘한 기능 나열 대신 Pickle 감성으로 학생 대표 과제를 보여줍니다: ① **그래프 설명 + 미분 곡선까지 화면에 직접 이어 그려주는 심화 학습**, ② **Google Classroom 과제 확인 → Google Docs 자동 작성**, ③ **강의/과제 파일 첨부 → 조사·문서/웹폼 완성**.
     - 단, 랜딩·웹스토어·OG의 **기능 설명 문구는 위 예시에 과하게 갇히지 않고 학생의 모든 웹 작업·공부를 대신 해주는 범용(general) 포지셔닝**을 유지합니다.
     - 크롬 웹스토어 로고(소프트 3D 아이콘)·간결한 Overview·카톡/메신저 링크 미리보기(OG 이미지·메타)를 전면 교체하고, Enhanced Safe Browsing 신뢰도 확보(CWS Featured 배지 신청·권한 최소화) 및 학생 타깃 검증 설문/인터뷰 가이드를 함께 준비합니다.

- **User:** 크롬에서 과제·공부·조사·문서 작성을 대신 끝내줄 AI 친구를 원하는 **학생**(기능·마케팅 문구는 특정 2~3개 예시에 갇히지 않고 학생의 모든 웹 작업을 해주는 **범용(general) 톤** 유지).
- **Why now:** 기존 Grok-Bot 도구 느낌·구버전 OG 링크 미리보기/로고/가이드/깨진 페이월 토글·낯선 `supabase.co` 로그인 주소·부족한 채팅 맥락·느린 시행착오 클릭 때문에 신규 학생이 신뢰하고 바로 쓰기 어렵기 때문.
- **Success:**
  1. 확장·랜딩(Footer 마우스 추적 요기 친구들 포함)·새 로고·OG 미리보기·간결한 CWS Overview·영문 상단 병기 삭제 폼이 **눈이 편한 Pickle / GPT Dots 반투명 소프트 3D + Apple Messages 친구형 UX**로 프런티어 서비스 수준으로 통일된다.
  2. Aside식 사전 파악 + 향상된 채팅 맥락·파일 첨부(즉시 읽기) + 개선된 뒤/화면 검색 구분 + Aside식 Vault 로그인 자동 저장 추천 + 경고 없는 `Yogi` 구글 로그인 + 학생 실전 온보딩 가이드 + 작업/파일 생성 중 명확한 라이브 표시 + 채팅창 한정 Confetti가 오류 없이 동작한다.
  3. 그래프 심화(원함수 설명 + 미분 작도), Google Classroom→Docs 자동 과제 작성, 파일 첨부→조사·문서/웹폼 완성을 Pickle 감성으로 담은 **4종 프로모 영상(`ko/en` × `dark/light`)** 이 완성되고, 학생 리서치 배포 경로·질문지도 준비된다.
- **Constraint:**
  - 기존 Supabase DB·결제(Groble/Polar)·Zero-overage 크레딧 정산 및 로그인 안정성을 절대 깨뜨리지 않음(OAuth 안전 폴백 필수).
  - 100% OpenAI API 경계, 크레딧 원가 비노출, 요기 Vault 비밀번호 기기 로컬 암호화 전용(외부/LLM 전송 0%) 원칙 유지.
  - 눈이 피곤하지 않은 심플·명료·반투명 소프트 3D 미학을 확장·랜딩·프로모 전면에 일관되게 유지하고, 기능 설명은 범용(general)하게 유지.
  - 일반 크롬 사용자(General user) 보편 호환성 유지(특정 로컬 경로·개인 계정 하드코딩 금지).
- **Out of scope:**
  - 웹캠 무음 립리딩(입술 움직임 전사) — 명시적 제외.
  - 서버 벡터 DB 기반 장기 RAG — v2.9+ 보류(v2.8은 채팅 파일 첨부 즉시 읽기 + 로컬 사이트 메모리로 해결).
  - Google AI Ultra / ChatGPT Pro 개인 구독으로 멀티유저 백엔드/API 대체(약관·기술상 불가).
  - Chrome Enhanced Safe Browsing 신뢰 이력의 비공식 우회(CWS Featured 배지 신청 + 권한 최소화·정책 준수로 정공법 대응).

---

## Downstream Specification

See [docs/spec/yogi-v2-8-pickle-student-intelligence-auth-spec.md](../spec/yogi-v2-8-pickle-student-intelligence-auth-spec.md).
