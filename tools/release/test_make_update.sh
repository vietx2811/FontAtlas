#!/bin/bash
# Kiểm make_update.sh bằng app giả và khoá ký DÙNG MỘT LẦN sinh trong thư mục tạm (bị xoá cùng thư mục; không in khoá).
# Chạy: bash tools/release/test_make_update.sh   (cần cargo-tauri)
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/fa-upd-test.XXXXXX")"; trap 'rm -rf "$T"' EXIT
FAILS=0
check() { if eval "$2"; then printf 'ok    %s\n' "$1"; else printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); fi; }
unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PATH TAURI_SIGNING_PRIVATE_KEY_PASSWORD TAURI_PRIVATE_KEY TAURI_PRIVATE_KEY_PATH TAURI_PRIVATE_KEY_PASSWORD FONTATLAS_UPDATE_BASE_URL FONTATLAS_UPDATE_PUBKEY
PW="throwaway-$$-$RANDOM"
cargo tauri signer generate --ci -p "$PW" -w "$T/k1" >/dev/null 2>&1 && cargo tauri signer generate --ci -p "$PW" -w "$T/k2" >/dev/null 2>&1 || { echo "FAIL không sinh được khoá thử"; exit 1; }

SRC="$T/build/Font Atlas.app"; mkdir -p "$SRC/Contents/MacOS" "$SRC/Contents/Resources"
cat > "$SRC/Contents/Info.plist" <<EOP
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.vietx.fontatlas.updtest</string>
<key>CFBundleExecutable</key><string>app</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>9.8.7</string>
</dict></plist>
EOP
printf '#!/bin/bash\nexit 0\n' > "$SRC/Contents/MacOS/app"; chmod 755 "$SRC/Contents/MacOS/app"
echo notices > "$SRC/Contents/Resources/THIRD-PARTY-NOTICES.txt"
printf 'Ghi chú "VI"\nEN notes\n' > "$T/notes.md"
export FONTATLAS_UPDATE_PUBKEY="$(cat "$T/k1.pub")"
run() { bash "$HERE/make_update.sh" "$SRC" "$1" "$T/notes.md" > "$T/log" 2>&1; }

check "không có khoá: dừng, không ghi gì" '! run "$T/o0" && [ ! -e "$T/o0/latest.json" ] && grep -q TAURI_SIGNING_PRIVATE_KEY "$T/log"'
export TAURI_SIGNING_PRIVATE_KEY_PATH="$T/k1"
check "thiếu mật khẩu khoá: dừng, nói rõ" '! run "$T/o0" && grep -q TAURI_SIGNING_PRIVATE_KEY_PASSWORD "$T/log"'
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$PW"
check "ký bằng file khoá: thoát 0" 'run "$T/o1"'
A="$T/o1/FontAtlas_9.8.7_aarch64.app.tar.gz"
check "có gói, chữ ký và hai latest.json (mỗi repo một file, không có latest.json ở gốc)" '[ -s "$A" ] && [ -s "$A.sig" ] && [ -s "$T/o1/feeds/FontAtlas-releases/latest.json" ] && [ -s "$T/o1/feeds/FontAtlas/latest.json" ] && [ ! -e "$T/o1/latest.json" ]'
check "latest.json mỗi repo đúng trường, url về release của chính repo, cùng chữ ký" 'python3 - "$T/o1" "$A.sig" <<"EOP"
import json,sys
sigs=set()
for repo in ("FontAtlas-releases","FontAtlas"):
    j=json.load(open(f"{sys.argv[1]}/feeds/{repo}/latest.json")); p=j["platforms"]["darwin-aarch64"]
    assert j["version"]=="9.8.7" and j["notes"]=="Ghi chú \"VI\"\nEN notes\n" and j["pub_date"].endswith("Z")
    assert p["signature"]==open(sys.argv[2]).read().strip()
    assert p["url"]==f"https://github.com/vietx2811/{repo}/releases/download/v9.8.7/FontAtlas_9.8.7_aarch64.app.tar.gz", p["url"]
    sigs.add(p["signature"])
assert len(sigs)==1
EOP'
mkdir "$T/x" && tar -xzf "$A" -C "$T/x"
check "gói giải nén ra Font Atlas.app ký hợp lệ, không có ._" 'codesign --verify --deep --strict "$T/x/Font Atlas.app" 2>/dev/null && [ -z "$(find "$T/x" -name "._*")" ]'
check "app nguồn không bị ký đè" '[ ! -e "$SRC/Contents/_CodeSignature" ]'
check "log không chứa khoá riêng" '! grep -qF "$(cat "$T/k1")" "$T/log"'
unset TAURI_SIGNING_PRIVATE_KEY_PATH
export TAURI_SIGNING_PRIVATE_KEY="$(cat "$T/k1")" FONTATLAS_UPDATE_BASE_URL="http://127.0.0.1:8123/"
check "ký bằng khoá trong biến + feed cục bộ" 'run "$T/o2" && grep -q "\"url\": \"http://127.0.0.1:8123/FontAtlas_9.8.7" "$T/o2/latest.json" && ! grep -qF "$TAURI_SIGNING_PRIVATE_KEY" "$T/log"'
export TAURI_SIGNING_PRIVATE_KEY="$(cat "$T/k2")"
check "khoá không khớp pubkey của app: dừng, không để lại latest.json" '! run "$T/o3" && [ ! -e "$T/o3/latest.json" ] && grep -q "không khớp" "$T/log"'
export TAURI_SIGNING_PRIVATE_KEY="$(cat "$T/k1")" FONTATLAS_UPDATE_PUBKEY=""
if bash "$HERE/check_updater_pubkey.sh" >/dev/null 2>&1; then echo "skip  pubkey rỗng (tauri.conf.json đã có khoá)"
else check "không có pubkey: dừng" '! run "$T/o4" && [ ! -e "$T/o4/latest.json" ] && grep -q "pubkey" "$T/log"'; fi
echo "──"
if [ "$FAILS" = 0 ]; then echo "PASS test_make_update"; else echo "FAIL test_make_update: $FAILS lỗi"; cat "$T/log"; exit 1; fi
