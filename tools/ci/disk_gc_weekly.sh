#!/usr/bin/env bash
# Lượt dọn hằng tuần (launchd gọi): disk_gc.sh cho đúng ba target, rồi xoá _trash do gc tạo đã quá hạn.
#
#   disk_gc_weekly.sh [--apply] THƯ_MỤC_CHỨA_TARGET
#
# Mặc định DRY-RUN. Phạm vi: <gốc>/cargo-target-{dev,ci,shared} và <gốc>/_trash-cargo-target-{dev,ci,shared}-*.
# - incremental: chỉ xoá mục cũ hơn FONTATLAS_GC_DAYS ngày (mặc định 7), không xoá theo trần dung lượng.
# - debug/deps hơn FONTATLAS_GC_MAX_FILES mục (mặc định 150000): chuyển cả debug sang _trash.
# - _trash: chỉ xoá thư mục có dấu .fa-gc-trash (gc tạo); mặc định xoá ngay trong lượt, nên phần vượt ngưỡng không
#   chiếm chỗ. Đặt FONTATLAS_GC_KEEP_DAYS=N để giữ N ngày. _trash làm tay không có dấu nên không bao giờ bị xoá.
# - CI máy đang chạy: bỏ qua cả lượt phần còn lại. Target đang bị cargo_dev.sh khoá: bỏ qua target đó.
# Log: FONTATLAS_GC_LOG (mặc định ~/.fontatlas-ci/gc/weekly.log).
set -u
here="$(cd "$(dirname "$0")" && pwd)"
apply=0
[ "${1:-}" = "--apply" ] && { apply=1; shift; }
root="${1:-}"
[ -n "$root" ] && [ -d "$root" ] || { echo "disk_gc_weekly: cần thư mục chứa các cargo-target-* (nhận: '$root')" >&2; exit 2; }
root="$(cd -P -- "$root" && pwd -P)"
max="${FONTATLAS_GC_MAX_FILES:-150000}"
keep="${FONTATLAS_GC_KEEP_DAYS:-0}"
case "$keep" in ''|*[!0-9]*) echo "disk_gc_weekly: FONTATLAS_GC_KEEP_DAYS phải là số" >&2; exit 2 ;; esac
ci_home="${FONTATLAS_CI_HOME:-$HOME/.fontatlas-ci}"
log="${FONTATLAS_GC_LOG:-$ci_home/gc/weekly.log}"
mkdir -p "$(dirname "$log")" || exit 2

say() { printf '%s\n' "$*" | tee -a "$log"; }
ci_running() { local p; p="$(cat "$ci_home/lock/pid" 2>/dev/null)" || return 1; [ -n "$p" ] && kill -0 "$p" 2>/dev/null; }
kb() { du -sk -- "$1" 2>/dev/null | awk '{print $1+0}'; }
files() { find -P "$1" -type f 2>/dev/null | wc -l | tr -d ' '; }
deps() { find -P "$1/debug/deps" -mindepth 1 -maxdepth 1 2>/dev/null | wc -l | tr -d ' '; }
free() { df -k "$root" | awk 'NR==2{print $4}'; }

mode="DRY-RUN"; [ "$apply" -eq 1 ] && mode="APPLY"
say "== $(date '+%F %T') disk_gc_weekly [$mode] max-files=$max giữ-_trash=${keep}d trống=$(free) KB"

for name in dev ci shared; do
  t="$root/cargo-target-$name"
  [ -d "$t" ] && [ ! -L "$t" ] || { say "cargo-target-$name: không có, bỏ qua"; continue; }
  if ci_running; then say "cargo-target-$name: BỎ QUA, CI máy đang chạy"; continue; fi
  say "cargo-target-$name trước: $(kb "$t") KB, $(files "$t") file, deps $(deps "$t") mục"
  args=(--cap-gb 1000000 --max-files "$max")
  [ "$apply" -eq 1 ] && args=(--apply "${args[@]}")
  # Giữ khoá của cargo_dev.sh suốt lượt (không chờ; mã 3 = đang có người giữ).
  out="$(perl -MFcntl=:flock -e '
      my $lock = shift; $^F = 255;
      open(my $fh, ">>", $lock) or die "không mở được $lock: $!\n";
      flock($fh, LOCK_EX | LOCK_NB) or exit 3;
      exec @ARGV; die "exec: $!\n";
    ' "$t/.fa-dev-lock" env FONTATLAS_GC_HAVE_LOCK=1 bash "$here/disk_gc.sh" "${args[@]}" "$t" 2>&1)"
  rc=$?
  if [ "$rc" -eq 3 ]; then say "cargo-target-$name: BỎ QUA, target đang bị khoá"; continue; fi
  # Không chép từng mục incremental vào log, chỉ đếm.
  say "$(printf '%s\n' "$out" | grep -vE '^  (ĐÃ|SẼ) XOÁ  ')"
  [ "$rc" -eq 0 ] || say "cargo-target-$name: disk_gc.sh lỗi, mã $rc"
  say "cargo-target-$name sau: $(kb "$t") KB, $(files "$t") file, deps $(deps "$t") mục"
done

now="$(date +%s)"
for name in dev ci shared; do
  for d in "$root/_trash-cargo-target-$name-"*; do
    [ -d "$d" ] && [ ! -L "$d" ] && [ -f "$d/.fa-gc-trash" ] && [ ! -L "$d/.fa-gc-trash" ] || continue
    mt="$(stat -f %m "$d/.fa-gc-trash")" || continue
    [ $((now - mt)) -ge $((keep * 86400)) ] || continue
    if ci_running; then say "GIỮ _trash (CI máy đang chạy): $d"; continue; fi
    size="$(kb "$d")"; n="$(files "$d")"
    if [ "$apply" -ne 1 ]; then say "SẼ XOÁ _trash $size KB, $n file: $d"
    elif rm -rf -- "$d"; then say "ĐÃ XOÁ _trash $size KB, $n file: $d"
    else say "LỖI xoá $d"; fi
  done
done
say "== xong $(date '+%F %T') trống=$(free) KB"
