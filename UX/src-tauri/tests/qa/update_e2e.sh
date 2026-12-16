#!/usr/bin/env bash
# QA cập nhật đầu-cuối trên app native thật: CHỈ bản DEBUG (identifier .dev), dữ liệu tạm, feed cục bộ 127.0.0.1, khoá ký THỬ sinh trong thư mục tạm.
#   bash UX/src-tauri/tests/qa/update_e2e.sh
# Ba ca: (1) badsig: gói ký bằng khoá khác phải bị từ chối, app giữ nguyên; (2) busy: đang nhập tệp thì chặn cài, không sao lưu, không đổi app;
# (3) good: thấy bản mới → tải → kiểm chữ ký → sao lưu → cài → mở lại đúng bản mới (cả hai bản ký ad-hoc với dấu băm khác nhau).
# (4) failover / failover404: như good nhưng feed thứ nhất chết (cổng đóng) hoặc trả 404 → app lấy bản mới từ feed thứ hai (hai repo phát hành).
# App "đã cài" nằm trong thư mục mktemp riêng ở ~/Applications (không đụng /Applications, không đổi quyền TCC); ghi lại nếu có yêu cầu App Management.
# (upgrade) nâng cấp THẬT: bản cũ build từ tag FONTATLAS_QA_OLD_REF (mặc định v0.9.3), tạo dữ liệu người dùng, cập nhật qua giao diện lên bản đang làm,
#   rồi so dữ liệu trước/sau và số migration. Chạy riêng: FONTATLAS_QA_UPDATE_CASES=upgrade FONTATLAS_QA_NEW=1.0.0 FONTATLAS_QA_NEWER=1.0.1
# Không dùng khoá thật, không build/chạy bản release, không ra mạng ngoài. CARGO_TARGET_DIR tuỳ chọn.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
UX="$(cd "$HERE/../../.." && pwd)"
ROOT="$(cd "$UX/.." && pwd)"
# Đường cập nhật mặc định: bản đã phát hành mới nhất (0.9.3) → bản đang làm (0.9.4); feed "mới hơn" = 0.9.5. Phiên bản chỉ là nhãn (build đè bằng --config version).
OLD=${FONTATLAS_QA_OLD:-0.9.3} NEW=${FONTATLAS_QA_NEW:-0.9.4} NEWER=${FONTATLAS_QA_NEWER:-0.9.5}
# FONTATLAS_QA_ACTIVATE=1: app QA được tự đưa cửa sổ lên trước (chiếm focus; chỉ khi người đang dùng máy đồng ý). Mặc định không.
# Ca chạy (mặc định: luồng qua giao diện và hai ca endpoint dự phòng). Chạy đủ: FONTATLAS_QA_UPDATE_CASES='badsig busy good failover failover404 ui skip'
CASES="${FONTATLAS_QA_UPDATE_CASES:-ui skip failover failover404}"
unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PATH TAURI_SIGNING_PRIVATE_KEY_PASSWORD TAURI_PRIVATE_KEY TAURI_PRIVATE_KEY_PATH TAURI_PRIVATE_KEY_PASSWORD
if [ -f "$HOME/.fontatlas-ci/env" ]; then . "$HOME/.fontatlas-ci/env"; fi
[ -z "${FONTATLAS_QA_TMP:-}" ] || mkdir -p "$FONTATLAS_QA_TMP"
QA="$(mktemp -d "${FONTATLAS_QA_TMP:-${TMPDIR:-/tmp}}/upd.XXXXXX")"
QA="$(cd "$QA" && pwd -P)"
TARGET="${CARGO_TARGET_DIR:-$UX/src-tauri/target}"
export CARGO_TARGET_DIR="$TARGET"  # bản cũ build từ nguồn khác vẫn phải ra cùng chỗ
OLD_REF="${FONTATLAS_QA_OLD_REF:-v0.9.3}"
mkdir -p "$HOME/Applications"
APPS="$(mktemp -d "$HOME/Applications/QA-FontAtlas-XXXXXX")"; APPS="$(cd "$APPS" && pwd -P)"
BUILT="$TARGET/debug/bundle/macos/Font Atlas.app"
SERVER=""
# Chỉ dừng tiến trình có file chạy nằm trong thư mục tạm của chính lượt này (app mở lại mang PID khác).
stop_apps() { local p i; for p in $(pgrep -f "^$APPS/" || true); do kill "$p" 2>/dev/null || true; done; for i in $(seq 1 20); do pgrep -f "^$APPS/" >/dev/null || return 0; sleep 1; done; for p in $(pgrep -f "^$APPS/" || true); do kill -9 "$p" 2>/dev/null || true; done; sleep 1; }  # chờ app thật sự thoát: app còn sống thì lần mở kế chỉ đánh thức nó
LOCK="${FONTATLAS_QA_LOCK:-/tmp/fontatlas-native-qa.lock}"
finish() { stop_apps; [ -z "$SERVER" ] || kill "$SERVER" 2>/dev/null || true; rm -f "$QA"/key-*; rm -rf "$APPS"; [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$LOCK"; true; }
trap finish EXIT

build() { # <phiên bản> <nơi chép> [thư mục UX]
  ( cd "${3:-$UX}" && cargo tauri build --debug --bundles app --config src-tauri/tauri.dev.conf.json --config "{\"version\":\"$1\"}" ) > "$QA/build-$1.log" 2>&1 || { tail -20 "$QA/build-$1.log"; exit 1; }
  bash "$ROOT/tools/ci/assert_dev_bundle.sh" "$BUILT"
  mkdir -p "$(dirname "$2")"; ditto "$BUILT" "$2"
}
( cd "$UX" && [ -d node_modules ] || npm ci >/dev/null )
build "$NEW" "$QA/new/Font Atlas.app"
OLD_UX="$UX"
case " $CASES " in *" upgrade "*)
  [ "$CASES" = upgrade ] || { echo "ca upgrade chạy riêng (bản cũ build từ $OLD_REF)"; exit 1; }
  mkdir -p "$QA/oldsrc"; git -C "$ROOT" archive "$OLD_REF" | tar -x -C "$QA/oldsrc"; OLD_UX="$QA/oldsrc/UX"
  ( cd "$OLD_UX" && npm ci >/dev/null ) ;;
esac
build "$OLD" "$QA/old/Font Atlas.app" "$OLD_UX"

PW="qa-$$-$RANDOM$RANDOM"
for k in good other; do cargo tauri signer generate --ci -p "$PW" -w "$QA/key-$k" >/dev/null 2>&1 || { echo "không sinh được khoá thử"; exit 1; }; done
PUB="$(cat "$QA/key-good.pub")"
PORT="$(python3 -I -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')"
printf '## Tiếng Việt\n\n- QA-VI-MARK bản %s\n\n## English\n\n- QA-EN-MARK build %s\n' "$NEW" "$NEW" > "$QA/notes.md"
pack() { # <thư mục feed> <khoá>
  TAURI_SIGNING_PRIVATE_KEY_PATH="$QA/key-$2" TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$PW" FONTATLAS_UPDATE_PUBKEY="$(cat "$QA/key-$2.pub")" \
    FONTATLAS_UPDATE_BASE_URL="http://127.0.0.1:$PORT/$1" bash "$ROOT/tools/release/make_update.sh" "$QA/new/Font Atlas.app" "$QA/feed/$1" "$QA/notes.md"
}
pack good good; pack badsig other
# Feed "mới hơn": cùng gói, latest.json báo bản NEWER (chỉ để kiểm toast hiện lại sau Bỏ qua; không cài).
mkdir -p "$QA/feed/newer"; python3 -I -c "import json,sys; d=json.load(open(sys.argv[1])); d['version']=sys.argv[3]; json.dump(d,open(sys.argv[2],'w'))" "$QA/feed/good/latest.json" "$QA/feed/newer/latest.json" "$NEWER"
python3 -I -m http.server "$PORT" --bind 127.0.0.1 --directory "$QA/feed" > "$QA/http.log" 2>&1 &
SERVER=$!
# Cổng không ai lắng nghe (lấy sau khi máy chủ feed đã giữ PORT): endpoint "chết" cho ca failover.
DEADPORT="$(python3 -I -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')"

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
ENVS=0 ENVPHASE=0
# Hệ quả của thao tác trên giao diện: nếu pha đó không kết luận được (cửa sổ bị che/mất focus) thì báo ENV, không báo FAIL.
ui_check() {
  if eval "$2"; then printf 'OK    %s\n' "$1"
  elif [ "$ENVPHASE" = 1 ]; then printf 'ENV   %s (cửa sổ bị che/mất focus: không kết luận)\n' "$1"; ENVS=$((ENVS + 1))
  else printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); fi
}
# Kết luận cuối: lỗi thật = 1; chỉ có ENV = 3 (chưa kết luận, KHÔNG phải xanh); còn lại 0.
verdict() {
  if [ "$FAILS" != 0 ]; then echo "FAIL update_e2e: $FAILS lỗi"; exit 1; fi
  if [ "$ENVS" != 0 ]; then echo "ENV update_e2e: không kết luận ($ENVS mục) — chạy lại khi máy rảnh, cửa sổ app không bị che"; exit 3; fi
  echo "PASS update_e2e"
}
leftovers() { find "$1" -maxdepth 1 -name '.fontatlas-update-*' | wc -l | tr -d ' '; }

