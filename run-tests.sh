#!/usr/bin/env bash
# Node tests also exercise the Python packaging tools.
set -eu
cd "$(dirname "$0")"
if results=$(node --test --test-reporter=tap tests/*.test.cjs 2>&1); then
  printf '%s\n' "$results" | grep -E '^# (tests|pass|fail|skipped) '
else
  printf '%s\n' "$results" >&2
  exit 1
fi
