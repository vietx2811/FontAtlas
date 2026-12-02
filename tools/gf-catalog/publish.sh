#!/usr/bin/env bash
# Đăng gf-catalog.json.gz vào release cố định `gf-catalog` (tạo nếu chưa có, KHÔNG phải Latest) rồi kiểm asset trên release có đúng kích thước.
#   GH_TOKEN=… bash publish.sh <đường dẫn tới gf-catalog.json.gz>        (FONTATLAS_GH đổi lệnh gh: chỉ cho test)
set -euo pipefail
F="${1:?cần file gf-catalog.json.gz}"; GH="${FONTATLAS_GH:-gh}"; TAG=gf-catalog; NAME=gf-catalog.json.gz
[ -s "$F" ] || { echo "không có file $F"; exit 2; }
[ "$(basename "$F")" = "$NAME" ] || { echo "tên asset phải là $NAME (app tải đúng tên này)"; exit 2; }
if ! "$GH" release view "$TAG" >/dev/null 2>&1; then
  echo "chưa có release $TAG: tạo (không đặt Latest)"
  tgt=(); [ -n "${GITHUB_SHA:-}" ] && tgt=(--target "$GITHUB_SHA")
  "$GH" release create "$TAG" ${tgt[@]+"${tgt[@]}"} --title "Google Fonts catalogue" --latest=false \
    --notes "Danh mục Google Fonts do workflow gf-catalog cập nhật mỗi ngày. Asset: $NAME. Không phải bản phát hành của app."
fi
"$GH" release upload "$TAG" "$F" --clobber
size="$(wc -c < "$F" | tr -d ' ')"
remote="$("$GH" release view "$TAG" --json assets | python3 -c "import sys,json;print(next((a['size'] for a in json.load(sys.stdin).get('assets',[]) if a['name']=='$NAME'),''))")"
[ "$remote" = "$size" ] || { echo "asset trên release có kích thước '$remote', file local $size"; exit 1; }
echo "đã đăng $NAME ($size byte) lên release $TAG"
