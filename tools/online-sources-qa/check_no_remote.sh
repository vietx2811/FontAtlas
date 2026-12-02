#!/usr/bin/env bash
# Kiểm một tiến trình (PID của CHÍNH MÌNH) không có kết nối mạng ra ngoài loopback: dùng trong GUI QA để chắc app chỉ nói chuyện với mock.
#   bash check_no_remote.sh <pid>            hoặc   bash check_no_remote.sh --lsof-file <file>   (test)
# In các kết nối ngoài 127.0.0.1/::1/localhost; thoát 1 nếu có.
set -uo pipefail
if [ "${1:-}" = "--lsof-file" ]; then out="$(cat "$2")"; else
  [ -n "${1:-}" ] && kill -0 "$1" 2>/dev/null || { echo "cần PID đang chạy"; exit 2; }
  out="$(lsof -nP -a -p "$1" -i 2>/dev/null)"
fi
bad="$(grep -E 'ESTABLISHED|SYN_SENT|CLOSE_WAIT|TIME_WAIT|->' <<<"$out" | awk '{for(i=1;i<=NF;i++) if ($i ~ /->/) print $i}' | sed 's/.*->//' | grep -v -E '^(127\.0\.0\.1|\[::1\]|localhost):' || true)"
if [ -n "$bad" ]; then echo "kết nối ra ngoài:"; echo "$bad" | sort -u; exit 1; fi
echo "không có kết nối ra ngoài loopback"
