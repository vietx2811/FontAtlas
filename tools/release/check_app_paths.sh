#!/usr/bin/env bash
# Kiểm bản build không mang đường dẫn máy build (tên người dùng, thư mục repo) trong bất kỳ file nào.
#   bash tools/release/check_app_paths.sh <Font Atlas.app | thư mục | file>
# Cấm: mọi "/Users/<tên>/" ngoài dạng giả (/Users/u, /Users/alice…), $HOME, $CARGO_HOME và gốc repo của máy đang chạy.
# Thoát 1 nếu còn; chỉ in số lượng và vài mẫu đã che tên người dùng.
set -uo pipefail
T="${1:?thiếu đường dẫn cần kiểm}"
[ -e "$T" ] || { echo "không thấy: $T"; exit 2; }
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
tmp="$(mktemp)"; trap 'rm -f "$tmp"' EXIT
find "$T" -type f -print0 | xargs -0 strings -a - 2>/dev/null > "$tmp"
pats="$(mktemp)"; trap 'rm -f "$tmp" "$pats"' EXIT
{
  printf '%s\n' "$HOME/" "$ROOT/" "${CARGO_HOME:-$HOME/.cargo}/"
  printf '%s\n' "${FONTATLAS_EXTRA_PATHS:-}"
} | grep -v '^/*$' > "$pats"
hits="$( { grep -F -f "$pats" "$tmp"; grep -E '/Users/[^/ ]+/(\.cargo|\.rustup|Library|Documents|Desktop|Downloads)/' "$tmp"; } | sort -u)"
if [ -z "$hits" ]; then echo "OK: không có đường dẫn máy build trong $(basename "$T")"; exit 0; fi
echo "CÒN đường dẫn máy build: $(printf '%s\n' "$hits" | wc -l | tr -d ' ') chuỗi khác nhau. Vài mẫu:"
printf '%s\n' "$hits" | sed -E 's#/Users/[^/ ]+#/Users/<tên>#g' | cut -c1-160 | head -8 | sed 's/^/  /'
exit 1
