#!/bin/bash
# Kiểm script "Cài Font Atlas.command" bằng app giả trong thư mục tạm (không đụng /Applications, không mở app).
# Chạy: bash tools/release/test_install.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
CMD="$HERE/Cài Font Atlas.command"
T="$(mktemp -d "${TMPDIR:-/tmp}/fa-install-test.XXXXXX")"
PIDS=()
finish() { for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done; rm -rf "$T"; }
trap finish EXIT
APP="Font Atlas.app"
FAILS=0
ok()  { printf 'ok    %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

# make_app <thư mục> <phiên bản>: bundle giả, ký ad-hoc được, executable là script ngủ.
make_app() {
  local a="$1/$APP"
  mkdir -p "$a/Contents/MacOS"
  cat > "$a/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.vietx.fontatlas.installtest</string>
<key>CFBundleExecutable</key><string>app</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$2</string>
</dict></plist>
EOF
  printf '#!/bin/bash\nsleep 30\n' > "$a/Contents/MacOS/app"
  chmod 755 "$a/Contents/MacOS/app"
}
ver() { /usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$1/$APP/Contents/Info.plist"; }
# run_install <dmg> <đích> [thư mục còn lại] → in log, trả mã thoát của script
run_install() {
  local dmg="$1" dir="$2" other="${3:-}"
  cp "$CMD" "$dmg/install.command"
  FA_INSTALL_DIR="$dir" FA_OTHER_DIR="$other" FA_TRASH_DIR="$T/trash" FA_YES=1 FA_NO_OPEN=1 \
    bash "$dmg/install.command" > "$T/log" 2>&1
}
no_stage_left() { ! ls -A "$1" | grep -q '^\.fontatlas-install'; }

# 1) Cài mới
mkdir -p "$T/dmg1" "$T/apps1"; make_app "$T/dmg1" 0.6.1
check "cài mới: thoát 0" 'run_install "$T/dmg1" "$T/apps1"'
check "cài mới: đúng bản 0.6.1" '[ "$(ver "$T/apps1")" = 0.6.1 ]'
check "cài mới: báo Đã cài 0.6.1" 'grep -q "Đã cài 0.6.1" "$T/log"'
check "cài mới: chữ ký hợp lệ" 'codesign --verify --deep --strict "$T/apps1/$APP" 2>/dev/null'
check "cài mới: không còn thư mục tạm" 'no_stage_left "$T/apps1"'

# 2) Nâng cấp 0.6.0 → 0.6.1, không sót tệp của bản cũ
mkdir -p "$T/apps2"; make_app "$T/apps2" 0.6.0; touch "$T/apps2/$APP/Contents/MacOS/chi-ban-cu"
check "nâng cấp: thoát 0" 'run_install "$T/dmg1" "$T/apps2"'
check "nâng cấp: báo 0.6.0 → 0.6.1" 'grep -q "Đã thay 0.6.0 → 0.6.1" "$T/log"'
check "nâng cấp: đúng bản 0.6.1" '[ "$(ver "$T/apps2")" = 0.6.1 ]'
check "nâng cấp: không lẫn tệp bản cũ" '[ ! -e "$T/apps2/$APP/Contents/MacOS/chi-ban-cu" ]'
check "nâng cấp: không còn thư mục tạm" 'no_stage_left "$T/apps2"'

# 3) Chép lỗi giữa chừng (ditto trả 0 dù sót tệp không đọc được): bản cũ còn nguyên
mkdir -p "$T/dmg3" "$T/apps3"; make_app "$T/dmg3" 0.6.1; make_app "$T/apps3" 0.6.0
printf 'x' > "$T/dmg3/$APP/Contents/MacOS/khong-doc-duoc"; chmod 000 "$T/dmg3/$APP/Contents/MacOS/khong-doc-duoc"
check "chép lỗi: thoát khác 0" '! run_install "$T/dmg3" "$T/apps3"'
check "chép lỗi: bản cũ 0.6.0 còn nguyên" '[ "$(ver "$T/apps3")" = 0.6.0 ]'
check "chép lỗi: không còn thư mục tạm" 'no_stage_left "$T/apps3"'
chmod 600 "$T/dmg3/$APP/Contents/MacOS/khong-doc-duoc"

# 4) Bản thứ hai ở thư mục còn lại → vào "Thùng rác" (khôi phục được), không xoá hẳn
mkdir -p "$T/apps4" "$T/other4"; make_app "$T/other4" 0.5.0
check "bản thứ hai: thoát 0" 'run_install "$T/dmg1" "$T/apps4" "$T/other4"'
check "bản thứ hai: được báo" 'grep -q "Còn một bản Font Atlas khác" "$T/log"'
check "bản thứ hai: đã rời thư mục cũ" '[ ! -e "$T/other4/$APP" ]'
check "bản thứ hai: nằm trong Thùng rác" 'ls "$T/trash" | grep -q "Font Atlas 0.5.0"'

# 5) Tiến trình MCP của bản cũ đang chạy → cài được, có nhắc mở lại app AI
mkdir -p "$T/apps5"; make_app "$T/apps5" 0.6.0
"$T/apps5/$APP/Contents/MacOS/app" --mcp & PIDS+=($!); disown; sleep 0.3
check "MCP cũ: thoát 0" 'run_install "$T/dmg1" "$T/apps5"'
check "MCP cũ: nhắc mở lại app AI" 'grep -q "mở lại app AI" "$T/log"'
check "MCP cũ: đúng bản 0.6.1" '[ "$(ver "$T/apps5")" = 0.6.1 ]'

# 6) Cửa sổ app chính (không --mcp) đang chạy từ đích → dừng, không thay
mkdir -p "$T/apps6"; make_app "$T/apps6" 0.6.0
"$T/apps6/$APP/Contents/MacOS/app" & PIDS+=($!); disown; sleep 0.3
check "app đang chạy: thoát khác 0" '! run_install "$T/dmg1" "$T/apps6"'
check "app đang chạy: bản cũ giữ nguyên" '[ "$(ver "$T/apps6")" = 0.6.0 ]'

# 7) Hạ phiên bản được cảnh báo
mkdir -p "$T/apps7"; make_app "$T/apps7" 0.10.0
check "hạ phiên bản: thoát 0 (FA_YES)" 'run_install "$T/dmg1" "$T/apps7"'
check "hạ phiên bản: có cảnh báo" 'grep -q "hạ phiên bản" "$T/log"'

echo "──"
if [ "$FAILS" = 0 ]; then echo "PASS test_install"; else echo "FAIL test_install: $FAILS lỗi"; cat "$T/log"; exit 1; fi
