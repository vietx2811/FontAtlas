#!/usr/bin/env bash
# Đăng gf-catalog.json.gz vào release cố định `gf-catalog` (tạo nếu chưa có, KHÔNG phải Latest) rồi kiểm asset trên release có đúng kích thước.
#   GH_TOKEN=… bash publish.sh <đường dẫn tới gf-catalog.json.gz>        (FONTATLAS_GH đổi lệnh gh: chỉ cho test)
set -euo pipefail
F="${1:?cần file gf-catalog.json.gz}"; GH="${FONTATLAS_GH:-gh}"; TAG=gf-catalog; NAME=gf-catalog.json.gz
[ -s "$F" ] || { echo "không có file $F"; exit 2; }
[ "$(basename "$F")" = "$NAME" ] || { echo "tên asset phải là $NAME (app tải đúng tên này)"; exit 2; }
R="${GF_REPO:-vietx2811/FontAtlas-releases}"   # repo công khai mà app tải về; repo mã nguồn là private
if ! "$GH" release view "$TAG" --repo "$R" >/dev/null 2>&1; then
  echo "chưa có release $TAG ở $R: tạo (không đặt Latest)"
  "$GH" release create "$TAG" --repo "$R" --title "Google Fonts catalogue" --latest=false \
    --notes "Google Fonts catalogue used by Font Atlas. Asset: $NAME. This is not an app release."
fi
"$GH" release upload "$TAG" "$F" --clobber --repo "$R"
size="$(wc -c < "$F" | tr -d ' ')"
remote="$("$GH" release view "$TAG" --json assets --repo "$R" | python3 -c "import sys,json;print(next((a['size'] for a in json.load(sys.stdin).get('assets',[]) if a['name']=='$NAME'),''))")"
[ "$remote" = "$size" ] || { echo "asset trên release có kích thước '$remote', file local $size"; exit 1; }
echo "đã đăng $NAME ($size byte) lên release $TAG của $R"
