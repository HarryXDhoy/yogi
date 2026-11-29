#!/bin/zsh
# Finder can launch Terminal without the user's package-manager PATH.
set -eu
export PATH="/opt/homebrew/bin:/usr/local/bin:/Library/Frameworks/Python.framework/Versions/Current/bin:${PATH:-/usr/bin:/bin}"
project_dir=${0:A:h}
for interpreter in "${commands[python3]:-}" /opt/homebrew/bin/python3 /usr/local/bin/python3 \
  /Library/Frameworks/Python.framework/Versions/*/bin/python3(NOn) /usr/bin/python3; do
  [[ -x "$interpreter" ]] || continue
  if "$interpreter" -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then
    exec "$interpreter" -B "$project_dir/helper/install.py"
  fi
done
print -u2 '요기 도우미를 연결하려면 Python 3.11 이상이 필요해요. 설치한 뒤 이 파일을 다시 열어 주세요.'
exit 1
