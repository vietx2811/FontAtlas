#!/usr/bin/env bash
# Test cho disk_gc_weekly.sh: chỉ dùng thư mục tạm giả.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
w="$here/disk_gc_weekly.sh"
work="$(mktemp -d "${TMPDIR:-/tmp}/disk-gcw-test.XXXXXX")"
work="$(cd -P "$work" && pwd -P)"
fail=0; bgpid=""
cleanup() { [ -n "$bgpid" ] && kill "$bgpid" 2>/dev/null; case "$work" in */disk-gcw-test.*) rm -rf -- "$work" ;; esac; }
trap cleanup EXIT
ok() { echo "ok   - $1"; }; bad() { echo "FAIL - $1"; fail=1; }
check() { local d="$1"; shift; if "$@"; then ok "$d"; else bad "$d"; fi; }
old_ts() { date -v-"$1"d +%Y%m%d%H%M; }
export FONTATLAS_CI_HOME="$work/ci" FONTATLAS_GC_LOG="$work/gc.log" FONTATLAS_GC_MAX_FILES=10
unset FONTATLAS_GC_KEEP_DAYS

mk_inc() { local d="$1/debug/incremental/$2"; mkdir -p "$d"; echo x > "$d/blob"; touch -t "$(old_ts "$3")" "$d"; }
mk_deps() { mkdir -p "$1/debug/deps" "$1/release"; local i; for i in $(seq 1 "$2"); do : > "$1/debug/deps/f$i"; done; echo y > "$1/release/bin"; }
mk_trash() { mkdir -p "$work/$1/deps"; echo x > "$work/$1/deps/a"; [ "$2" = none ] || { : > "$work/$1/.fa-gc-trash"; touch -t "$(old_ts "$2")" "$work/$1/.fa-gc-trash"; }; }

dev="$work/cargo-target-dev"; ci="$work/cargo-target-ci"; other="$work/cargo-target-other"
mk_deps "$dev" 12; mk_deps "$ci" 3; mk_inc "$ci" old 30; mk_inc "$ci" new 1; mk_deps "$other" 12
mk_trash _trash-cargo-target-ci-old 8
mk_trash _trash-cargo-target-ci-fresh 1
mk_trash _trash-cargo-target-ci-manual none
mk_trash _trash-cargo-target-other-old 8
mkdir -p "$work/precious"; : > "$work/precious/.fa-gc-trash"; touch -t "$(old_ts 30)" "$work/precious/.fa-gc-trash"
ln -s "$work/precious" "$work/_trash-cargo-target-dev-link"

# --- dry-run ---
bash "$w" "$work" >/dev/null
check "dry-run không chuyển" test -f "$dev/debug/deps/f1"
check "dry-run không xoá _trash" test -d "$work/_trash-cargo-target-ci-old"
check "dry-run không xoá incremental" test -d "$ci/debug/incremental/old"
check "dry-run có ghi log" grep -q "DRY-RUN" "$work/gc.log"

# --- CI đang chạy: bỏ qua hết ---
mkdir -p "$work/ci/lock"; echo $$ > "$work/ci/lock/pid"
bash "$w" --apply "$work" >/dev/null
check "CI chạy: không chuyển" test -f "$dev/debug/deps/f1"
check "CI chạy: không xoá incremental" test -d "$ci/debug/incremental/old"
check "CI chạy: không xoá _trash" test -d "$work/_trash-cargo-target-ci-old"
rm -rf "$work/ci/lock"

# --- target bị khoá (cargo_dev.sh): bỏ qua target đó ---
( cd "$ci" && exec perl -MFcntl=:flock -e 'open(F, ">>", ".fa-dev-lock") or die; flock(F, LOCK_EX) or die; sleep 60' ) & bgpid=$!; sleep 0.5
bash "$w" --apply "$work" >/dev/null
check "khoá: không đụng incremental của target bị khoá" test -d "$ci/debug/incremental/old"
check "khoá: có ghi lý do" grep -q "cargo-target-ci.*khoá" "$work/gc.log"
kill "$bgpid" 2>/dev/null; wait "$bgpid" 2>/dev/null; bgpid=""

# --- apply (dev đã được dọn ở lượt trên vì không bị khoá) ---
mk_deps "$dev" 12
bash "$w" --apply "$work" >/dev/null
check "vượt ngưỡng: debug không còn" test ! -e "$dev/debug"
check "  xoá ngay trong lượt, không để _trash lại" bash -c '! ls -d "$1"/_trash-cargo-target-dev-2* >/dev/null 2>&1' _ "$work"
check "  log ghi dung lượng đã xoá" grep -q "ĐÃ XOÁ _trash [0-9]* KB, [0-9]* file.*_trash-cargo-target-dev-2" "$work/gc.log"
check "xoá incremental cũ" test ! -e "$ci/debug/incremental/old"
check "giữ incremental mới (không áp trần dung lượng)" test -d "$ci/debug/incremental/new"
check "xoá _trash của gc đã quá hạn" test ! -e "$work/_trash-cargo-target-ci-old"
check "_trash của gc còn sót cũng được xoá" test ! -e "$work/_trash-cargo-target-ci-fresh"
check "giữ _trash làm tay (không có dấu)" test -d "$work/_trash-cargo-target-ci-manual"
check "giữ _trash của target ngoài danh sách" test -d "$work/_trash-cargo-target-other-old"
check "không đi theo symlink" test -f "$work/precious/.fa-gc-trash"
check "target ngoài danh sách không bị đụng" test -f "$other/debug/deps/f1"
check "release còn nguyên" test -f "$ci/release/bin"
check "log có dung lượng và số file trước/sau" grep -Eq "cargo-target-ci trước: [0-9]+ KB, [0-9]+ file" "$work/gc.log"
check "  sau" grep -Eq "cargo-target-ci sau: [0-9]+ KB, [0-9]+ file" "$work/gc.log"
check "log ghi _trash đã xoá" grep -q "ĐÃ XOÁ _trash.*_trash-cargo-target-ci-old" "$work/gc.log"

mk_trash _trash-cargo-target-ci-recent 1
FONTATLAS_GC_KEEP_DAYS=6 bash "$w" --apply "$work" >/dev/null
check "KEEP_DAYS=6: giữ _trash còn mới" test -d "$work/_trash-cargo-target-ci-recent"

bash "$w" >/dev/null 2>&1; check "thiếu thư mục gốc thì lỗi (exit 2)" test $? -eq 2
bash "$w" --apply "$work/khong-co" >/dev/null 2>&1; check "thư mục gốc không tồn tại thì lỗi" test $? -eq 2

[ "$fail" -eq 0 ] && echo "TẤT CẢ OK" || echo "CÓ LỖI"
exit "$fail"
