#!/usr/bin/env bash
# Dọn <target>/debug/incremental của các thư mục cargo-target-* được truyền vào.
#
#   disk_gc.sh [--apply] [--days N] [--cap-gb G] [--max-files M] TARGET_DIR [TARGET_DIR...]
#
# Mặc định DRY-RUN: chỉ in sẽ xoá gì + dung lượng. `--apply` mới xoá.
# Phạm vi DUY NHẤT: các thư mục con trực tiếp của <target>/debug/incremental/
#   (1) cũ hơn N ngày (mặc định 7, env FONTATLAS_GC_DAYS);
#   (2) target vượt trần G GB (mặc định 20, env FONTATLAS_GC_CAP_GB): xoá incremental cũ nhất trước cho tới khi dưới trần.
# --max-files M (env FONTATLAS_GC_MAX_FILES; không đặt thì tắt): <target>/debug/deps có hơn M mục thì CHUYỂN cả <target>/debug sang
#   <cha của target>/_trash-<tên target>-<ngày>, không xoá (macOS xét binary mới rất chậm trong thư mục khổng lồ; lượt build sau dựng lại).
#   Không chuyển khi CI máy đang chạy hoặc cargo_dev.sh đang giữ khoá target. Script này không xoá _trash; disk_gc_weekly.sh xoá _trash có dấu .fa-gc-trash sau một tuần.
# An toàn:
#   - chỉ nhận thư mục có tên cargo-target-*, không phải symlink; đường dẫn lấy từ tham số (không gắn cứng đường dẫn máy);
#   - bỏ qua target đang bận (có tiến trình mà dòng lệnh nhắc tới target, hoặc file khoá .cargo-lock đang mở);
#   - không theo symlink, không bao giờ XOÁ thư mục gốc target / debug / incremental, chỉ các mục con của incremental;
#   - mỗi mục xoá được kiểm lại: nằm đúng dưới <target>/debug/incremental/ và không phải symlink.
set -u

apply=0
days="${FONTATLAS_GC_DAYS:-7}"
cap_gb="${FONTATLAS_GC_CAP_GB:-20}"
max_files="${FONTATLAS_GC_MAX_FILES:-}"
targets=()

usage() {
  sed -n '2,/^set -u/{/^#/p;}' "$0" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    --apply) apply=1 ;;
    --days) days="${2:-}"; shift ;;
    --cap-gb) cap_gb="${2:-}"; shift ;;
    --max-files) max_files="${2:-x}"; shift ;;
    -h|--help) usage; exit 0 ;;
    --) shift; while [ $# -gt 0 ]; do targets+=("$1"); shift; done; break ;;
    -*) echo "disk_gc: tham số lạ: $1" >&2; exit 2 ;;
    *) targets+=("$1") ;;
  esac
  shift
done

case "$days" in ''|*[!0-9]*) echo "disk_gc: --days phải là số nguyên không âm" >&2; exit 2 ;; esac
case "$cap_gb" in ''|*[!0-9]*) echo "disk_gc: --cap-gb phải là số nguyên không âm" >&2; exit 2 ;; esac
case "$max_files" in *[!0-9]*) echo "disk_gc: --max-files phải là số nguyên không âm" >&2; exit 2 ;; esac
if [ "${#targets[@]}" -eq 0 ]; then
  echo "disk_gc: cần ít nhất một thư mục cargo-target-* (không có đường dẫn mặc định)" >&2
  usage >&2
  exit 2
fi

mtime() { stat -f %m -- "$1" 2>/dev/null || stat -c %Y -- "$1" 2>/dev/null || echo 0; }
size_kb() { du -sk -- "$1" 2>/dev/null | awk '{print $1+0}'; }
human() { awk -v k="$1" 'BEGIN{ if (k>=1048576) printf "%.1f GB", k/1048576; else if (k>=1024) printf "%.1f MB", k/1024; else printf "%d KB", k }'; }

