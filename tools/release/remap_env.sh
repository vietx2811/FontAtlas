#!/usr/bin/env bash
# source file này rồi gọi fa_remap_env <gốc repo>: đặt cờ để rustc và trình biên dịch C không ghi đường dẫn máy build vào binary.
# rustc áp quy tắc khớp SAU CÙNG nên xếp từ chung ($HOME) tới riêng (repo). Dùng CARGO_ENCODED_RUSTFLAGS (ngăn bằng \x1f) vì đường dẫn có thể chứa dấu cách.
# CFLAGS bị cắt theo dấu cách nên không map được đường dẫn có dấu cách cho mã C; check_app_paths.sh là chốt cuối.
fa_remap_env() {
  local root="$1" cargo="${CARGO_HOME:-$HOME/.cargo}" rustup="${RUSTUP_HOME:-$HOME/.rustup}" sep=$'\x1f' pair from to flags="" cflags=""
  for pair in "$HOME=/home" "$rustup=/rustup" "$cargo=/cargo" "$root=/fontatlas"; do
    flags="$flags${flags:+$sep}--remap-path-prefix=$pair"
    from="${pair%=*}"; to="${pair##*=}"
    case "$from" in *' '*) ;; *) cflags="$cflags -ffile-prefix-map=$from=$to" ;; esac
  done
  export CARGO_ENCODED_RUSTFLAGS="$flags"
  # Bảng debug map của linker (đường dẫn .o/.rlib) không đi qua remap; chỉ strip debuginfo mới bỏ được (giữ tên hàm cho báo lỗi).
  export CARGO_PROFILE_RELEASE_STRIP=debuginfo
  export CFLAGS="${CFLAGS:-}$cflags" CXXFLAGS="${CXXFLAGS:-}$cflags"
}
