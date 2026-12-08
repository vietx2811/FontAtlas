#!/usr/bin/env bash
# Thử hai chốt của local_ci.sh, không build gì: (1) chạm lại mtime nguồn Rust sau khi lấy khoá; (2) clippy chạy trước cargo-test và đỏ thì dừng sớm.
#   bash tools/ci/test_ci_order.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
S=tools/ci/local_ci.sh
fail=0; check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT

# (1) cargo so mtime: nguồn cũ hơn artifact của nhánh khác trong cùng target thì bị coi là "đã build".
eval "$(sed -n '/^touch_sources() {/,/^}/p' $S)"
mkdir -p "$T/w/UX/src-tauri/crates/a/src" "$T/w/UX/src-tauri/target/debug" "$T/shared/debug"
for f in crates/a/src/lib.rs crates/a/Cargo.toml tauri.conf.json notes.md; do : > "$T/w/UX/src-tauri/$f"; done
: > "$T/w/UX/src-tauri/target/debug/gen.rs"; : > "$T/shared/debug/gen.rs"
ln -s "$T/shared" "$T/w/UX/src-tauri/crates/target"
find "$T/w" "$T/shared" -type f -exec touch -t 202001010000 {} +
touch_sources "$T/w" 2>/dev/null
new() { [ -n "$(find "$1" -type f -newer "$T/ref" 2>/dev/null)" ] && echo new || echo old; }
touch -t 202101010000 "$T/ref"
U="$T/w/UX/src-tauri"
check "chạm .rs" "$(new "$U/crates/a/src/lib.rs")" new
check "chạm Cargo.toml" "$(new "$U/crates/a/Cargo.toml")" new
check "chạm .json" "$(new "$U/tauri.conf.json")" new
check "không chạm file khác" "$(new "$U/notes.md")" old
check "không chạm thư mục target" "$(new "$U/target/debug/gen.rs")" old
check "không đi theo symlink ra ngoài" "$(new "$T/shared/debug/gen.rs")" old
line() { grep -n -m1 -- "$1" $S | cut -d: -f1; }
a="$(line '> "$LOCK/pid"$')"; b="$(line '^touch_sources "\$WT"')"; c="$(line '^git clean ')"
check "gọi sau khi đã có khoá và sau git clean" "$([ -n "$a" ] && [ -n "$b" ] && [ -n "$c" ] && [ "$b" -gt "$a" ] && [ "$b" -gt "$c" ] && echo yes)" yes

# (2) thứ tự bước Rust
eval "$(sed -n '/^rust_steps() {/,/^}/p' $S)"
RAN=""; CLIPPY_RC=0; RUST_KEY=k; CACHED=(); STEPS=()
cstep() { RAN="$RAN $1"; [ "$1" != clippy ] || return $CLIPPY_RC; return 0; }
step() { RAN="$RAN $1"; }
skip() { RAN="$RAN skip:$1"; }
rust_steps >/dev/null 2>&1; rc=$?
check "xanh: clippy trước cargo-test, rồi bindings-drift" "$RAN" " clippy cargo-test bindings-drift"
check "xanh: trả 0" "$rc" 0
RAN=""; CLIPPY_RC=1; rust_steps >/dev/null 2>&1; rc=$?
check "clippy đỏ: không chạy cargo-test và drift" "$RAN" " clippy skip:cargo-test skip:bindings-drift"
check "clippy đỏ: trả khác 0" "$rc" 1
check "clippy đỏ thì bỏ cả build debug + native QA" "$(grep -c 'skip native-qa "clippy đỏ"' $S)" 1
exit $fail
