#!/usr/bin/env bash
# Thử hook pre-push: dev/mvp, main chỉ cần note CI máy xanh (kèm QA native) trên đúng SHA; main đòi mode=full. Không hỏi GitHub.
# Dùng repo git tạm, không gọi mạng.
#   bash tools/ci/test_pre_push.sh
set -uo pipefail
HOOK="$(cd "$(dirname "$0")" && pwd)/pre-push"
T="$(mktemp -d)"; trap 'rm -rf "${T:?}"' EXIT
fail=0; check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: muốn '$3', được '$2'"; fail=1; fi; }
unset FONTATLAS_CI_SKIP
# gh giả: hook không được gọi tới (cả qua FONTATLAS_GH lẫn qua PATH).
mkdir -p "$T/bin"; printf '#!/usr/bin/env bash\necho "$*" >> "%s/gh-calls"\nexit 1\n' "$T" > "$T/bin/gh"
chmod +x "$T/bin/gh"; export FONTATLAS_GH="$T/bin/gh" PATH="$T/bin:$PATH"; : > "$T/gh-calls"
R="$T/repo"; mkdir -p "$R"; cd "$R" || exit 2
git init -q; git config user.email t@t; git config user.name t
commit() { git add -A; git commit -qm "$1"; git rev-parse HEAD; }
mkdir -p src docs; echo 1 > src/a.rs; BASE="$(commit base)"
echo 2 > src/a.rs; CODE="$(commit code)"
echo z > docs/z.md; DOCS="$(commit docs)"
ZERO=0000000000000000000000000000000000000000
note() { git notes --ref=ci add -f -m "$2" "$1" >/dev/null 2>&1; }
# push <sha đẩy> <ref đích> <sha trên remote> → mã thoát của hook; log ở $T/out
push() { printf 'refs/heads/x %s %s %s\n' "$1" "$2" "$3" | bash "$HOOK" origin "${PUSH_URL:-https://github.com/o/r.git}" > "$T/out" 2>&1; echo $?; }
MVP=refs/heads/dev/mvp; MAIN=refs/heads/main

check "chưa có note → chặn" "$(push $CODE $MVP $BASE)" 1
check "  chỉ cách chạy CI máy" "$(grep -c 'tools/ci/local_ci.sh' "$T/out")" 1
note $CODE "pass tree=x qa=1 mode=light"
check "note light xanh → cho vào dev/mvp (không cần GitHub)" "$(push $CODE $MVP $BASE)" 0
check "main không nhận note light" "$(push $CODE $MAIN $BASE)" 1
check "  báo cần --full" "$(grep -c -- '--full' "$T/out")" 1
note $CODE "pass tree=x qa=1"; check "main không nhận note không ghi mode" "$(push $CODE $MAIN $BASE)" 1
check "note cũ không ghi mode vẫn vào dev/mvp" "$(push $CODE $MVP $BASE)" 0
note $CODE "pass tree=x qa=1 mode=full"
check "main nhận note full" "$(push $CODE $MAIN $BASE)" 0
check "dev/mvp cũng nhận note full" "$(push $CODE $MVP $BASE)" 0
PUSH_URL=/tmp/elsewhere.git; check "remote không phải GitHub: note vẫn đủ" "$(push $CODE $MVP $BASE)" 0; unset PUSH_URL
note $CODE "pass tree=x qa=0 mode=light"; check "note không có QA native → chặn" "$(push $CODE $MVP $BASE)" 1
note $CODE "fail tree=x qa=1 mode=light"; check "note đỏ → chặn" "$(push $CODE $MVP $BASE)" 1
check "commit chỉ đổi docs cũng cần note" "$(push $DOCS $MVP $CODE)" 1

# merge cùng cây với cha đã xanh
note $CODE "pass tree=x qa=1 mode=light"
git checkout -q -b side "$BASE"; MERGE="$(git commit-tree "$CODE^{tree}" -p "$BASE" -p "$CODE" -m merge)"
check "merge cùng cây: cha note light → cho vào dev/mvp" "$(push $MERGE $MVP $BASE)" 0
check "merge vào main: cha chỉ có note light → chặn" "$(push $MERGE $MAIN $BASE)" 1
note $CODE "pass tree=x qa=1 mode=full"
check "merge vào main: cha có note full → cho" "$(push $MERGE $MAIN $BASE)" 0
OTHER="$(git commit-tree "$DOCS^{tree}" -p "$BASE" -p "$CODE" -m other)"
check "merge khác cây với mọi cha xanh → chặn" "$(push $OTHER $MVP $BASE)" 1

note $CODE "fail tree=x qa=1 mode=light"
check "FONTATLAS_CI_SKIP=1 bỏ qua có cảnh báo" "$(FONTATLAS_CI_SKIP=1 push $CODE $MVP $BASE)" 0
check "  có chữ CẢNH BÁO" "$(grep -c 'CẢNH BÁO' "$T/out")" 1
check "nhánh int/** không bị cổng" "$(push $CODE refs/heads/int/topic $ZERO)" 0
check "xoá dev/mvp không bị cổng" "$(push $ZERO $MVP $CODE)" 0
check "không lần nào gọi gh" "$(wc -l < "$T/gh-calls" | tr -d ' ')" 0

# Hai workflow chạy theo push/PR phải chỉ còn chạy tay (repo private: không tốn phút Actions).
REPO="$(cd "$(dirname "$HOOK")/../.." && pwd)"
for w in ci images; do
  on="$(awk '/^on:/{p=1;print;next} p && /^[^ #]/{exit} p' "$REPO/.github/workflows/$w.yml")"
  check "$w.yml: chạy tay được" "$(grep -c 'workflow_dispatch' <<<"$on")" 1
  check "$w.yml: không còn trigger push/PR" "$(grep -cE '^\s*(push|pull_request)\b|\[?\s*(push|pull_request)\s*[],]' <<<"$on")" 0
done
exit $fail
