#!/bin/zsh
set -eu
desmos_url='https://www.desmos.com/calculator?lang=ko'

# Use the regular Chrome profile in which the user installed Yogi.
if open -b com.google.Chrome "$desmos_url" 2>/dev/null; then
  exit 0
fi

print -u2 '정식 Google Chrome을 열 수 없어요. Chrome 설치를 확인한 뒤 아래 주소를 여세요.'
print -u2 "$desmos_url"
exit 1
