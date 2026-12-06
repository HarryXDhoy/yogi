"""Configure the unpacked extension or build a release ZIP using public Supabase settings."""
import argparse
import base64
from decimal import Decimal
import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile, ZipInfo

EXTENSION = Path(__file__).resolve().parents[1] / "extension"
PREFIX = "// Public release settings. Generate with scripts/configure_account.py.\n"
DECLARATION = "globalThis.YogiAccountConfig = Object.freeze("
# Yogi ships flat scripts and pages, and PNG icons. Follow their local references
# starting at manifest.json so that developer files never enter the archive.
ASSET_REFERENCE = re.compile(rb"""["']((?:icons/)?[\w-]+\.(?:js|html|css|png))["']""")
PRIVATE_KEY = re.compile(rb"(?:sb_secret_|sk-proj-|sk-ant-|GOCSPX-|ghp_|github_pat_)[A-Za-z0-9_-]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----")
JWT = re.compile(rb"\beyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+\b")


def claims(payload):
    try:
        value = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return value if isinstance(value, dict) else {}
    except (ValueError, UnicodeError):
        return {}


def public_key(key):
    if re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{12,}", key):
        return True
    parts = key.split(".")
    return (len(parts) == 3 and all(re.fullmatch("[A-Za-z0-9_-]+", part) for part in parts)
            and claims(parts[1]).get("role") == "anon")


