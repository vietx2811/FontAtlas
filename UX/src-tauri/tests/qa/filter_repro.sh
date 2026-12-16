#!/usr/bin/env bash
# Tái hiện "Library: lọc rồi reset" trên app native DEBUG với dữ liệu tạm (không chạm thư viện thật). Không thuộc CI.
# usage: FILTER_REPRO_APP="…/Font Atlas.app" bash filter_repro.sh   → in từng bước (JSON) và đường dẫn ảnh.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
UX="$(cd "$HERE/../../.." && pwd)"
APPDIR="${FILTER_REPRO_APP:?đặt FILTER_REPRO_APP tới Font Atlas.app (bản debug dev)}"
APP="$APPDIR/Contents/MacOS/app"
test -x "$APP" || { echo "thiếu $APP"; exit 1; }
bash "$UX/../tools/ci/assert_dev_bundle.sh" "$APPDIR"
LOCK="${FONTATLAS_QA_LOCK:-/tmp/fontatlas-native-qa.lock}"   # cùng khoá với run.sh: một lượt QA native một lúc
for _ in $(seq 1 600); do
  if mkdir "$LOCK" 2>/dev/null; then echo $$ > "$LOCK/pid"; break; fi
  holder="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then rm -rf "$LOCK"; continue; fi
  [ $((_ % 30)) -eq 1 ] && echo "chờ lượt QA native khác (pid ${holder:-?})…"
  sleep 3
done
[ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] || { echo "không lấy được khoá"; exit 1; }
release_lock() { [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$LOCK"; true; }
trap release_lock EXIT
BASE="${FILTER_REPRO_TMP:-${TMPDIR:-/tmp}/fontatlas-filter-repro}"; mkdir -p "$BASE"
QA="$(mktemp -d "$BASE/run.XXXXXX")"
F="$UX/src-tauri/crates/fontatlas-core/tests/fixtures"
mkdir -p "$QA/A" "$QA/B" "$QA/C" "$QA/K" "$QA/data"
cp "$F"/{roboto,roboto_italic_vf,open_sans,public_sans_vf}.ttf "$QA/A/"
cp "$F"/{playfair_display,libre_baskerville,libre_baskerville_italic_vf,fira_sans_regular}.ttf "$QA/B/"
cp "$F"/{bebas_neue,oswald_vf,dancing_script_vf,miltonian,source_code_pro}.ttf "$QA/C/"
_k=1; for _f in open_sans fira_sans_regular playfair_display libre_baskerville bebas_neue miltonian source_code_pro roboto; do cp "$F/$_f.ttf" "$QA/K/k$_k.ttf"; python3 "$HERE/patch_font_names.py" --suffix "FAREP$_k" "$QA/K/k$_k.ttf" >/dev/null; _k=$((_k+1)); done
# FILTER_REPRO_BIG=N: thêm nguồn L với N họ tổng hợp (đổi tên từ fixture) để thử thư viện lớn.
if [ "${FILTER_REPRO_BIG:-0}" -gt 0 ]; then
  mkdir -p "$QA/L"; _n=0; _fx=(roboto open_sans fira_sans_regular playfair_display libre_baskerville bebas_neue miltonian source_code_pro)
  while [ $_n -lt "$FILTER_REPRO_BIG" ]; do _f=${_fx[$((_n % 8))]}; cp "$F/$_f.ttf" "$QA/L/l$_n.ttf"; python3 "$HERE/patch_font_names.py" --suffix "FAL$_n" "$QA/L/l$_n.ttf" >/dev/null; _n=$((_n+1)); done
fi
sed -e "s#__QA_DIR__#$QA#g" -e "s#__BIG__#$([ "${FILTER_REPRO_BIG:-0}" -gt 0 ] && echo 1 || echo 0)#g" "$HERE/filter_repro.js" > "$QA/qa.js"
node --check "$QA/qa.js"
FONTATLAS_DATA_DIR="$QA/data" FONTATLAS_QA_SCRIPT="$QA/qa.js" "$APP" > "$QA/app.log" 2>&1 &
PID=$!
trap 'kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; release_lock' EXIT   # chỉ PID của chính mình
q() { sqlite3 "file:$QA/data/user.db?mode=ro" "$1" 2>/dev/null || true; }
for _ in $(seq 1 600); do
  sleep 2
  [ -n "$(q "select 1 from settings where key like 'ui.qa.%' and json_extract(value,'\$.step') in ('done','error') limit 1")" ] && break
done
for t in "$QA"/data/snap-*.tiff; do [ -f "$t" ] && sips -s format png "$t" --out "${t%.tiff}.png" >/dev/null && rm "$t"; done
q "select value from settings where key like 'ui.qa.%' order by key" > "$QA/steps.jsonl"
echo "kết quả: $QA/steps.jsonl · ảnh: $QA/data/snap-*.png"
python3 - "$QA/steps.jsonl" <<'EOF'
import json, sys
for line in open(sys.argv[1]):
    line = line.strip()
    if not line: continue
    try: d = json.loads(line)
    except Exception: print(line[:200]); continue
    mark = 'ok  ' if d.get('ok') else 'FAIL'
    det = d.get('detail')
    probs = det.get('problems') if isinstance(det, dict) else None
    print(f"{mark} {d.get('step')}" + (f"  → {probs}" if probs else ''))
EOF
