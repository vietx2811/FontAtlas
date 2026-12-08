#!/usr/bin/env bash
# Build bản phát hành (.app) đúng cách: kiểm giấy phép và phiên bản trước, kiểm kết quả sau.
#   bash tools/release/build_release.sh            # kiểm giấy phép, build, kiểm kết quả; in đường dẫn .app
# Script này không mở app (dữ liệu thật của người dùng; xem make_dmg.sh để đóng DMG).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
bash tools/release/third_party_notices.sh --check
bash tools/release/bump_version.sh --check
bash tools/release/check_updater_pubkey.sh   # đỏ khi chưa có khoá công khai: bản phát hành sẽ không tự cập nhật được
. tools/release/remap_env.sh
fa_remap_env "$ROOT"   # binary phát hành không mang tên người dùng/thư mục máy build
( cd UX && npm ci && cargo tauri build --bundles app )
APP="${CARGO_TARGET_DIR:-$ROOT/UX/src-tauri/target}/release/bundle/macos/Font Atlas.app"
[ -d "$APP" ] || { echo "không thấy $APP sau khi build"; exit 1; }
[ -s "$APP/Contents/Resources/THIRD-PARTY-NOTICES.txt" ] || { echo "app thiếu Contents/Resources/THIRD-PARTY-NOTICES.txt"; exit 1; }
bash tools/release/check_app_paths.sh "$APP"
echo "OK: $APP (có THIRD-PARTY-NOTICES.txt)"
