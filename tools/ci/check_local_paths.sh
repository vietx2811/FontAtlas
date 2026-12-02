#!/usr/bin/env bash
# Chặn đường dẫn/địa chỉ riêng của máy chủ máy rò vào repo công khai (tài liệu, mã, test).
#   bash tools/ci/check_local_paths.sh [<rev>]     # kiểm CẢ CÂY của <rev> (mặc định HEAD); in từng chỗ vi phạm, thoát 1 nếu có
# Cấm (mẫu chung, nằm trong repo): /Users/vietx…, /Volumes/VXData…, file:///Users/…. Dùng dạng chung: <repo>/…, <ref-dir>/…, <external-disk>.
# Mẫu RIÊNG TƯ (email, tên…) KHÔNG nằm trong repo: đọc thêm từ file ngoài repo, mỗi dòng một biểu thức ERE (dòng trống và # bị bỏ):
#   $FONTATLAS_PRIVATE_PATTERNS, mặc định ~/.fontatlas-ci/private-patterns. Không có file thì bỏ qua (CI GitHub chỉ dùng mẫu chung).
# Dữ liệu giả rõ ràng (/Users/u, /Users/alice…) không bị bắt. Không có cách bỏ qua bằng biến môi trường; cần ngoại lệ thật thì sửa mẫu ở đây và giải thích trong commit.
set -uo pipefail
rev="${1:-HEAD}"
PAT='/Users/[Vv]iet|/Volumes/VXData|file:///Users/'
PF="${FONTATLAS_PRIVATE_PATTERNS:-$HOME/.fontatlas-ci/private-patterns}"
[ -f "$PF" ] && { extra="$(grep -vE '^[[:space:]]*(#|$)' "$PF" | paste -sd'|' -)"; [ -z "$extra" ] || PAT="$PAT|$extra"; }
# Hai file này chứa chính mẫu cấm (để kiểm hoặc nêu quy tắc).
out="$(git grep -nIE "$PAT" "$rev" -- . ':(exclude)tools/ci/check_local_paths.sh' ':(exclude)tools/ci/test_local_paths.sh' 2>/dev/null | sed "s#^$rev:##")"
if [ -n "$out" ]; then
  echo "ĐƯỜNG DẪN MÁY THẬT trong repo công khai (dùng dạng chung <repo>/…, <ref-dir>/…, <external-disk>):"
  printf '%s\n' "$out" | cut -c1-200 | sed 's/^/  /'
  exit 1
fi
exit 0
