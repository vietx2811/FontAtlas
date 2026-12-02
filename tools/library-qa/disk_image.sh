#!/usr/bin/env bash
# Ảnh đĩa nhỏ (< 1 GB trống) cho ca LB-7: tạo + gắn đúng MỘT ảnh trong thư mục tạm của lượt, không hiện trên Finder (-nobrowse).
# Chỉ tháo đúng thiết bị do chính lệnh `attach` này gắn (ghi trong <work>/dev); không đụng ổ khác.
#   disk_image.sh attach <work> [size_mb=64]   → in mount point (<work>/mnt); ghi <work>/dev
#   disk_image.sh detach <work>                → tháo thiết bị trong <work>/dev (nếu có) rồi xoá file dev
set -euo pipefail
cmd="${1:-}"; W="${2:-}"; [ -n "$cmd" ] && [ -d "$W" ] || { sed -n 2,6p "$0"; exit 2; }
case "$cmd" in
  attach)
    mb="${3:-64}"; [ ! -e "$W/dev" ] || { echo "đã gắn (còn $W/dev)" >&2; exit 1; }
    mkdir -p "$W/mnt"
    hdiutil create -size "${mb}m" -fs APFS -volname FALBDISK -type SPARSE "$W/falb.sparseimage" >/dev/null 2>&1
    dev="$(hdiutil attach -nobrowse -noverify -mountpoint "$W/mnt" "$W/falb.sparseimage" 2>/dev/null | awk '$1 ~ /^\/dev\/disk/ {print $1; exit}')"
    [ -n "$dev" ] || { echo "không gắn được ảnh đĩa" >&2; exit 1; }
    echo "$dev" > "$W/dev"; echo "$W/mnt" ;;
  detach)
    [ -f "$W/dev" ] || { echo "không có $W/dev: không gắn gì"; exit 0; }
    hdiutil detach "$(cat "$W/dev")" >/dev/null 2>&1 || hdiutil detach -force "$(cat "$W/dev")" >/dev/null
    rm -f "$W/dev" ;;
  *) exit 2 ;;
esac
