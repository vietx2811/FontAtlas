#!/usr/bin/env bash
# usage: assert_dev_bundle.sh <đường dẫn .app>. Đỏ nếu bundle không mang identifier dev: chạy nó là ghi vào WebKit/Logs của bản cài.
set -euo pipefail
id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$1/Contents/Info.plist" 2>/dev/null || true)"
case "$id" in
  *.dev) echo "bundle identifier: $id" ;;
  *) echo "từ chối chạy '$1': identifier '${id:-không đọc được}' không phải bản dev (build lại: cargo tauri build --debug --bundles app --config src-tauri/tauri.dev.conf.json)" >&2; exit 1 ;;
esac
