#!/bin/bash
# Kiểm make_dmg.sh bằng app giả: app trong DMG phải được ký ad-hoc cả bundle (kéo-thả vào Applications
# không qua script cài vẫn có chữ ký hợp lệ). Mount chỉ đọc, không mở app.
# Chạy: bash tools/release/test_make_dmg.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/fa-dmg-test.XXXXXX")"
MNT=""
finish() { [ -n "$MNT" ] && hdiutil detach -quiet "$MNT" >/dev/null 2>&1; rm -rf "$T"; }
trap finish EXIT
APP="Font Atlas.app"
FAILS=0
check() { if eval "$2"; then printf 'ok    %s\n' "$1"; else printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); fi; }

# Bản build chưa ký bundle, như đầu ra của cargo tauri build.
SRC="$T/build/$APP"
mkdir -p "$SRC/Contents/MacOS" "$SRC/Contents/Resources"
cat > "$SRC/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.vietx.fontatlas.dmgtest</string>
<key>CFBundleExecutable</key><string>app</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.0.0-dmgtest.$$</string>
</dict></plist>
EOF
printf '#!/bin/bash\nexit 0\n' > "$SRC/Contents/MacOS/app"
chmod 755 "$SRC/Contents/MacOS/app"
echo notices > "$SRC/Contents/Resources/THIRD-PARTY-NOTICES.txt"

check "đóng DMG: thoát 0" 'bash "$HERE/make_dmg.sh" "$SRC" "$T/out.dmg" > "$T/log" 2>&1'
MNT="$(hdiutil attach "$T/out.dmg" -readonly -nobrowse -noautoopen 2>/dev/null | awk -F'\t' '/\/Volumes\//{print $NF}' | tail -1)"
check "DMG mount được" '[ -n "$MNT" ]'
check "app trong DMG: chữ ký cả bundle hợp lệ" 'codesign --verify --deep --strict "$MNT/$APP" 2>/dev/null'
# Không nối ống vào grep -q: grep thoát sớm làm codesign nhận SIGPIPE, pipefail báo đỏ ngẫu nhiên.
SIG="$(codesign -dv "$MNT/$APP" 2>&1 || true)"
check "app trong DMG: định danh ký = bundle id" 'grep -qx "Identifier=com.vietx.fontatlas.dmgtest" <<<"$SIG"'
check "có lối tắt Applications và script cài" '[ -L "$MNT/Applications" ] && [ -x "$MNT/Cài Font Atlas.command" ]'
check "app nguồn không bị ký đè" '[ ! -e "$SRC/Contents/_CodeSignature" ]'

echo "──"
if [ "$FAILS" = 0 ]; then echo "PASS test_make_dmg"; else echo "FAIL test_make_dmg: $FAILS lỗi"; cat "$T/log"; exit 1; fi
