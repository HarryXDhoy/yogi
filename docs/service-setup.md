# 요기 운영자 설정

저장소 루트에서 `python3 scripts/configure_account.py --check`를 실행하면 확장, 무료 체험, Pro 결제에 빠진 로컬 설정을 볼 수 있습니다. 배포용 ZIP을 점검할 때는 `--zip extension.zip`을 붙이세요. 설정값은 출력하지 않으며 누락된 항목이 있으면 종료 코드 1을 반환합니다.

Supabase 프로젝트 하나에 Google 로그인, 14일 체험, 구독 내역을 보관합니다. 요기 서버가 계정의 이용권을 확인해 무료 체험에는 기본 모델, Pro에는 구독료에 포함된 상위 모델을 적용합니다. 두 모델의 호출 비용은 운영자가 부담합니다. 구매자는 확장을 설치하고 Google로 로그인하면 됩니다. 이 문서의 콘솔 설정과 명령은 판매자가 한 번 진행합니다.

## 1. Supabase 프로젝트와 Google 로그인 연결

1. Supabase 대시보드에서 요기용 프로젝트를 만들거나 선택하세요. 프로젝트의 **Connect** 또는 **Settings → API Keys**에서 프로젝트 URL과 공개 키(`sb_publishable_…`)를 복사하세요. 보통 URL은 `https://PROJECT_REF.supabase.co` 형식입니다. 이후 명령의 `PROJECT_REF`를 자기 프로젝트 ID로 바꾸세요. [Supabase API 키 안내](https://supabase.com/docs/guides/api/api-keys)
2. 같은 프로젝트의 **Authentication → Sign In / Providers → Google**에서 **Callback URL**을 복사하세요. 기본 주소는 `https://PROJECT_REF.supabase.co/auth/v1/callback`입니다.
3. Google Cloud Console의 **Google Auth Platform**에서 프로젝트를 선택하세요. **Branding**에서 앱 이름과 연락처, **Audience**에서 공개 대상과 테스트 사용자를 설정하세요. **Clients → Create client**에서 **Web application**을 선택하고 **Authorized redirect URIs**에 2번의 콜백을 등록하세요. 발급된 **Client ID**와 **Client secret**을 Supabase의 Google 제공자에 입력하고 활성화하세요. Google 앱을 Testing으로 운영하는 동안은 등록한 테스트 계정으로 로그인하세요. [Google 로그인 설정 안내](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
4. Supabase의 **Authentication → URL Configuration → Redirect URLs**에 아래 주소를 정확히 추가하세요. Google 로그인 후 요기 확장으로 돌아오는 주소입니다. 이 저장소의 manifest에는 Chrome에서 일정한 확장 ID를 사용하도록 공개 키가 들어 있습니다. [Supabase 리디렉션 안내](https://supabase.com/docs/guides/auth/redirect-urls)

```text
https://pkdhonmhnimkehmfdklgkgjieaeiiolc.chromiumapp.org/supabase
```

고객에게 공개할 때는 Google Auth Platform의 **Audience**에서 외부 사용자를 위한 운영 상태로 전환하고, Supabase **Authentication**에서 신규 가입을 허용하세요. 기존 개발 계정이 아닌 새 Google 계정으로 첫 로그인과 체험 시작을 확인하세요. [Supabase Google 로그인 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## 2. 구독 상품과 체험·Pro 모델 준비

1. 그로블 **내 스토어 → 상품 관리 → 상품 등록하기 → 결제창 생성**에서 요기 Pro를 **서비스형 · 1개월 정기결제 · 월 4,900원**으로 등록하세요. 14일 무료 체험은 요기가 제공하므로 그로블에서는 첫 회차부터 4,900원을 받습니다. 판매자 인증, 그로블 판매자 Pro 이상, 상품 검수가 필요합니다. 상품이 **판매중**이 되면 상품 관리의 **구매자용 결제 링크**를 복사하세요. 임시저장이나 판매예정 상태에서는 주문을 받을 수 없습니다. [그로블 결제창 안내](https://www.groble.im/help/guides/payment-window) · [정기결제 안내](https://www.groble.im/help/guides/payment-types)
2. 같은 상품의 인코딩된 상품 ID를 확인하세요. 이 값은 그로블 웹훅의 `data.object.content.id`에 해당합니다. 판매자 상품 정보에서 식별자를 확인하기 어려우면 그로블 지원에 해당 구매 링크의 상품 ID를 요청하세요. 계정에 연결한 그로블 MCP의 상품 조회로도 상품 정보를 볼 수 있습니다. 요기는 구매 링크에 계정별 `ref`를 붙여 결제를 연결합니다. 구매자를 요기 설정의 **업그레이드** 버튼으로 안내하세요. [웹훅 이벤트 필드](https://www.groble.im/help/guides/webhook-events)
3. 한 모델 제공자에서 체험용 기본 모델과 Pro에 포함할 상위 모델을 정하세요. 두 모델에 접근할 수 있는 운영용 API 키 한 개와 서로 다른 모델 ID 두 개를 준비하세요. 두 모델 모두 OpenAI 호환 Chat Completions와 JSON 응답을 지원해야 합니다.
4. 저장소 루트에서 `supabase/.env.example`을 `supabase/functions/.env`로 복사한 뒤 아래 값들을 입력하세요. 실제 값이 들어간 파일은 Git에서 제외됩니다.

| 항목 | 입력할 값 |
| --- | --- |
| `YOGI_DEFAULT_MODEL` | 14일 무료 체험에 사용할 모델 ID |
| `YOGI_PRO_MODEL` | 월 구독료에 포함할 상위 모델 ID. 판매를 열기 전에 설정합니다. |
| `YOGI_MODEL_API_KEY` | 두 모델의 호출 비용을 결제할 운영자 계정의 서버 전용 API 키 |
| `YOGI_MODEL_BASE_URL`, `YOGI_MODEL_VISION` | 기본 URL은 `https://api.openai.com/v1`입니다. 다른 제공자는 해당 HTTPS API 주소를 입력하세요. 두 모델이 모두 이미지 입력을 지원하면 `true`, 하나라도 텍스트 전용이면 `false`로 설정합니다. |
| `GROBLE_CHECKOUT_URL` | 판매중인 월간 상품의 구매자용 HTTPS 결제 링크 |
| `GROBLE_PRODUCT_ID`, `GROBLE_PRICE_KRW` | 상품 ID와 실제 월 결제 금액. 원 단위 정수로 입력합니다. 현재 버전은 고정 금액을 대조하므로 할인 쿠폰 등으로 실결제액이 달라지는 상품은 금액 검증에 실패합니다. |
| `GROBLE_WEBHOOK_SECRET` | 아래 3단계에서 그로블이 발급하는 서명 키 |

**상품 검수용 설명 예시**

| 그로블 입력란 | 요기 제공 내용 |
| --- | --- |
| 무엇을 제공하나요? | Chrome에서 말이나 글로 웹 작업을 부탁하면 요기가 화면을 읽고 대신 조작합니다. 월 4,900원에 요기 Pro 모델 사용이 포함됩니다. |
| 어떻게, 언제 제공하나요? | 구매자가 요기에 Google로 로그인해 업그레이드를 누르고 구독하면, 그로블의 결제 확인 후 해당 계정에 Pro가 활성화됩니다. 다음 요청부터 요기가 Pro 모델을 자동으로 사용합니다. |

그로블 검수용 **진입 페이지**에는 요기 설치 방법, 월 요금, 서비스 제공 방식과 실제 문의처가 보이는 운영 중인 HTTPS 주소를 등록하세요. 구매자에게는 포함된 모델 사용 한도, 해지 시 다음 자동결제가 중지되는 시점, 환불 접수 방법도 안내하세요. 환불은 구매 당시 조건과 실제 제공·사용 여부를 확인해 그로블 환불 규정에 따라 처리합니다. 결제가 확인됐으나 권한이 활성화되지 않은 경우에는 그 사실을 기록하고 주문번호로 거래를 확인하세요. [상품 검수 항목](https://www.groble.im/help/guides/payment-window) · [그로블 환불 기준](https://www.groble.im/help/guides/payment-settlement-refund)

## 3. 데이터베이스와 함수 배포

저장소 루트에서 Supabase CLI로 대상 프로젝트를 연결하세요. CLI 3.x에서 다음 명령을 사용합니다. CLI 2.x는 `db push --remote` 대신 `db push --linked`를 사용합니다. [CLI 대상 선택](https://supabase.com/docs/guides/local-development/local-and-hosted-projects) · [함수 배포 안내](https://supabase.com/docs/guides/functions/deploy)

```sh
supabase login
supabase link --project-ref PROJECT_REF
supabase db push --remote
supabase functions deploy yogi-api --use-api
supabase functions deploy groble-webhook --use-api
```

그로블의 **내 스토어 → 연동**에 `https://PROJECT_REF.supabase.co/functions/v1/groble-webhook`을 등록하세요. 정기결제 완료·회차 환불·갱신 실패·해지 요청·해지 완료를 모두 선택하세요. 저장 직후 표시되는 서명 키를 `GROBLE_WEBHOOK_SECRET`에 입력하고 다음 명령으로 등록하세요. Supabase 서버 접속용 키는 플랫폼이 함수에 주입합니다. [그로블 웹훅 등록과 테스트](https://www.groble.im/help/guides/webhook) · [함수 환경 변수](https://supabase.com/docs/guides/functions/secrets)

```sh
supabase secrets set --env-file supabase/functions/.env
```

그로블 상품이 아직 심사 중이어도 14일 체험을 먼저 열 수 있습니다. 이 경우 체험용 `YOGI_DEFAULT_MODEL`과 운영용 API 키, URL 및 이미지 입력 설정을 먼저 등록하세요. 정상 로그인한 계정은 기본 모델을 쓸 수 있고 패널에 **Pro 구독 판매를 준비 중이에요**가 표시됩니다. 판매 준비가 끝나면 `YOGI_PRO_MODEL`과 네 가지 `GROBLE_*` 값을 채워 같은 명령을 실행하세요. 상태를 새로 확인하면 요기가 운영 설정에서 읽은 월 구독료와 업그레이드 버튼을 표시합니다.

## 4. 로그인 설정을 넣어 Chrome 확장 배포

Python 3으로 배포용 압축 파일을 만드세요. `PUBLIC_KEY`에는 1단계에서 복사한 **publishable key**를 넣으세요. 확장에 들어가는 값은 공개 키와 프로젝트 주소 두 가지입니다. Google Client secret, 모델 API 키, 웹훅 서명 키, Supabase 관리자 키는 운영 서버에 보관하세요.

```sh
python3 scripts/configure_account.py --url https://PROJECT_REF.supabase.co --key PUBLIC_KEY --zip extension.zip
```

정식 Google Chrome에서 이 ZIP을 풀고 `chrome://extensions` → **개발자 모드** → **압축해제된 확장 프로그램을 로드합니다**에서 안쪽의 `extension` 폴더를 선택하세요. 소스 폴더를 직접 로드하려면 같은 명령에서 `--zip extension.zip`을 빼서 `extension/`에 설정을 적용하세요. Windows의 Python 런처로는 `python3` 대신 `py -3`를 쓸 수 있습니다. 확인한 ZIP을 배포용으로 사용하세요.

공개 설치 버튼은 GitHub `HarryXDhoy/yogi`의 `main`에 있는 `extension.zip`을 내려받습니다. 운영 검증 후 공개할 때에는 검증한 ZIP을 그 위치에 반영하고 README의 공개 버전 안내도 갱신하세요. 설치 버튼에서 다시 받아 로컬 검증본과 SHA-256이 같은지 확인합니다. [현재 공개 설치 파일](https://github.com/HarryXDhoy/yogi/raw/refs/heads/main/extension.zip)

## 5. 결제 없이 운영 주소 확인

프로젝트 URL과 **배포에 사용할 공개 키**를 넣어 아래 명령을 실행하세요. `curl`과 Python 3을 사용합니다. 계정 생성, 모델 호출, 주문 생성 없이 배포 주소와 인증 설정을 점검할 수 있습니다. [Supabase Auth 설정 응답](https://github.com/supabase/auth/blob/master/internal/api/settings.go) · [함수 인증 헤더](https://supabase.com/docs/guides/functions/auth-headers)

```sh
YOGI_PUBLIC_URL='https://PROJECT_REF.supabase.co'
YOGI_PUBLIC_KEY='sb_publishable_REPLACE_WITH_PROJECT_PUBLIC_KEY'
curl -fsS --max-time 15 -H "apikey: $YOGI_PUBLIC_KEY" "$YOGI_PUBLIC_URL/auth/v1/settings" |
  python3 -c 'import json,sys
s=json.load(sys.stdin)
google=s.get("external",{}).get("google") is True
signup=s.get("disable_signup") is False
print("Google enabled:",google,"| New signups enabled:",signup)
sys.exit(0 if google and signup else 1)'

curl -sS --max-time 15 -o /dev/null -w '로그인 없는 요기 상태 조회 %{http_code} (기대값 401)\n' \
  -H "apikey: $YOGI_PUBLIC_KEY" -H 'Content-Type: application/json' \
  -d '{"action":"status"}' "$YOGI_PUBLIC_URL/functions/v1/yogi-api"
curl -sS --max-time 15 -o /dev/null -w '웹훅 GET %{http_code} (기대값 405)\n' \
  "$YOGI_PUBLIC_URL/functions/v1/groble-webhook"
curl -sS --max-time 15 -o /dev/null -w '서명 없는 웹훅 POST %{http_code} (기대값 401)\n' \
  -H 'Content-Type: application/json' -d '{}' "$YOGI_PUBLIC_URL/functions/v1/groble-webhook"
```

Google과 신규 가입 설정은 모두 `True`, 세 HTTP 상태는 차례로 **401 · 405 · 401**이어야 합니다. 웹훅 GET에서도 401이면 해당 함수의 `verify_jwt = false` 배포 설정을 확인하세요. 서명 없는 POST가 503이면 웹훅 서명 키 설정을, 404면 프로젝트와 배포된 함수 이름을 확인하세요. 그다음 그로블 **내 스토어 → 연동 → 테스트 발송**으로 실제 판매자의 서명된 테스트 이벤트가 **2xx**를 받는지 확인하세요. 테스트 발송은 체험 계정을 Pro로 바꾸지 않습니다.

이어 Supabase **SQL Editor**에서 아래 조회를 실행하세요. 구매자 데이터에 접근하거나 권한을 바꾸지 않고 마이그레이션 설치 여부와 계정 권한을 확인합니다. 일곱 줄 모두 `installed`와 `server_only`가 `true`여야 합니다.

```sql
with routines(signature) as (values
  ('public.yogi_access(uuid)'),
  ('public.yogi_existing_access(uuid)'),
  ('public.yogi_checkout(uuid,text,integer)'),
  ('public.yogi_reserve_step(uuid,uuid)'),
  ('public.yogi_reserve_hosted_step(uuid,uuid,boolean,boolean)'),
  ('public.yogi_known_billing_product(text)'),
  ('public.yogi_apply_billing(text,text,text,uuid,text,text,timestamptz,timestamptz,timestamptz,integer)')
), installed as (
  select signature, to_regprocedure(signature) as id from routines
)
select signature, id is not null as installed,
  has_function_privilege('service_role',id,'EXECUTE')
    and not has_function_privilege('anon',id,'EXECUTE')
    and not has_function_privilege('authenticated',id,'EXECUTE') as server_only
from installed;
```

정식 Chrome에서 운영자 테스트 계정으로 배포용 확장에 로그인해 **14일 무료 체험**이 표시되는지 확인하세요. **Pro로 업그레이드**를 누르면 그로블 공식 주소에 계정별 `ref`가 붙고 요기 Pro, 매월 4,900원이 표시되어야 합니다. 결제 버튼을 누르기 전에 창을 닫으면 청구되지 않습니다. 이 과정에서 해당 계정의 체험과 미결제 주문 참조값이 만들어집니다. 구글 로그인을 완료할 수 없다면 Google의 콜백 주소, 테스트 사용자 등록 여부, Supabase의 확장 리디렉션 주소를 대조하세요.

## 6. 모델 응답과 실제 구독 운영

- **기본 모델** — 운영자 테스트 계정에서 실제 웹페이지를 열고 목표를 한 번 입력해 요기가 화면에 맞는 행동을 반환하는지 확인하세요. 이 단계는 운영자 모델 API 사용량에 포함됩니다.
- **체험 기간과 사용 한도** — 무료 체험은 최초 이용 상태가 생성된 시점부터 336시간입니다. 체험과 Pro 모두 계정당 직전 1분에 10단계, 직전 24시간에 100단계까지입니다. 여러 단계로 진행하는 작업은 모델을 여러 번 호출합니다. 모델 호출 전에 한 자리를 예약하므로 모델 제공자가 오류를 반환한 단계도 한도에 포함됩니다.
- **구독 전환** — 실제 구매 한 건이 발생하면 그로블 전송 기록의 `subscription_payment.completed` 응답과 해당 계정의 **요기 Pro 이용 중**을 함께 확인하세요. 원래 탭에서 새 작업을 시작해 Pro 모델이 자동 적용되는지 확인하세요. 모델 제공자의 운영 계정에서 해당 호출의 모델 ID가 `YOGI_PRO_MODEL`과 일치하는지 대조하세요. 이 구매는 실제 과금됩니다. 이후 갱신할 때는 새 회차의 주문번호와 같은 계정 참조값으로 이용기간이 연장됩니다. [그로블 웹훅 이벤트](https://www.groble.im/help/guides/webhook-events)
- **결제했는데 체험으로 표시될 때** — 구매 당시 Google 계정으로 요기 설정을 다시 열어 상태를 갱신하세요. 그로블 전송 기록에서 결제 완료의 상품 ID, 원화 실결제액, 주문번호(`merchantUid`), `sellerReference`를 대조하세요. 401은 서명 키와 요청 시각을, 503은 Supabase 설정과 마이그레이션을 점검하세요. 해당 상품에 참조값이 누락되거나 영수증이 기존 주문과 충돌하면 400으로 기록됩니다. 그로블은 400을 최종 실패로 처리하므로 운영자가 이 거래를 확인해야 합니다. 구매자에게 재결제를 요구하거나 이메일 일치만으로 권한을 발급하면 이중 청구나 다른 계정 활성화가 생길 수 있습니다. [웹훅 재시도 및 주문 매칭](https://www.groble.im/help/guides/webhook)
- **해지와 환불** — 해지 요청은 이용 종료 예정 시각을 반영하고, 실제 해지 완료는 통지된 종료 시각에 권한을 종료합니다. 갱신 실패 후 유예기간 내 재결제가 확인되면 새 이용기간을 적용합니다. 회차 환불 한 건을 처리해도 구독 자체는 유지될 수 있으므로 자동갱신 중단 요청도 따로 확인하세요. [그로블 구독 생애주기](https://www.groble.im/help/guides/webhook-events)

## 7. 결제 회귀 테스트

저장소 루트에서 실행하세요. Deno 통합 테스트는 임시 PostgreSQL(WASM)에 모든 마이그레이션을 적용하고 Edge Function과 서명 검증을 거칩니다. Google 세션 조회와 모델 응답은 테스트 대역을 사용합니다. 첫 실행에는 Deno의 npm 의존성을 내려받을 수 있는 네트워크가 필요합니다.

```sh
node --test tests/groble-webhook.test.cjs tests/hosted-account-api.test.cjs
deno check --node-modules-dir=none --no-lock supabase/functions/groble-webhook/index.ts supabase/functions/yogi-api/index.ts
deno test --node-modules-dir=none --no-lock --allow-read --allow-env supabase/tests/hosted-lifecycle.test.mjs
```

권한, 체험 만료, 중복 청구와 이벤트 도착 순서 120가지는 별도의 SQL 테스트로도 확인할 수 있습니다. Docker에서 `supabase start`로 **테스트용 로컬 Supabase**를 시작하고 `supabase status`의 Database URL을 확인하세요. 아래는 기본 로컬 주소입니다. 각 테스트는 만든 데이터를 롤백합니다. [Supabase 로컬 개발](https://supabase.com/docs/guides/local-development/cli-workflows)

```sh
supabase db push --local
YOGI_TEST_DB='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
psql "$YOGI_TEST_DB" -X -v ON_ERROR_STOP=1 -f supabase/tests/entitlements.sql
psql "$YOGI_TEST_DB" -X -v ON_ERROR_STOP=1 -f supabase/tests/subscription_lifecycle.sql
```
