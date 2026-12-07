#!/usr/bin/env bash
# Bản debug/QA không được dùng identifier của bản cài: chung identifier là chung ~/Library/WebKit/<id> (LocalStorage: theme, fa.*)
# và ~/Library/Logs/<id>. Kiểm cấu hình, mọi lệnh build/dev trong repo, và chốt chặn assert_dev_bundle.sh. Không build, không mở app.
set -euo pipefail
cd "$(dirname "$0")/../.."
fails=0
ok()  { echo "ok   $1"; }
bad() { echo "FAIL $1"; fails=$((fails+1)); }
id_of() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("identifier",""))' "$1" 2>/dev/null || true; }

REL="$(id_of UX/src-tauri/tauri.conf.json)"
[ "$REL" = com.vietx.fontatlas ] && ok "release giữ identifier $REL" || bad "identifier release đổi: $REL"
DEV="$(id_of UX/src-tauri/tauri.dev.conf.json)"
[ "$DEV" = "$REL.dev" ] && ok "tauri.dev.conf.json = $DEV" || bad "tauri.dev.conf.json phải có identifier $REL.dev (đang: '$DEV')"

# Mọi lệnh build debug / dev phải mang --config trên cùng dòng.
missing="$(git grep -n -E '^[^#]*(cargo tauri (build --debug|dev)|"cargo tauri dev)' -- tools UX/package.json UX/src-tauri/tests ':!tools/ci/test_dev_identifier.sh' \
  | grep -v -E -e '--config' -e 'echo ' || true)"
[ -z "$missing" ] && ok "mọi lệnh debug/dev có --config" || { bad "lệnh debug/dev thiếu --config:"; echo "$missing" | sed 's/^/       /'; }
if git grep -q -E 'tauri\.dev\.conf|fontatlas\.dev' -- tools/release; then bad "script release không được dùng identifier dev"; else ok "script release không đụng identifier dev"; fi

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mk() { mkdir -p "$T/$1/Contents"; printf '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>%s</string></dict></plist>' "$2" > "$T/$1/Contents/Info.plist"; }
mk rel.app "$REL"; mk dev.app "$REL.dev"; mkdir -p "$T/none.app"
G=tools/ci/assert_dev_bundle.sh
bash $G "$T/dev.app" >/dev/null 2>&1 && ok "chốt chặn nhận bundle .dev" || bad "chốt chặn phải nhận bundle .dev"
for a in rel.app none.app; do bash $G "$T/$a" >/dev/null 2>&1 && bad "chốt chặn phải từ chối $a" || ok "chốt chặn từ chối $a"; done
for f in UX/src-tauri/tests/qa/run.sh UX/src-tauri/tests/smoke.sh; do grep -q 'assert_dev_bundle\.sh' $f && ok "$f gọi chốt chặn" || bad "$f chưa gọi chốt chặn"; done

[ $fails = 0 ] || { echo "$fails lỗi"; exit 1; }
