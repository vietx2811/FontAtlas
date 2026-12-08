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
retry='{"step":"env-retry","ok":true,"t":3,"detail":{"step":"view-options","reasons":["mất focus"],"at":1000}}'
focus='{"step":"env-focus","ok":true,"t":3,"detail":{"step":"drag","at":1000}}'
front="$(mktemp)"; printf '990\tFinder\n999\tSafari\n1010\tapp\n' > "$front"
out="$(printf '%s\n' "$focus" "$retry" '{"step":"view-options","ok":true,"t":4}' "$done_" | FONTATLAS_QA_FRONT_LOG="$front" python3 -I "$R" 2>&1)"; rc=$?
check "bước thử lại do môi trường mà xanh: xanh" "$rc" 0
check "  tách số ENV-retry, kèm lý do và app đang trước" "$(grep -c '^ENV: thử lại view-options — mất focus (app trước: Safari)' <<<"$out")" 1
check "  dòng tổng" "$(grep -c '^ENV-retry: 1 bước' <<<"$out")" 1
check "  không in từng dòng env-focus" "$(grep -c 'env-focus' <<<"$out")" 0
run "$retry" '{"step":"view-options","ok":false,"t":4,"detail":{}}' "$done_"
check "thử lại vẫn hỏng: vẫn đỏ" "$rc" 1
run "$ok" "$done_"
check "không có thử lại: ENV-retry 0" "$(grep -c '^ENV-retry: 0 bước' <<<"$out")" 1
printf '990\tloginwindow\n999\tloginwindow\n' > "$front"
out="$(printf '%s\n' "$bad" "$done_" | FONTATLAS_QA_FRONT_LOG="$front" python3 -I "$R" 2>&1)"; rc=$?
check "màn hình khoá + bước đỏ: vẫn đỏ" "$rc" 1
check "  và nói rõ màn hình khoá" "$(grep -c '^ENV: màn hình khoá trong lượt QA (2/2 lần ghi)' <<<"$out")" 1
rm -f "$front"
check "run.sh dùng report.py" "$(grep -c 'python3 -I "$HERE/report.py"' UX/src-tauri/tests/qa/run.sh)" 1
check "kịch bản QA ghi env-screen" "$(grep -c "log('env-screen'" UX/src-tauri/tests/qa/main_flows.js)" 1
check "local_ci in dòng ENV ra ngoài log" "$(grep -c "grep '^ENV:'" tools/ci/local_ci.sh)" 1
exit $fail
