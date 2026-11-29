#!/usr/bin/env bash
# Builds Yogi distribution archives after passing offline tests.
#
# Usage:
#   ./package-extension.sh             # Rebuilds extension.zip (the files the manifest loads; requires committed extension/)
#   ./package-extension.sh --store     # Builds dist/yogi-chrome-web-store.zip (root manifest.json, "key" stripped)
#   ./package-extension.sh --release   # Builds dist/yogi-release.zip (extension + docs)
#   ./package-extension.sh --all       # Builds all three archives
#
# extension.zip is binary, so git cannot merge two people's versions. GitHub Actions rebuilds it on main
# (.github/workflows/package.yml); do not commit it on other branches.
set -euo pipefail
cd "$(dirname "$0")"

MODE="${1:---extension}"
case "$MODE" in
  --extension|--store|--release|--all) ;;
  -h|--help)
    sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
    exit 0
    ;;
  *)
    echo "알 수 없는 옵션이에요: $MODE (사용 가능: --extension, --store, --release, --all)" >&2
    exit 2
    ;;
esac

./run-tests.sh

# All three archives ship the same files: the ones manifest.json loads, with the public account
# settings checked by scripts/configure_account.py.
configured_extension() {
  local out="$1"
  python3 scripts/configure_account.py --zip "$out/extension.zip" >/dev/null
  unzip -q "$out/extension.zip" -d "$out"
  rm "$out/extension.zip"
}

build_extension_zip() {
  if ! git diff --quiet HEAD -- extension || [ -n "$(git ls-files --others --exclude-standard extension)" ]; then
    echo "extension/ 에 커밋하지 않은 변경이 있어요. 커밋한 뒤 다시 실행해 주세요." >&2
    exit 1
  fi
  python3 scripts/configure_account.py --zip extension.zip
}

zip_directory() {
  local src="$1" out="$2" prefix="${3:-}"
  python3 - "$src" "$out" "$prefix" <<'PY'
import pathlib, stat, sys, unicodedata, zipfile

src = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])
prefix = sys.argv[3]
out.parent.mkdir(parents=True, exist_ok=True)
if out.exists():
    out.unlink()

count = 0
with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    for path in sorted(src.rglob('*')):
        if not path.is_file() or path.name == '.DS_Store':
            continue
        rel = unicodedata.normalize('NFC', path.relative_to(src).as_posix())
        arcname = f'{prefix}/{rel}' if prefix else rel
        st = path.stat()
        info = zipfile.ZipInfo(arcname)
        info.compress_type = zipfile.ZIP_DEFLATED
        info.create_system = 3  # Unix permissions preserved across OSes
        info.external_attr = (stat.S_IMODE(st.st_mode) | stat.S_IFREG) << 16
        zf.writestr(info, path.read_bytes())
        count += 1
print(count)
PY
}

build_store_zip() {
  local tmp out count
  tmp="$(mktemp -d)"
  out="$(pwd)/dist/yogi-chrome-web-store.zip"
  trap 'rm -rf "$tmp"' RETURN

  configured_extension "$tmp"
  python3 - "$tmp/extension/manifest.json" <<'PY'
import json, pathlib, sys
path = pathlib.Path(sys.argv[1])
manifest = json.loads(path.read_text(encoding='utf-8'))
manifest.pop('key', None)
path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
PY

  count="$(zip_directory "$tmp/extension" "$out")"
  echo "dist/yogi-chrome-web-store.zip 을 만들었어요 (루트 manifest.json, key 제거): ${count}개 파일"
  echo "스토어가 새 확장 ID를 부여해요. 공개 전에 요기 서버의 허용 출처(supabase/functions/yogi-api/api.mjs)와 Supabase 리디렉션 주소를 새 ID로 바꿔 주세요." >&2
}

build_release_zip() {
  local tmp out count
  tmp="$(mktemp -d)"
  out="$(pwd)/dist/yogi-release.zip"
  trap 'rm -rf "$tmp"' RETURN

  configured_extension "$tmp"
  for doc in README.md PRIVACY.md LICENSE; do
    [ -f "$doc" ] && cp "$doc" "$tmp/"
  done

  count="$(zip_directory "$tmp" "$out" yogi)"
  echo "dist/yogi-release.zip 을 만들었어요 (확장 + 문서): ${count}개 파일"
}

case "$MODE" in
  --extension) build_extension_zip ;;
  --store)     build_store_zip ;;
  --release)   build_release_zip ;;
  --all)
    build_extension_zip
    build_store_zip
    build_release_zip
    ;;
esac
