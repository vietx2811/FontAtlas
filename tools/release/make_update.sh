#!/usr/bin/env bash
# Gói bản cập nhật cho tauri-plugin-updater: <out>/FontAtlas_<ver>_aarch64.app.tar.gz, .sig và latest.json.
#
#   bash tools/release/make_update.sh <Font Atlas.app> <thư mục ra> <file ghi chú phát hành>
#
# Khoá ký do chủ dự án cấp LÚC PHÁT HÀNH qua biến môi trường, không lưu và không in:
#   TAURI_SIGNING_PRIVATE_KEY (nội dung khoá) hoặc TAURI_SIGNING_PRIVATE_KEY_PATH (file khoá), và TAURI_SIGNING_PRIVATE_KEY_PASSWORD (bắt buộc).
# Khoá truyền cho `cargo tauri signer sign` qua môi trường, không qua tham số (tránh lộ ở `ps`).
# FONTATLAS_UPDATE_BASE_URL: nơi đặt file gói (mặc định release v<ver> của FontAtlas-releases; feed cục bộ khi QA).
# FONTATLAS_UPDATE_PUBKEY: khoá công khai để đối chiếu (mặc định plugins.updater.pubkey trong tauri.conf.json).
# Script không đăng gì lên mạng và không mở app.
set -euo pipefail
APP="${1:?thiếu đường dẫn Font Atlas.app}"
OUT="${2:?thiếu thư mục ra}"
NOTES="${3:?thiếu file ghi chú phát hành}"
HERE="$(cd "$(dirname "$0")" && pwd)"
[ -d "$APP" ] || { echo "không thấy app: $APP"; exit 1; }
[ -s "$APP/Contents/Resources/THIRD-PARTY-NOTICES.txt" ] || { echo "app thiếu Contents/Resources/THIRD-PARTY-NOTICES.txt"; exit 1; }
[ -s "$NOTES" ] || { echo "không thấy ghi chú phát hành: $NOTES"; exit 1; }
if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ] && [ -z "${TAURI_SIGNING_PRIVATE_KEY_PATH:-}" ]; then
  echo "thiếu khoá ký: đặt TAURI_SIGNING_PRIVATE_KEY hoặc TAURI_SIGNING_PRIVATE_KEY_PATH (chủ dự án cấp lúc phát hành)"; exit 1
fi
# tauri-cli 2.9 không ký được bằng khoá không mật khẩu ("Wrong password"): đòi mật khẩu ngay từ đầu.
[ -n "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" ] || { echo "thiếu TAURI_SIGNING_PRIVATE_KEY_PASSWORD (khoá ký phải có mật khẩu)"; exit 1; }
VER="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")"
BASE="${FONTATLAS_UPDATE_BASE_URL:-https://github.com/vietx2811/FontAtlas-releases/releases/download/v$VER}"
PUB="${FONTATLAS_UPDATE_PUBKEY:-$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("plugins",{}).get("updater",{}).get("pubkey",""))' "$HERE/../../UX/src-tauri/tauri.conf.json")}"
NAME="FontAtlas_${VER}_aarch64.app.tar.gz"

STAGE="$(mktemp -d)"; trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/Font Atlas.app"
# Ký ad-hoc như make_dmg.sh: app cài từ gói cập nhật phải mang chữ ký bundle hợp lệ.
codesign --force --deep --sign - --preserve-metadata=entitlements "$STAGE/Font Atlas.app"
codesign --verify --deep --strict "$STAGE/Font Atlas.app" || { echo "chữ ký app không hợp lệ"; exit 1; }
COPYFILE_DISABLE=1 tar -czf "$STAGE/$NAME" -C "$STAGE" "Font Atlas.app"

(
  [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ] || export TAURI_PRIVATE_KEY="$TAURI_SIGNING_PRIVATE_KEY"
  [ -z "${TAURI_SIGNING_PRIVATE_KEY_PATH:-}" ] || export TAURI_PRIVATE_KEY_PATH="$TAURI_SIGNING_PRIVATE_KEY_PATH"
  export TAURI_PRIVATE_KEY_PASSWORD="$TAURI_SIGNING_PRIVATE_KEY_PASSWORD"
  unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PATH TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  # Bỏ đầu ra của signer: không in gì liên quan tới khoá vào log phát hành.
  cargo tauri signer sign "$STAGE/$NAME" >/dev/null 2>&1 </dev/null
) || { echo "ký gói thất bại (kiểm khoá và mật khẩu)"; exit 1; }
[ -s "$STAGE/$NAME.sig" ] || { echo "không có file chữ ký sau khi ký"; exit 1; }

python3 - "$STAGE" "$NAME" "$VER" "${BASE%/}" "$NOTES" "$PUB" <<'PY'
import base64, datetime, json, sys
stage, name, ver, base, notes, pub = sys.argv[1:]
sig = open(f"{stage}/{name}.sig").read().strip()

def key_id(b64_file):  # file minisign mã hoá base64: dòng 2 = base64(thuật toán 2 byte + key id 8 byte + …)
    return base64.b64decode(base64.b64decode(b64_file).decode().splitlines()[1])[2:10]

if not pub:
    sys.exit("pubkey của updater đang rỗng (tauri.conf.json plugins.updater.pubkey): app sẽ không nhận bản cập nhật")
if key_id(pub) != key_id(sig):
    sys.exit("khoá ký không khớp pubkey của app: bản cập nhật sẽ bị app từ chối")
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
feed = {"version": ver, "notes": open(notes, encoding="utf-8").read(), "pub_date": now,
        "platforms": {"darwin-aarch64": {"signature": sig, "url": f"{base}/{name}"}}}
with open(f"{stage}/latest.json", "w", encoding="utf-8") as f:
    json.dump(feed, f, ensure_ascii=False, indent=2)
PY

mkdir -p "$OUT"
mv "$STAGE/$NAME" "$STAGE/$NAME.sig" "$STAGE/latest.json" "$OUT/"
echo "đã tạo trong $OUT: $NAME, $NAME.sig, latest.json (Font Atlas $VER)"
shasum -a 256 "$OUT/$NAME" | cut -d' ' -f1 | sed 's/^/SHA-256 gói: /'
