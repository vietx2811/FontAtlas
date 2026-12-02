#!/usr/bin/env bash
# Test cho disk_gc.sh: chỉ dùng thư mục tạm giả, không đụng gì ngoài đó.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
gc="$here/disk_gc.sh"
work="$(mktemp -d "${TMPDIR:-/tmp}/disk-gc-test.XXXXXX")"
fail=0
bgpid=""
cleanup() {
  [ -n "$bgpid" ] && kill "$bgpid" 2>/dev/null
  # chỉ xoá đúng thư mục tạm của chính test này
  case "$work" in */disk-gc-test.*) rm -rf -- "$work" ;; esac
}
trap cleanup EXIT

ok() { echo "ok   - $1"; }
bad() { echo "FAIL - $1"; fail=1; }
check() { # check "mô tả" lệnh...
  local d="$1"; shift
  if "$@"; then ok "$d"; else bad "$d"; fi
}

old_ts() { date -v-"$1"d +%Y%m%d%H%M 2>/dev/null || date -d "$1 days ago" +%Y%m%d%H%M; }
mk_inc() { # mk_inc target name age_days size_kb
  local d="$1/debug/incremental/$2"
  mkdir -p "$d"
  dd if=/dev/zero of="$d/blob" bs=1024 count="$4" 2>/dev/null
  touch -t "$(old_ts "$3")" "$d"
}

# --- 1. dry-run mặc định: không xoá gì ---
t1="$work/cargo-target-01"
mk_inc "$t1" old-a 30 10
mk_inc "$t1" new-b 1 10
out="$("$gc" "$t1")"
check "dry-run in SẼ XOÁ mục cũ" grep -q "SẼ XOÁ.*old-a" <<<"$out"
check "dry-run không đụng mục mới" bash -c "! grep -q 'new-b' <<<\"\$1\"" _ "$out"
check "dry-run không xoá gì" test -d "$t1/debug/incremental/old-a"

# --- 2. --apply xoá mục cũ hơn N ngày, giữ mục mới và thư mục gốc ---
"$gc" --apply "$t1" >/dev/null
check "apply xoá mục cũ" test ! -e "$t1/debug/incremental/old-a"
check "apply giữ mục mới" test -d "$t1/debug/incremental/new-b"
check "apply giữ incremental/ và target" test -d "$t1/debug/incremental"

# --- 3. --days tuỳ chỉnh ---
t3="$work/cargo-target-03"
mk_inc "$t3" d3 3 5
mk_inc "$t3" d10 10 5
"$gc" --apply --days 2 "$t3" >/dev/null
check "days=2 xoá mục 3 ngày" test ! -e "$t3/debug/incremental/d3"
check "days=2 xoá mục 10 ngày" test ! -e "$t3/debug/incremental/d10"

# --- 4. trần dung lượng: xoá cũ nhất trước (cap 0 GB nên không đạt được: phải xoá từ cũ nhất và cảnh báo) ---
t4="$work/cargo-target-04"
mk_inc "$t4" oldest 6 400
mk_inc "$t4" middle 4 400
mk_inc "$t4" newest 2 400
out="$("$gc" --days 99 --cap-gb 0 "$t4")"
first="$(grep 'SẼ XOÁ' <<<"$out" | head -1)"
check "trần: mục đầu tiên bị xoá là cũ nhất" grep -q oldest <<<"$first"
check "trần: dry-run chưa xoá" test -d "$t4/debug/incremental/oldest"
"$gc" --apply --days 99 --cap-gb 0 "$t4" >/dev/null
check "trần: apply xoá đủ" bash -c "! ls \"$t4/debug/incremental\" | grep -q ."

# --- 5. tên không phải cargo-target-* bị từ chối ---
t5="$work/not-a-target"
mk_inc "$t5" x 30 5
out="$("$gc" --apply "$t5")"
check "từ chối tên lạ" grep -q "BỎ QUA.*cargo-target" <<<"$out"
check "tên lạ không bị xoá" test -d "$t5/debug/incremental/x"

# --- 6. symlink: target symlink, mục con symlink không bị theo ---
real="$work/real-data"
mkdir -p "$real/keep"
echo data >"$real/keep/f"
ln -s "$real" "$work/cargo-target-link"
out="$("$gc" --apply "$work/cargo-target-link")"
check "target symlink bị bỏ qua" grep -q "symlink" <<<"$out"
check "dữ liệu sau symlink còn nguyên" test -f "$real/keep/f"
t6="$work/cargo-target-06"
mkdir -p "$t6/debug/incremental"
ln -s "$real" "$t6/debug/incremental/linked"
touch -h -t "$(old_ts 40)" "$t6/debug/incremental/linked"
"$gc" --apply "$t6" >/dev/null
check "mục con symlink không bị theo/xoá" test -f "$real/keep/f"

# --- 7. target đang bận (tiến trình có dòng lệnh nhắc tới target) bị bỏ qua ---
t7="$work/cargo-target-07"
mk_inc "$t7" old 30 5
bash -c 'sleep 60; :' _ "$t7/debug/deps/x" &
bgpid=$!
sleep 0.3
out="$("$gc" --apply "$t7")"
check "target bận bị bỏ qua" grep -q "đang có tiến trình" <<<"$out"
check "target bận không bị xoá" test -d "$t7/debug/incremental/old"
kill "$bgpid" 2>/dev/null; wait "$bgpid" 2>/dev/null; bgpid=""
sleep 0.3
"$gc" --apply "$t7" >/dev/null
check "hết bận thì dọn được" test ! -e "$t7/debug/incremental/old"

# --- 8. không có tham số / tham số sai ---
"$gc" >/dev/null 2>&1; check "không có target thì lỗi (exit 2)" test $? -eq 2
"$gc" --days abc "$t1" >/dev/null 2>&1; check "--days không phải số thì lỗi" test $? -eq 2

# --- 9. không đụng thứ khác trong target ---
t9="$work/cargo-target-09"
mk_inc "$t9" old 30 5
mkdir -p "$t9/debug/deps" "$t9/release"
echo x >"$t9/debug/deps/lib.rlib"
echo y >"$t9/release/bin"
"$gc" --apply "$t9" >/dev/null
check "deps còn nguyên" test -f "$t9/debug/deps/lib.rlib"
check "release còn nguyên" test -f "$t9/release/bin"

[ "$fail" -eq 0 ] && echo "TẤT CẢ OK" || echo "CÓ LỖI"
exit "$fail"
