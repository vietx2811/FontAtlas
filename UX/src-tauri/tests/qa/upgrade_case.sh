# Ca upgrade + rollback; được `source` bởi update_e2e.sh (dùng QA, APPS, UX, HERE, PORT, PUB, check, ui_check, launch_phase, stop_apps).
SEED_N="${FONTATLAS_QA_SEED_FACES:-5000}"
user_version() { sqlite3 "file:$1?mode=ro" 'pragma user_version'; }
migrations_in_source() { python3 -I -c 'import re,sys; s=open(sys.argv[1]).read(); print(len([x for x in re.search(sys.argv[2]+r": &\[&str\] = &\[(.*?)\];", s, re.S).group(1).split(",") if x.strip()]))' "$UX/src-tauri/crates/fontatlas-store/src/schema.rs" "$1"; }
integrity() { [ "$(sqlite3 "file:$1?mode=ro" 'pragma integrity_check')" = ok ]; }
faces_of() { sqlite3 "file:$1?mode=ro" 'select count(*) from faces'; }

# Nguồn của một bản build thử: chép từ git rồi thay engine bật font bằng FakeEngine. Không thay được thì DỪNG.
prepare_source() { # <ref> <thư mục>
  mkdir -p "$2"; git -C "$ROOT" archive "$1" | tar -x -C "$2"
  local f="$2/UX/src-tauri/src/services/activation.rs"
  sed -i '' 's/ActivationService::new(fontatlas_activate::platform_engine())/ActivationService::new(Box::new(fontatlas_activate::FakeEngine::new()))/' "$f"
  grep -q 'FakeEngine::new()' "$f" && ! grep -q 'platform_engine()' "$f" || { echo "không thay được engine bật font ở $1: dừng"; exit 1; }
  ( cd "$2/UX" && npm ci >/dev/null )
}

phase_with() { # <tên> <script> <dữ liệu> <app> <số giây tối đa>
  local m="$1" data="$3" i p0; p0="$(python3 -I -c 'import time; print(int(time.time()*1000))')"
  sed -e "s#__SEED_DIR__#$QA/userfonts#g" -e "s/__SEED_N__/$SEED_N/g" -e "s/__LIB_MIN__/${LIB_MIN:-$SEED_N}/g" "$2" > "$QA/flow-$m.js"
  echo "== pha $m"
  FONTATLAS_DATA_DIR="$data" FONTATLAS_QA_SCRIPT="$QA/flow-$m.js" FONTATLAS_UPDATE_URL="http://127.0.0.1:$PORT/none/latest.json" FONTATLAS_UPDATE_PUBKEY="$PUB" "$4/Contents/MacOS/app" > "$QA/app-$m.log" 2>&1 &
  for i in $(seq 1 $(($5 / 2))); do sleep 2; [ -n "$(sqlite3 "file:$data/user.db?mode=ro" "select 1 from settings where key >= 'ui.qa.u$p0' and json_extract(value,'\$.step')='done-$m' limit 1" 2>/dev/null)" ] && break; done
  sqlite3 "file:$data/user.db?mode=ro" "select value from settings where key >= 'ui.qa.u$p0' and key like 'ui.qa.u%' order by key" | python3 -I "$HERE/report.py" | sed "s/^/[$m] /" || FAILS=$((FAILS + 1))
  check "$m: kịch bản chạy tới cuối" '[ -n "$(sqlite3 "file:$data/user.db?mode=ro" "select 1 from settings where key >= '"'"'ui.qa.u$p0'"'"' and value like '"'"'%done-$m%'"'"' limit 1" 2>/dev/null)" ]'
  stop_apps; sleep 1
}

new_app() { local d="$APPS/$1"; mkdir -p "$d"; ditto "$QA/old/Font Atlas.app" "$d/Font Atlas.app"; codesign --force --deep --sign - --preserve-metadata=entitlements "$d/Font Atlas.app" 2>/dev/null; }

