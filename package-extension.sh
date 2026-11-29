#!/usr/bin/env bash
# Rebuilds extension.zip from the extension/ files tracked by git (same layout as the shipped zip).
# extension.zip is binary, so git cannot merge two people's versions: run this once, right before
# a demo or release, on the branch that will be shared. Untracked or ignored files are left out.
set -euo pipefail
cd "$(dirname "$0")"

./run-tests.sh
if ! git diff --quiet HEAD -- extension || [ -n "$(git ls-files --others --exclude-standard extension)" ]; then
  echo "extension/ 에 커밋하지 않은 변경이 있어요. 커밋한 뒤 다시 실행해 주세요." >&2
  exit 1
fi
rm -f extension.zip
git ls-files extension | zip -q -X -D extension.zip -@
echo "extension.zip 을 다시 만들었어요: $(unzip -Z1 extension.zip | wc -l | tr -d ' ')개 파일"
