#!/usr/bin/env bash
set -euo pipefail

test_port=4174
test_dir="$(cd "$(dirname "$0")/.." && pwd)"
test_profile="$(mktemp -d)"
test_output="$(mktemp)"
cleanup() {
  kill "${server_pid:-}" 2>/dev/null || true
  rm -rf "$test_profile" "$test_output"
}
trap cleanup EXIT

python3 -m http.server "$test_port" --bind 127.0.0.1 --directory "$test_dir" >/dev/null 2>&1 &
server_pid=$!
google-chrome --headless --no-sandbox --disable-gpu --user-data-dir="$test_profile" --virtual-time-budget=1000 --dump-dom "http://127.0.0.1:$test_port/tests/regression.html" >"$test_output" 2>/dev/null

result="$(sed -n 's/.*data-result="\([^"]*\)".*/\1/p' "$test_output" | head -n1)"
printf '%s\n' "$result"
test "$result" = "PASS"
