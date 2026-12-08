#!/usr/bin/env bash
# Đo "ngừng gõ → lưới cập nhật" trên app native bản DEBUG với thư viện giả ~2.300 face. Không chạm thư viện thật.
# usage: bash tools/perf/search_probe.sh <đường dẫn Font Atlas.app> [thư mục làm việc]
#   Đo FPS cuộn lưới (có/không kính): PROBE_JS=tools/perf/scroll_probe.js bash tools/perf/search_probe.sh …
#   Thư mục làm việc giữ lại fixture + DB đã quét: chạy lần sau (đo "sau khi sửa") không phải quét lại.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
BUNDLE="${1:?cần đường dẫn .app bản debug}"
bash "$ROOT/tools/ci/assert_dev_bundle.sh" "$BUNDLE"
APP="$BUNDLE/Contents/MacOS/app"; test -x "$APP"
[ -f "$HOME/.fontatlas-ci/env" ] && . "$HOME/.fontatlas-ci/env"
W="${2:-$(mktemp -d "${FONTATLAS_QA_TMP:-${TMPDIR:-/tmp}}/probe.XXXXXX")}"; mkdir -p "$W"
echo "thư mục làm việc: $W"

# Cùng khoá với QA native: hai app test cùng lúc làm sai số đo lẫn nhau.
LOCK="${FONTATLAS_QA_LOCK:-/tmp/fontatlas-native-qa.lock}"
mkdir "$LOCK" 2>/dev/null || { echo "đang có lượt QA/đo khác giữ khoá $LOCK"; exit 3; }
echo $$ > "$LOCK/pid"
PID=""
trap '[ -n "$PID" ] && kill "$PID" 2>/dev/null; [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$LOCK"; true' EXIT

# Fixture: 256 bản đổi tên × 9 font tĩnh = 2.304 face.
FONTS="bebas_neue dm_serif_display chonburi libre_baskerville open_sans playfair_display roboto source_code_pro miltonian"
F="$ROOT/UX/src-tauri/crates/fontatlas-core/tests/fixtures"
if [ ! -f "$W/fonts.done" ]; then
  echo "dựng fixture…"
  for i in $(seq 1 256); do
    d="$W/fonts/s$i"; mkdir -p "$d"
    for n in $FONTS; do cp "$F/$n.ttf" "$d/${n}_$i.ttf"; done
    python3 -I "$ROOT/UX/src-tauri/tests/qa/patch_font_names.py" --suffix "Probe$i" "$d" >/dev/null
  done
  : > "$W/fonts.done"
fi
mkdir -p "$W/data"
[ -f "$W/data/user.db" ] && sqlite3 "$W/data/user.db" "delete from settings where key like 'ui.perf.%'"
sed "s#__PROBE_DIR__#$W#g" "${PROBE_JS:-$HERE/search_probe.js}" > "$W/probe.js"
node --check "$W/probe.js"
echo "tải máy: $(uptime | sed 's/.*load averages*: //')"
FONTATLAS_DATA_DIR="$W/data" FONTATLAS_QA_SCRIPT="$W/probe.js" "$APP" > "$W/app.log" 2>&1 &
PID=$!
q() { sqlite3 "file:$W/data/user.db?mode=ro" "$1" 2>/dev/null || true; }
for _ in $(seq 1 900); do # tối đa 30 phút (lần đầu phải quét + phân tích)
  sleep 2
  [ -n "$(q "select 1 from settings where key='ui.perf.result'")" ] && break
  kill -0 "$PID" 2>/dev/null || { echo "app thoát sớm, xem $W/app.log"; exit 1; }
done
q "select value from settings where key='ui.perf.stage'"
q "select value from settings where key='ui.perf.result'"
