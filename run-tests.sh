#!/usr/bin/env bash
# Runs every offline test: the extension's Node tests and the helper's Python tests.
# Usage: ./run-tests.sh   (from anywhere; needs Node 18+ and Python 3.11+)
# tests/live-chrome.cjs and tests/blind_trials.py drive a real Chrome and are not run here.
set -u
cd "$(dirname "$0")"
status=0

echo "== extension: node --test tests/*.test.cjs"
if ! out=$(node --test tests/*.test.cjs 2>&1); then status=1; fi
printf '%s\n' "$out" | grep -E '^# (tests|pass|fail) |^not ok'

echo "== helper: python3 -B helper/test_host.py"
if ! out=$(python3 -B helper/test_host.py 2>&1); then status=1; printf '%s\n' "$out" | tail -n 30; else printf '%s\n' "$out" | tail -n 1; fi

if [ "$status" -eq 0 ]; then echo "모든 테스트 통과"; else echo "실패한 테스트가 있어요"; fi
exit "$status"
