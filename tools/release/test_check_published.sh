#!/bin/bash
# Kiểm check_published.sh bằng máy chủ HTTP giả (127.0.0.1, dựng trong thư mục tạm, dừng bằng PID của chính nó). Không ra mạng thật.
# Chạy: bash tools/release/test_check_published.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/fa-pubchk-test.XXXXXX")"
PID=""; trap '[ -z "$PID" ] || kill "$PID" 2>/dev/null; rm -rf "$T"' EXIT
FAILS=0
check() { if eval "$2"; then printf 'ok    %s\n' "$1"; else printf 'FAIL  %s\n' "$1"; sed 's/^/        | /' "$T/log" 2>/dev/null | head -12; FAILS=$((FAILS + 1)); fi; }
PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')"
export FONTATLAS_GH_BASE="http://127.0.0.1:$PORT"
R1="vietx2811/FontAtlas-releases"; R2="vietx2811/FontAtlas"; V="9.8.7"; N="FontAtlas_${V}_aarch64.app.tar.gz"
printf 'package-bytes' > "$T/pkg"; printf 'dmg-bytes' > "$T/FontAtlas-$V.dmg"; SIG="c2lnbmF0dXJl"
# mk <repo> <version> <url-repo> <sig> <pkg-file>
mk() {
  local d="$T/www/$1/releases"; rm -rf "$d"; mkdir -p "$d/latest/download" "$d/download/v$V"
  cp "$5" "$d/download/v$V/$N"; printf '%s' "$4" > "$d/download/v$V/$N.sig"; cp "$T/FontAtlas-$V.dmg" "$d/download/v$V/"
  printf '{"version":"%s","notes":"n","pub_date":"2026-12-12T00:00:00Z","platforms":{"darwin-aarch64":{"signature":"%s","url":"%s/%s/releases/download/v%s/%s"}}}' "$2" "$4" "$FONTATLAS_GH_BASE" "$3" "$V" "$N" > "$d/latest/download/latest.json"
}
good() { mk "$R1" "$V" "$R1" "$SIG" "$T/pkg"; mk "$R2" "$V" "$R2" "$SIG" "$T/pkg"; }
good
python3 -m http.server "$PORT" --bind 127.0.0.1 -d "$T/www" >/dev/null 2>&1 & PID=$!
for _ in $(seq 1 50); do curl -fsS -o /dev/null "$FONTATLAS_GH_BASE/$R1/releases/latest/download/latest.json" 2>/dev/null && break; sleep 0.1; done
run() { bash "$HERE/check_published.sh" "$@" > "$T/log" 2>&1; }

good
check "hai repo khớp: PASS" 'run "$V" && grep -q "PASS check_published" "$T/log"'
check "khớp cả gói và DMG cục bộ" 'run "$V" --pkg "$T/pkg" --dmg "$T/FontAtlas-$V.dmg"'
check "thiếu/sai tham số: thoát 2" '! run && ! run "abc" && [ "$(bash "$HERE/check_published.sh" 1.2.3 --x >/dev/null 2>&1; echo $?)" = 2 ]'
printf 'other' > "$T/other"
check "gói cục bộ khác bản đã đăng: đỏ" '! run "$V" --pkg "$T/other" && grep -q "lệch bản cục bộ" "$T/log"'
good; mk "$R2" "9.8.6" "$R2" "$SIG" "$T/pkg"
check "version lệch (repo 2 còn bản cũ): đỏ" '! run "$V" && grep -q "version" "$T/log" && grep -q "FAIL check_published" "$T/log"'
good; mk "$R2" "$V" "$R1" "$SIG" "$T/pkg"
check "url repo 2 trỏ sang repo 1: đỏ" '! run "$V" && grep -q "trỏ sai repo" "$T/log"'
good; mk "$R2" "$V" "$R2" "$SIG" "$T/other"
check "gói hai repo khác nhau (SHA-256): đỏ" '! run "$V" && grep -q "SHA-256 gói lệch giữa" "$T/log"'
good; mk "$R2" "$V" "$R2" "ZGlmZmVyZW50" "$T/pkg"
check "chữ ký hai repo khác nhau: đỏ" '! run "$V" && grep -q "chữ ký lệch giữa" "$T/log"'
good; printf 'not-the-sig' > "$T/www/$R2/releases/download/v$V/$N.sig"
check ".sig khác signature trong latest.json: đỏ" '! run "$V" && grep -q "file .sig khác" "$T/log"'
good; rm "$T/www/$R2/releases/latest/download/latest.json"
check "repo 2 chưa có latest.json: đỏ" '! run "$V" && grep -q "tải được" "$T/log"'
good; rm "$T/www/$R2/releases/download/v$V/FontAtlas-$V.dmg"
check "DMG thiếu ở repo 2: đỏ" '! run "$V" --dmg "$T/FontAtlas-$V.dmg" && grep -q "không tải được DMG" "$T/log"'
good
check "chỉ một repo: đỏ (không so chéo được)" '! FONTATLAS_UPDATE_REPOS="$R1" run "$V" && grep -q "ít nhất hai repo" "$T/log"'
echo "──"
if [ "$FAILS" = 0 ]; then echo "PASS test_check_published"; else echo "FAIL test_check_published: $FAILS lỗi"; cat "$T/log"; exit 1; fi