# Target đang bận? 0 = bận.
is_busy() {
  local t="$1" f
  # Tiến trình nào có dòng lệnh nhắc tới target (rustc --out-dir, cargo --target-dir, ...). Bỏ qua chính script này.
  # So cả đường dẫn như được truyền lẫn đường dẫn đã canonical (macOS: /var → /private/var).
  local p
  for p in "$t" "$2"; do
    [ -n "$p" ] || continue
    if ps -axo pid=,args= 2>/dev/null | grep -F -- "$p/" | grep -v -F -- "disk_gc" | grep -v -E '(^|[[:space:]])grep[[:space:]]' >/dev/null; then
      return 0
    fi
  done
  for f in "$t/debug/.cargo-lock" "$t/release/.cargo-lock" "$t/.package-cache"; do
    [ -f "$f" ] || continue
    if command -v lsof >/dev/null 2>&1 && [ -n "$(lsof -t -- "$f" 2>/dev/null)" ]; then
      return 0
    fi
  done
  return 1
}

# CI máy đang chạy? (giữa hai bước có thể không có tiến trình nào nhắc tới target)
ci_running() {
  local p; p="$(cat "${FONTATLAS_CI_HOME:-$HOME/.fontatlas-ci}/lock/pid" 2>/dev/null)" || return 1
  [ -n "$p" ] && kill -0 "$p" 2>/dev/null
}
# Đổi tên <target>/debug sang _trash trong khi giữ khoá của cargo_dev.sh (không chờ). Mã 3 = khoá đang có người giữ.
move_debug() {
  # disk_gc_weekly.sh đã giữ khoá cho cả lượt: khoá lần nữa sẽ tự chặn mình.
  [ "${FONTATLAS_GC_HAVE_LOCK:-}" = 1 ] && { mv -n -- "$1/debug" "$2" && [ ! -e "$1/debug" ]; return; }
  perl -MFcntl=:flock -e '
    my ($lock, $from, $to) = @ARGV;
    open(my $fh, ">>", $lock) or die "không mở được $lock: $!\n";
    flock($fh, LOCK_EX | LOCK_NB) or exit 3;
    rename($from, $to) or die "không chuyển được: $!\n";
  ' "$1/.fa-dev-lock" "$1/debug" "$2"
}
# 0 = đã (hoặc sẽ) chuyển debug đi, không còn gì để dọn incremental.
cap_files() {
  local root="$1" n dest rc
  [ -n "$max_files" ] && [ -d "$root/debug/deps" ] && [ ! -L "$root/debug/deps" ] || return 1
  n="$(find "$root/debug/deps" -mindepth 1 -maxdepth 1 2>/dev/null | wc -l | tr -d ' ')"
  [ "$n" -gt "$max_files" ] || return 1
  dest="$(dirname "$root")/_trash-$(basename "$root")-$(date +%Y%m%d)"
  [ -e "$dest" ] && dest="$dest-$(date +%H%M%S)-$$"
  if ci_running; then echo "  GIỮ debug ($n mục > $max_files): CI máy đang chạy, đang giữ khoá"; return 1; fi
  if [ "$apply" -ne 1 ]; then echo "  SẼ CHUYỂN $root/debug ($n mục trong deps > $max_files) → $dest"; return 0; fi
  [ -e "$dest" ] && { echo "  LỖI: $dest đã tồn tại" >&2; return 1; }
  move_debug "$root" "$dest"; rc=$?
  case "$rc" in
    0) : > "$dest/.fa-gc-trash"   # dấu để lượt tuần (disk_gc_weekly.sh) biết _trash này do gc tạo
       echo "  ĐÃ CHUYỂN $root/debug ($n mục trong deps > $max_files) → $dest (chưa xoá gì)"; return 0 ;;
    3) echo "  GIỮ debug ($n mục > $max_files): cargo_dev.sh đang giữ khoá"; return 1 ;;
    *) echo "  LỖI chuyển $root/debug" >&2; return 1 ;;
  esac
}

now="$(date +%s)"
cutoff=$((now - days * 86400))
cap_kb=$((cap_gb * 1048576))
total_kb=0
total_n=0
mode="DRY-RUN"
[ "$apply" -eq 1 ] && mode="APPLY"
echo "disk_gc [$mode] days=$days cap=${cap_gb}GB"