cdhash() { codesign -dvvv "$1" 2>&1 | sed -n 's/^CDHash=//p'; }
# Hai yêu cầu latest.json đầu tiên sau dòng $1 của log máy chủ feed: "<đường dẫn> <mã> " mỗi cái.
feed_order() { tail -n +$(($1 + 1)) "$QA/http.log" | awk '$6 == "\"GET" && $7 ~ /latest\.json$/ { print $7, $9 }' | head -2 | tr '\n' ' '; }
backups() { find "$1" -path '*Backups/*/kind' -type f -exec cat {} + 2>/dev/null; }
# Nhiều bản sao (APFS clone, không tốn chỗ) để lượt nhập còn đang chạy lúc thử cài.
mkdir -p "$QA/many"; for i in $(seq 1 ${FONTATLAS_QA_BUSY_FILES:-4000}); do cp -c "$UX/src-tauri/crates/fontatlas-core/tests/fixtures/bebas_neue.ttf" "$QA/many/f$i.ttf"; done

scenario() { # <good|badsig|busy|failover|failover404>
  local m="$1" dir="$APPS/$1" data="$QA/data-$1" app oldhash t0 flow="$1" feeds h0
  mkdir -p "$dir" "$data"; app="$dir/Font Atlas.app"; ditto "$QA/old/Font Atlas.app" "$app"
  codesign --force --deep --sign - --preserve-metadata=entitlements "$app" 2>/dev/null; oldhash="$(cdhash "$app")"; t0="$(date '+%Y-%m-%d %H:%M:%S')"
  local url="http://127.0.0.1:$PORT"
  case "$m" in
    busy) feeds="$url/good/latest.json" ;;
    failover) flow=good; feeds="http://127.0.0.1:$DEADPORT/latest.json $url/good/latest.json" ;;
    failover404) flow=good; feeds="$url/gone/latest.json $url/good/latest.json" ;;
    *) feeds="$url/$m/latest.json" ;;
  esac
  sed -e "s/__MODE__/$flow/g" -e "s/__OLD__/$OLD/g" -e "s/__NEW__/$NEW/g" -e "s#__MANY__#$QA/many#g" -e "s/__ACTIVATE__/${FONTATLAS_QA_ACTIVATE:-0}/g" "$HERE/update_flow.js" > "$QA/flow-$m.js"
  echo "== ca $m"
  h0="$(wc -l < "$QA/http.log" | tr -d ' ')"
  FONTATLAS_DATA_DIR="$data" FONTATLAS_QA_SCRIPT="$QA/flow-$m.js" FONTATLAS_UPDATE_URL="$feeds" \
    FONTATLAS_UPDATE_PUBKEY="$PUB" "$app/Contents/MacOS/app" > "$QA/app-$m.log" 2>&1 &
  for i in $(seq 1 150); do
    sleep 2
    [ -n "$(sqlite3 "file:$data/user.db?mode=ro" "select 1 from settings where key like 'ui.qa.%' and json_extract(value,'\$.step')='done' limit 1" 2>/dev/null)" ] && break
  done
  sqlite3 "file:$data/user.db?mode=ro" "select value from settings where key like 'ui.qa.%' order by key" | python3 -I "$HERE/report.py" || FAILS=$((FAILS + 1))
  case "$m" in
    failover) check "feed thứ nhất là cổng đóng (không ai lắng nghe)" '! curl -fsS --max-time 3 -o /dev/null "http://127.0.0.1:$DEADPORT/latest.json" 2>/dev/null' ;;
    failover404) check "feed thứ nhất được hỏi trước và trả 404, rồi mới sang feed thứ hai" '[ "$(feed_order "$h0")" = "/gone/latest.json 404 /good/latest.json 200 " ]' ;;
  esac
  if [ "$flow" = good ]; then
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

