#!/usr/bin/env bash
# Thử bộ in kết quả native QA (tests/qa/report.py): PASS/FAIL và cảnh báo môi trường màn hình. Không mở app.
#   bash tools/ci/test_qa_report.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
R=UX/src-tauri/tests/qa/report.py
fail=0; check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
env_line() { printf '{"step":"env-screen","ok":true,"t":1,"detail":{"w":%s,"h":%s,"dpr":%s}}\n' "$1" "$2" "$3"; }
ok='{"step":"a","ok":true,"t":2}'; bad='{"step":"drag","ok":false,"t":3,"detail":{"over":null}}'; done_='{"step":"done","ok":true,"t":4}'
run() { out="$(printf '%s\n' "$@" | python3 -I "$R" 2>&1)"; rc=$?; }

run "$(env_line 1400 900 2)" "$ok" "$done_"
check "đủ lớn: xanh" "$rc" 0
check "đủ lớn: không cảnh báo" "$(grep -c '^ENV:' <<<"$out")" 0
run "$(env_line 1344 700 1)" "$ok" "$done_"
check "màn hình nhỏ mà các bước xanh: vẫn xanh" "$rc" 0
check "màn hình nhỏ: một dòng ENV nêu số đo" "$(grep -c '^ENV: màn hình nhỏ.*1344×700 @1x' <<<"$out")" 1
run "$(env_line 1344 700 1)" "$bad" "$done_"
check "màn hình nhỏ + bước đỏ: đỏ" "$rc" 1
check "  và nhắc kiểm môi trường trước" "$(grep -c '^ENV: .*bước đỏ.*có thể do màn hình' <<<"$out")" 1
run "$(env_line 1400 900 1)" "$ok" "$done_"
check "đủ cao nhưng @1x: có cảnh báo" "$(grep -c '^ENV:' <<<"$out")" 1
out="$(printf '%s\n' "$(env_line 1344 700 1)" "$ok" "$done_" | FONTATLAS_QA_STRICT_ENV=1 python3 -I "$R" 2>&1)"; check "STRICT: màn hình nhỏ làm đỏ" "$?" 1
run "$ok"
check "thiếu bước done: đỏ" "$rc" 1
check "run.sh dùng report.py" "$(grep -c 'python3 -I "$HERE/report.py"' UX/src-tauri/tests/qa/run.sh)" 1
check "kịch bản QA ghi env-screen" "$(grep -c "log('env-screen'" UX/src-tauri/tests/qa/main_flows.js)" 1
check "local_ci in dòng ENV ra ngoài log" "$(grep -c "grep '^ENV:'" tools/ci/local_ci.sh)" 1
exit $fail
