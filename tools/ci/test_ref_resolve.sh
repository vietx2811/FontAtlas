#!/usr/bin/env bash
# Thử cách local_ci.sh giải ref: theo worktree của người gọi (HEAD không lấy của checkout chính), ref rỗng là lỗi, in SHA đầy đủ + worktree + nhánh.
#   bash tools/ci/test_ref_resolve.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; fail=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"; git -C "$T/main" worktree prune 2>/dev/null' EXIT
export FONTATLAS_CI_HOME="$T/ci" FONTATLAS_CI_TEST_HOLD=0
mkdir "$T/main" && cd "$T/main" && git init -q -b main && git config user.email t@t && git config user.name t
echo a > f; git add f; git commit -qm one; A="$(git rev-parse HEAD)"; echo b > f; git commit -qam two; B="$(git rev-parse HEAD)"
git worktree add -q -b other "$T/wt" "$A"
run() { (cd "$1" && shift && bash "$ROOT/tools/ci/local_ci.sh" "$@" 2>&1); }
out="$(run "$T/wt" HEAD)"
check "HEAD trong worktree phụ = HEAD của worktree đó (không phải của checkout chính)" "$(grep -o -E "→ [0-9a-f]{40}" <<<"$out" | grep -o -E "[0-9a-f]{40}")" "$A"
check "  in worktree và nhánh" "$(grep -c "worktree .*/wt · nhánh other" <<<"$out")" 1
out="$(run "$T/main" HEAD)"; check "HEAD ở checkout chính" "$(grep -o -E "→ [0-9a-f]{40}" <<<"$out" | grep -o -E "[0-9a-f]{40}")" "$B"
out="$(run "$T/wt" main)"; check "ref là tên nhánh vẫn giải được từ worktree phụ" "$(grep -o -E "→ [0-9a-f]{40}" <<<"$out" | grep -o -E "[0-9a-f]{40}")" "$B"
out="$(run "$T/wt" "${B:0:10}")"; check "SHA rút gọn được mở rộng thành SHA đầy đủ" "$(grep -o -E "→ [0-9a-f]{40}" <<<"$out" | grep -o -E "[0-9a-f]{40}")" "$B"
git -C "$T/wt" checkout -q --detach; out="$(run "$T/wt" HEAD)"; check "detached HEAD ghi (detached)" "$(grep -c '(detached)' <<<"$out")" 1
run "$T/wt" "" >"$T/o" 2>&1; check "ref rỗng → thoát 2" "$?" 2
check "  có thông báo ref rỗng" "$(grep -c 'ref rỗng' "$T/o")" 1
run "$T/wt" khong-co-ref >"$T/o" 2>&1; check "ref không tồn tại → thoát 2" "$?" 2
mkdir "$T/nogit"; run "$T/nogit" HEAD >"$T/o" 2>&1; check "ngoài repo → thoát 2" "$?" 2
exit $fail
