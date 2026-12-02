#!/usr/bin/env bash
# Chốt "không file nào vào Thùng rác THẬT trong test" (~/.Trash của người chạy). Dùng: `source tools/ci/lib_trash_guard.sh` ở đầu test rồi
# `trash_guard_begin`; cuối test gọi `trash_guard_end` (đặt fail=1 và in tên mục lạ nếu Thùng rác có thêm mục). Không bao giờ xoá/di chuyển gì trong Thùng rác.
# TRASH_GUARD_DIR đổi thư mục được canh (cho test của chính chốt này); không có thư mục thì bỏ qua.
_tg_dir() { echo "${TRASH_GUARD_DIR:-$HOME/.Trash}"; }
_tg_list() { local d; d="$(_tg_dir)"; [ -d "$d" ] && ls -A "$d" 2>/dev/null | sort || true; }
trash_guard_begin() { _TG_SNAP="$(mktemp)"; _tg_list > "$_TG_SNAP"; }
trash_guard_end() { # in "FAIL …" và đặt fail=1 nếu có mục mới
  local now new; now="$(mktemp)"; _tg_list > "$now"; new="$(comm -13 "$_TG_SNAP" "$now")"; rm -f "$_TG_SNAP" "$now"
  if [ -n "$new" ]; then echo "FAIL có file mới trong Thùng rác thật ($(_tg_dir)):"; echo "$new" | sed 's/^/     /'; fail=1; else echo "ok   không file nào vào Thùng rác thật"; fi
}
