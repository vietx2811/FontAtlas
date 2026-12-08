#!/usr/bin/env bash
# Thử tools/dev/cargo_dev.sh bằng cargo giả: khoá theo target, chạm nguồn trong khoá, mã thoát, khoá tự nhả khi tiến trình giữ bị giết.
#   bash tools/dev/test_cargo_dev.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
S="$PWD/tools/dev/cargo_dev.sh"
fail=0; check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT
for w in a b; do mkdir -p "$T/$w/UX/src-tauri/src" "$T/$w/tools/dev"; cp "$S" "$T/$w/tools/dev/" 2>/dev/null; : > "$T/$w/UX/src-tauri/src/lib.rs"; touch -t 202001010000 "$T/$w/UX/src-tauri/src/lib.rs"; done
mkdir -p "$T/bin" "$T/cargo-target-x"; touch -t 202101010000 "$T/ref"
cat > "$T/bin/cargo" <<'F'
#!/usr/bin/env bash
w="$(basename "$(dirname "$(dirname "$PWD")")")"
fresh=old; [ src/lib.rs -nt "$FAKE_T/ref" ] && fresh=new
echo "start $w $fresh $CARGO_TARGET_DIR $*" >> "$FAKE_T/log"
sleep "${FAKE_SLEEP:-0}"
echo "end $w" >> "$FAKE_T/log"
exit "${FAKE_RC:-0}"
F
chmod +x "$T/bin/cargo"
export PATH="$T/bin:$PATH" FAKE_T="$T" FONTATLAS_DEV_TARGET="$T/cargo-target-x" HOME="$T"
unset CARGO_TARGET_DIR
run() { bash "$T/$1/tools/dev/cargo_dev.sh" "${@:2}"; }

run a test -p foo >/dev/null 2>&1; check "chạy cargo trả 0" "$?" 0
check "đúng thư mục, nguồn đã được chạm, đúng target và tham số" "$(head -1 "$T/log")" "start a new $T/cargo-target-x test -p foo"
FAKE_RC=7 run a build >/dev/null 2>&1; check "giữ nguyên mã thoát của cargo" "$?" 7

: > "$T/log"
FAKE_SLEEP=2 run a test >/dev/null 2>&1 & p1=$!; sleep 0.7
out="$(run b test 2>&1)"; wait $p1
check "hai worktree cùng target: không chồng nhau" "$(awk '{print $1" "$2}' "$T/log" | tr '\n' ' ')" "start a end a start b end b "
check "bên chờ có báo đang chờ" "$(grep -c 'chờ khoá' <<<"$out")" 1

: > "$T/log"; touch -t 202001010000 "$T/b/UX/src-tauri/src/lib.rs"
FAKE_SLEEP=2 run a test >/dev/null 2>&1 & p1=$!; sleep 0.7
run b test >/dev/null 2>&1 & p2=$!; sleep 0.5
check "chưa tới lượt thì chưa chạm nguồn" "$([ "$T/b/UX/src-tauri/src/lib.rs" -nt "$T/ref" ] && echo new || echo old)" old
wait $p1 $p2

: > "$T/log"
FAKE_SLEEP=30 perl -e 'setpgrp; exec @ARGV' bash "$T/a/tools/dev/cargo_dev.sh" test >/dev/null 2>&1 & p1=$!; sleep 1
kill -9 -- -"$p1" 2>/dev/null; wait $p1 2>/dev/null
t0=$SECONDS; run b test >/dev/null 2>&1
check "tiến trình giữ khoá bị giết: khoá tự nhả" "$([ $((SECONDS - t0)) -lt 10 ] && echo yes)" yes

out="$(env -u FONTATLAS_DEV_TARGET bash "$T/a/tools/dev/cargo_dev.sh" test 2>&1)"; check "không khai báo target thì từ chối" "$?" 2
mkdir -p "$T/.fontatlas-ci"; echo "FONTATLAS_DEV_TARGET=$T/cargo-target-x" > "$T/.fontatlas-ci/env"
env -u FONTATLAS_DEV_TARGET bash "$T/a/tools/dev/cargo_dev.sh" test >/dev/null 2>&1; check "đọc target từ ~/.fontatlas-ci/env" "$?" 0
exit $fail
