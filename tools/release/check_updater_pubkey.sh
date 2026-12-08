#!/usr/bin/env bash
# Đỏ khi bản phát hành chưa có khoá công khai của updater (pubkey rỗng = app tắt tự cập nhật).
#   bash tools/release/check_updater_pubkey.sh [tauri.conf.json]
set -euo pipefail
CONF="${1:-$(cd "$(dirname "$0")/../.." && pwd)/UX/src-tauri/tauri.conf.json}"
python3 - "$CONF" <<'PY'
import base64, json, sys
pub = json.load(open(sys.argv[1], encoding="utf-8")).get("plugins", {}).get("updater", {}).get("pubkey", "")
help_ = "chủ dự án tạo khoá (cargo tauri signer generate -w <file ngoài repo>) rồi dán nội dung .pub vào plugins.updater.pubkey"
if not pub:
    sys.exit(f"pubkey của updater đang rỗng: {help_}")
try:
    raw = base64.b64decode(base64.b64decode(pub, validate=True).decode().splitlines()[1], validate=True)
    assert len(raw) == 42 and raw[:2] == b"Ed"
except Exception:
    sys.exit(f"pubkey của updater không đúng định dạng minisign: {help_}")
print("OK: tauri.conf.json có pubkey của updater")
PY
