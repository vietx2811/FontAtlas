#!/usr/bin/env bash
# Thử chế độ light của local_ci.sh: bước nào bị bỏ, và chốt chép bundle từ cache cargo dùng chung (fetch_bundle). Không build gì.
#   bash tools/ci/test_light.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
fail=0; check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT
check "mặc định là light" "$(grep -c '^REF="dev/mvp"; MODE=light;' tools/ci/local_ci.sh)" 1
check "light bỏ đúng 3 bước Rust" "$(grep -c 'for s in cargo-test bindings-drift clippy; do skip' tools/ci/local_ci.sh)" 1
check "cache cargo dùng chung lấy từ FONTATLAS_CARGO_TARGET, mặc định trong CI home" "$(grep -c '^CARGO_SHARED="${FONTATLAS_CARGO_TARGET:-$CI/cargo-target-shared}"' tools/ci/local_ci.sh)" 1
check "không có đường dẫn riêng của máy trong công cụ CI" "$(grep -l -E '/Volumes/[A-Za-z]|/Users/[a-z]' tools/ci/local_ci.sh tools/ci/pre-push tools/ci/README.md UX/src-tauri/tests/qa/run.sh | wc -l | tr -d ' ')" 0
eval "$(sed -n '/^note_action() {/,/^}/p' tools/ci/local_ci.sh)"
na() { note_action "$1" "$2" "$3" "$4" T; }
FULL="pass tree=T qa=1 mode=full"; LIGHT="pass tree=T qa=1 mode=light"; OLD="pass tree=T qa=1"
check "light xanh không ghi đè full" "$(na "$FULL" light 1 pass)" keep
check "light đỏ không ghi đè full" "$(na "$FULL" light 1 fail)" keep
check "light xanh không ghi đè note cũ (không ghi mode)" "$(na "$OLD" light 1 pass)" keep
check "full xanh thay light" "$(na "$LIGHT" full 1 pass)" replace
check "full đỏ thay light" "$(na "$LIGHT" full 1 fail)" replace
check "full đỏ giữ full xanh cũ" "$(na "$FULL" full 1 fail)" keep
check "full không QA không ghi đè light có QA" "$(na "$LIGHT" full 0 pass)" keep
check "light có QA thay full không QA" "$(na "pass tree=T qa=0 mode=full" light 1 pass)" replace
check "cùng hạng thì ghi mới" "$(na "$LIGHT" light 1 pass)" replace
check "note của cây khác → ghi mới" "$(na "pass tree=U qa=1 mode=full" light 1 pass)" replace
check "note đỏ cũ → ghi mới" "$(na "fail tree=T qa=1 mode=full" light 1 pass)" replace
check "note ghi chế độ" "$(grep -c 'qa=$QA mode=$MODE' tools/ci/local_ci.sh)" 1
eval "$(sed -n '/^fetch_bundle() {/,/^}/p' tools/ci/local_ci.sh)"
export CARGO_TARGET_DIR="$T/shared"; WT="$T/wt"
src="$CARGO_TARGET_DIR/debug/bundle/macos/Font Atlas.app/Contents/MacOS"; dst="$WT/UX/src-tauri/target/debug/bundle/macos/Font Atlas.app/Contents/MacOS/app"
mkdir -p "$src" "$WT/UX/src-tauri"
check "không có bundle → đỏ" "$(fetch_bundle >/dev/null 2>&1; echo $?)" 1
printf 'x\0%s/UX/src-tauri/src/main.rs\0y' "$WT" > "$src/app"
check "bundle do checkout CI build → chép được" "$(fetch_bundle >/dev/null 2>&1; echo $?)" 0
check "  bản chép giống bản gốc" "$(cmp -s "$src/app" "$dst" && echo same)" same
printf 'x\0/somewhere/else/UX/src-tauri/src/main.rs\0y' > "$src/app"
check "bundle của checkout khác (bị ghi đè) → đỏ" "$(fetch_bundle >/dev/null 2>&1; echo $?)" 1
exit $fail
