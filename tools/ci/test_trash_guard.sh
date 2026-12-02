#!/usr/bin/env bash
# Thử chốt Thùng rác (tools/ci/lib_trash_guard.sh) trên một thư mục giả (TRASH_GUARD_DIR), không đụng ~/.Trash thật.
#   bash tools/ci/test_trash_guard.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
fail=0; check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT
export TRASH_GUARD_DIR="$T/Trash"; mkdir "$TRASH_GUARD_DIR"; touch "$TRASH_GUARD_DIR/co-san.ttf"
source tools/ci/lib_trash_guard.sh
run() { ( fail=0; trash_guard_begin; "$@"; trash_guard_end; exit $fail ) 2>&1; }
out="$(run true)"; check "không đổi gì → đạt" "$?" 0
out="$(run touch "$TRASH_GUARD_DIR/moi.ttf")"; rc=$?; check "có mục mới → đỏ" "$rc" 1; check "  nêu tên mục mới" "$(grep -c 'moi.ttf' <<<"$out")" 1
check "  mục có sẵn không bị tính" "$(grep -c 'co-san.ttf' <<<"$out")" 0
out="$(run rm "$TRASH_GUARD_DIR/co-san.ttf")"; check "mục bị lấy đi (người dùng dọn) không phải lỗi" "$?" 0
TRASH_GUARD_DIR="$T/khong-co"; out="$(run true)"; check "không có thư mục Thùng rác → bỏ qua, đạt" "$?" 0
mkdir -p "$TRASH_GUARD_DIR"; out="$(run mkdir "$TRASH_GUARD_DIR/thu-muc")"; check "thư mục mới cũng bị bắt" "$?" 1
exit $fail
