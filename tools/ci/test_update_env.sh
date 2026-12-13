#!/bin/bash
# Kiểm phần nhận biết MÔI TRƯỜNG của update E2E: cửa sổ bị che/mất focus thì báo ENV (không kết luận, thoát 3), không báo FAIL, và không bao
# giờ thành PASS; lỗi thật vẫn đỏ. Không mở app: chạy report.py thật, hàm `judge` của update_flow.js (node) và các hàm của update_e2e.sh.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
QADIR="$ROOT/UX/src-tauri/tests/qa"
T="$(mktemp -d "${TMPDIR:-/tmp}/fa-updenv.XXXXXX")"; trap 'rm -rf "$T"' EXIT
FAILS=0
check() { if eval "$2"; then printf 'ok    %s\n' "$1"; else printf 'FAIL  %s\n' "$1"; sed 's/^/        | /' "$T/log" 2>/dev/null | head -8; FAILS=$((FAILS + 1)); fi; }

# --- report.py
row() { printf '{"step":"%s","ok":%s,"detail":%s}\n' "$1" "$2" "${3:-null}"; }
rep() { python3 -I "$QADIR/report.py" > "$T/log" 2>&1; rc=$?; }
ENVD='{"windowEnv":["cửa sổ bị che"],"value":null}'
rep < <(row a true; row done true); check "mọi bước xanh: thoát 0" '[ $rc = 0 ]'
rep < <(row a false "$ENVD"; row done-ui false "$ENVD"); check "đỏ vì cửa sổ bị che: thoát 3, in ENV, không in FAIL" '[ $rc = 3 ] && grep -q "^ENV " "$T/log" && ! grep -q "^FAIL" "$T/log"'
rep < <(row a false '{"x":1}'; row done true); check "lỗi thật: thoát 1" '[ $rc = 1 ] && grep -q "^FAIL" "$T/log"'
rep < <(row a false "$ENVD"; row b false '{"x":1}'; row done true); check "lẫn lỗi thật và ENV: vẫn đỏ" '[ $rc = 1 ]'
rep < <(row a true); check "không tới done, không có ENV: đỏ" '[ $rc = 1 ]'
rep < <(row a false "$ENVD"); check "không tới done vì cửa sổ bị che: ENV" '[ $rc = 3 ] && ! grep -q "^FAIL" "$T/log"'

# --- update_flow.js: judge(mode, step, ok, detail, hidden, focused)
if command -v node >/dev/null; then
  node - "$QADIR/update_flow.js" > "$T/log" 2>&1 <<'JS'
const src = require('fs').readFileSync(process.argv[2], 'utf8').split('\n');
const line = name => { const l = src.find(s => s.trim().startsWith(`const ${name} = `)); if (!l) throw new Error(`không thấy ${name}`); return l; };
const judge = new Function(`${line('NO_TOAST_STEPS')}\n${line('judge')}\nreturn judge;`)();
let bad = 0;
const eq = (name, got, ok, env) => { const g = { ok: got.ok, env: !!got.detail?.windowEnv }; if (g.ok !== ok || g.env !== env) { bad = 1; console.log(`${name}: ${JSON.stringify(got)}`); } };
eq('bình thường xanh', judge('ui', 'x', true, { a: 1 }, false, true), true, false);
eq('lỗi thật khi cửa sổ tốt', judge('ui', 'x', false, { a: 1 }, false, true), false, false);
eq('đỏ khi bị che', judge('ui', 'update-toast-after-splash', false, { a: 1 }, true, false), false, true);
eq('đỏ khi mất focus', judge('skip3', 'x', false, null, false, false), false, true);
eq('đỏ ở ca không qua giao diện thì vẫn là lỗi', judge('good', 'x', false, null, true, false), false, false);
eq('"không có toast" khi bị che: không kết luận', judge('skip2', 'skipped-version-no-toast-after-restart', true, {}, true, false), false, true);
eq('"không có toast" khi chỉ mất focus: vẫn tin', judge('ui', 'no-toast-after-update', true, {}, false, false), true, false);
eq('toast xuất hiện ở bước "không có toast": lỗi thật', judge('ui', 'no-toast-after-update', false, {}, false, true), false, false);
eq('bước xanh khác khi bị che vẫn xanh', judge('ui', 'start-old-version', true, {}, true, false), true, false);
process.exit(bad);
JS
  rc=$?; check "judge: gắn ENV đúng chỗ" '[ $rc = 0 ]'
else echo "SKIP judge (không có node)"; fi

# --- update_e2e.sh: ui_check và kết luận cuối
fn() { sed -n "/^$1() {/,/^}/p" "$QADIR/update_e2e.sh"; }
run_sh() { bash -c "set -uo pipefail; $(fn ui_check); $(fn verdict); FAILS=0; ENVS=0; $1" > "$T/log" 2>&1; rc=$?; }
run_sh 'ENVPHASE=0; ui_check a true; verdict'; check "xanh hết: PASS, thoát 0" '[ $rc = 0 ] && grep -q "PASS update_e2e" "$T/log"'
run_sh 'ENVPHASE=1; ui_check a false; verdict'; check "đỏ trong pha bị che: ENV, thoát 3, không PASS" '[ $rc = 3 ] && grep -q "^ENV " "$T/log" && ! grep -q "PASS update_e2e\|^FAIL" "$T/log"'
run_sh 'ENVPHASE=0; ui_check a false; verdict'; check "đỏ khi cửa sổ tốt: FAIL, thoát 1" '[ $rc = 1 ] && grep -q "FAIL update_e2e" "$T/log"'
run_sh 'ENVS=2; FAILS=1; verdict'; check "có lỗi thật thì ENV không che được" '[ $rc = 1 ]'
echo "──"
if [ "$FAILS" = 0 ]; then echo "PASS test_update_env"; else echo "FAIL test_update_env: $FAILS lỗi"; exit 1; fi
