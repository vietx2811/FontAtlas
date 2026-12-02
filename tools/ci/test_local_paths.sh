#!/usr/bin/env bash
# Thử chốt đường dẫn máy thật (tools/ci/check_local_paths.sh) trên một repo git tạm.
#   bash tools/ci/test_local_paths.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
S="$PWD/tools/ci/check_local_paths.sh"; fail=0
export FONTATLAS_PRIVATE_PATTERNS=/nonexistent   # mặc định không có mẫu riêng tư
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT
git init -q "$T/r" && cd "$T/r" && git config user.email t@t && git config user.name t
mkdir -p docs tools/ci; echo "xem <repo>/src và /Users/u/x, /Users/alice/y" > docs/a.md; git add -A; git commit -qm a
bash "$S" HEAD >/dev/null; check "sạch (dạng chung + dữ liệu giả) → 0" "$?" 0
for bad in '/Users/vietx/App' '/Users/Viet/x' '/Volumes/VXData/Fonts' 'file:///Users/z/a'; do
  printf 'dòng %s cuối\n' "$bad" > docs/b.md; git add -A; git commit -qm b
  out="$(bash "$S" HEAD)"; rc=$?
  case "$bad" in 'file:///Users/z/a') want=1 ;; *) want=1 ;; esac
  check "bắt '$bad'" "$rc" "$want"; check "  nêu docs/b.md" "$(grep -c 'docs/b.md:1' <<<"$out")" 1
done
# mẫu riêng tư từ file ngoài repo (ở đây một chuỗi giả)
printf 'có zzz-bi-mat-zzz ở đây\n' > docs/b.md; git add -A; git commit -qm p
bash "$S" HEAD >/dev/null; check "không có file mẫu riêng tư → không bắt chuỗi riêng" "$?" 0
printf '# ghi chú\n\nzzz-bi-mat-zzz\n' > "$T/pp"; FONTATLAS_PRIVATE_PATTERNS="$T/pp" bash "$S" HEAD >/dev/null; check "có file mẫu riêng tư → bắt" "$?" 1
git rm -q docs/b.md; git commit -qm c; bash "$S" HEAD >/dev/null; check "sửa xong → 0" "$?" 0
printf 'x /Users/vietx/y\n' > tools/ci/check_local_paths.sh; git add -A; git commit -qm d; bash "$S" HEAD >/dev/null; check "chính file chốt được miễn" "$?" 0
printf 'ảnh\0 /Users/vietx/y\n' > docs/bin.dat; git add -A; git commit -qm e; bash "$S" HEAD >/dev/null; check "file nhị phân bị bỏ qua" "$?" 0
bash "$S" HEAD~1 >/dev/null; check "kiểm theo rev chỉ định" "$?" 0
exit $fail