scenario_upgrade() {
  local data="$QA/data-up" app="$APPS/up/Font Atlas.app" lib f n0 ENVPHASE=0
  mkdir -p "$data" "$QA/userfonts"; new_app up
  for f in roboto open_sans playfair_display libre_baskerville source_code_pro bebas_neue; do cp "$UX/src-tauri/crates/fontatlas-core/tests/fixtures/$f.ttf" "$QA/userfonts/"; done
  python3 -I "$HERE/upgrade_data.py" fonts "$UX/src-tauri/crates/fontatlas-core/tests/fixtures/bebas_neue.ttf" "$QA/userfonts/bulk" "$SEED_N"
  phase_with seed "$HERE/upgrade_seed.js" "$data" "$app" 3600
  lib="$data/library.db"
  sqlite3 "file:$data/user.db?mode=ro" ".backup '$QA/before-user.db'"
  n0="$(faces_of "$lib")"
  check "upgrade: thư viện cũ có ≥ $SEED_N face ($n0)" '[ "$n0" -ge "$SEED_N" ]'
  check "upgrade: seed có Pairing và font đang bật (giả)" '[ "$(sqlite3 "$QA/before-user.db" "select (select count(*) from cases) > 0 and (select count(*) from combo_slots) > 0 and (select count(*) from activation_reasons) > 0")" = 1 ]'
  check "upgrade: bản cũ là user 26 / library 8" '[ "$(user_version "$data/user.db")" = 26 ] && [ "$(user_version "$lib")" = 8 ]'
  launch_phase ui "$data" "$app" good
  ui_check "upgrade: bundle đã là bản $NEW" '[ "$(version_of "$app")" = "$NEW" ]'
  stop_apps; sleep 1
  ui_check "upgrade: user.db lên $(migrations_in_source USER_MIGRATIONS)" '[ "$(user_version "$data/user.db")" = "$(migrations_in_source USER_MIGRATIONS)" ]'
  ui_check "upgrade: library.db lên $(migrations_in_source LIBRARY_MIGRATIONS)" '[ "$(user_version "$lib")" = "$(migrations_in_source LIBRARY_MIGRATIONS)" ]'
  check "upgrade: mọi bảng người dùng và cài đặt y nguyên" 'python3 -I "$HERE/upgrade_data.py" compare "$QA/before-user.db" "$data/user.db"'
  check "upgrade: số face không đổi ($n0)" '[ "$(faces_of "$lib")" = "$n0" ]'
  check "upgrade: cả hai DB qua integrity_check" 'integrity "$data/user.db" && integrity "$lib"'
  # --- quay lại bản cũ. Chạy tại chỗ (đường dẫn Thư viện gắn với thư mục dữ liệu); giữ bản sau nâng cấp để làm ca thứ hai.
  ditto "$data" "$QA/data-upgraded"
  rollback user-only "$data"
  stop_apps; rm -rf "$data"; ditto "$QA/data-upgraded" "$data"
  rollback user-only-rescan "$data"
  stop_apps; rm -rf "$data"; ditto "$QA/data-upgraded" "$data"
  rollback user-and-library "$data"
}

# user-only: chỉ khôi phục user.db với "quét lại khi mở" TẮT (như seed) — library.db bị dựng lại rỗng; -rescan: cùng thế nhưng cài đặt mặc định (BẬT).
rollback() { # <user-only|user-only-rescan|user-and-library> <dữ liệu>
  local kind="$1" data="$2" u l
  u="$(ls "$data"/Backups/user.v26.*.db 2>/dev/null | head -1)"; l="$(ls "$data"/Backups/library.v8.*.db 2>/dev/null | head -1)"
  check "rollback $kind: có bản sao lưu trước migration" '[ -n "$u" ] && [ -n "$l" ]'
  [ -n "$u" ] || return 0
  rm -f "$data/user.db-wal" "$data/user.db-shm"; cp "$u" "$data/user.db"
  [ "$kind" != user-only-rescan ] || sqlite3 "$data/user.db" "delete from settings where key = (select key from settings where lower(replace(key, '_', '')) like '%rescanonlaunch' limit 1)"
  if [ "$kind" = user-and-library ]; then rm -f "$data/library.db-wal" "$data/library.db-shm"; cp "$l" "$data/library.db"; fi
  new_app "rb-$kind"
  echo "== rollback $kind: library.db đang ở $(user_version "$data/library.db")"
  # user-only*: KHÔNG theo hướng dẫn (chỉ khôi phục user.db) nên 0.9.3 dựng lại library.db; chỉ đòi điều hướng dẫn hứa
  local LIB_MIN="$SEED_N" loose=""
  [ "$kind" = user-and-library ] || loose=--rebuilt
  [ "$kind" != user-only ] || LIB_MIN=0
  phase_with rollback "$HERE/upgrade_rollback.js" "$data" "$APPS/rb-$kind/Font Atlas.app" 900
  check "rollback $kind: user.db vẫn là 26" '[ "$(user_version "$data/user.db")" = 26 ]'
  local ref="$QA/before-user.db"
  if [ "$kind" = user-only-rescan ]; then ref="$QA/before-rescan.db"; rm -f "$ref"; sqlite3 "file:$QA/before-user.db?mode=ro" ".backup '$ref'"; sqlite3 "$ref" "delete from settings where lower(replace(key, '_', '')) like '%rescanonlaunch'"; fi
  check "rollback $kind: dữ liệu người dùng như trước nâng cấp" 'python3 -I "$HERE/upgrade_data.py" compare "$ref" "$data/user.db" $loose'
  grep -i -E "newer|schema|panic|error" "$QA/app-rollback.log" | head -8 | sed "s/^/INFO  [$kind] /"
}
