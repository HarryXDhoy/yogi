# 요기 운영자 설정

저장소 루트에서 `python3 scripts/configure_account.py --check`를 실행하면 확장, 무료 플랜, Pro 결제에 빠진 로컬 설정을 볼 수 있습니다. 배포용 ZIP을 점검할 때는 `--zip extension.zip`을 붙이세요. 누락된 항목은 이름만 표시하고 종료 코드 1을 반환합니다. 실제 운영 준비는 해당 프로젝트의 마이그레이션 적용, 서버 비밀 설정, 모델 응답과 그로블의 결제 알림까지 확인해 판단합니다.

Supabase 프로젝트 하나에 Google 로그인, 월간 사용량, 구독 내역을 보관합니다. 요기 서버가 계정의 이용권을 확인해 무료에는 월 10건, Pro에는 결제 회차별 이용 예산을 적용합니다. 두 플랜 모두 운영자 API 키로 GPT-6.2 Sol을 호출합니다. 구매자는 확장을 설치하고 Google로 로그인하면 됩니다. 이 문서의 콘솔 설정과 명령은 판매자가 한 번 진행합니다.

## 1. Supabase 프로젝트와 Google 로그인 연결

1. Supabase 대시보드에서 요기용 프로젝트를 만들거나 선택하세요. 프로젝트의 **Connect** 또는 **Settings → API Keys**에서 프로젝트 URL과 공개 키(`sb_publishable_…`)를 복사하세요. 보통 URL은 `https://PROJECT_REF.supabase.co` 형식입니다. 이후 명령의 `PROJECT_REF`를 자기 프로젝트 ID로 바꾸세요. [Supabase API 키 안내](https://supabase.com/docs/guides/api/api-keys)
2. 같은 프로젝트의 **Authentication → Sign In / Providers → Google**에서 **Callback URL**을 복사하세요. 기본 주소는 `https://PROJECT_REF.supabase.co/auth/v1/callback`입니다.
3. Google Cloud Console의 **Google Auth Platform**에서 프로젝트를 선택하세요. **Branding**에서 앱 이름과 연락처, **Audience**에서 공개 대상과 테스트 사용자를 설정하세요. **Clients → Create client**에서 **Web application**을 선택하고 **Authorized redirect URIs**에 2번의 콜백을 등록하세요. 발급된 **Client ID**와 **Client secret**을 Supabase의 Google 제공자에 입력하고 활성화하세요. Google 앱을 Testing으로 운영하는 동안은 등록한 테스트 계정으로 로그인하세요. [Google 로그인 설정 안내](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
4. Supabase의 **Authentication → URL Configuration → Redirect URLs**에 아래 주소를 정확히 추가하세요. Google 로그인 후 요기 확장으로 돌아오는 주소입니다. 이 저장소의 manifest에는 Chrome에서 일정한 확장 ID를 사용하도록 공개 키가 들어 있습니다. [Supabase 리디렉션 안내](https://supabase.com/docs/guides/auth/redirect-urls)

```text
https://pkdhonmhnimkehmfdklgkgjieaeiiolc.chromiumapp.org/supabase
```

고객에게 공개할 때는 Google Auth Platform의 **Audience**에서 외부 사용자를 위한 운영 상태로 전환하고, Supabase **Authentication**에서 신규 가입을 허용하세요. 기존 개발 계정이 아닌 새 Google 계정으로 첫 로그인과 월간 무료 한도 10건을 확인하세요. [Supabase Google 로그인 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## 2. 구독 상품과 무료·Pro 모델 준비

1. 그로블 **내 스토어 → 상품 관리**에서 **요기 Pro**의 결제 주기별 상품을 관리합니다. 월 4,900원(부가세 포함) 신규 가입용 상품은 `f4T5ge`이며 **서비스형 · 1개월 정기결제**입니다. 이전 상품 `UiUmxn`으로 가입한 구독은 구매 당시 조건으로 갱신됩니다. 기존 가입자의 자동결제를 유지하려면 그로블에서 이전 상품의 **중단하기**를 사용하세요. 새 스토어에서 시작한다면 **상품 등록하기 → 결제창 생성**에서 이를 등록하고 판매중 상태를 확인한 뒤 구매자용 결제 링크를 복사하세요. 무료 플랜은 요기 계정에 자동 적용됩니다. [그로블 결제창 안내](https://www.groble.im/help/guides/payment-window) · [정기결제 안내](https://www.groble.im/help/guides/payment-types)
2. 현재 판매 중인 **요기 Pro 연간**의 상품 ID는 `px5G39`입니다. 기존 스토어에서는 이 상품을 사용하세요. 새 스토어에서는 **서비스형 · 12개월 정기결제** 결제창을 별도로 만드세요. 결제 금액은 **53,900원(부가세 포함)**, 제공량은 **매월 AI 예산 4,500원**입니다. 월간 상품 주소나 ID를 재사용하면 연간 판매를 열 수 없습니다.
3. 각 상품의 인코딩된 상품 ID를 확인하세요. 이 값은 그로블 웹훅의 `data.object.content.id`에 해당합니다. 판매자 상품 정보에서 식별자를 확인하기 어려우면 그로블 지원에 해당 구매 링크의 상품 ID를 요청하세요. 계정에 연결한 그로블 MCP의 상품 조회로도 상품 정보를 볼 수 있습니다. 요기는 구매 링크에 계정별 `ref`를 붙여 결제를 연결합니다. 구매자를 요기 설정의 **업그레이드** 버튼으로 안내하세요. [웹훅 이벤트 필드](https://www.groble.im/help/guides/webhook-events)
3. 두 플랜에 GPT-6.2 Sol을 연결하세요. 운영용 OpenAI API 키 한 개에 Responses API와 Pro 예산 계산에 필요한 입력 토큰 계산 권한이 있어야 합니다.
4. 저장소 루트에서 `supabase/.env.example`을 `supabase/functions/.env`로 복사한 뒤 아래 값들을 입력하세요. 실제 값이 들어간 파일은 Git에서 제외됩니다.

| 항목 | 입력할 값 |
| --- | --- |
| `YOGI_DEFAULT_MODEL` | 매달 목표 10건을 제공할 무료 모델 ID. 기본 운영 모델은 `gpt-6.2-sol`입니다. |
| `YOGI_PRO_MODEL` | 요기 Pro는 `gpt-6.2-sol`을 사용합니다. |
| `YOGI_MODEL_API_KEY` | 무료·Pro 모델 호출 비용을 결제할 운영자 계정의 서버 전용 API 키 |
| `YOGI_MODEL_BASE_URL`, `YOGI_MODEL_VISION` | 이 상품의 API 주소는 `https://api.openai.com/v1`입니다. Sol의 이미지 입력을 사용하려면 `true`로 설정합니다. |
| `YOGI_PRO_MONTHLY_BUDGET_KRW` | 신규 원화 상품. 요기 Pro의 회차당 AI 예산은 4,500원입니다. 서비스 이용료와 이용량을 따로 설정하세요. |
| `YOGI_PRO_MONTHLY_TASKS` | 신규 상품에서는 비워 두세요. 예전에 구매한 건수형 이용권은 구매 시 저장한 단위와 한도를 사용합니다. |
| `YOGI_PRO_PRICED_MODEL` | 원화 단가를 적용할 고정 버전의 모델 ID. `YOGI_PRO_MODEL`과 API 응답의 `model`에 정확히 같은 값을 사용하세요. |
| `YOGI_PRO_CONTEXT_TOKENS` | 제공자 또는 모델 서버가 강제하는 전체 입력 토큰 상한입니다. 시스템 메시지, 이미지, 메시지 포맷에 쓰이는 토큰까지 포함하세요. |
| `YOGI_PRO_INPUT_KRW_PER_MILLION`, `YOGI_PRO_OUTPUT_KRW_PER_MILLION` | 해당 모델의 입력·출력 토큰 100만 개당 원화 단가. 두 값은 양수이며 소수점 여섯 자리까지 입력할 수 있습니다. |
| `YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION` | 캐시된 입력 100만 토큰당 단가. 비우면 일반 입력 단가를 적용합니다. 지정 시 0 이상이며 입력 단가 이하여야 합니다. |
| `GROBLE_CHECKOUT_URL` | 판매중인 월간 상품의 구매자용 HTTPS 결제 링크 |
| `GROBLE_PRODUCT_ID`, `GROBLE_PRICE_KRW` | 상품 ID와 실제 월 결제 금액. 원 단위 정수로 입력합니다. 현재 버전은 고정 금액을 대조하므로 할인 쿠폰 등으로 실결제액이 달라지는 상품은 금액 검증에 실패합니다. |
| `GROBLE_ANNUAL_CHECKOUT_URL`, `GROBLE_ANNUAL_PRODUCT_ID`, `GROBLE_ANNUAL_PRICE_KRW` | 연간 상품의 그로블 구매자 링크, 인코딩된 상품 ID, 연 결제액 `53900`. 월간과 다른 상품을 사용하고, 연간 구독에도 같은 웹훅을 연결하세요. 연간 상품 설정을 생략하면 기존 월간 판매만 이어집니다. |
| `GROBLE_WEBHOOK_SECRET` | 아래 3단계에서 그로블이 발급하는 서명 키 |

### 원화 예산 계산

일반과세자가 국내에 과세 서비스를 판매하는 경우 월 4,900원에 부가세 10%가 포함되면 공급가액은 약 4,455원이고 매출 부가세는 약 445원입니다. 실제 AI 원가가 회차당 4,500원이면 수수료와 기타 운영비를 빼기 전에도 약 45원의 손실이 발생합니다. 그로블 정산 명세의 플랫폼·결제 수수료 및 수수료에 붙는 부가세를 구분하고, 실제 모델·운영 비용을 반영하세요. 실제 부가세 납부액은 공제 가능한 매입세액과 판매자의 과세유형에 따라 달라집니다. [국세청 부가가치세 안내](https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7693&mi=2271) · [그로블 정산 안내](https://www.groble.im/help/guides/payment-settlement-refund)

신규 판매가는 월 4,900원(부가세 포함)이며, 실제 결제가 확인된 회차에 4,500원의 AI 이용 예산을 제공합니다. 모델 호출의 청구 기준은 서버에서 관리합니다. 출시 단가는 1달러당 1,400원 가정으로, GPT-6.2 Sol의 Standard 요금 100만 토큰당 입력 2,800원, 캐시 읽기 140원, 출력 14,000원입니다. 공급자 가격이나 환율이 변하면 단가 설정을 검토하세요. [공식 모델 요금](https://developers.openai.com/api/docs/models/gpt-6.2-sol)

서버는 계정의 동시 요청과 잔액을 확인한 뒤, OpenAI의 입력 토큰 계산 API에 이번 단계의 실제 입력(화면 도식 포함)을 보내 비용을 계산합니다. 272,000 입력 토큰 이하에서 예상 입력 비용과 잔액에 맞는 최대 출력 비용을 예약합니다. 출력은 최대 4,096토큰이며, 입력과 최소 출력 512토큰을 감당하기 어려우면 모델 실행을 중단합니다. 그래서 작은 잔액이 남은 상태에서도 이번 단계가 중단될 수 있습니다. [OpenAI 토큰 계산](https://developers.openai.com/api/docs/guides/token-counting)

모델 응답의 사용량으로 정산하고 남은 예약액을 반환합니다. 모델 실행을 시작하기 전 중단한 경우에는 예약을 해제합니다. 모델 서버가 사용량이나 출력 없이 5xx 오류를 반환하면 예약액을 모두 돌려주며, 제공자가 과금했더라도 운영자가 부담합니다. 응답이 끊기거나 시간이 초과되어 제공자의 과금 여부를 확인할 수 없으면 해당 예약액이 잔액에 반영됩니다. 이용권은 사용·예약액을 포함해 남은 사용량과 다음 갱신 시점을 보여줍니다. 운영자가 사용자에게 초과 요금을 청구하는 흐름은 없습니다.

**기본 원화 상품의 검수용 설명 예시**

| 그로블 입력란 | 요기 제공 내용 |
| --- | --- |
| 무엇을 제공하나요? | Chrome에서 말이나 글로 웹 작업을 부탁하면 요기가 화면을 읽고 대신 조작합니다. 월 4,900원에 결제 회차당 AI 예산 4,500원이 포함됩니다. |
| 어떻게, 언제 제공하나요? | 구매자가 요기에 Google로 로그인해 업그레이드를 누르고 구독하면, 그로블의 결제 확인 후 해당 계정에 Pro가 활성화됩니다. 다음 요청부터 Pro 이용 예산을 사용합니다. |

그로블 상품과 요기 결제 화면에 동일한 요금과 예산을 표시하세요. 그로블 검수용 **진입 페이지**에는 요기 설치 방법, 월 요금, 서비스 제공 방식과 실제 문의처가 보이는 운영 중인 HTTPS 주소를 등록하세요. 구매자에게는 포함된 모델 사용 한도, 해지 시 다음 자동결제가 중지되는 시점, 환불 접수 방법도 안내하세요. 환불은 구매 당시 조건과 실제 제공·사용 여부를 확인해 그로블 환불 규정에 따라 처리합니다. 결제가 확인됐으나 권한이 활성화되지 않은 경우에는 그 사실을 기록하고 주문번호로 거래를 확인하세요. [상품 검수 항목](https://www.groble.im/help/guides/payment-window) · [그로블 환불 기준](https://www.groble.im/help/guides/payment-settlement-refund)

## 3. 데이터베이스와 함수 배포

저장소 루트에서 Supabase CLI로 대상 프로젝트를 연결하세요. 새 프로젝트에는 저장소의 마이그레이션을 순서대로 적용하고, 연간 판매를 열기 전에 `202611300001_yogi_annual_subscriptions.sql`과 두 Edge Function을 배포합니다. `202611290006`은 모델 호출의 분당·일일 횟수 제한을 제거하고, `202611290007`은 실패한 요청을 집계에서 되돌립니다. CLI 3.x에서 다음 명령을 사용합니다. CLI 2.x는 `db push --remote` 대신 `db push --linked`를 사용합니다. [CLI 대상 선택](https://supabase.com/docs/guides/local-development/local-and-hosted-projects) · [함수 배포 안내](https://supabase.com/docs/guides/functions/deploy)

```sh
supabase login
supabase link --project-ref PROJECT_REF
supabase db push --remote
supabase functions deploy yogi-api --use-api
supabase functions deploy yogi-assess --use-api
supabase functions deploy groble-webhook --use-api
```

그로블의 **내 스토어 → 연동**에 `https://PROJECT_REF.supabase.co/functions/v1/groble-webhook`을 등록하세요. 정기결제 완료·회차 환불·갱신 실패·해지 요청·해지 완료를 모두 선택하세요. 저장 직후 표시되는 서명 키를 `GROBLE_WEBHOOK_SECRET`에 입력하고 다음 명령으로 등록하세요. Supabase 서버 접속용 키는 플랫폼이 함수에 주입합니다. [그로블 웹훅 등록과 테스트](https://www.groble.im/help/guides/webhook) · [함수 환경 변수](https://supabase.com/docs/guides/functions/secrets)

```sh
supabase secrets set --env-file supabase/functions/.env
```

그로블 상품 심사 중에도 무료 플랜을 먼저 열 수 있습니다. 무료용 `YOGI_DEFAULT_MODEL`, 운영자 API 키, URL 및 이미지 설정을 등록하세요. 로그인한 사용자는 기본 모델에 월 10건을 요청할 수 있습니다. 실제 운영 키로 Pro 모델의 입력 토큰 계산과 응답을 확인하세요. 판매 가능한 그로블 상품의 링크를 등록한 뒤 요기 설정의 월 가격과 포함 사용량을 대조하세요. 기존 운영 프로젝트에서는 바꾸는 변수만 갱신하고, 빈 예시 파일로 모델 키나 웹훅 비밀키를 덮어쓰지 마세요.

## 4. 로그인 설정을 넣어 Chrome 확장 배포

Python 3으로 배포용 압축 파일을 만드세요. `PUBLIC_KEY`에는 1단계에서 복사한 **publishable key**를 넣으세요. 확장에 들어가는 값은 공개 키와 프로젝트 주소 두 가지입니다. Google Client secret, 모델 API 키, 웹훅 서명 키, Supabase 관리자 키는 운영 서버에 보관하세요.

```sh
python3 scripts/configure_account.py --url https://PROJECT_REF.supabase.co --key PUBLIC_KEY --zip extension.zip
```

정식 Google Chrome에서 이 ZIP을 풀고 `chrome://extensions` → **개발자 모드** → **압축해제된 확장 프로그램을 로드합니다**에서 안쪽의 `extension` 폴더를 선택하세요. 소스 폴더를 직접 로드하려면 같은 명령에서 `--zip extension.zip`을 빼서 `extension/`에 설정을 적용하세요. Windows의 Python 런처로는 `python3` 대신 `py -3`를 쓸 수 있습니다. 확인한 ZIP을 배포용으로 사용하세요.

공개 설치 버튼은 GitHub `HarryXDhoy/yogi`의 `main`에 있는 `extension.zip`을 내려받습니다. `main`에 `extension/` 변경이 올라오면 GitHub Actions가 테스트를 통과한 ZIP을 자동으로 커밋해 바로 공개됩니다. 따라서 운영 검증은 `main`에 병합하기 전에 마치고 README의 공개 버전 안내도 함께 갱신하세요. 공개 뒤에는 설치 버튼에서 다시 받은 ZIP의 파일 내용이 소스와 같은지 확인합니다. [현재 공개 설치 파일](https://github.com/HarryXDhoy/yogi/raw/refs/heads/main/extension.zip)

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

Google과 신규 가입 설정은 모두 `True`, 세 HTTP 상태는 차례로 **401 · 405 · 401**이어야 합니다. 웹훅 GET에서도 401이면 해당 함수의 `verify_jwt = false` 배포 설정을 확인하세요. 서명 없는 POST가 503이면 웹훅 서명 키 설정을, 404면 프로젝트와 배포된 함수 이름을 확인하세요. 그다음 그로블 **내 스토어 → 연동 → 테스트 발송**으로 실제 판매자의 서명된 테스트 이벤트가 **2xx**를 받는지 확인하세요. 테스트 발송은 무료 계정을 Pro로 바꾸지 않습니다.

이어 Supabase **SQL Editor**에서 아래 조회를 실행하세요. 구매자 데이터에 접근하거나 권한을 바꾸지 않고 마이그레이션 설치 여부와 계정 권한을 확인합니다. 모든 줄에서 `installed`와 `server_only`가 `true`여야 합니다.

```sql
with routines(signature) as (values
  ('public.yogi_monthly_access(uuid,integer,integer)'),
  ('public.yogi_monthly_checkout(uuid,text,integer,integer,integer)'),
  ('public.yogi_reserve_monthly_step(uuid,uuid,uuid,text,boolean,boolean,integer,integer,bigint)'),
  ('public.yogi_settle_monthly_step(uuid,uuid,bigint)'),
  ('public.yogi_fail_monthly_step(uuid,uuid)'),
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

정식 Chrome에서 운영자 테스트 계정으로 배포용 확장에 로그인해 **요기 무료**, 월 10건과 갱신일이 표시되는지 확인하세요. **Pro로 업그레이드**를 누르면 그로블 공식 주소에 계정별 `ref`가 붙고 요기 Pro, 매월 4,900원이 표시되어야 합니다. 연간도 선택해 **다른 상품**의 결제창에 12개월마다 53,900원이 표시되는지 확인하세요. 요기에서 구매 직전 확인한 예산 또는 작업 건수도 상품 설명과 대조하세요. 결제 버튼을 누르기 전에 창을 닫으면 청구되지 않습니다. 이 과정에서 해당 계정의 미결제 주문 참조값이 만들어집니다. 구글 로그인을 완료할 수 없다면 Google의 콜백 주소, 테스트 사용자 등록 여부, Supabase의 확장 리디렉션 주소를 대조하세요.

## 6. 모델 응답과 실제 구독 운영

- **기본 모델** — 운영자 테스트 계정에서 실제 웹페이지를 열고 목표를 한 번 입력해 요기가 화면에 맞는 행동을 반환하는지 확인하세요. 이 단계는 운영자 모델 API 사용량에 포함됩니다.
- **무료 요청 집계** — 한국 시간 매달 1일 자정에 무료 한도 10건을 갱신합니다. 작업의 첫 모델 호출을 예약할 때 한 건을 집계합니다. 모델 오류, 시간 초과, 잘못된 응답처럼 서버가 실패를 확인한 단계는 되돌리며, 성공한 단계가 하나도 없는 작업은 집계에서 빠집니다. 되돌리기는 계정당 직전 24시간 20단계까지입니다. 실패한 호출에도 모델 비용이 생길 수 있어 반복 실패로 한도를 우회하지 못하게 합니다. 모델 실행 중 사용자가 중단했거나 서버가 실패를 기록하지 못한 경우에는 집계를 유지합니다. 실패한 호출도 작업당 단계 한도에는 포함됩니다. 같은 작업의 탭 전환, 재관찰과 다음 단계에서는 추가 건수를 차감하지 않습니다. 같은 목표를 다시 보내 새 작업을 시작하면 한 건이 추가됩니다. 11번째 새 작업은 모델을 호출하기 전에 거절합니다.
- **실제 사용량과 갱신** — 서버는 각 계정의 무료 월 요청 수 또는 결제 회차의 Pro 잔액을 확인합니다. 한 작업에는 결과 확인을 포함해 최대 33번 모델을 호출할 수 있습니다. 가격과 포함 사용량은 주문 참조값을 만들 때 함께 기록합니다. 이후 운영 설정을 바꿔도 해당 구독에 이미 약속한 단위와 수량은 유지됩니다. 월간은 결제 확인 후 다음 예산을 엽니다. 연간은 확인된 12개월 이용 기간 안에서 매월 새 예산을 열며, 사용하지 않은 예산은 이월되지 않습니다. 두 상품 모두 결제 완료 알림을 재전송해도 같은 회차의 잔액은 유지됩니다. Pro가 종료되면 해당 달의 무료 잔여 이용량으로 돌아갑니다.
- **구독 전환** — 실제 구매 한 건이 발생하면 그로블 전송 기록의 `subscription_payment.completed` 응답과 해당 계정의 **요기 Pro 이용 중**을 함께 확인하세요. 원래 탭에서 새 작업을 시작해 결제 회차의 AI 예산에서 사용량이 차감되는지 확인하세요. 모델 제공자의 운영 계정에서 해당 호출의 모델 ID가 `YOGI_PRO_MODEL`과 일치하는지 대조하세요. 이 구매는 실제 과금됩니다. 이후 갱신할 때는 새 회차의 주문번호와 같은 계정 참조값으로 이용기간이 연장됩니다. [그로블 웹훅 이벤트](https://www.groble.im/help/guides/webhook-events)
- **결제했는데 무료로 표시될 때** — 구매 당시 Google 계정으로 요기 설정을 다시 열어 상태를 갱신하세요. 그로블 전송 기록에서 결제 완료의 상품 ID, 원화 실결제액, 주문번호(`merchantUid`), `sellerReference`를 대조하세요. 401은 서명 키와 요청 시각을, 503은 Supabase 설정과 마이그레이션을 점검하세요. 해당 상품에 참조값이 누락되거나 영수증이 기존 주문과 충돌하면 400으로 기록됩니다. 그로블은 400을 최종 실패로 처리하므로 운영자가 이 거래를 확인해야 합니다. 구매자에게 재결제를 요구하거나 이메일 일치만으로 권한을 발급하면 이중 청구나 다른 계정 활성화가 생길 수 있습니다. [웹훅 재시도 및 주문 매칭](https://www.groble.im/help/guides/webhook)
- **해지와 환불** — 해지 요청은 이용 종료 예정 시각을 반영하고, 실제 해지 완료는 통지된 종료 시각에 권한을 종료합니다. 갱신 실패 후 유예기간 내 재결제가 확인되면 새 이용기간을 적용합니다. 월간 원화 상품의 현재 회차를 환불하면 해당 회차 예산 한도는 환불 후 실결제액까지로 줄어듭니다. 연간 상품은 환불 후 결제액의 비율만큼 12개월 전체 예산을 줄이고 다른 달의 사용액과 예약액을 반영합니다. 각 달의 한도는 약정 월 예산을 넘지 않습니다. 이미 사용하거나 예약한 금액을 포함해 계산하며 이력은 유지합니다. 전액 환불 뒤 구독이 활성 상태로 남아 있어도 해당 회차에 새 모델 호출을 할 수 없습니다. 과거 회차 환불은 현재 회차 예산에 영향을 주지 않습니다. 다음 회차 결제가 확인되면 새 예산을 엽니다. 자동갱신 해지 여부는 그로블의 구독 상태에서 별도로 확인하세요. [그로블 구독 생애주기](https://www.groble.im/help/guides/webhook-events)

## 7. 결제 회귀 테스트

저장소 루트에서 실행하세요. Deno 통합 테스트는 임시 PostgreSQL(WASM)에 모든 마이그레이션을 적용하고 Edge Function과 서명 검증을 거칩니다. Google 세션 조회와 모델 응답은 테스트 대역을 사용합니다. 첫 실행에는 Deno의 npm 의존성을 내려받을 수 있는 네트워크가 필요합니다.

```sh
node --test tests/groble-webhook.test.cjs tests/hosted-account-api.test.cjs
deno check --node-modules-dir=none --no-lock supabase/functions/groble-webhook/index.ts supabase/functions/yogi-api/index.ts
deno test --node-modules-dir=none --no-lock --allow-read --allow-env supabase/tests/hosted-lifecycle.test.mjs
```

권한, 월 한도, 중복 청구와 결제 이벤트 도착 순서는 별도의 SQL 테스트로도 확인할 수 있습니다. Docker에서 `supabase start`로 **테스트용 로컬 Supabase**를 시작하고 `supabase status`의 Database URL을 확인하세요. 아래는 기본 로컬 주소입니다. 각 테스트는 만든 데이터를 롤백합니다. [Supabase 로컬 개발](https://supabase.com/docs/guides/local-development/cli-workflows)

```sh
supabase db push --local
YOGI_TEST_DB='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
psql "$YOGI_TEST_DB" -X -v ON_ERROR_STOP=1 -f supabase/tests/entitlements.sql
psql "$YOGI_TEST_DB" -X -v ON_ERROR_STOP=1 -f supabase/tests/subscription_lifecycle.sql
psql "$YOGI_TEST_DB" -X -v ON_ERROR_STOP=1 -f supabase/tests/monthly_quotas.sql
psql "$YOGI_TEST_DB" -X -v ON_ERROR_STOP=1 -f supabase/tests/annual_subscriptions.sql
psql "$YOGI_TEST_DB" -X -v ON_ERROR_STOP=1 -f supabase/tests/conversation_sync.sql
```

## 운영 사이트 자동 배포

운영 도메인이 연결된 기존 Vercel 프로젝트에서 다음 설정을 한 번 저장하세요.

1. **Settings → Build and Deployment**에서 **Root Directory**를 `landing`으로 지정하세요. 이 폴더에는 바로 제공할 수 있는 정적 HTML과 에셋이 들어 있습니다. 프레임워크를 물으면 **Other**를 선택하세요.
2. **Settings → Git**에서 **Connect Git Repository**를 열어 `HarryXDhoy/yogi`를 연결하세요. 저장소가 목록에 없으면 GitHub 저장소 관리자가 Vercel GitHub 앱의 접근 대상으로 이 저장소를 선택해야 합니다.
3. **Settings → Environments → Production**에서 추적 브랜치가 `main`인지 확인하세요. 다음 푸시 뒤 **Deployments**에서 같은 커밋이 **Production · Ready**로 표시되는지 확인하고 기존 운영 주소를 여세요.

[Vercel의 GitHub 배포 안내](https://vercel.com/docs/git/vercel-for-github)
