#!/usr/bin/env bash
# Rebuilds extension.zip with the manifest and assets used by the hosted extension.
# extension.zip is binary, so git cannot merge two people's versions: run this once, right before
# a demo or release, on the branch that will be shared.
set -euo pipefail
cd "$(dirname "$0")"

./run-tests.sh
if ! git diff --quiet HEAD -- extension || [ -n "$(git ls-files --others --exclude-standard extension)" ]; then
  echo "extension/ 에 커밋하지 않은 변경이 있어요. 커밋한 뒤 다시 실행해 주세요." >&2
  exit 1
fi
python3 scripts/configure_account.py --zip extension.zip
python3 scripts/configure_account.py --zip yogi-webstore.zip --webstore
