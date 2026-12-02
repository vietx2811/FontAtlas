#!/usr/bin/env bash
# Chuẩn bị checkout THƯA của google/fonts (đã `git clone --filter=blob:none --no-checkout`) để chạy gf-catalog.
#   bash prepare_checkout.sh <thư mục clone> [<gf-catalog.json.gz hiện tại>]
# - Không có catalogue cũ (hoặc commit cũ không còn trong clone): chế độ `full`: METADATA.pb + font + giấy phép của mọi họ.
# - Có catalogue cũ CÓ blob id cho mọi file (bin gf-catalog ghi khi chạy với --previous): chế độ `incremental`: METADATA.pb + giấy phép của mọi họ (để biết họ nào còn/mất, và bin tìm thấy licenseFile) và font + giấy phép CHỈ của các họ đổi giữa
#   repoCommit cũ và HEAD (git diff, chỉ cần tree, không tải blob). Họ không đổi không bị tải font về.
# FORCE_FULL=1: luôn làm đủ (vd gf-catalog chưa hỗ trợ --previous, hoặc workflow_dispatch force_full).
# In `mode=<full|incremental>` và `changed=<số họ đổi còn tồn tại>` (và ghi vào $GITHUB_OUTPUT nếu có). Chỉ đọc từ remote (fetch blob), không ghi gì ra ngoài thư mục clone.
set -euo pipefail
R="${1:?cần thư mục clone}"; PREV="${2:-}"
[ -f "$PREV" ] && PREV="$(cd "$(dirname "$PREV")" && pwd)/$(basename "$PREV")"   # đường dẫn tương đối tính từ nơi gọi, không phải từ thư mục clone
cd "$R"
LICS="ofl apache ufl"
files_for() { # files_for <thư mục họ hoặc *>: các mẫu sparse cho font + giấy phép
  local d="$1" e; for e in '*.ttf' '*.otf' OFL.txt LICENSE.txt UFL.txt; do echo "/$d/$e"; done
}
mode=full; changed=0; patterns="$(mktemp)"; trap 'rm -f "$patterns"' EXIT
prev_commit=""
if [ -n "$PREV" ] && [ -f "$PREV" ]; then
  prev_commit="$(python3 - "$PREV" <<'PY' 2>/dev/null || true
import gzip, json, re, sys
c = json.loads(gzip.decompress(open(sys.argv[1], "rb").read()))
v = str(c.get("repoCommit", ""))
# Tăng dần cần blob id của MỌI file trong catalogue cũ (bin dùng chúng để tái dùng mục cũ); thiếu thì làm đủ.
entries = [e for f in c.get("families", []) for e in f.get("files", []) + ([f["licenseFile"]] if f.get("licenseFile") else [])]
ok = bool(entries) and all(e.get("blob_id") or e.get("blobId") for e in entries)
print(v if re.match(r"^[0-9a-f]{40}$", v) and ok else "")
PY
)"
fi
head_commit="$(git rev-parse HEAD)"
if [ "${FORCE_FULL:-}" != 1 ] && [ -n "$prev_commit" ] && git cat-file -e "$prev_commit^{commit}" 2>/dev/null; then
  dirs="$(git diff --name-only --no-renames "$prev_commit" "$head_commit" -- $LICS | awk -F/ 'NF>=3 {print $1"/"$2}' | sort -u)"
  if [ -n "$dirs" ] && grep -q -v -E '^(ofl|apache|ufl)/[A-Za-z0-9._-]+$' <<<"$dirs"; then mode=full     # tên thư mục lạ: không đoán, làm đủ
  else
    mode=incremental
    # METADATA.pb + giấy phép (vài KB/họ) của MỌI họ: bin tìm licenseFile bằng cách xem file có trên đĩa không; thiếu thì họ không đổi mất licenseFile.
    for l in $LICS; do echo "/$l/*/METADATA.pb"; for e in OFL.txt LICENSE.txt UFL.txt; do echo "/$l/*/$e"; done; done > "$patterns"
    while IFS= read -r d; do [ -n "$d" ] || continue; git cat-file -e "$head_commit:$d" 2>/dev/null || continue; changed=$((changed+1));   # họ đã bị xoá khỏi repo: không cần tải gì
      echo "/$d/METADATA.pb"; files_for "$d"; done <<<"$dirs" >> "$patterns"
  fi
fi
if [ "$mode" = full ]; then
  : > "$patterns"; for l in $LICS; do echo "/$l/*/METADATA.pb" >> "$patterns"; files_for "$l/*" >> "$patterns"; done
fi
git sparse-checkout init --no-cone >/dev/null 2>&1
git sparse-checkout set --no-cone --stdin < "$patterns" >/dev/null 2>&1
git checkout -q "$head_commit" 2>/dev/null || git checkout -q --detach "$head_commit"
echo "mode=$mode"; echo "changed=$changed"; echo "head=$head_commit"
[ -n "${GITHUB_OUTPUT:-}" ] && { echo "mode=$mode"; echo "changed=$changed"; echo "head=$head_commit"; } >> "$GITHUB_OUTPUT"
exit 0
