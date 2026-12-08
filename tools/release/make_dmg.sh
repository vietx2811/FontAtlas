#!/usr/bin/env bash
# Đóng DMG phát hành gồm: Font Atlas.app (ký ad-hoc cả bundle), lối tắt Applications và script "Cài Font Atlas.command".
#
#   bash tools/release/make_dmg.sh <đường dẫn Font Atlas.app> <file .dmg đầu ra>
#
# App lấy từ bản build release (cargo tauri build) trong worktree CI. Script này không mở app.
set -euo pipefail
APP="${1:?thiếu đường dẫn Font Atlas.app}"
OUT="${2:?thiếu file .dmg đầu ra}"
HERE="$(cd "$(dirname "$0")" && pwd)"
CMD="$HERE/Cài Font Atlas.command"

[ -d "$APP" ] || { echo "không thấy app: $APP"; exit 1; }
[ -s "$APP/Contents/Resources/THIRD-PARTY-NOTICES.txt" ] || { echo "app thiếu Contents/Resources/THIRD-PARTY-NOTICES.txt (chạy tools/release/third_party_notices.sh, commit, build lại)"; exit 1; }
VER="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")"

STAGE="$(mktemp -d)"; trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/Font Atlas.app"
# Ký ad-hoc cả bundle trên bản chép: bản build chỉ có chữ ký của linker, kéo-thả vào Applications
# (không qua script cài) sẽ mang chữ ký không hợp lệ.
codesign --force --deep --sign - --preserve-metadata=entitlements "$STAGE/Font Atlas.app"
codesign --verify --deep --strict "$STAGE/Font Atlas.app" || { echo "chữ ký app không hợp lệ, không đóng DMG"; exit 1; }
ln -s /Applications "$STAGE/Applications"
cp "$CMD" "$STAGE/"
chmod 755 "$STAGE/Cài Font Atlas.command"

rm -f "$OUT"
hdiutil create -quiet -volname "Font Atlas $VER" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov "$OUT"
hdiutil verify -quiet "$OUT"
echo "đã tạo $OUT (Font Atlas $VER)"
