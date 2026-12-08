#!/bin/bash
# Kiểm remap_env.sh + check_app_paths.sh bằng một chương trình Rust nhỏ (vài giây, trong thư mục tạm).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d "${TMPDIR:-/tmp}/fa-remap.XXXXXX")"; trap 'rm -rf "$T"' EXIT
FAILS=0
check() { if eval "$2"; then printf 'ok    %s\n' "$1"; else printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); fi; }
# Gốc "repo" giả có dấu cách, như đường dẫn thật có thể có. Mã nằm trong đó, in file!() qua panic location.
R="$T/my repo"; mkdir -p "$R"
printf 'fn main() { let v: Vec<u8> = Vec::new(); println!("{}", v[std::env::args().count()]); }\n' > "$R/main.rs"
build() { ( cd "$T" && rustc -O "$R/main.rs" -o "$1" ) >"$T/rustc.log" 2>&1; }
build "$T/plain"
check "chưa remap: bộ kiểm bắt được đường dẫn" '! FONTATLAS_EXTRA_PATHS="$R/" bash "$HERE/check_app_paths.sh" "$T/plain" > "$T/c1" 2>&1 && grep -q "CÒN" "$T/c1"'
(
  . "$HERE/remap_env.sh"; fa_remap_env "$R"
  IFS=$'\x1f' read -r -a F <<< "$CARGO_ENCODED_RUSTFLAGS"   # rustc trực tiếp: cargo mới đọc biến này
  rustc -O -C strip="$CARGO_PROFILE_RELEASE_STRIP" "${F[@]}" "$R/main.rs" -o "$T/clean" >"$T/rustc2.log" 2>&1
)
check "đã remap: bộ kiểm sạch" 'FONTATLAS_EXTRA_PATHS="$R/" bash "$HERE/check_app_paths.sh" "$T/clean" > "$T/c2" 2>&1'
check "đã remap: panic location dùng /fontatlas" 'strings -a "$T/clean" | grep -q "/fontatlas/main.rs"'
mkdir -p "$T/app/Contents"; echo "x /Users/someone/.cargo/registry/src/y.rs" > "$T/app/Contents/bin"
check "bắt đường dẫn người khác, che tên" '! bash "$HERE/check_app_paths.sh" "$T/app" > "$T/c3" 2>&1 && grep -q "/Users/<tên>/.cargo" "$T/c3" && ! grep -q someone "$T/c3"'
echo "──"
if [ "$FAILS" = 0 ]; then echo "PASS test_remap_paths"; else echo "FAIL test_remap_paths: $FAILS lỗi"; cat "$T"/*.log "$T"/c? 2>/dev/null; exit 1; fi
