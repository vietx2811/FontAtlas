#!/usr/bin/env bash
# QA cập nhật đầu-cuối trên app native thật: CHỈ bản DEBUG (identifier .dev), dữ liệu tạm, feed cục bộ 127.0.0.1, khoá ký THỬ sinh trong thư mục tạm.
#   bash UX/src-tauri/tests/qa/update_e2e.sh
# Ba ca: (1) badsig: gói ký bằng khoá khác phải bị từ chối, app giữ nguyên; (2) busy: đang nhập tệp thì chặn cài, không sao lưu, không đổi app;
# (3) good: thấy bản mới → tải → kiểm chữ ký → sao lưu → cài → mở lại đúng bản mới (cả hai bản ký ad-hoc với dấu băm khác nhau).
# App "đã cài" nằm trong thư mục mktemp riêng ở ~/Applications (không đụng /Applications, không đổi quyền TCC); ghi lại nếu có yêu cầu App Management.
# Không dùng khoá thật, không build/chạy bản release, không ra mạng ngoài. CARGO_TARGET_DIR tuỳ chọn.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
UX="$(cd "$HERE/../../.." && pwd)"
ROOT="$(cd "$UX/.." && pwd)"
OLD=0.9.0 NEW=0.9.1
unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PATH TAURI_SIGNING_PRIVATE_KEY_PASSWORD TAURI_PRIVATE_KEY TAURI_PRIVATE_KEY_PATH TAURI_PRIVATE_KEY_PASSWORD
if [ -f "$HOME/.fontatlas-ci/env" ]; then . "$HOME/.fontatlas-ci/env"; fi
[ -z "${FONTATLAS_QA_TMP:-}" ] || mkdir -p "$FONTATLAS_QA_TMP"
QA="$(mktemp -d "${FONTATLAS_QA_TMP:-${TMPDIR:-/tmp}}/upd.XXXXXX")"
QA="$(cd "$QA" && pwd -P)"
TARGET="${CARGO_TARGET_DIR:-$UX/src-tauri/target}"
mkdir -p "$HOME/Applications"
APPS="$(mktemp -d "$HOME/Applications/QA-FontAtlas-XXXXXX")"; APPS="$(cd "$APPS" && pwd -P)"
BUILT="$TARGET/debug/bundle/macos/Font Atlas.app"
SERVER=""
# Chỉ dừng tiến trình có file chạy nằm trong thư mục tạm của chính lượt này (app mở lại mang PID khác).
stop_apps() { local p; for p in $(pgrep -f "^$APPS/" || true); do kill "$p" 2>/dev/null || true; done; }
LOCK="${FONTATLAS_QA_LOCK:-/tmp/fontatlas-native-qa.lock}"
finish() { stop_apps; [ -z "$SERVER" ] || kill "$SERVER" 2>/dev/null || true; rm -f "$QA"/key-*; rm -rf "$APPS"; [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$LOCK"; true; }
trap finish EXIT

build() { # <phiên bản> <nơi chép>
  ( cd "$UX" && cargo tauri build --debug --bundles app --config src-tauri/tauri.dev.conf.json --config "{\"version\":\"$1\"}" ) > "$QA/build-$1.log" 2>&1 || { tail -20 "$QA/build-$1.log"; exit 1; }
  bash "$ROOT/tools/ci/assert_dev_bundle.sh" "$BUILT"
  mkdir -p "$(dirname "$2")"; ditto "$BUILT" "$2"
}
( cd "$UX" && [ -d node_modules ] || npm ci >/dev/null )
build "$NEW" "$QA/new/Font Atlas.app"
build "$OLD" "$QA/old/Font Atlas.app"

PW="qa-$$-$RANDOM$RANDOM"
for k in good other; do cargo tauri signer generate --ci -p "$PW" -w "$QA/key-$k" >/dev/null 2>&1 || { echo "không sinh được khoá thử"; exit 1; }; done
PUB="$(cat "$QA/key-good.pub")"
PORT="$(python3 -I -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')"
printf 'QA %s\n' "$NEW" > "$QA/notes.md"
pack() { # <thư mục feed> <khoá>
  TAURI_SIGNING_PRIVATE_KEY_PATH="$QA/key-$2" TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$PW" FONTATLAS_UPDATE_PUBKEY="$(cat "$QA/key-$2.pub")" \
    FONTATLAS_UPDATE_BASE_URL="http://127.0.0.1:$PORT/$1" bash "$ROOT/tools/release/make_update.sh" "$QA/new/Font Atlas.app" "$QA/feed/$1" "$QA/notes.md"
}
pack good good; pack badsig other
python3 -I -m http.server "$PORT" --bind 127.0.0.1 --directory "$QA/feed" > "$QA/http.log" 2>&1 &
SERVER=$!

# Chung khoá với run.sh: mỗi lúc chỉ một lượt QA native trên máy.
for i in $(seq 1 600); do
  if mkdir "$LOCK" 2>/dev/null; then echo $$ > "$LOCK/pid"; break; fi
  holder="$(cat "$LOCK/pid" 2>/dev/null || true)"; if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then rm -rf "$LOCK"; continue; fi
  sleep 3
done
[ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] || { echo "không lấy được khoá QA native"; exit 1; }

FAILS=0
check() { if eval "$2"; then printf 'OK    %s\n' "$1"; else printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); fi; }
version_of() { /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$1/Contents/Info.plist"; }
leftovers() { find "$1" -maxdepth 1 -name '.fontatlas-update-*' | wc -l | tr -d ' '; }

cdhash() { codesign -dvvv "$1" 2>&1 | sed -n 's/^CDHash=//p'; }
backups() { find "$1" -path '*Backups/*/kind' -type f -exec cat {} + 2>/dev/null; }
# Nhiều bản sao (APFS clone, không tốn chỗ) để lượt nhập còn đang chạy lúc thử cài.
mkdir -p "$QA/many"; for i in $(seq 1 ${FONTATLAS_QA_BUSY_FILES:-4000}); do cp -c "$UX/src-tauri/crates/fontatlas-core/tests/fixtures/bebas_neue.ttf" "$QA/many/f$i.ttf"; done

scenario() { # <good|badsig|busy>
  local m="$1" dir="$APPS/$1" data="$QA/data-$1" app oldhash t0
  mkdir -p "$dir" "$data"; app="$dir/Font Atlas.app"; ditto "$QA/old/Font Atlas.app" "$app"
  codesign --force --deep --sign - --preserve-metadata=entitlements "$app" 2>/dev/null; oldhash="$(cdhash "$app")"; t0="$(date '+%Y-%m-%d %H:%M:%S')"
  sed -e "s/__MODE__/$m/g" -e "s/__OLD__/$OLD/g" -e "s/__NEW__/$NEW/g" -e "s#__MANY__#$QA/many#g" "$HERE/update_flow.js" > "$QA/flow-$m.js"
  echo "== ca $m"
  local url_dir="$m"; [ "$m" != busy ] || url_dir=good
  FONTATLAS_DATA_DIR="$data" FONTATLAS_QA_SCRIPT="$QA/flow-$m.js" FONTATLAS_UPDATE_URL="http://127.0.0.1:$PORT/$url_dir/latest.json" \
    FONTATLAS_UPDATE_PUBKEY="$PUB" "$app/Contents/MacOS/app" > "$QA/app-$m.log" 2>&1 &
  for i in $(seq 1 150); do
    sleep 2
    [ -n "$(sqlite3 "file:$data/user.db?mode=ro" "select 1 from settings where key like 'ui.qa.%' and json_extract(value,'\$.step')='done' limit 1" 2>/dev/null)" ] && break
  done
  sqlite3 "file:$data/user.db?mode=ro" "select value from settings where key like 'ui.qa.%' order by key" | python3 -I "$HERE/report.py" || FAILS=$((FAILS + 1))
  if [ "$m" = good ]; then
    check "bundle đã là bản $NEW" '[ "$(version_of "$app")" = "$NEW" ]'
    check "bundle mới còn niêm phong hợp lệ" 'codesign --verify --deep --strict "$app" 2>/dev/null'
    for i in $(seq 1 30); do [ "$(leftovers "$dir")" = 0 ] && break; sleep 1; done
    check "bản cũ được dọn sau khi bản mới mở được" '[ "$(leftovers "$dir")" = 0 ]'
    check "có gói sao lưu loại \"update\" trong Backups/" 'backups "$data" | grep -q update'
    check "bản mới ký ad-hoc khác bản cũ, vẫn cài và mở được" '[ -n "$oldhash" ] && [ "$(cdhash "$app")" != "$oldhash" ] && sig="$(codesign -dv "$app" 2>&1)" && grep -q "Signature=adhoc" <<<"$sig"'
    check "gói đã được tải từ feed cục bộ" 'grep -q "GET /good/FontAtlas_${NEW}_aarch64.app.tar.gz" "$QA/http.log"'
    echo "INFO  App Management: $(log show --start "$t0" --style compact --predicate 'subsystem == "com.apple.TCC"' 2>/dev/null | grep -c 'SystemPolicyAppBundles') dòng log TCC nhắc kTCCServiceSystemPolicyAppBundles từ lúc bắt đầu ca (0 = không có yêu cầu)"
  elif [ "$m" = busy ]; then
    check "đang nhập tệp: bundle không đổi" '[ "$(version_of "$app")" = "$OLD" ] && [ "$(cdhash "$app")" = "$oldhash" ] && [ "$(leftovers "$dir")" = 0 ]'
    check "đang nhập tệp: chưa tạo gói sao lưu cập nhật" '! backups "$data" | grep -q update'
  else
    check "chữ ký sai: gói đã tải về (để chắc là bị từ chối vì chữ ký)" 'grep -q "GET /badsig/FontAtlas_${NEW}_aarch64.app.tar.gz" "$QA/http.log"'
    check "chữ ký sai: bundle không đổi" '[ "$(version_of "$app")" = "$OLD" ] && [ "$(cdhash "$app")" = "$oldhash" ]'
    check "chữ ký sai: không có thư mục cập nhật nào cạnh app" '[ "$(leftovers "$dir")" = 0 ]'
  fi
  stop_apps; sleep 1
}
scenario badsig
scenario busy
scenario good
echo "log và dữ liệu: $QA"
if [ "$FAILS" = 0 ]; then echo "PASS update_e2e"; else echo "FAIL update_e2e: $FAILS lỗi"; exit 1; fi
