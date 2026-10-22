#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0

set -euo pipefail

CHARTS_DIR="$(cd "$(dirname "$0")" && pwd)"
PASS=0
FAIL=0

check_fails() {
  local desc="$1"; shift
  local expected_msg="$1"; shift
  local output
  output=$(helm template test "$@" 2>&1 || true)
  if echo "$output" | grep -q "$expected_msg"; then
    echo "  OK  $desc"
    PASS=$((PASS + 1))
  else
    echo "FAIL  $desc"
    FAIL=$((FAIL + 1))
  fi
}

check_ok() {
  local desc="$1"; shift
  if helm template test "$@" > /dev/null 2>&1; then
    echo "  OK  $desc"
    PASS=$((PASS + 1))
  else
    echo "FAIL  $desc"
    FAIL=$((FAIL + 1))
  fi
}

echo "=== dataspace-core: required values ==="

BASE_DC="$CHARTS_DIR/dataspace-core \
  --set ingress.hostname=test.example.com"

check_fails "superuserKey missing -> error expected" "superuserKey must be set" \
  $BASE_DC \
  --set issuerservice.superuserKey=""

check_ok "all required values set -> render succeeds" \
  "$CHARTS_DIR/dataspace-core" \
  -f "$CHARTS_DIR/dataspace-core/values/values.unittest.yaml"

echo ""
echo "Results: $PASS passed, $FAIL failed"
[[ $FAIL -eq 0 ]]