# --- 0.9.2: luồng QUA GIAO DIỆN. Một lần mở app = một "pha"; mỗi pha có dòng 'done-<mode>' riêng trong settings (dữ liệu dùng chung giữa các pha của ca skip).
launch_phase() { # <mode> <dữ liệu> <app> <thư mục feed> ; chờ dòng done-<mode>, in báo cáo của pha, rồi dừng app
  local m="$1" data="$2" app="$3" feed="$4" i p0; p0="$(python3 -I -c 'import time; print(int(time.time()*1000))')"
  sed -e "s/__MODE__/$m/g" -e "s/__OLD__/$OLD/g" -e "s/__NEW__/$NEW/g" -e "s/__NEWER__/$NEWER/g" -e "s#__MANY__#$QA/many#g" -e "s/__ACTIVATE__/${FONTATLAS_QA_ACTIVATE:-0}/g" "$HERE/update_flow.js" > "$QA/flow-$m.js"
  echo "== pha $m (feed $feed)"
  FONTATLAS_DATA_DIR="$data" FONTATLAS_QA_SCRIPT="$QA/flow-$m.js" FONTATLAS_UPDATE_URL="http://127.0.0.1:$PORT/$feed/latest.json" FONTATLAS_UPDATE_PUBKEY="$PUB" "$app/Contents/MacOS/app" > "$QA/app-$m.log" 2>&1 &
  for i in $(seq 1 180); do
    sleep 2
    [ -n "$(sqlite3 "file:$data/user.db?mode=ro" "select 1 from settings where key like 'ui.qa.%' and json_extract(value,'\$.step')='done-$m' limit 1" 2>/dev/null)" ] && break
  done
  local rc=0
  sqlite3 "file:$data/user.db?mode=ro" "select value from settings where key >= 'ui.qa.u$p0' and key like 'ui.qa.u%' order by key" | python3 -I "$HERE/report.py" | sed "s/^/[$m] /" || rc=${PIPESTATUS[1]}
  case "$rc" in 0) ;; 3) ENVPHASE=1; ENVS=$((ENVS + 1)) ;; *) FAILS=$((FAILS + 1)) ;; esac
  # đếm lỗi của chính pha (mọi dòng ok=0 của pha này; dòng pha trước đã được tính ở lượt trước)
}
scenario_ui() {
  local dir="$APPS/ui" data="$QA/data-ui" app oldhash; ENVPHASE=0
  mkdir -p "$dir" "$data"; app="$dir/Font Atlas.app"; ditto "$QA/old/Font Atlas.app" "$app"
  codesign --force --deep --sign - --preserve-metadata=entitlements "$app" 2>/dev/null; oldhash="$(cdhash "$app")"
  # pha 1: onboarding → toast → Xem → ghi chú vi/en → Cài đặt; app tự cài rồi MỞ LẠI (cùng đường dẫn) và chạy pha "relaunched" của cùng kịch bản
  launch_phase ui "$data" "$app" good
  ui_check "ui: bundle đã là bản $NEW" '[ "$(version_of "$app")" = "$NEW" ]'
  check "ui: bundle mới còn niêm phong hợp lệ" 'codesign --verify --deep --strict "$app" 2>/dev/null'
  for i in $(seq 1 30); do [ "$(leftovers "$dir")" = 0 ] && break; sleep 1; done
  ui_check "ui: bản cũ được dọn" '[ "$(leftovers "$dir")" = 0 ]'
  ui_check "ui: có gói sao lưu loại update" 'backups "$data" | grep -q update'
  ui_check "ui: gói tải từ feed cục bộ" 'grep -q "GET /good/FontAtlas_${NEW}_aarch64.app.tar.gz" "$QA/http.log"'
  ui_check "ui: bản mới khác bản cũ về chữ ký" '[ -n "$oldhash" ] && [ "$(cdhash "$app")" != "$oldhash" ]'
  stop_apps; sleep 1
}
scenario_skip() {
  local dir="$APPS/skip" data="$QA/data-skip" app http0; http0="$(wc -l < "$QA/http.log" | tr -d ' ')"  # tải gói ở ca khác (ui) không tính
  mkdir -p "$dir" "$data"; app="$dir/Font Atlas.app"; ditto "$QA/old/Font Atlas.app" "$app"
  codesign --force --deep --sign - --preserve-metadata=entitlements "$app" 2>/dev/null
  launch_phase skip1 "$data" "$app" good; stop_apps; sleep 2   # toast → Xem → Bỏ qua
  launch_phase skip2 "$data" "$app" good; stop_apps; sleep 2   # mở lại: không toast cho bản đã bỏ qua
  launch_phase skip3 "$data" "$app" newer; stop_apps; sleep 1  # feed bản mới hơn: toast hiện lại
  check "skip: bundle không đổi (không cài)" '[ "$(version_of "$app")" = "$OLD" ] && [ "$(leftovers "$dir")" = 0 ]'
  check "skip: không tải gói nào" '! tail -n +$((http0 + 1)) "$QA/http.log" | grep -q "FontAtlas_${NEW}_aarch64.app.tar.gz"'
}
# Dữ liệu người dùng (user.db) theo nội dung, không theo số hàng: phải y nguyên sau nâng cấp.
user_dump() {
  local db="file:$1/user.db?mode=ro" q
  for q in "select 'set',collection_id,name from collections order by 1,2" "select 'item',collection_id,hex(hash),face_index from collection_items order by 2,3,4" \
    "select 'tag',tag_id,name from tags order by 2" "select 'facetag',tag_id,hex(hash),face_index from face_tags order by 2,3,4" \
    "select 'fav',hex(hash),face_index from favorites order by 2,3" "select 'source',path from sources order by 2"; do sqlite3 "$db" "$q" || return 1; done
}
user_version() { sqlite3 "file:$1?mode=ro" 'pragma user_version'; }
migrations_in_source() { python3 -I -c 'import re,sys; s=open(sys.argv[1]).read(); print(len(re.search(sys.argv[2]+r": &\[&str\] = &\[(.*?)\];", s, re.S).group(1).split(",")))' "$UX/src-tauri/crates/fontatlas-store/src/schema.rs" "$1"; }
scenario_upgrade() {
  local dir="$APPS/up" data="$QA/data-up" seed="$QA/userfonts" app f lib ENVPHASE=0
  mkdir -p "$dir" "$data" "$seed"; app="$dir/Font Atlas.app"; ditto "$QA/old/Font Atlas.app" "$app"
  codesign --force --deep --sign - --preserve-metadata=entitlements "$app" 2>/dev/null
  for f in roboto open_sans playfair_display libre_baskerville source_code_pro bebas_neue; do cp "$UX/src-tauri/crates/fontatlas-core/tests/fixtures/$f.ttf" "$seed/"; done
  sed -e "s#__SEED_DIR__#$seed#g" -e "s/__SEED_N__/6/g" "$HERE/upgrade_seed.js" > "$QA/flow-seed.js"
  echo "== pha seed (bản $OLD từ $OLD_REF)"
  FONTATLAS_DATA_DIR="$data" FONTATLAS_QA_SCRIPT="$QA/flow-seed.js" FONTATLAS_UPDATE_URL="http://127.0.0.1:$PORT/none/latest.json" FONTATLAS_UPDATE_PUBKEY="$PUB" "$app/Contents/MacOS/app" > "$QA/app-seed.log" 2>&1 &
  for i in $(seq 1 120); do sleep 2; [ -n "$(sqlite3 "file:$data/user.db?mode=ro" "select 1 from settings where key like 'ui.qa.%' and json_extract(value,'\$.step')='done-seed' limit 1" 2>/dev/null)" ] && break; done
  sqlite3 "file:$data/user.db?mode=ro" "select value from settings where key like 'ui.qa.%' order by key" | python3 -I "$HERE/report.py" | sed 's/^/[seed] /' || FAILS=$((FAILS + 1))
  stop_apps; sleep 1
  user_dump "$data" > "$QA/before.txt" || FAILS=$((FAILS + 1))
  lib="$(find "$data" -name library.db | head -1)"
  check "upgrade: dữ liệu trước nâng cấp có đủ (3 set, 6 mục, 2 tag, 3 gắn tag, 2 yêu thích)" '[ "$(grep -c "^set|" "$QA/before.txt")" = 3 ] && [ "$(grep -c "^item|" "$QA/before.txt")" = 6 ] && [ "$(grep -c "^tag|" "$QA/before.txt")" = 2 ] && [ "$(grep -c "^facetag|" "$QA/before.txt")" = 3 ] && [ "$(grep -c "^fav|" "$QA/before.txt")" = 2 ]'
  check "upgrade: bản cũ là user 26 / library 8" '[ "$(user_version "$data/user.db")" = 26 ] && [ "$(user_version "$lib")" = 8 ]'
  launch_phase ui "$data" "$app" good
  ui_check "upgrade: bundle đã là bản $NEW" '[ "$(version_of "$app")" = "$NEW" ]'
  stop_apps; sleep 1
  user_dump "$data" > "$QA/after.txt" || FAILS=$((FAILS + 1))
  ui_check "upgrade: user.db lên $(migrations_in_source USER_MIGRATIONS)" '[ "$(user_version "$data/user.db")" = "$(migrations_in_source USER_MIGRATIONS)" ]'
  ui_check "upgrade: library.db lên $(migrations_in_source LIBRARY_MIGRATIONS)" '[ "$(user_version "$lib")" = "$(migrations_in_source LIBRARY_MIGRATIONS)" ]'
  check "upgrade: Set, tag, yêu thích, nguồn y nguyên" 'diff "$QA/before.txt" "$QA/after.txt"'
  check "upgrade: cả hai DB qua integrity_check" '[ "$(sqlite3 "file:$data/user.db?mode=ro" "pragma integrity_check")" = ok ] && [ "$(sqlite3 "file:$lib?mode=ro" "pragma integrity_check")" = ok ]'
}
for c in $CASES; do case "$c" in badsig|busy|good|failover|failover404) scenario "$c" ;; ui) scenario_ui ;; skip) scenario_skip ;; upgrade) scenario_upgrade ;; *) echo "ca không biết: $c"; FAILS=$((FAILS + 1)) ;; esac; done
echo "log và dữ liệu: $QA"
verdict