def project_origin(value):
    url = urlsplit(value)
    if (url.scheme != "https" or not url.hostname or url.username is not None or url.password is not None
            or url.path not in ("", "/") or url.query or url.fragment or url.port not in (None, 443)
            or not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", url.hostname)):
        raise ValueError("Supabase HTTPS project origin required")
    return "https://" + url.hostname


def read_file(folder, name):
    resolved_folder = folder.resolve()
    path = folder / name
    if path.is_symlink() or path.resolve() != resolved_folder / name or not path.is_file():
        raise ValueError(f"Missing or linked extension asset: {name}")
    return path.read_bytes()


def valid_google_client_id(value):
    if value == "":
        return True
    return bool(re.fullmatch(r"[A-Za-z0-9._-]+\.apps\.googleusercontent\.com", value))


def parse_config(source):
    source = source.decode("utf-8").strip()
    if not source.startswith(PREFIX + DECLARATION) or not source.endswith(");"):
        raise ValueError("Unrecognized account-config.js format")
    fields = json.loads(source[len(PREFIX + DECLARATION):-2])
    required = {"supabaseUrl", "publishableKey"}
    allowed = {"supabaseUrl", "publishableKey", "googleOAuthClientId"}
    if (not isinstance(fields, dict) or not required.issubset(fields.keys())
            or not set(fields.keys()).issubset(allowed)
            or not all(isinstance(v, str) for v in fields.values())):
        raise ValueError("Only public Supabase settings are allowed in account-config.js")
    if not valid_google_client_id(fields.get("googleOAuthClientId", "")):
        raise ValueError("googleOAuthClientId must be empty or end with .apps.googleusercontent.com")
    return fields


def public_files(folder, url, key, google_client_id=None):
    old = parse_config(read_file(folder, "account-config.js"))
    if url is None and key is None:
        url, key = old["supabaseUrl"], old["publishableKey"]
    if not url or not key:
        raise ValueError("Configure both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY first")
    origin = project_origin(url)
    if not public_key(key):
        raise ValueError("Provide only the publishable key or legacy anon key")
    gid = old.get("googleOAuthClientId", "") if google_client_id is None else str(google_client_id).strip()
    if not valid_google_client_id(gid):
        raise ValueError("googleOAuthClientId must be empty or end with .apps.googleusercontent.com")
    # Supabase's legacy hosted anon JWT normally carries its issuing project
    # ref. A valid public key from a different project still produces 401s.
    if not key.startswith("sb_publishable_"):
        issued_for = claims(key.split(".")[1]).get("ref")
        hosted = re.fullmatch(r"([a-z0-9]+)\.supabase\.co", urlsplit(origin).hostname)
        if hosted and issued_for and issued_for != hosted.group(1):
            raise ValueError("The project URL and legacy anon key belong to different Supabase projects")
    manifest = json.loads(read_file(folder, "manifest.json"))
    scopes = list(manifest.get("host_permissions", []))
    if old["supabaseUrl"]:
        previous = project_origin(old["supabaseUrl"]) + "/*"
        scopes = [scope for scope in scopes if scope != previous]
    scope = origin + "/*"
    if scope not in scopes:
        scopes.append(scope)
    manifest["host_permissions"] = scopes
    settings = json.dumps({
        "supabaseUrl": origin,
        "publishableKey": key,
        "googleOAuthClientId": gid,
    }, indent=2)
    return {
        "manifest.json": (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode(),
        "account-config.js": (PREFIX + DECLARATION + settings + ");\n").encode(),
    }


def paid_allowance_ready(values, budget=None):
    # Check the same public offer as the Edge Function. Older contracts can
    # continue on their stored terms without becoming available for new orders.
    model = "gpt-6.2-sol"
    endpoint = (values.get("YOGI_MODEL_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
    if budget is None:
        if (values.get("GROBLE_PRICE_KRW") != "4900" or (values.get("YOGI_PRO_MONTHLY_BUDGET_KRW") or "4500") != "4500"
                or values.get("YOGI_PRO_MONTHLY_TASKS")):
            return False
        budget = 4500
    if (values.get("YOGI_PRO_MODEL", model) != model
            or values.get("YOGI_PRO_PRICED_MODEL", model) != model
            or endpoint not in ("https://api.openai.com/v1", "https://api.openai.com/v1/chat/completions")
            or not re.fullmatch(r"[1-9][0-9]{0,7}", values.get("YOGI_PRO_CONTEXT_TOKENS", "922000"))):
        return False

    def rate(name, fallback):
        raw = values.get(name, fallback)
        return Decimal(raw) if re.fullmatch(r"[0-9]{1,9}(?:\.[0-9]{1,6})?", raw) else Decimal(-1)

    input_rate = rate("YOGI_PRO_INPUT_KRW_PER_MILLION", "2800")
    output_rate = rate("YOGI_PRO_OUTPUT_KRW_PER_MILLION", "14000")
    cached_rate = rate("YOGI_PRO_CACHED_INPUT_KRW_PER_MILLION", "140")
    return (input_rate > 0 and output_rate > 0 and 0 <= cached_rate <= input_rate
            and input_rate + 512 * output_rate <= budget * 1_000_000)


def check_catalog(values):
    try:
        offers = json.loads(values["YOGI_AGENT_OFFERS"])
        sales, trials = offers.get("sales", []), offers.get("trials", [])
        if not isinstance(sales, list) or not isinstance(trials, list):
            raise ValueError()

        def positive(value):
            return type(value) is int and 0 < value <= 2147483647

        intervals, ids, paths, trial_tiers = set(), set(), set(), set()
        for sale in sales:
            tier, months = sale["tier"], sale["months"]
            amount, budget, product = sale["amount"], sale["monthlyBudget"], sale["productId"]
            url = urlsplit(sale["url"])
            path = (url.hostname, url.path.rstrip("/"))
            if (tier not in ("pro", "max") or type(months) is not int or months not in (1, 12)
                    or not positive(amount) or not positive(budget) or budget > amount or not paid_allowance_ready(values, budget)
                    or not isinstance(product, str) or not product.strip() or len(product) > 200 or product in ids
                    or (tier, months) in intervals or path in paths or url.scheme != "https" or url.username or url.password
                    or url.port not in (None, 443) or url.fragment or not re.fullmatch(r"(?:[a-z0-9-]+\.)*groble\.im", url.hostname or "")):
                raise ValueError()
            ids.add(product)
            paths.add(path)
            intervals.add((tier, months))
        for trial in trials:
            tier = trial["tier"]
            if tier not in ("pro", "max") or tier in trial_tiers or not positive(trial["days"]) or not positive(trial["tasks"]):
                raise ValueError()
            trial_tiers.add(tier)
        if trials and not paid_allowance_ready(values, 2147483647):
            raise ValueError()
        print("  YOGI_AGENT_OFFERS — 판매 조건 %d개, 체험 옵션 %d개" % (len(sales), len(trials)))
        return True, bool(sales)
    except (ValueError, TypeError, KeyError, AttributeError):
        print("  YOGI_AGENT_OFFERS — 상품 형식, 모델 설정과 조건을 확인하세요.")
        return False, False


def check_local_settings(folder, env_file, archive):
    print("로컬 설정 입력 여부를 점검합니다. Google 로그인, 배포, 모델 응답, 결제는 별도 확인이 필요합니다.")
    print("\n[확장 프로그램 · Google 로그인]")
    try:
        if archive:
            with ZipFile(archive) as bundle:
                prefix = "" if "manifest.json" in bundle.namelist() else "extension/"
                config = parse_config(bundle.read(prefix + "account-config.js"))
                manifest = json.loads(bundle.read(prefix + "manifest.json"))
        else:
            config = parse_config(read_file(folder, "account-config.js"))
            manifest = json.loads(read_file(folder, "manifest.json"))
        public = public_key(config["publishableKey"])
        origin = project_origin(config["supabaseUrl"]) if config["supabaseUrl"] else ""
        scoped = bool(origin and origin + "/*" in manifest.get("host_permissions", []))
    except (ValueError, OSError, BadZipFile, KeyError, AttributeError, TypeError):
        print("  확장 설정을 읽을 수 없습니다. 설치할 폴더 또는 ZIP을 확인하세요.")
        public, origin, scoped = False, "", False
    for name, present in (("Supabase 프로젝트 URL", origin), ("Supabase 공개 키", public), ("Chrome 프로젝트 접근 권한", scoped)):
        print(f"  {name} — {'있음' if present else '없음 또는 형식 확인 필요'}")

    supplied = {}
    plan_settings = {}
    try:
        for line in env_file.read_text(encoding="utf-8-sig").splitlines():
            match = re.fullmatch(r"\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*", line)
            if match:
                raw = match[2]
                if raw.startswith(("'", '"')):
                    end = raw.find(raw[0], 1)
                    value = raw[1:end].strip() if end > 0 else ""
                else:
                    value = raw.partition("#")[0].strip()
                name = match[1]
                supplied[name] = bool(value)
                if name.startswith(("YOGI_PRO_", "GROBLE_ANNUAL_")) or name in ("YOGI_AGENT_OFFERS", "YOGI_DEFAULT_MODEL", "YOGI_MODEL_BASE_URL", "GROBLE_PRICE_KRW", "GROBLE_CHECKOUT_URL", "GROBLE_PRODUCT_ID"):
                    plan_settings[name] = value
    except FileNotFoundError:
        print("\n서버 .env 파일이 없습니다. supabase/.env.example을 supabase/functions/.env로 복사해 채우세요.")
    except (OSError, UnicodeError):
        print("\n서버 .env 파일을 읽을 수 없습니다. 파일 위치와 인코딩을 확인하세요.")

    ready = bool(public and origin and scoped)
    has_catalog = supplied.get("YOGI_AGENT_OFFERS", False)
    legacy = not has_catalog or any(supplied.get(k) for k in ("GROBLE_CHECKOUT_URL", "GROBLE_PRODUCT_ID", "GROBLE_PRICE_KRW"))
    sections = [("요기가 제공하는 AI", ("YOGI_MODEL_API_KEY", "YOGI_DEFAULT_MODEL", "YOGI_PRO_MODEL"))]
    if has_catalog:
        print("\n[Pro · Max 상품 카탈로그]")
        catalog_ready, has_sales = check_catalog(plan_settings)
        ready = ready and catalog_ready
        if has_sales and not legacy:
            sections.append(("카탈로그 결제", ("GROBLE_WEBHOOK_SECRET",)))
    if legacy:
        sections.append(("기존 Pro 월간 호환 판매", ("GROBLE_CHECKOUT_URL", "GROBLE_PRODUCT_ID", "GROBLE_PRICE_KRW", "GROBLE_WEBHOOK_SECRET")))
    official = (plan_settings.get("YOGI_MODEL_BASE_URL") or "https://api.openai.com/v1").rstrip("/") in (
        "https://api.openai.com/v1", "https://api.openai.com/v1/chat/completions")
    for title, names in sections:
        print(f"\n[{title}]")
        for name in names:
            present = supplied.get(name, False)
            default_model = "gpt-6.2-sol" if name in ("YOGI_DEFAULT_MODEL", "YOGI_PRO_MODEL") else None
            if name not in supplied and default_model and ((has_catalog and official) or paid_allowance_ready(plan_settings)):
                print(f"  {name} — 기본 모델 {default_model}")
                continue
            print(f"  {name} — {'입력됨' if present else '미입력'}")
            ready = ready and present
    if legacy and not paid_allowance_ready(plan_settings):
        print("  기존 Pro 호환 판매 설정을 확인하세요. 월 4,900원, AI 예산 4,500원, 공식 GPT-6.2 Sol 모델과 단가가 필요합니다.")
        ready = False
    annual_keys = ("GROBLE_ANNUAL_CHECKOUT_URL", "GROBLE_ANNUAL_PRODUCT_ID", "GROBLE_ANNUAL_PRICE_KRW")
    if supplied.get("GROBLE_ANNUAL_CHECKOUT_URL") or supplied.get("GROBLE_ANNUAL_PRODUCT_ID"):
        annual_url = plan_settings.get("GROBLE_ANNUAL_CHECKOUT_URL", "")
        annual_id = plan_settings.get("GROBLE_ANNUAL_PRODUCT_ID", "")
        try:
            dest = urlsplit(annual_url)
            host = dest.hostname or ""
            valid_url = (dest.scheme == "https" and (host == "groble.im" or host.endswith(".groble.im"))
                         and dest.port in (None, 443) and not dest.username and not dest.password
                         and dest.path not in ("", "/") and not dest.fragment)
        except ValueError:
            valid_url = False
        annual_ready = (valid_url and all(supplied.get(name) for name in annual_keys)
                        and plan_settings.get("GROBLE_ANNUAL_PRICE_KRW") == "53900"
                        and annual_id != plan_settings.get("GROBLE_PRODUCT_ID")
                        and annual_url.split("?")[0].rstrip("/") != plan_settings.get("GROBLE_CHECKOUT_URL", "").split("?")[0].rstrip("/"))
        print("  기존 Pro 연간 호환 판매 — " + ("설정됨" if annual_ready else "연 53,900원과 월간과 구별되는 그로블 결제 링크·상품 ID를 확인하세요."))
        ready = ready and annual_ready
    return ready


def release_files(folder, configured):
    files = {}
    for path in sorted(folder.rglob("*")):
        if not path.is_file() or path.name.startswith(".") or path.suffix == ".map":
            continue
        rel = path.relative_to(folder).as_posix()
        if any(part.startswith(".") for part in path.relative_to(folder).parts):
            continue
        content = configured[rel] if rel in configured else read_file(folder, rel)
        if not rel.endswith(".png"):
            if (PRIVATE_KEY.search(content) or
                    any(claims(p.decode()).get("role") == "service_role" for p in JWT.findall(content))):
                raise ValueError(f"Remove private credential from extension asset: {rel}")
        files[rel] = content
    if "manifest.json" not in files or "account-config.js" not in files:
        raise ValueError("Extension must include manifest.json and account-config.js")
    manifest = json.loads(files["manifest.json"])
    if "alarms" in manifest.get("permissions", []):
        raise ValueError("Scheduled alarms permission is forbidden in Yogi v2")
    return files


def release_zip(folder, destination, settings, *, webstore=False):
    destination = destination.absolute()
    if destination.suffix.lower() != ".zip" or folder in destination.resolve().parents:
        raise ValueError("Choose a .zip output outside the extension source folder")
    if webstore:
        # Chrome Web Store signs the upload and assigns its own item ID.
        manifest = json.loads(settings["manifest.json"])
        manifest.pop("key", None)
        settings = {**settings, "manifest.json": (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()}
    prefix = "" if webstore else "extension/"
    files = release_files(folder, settings)
    with NamedTemporaryFile(dir=destination.parent, prefix=".yogi-", suffix=".zip", delete=False) as tmp:
        temporary = Path(tmp.name)
    try:
        with ZipFile(temporary, "w") as archive:
            for name in sorted(files):
                info = ZipInfo(prefix + name)  # Fixed timestamp for repeatable releases.
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                info.compress_type = ZIP_DEFLATED
                archive.writestr(info, files[name])
        with ZipFile(temporary) as archive:
            if archive.testzip() or any(archive.read(prefix + name) != data for name, data in settings.items()):
                raise ValueError("Could not verify the release ZIP")
        temporary.chmod(0o644)
        os.replace(temporary, destination)
    finally:
        temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=os.environ.get("SUPABASE_URL"))
    parser.add_argument("--key", default=os.environ.get("SUPABASE_PUBLISHABLE_KEY"))
    parser.add_argument("--google-client-id", default=os.environ.get("GOOGLE_OAUTH_CLIENT_ID"))
    parser.add_argument("--extension-dir", type=Path, default=EXTENSION)
    parser.add_argument("--zip", type=Path, metavar="PATH", help="Build an installable ZIP, keeping unpacked sources unchanged")
    parser.add_argument("--webstore", action="store_true", help="Place manifest.json at the archive root for Chrome Web Store upload")
    parser.add_argument("--check", action="store_true", help="Check local settings without writing files or contacting a service")
    parser.add_argument("--env-file", type=Path, help="Server settings to inspect with --check (default: supabase/functions/.env)")
    args = parser.parse_args()
    try:
        folder = args.extension_dir.resolve()
        if args.webstore and not args.zip:
            parser.error("--webstore requires --zip")
        if args.check:
            env_file = args.env_file or EXTENSION.parent / "supabase/functions/.env"
            parser.exit(0 if check_local_settings(folder, env_file, args.zip) else 1)
        if args.env_file:
            parser.error("--env-file requires --check")
        settings = public_files(folder, args.url, args.key, args.google_client_id)
        if args.zip:
            release_zip(folder, args.zip, settings, webstore=args.webstore)
            print("Verified and built the configured extension ZIP.")
        else:
            for name, data in settings.items():
                (folder / name).write_bytes(data)
            print("Configured public Supabase origin and Chrome host permission.")
    except (ValueError, OSError) as error:
        parser.exit(1, f"{error}\n")