for t in "${targets[@]}"; do
  base="$(basename -- "$t")"
  case "$base" in
    cargo-target-*) ;;
    *) echo "BỎ QUA $t: tên phải là cargo-target-*"; continue ;;
  esac
  if [ -L "$t" ]; then echo "BỎ QUA $t: là symlink"; continue; fi
  if [ ! -d "$t" ]; then echo "BỎ QUA $t: không phải thư mục"; continue; fi
  root="$(cd -P -- "$t" && pwd -P)"
  inc="$root/debug/incremental"
  if [ -L "$root/debug" ] || [ -L "$inc" ]; then echo "BỎ QUA $t: debug/incremental là symlink"; continue; fi
  if is_busy "$root" "$t"; then echo "BỎ QUA $t: đang có tiến trình cargo/rustc dùng"; continue; fi
  if cap_files "$root"; then continue; fi
  if [ ! -d "$inc" ]; then echo "$t: không có debug/incremental"; continue; fi

  # Liệt kê các mục con trực tiếp (không theo symlink): "mtime<TAB>kb<TAB>path", cũ nhất trước.
  list=""
  while IFS= read -r -d '' e; do
    [ -L "$e" ] && continue
    [ -d "$e" ] || continue
    list="${list}$(mtime "$e")	$(size_kb "$e")	${e}
"
  done < <(find -P "$inc" -mindepth 1 -maxdepth 1 -print0 2>/dev/null)
  sorted="$(printf '%s' "$list" | sort -n -k1,1)"

  cur_kb="$(size_kb "$root")"
  echo "$t: ${cur_kb} KB ($(human "$cur_kb")), incremental: $(printf '%s' "$list" | grep -c . ) mục"

  plan=""        # các dòng "kb<TAB>path<TAB>lý do"
  plan_kb=0
  remaining=""   # còn lại sau bước (1)
  while IFS="	" read -r mt kb path; do
    [ -n "$path" ] || continue
    if [ "$mt" -lt "$cutoff" ]; then
      plan="${plan}${kb}	${path}	cũ hơn ${days} ngày
"
      plan_kb=$((plan_kb + kb))
    else
      remaining="${remaining}${mt}	${kb}	${path}
"
    fi
  done <<EOF
$sorted
EOF

  # (2) trần dung lượng: xoá incremental cũ nhất trước.
  after_kb=$((cur_kb - plan_kb))
  if [ "$after_kb" -gt "$cap_kb" ]; then
    while IFS="	" read -r mt kb path; do
      [ -n "$path" ] || continue
      [ "$after_kb" -gt "$cap_kb" ] || break
      plan="${plan}${kb}	${path}	vượt trần ${cap_gb}GB
"
      plan_kb=$((plan_kb + kb))
      after_kb=$((after_kb - kb))
    done <<EOF
$remaining
EOF
    if [ "$after_kb" -gt "$cap_kb" ]; then
      echo "  CẢNH BÁO: sau khi dọn incremental vẫn còn $(human "$after_kb") > trần ${cap_gb}GB (phần còn lại ngoài phạm vi của script)"
    fi
  fi

  n=0
  while IFS="	" read -r kb path why; do
    [ -n "$path" ] || continue
    # Kiểm lại ngay trước khi xoá: đúng dưới incremental/, không phải symlink.
    case "$path" in
      "$inc"/*) ;;
      *) echo "  TỪ CHỐI (ngoài phạm vi): $path"; continue ;;
    esac
    if [ -L "$path" ] || [ ! -d "$path" ]; then echo "  TỪ CHỐI (symlink/không phải thư mục): $path"; continue; fi
    if [ "$apply" -eq 1 ]; then
      if rm -rf -- "$path"; then
        echo "  ĐÃ XOÁ  $(human "$kb")  $path  ($why)"
      else
        echo "  LỖI xoá $path" >&2
        continue
      fi
    else
      echo "  SẼ XOÁ  $(human "$kb")  $path  ($why)"
    fi
    n=$((n + 1))
    total_kb=$((total_kb + kb))
  done <<EOF
$plan
EOF
  total_n=$((total_n + n))
  [ "$n" -eq 0 ] && echo "  không có gì để dọn"
done

if [ "$apply" -eq 1 ]; then
  echo "Tổng: đã xoá $total_n mục, giải phóng $(human "$total_kb")"
else
  echo "Tổng: sẽ xoá $total_n mục, giải phóng $(human "$total_kb") (DRY-RUN; thêm --apply để xoá thật)"
fi
