# 요기 운영자 설정

Supabase 프로젝트 하나에 Google 로그인, 14일 체험, 구독 내역을 보관합니다. 무료 체험은 운영자가 설정한 모델을 사용합니다. 구매자는 확장을 설치하고 Google로 로그인하면 됩니다. 이 문서의 콘솔 설정과 명령은 판매자가 한 번 진행합니다.

## 1. Supabase 프로젝트와 Google 로그인 연결

1. Supabase 대시보드에서 요기용 프로젝트를 만들거나 선택하세요. 프로젝트의 **Connect** 또는 **Settings → API Keys**에서 프로젝트 URL과 공개 키(`sb_publishable_…`)를 복사하세요. 보통 URL은 `https://PROJECT_REF.supabase.co` 형식입니다. 이후 명령의 `PROJECT_REF`를 자기 프로젝트 ID로 바꾸세요. [Supabase API 키 안내](https://supabase.com/docs/guides/api/api-keys)
2. 같은 프로젝트의 **Authentication → Sign In / Providers → Google**에서 **Callback URL**을 복사하세요. 기본 주소는 `https://PROJECT_REF.supabase.co/auth/v1/callback`입니다.
3. Google Cloud Console의 **Google Auth Platform**에서 프로젝트를 선택하세요. **Branding**에서 앱 이름과 연락처, **Audience**에서 공개 대상과 테스트 사용자를 설정하세요. **Clients → Create client**에서 **Web application**을 선택하고 **Authorized redirect URIs**에 2번의 콜백을 등록하세요. 발급된 **Client ID**와 **Client secret**을 Supabase의 Google 제공자에 입력하고 활성화하세요. Google 앱을 Testing으로 운영하는 동안은 등록한 테스트 계정으로 로그인하세요. [Google 로그인 설정 안내](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
4. Supabase의 **Authentication → URL Configuration → Redirect URLs**에 아래 주소를 정확히 추가하세요. Google 로그인 후 요기 확장으로 돌아오는 주소입니다. 이 저장소의 manifest에는 Chrome에서 일정한 확장 ID를 사용하도록 공개 키가 들어 있습니다. [Supabase 리디렉션 안내](https://supabase.com/docs/guides/auth/redirect-urls)

```text
https://pkdhonmhnimkehmfdklgkgjieaeiiolc.chromiumapp.org/supabase
```

## 2. 구독 상품과 기본 모델 준비

1. 그로블 **내 스토어 → 상품 관리 → 상품 등록하기 → 결제창 생성**에서 요기 Pro를 **1개월 정기결제**로 등록하세요. 결제창 생성에는 그로블 판매자 Pro 이상과 실제 주문을 받을 수 있는 판매자 인증이 필요합니다. 상품이 **판매중**이 되면 상품 관리의 **구매자용 결제 링크**를 복사하세요. [그로블 결제창 안내](https://www.groble.im/help/guides/payment-window)
2. 같은 상품의 인코딩된 상품 ID를 확인하세요. 이 값은 그로블 웹훅의 `data.object.content.id`에 해당합니다. 판매자 상품 정보에서 식별자를 확인하기 어려우면 그로블 지원에 해당 구매 링크의 상품 ID를 요청하세요. 계정에 연결한 그로블 MCP의 상품 조회로도 상품 정보를 볼 수 있습니다. 요기는 구매 링크에 계정별 `ref`를 붙여 결제를 연결합니다. 구매자를 요기 설정의 **업그레이드** 버튼으로 안내하세요. [웹훅 이벤트 필드](https://www.groble.im/help/guides/webhook-events)
3. 기본 모델 제공자에서 운영용 API 키와 모델 ID를 준비하세요. 모델은 OpenAI 호환 Chat Completions와 JSON 응답을 지원해야 합니다. 호출 비용은 운영자 모델 계정에 청구됩니다.
4. 저장소 루트에서 `supabase/.env.example`을 `supabase/functions/.env`로 복사한 뒤 아래 값들을 입력하세요. 실제 값이 들어간 파일은 Git에서 제외됩니다.

| 항목 | 입력할 값 |
| --- | --- |
| `YOGI_DEFAULT_MODEL`, `YOGI_MODEL_API_KEY` | 기본 모델 ID와 운영자 모델 API 키 |
| `YOGI_MODEL_BASE_URL`, `YOGI_MODEL_VISION` | 기본 URL은 `https://api.openai.com/v1`입니다. 다른 제공자는 해당 HTTPS API 주소를 입력하세요. 모델이 이미지 입력을 지원하면 `true`, 텍스트만 지원하면 `false`입니다. |
| `GROBLE_CHECKOUT_URL` | 판매중인 월간 상품의 구매자용 HTTPS 결제 링크 |
| `GROBLE_PRODUCT_ID`, `GROBLE_PRICE_KRW` | 상품 ID와 실제 월 결제 금액. 원 단위 정수로 입력합니다. 현재 버전은 고정 금액을 대조하므로 할인 쿠폰 등으로 실결제액이 달라지는 상품은 금액 검증에 실패합니다. |
| `GROBLE_WEBHOOK_SECRET` | 아래 3단계에서 그로블이 발급하는 서명 키 |

## 3. 데이터베이스와 함수 배포

저장소 루트에서 Supabase CLI로 대상 프로젝트를 연결하세요. CLI 3.x에서 다음 명령을 사용합니다. CLI 2.x는 `db push --remote` 대신 `db push --linked`를 사용합니다. [CLI 대상 선택](https://supabase.com/docs/guides/local-development/local-and-hosted-projects) · [함수 배포 안내](https://supabase.com/docs/guides/functions/deploy)

```sh
supabase login
supabase link --project-ref PROJECT_REF
supabase db push --remote
supabase functions deploy yogi-api
supabase functions deploy groble-webhook
```

그로블의 **내 스토어 → 연동**에 `https://PROJECT_REF.supabase.co/functions/v1/groble-webhook`을 등록하세요. 정기결제 완료·회차 환불·갱신 실패·해지 요청·해지 완료를 모두 선택하세요. 저장 직후 표시되는 서명 키를 `GROBLE_WEBHOOK_SECRET`에 입력하고 다음 명령으로 등록하세요. Supabase 서버 접속용 키는 플랫폼이 함수에 주입합니다. [그로블 웹훅 등록과 테스트](https://www.groble.im/help/guides/webhook) · [함수 환경 변수](https://supabase.com/docs/guides/functions/secrets)

```sh
supabase secrets set --env-file supabase/functions/.env
```

그로블 관리 화면의 **테스트 발송**으로 엔드포인트의 2xx 응답을 확인할 수 있습니다. 샘플 이벤트를 보내도 실제 계정에 주문이 연결되려면 요기가 앞서 발급한 참조값과 해당 상품의 결제 완료 이벤트가 필요합니다. 사용자 API는 Supabase가 발급한 세션을 확인하고, 웹훅은 그로블 서명을 검증합니다. [Supabase 함수 인증 방식](https://supabase.com/docs/guides/functions/auth-headers)

## 4. 로그인 설정을 넣어 Chrome 확장 배포

Python 3으로 배포용 압축 파일을 만드세요. `PUBLIC_KEY`에는 1단계에서 복사한 **publishable key**를 넣으세요. 확장에 들어가는 값은 공개 키와 프로젝트 주소 두 가지입니다. Google Client secret, 모델 API 키, 웹훅 서명 키, Supabase 관리자 키는 운영 서버에 보관하세요.

```sh
python3 scripts/configure_account.py --url https://PROJECT_REF.supabase.co --key PUBLIC_KEY --zip extension.zip
```

정식 Google Chrome에서 이 ZIP을 풀고 `chrome://extensions` → **개발자 모드** → **압축해제된 확장 프로그램을 로드합니다**에서 안쪽의 `extension` 폴더를 선택하세요. 소스 폴더를 직접 로드하려면 같은 명령에서 `--zip extension.zip`을 빼서 `extension/`에 설정을 적용하세요. Windows의 Python 런처로는 `python3` 대신 `py -3`를 쓸 수 있습니다. 확인한 ZIP을 배포용으로 사용하세요.

## 5. 판매 전 확인

- **첫 로그인** — 정식 Chrome에서 요기에 Google로 로그인하고, 14일 체험과 기본 모델이 표시되는지 확인하세요. 실제 웹페이지에서 목표를 한 번 입력해 모델이 다음 행동을 반환하는지 확인하세요.
- **체험 한도** — 최초 이용 상태가 생성된 시점부터 336시간입니다. 기본 모델은 계정당 직전 1분에 10단계, 직전 24시간에 100단계까지입니다. 여러 단계로 진행하는 작업은 모델을 여러 번 호출합니다. 모델 호출 전에 한 자리를 예약하므로 모델 제공자가 오류를 반환한 단계도 한도에 포함됩니다. Pro에서 운영자 기본 모델을 선택해도 동일한 한도가 적용됩니다.
- **구독 전환** — 같은 계정으로 업그레이드를 누르면 판매중인 월간 상품과 지정한 금액이 보이는지 확인하세요. 실제 결제 시에는 비용이 발생합니다. 서명된 결제 완료가 도착하면 해당 계정에 Pro가 활성화됩니다. 요기 설정에서 제공자와 모델을 바꿔 보세요. 별도 계정으로 로그인하면 자신의 체험과 결제 상태가 표시돼야 합니다.
- **결제했는데 체험으로 표시될 때** — 해당 계정에서 요기 설정을 다시 열어 상태를 갱신하세요. 그로블 웹훅 전송 기록에서 결제 완료의 응답과 상품 ID, 실제 결제액, `sellerReference`를 확인하세요. 401은 서명 키와 요청 시각을, 400은 이벤트 내용과 금액을, 503은 Supabase 비밀 값과 마이그레이션 적용 여부를 확인하세요. 계정 권한은 검증된 결제나 갱신·해지 이벤트로 계산됩니다.

개발용 로컬 Supabase를 쓸 때는 Docker를 실행한 뒤 저장소 루트에서 `supabase start`를 실행하세요. `supabase status`에서 실제 포트를 확인할 수 있습니다. 통상 API와 함수는 54321, PostgreSQL은 54322, Studio는 54323입니다. 운영 Chrome 확장 빌드는 HTTPS 프로젝트 주소를 사용합니다. 사용자는 로컬 Supabase를 실행할 필요가 없습니다. [로컬 개발 안내](https://supabase.com/docs/guides/local-development/cli-workflows)
