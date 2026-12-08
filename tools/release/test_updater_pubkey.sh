#!/bin/bash
# Kiểm check_updater_pubkey.sh: bản phát hành phải đỏ khi tauri.conf.json chưa có khoá công khai hợp lệ.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/fa-pub.XXXXXX")"; trap 'rm -rf "$T"' EXIT
FAILS=0
check() { if eval "$2"; then printf 'ok    %s\n' "$1"; else printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); fi; }
conf() { printf '%s' "$1" > "$T/c.json"; bash "$HERE/check_updater_pubkey.sh" "$T/c.json" > "$T/log" 2>&1; }
# Khoá công khai mẫu (khoá giả toàn số 0, đúng định dạng minisign).
GOOD="$(python3 -c 'import base64; print(base64.b64encode(("untrusted comment: minisign public key\n"+base64.b64encode(b"Ed"+bytes(40)).decode()+"\n").encode()).decode())')"
check "không có plugins.updater: đỏ" '! conf "{}"'
check "pubkey rỗng: đỏ, nói rõ" '! conf "{\"plugins\":{\"updater\":{\"pubkey\":\"\"}}}" && grep -q pubkey "$T/log"'
check "pubkey không đúng định dạng: đỏ" '! conf "{\"plugins\":{\"updater\":{\"pubkey\":\"abc\"}}}"'
check "pubkey hợp lệ: xanh" 'conf "{\"plugins\":{\"updater\":{\"pubkey\":\"$GOOD\"}}}"'
echo "──"
if [ "$FAILS" = 0 ]; then echo "PASS test_updater_pubkey"; else echo "FAIL test_updater_pubkey: $FAILS lỗi"; cat "$T/log"; exit 1; fi
