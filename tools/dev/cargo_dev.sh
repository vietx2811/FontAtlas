#!/usr/bin/env bash
# Chạy cargo build/test/clippy của worktree này trên target DÙNG CHUNG cho các worker, an toàn:
#   bash tools/dev/cargo_dev.sh test -p fontatlas-core
#   bash tools/dev/cargo_dev.sh clippy --workspace --all-targets -- -D warnings
# Vì sao: cargo so mtime nguồn với artifact trong target. Nguồn worktree này cũ hơn bản build của worktree khác thì cargo coi là đã build
# và test chạy NHẦM MÃ. Script khoá target (một người một lúc), chạm lại nguồn Rust trong khoá rồi mới chạy cargo.
# Target: biến FONTATLAS_DEV_TARGET, hoặc dòng FONTATLAS_DEV_TARGET=... trong ~/.fontatlas-ci/env (không commit đường dẫn máy).
# Khoá là flock của nhân trên <target>/.fa-dev-lock (qua perl, macOS không có lệnh flock): tiến trình chết thì khoá tự nhả.
# Chỉ dùng cho lệnh có kết thúc; đừng chạy `cargo tauri dev` hay `cargo run` kéo dài qua đây (giữ khoá của mọi người).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
[ $# -gt 0 ] || { echo "cách dùng: bash tools/dev/cargo_dev.sh <lệnh cargo> [tham số]" >&2; exit 2; }
TARGET="${FONTATLAS_DEV_TARGET:-}"
if [ -z "$TARGET" ] && [ -f "$HOME/.fontatlas-ci/env" ]; then TARGET="$(. "$HOME/.fontatlas-ci/env" >/dev/null 2>&1; printf %s "${FONTATLAS_DEV_TARGET:-}")"; fi
[ -n "$TARGET" ] || { echo "chưa khai báo FONTATLAS_DEV_TARGET, script không đoán đường dẫn. Dùng: FONTATLAS_DEV_TARGET=<cargo-target-dev của team> bash tools/dev/cargo_dev.sh $* (hoặc đặt trong ~/.fontatlas-ci/env)" >&2; exit 2; }
mkdir -p "$TARGET" || exit 2

if [ "${FONTATLAS_DEV_LOCKED:-}" != "$TARGET" ]; then
  # Lấy khoá rồi exec lại chính script; $^F giữ fd của khoá qua exec nên cargo và các con của nó vẫn giữ khoá.
  FONTATLAS_DEV_LOCKED="$TARGET" exec perl -MFcntl=:flock -e '
    $^F = 255;
    my $lock = shift;
    open(my $fh, ">>", $lock) or die "không mở được khoá $lock: $!\n";
    unless (flock($fh, LOCK_EX | LOCK_NB)) {
      print STDERR "chờ khoá target (người khác đang build): $lock\n";
      flock($fh, LOCK_EX) or die "không khoá được: $!\n";
    }
    exec { $ARGV[0] } @ARGV;
    die "exec lỗi: $!\n";
  ' "$TARGET/.fa-dev-lock" bash "$0" "$@"
fi

export CARGO_TARGET_DIR="$TARGET"
find "$ROOT/UX/src-tauri" -name target -prune -o -type f \( -name '*.rs' -o -name 'Cargo.toml' -o -name '*.json' \) -print0 | xargs -0 touch || exit 2
cd "$ROOT/UX/src-tauri" || exit 2
exec cargo "$@"
