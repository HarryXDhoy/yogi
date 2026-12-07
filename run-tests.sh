#!/usr/bin/env bash
# Runs all Yogi v2 unit, backend, landing, and packaging checks cleanly offline.
set -euo pipefail
cd "$(dirname "$0")"
node scripts/lint-invariants.mjs
node --test tests/unit/*.test.mjs supabase/tests/*.test.mjs
